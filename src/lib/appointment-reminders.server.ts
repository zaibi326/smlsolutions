// Appointment reminder + post-meeting follow-up engine.
// Cron-callable. Sends 24h and 1h before-meeting reminders and post-meeting
// follow-ups via the workspace's configured channel-priority router
// (Meta WA → Twilio WA → Twilio SMS → Email) with auto-failover and logging.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { callAI } from "@/lib/ai.server";
import { sendOwnerEmail } from "@/lib/email-sender.server";
import { sendOwnerWhatsApp } from "@/lib/whatsapp-sender.server";
import { sendOwnerMessageRouted } from "@/lib/comms-router.server";
import { emitNotification } from "@/lib/notifications.server";

// Resolve assigned agent's email/phone via auth.admin lookup (best-effort).
async function getAgentContact(agentUserId: string | null | undefined): Promise<{ email?: string; phone?: string } | null> {
  if (!agentUserId) return null;
  try {
    const { data } = await supabaseAdmin.auth.admin.getUserById(agentUserId);
    const u: any = data?.user;
    if (!u) return null;
    return { email: u.email ?? undefined, phone: u.phone ?? u.user_metadata?.phone ?? undefined };
  } catch { return null; }
}

// Send to assigned agent across SMS + WhatsApp + Email in parallel.
async function notifyAgentRouted(ownerId: string, agentUserId: string | null | undefined, subject: string, body: string, contactId?: string | null) {
  const agent = await getAgentContact(agentUserId);
  if (!agent?.email && !agent?.phone) return;
  try {
    await sendOwnerMessageRouted({
      ownerId,
      contactId: contactId ?? null,
      to: { phone: agent.phone, email: agent.email },
      subject,
      body,
    });
  } catch (e) {
    console.warn("[reminders] agent notify failed:", (e as Error).message);
  }
}

// Translate a canned English reminder body into the contact's stored language.
// Returns the original text if the contact has no language signal.
async function localizeForContact(
  ownerId: string,
  contactId: string | null | undefined,
  englishBody: string,
): Promise<{ body: string; language: string | null; script: string | null }> {
  if (!contactId) return { body: englishBody, language: null, script: null };
  const { data: c } = await supabaseAdmin.from("contacts")
    .select("conversation_language, conversation_language_script, preferred_language")
    .eq("id", contactId).maybeSingle();
  const lang = ((c as any)?.preferred_language || (c as any)?.conversation_language) as string | null;
  const script = (c as any)?.conversation_language_script as string | null;
  if (!lang || lang === "und" || lang === "en") return { body: englishBody, language: lang, script };
  try {
    const { languageInstruction } = await import("@/lib/language-detector.server");
    const directive = languageInstruction(lang, script);
    const translated = await callAI([
      { role: "system", content: `You translate short WhatsApp reminders. Preserve names, dates, times, links, emojis EXACTLY. Output ONLY the translated message — no quotes, no preface.\n\n${directive}` },
      { role: "user", content: englishBody },
    ]);
    const out = (translated || "").trim();
    return { body: out || englishBody, language: lang, script };
  } catch {
    return { body: englishBody, language: lang, script };
  }
}

