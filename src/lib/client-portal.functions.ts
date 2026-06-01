// Generate / revoke per-contact client portal tokens.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

function randToken(len = 24) {
  const a = new Uint8Array(len);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

export const createPortalToken = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { contact_id: string; days?: number }) => d)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const token = randToken(20);
    const expires = new Date(Date.now() + (data.days ?? 30) * 86400_000).toISOString();
    const { error } = await supabase.from("client_portal_tokens").insert({
      token,
      owner_id: userId,
      contact_id: data.contact_id,
      expires_at: expires,
    });
    if (error) throw new Error(error.message);
    return { token, expires_at: expires };
  });

export const listPortalTokens = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { contact_id: string }) => d)
  .handler(async ({ context, data }) => {
    const { data: rows, error } = await context.supabase
      .from("client_portal_tokens")
      .select("*")
      .eq("contact_id", data.contact_id)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return { tokens: rows ?? [] };
  });

export const revokePortalToken = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { token: string }) => d)
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase.from("client_portal_tokens").delete().eq("token", data.token);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
