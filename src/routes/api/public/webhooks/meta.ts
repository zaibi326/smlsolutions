// Meta WhatsApp Cloud API webhook
// GET: verification handshake. POST: inbound message events.
// Configure: https://<host>/api/public/webhooks/meta
import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { callAI, analyzeImage, DEFAULT_ERP_TAX_PROMPT } from "@/lib/ai.server";

async function findOwnerForMeta(phoneNumberId: string): Promise<{ ownerId: string; verifyToken: string | null } | null> {
  const { data } = await supabaseAdmin.from("whatsapp_settings")
    .select("owner_id, webhook_verify_token, meta_phone_number_id").eq("provider", "meta");
  for (const row of data ?? []) {
    if (row.meta_phone_number_id === phoneNumberId) return { ownerId: row.owner_id, verifyToken: row.webhook_verify_token };
  }
  const { data: first } = await supabaseAdmin.from("whatsapp_settings").select("owner_id, webhook_verify_token").limit(1).maybeSingle();
  return first ? { ownerId: first.owner_id, verifyToken: first.webhook_verify_token } : null;
}

async function fetchMetaMediaUrl(mediaId: string): Promise<string | null> {
  const token = process.env.META_WHATSAPP_TOKEN;
  if (!token) return null;
  const r = await fetch(`https://graph.facebook.com/v20.0/${mediaId}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const j = await r.json();
  return j.url ?? null;
}

async function processInbound(ownerId: string, fromPhone: string, body: string, mediaUrl?: string, mediaType?: string) {
  let { data: contact } = await supabaseAdmin.from("contacts").select("*").eq("owner_id", ownerId).eq("phone", fromPhone).maybeSingle();
  if (!contact) {
    const { data: created } = await supabaseAdmin.from("contacts").insert({ owner_id: ownerId, phone: fromPhone }).select("*").single();
    contact = created;
  }
  let { data: convo } = await supabaseAdmin.from("conversations").select("*").eq("owner_id", ownerId).eq("contact_id", contact!.id).maybeSingle();
  if (!convo) {
    const { data: created } = await supabaseAdmin.from("conversations").insert({ owner_id: ownerId, contact_id: contact!.id }).select("*").single();
    convo = created;
  }

  let content = body || "";
  let type = "text";
  if (mediaUrl && mediaType?.startsWith("image")) {
    type = "image";
    try { content = await analyzeImage(mediaUrl, "Describe this WhatsApp image."); }
    catch { content = "[image received]"; }
  } else if (mediaUrl) {
    type = mediaType?.includes("audio") ? "audio" : "document";
    content = body || `[${type} received]`;
  }

  await supabaseAdmin.from("messages").insert({
    conversation_id: convo!.id, owner_id: ownerId, direction: "inbound", sender: "contact",
    type, content, media_url: mediaUrl ?? null, status: "delivered",
  });
  await supabaseAdmin.from("conversations").update({
    last_message_at: new Date().toISOString(), last_message_preview: content.slice(0, 120),
    unread_count: (convo!.unread_count ?? 0) + 1,
  }).eq("id", convo!.id);

  if (convo!.mode === "ai") {
    const { data: hist } = await supabaseAdmin.from("messages")
      .select("direction, content, transcription").eq("conversation_id", convo!.id)
      .order("created_at", { ascending: false }).limit(10);
    const { data: activePrompt } = await supabaseAdmin.from("ai_prompts").select("system_prompt, model").eq("owner_id", ownerId).eq("is_active", true).maybeSingle();
    const sys = activePrompt?.system_prompt ?? DEFAULT_ERP_TAX_PROMPT;
    const model = activePrompt?.model ?? "google/gemini-3-flash-preview";

    const msgs = [
      { role: "system" as const, content: sys },
      ...(hist ?? []).reverse().map((m) => ({
        role: (m.direction === "inbound" ? "user" : "assistant") as "user" | "assistant",
        content: m.transcription ? `[voice] ${m.transcription}` : (m.content ?? ""),
      })),
    ];

    try {
      const reply = await callAI(msgs, model);
      await supabaseAdmin.from("messages").insert({
        conversation_id: convo!.id, owner_id: ownerId, direction: "outbound", sender: "ai",
        type: "text", content: reply, status: "sent",
      });
      await supabaseAdmin.from("conversations").update({
        last_message_at: new Date().toISOString(), last_message_preview: reply.slice(0, 120),
      }).eq("id", convo!.id);
    } catch (e) { console.error("AI reply failed", e); }
  }
}

export const Route = createFileRoute("/api/public/webhooks/meta")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const mode = url.searchParams.get("hub.mode");
        const token = url.searchParams.get("hub.verify_token");
        const challenge = url.searchParams.get("hub.challenge");
        if (mode === "subscribe" && token) {
          const { data: rows } = await supabaseAdmin.from("whatsapp_settings").select("webhook_verify_token").eq("provider", "meta");
          if ((rows ?? []).some((r) => r.webhook_verify_token === token)) {
            return new Response(challenge ?? "ok", { status: 200 });
          }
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
              const owner = await findOwnerForMeta(phoneNumberId);
              if (!owner) continue;
              for (const m of value.messages ?? []) {
                const from = m.from as string;
                let text = m.text?.body ?? "";
                let mediaUrl: string | undefined;
                let mediaType: string | undefined;
                if (m.image?.id) {
                  mediaUrl = (await fetchMetaMediaUrl(m.image.id)) ?? undefined;
                  mediaType = m.image.mime_type ?? "image/jpeg";
                  text = m.image.caption ?? text;
                } else if (m.audio?.id) {
                  mediaUrl = (await fetchMetaMediaUrl(m.audio.id)) ?? undefined;
                  mediaType = m.audio.mime_type ?? "audio/ogg";
                } else if (m.document?.id) {
                  mediaUrl = (await fetchMetaMediaUrl(m.document.id)) ?? undefined;
                  mediaType = m.document.mime_type ?? "application/pdf";
                  text = m.document.caption ?? text;
                }
                await processInbound(owner.ownerId, from, text, mediaUrl, mediaType);
              }
            }
          }
          return new Response("ok");
        } catch (e) {
          console.error("Meta webhook error:", e);
          return new Response("ok"); // Always 200 so Meta doesn't retry-storm
        }
      },
    },
  },
});