export async function runAppointmentReminders() {
  const now = Date.now();
  const in24h = new Date(now + 24 * 60 * 60 * 1000).toISOString();
  const in1h = new Date(now + 60 * 60 * 1000).toISOString();
  const nowIso = new Date(now).toISOString();
  const past2h = new Date(now - 2 * 60 * 60 * 1000).toISOString();

  // --- 24h reminders: scheduled within next 23-25 hours, not yet sent
  const { data: due24 } = await supabaseAdmin.from("appointments")
    .select("id, owner_id, contact_id, customer_phone, customer_email, customer_name, scheduled_at, title, external_url, metadata")
    .in("status", ["requested", "confirmed"])
    .is("reminder_sent_24h_at", null)
    .gte("scheduled_at", new Date(now + 23 * 60 * 60 * 1000).toISOString())
    .lte("scheduled_at", in24h)
    .limit(50);

  // --- 1h reminders: scheduled within next 50-70 minutes, not yet sent
  const { data: due1 } = await supabaseAdmin.from("appointments")
    .select("id, owner_id, contact_id, customer_phone, customer_email, customer_name, scheduled_at, title, external_url, metadata")
    .in("status", ["requested", "confirmed"])
    .is("reminder_sent_1h_at", null)
    .gte("scheduled_at", new Date(now + 50 * 60 * 1000).toISOString())
    .lte("scheduled_at", in1h)
    .limit(50);

  // --- 0h "at appointment time" reminders: scheduled within ±5 minutes of now, not yet sent
  const { data: due0 } = await supabaseAdmin.from("appointments")
    .select("id, owner_id, contact_id, customer_phone, customer_email, customer_name, scheduled_at, title, external_url, metadata")
    .in("status", ["requested", "confirmed"])
    .is("reminder_sent_at_time_at", null)
    .gte("scheduled_at", new Date(now - 5 * 60 * 1000).toISOString())
    .lte("scheduled_at", new Date(now + 5 * 60 * 1000).toISOString())
    .limit(50);

  // --- Post-meeting follow-ups: completed >=2h ago, follow-up reminder not yet created
  const { data: dueFollowup } = await supabaseAdmin.from("appointments")
    .select("id, owner_id, customer_name, customer_phone, customer_email, contact_id, scheduled_at, title, notes, outcome, outcome_notes")
    .eq("status", "completed")
    .is("followup_sent_at", null)
    .lte("scheduled_at", past2h)
    .limit(50);

  let sent24 = 0, sent1 = 0, sent0 = 0, followups = 0, agentNotified = 0;

  // Helper: find assigned agent for an appointment via its contact.
  async function notifyAgent(a: any, kind: "24h" | "1h" | "at_time", whenStr: string) {
    if (!a.contact_id) return;
    const { data: c } = await supabaseAdmin.from("contacts")
      .select("assigned_agent").eq("id", a.contact_id).maybeSingle();
    const agentId = c?.assigned_agent;
    if (!agentId) return;
    const meetingLink = a.external_url || (a.metadata as any)?.join_url || "";
    const subj = kind === "24h"
      ? `Tomorrow: ${a.title || "meeting"} with ${a.customer_name || a.customer_phone || "customer"}`
      : kind === "1h"
        ? `Starting soon: ${a.title || "meeting"} with ${a.customer_name || a.customer_phone || "customer"}`
        : `🔔 Now: ${a.title || "meeting"} with ${a.customer_name || a.customer_phone || "customer"}`;
    const lead = kind === "24h" ? "Reminder" : kind === "1h" ? "Quick reminder" : "Meeting starting NOW";
    const whenLabel = kind === "24h" ? "tomorrow" : kind === "1h" ? "soon" : "now";
    const text = `${lead}: you have ${a.title || "a meeting"} with ${a.customer_name || a.customer_phone || "customer"} ${whenLabel} at ${whenStr}.${meetingLink ? `\n\nJoin link: ${meetingLink}` : ""}${a.customer_phone ? `\nPhone: ${a.customer_phone}` : ""}${a.customer_email ? `\nEmail: ${a.customer_email}` : ""}`;
    // Route through SMS + WhatsApp + Email in parallel for the agent.
    await notifyAgentRouted(a.owner_id, agentId, subj, text, a.contact_id);
    await emitNotification({
      ownerId: a.owner_id,
      type: "appointment_booked",
      title: subj,
      body: text.slice(0, 500),
      link: `/appointments?focus=${a.id}`,
      metadata: { appointment_id: a.id, agent_id: agentId, kind },
    });
    agentNotified++;
  }

  for (const a of due24 ?? []) {
    if (a.scheduled_at) {
      const when = new Date(a.scheduled_at).toLocaleString();
      const meetingLink = a.external_url || (a.metadata as any)?.join_url || "";
      const enBody = `Hi ${a.customer_name || "there"} 👋 Reminder about our ${a.title || "meeting"} tomorrow at ${when}.${meetingLink ? `\nJoin: ${meetingLink}` : ""}`;
      const loc = await localizeForContact(a.owner_id, a.contact_id, enBody);
      await supabaseAdmin.from("provider_logs").insert({
        owner_id: a.owner_id, level: "info", source: "appointment-reminders",
        message: `FOLLOWUP_LANGUAGE_SELECTED — kind=24h lang=${loc.language || "en"}/${loc.script || "?"}`,
        metadata: { appointment_id: a.id, contact_id: a.contact_id, language: loc.language, script: loc.script },
      });
      await sendOwnerMessageRouted({
        ownerId: a.owner_id,
        contactId: a.contact_id,
        to: { phone: a.customer_phone, email: a.customer_email },
        subject: `Reminder: ${a.title || "meeting"} tomorrow`,
        body: loc.body,
      });
      await supabaseAdmin.from("provider_logs").insert({
        owner_id: a.owner_id, level: "info", source: "appointment-reminders",
        message: `FOLLOWUP_SENT — kind=24h lang=${loc.language || "en"} → ${a.customer_phone || a.customer_email}`,
        metadata: { appointment_id: a.id, preview: loc.body.slice(0, 160) },
      });
      await notifyAgent(a, "24h", when);
    }
    await supabaseAdmin.from("appointments")
      .update({ reminder_sent_24h_at: nowIso }).eq("id", a.id);
    sent24++;
  }

  for (const a of due1 ?? []) {
    if (a.scheduled_at) {
      const when = new Date(a.scheduled_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const meetingLink = a.external_url || (a.metadata as any)?.join_url || "";
      const enBody = `Hi ${a.customer_name || "there"} — quick reminder, our ${a.title || "meeting"} starts at ${when}.${meetingLink ? `\nJoin: ${meetingLink}` : ""}`;
      const loc = await localizeForContact(a.owner_id, a.contact_id, enBody);
      await supabaseAdmin.from("provider_logs").insert({
        owner_id: a.owner_id, level: "info", source: "appointment-reminders",
        message: `FOLLOWUP_LANGUAGE_SELECTED — kind=1h lang=${loc.language || "en"}/${loc.script || "?"}`,
        metadata: { appointment_id: a.id, contact_id: a.contact_id, language: loc.language, script: loc.script },
      });
      await sendOwnerMessageRouted({
        ownerId: a.owner_id,
        contactId: a.contact_id,
        to: { phone: a.customer_phone, email: a.customer_email },
        subject: `Starting soon: ${a.title || "meeting"} at ${when}`,
        body: loc.body,
      });
      await supabaseAdmin.from("provider_logs").insert({
        owner_id: a.owner_id, level: "info", source: "appointment-reminders",
        message: `FOLLOWUP_SENT — kind=1h lang=${loc.language || "en"} → ${a.customer_phone || a.customer_email}`,
        metadata: { appointment_id: a.id, preview: loc.body.slice(0, 160) },
      });
      await notifyAgent(a, "1h", when);
    }
    await supabaseAdmin.from("appointments")
      .update({ reminder_sent_1h_at: nowIso }).eq("id", a.id);
    sent1++;
  }

  // --- 0h "at appointment time": send customer the join link and alert the agent.
  for (const a of due0 ?? []) {
    if (a.scheduled_at) {
      const when = new Date(a.scheduled_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const meetingLink = a.external_url || (a.metadata as any)?.join_url || "";
      const enBody = `Hi ${a.customer_name || "there"} 👋 Your ${a.title || "meeting"} is starting now.${meetingLink ? `\nJoin here: ${meetingLink}` : ""}`;
      const loc = await localizeForContact(a.owner_id, a.contact_id, enBody);
      await sendOwnerMessageRouted({
        ownerId: a.owner_id,
        contactId: a.contact_id,
        to: { phone: a.customer_phone, email: a.customer_email },
        subject: `Starting now: ${a.title || "meeting"}`,
        body: loc.body,
      });
      await supabaseAdmin.from("provider_logs").insert({
        owner_id: a.owner_id, level: "info", source: "appointment-reminders",
        message: `FOLLOWUP_SENT — kind=at_time lang=${loc.language || "en"} → ${a.customer_phone || a.customer_email}`,
        metadata: { appointment_id: a.id, preview: loc.body.slice(0, 160) },
      });
      await notifyAgent(a, "at_time", when);
    }
    await supabaseAdmin.from("appointments")
      .update({ reminder_sent_at_time_at: nowIso }).eq("id", a.id);
    sent0++;
  }


  for (const a of dueFollowup ?? []) {
    // 1) AI-generated thank-you + summary to customer (best-effort).
    let summary = "Thanks for taking the time to meet with us. Here's a quick recap and next steps.";
    let postLang: string | null = null;
    let postScript: string | null = null;
    try {
      if (a.contact_id) {
        const { data: cRow } = await supabaseAdmin.from("contacts")
          .select("conversation_language, conversation_language_script, preferred_language")
          .eq("id", a.contact_id).maybeSingle();
        postLang = (cRow as any)?.preferred_language || (cRow as any)?.conversation_language || null;
        postScript = (cRow as any)?.conversation_language_script || null;
      }
      const { languageInstruction } = await import("@/lib/language-detector.server");
      const langBlock = postLang && postLang !== "und" ? `\n\n${languageInstruction(postLang, postScript)}` : "";
      const prompt = `Write a short, warm post-meeting thank-you to ${a.customer_name || "the customer"} after our "${a.title || "meeting"}" on ${a.scheduled_at ? new Date(a.scheduled_at).toLocaleDateString() : "recently"}.${a.outcome ? ` Outcome: ${a.outcome}.` : ""}${a.outcome_notes ? ` Notes: ${a.outcome_notes}.` : a.notes ? ` Notes: ${a.notes}.` : ""} Include 2-3 concise next steps. Keep under 120 words. Plain text only.`;
      summary = await callAI([
        { role: "system", content: `You are a polite, concise CRM assistant writing follow-up messages.${langBlock}` },
        { role: "user", content: prompt },
      ]);
      await supabaseAdmin.from("provider_logs").insert({
        owner_id: a.owner_id, level: "info", source: "appointment-reminders",
        message: `FOLLOWUP_LANGUAGE_SELECTED — kind=post_meeting lang=${postLang || "en"}/${postScript || "?"}`,
        metadata: { appointment_id: a.id, contact_id: a.contact_id },
      });
    } catch (e) {
      console.warn("[post-meeting] AI summary failed:", (e as Error).message);
    }
    await sendOwnerMessageRouted({
      ownerId: a.owner_id,
      contactId: a.contact_id,
      to: { phone: a.customer_phone, email: a.customer_email },
      subject: `Thanks for meeting with us`,
      body: summary,
    });

    // 2) Log activity + sync to CRM timeline.
    if (a.contact_id) {
      await supabaseAdmin.from("lead_activities").insert({
        owner_id: a.owner_id,
        contact_id: a.contact_id,
        activity_type: "post_meeting_followup",
        description: `Post-meeting follow-up sent for "${a.title || "meeting"}"`,
        metadata: { appointment_id: a.id, summary: summary.slice(0, 800) } as any,
      });
      await supabaseAdmin.from("contacts")
        .update({ last_contacted_at: nowIso }).eq("id", a.contact_id);
      // 3) Internal reminder for the agent to check in.
      await supabaseAdmin.from("lead_reminders").insert({
        owner_id: a.owner_id,
        contact_id: a.contact_id,
        title: `Follow up with ${a.customer_name || a.customer_phone || "customer"}`,
        note: `Meeting completed on ${a.scheduled_at ? new Date(a.scheduled_at).toLocaleDateString() : "recently"}. Check in on next steps.`,
        due_at: new Date(now + 2 * 60 * 60 * 1000).toISOString(),
        reminder_type: "post_meeting",
        status: "pending",
      });
    }
    await supabaseAdmin.from("appointments")
      .update({ followup_sent_at: nowIso }).eq("id", a.id);
    followups++;
  }


  // --- Missed-appointment auto-detect: confirmed/requested, scheduled_at + duration + 15min < now, no outcome
  const graceMs = 15 * 60 * 1000;
  const { data: maybeMissed } = await supabaseAdmin.from("appointments")
    .select("id, owner_id, contact_id, customer_name, customer_phone, scheduled_at, duration_minutes, title")
    .in("status", ["requested", "confirmed"])
    .is("outcome", null)
    .lte("scheduled_at", new Date(now - graceMs).toISOString())
    .limit(50);
  let missed = 0;
  for (const a of maybeMissed ?? []) {
    const endMs = new Date(a.scheduled_at!).getTime() + ((a.duration_minutes ?? 30) * 60_000) + graceMs;
    if (endMs > now) continue;
    await supabaseAdmin.from("appointments").update({ status: "missed" }).eq("id", a.id);
    await emitNotification({
      ownerId: a.owner_id,
      type: "appointment_missed",
      title: `No-show: ${a.customer_name || a.customer_phone || "customer"}`,
      body: `${a.title || "Meeting"} did not happen. Mark outcome or reschedule.`,
      link: `/appointments?focus=${a.id}`,
      metadata: { appointment_id: a.id, contact_id: a.contact_id },
    });
    if (a.contact_id) {
      await supabaseAdmin.from("lead_reminders").insert({
        owner_id: a.owner_id,
        contact_id: a.contact_id,
        title: `Reschedule no-show: ${a.customer_name || a.customer_phone || "customer"}`,
        note: `Missed ${a.title || "meeting"} scheduled at ${new Date(a.scheduled_at!).toLocaleString()}.`,
        due_at: new Date(now + 2 * 3600_000).toISOString(),
        reminder_type: "missed_appointment",
        status: "pending",
      });
      await supabaseAdmin.from("lead_activities").insert({
        owner_id: a.owner_id,
        contact_id: a.contact_id,
        activity_type: "appointment_missed",
        description: `No-show: ${a.title || "meeting"}`,
        metadata: { appointment_id: a.id } as any,
      });
    }
    missed++;
  }

  return { sent24, sent1, sent_at_time: sent0, followups, missed, agent_notified: agentNotified };
}

// Escalation: any contact in 7d stage with reminders.escalated_at NULL gets
// an internal "Escalate this lead" reminder for the assigned agent / admin.
export async function runEscalations() {
  const nowIso = new Date().toISOString();
  const { data: stale } = await supabaseAdmin.from("contacts")
    .select("id, owner_id, name, phone, assigned_agent, followup_stage, last_followup_at")
    .eq("followup_stage", "stopped")
    .limit(50);

  let created = 0;
  const perOwner = new Map<string, Array<{ name: string; phone: string }>>();

  for (const c of stale ?? []) {
    const { data: existing } = await supabaseAdmin.from("lead_reminders")
      .select("id").eq("contact_id", c.id).eq("reminder_type", "escalation")
      .eq("status", "pending").maybeSingle();
    if (existing) continue;

    // Internal reminder row for the assigned agent's task list.
    await supabaseAdmin.from("lead_reminders").insert({
      owner_id: c.owner_id,
      contact_id: c.id,
      assigned_agent: c.assigned_agent,
      title: `⚠ Escalate: ${c.name || c.phone} not responding`,
      note: "All automated follow-ups (1h/24h/72h/7d) exhausted. Manual outreach needed.",
      due_at: nowIso,
      reminder_type: "escalation",
      escalated_at: nowIso,
      status: "pending",
    });
    // Primary: in-app notification for the workspace.
    await emitNotification({
      ownerId: c.owner_id,
      type: "escalation",
      title: `⚠ Escalate: ${c.name || c.phone || "lead"} not responding`,
      body: "All automated follow-ups exhausted. Manual outreach needed.",
      link: `/contacts?focus=${c.id}`,
      metadata: { contact_id: c.id, assigned_agent: c.assigned_agent },
    });

    created++;

    const arr = perOwner.get(c.owner_id) ?? [];
    arr.push({ name: c.name ?? "—", phone: c.phone ?? "—" });
    perOwner.set(c.owner_id, arr);
  }

  // Per-owner digest: PRIMARY channels are email + WhatsApp to the owner.
  // External Slack/Teams/Zapier webhook is an OPTIONAL extra copy.
  let emailsSent = 0, waSent = 0, webhooksSent = 0;
  for (const [ownerId, items] of perOwner) {
    const { data: prof } = await supabaseAdmin.from("business_profiles")
      .select("escalation_webhook_url, business_name, support_email, phone, notification_prefs")
      .eq("owner_id", ownerId).maybeSingle();
    const p: any = prof ?? {};
    const prefs = (p.notification_prefs ?? {}) as Record<string, boolean>;
    const count = items.length;
    const subject = `🚨 SML Solutions: ${count} stalled lead${count === 1 ? "" : "s"} need attention`;
    const lines = items.slice(0, 20).map((i) => `• ${i.name} — ${i.phone}`).join("\n");
    const plain = `${count} lead${count === 1 ? " has" : "s have"} exhausted all automated follow-ups and need manual outreach:\n\n${lines}\n\nOpen SML Solutions → Contacts to take action.`;

    // 1) Email to support inbox (default on; opt-out via email_escalation=false)
    if (p.support_email && prefs.email_escalation !== false) {
      const r = await sendOwnerEmail(ownerId, p.support_email, subject, { text: plain });
      if (!("skipped" in r) || !r.skipped) emailsSent++;
    }

    // 2) WhatsApp to owner phone (best-effort; silent if WA not configured)
    if (p.phone) {
      try {
        await sendOwnerWhatsApp(ownerId, p.phone, `🚨 SML Solutions SLA digest — ${count} stalled lead${count === 1 ? "" : "s"}:\n${lines}`);
        waSent++;
      } catch (e) {
        console.warn("[escalations] WA digest skipped:", (e as Error).message);
      }
    }

    // 3) OPTIONAL external webhook (Slack/Teams/Zapier compatible).
    const url = p.escalation_webhook_url as string | undefined;
    if (url) {
      const text = `🚨 *SML Solutions SLA digest* — ${count} stalled lead${count === 1 ? "" : "s"} need manual outreach\n${items.slice(0, 20).map((i) => `• *${i.name}* — ${i.phone}`).join("\n")}`;
      try {
        await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
        });
        webhooksSent++;
      } catch (e) {
        console.error("[escalations] webhook post failed", e);
      }
    }
  }

  return { escalations_created: created, emails_sent: emailsSent, whatsapp_sent: waSent, webhooks_sent: webhooksSent };
}

