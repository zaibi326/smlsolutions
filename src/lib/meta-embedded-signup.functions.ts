// Meta WhatsApp Embedded Signup (Tech Provider flow).
// Client opens FB.login with config_id, gets back a short-lived auth `code`
// + the selected `phone_number_id` / `waba_id`. We exchange code → access
// token server-side, fetch business + phone metadata, save per-workspace
// credentials, and subscribe the WABA to our app webhook.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const GRAPH = "https://graph.facebook.com/v20.0";

export const getEmbeddedSignupConfig = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    return {
      appId: process.env.META_APP_ID ?? null,
      configId: process.env.META_CONFIG_ID ?? null,
      graphVersion: "v20.0",
      configured: !!(process.env.META_APP_ID && process.env.META_APP_SECRET && process.env.META_CONFIG_ID),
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
    const appId = process.env.META_APP_ID;
    const appSecret = process.env.META_APP_SECRET;
    if (!appId || !appSecret) {
      throw new Error("Meta Embedded Signup is not configured. Add META_APP_ID, META_APP_SECRET and META_CONFIG_ID secrets.");
    }

    // 1. Exchange code → access token (tech-provider flow returns business access token)
    const tokenRes = await fetch(
      `${GRAPH}/oauth/access_token?` +
        new URLSearchParams({
          client_id: appId,
          client_secret: appSecret,
          code: data.code,
        }).toString(),
    );
    const tokenJson: any = await tokenRes.json();
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(`Token exchange failed: ${tokenJson.error?.message ?? tokenRes.status}`);
    }
    const accessToken: string = tokenJson.access_token;

    // 2. Discover WABA ids owned by this token (if not provided)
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

    // 3. Fetch business + phone metadata
    const wabaInfoRes = await fetch(
      `${GRAPH}/${wabaId}?fields=name,owner_business_info{name},phone_numbers{id,display_phone_number,verified_name}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const wabaInfo: any = await wabaInfoRes.json();
    if (wabaInfoRes.ok) {
      businessName = wabaInfo.owner_business_info?.name ?? wabaInfo.name ?? null;
      const phones = wabaInfo.phone_numbers?.data ?? [];
      const chosen = phoneNumberId
        ? phones.find((p: any) => p.id === phoneNumberId)
        : phones[0];
      if (chosen) {
        phoneNumberId = chosen.id;
        displayPhone = chosen.display_phone_number ?? null;
      }
    }
    if (!phoneNumberId) throw new Error("No phone number found on the selected WhatsApp Business Account.");

    // 4. Subscribe our app to this WABA's webhook
    let subscribedAt: string | null = null;
    try {
      const subRes = await fetch(`${GRAPH}/${wabaId}/subscribed_apps`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (subRes.ok) subscribedAt = new Date().toISOString();
      else {
        const t = await subRes.text();
        console.warn("[meta-es] subscribe failed", subRes.status, t.slice(0, 200));
      }
    } catch (e) {
      console.warn("[meta-es] subscribe error", e);
    }

    // 5. Persist per-workspace (tenant isolation enforced by RLS + owner_id filter)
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
    const { error: upErr } = await supabase
      .from("whatsapp_settings")
      .update(patch)
      .eq("owner_id", userId);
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
