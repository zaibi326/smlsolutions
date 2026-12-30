// Shared by the public v1 API: turns an X-API-Key header into a workspace id.
import crypto from "crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export async function authenticateApiKey(request: Request): Promise<string | null> {
  const key = request.headers.get("x-api-key");
  if (!key) return null;
  const hash = crypto.createHash("sha256").update(key).digest("hex");
  const { data } = await supabaseAdmin
    .from("api_keys").select("id, owner_id, is_active").eq("key_hash", hash).maybeSingle();
  if (!data?.is_active) return null;
  await supabaseAdmin.from("api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  return data.owner_id;
}

export function apiJson(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  });
}

export const apiPreflight = (methods: string) => new Response(null, {
  status: 204,
  headers: {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": `${methods}, OPTIONS`,
    "Access-Control-Allow-Headers": "Content-Type, X-API-Key",
  },
});
