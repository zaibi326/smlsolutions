// Twilio WhatsApp inbound webhook
// Configure URL: https://<host>/api/public/webhooks/twilio
import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { generateAIResponse, analyzeImage, qualifyLead, sendTwilioWhatsApp, typingDelayMs, DEFAULT_ERP_TAX_PROMPT } from "@/lib/ai.server";

async function findSettingsForTwilioNumber(toNumber: string) {
  const cleaned = toNumber.replace("whatsapp:", "");
  const { data } = await supabaseAdmin.from("whatsapp_settings")
    .select("*").eq("provider", "twilio");
  for (const row of data ?? []) {
    if ((row.twilio_phone_number ?? "").replace("whatsapp:", "") === cleaned) return row;
  }
  const { data: first } = await supabaseAdmin.from("whatsapp_settings").select("*").limit(1).maybeSingle();
  return first;
}

async function log(ownerId: string, level: string, source: string, message: string, metadata: any = {}) {
  try { await supabaseAdmin.from("provider_logs").insert({ owner_id: ownerId, level, source, message, metadata }); } catch {}
}

async function processInbound(settings: any, from: string, body: string, mediaUrl?: string, mediaType?: string) {
  const ownerId = settings.owner_id;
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
  await log(ownerId, "info", "twilio", `Inbound from ${phone}`, { preview: content.slice(0, 100) });

  if (convo!.mode !== "ai") return;

  // Build full conversation history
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
    return; // no fallback — leave inbox untouched, surfaced in logs
  }
  if (!replyText.trim()) {
    await log(ownerId, "warn", "ai", "AI returned empty response — not sending");
    return;
  }

  // Lead qualification (best-effort, don't block reply)
  qualifyLead(convoMsgs).then(async (q) => {
    if (!q) return;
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
      await log(ownerId, "warn", "lead", `🔥 HOT LEAD: ${phone} — ${q.summary}`, q as any);
    }
  }).catch(() => {});

  // Typing delay simulation (small, doesn't block Twilio response since we await everything anyway)
  await new Promise((r) => setTimeout(r, Math.min(typingDelayMs(replyText), 1500)));

  // Persist outbound message
  await supabaseAdmin.from("messages").insert({
    conversation_id: convo!.id, owner_id: ownerId, direction: "outbound", sender: "ai",
    type: "text", content: replyText, status: "sent",
  });
  await supabaseAdmin.from("conversations").update({
    last_message_at: new Date().toISOString(), last_message_preview: replyText.slice(0, 120),
  }).eq("id", convo!.id);

  // Actually send via Twilio
  if (settings.twilio_account_sid && settings.twilio_auth_token && settings.twilio_phone_number) {
    const r = await sendTwilioWhatsApp({
      accountSid: settings.twilio_account_sid,
      authToken: settings.twilio_auth_token,
      fromNumber: settings.twilio_phone_number,
      to: phone,
      body: replyText,
    });
    if (!r.ok) await log(ownerId, "error", "twilio", `Send failed: ${r.error}`);
    else await log(ownerId, "info", "twilio", `Sent reply (${r.sid})`, { to: phone });
  } else {
    await log(ownerId, "warn", "twilio", "Twilio credentials missing — reply only saved in inbox");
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
          const settings = await findSettingsForTwilioNumber(to);
          if (!settings) return new Response("<Response/>", { headers: { "Content-Type": "text/xml" } });

          // Await full pipeline so the Worker doesn't terminate before AI reply finishes
          try {
            await processInbound(settings, from, body, mediaUrl, mediaType);
          } catch (e) {
            console.error("Twilio process error:", e);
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
