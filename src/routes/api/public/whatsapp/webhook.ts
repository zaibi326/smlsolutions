// Lovable WhatsApp Business connector webhook receiver.
// Every verified delivery is stored in `whatsapp_webhook_events` first, then
// processed idempotently into the existing inbox pipeline (contacts,
// conversations, messages, automations) with provider = "connector".
import { createFileRoute } from "@tanstack/react-router";
import { verifyWebhookRequest } from "@lovable.dev/webhooks-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { enqueueInbound, log } from "@/lib/whatsapp-pipeline.server";

/**
 * Multi-tenant routing: match the workspace that owns this phone number id.
 * Only if no workspace claims it do we fall back to a workspace running on the
 * shared project-level connector key (the original connection).
 */
async function findConnectorSettings(phoneNumberId?: string) {
  const { data } = await supabaseAdmin
    .from("whatsapp_settings")
    .select("*")
    .eq("connector_enabled", true);
  const rows = (data ?? []) as any[];
  if (phoneNumberId) {
    const exact = rows.find((r) => r.connector_phone_number_id === phoneNumberId);
    if (exact) return exact;
  }
  const shared = rows.filter((r) => !r.connector_api_key);
  return shared.length === 1 ? shared[0] : null;
}

async function processPayload(body: any, ownerHint: { ownerId?: string }) {
  const change = body?.entry?.[0]?.changes?.[0];
  const value = change?.value ?? {};
  const phoneNumberId = value?.metadata?.phone_number_id as string | undefined;
  const settings = await findConnectorSettings(phoneNumberId);
  if (!settings) return; // connector not enabled for any workspace yet
  ownerHint.ownerId = settings.owner_id;

  // Delivery status callbacks
  for (const st of value.statuses ?? []) {
    if (!st?.id) continue;
    const patch: any = { status: st.status };
    if (st.status === "delivered" || st.status === "read") patch.delivered_at = new Date().toISOString();
    if (st.status === "failed") patch.failed_reason = JSON.stringify(st.errors ?? []).slice(0, 500);
    await supabaseAdmin.from("messages").update(patch).eq("provider_message_id", st.id);
  }

  if ((value.messages ?? []).length) {
    await supabaseAdmin
      .from("whatsapp_settings")
      .update({ connector_last_inbound_at: new Date().toISOString(), connector_status: "connected" })
      .eq("owner_id", settings.owner_id);
  }

  for (const m of value.messages ?? []) {
    const from = m.from as string;
    let text = m.text?.body ?? "";
    let mediaUrl: string | undefined;
    let mediaType: string | undefined;
    if (m.audio?.id) {
      // Voice note: download via gateway, archive privately, hand a signed URL to the pipeline
      // so it is transcribed and answered as voice in the customer's language.
      // A failure throws → event stays pending and the gateway retries.
      const { downloadConnectorMedia } = await import("@/lib/whatsapp-connector.server");
      const dl = await downloadConnectorMedia(m.audio.id, settings.connector_api_key);
      const mime = (dl.mime || m.audio.mime_type || "audio/ogg").split(";")[0];
      const ext = mime.includes("mpeg") ? "mp3" : mime.includes("mp4") ? "mp4" : mime.includes("wav") ? "wav" : "ogg";
      const path = `${settings.owner_id}/inbound/${m.id}.${ext}`;
      const up = await supabaseAdmin.storage.from("voice-notes").upload(path, dl.bytes, { contentType: mime, upsert: true });
      if (up.error) throw new Error(`voice upload failed: ${up.error.message}`);
      const signed = await supabaseAdmin.storage.from("voice-notes").createSignedUrl(path, 60 * 60 * 24 * 30);
      if (!signed.data?.signedUrl) throw new Error("voice signed url failed");
      mediaUrl = signed.data.signedUrl;
      mediaType = mime.startsWith("audio") ? mime : "audio/ogg";
      text = "";
    } else if (!text && (m.image || m.document || m.video)) {
      text = m.image?.caption || m.document?.caption || "[media received]";
      await log(settings.owner_id, "warn", "connector", "Media message received — processed as text", { type: m.type });
    }
    await enqueueInbound({
      provider: "connector",
      settings,
      fromPhone: from,
      body: text,
      mediaUrl,
      mediaType,
      providerMessageId: m.id,
    });
  }
}

export const Route = createFileRoute("/api/public/whatsapp/webhook")({
  server: {
    handlers: {
      GET: async () =>
        new Response("WhatsApp Business connector webhook endpoint is live.", {
          status: 200,
          headers: { "Content-Type": "text/plain" },
        }),

      POST: async ({ request }) => {
        const secret = process.env.WHATSAPP_API_KEY;
        if (!secret) return new Response("Connector not configured", { status: 500 });

        let verified: { body: string; payload: any };
        try {
          verified = await verifyWebhookRequest<any>({ req: request, secret, maxBodyBytes: 4 * 1024 * 1024 });
        } catch {
          return new Response("Unauthorized", { status: 401 });
        }

        const deliveryId = request.headers.get("X-Lovable-Delivery");
        const event = request.headers.get("X-Lovable-Event");
        if (!deliveryId || !event) return new Response("Missing delivery headers", { status: 400 });

        let payload: any = verified.payload;
        if (payload == null) {
          try {
            payload = JSON.parse(verified.body);
          } catch {
            payload = { raw: verified.body };
          }
        }

        // Durable inbox first
        const { data: existing } = await supabaseAdmin
          .from("whatsapp_webhook_events")
          .select("id, processed_at")
          .eq("delivery_id", deliveryId)
          .maybeSingle();

        if (existing?.processed_at) return new Response("ok");

        if (!existing) {
          const { error: insErr } = await supabaseAdmin.from("whatsapp_webhook_events").insert({
            delivery_id: deliveryId,
            event,
            payload,
          });
          if (insErr && !insErr.message.includes("duplicate")) {
            console.error("whatsapp webhook store failed", insErr);
            return new Response("Storage failure", { status: 500 });
          }
        }

        const ownerHint: { ownerId?: string } = {};
        try {
          await processPayload(payload, ownerHint);
          await supabaseAdmin
            .from("whatsapp_webhook_events")
            .update({ processed_at: new Date().toISOString(), processing_error: null, owner_id: ownerHint.ownerId ?? null })
            .eq("delivery_id", deliveryId);
          return new Response("ok");
        } catch (e) {
          await supabaseAdmin
            .from("whatsapp_webhook_events")
            .update({ processing_error: (e as Error).message, owner_id: ownerHint.ownerId ?? null })
            .eq("delivery_id", deliveryId);
          console.error("whatsapp webhook processing failed", e);
          return new Response("Processing failed", { status: 500 });
        }
      },
    },
  },
});
