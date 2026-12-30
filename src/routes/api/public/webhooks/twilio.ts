// Twilio WhatsApp inbound webhook → enqueue into shared pipeline
import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { enqueueInbound, log } from "@/lib/whatsapp-pipeline.server";
import { formToRecord, verifyTwilioSignature } from "@/lib/webhook-verify.server";

async function findSettingsForTwilioNumber(toNumber: string) {
  const cleaned = toNumber.replace("whatsapp:", "");
  const { data } = await supabaseAdmin.from("whatsapp_settings").select("*").eq("provider", "twilio");
  for (const row of data ?? []) {
    if ((row.twilio_wa_phone_number ?? "").replace("whatsapp:", "") === cleaned) return row;
    if ((row.twilio_phone_number ?? "").replace("whatsapp:", "") === cleaned) return row;
  }
  // Unknown number: only safe to guess when there is a single workspace,
  // otherwise the message would land in another company's inbox.
  const { data: all } = await supabaseAdmin.from("whatsapp_settings").select("*").limit(2);
  return all?.length === 1 ? all[0] : null;
}

export const Route = createFileRoute("/api/public/webhooks/twilio")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const formData = await request.formData();
          const from = String(formData.get("From") ?? "");
          const to = String(formData.get("To") ?? "");
          const body = String(formData.get("Body") ?? "");
          const numMedia = Number(formData.get("NumMedia") ?? 0);
          const mediaUrl = numMedia > 0 ? String(formData.get("MediaUrl0") ?? "") : undefined;
          const mediaType = numMedia > 0 ? String(formData.get("MediaContentType0") ?? "") : undefined;
          const providerMessageId = String(formData.get("MessageSid") ?? "") || undefined;

          if (!from) return new Response("Missing From", { status: 400 });
          const settings = await findSettingsForTwilioNumber(to);
          if (!settings) return new Response("<Response/>", { headers: { "Content-Type": "text/xml" } });

          const tokens = [settings.twilio_wa_auth_token, settings.twilio_auth_token].filter(Boolean) as string[];
          const fields = formToRecord(formData);
          if (tokens.length && !tokens.some((t) => verifyTwilioSignature(request, fields, t))) {
            await log(settings.owner_id, "error", "twilio", "Rejected an inbound message: the Twilio signature did not match. Check the Auth Token in Settings.");
            return new Response("Forbidden", { status: 403 });
          }

          await supabaseAdmin.from("whatsapp_settings")
            .update({ twilio_last_inbound_at: new Date().toISOString() })
            .eq("owner_id", settings.owner_id);

          try {
            await enqueueInbound({ provider: "twilio", settings, fromPhone: from, body, mediaUrl, mediaType, providerMessageId });
          } catch (e) {
            console.error("Twilio enqueue error:", e);
            await log(settings.owner_id, "error", "twilio", `Pipeline error: ${(e as Error).message}`);
          }

          return new Response("<Response/>", { headers: { "Content-Type": "text/xml" } });
        } catch (e) {
          console.error("Twilio webhook error:", e);
          return new Response("<Response/>", { status: 200, headers: { "Content-Type": "text/xml" } });
        }
      },
    },
  },
});
