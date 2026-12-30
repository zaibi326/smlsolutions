import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import crypto from "crypto";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

function hash(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export const listApiKeys = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("api_keys")
      .select("id, name, key_prefix, last_used_at, is_active, created_at")
      .eq("owner_id", context.userId)
      .order("created_at", { ascending: false });
    return { keys: data ?? [] };
  });

export const createApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ name: z.string().min(1).max(80) }).parse(d))
  .handler(async ({ data, context }) => {
    const token = `lvl_${crypto.randomBytes(24).toString("hex")}`;
    const prefix = token.slice(0, 10);
    const key_hash = hash(token);
    const { error } = await context.supabase.from("api_keys").insert({
      owner_id: context.userId,
      name: data.name,
      key_prefix: prefix,
      key_hash,
    });
    if (error) throw new Error(error.message);
    return { token, prefix };
  });

export const revokeApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("api_keys")
      .update({ is_active: false }).eq("id", data.id).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// -------- Webhook endpoints --------
export const listWebhooks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [hookRes, delRes] = await Promise.all([
      context.supabase.from("webhook_endpoints").select("*").eq("owner_id", context.userId).order("created_at", { ascending: false }),
      context.supabase.from("webhook_deliveries").select("id, endpoint_id, event, status, response_code, created_at").eq("owner_id", context.userId).order("created_at", { ascending: false }).limit(50),
    ]);
    return { webhooks: hookRes.data ?? [], deliveries: delRes.data ?? [] };
  });

const EVENTS = ["lead.created", "lead.qualified", "lead.stage_changed", "lead.won", "invoice.sent", "invoice.paid"] as const;

export const saveWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    id: z.string().uuid().optional(),
    url: z.string().url().max(500),
    events: z.array(z.enum(EVENTS)).default([]),
    is_active: z.boolean().default(true),
  }).parse(d))
  .handler(async ({ data, context }) => {
    if (data.id) {
      const { error } = await context.supabase.from("webhook_endpoints").update({
        url: data.url, events: data.events, is_active: data.is_active,
      }).eq("id", data.id).eq("owner_id", context.userId);
      if (error) throw new Error(error.message);
      return { ok: true };
    }
    const secret = `whsec_${crypto.randomBytes(24).toString("hex")}`;
    const { data: row, error } = await context.supabase.from("webhook_endpoints").insert({
      owner_id: context.userId, url: data.url, events: data.events, is_active: data.is_active, secret,
    }).select("id, secret").single();
    if (error) throw new Error(error.message);
    return { ok: true, id: row.id, secret: row.secret };
  });

export const deleteWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("webhook_endpoints").delete().eq("id", data.id).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
