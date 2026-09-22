// Meta WhatsApp Embedded Signup (Tech Provider flow).
// Per-workspace Meta App credentials (App ID / Secret / Config ID) are
// stored on whatsapp_settings; env vars are used as a fallback if the
// workspace hasn't entered their own.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const GRAPH = "https://graph.facebook.com/v20.0";

type WhatsAppSettingsUpdate = Database["public"]["Tables"]["whatsapp_settings"]["Update"];

async function loadMetaApp(supabase: SupabaseClient<Database>, userId: string) {
  // 1. First priority: Server environment variables (production secrets)
  let appId = process.env.META_APP_ID || null;
  let appSecret = process.env.META_APP_SECRET || null;
  let configId = process.env.META_CONFIG_ID || null;

  // 2. Second priority: Current workspace's explicit override
  if (!appId || !appSecret || !configId) {
    const { data: userRow } = await supabase
      .from("whatsapp_settings")
      .select("meta_app_id, meta_app_secret, meta_config_id")
      .eq("owner_id", userId)
      .maybeSingle();

    if (userRow) {
      if (!appId) appId = (userRow.meta_app_id as string | undefined) || null;
      if (!appSecret) appSecret = (userRow.meta_app_secret as string | undefined) || null;
      if (!configId) configId = (userRow.meta_config_id as string | undefined) || null;
    }
  }

  // 3. Third priority: Platform Admin fallback across the SaaS.
  // In a multi-tenant setup, clients do not configure technical Meta App credentials.
  // SML Solutions platform-level Meta App credentials saved by the administrator
  // are loaded securely here for Embedded Signup across all tenant workspaces.
  if (!appId || !appSecret || !configId) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: platformRow } = await supabaseAdmin
      .from("whatsapp_settings")
      .select("meta_app_id, meta_app_secret, meta_config_id")
      .not("meta_app_id", "is", null)
      .limit(1)
      .maybeSingle();

    if (platformRow) {
      if (!appId) appId = (platformRow.meta_app_id as string | undefined) || null;
      if (!appSecret) appSecret = (platformRow.meta_app_secret as string | undefined) || null;
      if (!configId) configId = (platformRow.meta_config_id as string | undefined) || null;
    }
  }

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
    const tokenJson = (await tokenRes.json()) as { access_token?: string; error?: { message?: string } };
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(`Token exchange failed: ${tokenJson.error?.message ?? tokenRes.status}`);
    }
    const shortToken: string = tokenJson.access_token;

    // 1b. Exchange for long-lived access token (60-day or permanent System User token)
    let accessToken: string = shortToken;
    try {
      const longRes = await fetch(
        `${GRAPH}/oauth/access_token?` +
          new URLSearchParams({
            grant_type: "fb_exchange_token",
            client_id: appId,
            client_secret: appSecret,
            fb_exchange_token: shortToken,
          }).toString(),
      );
      const longJson = (await longRes.json()) as { access_token?: string };
      if (longRes.ok && longJson.access_token) {
        accessToken = longJson.access_token;
      }
    } catch (e) {
      console.warn("[meta-es] Long-lived token exchange note:", e);
    }

    // 2. Discover WABA from grant if missing
    let wabaId = data.waba_id ?? null;
    let phoneNumberId = data.phone_number_id ?? null;
    let businessName: string | null = null;
    let verifiedName: string | null = null;
    let displayPhone: string | null = null;
    let qualityRating: string | null = null;
    let codeVerificationStatus: string | null = null;

    if (!wabaId) {
      const r = await fetch(`${GRAPH}/debug_token?input_token=${accessToken}&access_token=${appId}|${appSecret}`);
      const j = (await r.json()) as { data?: { granular_scopes?: Array<{ scope: string; target_ids?: string[] }> } };
      const granular = j?.data?.granular_scopes ?? [];
      const wabaScope = granular.find((g) => g.scope === "whatsapp_business_management");
      wabaId = wabaScope?.target_ids?.[0] ?? null;
    }
    if (!wabaId) throw new Error("Could not determine WhatsApp Business Account from grant.");

    // 3. Business + phone metadata
    const wabaInfoRes = await fetch(
      `${GRAPH}/${wabaId}?fields=id,name,owner_business_info{id,name},phone_numbers{id,display_phone_number,verified_name,code_verification_status,quality_rating}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const wabaInfo = (await wabaInfoRes.json()) as {
      name?: string;
      owner_business_info?: { name?: string };
      phone_numbers?: {
        data?: Array<{
          id: string;
          display_phone_number?: string;
          verified_name?: string;
          code_verification_status?: string;
          quality_rating?: string;
        }>;
      };
    };
    if (wabaInfoRes.ok) {
      businessName = wabaInfo.owner_business_info?.name ?? wabaInfo.name ?? null;
      const phones = wabaInfo.phone_numbers?.data ?? [];
      const chosen = phoneNumberId ? phones.find((p) => p.id === phoneNumberId) : phones[0];
      if (chosen) {
        phoneNumberId = chosen.id;
        displayPhone = chosen.display_phone_number ?? null;
        verifiedName = chosen.verified_name ?? null;
        qualityRating = chosen.quality_rating ?? null;
        codeVerificationStatus = chosen.code_verification_status ?? null;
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

    // 5. Persist per-workspace into whatsapp_settings
    const patch: WhatsAppSettingsUpdate = {
      provider: "meta",
      meta_phone_number_id: phoneNumberId,
      meta_business_account_id: wabaId,
      meta_access_token: accessToken,
      meta_connection_type: "embedded_signup",
      meta_business_name: businessName,
      meta_verified_name: verifiedName,
      meta_display_phone_number: displayPhone,
      meta_quality_rating: qualityRating,
      meta_code_verification_status: codeVerificationStatus,
      meta_status: "connected",
      meta_last_error: null,
      meta_last_tested_at: new Date().toISOString(),
      meta_webhook_verified_at: new Date().toISOString(),
      meta_waba_subscribed_at: subscribedAt,
      meta_wa_enabled: true,
      is_connected: true,
    };
    const { error: upErr } = await supabase
      .from("whatsapp_settings")
      .upsert({ owner_id: userId, ...patch }, { onConflict: "owner_id" });
    if (upErr) throw new Error(upErr.message);

    await supabase.from("provider_logs").insert({
      owner_id: userId,
      source: "meta",
      level: "info",
      message: `✅ Meta WhatsApp Connected: ${businessName ?? "Business"} (${displayPhone ?? phoneNumberId})`,
      metadata: { wabaId, phoneNumberId, verifiedName, qualityRating, subscribed: !!subscribedAt },
    });

    return {
      ok: true,
      business_name: businessName,
      verified_name: verifiedName,
      display_phone_number: displayPhone,
      phone_number_id: phoneNumberId,
      waba_id: wabaId,
      quality_rating: qualityRating,
      code_verification_status: codeVerificationStatus,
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
    const patch: WhatsAppSettingsUpdate = {};
    if (data.meta_app_id !== undefined) patch.meta_app_id = data.meta_app_id || null;
    if (data.meta_config_id !== undefined) patch.meta_config_id = data.meta_config_id || null;
    // Don't overwrite saved secret with blank
    if (data.meta_app_secret) patch.meta_app_secret = data.meta_app_secret;
    if (Object.keys(patch).length === 0) return { ok: true };
    const { error } = await context.supabase
      .from("whatsapp_settings")
      .upsert({ owner_id: context.userId, ...patch }, { onConflict: "owner_id" });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
