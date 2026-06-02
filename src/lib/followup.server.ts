// Follow-up automation engine.
// Cron-callable. For each contact whose `next_followup_at` has passed and
// whose conversation is still in AI mode with no inbound since the last
// touch, generate a polite AI follow-up, send via the user's WhatsApp
// provider, log activity, and advance to the next stage.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { generateAIResponse, type ChatMsg } from "@/lib/ai.server";
import { sendOwnerMessageRouted } from "@/lib/comms-router.server";

// Stage → next stage + delay until the *next* follow-up
const STAGE_FLOW: Record<string, { next: string; delayMs: number | null }> = {
  "1h":  { next: "24h", delayMs: 23 * 60 * 60 * 1000 },
  "24h": { next: "72h", delayMs: 48 * 60 * 60 * 1000 },
  "72h": { next: "7d",  delayMs: 4 * 24 * 60 * 60 * 1000 },
  "7d":  { next: "stopped", delayMs: null },
};

const STAGE_HUMAN: Record<string, string> = {
  "1h": "1 hour", "24h": "1 day", "72h": "3 days", "7d": "1 week",
};

export function scheduleFirstFollowupPatch() {
  return {
    followup_stage: "1h",
    next_followup_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    last_followup_at: null,
  };
}

export function resetFollowupPatch() {
  return {
    followup_stage: "none",
    next_followup_at: null,
  };
}

