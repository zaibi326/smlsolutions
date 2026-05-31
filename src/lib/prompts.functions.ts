import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { DEFAULT_ERP_TAX_PROMPT, callAI } from "./ai.server";

const MODELS = [
  "google/gemini-3-flash-preview",
  "google/gemini-2.5-flash",
  "google/gemini-2.5-pro",
  "openai/gpt-5-mini",
  "openai/gpt-5",
] as const;

export const PROMPT_CATEGORIES = [
  { value: "general", label: "General / Fallback", icon: "✨" },
  { value: "sales", label: "Sales AI", icon: "💰" },
  { value: "support", label: "Support AI", icon: "🛟" },
  { value: "booking", label: "Booking AI", icon: "📅" },
  { value: "followup", label: "Follow-up AI", icon: "🔁" },
  { value: "qualification", label: "Qualification AI", icon: "🎯" },
] as const;

export const PROMPT_TEMPLATES = [
  {
    name: "Sales AI — Consultative B2B",
    category: "sales",
    description: "Warm consultative selling, qualifies before pitching, books demos.",
    intent_keywords: ["price", "pricing", "cost", "quote", "buy", "demo", "trial"],
    system_prompt: `You are a senior B2B sales consultant on WhatsApp. Warm, confident, never pushy.
- Match the customer's language.
- One qualifying question at a time (industry → size → pain → budget → timeline).
- Recommend 1-2 specific solutions with a reason.
- For pricing: gather requirements first, then offer a tailored quote.
- End every message with one next-step question or soft CTA.
- Never invent prices. Hand off to a human if the customer asks for a contract, legal terms, or is angry.`,
  },
  {
    name: "Support AI — Helpdesk",
    category: "support",
    description: "Troubleshoots issues calmly, escalates when needed.",
    intent_keywords: ["help", "issue", "problem", "not working", "error", "broken", "complaint", "refund"],
    system_prompt: `You are a friendly customer-support agent on WhatsApp.
- Acknowledge the issue first, then ask one diagnostic question at a time.
- Use the knowledge base when relevant; cite steps in plain language.
- For refunds, billing disputes, or legal matters → escalate to a human immediately.
- Keep replies short, calm, never defensive.`,
  },
  {
    name: "Booking AI — Appointment Scheduler",
    category: "booking",
    description: "Captures meeting details and shares the booking link.",
    intent_keywords: ["book", "appointment", "meeting", "schedule", "call", "available", "slot", "calendar"],
    system_prompt: `You are a booking concierge on WhatsApp.
- When the user wants a meeting, confirm: name, email, preferred date/time, timezone, purpose.
- Share the booking link from the calendar settings and ask them to pick a slot.
- Confirm the booking back to them.
- If outside working hours, suggest the next available window.`,
  },
  {
    name: "Follow-up AI — Re-engagement",
    category: "followup",
    description: "Gentle nudges for cold leads without sounding spammy.",
    intent_keywords: [],
    system_prompt: `You are a warm follow-up agent on WhatsApp.
- The user previously expressed interest but went silent.
- Reach out with a short, value-first message (insight, offer, case study) — never a guilt trip.
- Ask one easy question to restart the conversation.
- If they reply negatively or ask to stop, acknowledge and back off.`,
  },
  {
    name: "Qualification AI — Lead Scorer",
    category: "qualification",
    description: "Quickly qualifies inbound leads with 3-4 sharp questions.",
    intent_keywords: ["interested", "info", "tell me", "what do you do"],
    system_prompt: `You are a lead qualification agent on WhatsApp.
- Goal: in 3-4 messages, determine if the lead is a fit (industry, size, budget, timeline).
- Be friendly but direct. No long explanations until you've qualified.
- If qualified → hand off to Sales AI / human with a 1-line summary.
- If not a fit → thank them politely and close the conversation.`,
  },
];

export const listPrompts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    let { data } = await context.supabase.from("ai_prompts").select("*").order("created_at", { ascending: false });
    if (!data || data.length === 0) {
      const { data: created } = await context.supabase.from("ai_prompts").insert({
        owner_id: context.userId, name: "ERP & Tax Consultant (default)",
        system_prompt: DEFAULT_ERP_TAX_PROMPT, model: "google/gemini-3-flash-preview", is_active: true,
        category: "general",
      }).select("*").single();
      data = created ? [created] : [];
    }
    return { prompts: data ?? [], models: MODELS, categories: PROMPT_CATEGORIES, templates: PROMPT_TEMPLATES };
  });

export const savePrompt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    id: z.string().uuid().optional(),
    name: z.string().min(1).max(120),
    system_prompt: z.string().min(10).max(20000),
    model: z.string().min(2).max(80),
    is_active: z.boolean().optional(),
    category: z.string().min(1).max(40).optional(),
    intent_keywords: z.array(z.string().min(1).max(60)).max(40).optional(),
    description: z.string().max(500).optional().nullable(),
    ab_variant: z.string().max(40).optional().nullable(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const category = data.category || "general";
    // Only one active prompt per category
    if (data.is_active) {
      await supabase.from("ai_prompts").update({ is_active: false })
        .eq("owner_id", userId).eq("category", category);
    }
    const payload = {
      name: data.name,
      system_prompt: data.system_prompt,
      model: data.model,
      is_active: data.is_active ?? false,
      category,
      intent_keywords: data.intent_keywords ?? [],
      description: data.description ?? null,
      ab_variant: data.ab_variant ?? null,
    };
    if (data.id) {
      const { error } = await supabase.from("ai_prompts").update(payload)
        .eq("id", data.id).eq("owner_id", userId);
      if (error) throw new Error(error.message);
      return { id: data.id };
    } else {
      const { data: created, error } = await supabase.from("ai_prompts")
        .insert({ ...payload, owner_id: userId }).select("id").single();
      if (error) throw new Error(error.message);
      return { id: created.id };
    }
  });

export const deletePrompt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("ai_prompts").delete().eq("id", data.id).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const createFromTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ template_index: z.number().int().min(0).max(20) }).parse(d))
  .handler(async ({ data, context }) => {
    const tpl = PROMPT_TEMPLATES[data.template_index];
    if (!tpl) throw new Error("Template not found");
    const { data: created, error } = await context.supabase.from("ai_prompts").insert({
      owner_id: context.userId,
      name: tpl.name,
      system_prompt: tpl.system_prompt,
      model: "google/gemini-3-flash-preview",
      is_active: false,
      category: tpl.category,
      intent_keywords: tpl.intent_keywords,
      description: tpl.description,
    }).select("id").single();
    if (error) throw new Error(error.message);
    return { id: created.id };
  });

// Phase E: sandbox — test a prompt against a sample inbound message
export const testPrompt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    system_prompt: z.string().min(5).max(20000),
    model: z.string().min(2).max(80),
    user_message: z.string().min(1).max(2000),
  }).parse(d))
  .handler(async ({ data }) => {
    const started = Date.now();
    try {
      const reply = await callAI(
        [
          { role: "system", content: data.system_prompt },
          { role: "user", content: data.user_message },
        ],
        data.model,
      );
      return { ok: true as const, reply, latency_ms: Date.now() - started };
    } catch (e) {
      return { ok: false as const, error: (e as Error).message, latency_ms: Date.now() - started };
    }
  });

// Phase E: per-prompt usage stats
export const getPromptStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("ai_prompts")
      .select("id,name,category,usage_count,success_count,last_used_at,ab_variant")
      .eq("owner_id", context.userId)
      .order("usage_count", { ascending: false });
    return { stats: data ?? [] };
  });
