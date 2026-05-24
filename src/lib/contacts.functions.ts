import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const listContacts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.from("contacts").select("*").order("updated_at", { ascending: false }).limit(500);
    if (error) throw new Error(error.message);
    return { contacts: data ?? [] };
  });

export const updateContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    id: z.string().uuid(),
    name: z.string().max(120).optional().nullable(),
    email: z.string().email().max(200).optional().nullable(),
    tags: z.array(z.string().max(40)).max(20).optional(),
    qualification: z.enum(["new", "qualified", "unqualified", "customer"]).optional(),
    lead_score: z.number().int().min(0).max(100).optional(),
    notes: z.string().max(4000).optional().nullable(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { id, ...patch } = data;
    const { error } = await context.supabase.from("contacts").update(patch).eq("id", id).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
