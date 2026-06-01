import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const listLeadForms = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("lead_forms")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return { forms: data ?? [] };
  });

export const upsertLeadForm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    id: z.string().uuid().optional(),
    name: z.string().min(1).max(100),
    slug: z.string().min(3).max(60).regex(/^[a-z0-9-]+$/),
    allowed_origins: z.array(z.string().url()).max(20).default([]),
    honeypot_field: z.string().min(1).max(40).default("website"),
    redirect_url: z.string().url().nullable().optional(),
    is_active: z.boolean().default(true),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const row = { ...data, owner_id: context.userId };
    const { error } = data.id
      ? await context.supabase.from("lead_forms").update(row).eq("id", data.id).eq("owner_id", context.userId)
      : await context.supabase.from("lead_forms").insert(row);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteLeadForm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("lead_forms")
      .delete().eq("id", data.id).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
