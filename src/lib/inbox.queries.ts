// Read-only conversation/message queries (separate from inbox.functions.ts mutations for clarity)
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const listConversations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("conversations")
      .select("id, mode, status, channel, last_message_at, last_message_preview, unread_count, contact_id, ai_summary, urgency, buying_intent, ai_priority, ai_analyzed_at, language, language_confidence, dialect, dialect_confidence, dialect_source, dialect_debug, contacts(name, phone, avatar_url, lead_score, qualification, lead_source, followup_stage, service_interest, assigned_agent, lead_priority, lead_stage)")
      .eq("owner_id", context.userId)
      .order("ai_priority", { ascending: false, nullsFirst: false })
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .limit(200);
    if (error) throw new Error(error.message);
    const conversations = (data ?? []).map((c: any) => ({
      id: c.id, mode: c.mode, status: c.status, channel: c.channel ?? "whatsapp",
      last_message_at: c.last_message_at, last_message_preview: c.last_message_preview, unread_count: c.unread_count,
      contact_id: c.contact_id,
      contact_name: c.contacts?.name ?? null,
      contact_phone: c.contacts?.phone ?? null,
      contact_avatar: c.contacts?.avatar_url ?? null,
      lead_score: c.contacts?.lead_score ?? null,
      qualification: c.contacts?.qualification ?? null,
      lead_source: c.contacts?.lead_source ?? null,
      followup_stage: c.contacts?.followup_stage ?? null,
      service_interest: c.contacts?.service_interest ?? null,
      assigned_agent: c.contacts?.assigned_agent ?? null,
      lead_priority: c.contacts?.lead_priority ?? null,
      lead_stage: c.contacts?.lead_stage ?? null,
      ai_summary: c.ai_summary ?? null,
      urgency: c.urgency ?? null,
      buying_intent: c.buying_intent ?? null,
      ai_priority: c.ai_priority ?? 0,
      ai_analyzed_at: c.ai_analyzed_at ?? null,
      language: c.language ?? null,
      language_confidence: c.language_confidence ?? null,
      dialect: c.dialect ?? null, dialect_confidence: c.dialect_confidence ?? null, dialect_source: c.dialect_source ?? null, dialect_debug: c.dialect_debug ?? null,
    }));
    return { conversations };
  });

export const listMessages = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ conversation_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const [{ data: conv }, { data: msgs }] = await Promise.all([
      context.supabase.from("conversations")
        .select("id, mode, status, channel, contact_id, ai_summary, urgency, buying_intent, ai_priority, ai_analyzed_at, language, language_confidence, dialect, dialect_confidence, dialect_source, dialect_debug, contacts(name, phone, lead_score, qualification, lead_source, service_interest, assigned_agent, tags)")
        .eq("id", data.conversation_id).maybeSingle(),
      context.supabase.from("messages").select("*").eq("conversation_id", data.conversation_id).order("created_at", { ascending: true }).limit(500),
    ]);
    if (!conv) throw new Error("Not found");
    const c: any = conv;
    return {
      conversation: {
        id: c.id, mode: c.mode, status: c.status, channel: c.channel ?? "whatsapp", contact_id: c.contact_id,
        ai_summary: c.ai_summary ?? null,
        urgency: c.urgency ?? null,
        buying_intent: c.buying_intent ?? null,
        ai_priority: c.ai_priority ?? 0,
        ai_analyzed_at: c.ai_analyzed_at ?? null,
        language: c.language ?? null,
        language_confidence: c.language_confidence ?? null,
        dialect: c.dialect ?? null, dialect_confidence: c.dialect_confidence ?? null, dialect_source: c.dialect_source ?? null, dialect_debug: c.dialect_debug ?? null,
        contact_name: c.contacts?.name ?? null,
        contact_phone: c.contacts?.phone ?? null,
        lead_score: c.contacts?.lead_score ?? null,
        qualification: c.contacts?.qualification ?? null,
        lead_source: c.contacts?.lead_source ?? null,
        service_interest: c.contacts?.service_interest ?? null,
        assigned_agent: c.contacts?.assigned_agent ?? null,
        tags: c.contacts?.tags ?? [],
      },
      messages: msgs ?? [],
    };
  });
