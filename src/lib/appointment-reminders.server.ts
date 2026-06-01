// Appointment reminder + post-meeting follow-up engine.
// Cron-callable. Sends 24h and 1h before-meeting WhatsApp reminders, and
// 2h after a completed meeting creates a follow-up reminder for the agent.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendTwilioWhatsApp, sendMetaWhatsApp, callAI } from "@/lib/ai.server";
import { sendOwnerEmail } from "@/lib/email-sender.server";
import { sendOwnerWhatsApp } from "@/lib/whatsapp-sender.server";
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


async function sendWa(ownerId: string, to: string, body: string) {
  const { data: settings } = await supabaseAdmin
    .from("whatsapp_settings").select("*").eq("owner_id", ownerId).maybeSingle();
  if (!settings) return false;
  const provider = settings.provider === "meta" ? "meta" : "twilio";
  try {
    if (provider === "twilio" && settings.twilio_account_sid && settings.twilio_auth_token && settings.twilio_phone_number) {
      await sendTwilioWhatsApp({
        accountSid: settings.twilio_account_sid, authToken: settings.twilio_auth_token,
        fromNumber: settings.twilio_phone_number, to, body,
      });
      return true;
    }
    if (provider === "meta" && settings.meta_access_token && settings.meta_phone_number_id) {
      await sendMetaWhatsApp({
        accessToken: settings.meta_access_token, phoneNumberId: settings.meta_phone_number_id,
        to, body,
      });
      return true;
    }
  } catch (e) {
    console.error("[appointment-reminder] send failed:", e);
  }
  return false;
}

export async function runAppointmentReminders() {
  const now = Date.now();
  const in24h = new Date(now + 24 * 60 * 60 * 1000).toISOString();
  const in1h = new Date(now + 60 * 60 * 1000).toISOString();
  const nowIso = new Date(now).toISOString();
  const past2h = new Date(now - 2 * 60 * 60 * 1000).toISOString();

  // --- 24h reminders: scheduled within next 23-25 hours, not yet sent
  const { data: due24 } = await supabaseAdmin.from("appointments")
    .select("id, owner_id, customer_phone, customer_email, customer_name, scheduled_at, title")
    .in("status", ["requested", "confirmed"])
    .is("reminder_sent_24h_at", null)
    .gte("scheduled_at", new Date(now + 23 * 60 * 60 * 1000).toISOString())
    .lte("scheduled_at", in24h)
    .limit(50);

  // --- 1h reminders: scheduled within next 50-70 minutes, not yet sent
  const { data: due1 } = await supabaseAdmin.from("appointments")
    .select("id, owner_id, customer_phone, customer_email, customer_name, scheduled_at, title")
    .in("status", ["requested", "confirmed"])
    .is("reminder_sent_1h_at", null)
    .gte("scheduled_at", new Date(now + 50 * 60 * 1000).toISOString())
    .lte("scheduled_at", in1h)
    .limit(50);

  // --- Post-meeting follow-ups: completed >=2h ago, follow-up reminder not yet created
  const { data: dueFollowup } = await supabaseAdmin.from("appointments")
    .select("id, owner_id, customer_name, customer_phone, customer_email, contact_id, scheduled_at")
    .eq("status", "completed")
    .is("followup_sent_at", null)
    .lte("scheduled_at", past2h)
    .limit(50);

  let sent24 = 0, sent1 = 0, followups = 0;

  for (const a of due24 ?? []) {
    if (a.customer_phone && a.scheduled_at) {
      const when = new Date(a.scheduled_at).toLocaleString();
      const body = `Hi ${a.customer_name || "there"} 👋 Just a reminder about our ${a.title || "meeting"} tomorrow at ${when}. Looking forward to it!`;
      await sendWa(a.owner_id, a.customer_phone, body);
    }
    if (a.customer_email && a.scheduled_at) {
      const when = new Date(a.scheduled_at).toLocaleString();
      await sendOwnerEmail(a.owner_id, a.customer_email, `Reminder: ${a.title || "meeting"} tomorrow`, {
        text: `Hi ${a.customer_name || "there"},\n\nJust a friendly reminder about our ${a.title || "meeting"} tomorrow at ${when}.\n\nLooking forward to it!`,
      });
    }
    await supabaseAdmin.from("appointments")
      .update({ reminder_sent_24h_at: nowIso }).eq("id", a.id);
    sent24++;
  }

  for (const a of due1 ?? []) {
    if (a.customer_phone && a.scheduled_at) {
      const when = new Date(a.scheduled_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const body = `Hi ${a.customer_name || "there"} — quick reminder, our ${a.title || "meeting"} starts at ${when}. See you soon!`;
      await sendWa(a.owner_id, a.customer_phone, body);
    }
    if (a.customer_email && a.scheduled_at) {
      const when = new Date(a.scheduled_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      await sendOwnerEmail(a.owner_id, a.customer_email, `Starting soon: ${a.title || "meeting"} at ${when}`, {
        text: `Hi ${a.customer_name || "there"},\n\nQuick reminder — our ${a.title || "meeting"} starts at ${when}.\n\nSee you soon!`,
      });
    }
    await supabaseAdmin.from("appointments")
      .update({ reminder_sent_1h_at: nowIso }).eq("id", a.id);
    sent1++;
  }

  for (const a of dueFollowup ?? []) {
    if (!a.contact_id) {
      await supabaseAdmin.from("appointments")
        .update({ followup_sent_at: nowIso }).eq("id", a.id);
      continue;
    }
    await supabaseAdmin.from("lead_reminders").insert({
      owner_id: a.owner_id,
      contact_id: a.contact_id,
      title: `Follow up with ${a.customer_name || a.customer_phone || "customer"}`,
      note: `Meeting completed on ${a.scheduled_at ? new Date(a.scheduled_at).toLocaleDateString() : "recently"}. Check in on next steps.`,
      due_at: new Date(now + 2 * 60 * 60 * 1000).toISOString(),
      reminder_type: "post_meeting",
      status: "pending",
    });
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

  return { sent24, sent1, followups, missed };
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
    const subject = `🚨 Inboxly: ${count} stalled lead${count === 1 ? "" : "s"} need attention`;
    const lines = items.slice(0, 20).map((i) => `• ${i.name} — ${i.phone}`).join("\n");
    const plain = `${count} lead${count === 1 ? " has" : "s have"} exhausted all automated follow-ups and need manual outreach:\n\n${lines}\n\nOpen Inboxly → Contacts to take action.`;

    // 1) Email to support inbox (default on; opt-out via email_escalation=false)
    if (p.support_email && prefs.email_escalation !== false) {
      const r = await sendOwnerEmail(ownerId, p.support_email, subject, { text: plain });
      if (!("skipped" in r) || !r.skipped) emailsSent++;
    }

    // 2) WhatsApp to owner phone (best-effort; silent if WA not configured)
    if (p.phone) {
      try {
        await sendOwnerWhatsApp(ownerId, p.phone, `🚨 Inboxly SLA digest — ${count} stalled lead${count === 1 ? "" : "s"}:\n${lines}`);
        waSent++;
      } catch (e) {
        console.warn("[escalations] WA digest skipped:", (e as Error).message);
      }
    }

    // 3) OPTIONAL external webhook (Slack/Teams/Zapier compatible).
    const url = p.escalation_webhook_url as string | undefined;
    if (url) {
      const text = `🚨 *Inboxly SLA digest* — ${count} stalled lead${count === 1 ? "" : "s"} need manual outreach\n${items.slice(0, 20).map((i) => `• *${i.name}* — ${i.phone}`).join("\n")}`;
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



