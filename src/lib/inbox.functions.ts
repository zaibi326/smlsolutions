import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { callAI, analyzeImage, DEFAULT_ERP_TAX_PROMPT, type ChatMsg } from "./ai.server";

// Memory window
const MEMORY_WINDOW = 10;

async function getOrCreateContact(supabase: SupabaseClient, ownerId: string, phone: string, name?: string) {
  const { data: existing } = await supabase.from("contacts").select("*").eq("owner_id", ownerId).eq("phone", phone).maybeSingle();
  if (existing) return existing;
  const { data, error } = await supabase.from("contacts").insert({ owner_id: ownerId, phone, name: name ?? null }).select("*").single();
  if (error) throw new Error(error.message);
  return data;
}

async function getOrCreateConversation(supabase: SupabaseClient, ownerId: string, contactId: string) {
  const { data: existing } = await supabase.from("conversations").select("*").eq("owner_id", ownerId).eq("contact_id", contactId).maybeSingle();
  if (existing) return existing;
  const { data, error } = await supabase.from("conversations").insert({ owner_id: ownerId, contact_id: contactId }).select("*").single();
  if (error) throw new Error(error.message);
  return data;
}

// Create a manual demo inbound message (used to seed inbox / test)
export const sendInboundDemo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ phone: z.string().min(4).max(40), name: z.string().max(100).optional(), content: z.string().min(1).max(4000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const contact = await getOrCreateContact(supabase, userId, data.phone, data.name);
    const convo = await getOrCreateConversation(supabase, userId, contact.id);

    await supabase.from("messages").insert({
      conversation_id: convo.id, owner_id: userId, direction: "inbound",
      sender: "contact", type: "text", content: data.content, status: "delivered",
    });
    await supabase.from("conversations").update({
      last_message_at: new Date().toISOString(), last_message_preview: data.content.slice(0, 120),
      unread_count: (convo.unread_count ?? 0) + 1,
    }).eq("id", convo.id);

    // Trigger AI reply if convo is in ai mode
    if (convo.mode === "ai") {
      await generateAIReplyInternal(supabase, userId, convo.id);
    }
    return { conversation_id: convo.id };
  });

// Send a manual (human) outbound message
export const sendOutboundMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ conversation_id: z.string().uuid(), content: z.string().min(1).max(4000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: convo } = await supabase.from("conversations").select("*").eq("id", data.conversation_id).eq("owner_id", userId).maybeSingle();
    if (!convo) throw new Error("Conversation not found");

    await supabase.from("messages").insert({
      conversation_id: data.conversation_id, owner_id: userId, direction: "outbound",
      sender: "human", type: "text", content: data.content, status: "sent",
    });
    await supabase.from("conversations").update({
      last_message_at: new Date().toISOString(), last_message_preview: data.content.slice(0, 120), unread_count: 0,
    }).eq("id", data.conversation_id);

    // Push to WhatsApp provider (Meta or Twilio) if the contact has a phone number
    if (convo.contact_id) {
      const { data: contact } = await supabase
        .from("contacts")
        .select("phone")
        .eq("id", convo.contact_id)
        .maybeSingle();

      if (contact?.phone) {
        try {
          const { sendOwnerWhatsApp } = await import("./whatsapp-sender.server");
          await sendOwnerWhatsApp(userId, contact.phone, data.content);
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : String(e);
          console.warn("[inbox] Outbound WhatsApp push notice:", msg);
        }
      }
    }

    return { ok: true };
  });

