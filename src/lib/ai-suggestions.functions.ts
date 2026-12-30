// AI follow-up suggestion: drafts the next outbound message for a contact
// using business profile + last 10 messages + knowledge base context.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const suggestFollowup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      contact_id: z.string().uuid().optional(),
      conversation_id: z.string().uuid().optional(),
      tone: z.enum(["friendly", "professional", "urgent", "casual"]).optional(),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    let contactId = data.contact_id ?? null;
    let conversationId = data.conversation_id ?? null;

    if (!contactId && conversationId) {
      const { data: c } = await supabase
        .from("conversations")
        .select("contact_id")
        .eq("id", conversationId)
        .maybeSingle();
      contactId = (c as any)?.contact_id ?? null;
    }
    if (!contactId) throw new Error("contact_id or conversation_id required");

    const [contactRes, bizRes, convoRes] = await Promise.all([
      supabase.from("contacts").select("name, phone, lead_stage, qualification, service_interest, tags, lead_score, last_contacted_at, notes").eq("id", contactId).maybeSingle(),
      supabase.from("business_profiles").select("business_name, industry, services, ai_tone, ai_language, ai_response_style").eq("owner_id", userId).maybeSingle(),
      conversationId
        ? supabase.from("messages").select("direction, content, transcription").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(10)
        : supabase.from("conversations").select("id, last_message_preview").eq("contact_id", contactId).order("last_message_at", { ascending: false }).limit(1),
    ]);

    const contact: any = contactRes.data ?? {};
    const biz: any = bizRes.data ?? {};
    const recent = ((convoRes.data ?? []) as any[])
      .reverse()
      .map((m: any) => `${m.direction === "inbound" ? "Lead" : "Us"}: ${m.transcription ? `[voice] ${m.transcription}` : (m.content ?? "")}`)
      .filter(Boolean)
      .join("\n");

    const tone = data.tone ?? biz?.ai_tone ?? "friendly";
    const language = biz?.ai_language ?? "English";

    const system = `You write short, high-converting follow-up messages for ${biz?.business_name ?? "our business"}${biz?.industry ? ` (${biz.industry})` : ""}.
Tone: ${tone}. Language: ${language}. Style: concise, 1-3 sentences, no emojis unless natural.
Goal: re-engage the lead and move them to the next step (book a call, share info, get a reply).
Never invent prices, dates, or links. Never repeat the lead's words back verbatim.
Return ONLY the message body — no preamble, no quotes, no signature.`;

    const profile = [
      contact.name ? `Name: ${contact.name}` : null,
      contact.lead_stage ? `Stage: ${contact.lead_stage}` : null,
      contact.qualification ? `Qualification: ${contact.qualification}` : null,
      contact.service_interest ? `Interest: ${contact.service_interest}` : null,
      contact.lead_score != null ? `Lead score: ${contact.lead_score}` : null,
      contact.tags?.length ? `Tags: ${(contact.tags as string[]).join(", ")}` : null,
      contact.notes ? `Internal notes: ${String(contact.notes).slice(0, 400)}` : null,
    ].filter(Boolean).join("\n");

    const userMsg = `Lead profile:\n${profile || "(no profile data)"}\n\nRecent conversation:\n${recent || "(no recent messages)"}\n\nDraft the next follow-up message.`;

    const key = process.env.LOVABLE_API_KEY;
    if (!key) throw new Error("LOVABLE_API_KEY missing");
    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-3-flash-preview",
        messages: [{ role: "system", content: system }, { role: "user", content: userMsg }],
      }),
    });
    if (!res.ok) {
      if (res.status === 429) throw new Error("AI rate limit hit. Please retry shortly.");
      if (res.status === 402) throw new Error("AI credits exhausted. Add credits in Settings → Usage.");
      throw new Error(`AI error ${res.status}`);
    }
    const json: any = await res.json();
    const suggestion = (json.choices?.[0]?.message?.content ?? "").trim();
    return { suggestion };
  });

export const listStaleLeads = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const cutoff = new Date(Date.now() - 48 * 3600_000).toISOString();
    const { data, error } = await context.supabase
      .from("contacts")
      .select("id, name, phone, lead_stage, lead_score, last_contacted_at, next_followup_at, qualification, tags")
      .eq("owner_id", context.userId)
      .in("lead_stage", ["new", "contacted", "qualified", "proposal_sent"])
      .or(`last_contacted_at.is.null,last_contacted_at.lt.${cutoff}`)
      .order("lead_score", { ascending: false, nullsFirst: false })
      .limit(100);
    if (error) throw new Error(error.message);
    return { contacts: data ?? [] };
  });
