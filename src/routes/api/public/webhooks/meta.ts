// Meta WhatsApp Cloud API webhook
// Configure: https://<host>/api/public/webhooks/meta
import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { generateAIResponse, analyzeImage, qualifyLead, sendMetaWhatsApp, typingDelayMs, DEFAULT_ERP_TAX_PROMPT } from "@/lib/ai.server";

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

async function log(ownerId: string, level: string, source: string, message: string, metadata: any = {}) {
  try { await supabaseAdmin.from("provider_logs").insert({ owner_id: ownerId, level, source, message, metadata }); } catch {}
}

async function processInbound(settings: any, fromPhone: string, body: string, mediaUrl?: string, mediaType?: string) {
  const ownerId = settings.owner_id;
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
  await log(ownerId, "info", "meta", `Inbound from ${fromPhone}`, { preview: content.slice(0, 100) });

  if (convo!.mode !== "ai") return;

  const { data: hist } = await supabaseAdmin.from("messages")
    .select("direction, content, transcription").eq("conversation_id", convo!.id)
    .order("created_at", { ascending: true }).limit(40);
  const { data: activePrompt } = await supabaseAdmin.from("ai_prompts")
    .select("system_prompt, model").eq("owner_id", ownerId).eq("is_active", true).maybeSingle();
  const sys = activePrompt?.system_prompt ?? DEFAULT_ERP_TAX_PROMPT;
  const modelOverride = activePrompt?.model || settings.ai_model;

  const convoMsgs = (hist ?? []).map((m) => ({
    role: (m.direction === "inbound" ? "user" : "assistant") as "user" | "assistant",
    content: m.transcription ? `[voice] ${m.transcription}` : (m.content ?? ""),
  }));
  const aiMessages = [{ role: "system" as const, content: sys }, ...convoMsgs];

  await log(ownerId, "info", "ai", `AI request → ${settings.ai_provider || "lovable"}/${modelOverride}`, {
    msg_count: aiMessages.length, preview: convoMsgs[convoMsgs.length - 1]?.content?.slice(0, 200),
  });

  let replyText = "";
  try {
    replyText = await generateAIResponse(aiMessages, {
      ai_provider: settings.ai_provider,
      ai_api_key: settings.ai_api_key,
      ai_model: modelOverride,
    });
    await log(ownerId, "info", "ai", `AI reply ready (${replyText.length} chars)`, { preview: replyText.slice(0, 300) });
  } catch (e) {
    await log(ownerId, "error", "ai", `AI failed: ${(e as Error).message}`);
    return;
  }
  if (!replyText.trim()) {
    await log(ownerId, "warn", "ai", "AI returned empty response — not sending");
    return;
  }

  const q = await qualifyLead(convoMsgs);
  if (q) {
    const updates: Record<string, any> = { qualification: q.qualification, lead_score: q.lead_score };
    if (q.extracted.name && !contact!.name) updates.name = q.extracted.name;
    if (q.extracted.email && !contact!.email) updates.email = q.extracted.email;
    const existingTags = new Set((contact!.tags as string[] | null) ?? []);
    if (q.is_hot_lead) existingTags.add("hot");
    if (q.needs_human) existingTags.add("needs-human");
    if (q.extracted.industry) existingTags.add(q.extracted.industry.toLowerCase().slice(0, 30));
    updates.tags = Array.from(existingTags);
    await supabaseAdmin.from("contacts").update(updates as any).eq("id", contact!.id);
    await supabaseAdmin.from("lead_activities").insert({
      owner_id: ownerId, contact_id: contact!.id, activity_type: "qualification",
      description: q.summary, metadata: q as any,
    });
    if (q.is_hot_lead || q.needs_human) {
      await supabaseAdmin.from("conversations").update({ mode: q.needs_human ? "human" : "ai", status: "open" }).eq("id", convo!.id);
      await log(ownerId, "warn", "lead", `🔥 HOT LEAD: ${fromPhone} — ${q.summary}`, q as any);
    }
  }

  await new Promise((r) => setTimeout(r, typingDelayMs(replyText)));

  await supabaseAdmin.from("messages").insert({
    conversation_id: convo!.id, owner_id: ownerId, direction: "outbound", sender: "ai",
    type: "text", content: replyText, status: "sent",
  });
  await supabaseAdmin.from("conversations").update({
    last_message_at: new Date().toISOString(), last_message_preview: replyText.slice(0, 120),
  }).eq("id", convo!.id);

  if (settings.meta_access_token && settings.meta_phone_number_id) {
    const r = await sendMetaWhatsApp({
      accessToken: settings.meta_access_token,
      phoneNumberId: settings.meta_phone_number_id,
      to: fromPhone,
      body: replyText,
    });
    if (!r.ok) await log(ownerId, "error", "meta", `Send failed: ${r.error}`);
    else await log(ownerId, "info", "meta", `Sent reply (${r.id})`);
  } else {
    await log(ownerId, "warn", "meta", "Meta credentials missing — reply only saved in inbox");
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
              const settings = await findSettingsForMeta(phoneNumberId);
              if (!settings) continue;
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
                processInbound(settings, from, text, mediaUrl, mediaType).catch((e) =>
                  console.error("Meta process error:", e),
                );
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
