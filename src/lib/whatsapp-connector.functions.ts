// UI-facing server functions for the Lovable WhatsApp Business connector.
// Each workspace (tenant) can store its own connection key; if none is stored,
// the project-level connector key is used (existing connection stays untouched).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const SELECT =
  "connector_enabled, connector_api_key, connector_phone_number_id, connector_display_phone_number, connector_waba_id, connector_status, connector_last_error, connector_last_tested_at, connector_last_inbound_at";

function mask(key?: string | null) {
  if (!key) return null;
  return `${key.slice(0, 6)}••••${key.slice(-4)}`;
}

async function loadRow(supabase: any, userId: string) {
  const { data } = await supabase
    .from("whatsapp_settings")
    .select(SELECT)
    .eq("owner_id", userId)
    .maybeSingle();
  return data as any;
}

export const getConnectorStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const row = await loadRow(supabase, userId);

    const tenantKey: string | null = row?.connector_api_key ?? null;
    const usingOwnKey = !!tenantKey;
    const linked = usingOwnKey || !!process.env.WHATSAPP_API_KEY;

    let phone: any = null;
    let error: string | null = null;
    if (linked) {
      try {
        const { getConnectorPhoneNumber } = await import("./whatsapp-connector.server");
        phone = await getConnectorPhoneNumber(tenantKey);
      } catch (e) {
        error = (e as Error).message;
      }
    }

    const settings = row ? { ...row, connector_api_key: mask(tenantKey) } : null;
    return { linked, usingOwnKey, settings, phone, error };
  });

export const setConnectorEnabled = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ enabled: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await supabase
      .from("whatsapp_settings")
      .update({ connector_enabled: data.enabled })
      .eq("owner_id", userId);
    return { ok: true };
  });

/** Save (or clear) this workspace's own connector connection key. */
export const saveConnectorApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ apiKey: z.string().max(400) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const value = data.apiKey.trim() || null;
    const { error } = await supabase
      .from("whatsapp_settings")
      .update({
        connector_api_key: value,
        connector_status: null,
        connector_last_error: null,
        connector_phone_number_id: null,
        connector_display_phone_number: null,
      })
      .eq("owner_id", userId);
    if (error) throw new Error(error.message);
    return { ok: true, cleared: !value };
  });

/** Pull the connected number from Meta and store it, so the webhook can route to this workspace. */
export const testConnector = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const row = await loadRow(supabase, userId);
    try {
      const { getConnectorPhoneNumber } = await import("./whatsapp-connector.server");
      const p: any = await getConnectorPhoneNumber(row?.connector_api_key ?? null);
      await supabase
        .from("whatsapp_settings")
        .update({
          connector_phone_number_id: p?.id ?? null,
          connector_display_phone_number: p?.display_phone_number ?? null,
          connector_status: "connected",
          connector_last_error: null,
          connector_last_tested_at: new Date().toISOString(),
        })
        .eq("owner_id", userId);
      return { ok: true as const, phone: p };
    } catch (e) {
      await supabase
        .from("whatsapp_settings")
        .update({
          connector_status: "invalid",
          connector_last_error: (e as Error).message,
          connector_last_tested_at: new Date().toISOString(),
        })
        .eq("owner_id", userId);
      return { ok: false as const, error: (e as Error).message };
    }
  });

export const sendConnectorTestMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ to: z.string().min(6).max(30), body: z.string().min(1).max(1000) }).parse(d))
  .handler(async ({ data, context }) => {
    const row = await loadRow(context.supabase, context.userId);
    const { sendConnectorWhatsApp } = await import("./whatsapp-connector.server");
    return await sendConnectorWhatsApp({ to: data.to, body: data.body, connKey: row?.connector_api_key ?? null });
  });