// Toggle AI / human mode
export const setConversationMode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ conversation_id: z.string().uuid(), mode: z.enum(["ai", "human"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { error } = await supabase.from("conversations").update({ mode: data.mode }).eq("id", data.conversation_id).eq("owner_id", userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Mark conversation as read
export const markConversationRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ conversation_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await supabase.from("conversations").update({ unread_count: 0 }).eq("id", data.conversation_id).eq("owner_id", userId);
    return { ok: true };
  });

// Internal helper to generate AI reply
async function generateAIReplyInternal(supabase: SupabaseClient, userId: string, conversationId: string) {
  const { data: convo } = await supabase.from("conversations").select("*, contacts(*)").eq("id", conversationId).single();
  if (!convo) return;

  const { data: history } = await supabase.from("messages")
    .select("direction, sender, content, type, transcription").eq("conversation_id", conversationId)
    .order("created_at", { ascending: false }).limit(MEMORY_WINDOW);

  const { data: activePrompt } = await supabase.from("ai_prompts").select("system_prompt, model").eq("owner_id", userId).eq("is_active", true).maybeSingle();
  const systemPrompt = activePrompt?.system_prompt ?? DEFAULT_ERP_TAX_PROMPT;
  const model = activePrompt?.model ?? "google/gemini-3-flash-preview";

  const msgs: ChatMsg[] = [
    { role: "system", content: `${systemPrompt}\n\nContact info — name: ${convo.contacts?.name ?? "Unknown"}, phone: ${convo.contacts?.phone}, qualification: ${convo.contacts?.qualification}.` },
    ...(history ?? []).reverse().map((m: { direction: string; transcription: string | null; content: string | null }) => ({
      role: (m.direction === "inbound" ? "user" : "assistant") as "user" | "assistant",
      content: m.transcription ? `[voice transcript] ${m.transcription}` : (m.content ?? "[non-text message]"),
    })),
  ];

  try {
    const reply = await callAI(msgs, model);
    await supabase.from("messages").insert({
      conversation_id: conversationId, owner_id: userId, direction: "outbound",
      sender: "ai", type: "text", content: reply, status: "sent",
    });
    await supabase.from("conversations").update({
      last_message_at: new Date().toISOString(), last_message_preview: reply.slice(0, 120),
    }).eq("id", conversationId);
  } catch (e) {
    console.error("AI reply failed:", e);
    await supabase.from("messages").insert({
      conversation_id: conversationId, owner_id: userId, direction: "outbound",
      sender: "ai", type: "text", content: `[AI error: ${e instanceof Error ? e.message : "unknown"}]`, status: "failed",
    });
  }
}

// Manual trigger to regenerate AI reply
export const regenerateAIReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ conversation_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await generateAIReplyInternal(context.supabase, context.userId, data.conversation_id);
    return { ok: true };
  });

// Analyze image attached to a conversation
export const analyzeImageMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ conversation_id: z.string().uuid(), image_url: z.string().url(), prompt: z.string().max(2000).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const description = await analyzeImage(data.image_url, data.prompt ?? "Describe this image in detail for a WhatsApp conversation.");
    await supabase.from("messages").insert({
      conversation_id: data.conversation_id, owner_id: userId, direction: "inbound",
      sender: "contact", type: "image", media_url: data.image_url, content: description, status: "delivered",
    });
    await generateAIReplyInternal(supabase, userId, data.conversation_id);
    return { description };
  });

// On-demand: analyze current conversation, write summary/urgency/intent to conversation row
export const summarizeConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ conversation_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: msgs } = await supabase
      .from("messages")
      .select("sender, direction, content, type")
      .eq("conversation_id", data.conversation_id)
      .order("created_at", { ascending: true })
      .limit(60);
    if (!msgs || msgs.length === 0) throw new Error("No messages to analyze");
    const history: ChatMsg[] = msgs.map((m: { sender: string; type: string; content: string | null }) => ({
      role: m.sender === "contact" ? "user" : "assistant",
      content: m.type === "text" ? (m.content ?? "") : `[${m.type}] ${m.content ?? ""}`,
    }));
    const { qualifyLead } = await import("./ai.server");
    const q = await qualifyLead(history);
    if (!q) throw new Error("AI unavailable — try again in a moment");
    const priority =
      (q.lead_score ?? 0) +
      (q.urgency === "high" ? 30 : q.urgency === "medium" ? 15 : 0) +
      (q.is_hot_lead ? 25 : 0);
    await supabase.from("conversations").update({
      ai_summary: q.summary?.slice(0, 600) ?? null,
      urgency: q.urgency ?? null,
      buying_intent: q.intent ?? null,
      ai_priority: priority,
      ai_analyzed_at: new Date().toISOString(),
    }).eq("id", data.conversation_id).eq("owner_id", userId);
    return { ok: true, summary: q.summary, urgency: q.urgency, intent: q.intent, priority };
  });