export async function runDueFollowups(limit = 20) {
  const nowIso = new Date().toISOString();
  const { data: due } = await supabaseAdmin
    .from("contacts")
    .select("id, owner_id, phone, name, followup_stage, last_followup_at, lead_source, service_interest")
    .lte("next_followup_at", nowIso)
    .in("followup_stage", ["1h", "24h", "72h", "7d"])
    .order("next_followup_at", { ascending: true })
    .limit(limit);

  const results: any[] = [];
  for (const c of due ?? []) {
    try {
      // Find the conversation
      const { data: convo } = await supabaseAdmin.from("conversations").select("*")
        .eq("owner_id", c.owner_id).eq("contact_id", c.id).maybeSingle();
      if (!convo || convo.mode !== "ai" || convo.status !== "open") {
        await supabaseAdmin.from("contacts").update(resetFollowupPatch()).eq("id", c.id);
        continue;
      }

      // If the user replied since the last follow-up was scheduled, skip + reset
      const { data: lastInbound } = await supabaseAdmin.from("messages")
        .select("created_at").eq("conversation_id", convo.id).eq("direction", "inbound")
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      const lastTouch = c.last_followup_at ?? convo.last_message_at;
      if (lastInbound && lastTouch && new Date(lastInbound.created_at) > new Date(lastTouch)) {
        await supabaseAdmin.from("contacts").update(resetFollowupPatch()).eq("id", c.id);
        continue;
      }

      // Stop the nurture sequence if an appointment has been booked/scheduled.
      const { data: appt } = await supabaseAdmin.from("appointments")
        .select("id, status")
        .eq("contact_id", c.id)
        .in("status", ["requested", "scheduled", "confirmed", "completed"])
        .limit(1).maybeSingle();
      if (appt) {
        await supabaseAdmin.from("contacts").update(resetFollowupPatch()).eq("id", c.id);
        continue;
      }


      // Build a short, polite follow-up using last 20 messages for context
      const [{ data: settings }, { data: hist }, { data: biz }] = await Promise.all([
        supabaseAdmin.from("whatsapp_settings").select("*").eq("owner_id", c.owner_id).maybeSingle(),
        supabaseAdmin.from("messages").select("direction, content, transcription")
          .eq("conversation_id", convo.id).order("created_at", { ascending: true }).limit(20),
        supabaseAdmin.from("business_profiles").select("business_name, ai_tone, ai_language").eq("owner_id", c.owner_id).maybeSingle(),
      ]);
      if (!settings) continue;

      const stage = c.followup_stage ?? "1h";
      const stageLabel = STAGE_HUMAN[stage] ?? "a while";
      const sys = `You are writing a SHORT polite WhatsApp follow-up on behalf of ${biz?.business_name ?? "the business"} because the lead has not replied in about ${stageLabel}. Tone: ${biz?.ai_tone ?? "friendly"}. Language: ${biz?.ai_language ?? "match the previous conversation language"}. Keep it 1-3 lines max, no greetings repetition, gently re-engage with one soft question or CTA. Do NOT mention this is a follow-up reminder. Never reveal you are an AI.`;
      const convoMsgs: ChatMsg[] = (hist ?? []).map((m) => ({
        role: (m.direction === "inbound" ? "user" : "assistant") as "user" | "assistant",
        content: m.transcription ? `[voice] ${m.transcription}` : (m.content ?? ""),
      }));
      const reply = await generateAIResponse(
        [{ role: "system", content: sys }, ...convoMsgs, { role: "user", content: "[SYSTEM: silence — write the follow-up now]" }],
        { ai_provider: settings.ai_provider, ai_api_key: settings.ai_api_key, ai_model: settings.ai_model },
      );
      if (!reply.trim()) continue;

      // Persist + send
      await supabaseAdmin.from("messages").insert({
        conversation_id: convo.id, owner_id: c.owner_id, direction: "outbound", sender: "ai",
        type: "text", content: reply, status: "sent", metadata: { followup_stage: c.followup_stage },
      });
      await supabaseAdmin.from("conversations").update({
        last_message_at: new Date().toISOString(),
        last_message_preview: reply.slice(0, 120),
      }).eq("id", convo.id);

      const provider = settings.provider === "meta" ? "meta" : "twilio";
      if (provider === "twilio" && settings.twilio_account_sid && settings.twilio_auth_token && settings.twilio_phone_number) {
        await sendTwilioWhatsApp({
          accountSid: settings.twilio_account_sid, authToken: settings.twilio_auth_token,
          fromNumber: settings.twilio_phone_number, to: c.phone, body: reply,
        });
      } else if (provider === "meta" && settings.meta_access_token && settings.meta_phone_number_id) {
        await sendMetaWhatsApp({
          accessToken: settings.meta_access_token, phoneNumberId: settings.meta_phone_number_id,
          to: c.phone, body: reply,
        });
      }

      await supabaseAdmin.from("lead_activities").insert({
        owner_id: c.owner_id, contact_id: c.id, activity_type: "followup_sent",
        description: `Auto follow-up (${stage}) sent`, metadata: { stage, preview: reply.slice(0, 200) },
      });
      await supabaseAdmin.from("provider_logs").insert({
        owner_id: c.owner_id, level: "info", source: "followup",
        message: `🔁 Auto follow-up sent (${stage}) → ${c.phone}`,
        metadata: { contact_id: c.id, preview: reply.slice(0, 160) },
      });

      // Advance stage
      const flow = STAGE_FLOW[stage];
      const nextStage = flow?.next ?? "stopped";
      const nextAt = flow?.delayMs ? new Date(Date.now() + flow.delayMs).toISOString() : null;
      await supabaseAdmin.from("contacts").update({
        followup_stage: nextStage,
        next_followup_at: nextAt,
        last_followup_at: new Date().toISOString(),
      }).eq("id", c.id);

      results.push({ contact_id: c.id, stage, ok: true });
    } catch (e) {
      results.push({ contact_id: c.id, ok: false, error: (e as Error).message });
    }
  }
  return { picked: due?.length ?? 0, results };
}

// G5 — Inactive lead detection. Flags contacts with no inbound activity for 14d
// (and not in a sequence stage). Creates an in-app notification once per contact,
// tracked via contacts.inactive_flagged_at.
export async function runInactiveLeadScan(limit = 100) {
  const cutoff = new Date(Date.now() - 14 * 86400_000).toISOString();
  const { data: stale } = await supabaseAdmin
    .from("contacts")
    .select("id, owner_id, name, phone, last_contacted_at, lead_stage")
    .lt("last_contacted_at", cutoff)
    .is("inactive_flagged_at", null)
    .not("lead_stage", "in", "(won,lost)")
    .in("followup_stage", ["none", "stopped"])
    .limit(limit);
  let flagged = 0;
  for (const c of stale ?? []) {
    await supabaseAdmin.from("contacts")
      .update({ inactive_flagged_at: new Date().toISOString() })
      .eq("id", c.id);
    await supabaseAdmin.from("notifications").insert({
      owner_id: c.owner_id,
      type: "inactive_lead",
      title: `Inactive lead: ${c.name || c.phone}`,
      body: `No contact in 14+ days. Consider re-engaging or marking lost.`,
      link: `/contacts?focus=${c.id}`,
      metadata: { contact_id: c.id } as any,
    });
    flagged++;
  }
  return { flagged };
}
