// Meta WhatsApp Cloud API webhook → enqueue into shared pipeline
import { createFileRoute } from "@tanstack/react-router";
import type { Database } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { enqueueInbound, log } from "@/lib/whatsapp-pipeline.server";

type MessageUpdate = Database["public"]["Tables"]["messages"]["Update"];

async function findSettingsForMeta(phoneNumberId?: string, wabaId?: string) {
  if (!phoneNumberId && !wabaId) return null;

  // 1. Primary lookup: phone_number_id across both meta and connector fields
  if (phoneNumberId) {
    const { data: byPhone } = await supabaseAdmin
      .from("whatsapp_settings")
      .select("*")
      .or(`meta_phone_number_id.eq.${phoneNumberId},connector_phone_number_id.eq.${phoneNumberId}`)
      .limit(1)
      .maybeSingle();
    if (byPhone) return byPhone;
  }

  // 2. Secondary lookup: WABA ID (Meta Business Account ID)
  if (wabaId) {
    const { data: byWaba } = await supabaseAdmin
      .from("whatsapp_settings")
      .select("*")
      .or(`meta_business_account_id.eq.${wabaId},connector_waba_id.eq.${wabaId}`)
      .limit(1)
      .maybeSingle();
    if (byWaba) return byWaba;
  }

  // STRICT MULTI-TENANT ISOLATION:
  // If no workspace is registered with this phone number or WABA, NEVER route
  // to another tenant's workspace or fallback to the first row in the database.
  return null;
}

async function fetchMetaMediaUrl(mediaId: string, token: string): Promise<string | null> {
  const r = await fetch(`https://graph.facebook.com/v20.0/${mediaId}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const j = await r.json();
  return j.url ?? null;
}

export const Route = createFileRoute("/api/public/webhooks/meta")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const mode = url.searchParams.get("hub.mode");
        const token = url.searchParams.get("hub.verify_token");
        const challenge = url.searchParams.get("hub.challenge");

        // Health check (no params) — browser visits get 200 instead of "Forbidden"
        if (!mode && !token && !challenge) {
          return new Response(
            "Meta WhatsApp webhook endpoint is live. Waiting for Meta verification request.",
            { status: 200, headers: { "Content-Type": "text/plain" } },
          );
        }

        if (mode !== "subscribe" || !token) {
          return new Response("Forbidden: invalid mode or missing token", { status: 403 });
        }

        // 1) Platform environment variable fallback
        const envToken = process.env.META_VERIFY_TOKEN;
        if (envToken && token === envToken) {
          return new Response(challenge ?? "ok", {
            status: 200,
            headers: { "Content-Type": "text/plain" },
          });
        }

        // 2) Match against any saved workspace's webhook_verify_token
        const { data: rows } = await supabaseAdmin
          .from("whatsapp_settings")
          .select("owner_id, webhook_verify_token");
        const match = (rows ?? []).find((r) => r.webhook_verify_token === token);
        if (match) {
          await supabaseAdmin
            .from("whatsapp_settings")
            .update({ meta_webhook_verified_at: new Date().toISOString(), meta_status: "connected" })
            .eq("owner_id", match.owner_id);
          await log(match.owner_id, "info", "meta", "✅ Webhook verified by Meta", { challenge });
          return new Response(challenge ?? "ok", {
            status: 200,
            headers: { "Content-Type": "text/plain" },
          });
        }

        return new Response("Forbidden", { status: 403 });
      },

      POST: async ({ request }) => {
        try {
          const body = await request.json();
          const entries = body?.entry ?? [];

          for (const entry of entries) {
            const wabaId = entry.id;

            for (const change of entry.changes ?? []) {
              const value = change.value ?? {};
              const phoneNumberId = value.metadata?.phone_number_id;

              // Handle message delivery status updates (sent / delivered / read / failed)
              for (const st of value.statuses ?? []) {
                if (!st?.id) continue;
                const patch: MessageUpdate = { status: st.status };
                if (st.status === "delivered" || st.status === "read") patch.delivered_at = new Date().toISOString();
                if (st.status === "failed") patch.failed_reason = JSON.stringify(st.errors ?? []).slice(0, 500);
                await supabaseAdmin.from("messages").update(patch).eq("provider_message_id", st.id);
              }

              // Route inbound messages
              const messages = value.messages ?? [];
              if (messages.length === 0) continue;

              const settings = await findSettingsForMeta(phoneNumberId, wabaId);
              if (!settings) {
                console.warn(
                  `[meta-webhook] Unrouted message: No workspace found for phone_number_id=${phoneNumberId}, waba_id=${wabaId}`,
                );
                continue;
              }

              await supabaseAdmin.from("whatsapp_settings")
                .update({ meta_last_inbound_at: new Date().toISOString() })
                .eq("owner_id", settings.owner_id);

              const token = settings.meta_access_token;
              for (const m of messages) {
                const from = m.from as string;
                let text = m.text?.body ?? "";
                let mediaUrl: string | undefined;
                let mediaType: string | undefined;

                if (m.image?.id && token) {
                  mediaUrl = (await fetchMetaMediaUrl(m.image.id, token)) ?? undefined;
                  mediaType = m.image.mime_type ?? "image/jpeg";
                  text = m.image.caption ?? text;
                } else if (m.audio?.id && token) {
                  mediaUrl = (await fetchMetaMediaUrl(m.audio.id, token)) ?? undefined;
                  mediaType = m.audio.mime_type ?? "audio/ogg";
                } else if (m.document?.id && token) {
                  mediaUrl = (await fetchMetaMediaUrl(m.document.id, token)) ?? undefined;
                  mediaType = m.document.mime_type ?? "application/pdf";
                  text = m.document.caption ?? text;
                }

                try {
                  await enqueueInbound({
                    provider: "meta",
                    settings,
                    fromPhone: from,
                    body: text,
                    mediaUrl,
                    mediaType,
                    providerMessageId: m.id,
                  });
                } catch (e) {
                  console.error("[meta-webhook] Enqueue error:", e);
                  await log(settings.owner_id, "error", "meta", `Pipeline error: ${(e as Error).message}`);
                }
              }
            }
          }
          return new Response("ok", { status: 200 });
        } catch (e) {
          console.error("Meta webhook error:", e);
          return new Response("ok", { status: 200 });
        }
      },
    },
  },
});