// Delay warnings — emits a one-time `reminder_overdue` in-app notification for
// any manual reminder still pending past its due_at. Dedup via the notifications
// table (metadata.reminder_id).
export async function runOverdueReminderWarnings(limit = 100) {
  const nowIso = new Date().toISOString();
  const { data: overdue } = await supabaseAdmin
    .from("lead_reminders")
    .select("id, owner_id, contact_id, title, due_at, assigned_agent")
    .eq("status", "pending")
    .lt("due_at", nowIso)
    .limit(limit);

  let notified = 0;
  for (const r of overdue ?? []) {
    const { data: existing } = await supabaseAdmin
      .from("notifications")
      .select("id")
      .eq("owner_id", r.owner_id)
      .eq("type", "reminder_overdue")
      .contains("metadata", { reminder_id: r.id })
      .limit(1)
      .maybeSingle();
    if (existing) continue;
    await emitNotification({
      ownerId: r.owner_id,
      type: "reminder_overdue",
      title: `⏰ Overdue reminder: ${r.title}`,
      body: `Was due ${new Date(r.due_at as string).toLocaleString()}.`,
      link: r.contact_id ? `/contacts?focus=${r.contact_id}` : "/reminders",
      metadata: { reminder_id: r.id, contact_id: r.contact_id, assigned_agent: r.assigned_agent },
    });
    notified++;
  }
  return { overdue_notified: notified };
}



