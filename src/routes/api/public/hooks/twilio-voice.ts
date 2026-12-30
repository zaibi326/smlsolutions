// Twilio voice callback: ingests call + recording into the workspace.
// Requires a matching owner_id query param (set when configuring the Twilio webhook).
import { createFileRoute } from "@tanstack/react-router";
import { ingestTwilioCall } from "@/lib/voice.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { formToRecord, verifyTwilioSignature } from "@/lib/webhook-verify.server";

export const Route = createFileRoute("/api/public/hooks/twilio-voice")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const url = new URL(request.url);
        const ownerId = url.searchParams.get("owner_id");
        if (!ownerId) return new Response("missing owner_id", { status: 400 });

        const form = await request.formData();
        const { data: settings } = await supabaseAdmin.from("whatsapp_settings")
          .select("twilio_auth_token, twilio_wa_auth_token").eq("owner_id", ownerId).maybeSingle();
        const tokens = [settings?.twilio_auth_token, settings?.twilio_wa_auth_token].filter(Boolean) as string[];
        const fields = formToRecord(form);
        if (!tokens.some((t) => verifyTwilioSignature(request, fields, t))) {
          return new Response("Forbidden", { status: 403 });
        }
        const callSid = String(form.get("CallSid") ?? "");
        const from = String(form.get("From") ?? "");
        const to = String(form.get("To") ?? "");
        const direction = String(form.get("Direction") ?? "inbound").includes("outbound")
          ? "outbound" : "inbound";
        const recordingUrl = form.get("RecordingUrl") ? String(form.get("RecordingUrl")) : undefined;
        const duration = form.get("RecordingDuration") ? Number(form.get("RecordingDuration")) : undefined;
        const transcript = form.get("TranscriptionText") ? String(form.get("TranscriptionText")) : undefined;

        if (!callSid) return new Response("missing CallSid", { status: 400 });

        try {
          await ingestTwilioCall({ ownerId, callSid, from, to, direction, recordingUrl, durationSec: duration, transcript });
        } catch (e) {
          console.error("[twilio-voice] ingest failed:", (e as Error).message);
        }

        // Respond with empty TwiML to acknowledge.
        return new Response(`<?xml version="1.0" encoding="UTF-8"?><Response/>`, {
          headers: { "Content-Type": "text/xml" },
        });
      },
    },
  },
});
