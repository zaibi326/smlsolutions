// Meta WhatsApp Cloud API webhook → enqueue into shared pipeline
import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { enqueueInbound, log } from "@/lib/whatsapp-pipeline.server";

async function findSettingsForMeta(phoneNumberId: string) {
  const { data } = await supabaseAdmin.from("whatsapp_settings").select("*").eq("provider", "meta");
  for (const row of data ?? []) {
    if (row.meta_phone_number_id === phoneNumberId) return row;
  }
  const { data: first } = await supabaseAdmin.from("whatsapp_settings").select("*").limit(1).maybeSingle();
  return first;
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

        // 1) Env fallback (works even before any settings row exists)
        const envToken = process.env.META_VERIFY_TOKEN;
        if (envToken && token === envToken) {
          return new Response(challenge ?? "ok", {
            status: 200,
            headers: { "Content-Type": "text/plain" },
          });
        }

        // 2) Match against any saved whatsapp_settings row (any provider)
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
            for (const change of entry.changes ?? []) {
              const value = change.value ?? {};
              const phoneNumberId = value.metadata?.phone_number_id;
              if (!phoneNumberId) continue;
              const settings = await findSettingsForMeta(phoneNumberId);
              if (!settings) continue;
              await supabaseAdmin.from("whatsapp_settings")
                .update({ meta_last_inbound_at: new Date().toISOString() })
                .eq("owner_id", settings.owner_id);

              const token = settings.meta_access_token;
              for (const m of value.messages ?? []) {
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
                  await enqueueInbound({ provider: "meta", settings, fromPhone: from, body: text, mediaUrl, mediaType, providerMessageId: m.id });
                } catch (e) {
                  console.error("Meta enqueue error:", e);
                  await log(settings.owner_id, "error", "meta", `Pipeline error: ${(e as Error).message}`);
                }
              }
            }
          }
          return new Response("ok");
        } catch (e) {
          console.error("Meta webhook error:", e);
          return new Response("ok");
        }
      },
    },
  },
});
