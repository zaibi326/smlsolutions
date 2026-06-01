import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const SCOPES = ["inbox", "pipeline", "contacts"] as const;

export const listSavedViews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ scope: z.enum(SCOPES) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("saved_views").select("*")
      .eq("owner_id", context.userId)
      .eq("scope", data.scope)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return { views: rows ?? [] };
  });

export const saveView = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    scope: z.enum(SCOPES),
    name: z.string().trim().min(1).max(60),
    filters: z.record(z.string(), z.any()),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase
      .from("saved_views")
      .insert({ owner_id: context.userId, scope: data.scope, name: data.name, filters: data.filters })
      .select().single();
    if (error) throw new Error(error.message);
    return { view: row };
  });

export const deleteSavedView = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("saved_views")
      .delete().eq("id", data.id).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
