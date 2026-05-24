// Twilio WhatsApp inbound webhook
// Twilio sends application/x-www-form-urlencoded with fields like From, To, Body, NumMedia, MediaUrl0, MediaContentType0.
// Configure URL: https://<host>/api/public/webhooks/twilio
import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { callAI, analyzeImage, DEFAULT_ERP_TAX_PROMPT } from "@/lib/ai.server";

async function findOwnerForTwilioNumber(toNumber: string): Promise<string | null> {
  const cleaned = toNumber.replace("whatsapp:", "");
  const { data } = await supabaseAdmin.from("whatsapp_settings")
    .select("owner_id, twilio_phone_number").eq("provider", "twilio");
  for (const row of data ?? []) {
    if ((row.twilio_phone_number ?? "").replace("whatsapp:", "") === cleaned) return row.owner_id;
  }
  // Fallback: first user (single-tenant) — useful in demo
  const { data: first } = await supabaseAdmin.from("whatsapp_settings").select("owner_id").limit(1).maybeSingle();
  return first?.owner_id ?? null;
}

async function processInbound(ownerId: string, from: string, body: string, mediaUrl?: string, mediaType?: string) {
  // Upsert contact
  const phone = from.replace("whatsapp:", "");
  let { data: contact } = await supabaseAdmin.from("contacts").select("*").eq("owner_id", ownerId).eq("phone", phone).maybeSingle();
  if (!contact) {
    const { data: created } = await supabaseAdmin.from("contacts").insert({ owner_id: ownerId, phone }).select("*").single();
    contact = created;
  }
  let { data: convo } = await supabaseAdmin.from("conversations").select("*").eq("owner_id", ownerId).eq("contact_id", contact!.id).maybeSingle();
  if (!convo) {
    const { data: created } = await supabaseAdmin.from("conversations").insert({ owner_id: ownerId, contact_id: contact!.id }).select("*").single();
    convo = created;
  }

  // Media analysis (image)
  let content = body || "";
  let type = "text";
  if (mediaUrl && mediaType?.startsWith("image/")) {
    type = "image";
    try { content = await analyzeImage(mediaUrl, "Describe this WhatsApp image and any text visible."); }
    catch { content = "[image received]"; }
  } else if (mediaUrl) {
    type = mediaType?.startsWith("audio/") ? "audio" : "document";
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

  // AI reply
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
      // TODO: send back through Twilio API (requires connector). Persisted reply will show in inbox.
    } catch (e) {
      console.error("AI reply failed", e);
    }
  }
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

          if (!from) return new Response("Missing From", { status: 400 });
          const ownerId = await findOwnerForTwilioNumber(to);
          if (!ownerId) return new Response("<Response/>", { headers: { "Content-Type": "text/xml" } });

          await processInbound(ownerId, from, body, mediaUrl, mediaType);
          return new Response("<Response/>", { headers: { "Content-Type": "text/xml" } });
        } catch (e) {
          console.error("Twilio webhook error:", e);
          return new Response("<Response/>", { status: 200, headers: { "Content-Type": "text/xml" } });
        }
      },
    },
  },
});
