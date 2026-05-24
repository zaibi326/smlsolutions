import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { DEFAULT_ERP_TAX_PROMPT } from "./ai.server";

const MODELS = [
  "google/gemini-3-flash-preview",
  "google/gemini-2.5-flash",
  "google/gemini-2.5-pro",
  "openai/gpt-5-mini",
  "openai/gpt-5",
] as const;

export const listPrompts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    let { data } = await context.supabase.from("ai_prompts").select("*").order("created_at", { ascending: false });
    if (!data || data.length === 0) {
      const { data: created } = await context.supabase.from("ai_prompts").insert({
        owner_id: context.userId, name: "ERP & Tax Consultant (default)",
        system_prompt: DEFAULT_ERP_TAX_PROMPT, model: "google/gemini-3-flash-preview", is_active: true,
      }).select("*").single();
      data = created ? [created] : [];
    }
    return { prompts: data ?? [], models: MODELS };
  });

export const savePrompt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    id: z.string().uuid().optional(),
    name: z.string().min(1).max(120),
    system_prompt: z.string().min(10).max(20000),
    model: z.string().min(2).max(80),
    is_active: z.boolean().optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    if (data.is_active) {
      await supabase.from("ai_prompts").update({ is_active: false }).eq("owner_id", userId);
    }
    if (data.id) {
      const { error } = await supabase.from("ai_prompts").update({
        name: data.name, system_prompt: data.system_prompt, model: data.model, is_active: data.is_active ?? false,
      }).eq("id", data.id).eq("owner_id", userId);
      if (error) throw new Error(error.message);
      return { id: data.id };
    } else {
      const { data: created, error } = await supabase.from("ai_prompts").insert({
        owner_id: userId, name: data.name, system_prompt: data.system_prompt, model: data.model, is_active: data.is_active ?? false,
      }).select("id").single();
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
