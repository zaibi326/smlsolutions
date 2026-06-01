// Voice ingestion: stores Twilio recording + transcript and creates a conversation row.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export async function ingestTwilioCall(args: {
  ownerId: string;
  callSid: string;
  from: string;
  to: string;
  direction: "inbound" | "outbound";
  recordingUrl?: string;
  durationSec?: number;
  transcript?: string;
}) {
  // Match or create contact by phone
  const phone = args.direction === "inbound" ? args.from : args.to;
  let contactId: string | null = null;
  if (phone) {
    const { data: existing } = await supabaseAdmin
      .from("contacts").select("id").eq("owner_id", args.ownerId).eq("phone", phone).maybeSingle();
    if (existing) contactId = existing.id;
    else {
      const { data: c } = await supabaseAdmin
        .from("contacts").insert({
          owner_id: args.ownerId,
          name: phone,
          phone,
          channel: "voice",
          lead_source: "voice_call",
        }).select("id").single();
      contactId = c?.id ?? null;
    }
  }

  await supabaseAdmin.from("call_recordings").insert({
    owner_id: args.ownerId,
    contact_id: contactId,
    call_sid: args.callSid,
    recording_url: args.recordingUrl ?? null,
    duration_sec: args.durationSec ?? null,
    transcript: args.transcript ?? null,
    direction: args.direction,
    from_number: args.from,
    to_number: args.to,
  });

  return { ok: true, contactId };
}

// SCAFFOLD — outbound voice (Phase 12+). Not wired to UI yet.
// Stub interface so future Twilio Voice + ElevenLabs realtime can plug in
// without rewriting callers.
export interface OutboundCallArgs {
  ownerId: string;
  contactId?: string;
  to: string;
  scriptPrompt?: string;
}
export async function placeOutboundCall(_args: OutboundCallArgs): Promise<{ callSid: string } | { skipped: true; reason: string }> {
  return { skipped: true, reason: "outbound_voice_not_enabled" };
}
