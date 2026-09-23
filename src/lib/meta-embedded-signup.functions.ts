// Meta WhatsApp Embedded Signup (Tech Provider flow).
// Per-workspace Meta App credentials (App ID / Secret / Config ID) are
// stored on whatsapp_settings; env vars are used as a fallback if the
// workspace hasn't entered their own.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const GRAPH = "https://graph.facebook.com/v20.0";

async function loadMetaApp(supabase: any, userId: string) {
  const { data } = await supabase
    .from("whatsapp_settings")
    .select("meta_app_id, meta_app_secret, meta_config_id")
    .eq("owner_id", userId)
    .maybeSingle();
  const appId = data?.meta_app_id || process.env.META_APP_ID || null;
  const appSecret = data?.meta_app_secret || process.env.META_APP_SECRET || null;
  const configId = data?.meta_config_id || process.env.META_CONFIG_ID || null;
  return { appId, appSecret, configId };
}

export const getEmbeddedSignupConfig = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { appId, appSecret, configId } = await loadMetaApp(context.supabase, context.userId);
    return {
      appId,
      configId,
      graphVersion: "v20.0",
      configured: !!(appId && appSecret && configId),
    };
  });

const exchangeSchema = z.object({
  code: z.string().min(10).max(2000),
  waba_id: z.string().min(1).max(80).optional().nullable(),
  phone_number_id: z.string().min(1).max(80).optional().nullable(),
});

export const exchangeEmbeddedSignup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => exchangeSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { appId, appSecret } = await loadMetaApp(supabase, userId);
    if (!appId || !appSecret) {
      throw new Error("Meta App credentials missing. Enter Meta App ID, App Secret and Config ID in Settings.");
    }

    // 1. Exchange code → access token
    const tokenRes = await fetch(
      `${GRAPH}/oauth/access_token?` +
        new URLSearchParams({ client_id: appId, client_secret: appSecret, code: data.code }).toString(),
    );
    const tokenJson: any = await tokenRes.json();
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(`Token exchange failed: ${tokenJson.error?.message ?? tokenRes.status}`);
    }
    const accessToken: string = tokenJson.access_token;

    // 2. Discover WABA from grant if missing
    let wabaId = data.waba_id ?? null;
    let phoneNumberId = data.phone_number_id ?? null;
    let businessName: string | null = null;
    let displayPhone: string | null = null;

    if (!wabaId) {
      const r = await fetch(`${GRAPH}/debug_token?input_token=${accessToken}&access_token=${appId}|${appSecret}`);
      const j: any = await r.json();
      const granular = j?.data?.granular_scopes ?? [];
      const wabaScope = granular.find((g: any) => g.scope === "whatsapp_business_management");
      wabaId = wabaScope?.target_ids?.[0] ?? null;
    }
    if (!wabaId) throw new Error("Could not determine WhatsApp Business Account from grant.");

    // 3. Business + phone metadata
    const wabaInfoRes = await fetch(
      `${GRAPH}/${wabaId}?fields=name,owner_business_info{name},phone_numbers{id,display_phone_number,verified_name}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const wabaInfo: any = await wabaInfoRes.json();
    if (wabaInfoRes.ok) {
      businessName = wabaInfo.owner_business_info?.name ?? wabaInfo.name ?? null;
      const phones = wabaInfo.phone_numbers?.data ?? [];
      const chosen = phoneNumberId ? phones.find((p: any) => p.id === phoneNumberId) : phones[0];
      if (chosen) {
        phoneNumberId = chosen.id;
        displayPhone = chosen.display_phone_number ?? null;
      }
    }
    if (!phoneNumberId) throw new Error("No phone number found on the selected WhatsApp Business Account.");

    // 4. Subscribe app to WABA webhook
    let subscribedAt: string | null = null;
    try {
      const subRes = await fetch(`${GRAPH}/${wabaId}/subscribed_apps`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (subRes.ok) subscribedAt = new Date().toISOString();
      else console.warn("[meta-es] subscribe failed", subRes.status, (await subRes.text()).slice(0, 200));
    } catch (e) {
      console.warn("[meta-es] subscribe error", e);
    }

    // 5. Persist per-workspace
    const patch = {
      provider: "meta",
      meta_phone_number_id: phoneNumberId,
      meta_business_account_id: wabaId,
      meta_access_token: accessToken,
      meta_connection_type: "embedded_signup",
      meta_business_name: businessName,
      meta_display_phone_number: displayPhone,
      meta_status: "connected",
      meta_last_error: null,
      meta_last_tested_at: new Date().toISOString(),
      meta_webhook_verified_at: new Date().toISOString(),
      meta_waba_subscribed_at: subscribedAt,
      is_connected: true,
    };
    const { error: upErr } = await supabase.from("whatsapp_settings").update(patch).eq("owner_id", userId);
    if (upErr) throw new Error(upErr.message);

    await supabase.from("provider_logs").insert({
      owner_id: userId,
      source: "meta",
      level: "info",
      message: `✅ Meta Embedded Signup connected: ${businessName ?? "business"} / ${displayPhone ?? phoneNumberId}`,
      metadata: { wabaId, phoneNumberId, subscribed: !!subscribedAt },
    });

    return {
      ok: true,
      business_name: businessName,
      display_phone_number: displayPhone,
      phone_number_id: phoneNumberId,
      waba_id: wabaId,
      subscribed: !!subscribedAt,
    };
  });

// Save per-workspace Meta App credentials (used by the Settings UI).
const saveAppSchema = z.object({
  meta_app_id: z.string().max(80).optional().nullable(),
  meta_app_secret: z.string().max(200).optional().nullable(),
  meta_config_id: z.string().max(80).optional().nullable(),
});

export const saveMetaAppCredentials = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => saveAppSchema.parse(d))
  .handler(async ({ data, context }) => {
    const patch: any = {};
    if (data.meta_app_id !== undefined) patch.meta_app_id = data.meta_app_id || null;
    if (data.meta_config_id !== undefined) patch.meta_config_id = data.meta_config_id || null;
    // Don't overwrite saved secret with blank
    if (data.meta_app_secret) patch.meta_app_secret = data.meta_app_secret;
    if (Object.keys(patch).length === 0) return { ok: true };
    const { error } = await context.supabase
      .from("whatsapp_settings")
      .update(patch)
      .eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
