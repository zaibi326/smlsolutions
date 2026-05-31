import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const STAGES = ["new", "contacted", "qualified", "follow_up", "booked", "closed", "lost"] as const;

export const bulkUpdateContacts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    ids: z.array(z.string().uuid()).min(1).max(500),
    patch: z.object({
      lead_stage: z.enum(STAGES).optional(),
      qualification: z.enum(["new", "qualified", "unqualified", "customer"]).optional(),
      assigned_agent: z.string().uuid().nullable().optional(),
      add_tag: z.string().max(40).optional(),
    }),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const update: Record<string, any> = {};
    if (data.patch.lead_stage) update.lead_stage = data.patch.lead_stage;
    if (data.patch.qualification) update.qualification = data.patch.qualification;
    if (data.patch.assigned_agent !== undefined) update.assigned_agent = data.patch.assigned_agent;

    if (Object.keys(update).length) {
      const { error } = await context.supabase.from("contacts").update(update as any)
        .in("id", data.ids).eq("owner_id", context.userId);
      if (error) throw new Error(error.message);
    }
    if (data.patch.add_tag) {
      const { data: rows } = await context.supabase.from("contacts").select("id, tags").in("id", data.ids).eq("owner_id", context.userId);
      for (const r of rows ?? []) {
        const tags = new Set<string>([...(r.tags ?? []), data.patch.add_tag]);
        await context.supabase.from("contacts").update({ tags: Array.from(tags) }).eq("id", r.id).eq("owner_id", context.userId);
      }
    }
    return { ok: true, count: data.ids.length };
  });

export const bulkDeleteContacts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ ids: z.array(z.string().uuid()).min(1).max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("contacts").delete()
      .in("id", data.ids).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true, count: data.ids.length };
  });

export const bulkExportContacts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ ids: z.array(z.string().uuid()).max(5000).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    let q = context.supabase.from("contacts").select("name, phone, email, lead_stage, qualification, lead_score, tags, lead_source, created_at").eq("owner_id", context.userId);
    if (data.ids?.length) q = q.in("id", data.ids);
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    const header = ["name", "phone", "email", "lead_stage", "qualification", "lead_score", "tags", "lead_source", "created_at"];
    const esc = (v: any) => {
      if (v == null) return "";
      const s = Array.isArray(v) ? v.join("|") : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [header.join(","), ...(rows ?? []).map((r: any) => header.map((h) => esc(r[h])).join(","))].join("\n");
    return { csv, count: rows?.length ?? 0 };
  });

export const bulkUpdateConversations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    ids: z.array(z.string().uuid()).min(1).max(500),
    patch: z.object({
      status: z.enum(["open", "closed", "snoozed"]).optional(),
      mode: z.enum(["ai", "human"]).optional(),
    }),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("conversations").update(data.patch)
      .in("id", data.ids).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true, count: data.ids.length };
  });
