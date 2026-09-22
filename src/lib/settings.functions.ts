import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type WhatsAppSettingsUpdate = Database["public"]["Tables"]["whatsapp_settings"]["Update"];

const mask = (v: string | null | undefined) =>
  !v ? null : v.length <= 6 ? "••••" : `${v.slice(0, 3)}••••${v.slice(-3)}`;

function sanitize(s: Record<string, unknown> | null | undefined) {
  if (!s) return s;
  return {
    ...s,
    twilio_auth_token: mask(s.twilio_auth_token as string | null),
    twilio_wa_auth_token: mask(s.twilio_wa_auth_token as string | null),
    meta_access_token: mask(s.meta_access_token as string | null),
    meta_app_secret: mask(s.meta_app_secret as string | null),
    ai_api_key: mask(s.ai_api_key as string | null),
    twilio_auth_token_set: !!s.twilio_auth_token,
    twilio_wa_auth_token_set: !!s.twilio_wa_auth_token,
    meta_access_token_set: !!s.meta_access_token,
    meta_app_secret_set: !!s.meta_app_secret,
    ai_api_key_set: !!s.ai_api_key,
  };
}

async function log(supabase: SupabaseClient, userId: string, source: string, level: string, message: string, metadata: Record<string, unknown> = {}) {
  await supabase.from("provider_logs").insert({ owner_id: userId, source, level, message, metadata });
}

export const getSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    let { data } = await supabase.from("whatsapp_settings").select("*").eq("owner_id", userId).maybeSingle();
    if (!data) {
      const { data: created } = await supabase.from("whatsapp_settings").insert({ owner_id: userId }).select("*").single();
      data = created;
    }
    return { settings: sanitize(data) };
  });

const CHANNEL = z.enum(["meta_whatsapp", "twilio_whatsapp", "twilio_sms", "email"]);

const saveSchema = z.object({
  provider: z.enum(["twilio", "meta"]).optional(),
  // Twilio SMS
  twilio_account_sid: z.string().max(120).optional().nullable(),
  twilio_auth_token: z.string().max(200).optional().nullable(),
  twilio_phone_number: z.string().max(40).optional().nullable(),
  // Twilio WhatsApp (independent credentials)
  twilio_wa_account_sid: z.string().max(120).optional().nullable(),
  twilio_wa_auth_token: z.string().max(200).optional().nullable(),
  twilio_wa_phone_number: z.string().max(40).optional().nullable(),
  // Meta WhatsApp Cloud API
  meta_phone_number_id: z.string().max(80).optional().nullable(),
  meta_business_account_id: z.string().max(80).optional().nullable(),
  meta_access_token: z.string().max(500).optional().nullable(),
  webhook_verify_token: z.string().max(120).optional().nullable(),
  // AI
  ai_provider: z.enum(["lovable", "openai", "openrouter", "anthropic", "google"]).optional(),
  ai_api_key: z.string().max(300).optional().nullable(),
  ai_model: z.string().max(120).optional(),
  // Routing / failover
  channel_priority: z.array(CHANNEL).min(1).max(4).optional(),
  auto_failover: z.boolean().optional(),
  max_retry_attempts: z.number().int().min(1).max(5).optional(),
  routing_mode: z.enum(["parallel", "failover"]).optional(),
  meta_wa_enabled: z.boolean().optional(),
  twilio_wa_enabled: z.boolean().optional(),
  email_enabled: z.boolean().optional(),
  // Misc
  ai_voice_replies: z.boolean().optional(),
  sms_enabled: z.boolean().optional(),
  onboarding_step: z.number().int().min(1).max(4).optional(),
});

export const saveSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => saveSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    // Drop empty-string secrets so we don't overwrite existing values with blanks
    const patch: WhatsAppSettingsUpdate = { ...data };
    const patchObj = patch as Record<string, unknown>;
    for (const k of Object.keys(patchObj)) {
      if (patchObj[k] === undefined) delete patchObj[k];
    }
    for (const k of ["twilio_auth_token", "twilio_wa_auth_token", "meta_access_token", "ai_api_key"]) {
      if (patchObj[k] === "" || patchObj[k] == null) delete patchObj[k];
    }
    const { error } = await supabase.from("whatsapp_settings").update(patch).eq("owner_id", userId);
    if (error) throw new Error(error.message);
    await log(supabase, userId, "settings", "info", "Settings saved", { fields: Object.keys(patch) });
    return { ok: true };
  });

export const disconnectProvider = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ provider: z.enum(["twilio", "twilio_wa", "meta", "ai"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const patch: WhatsAppSettingsUpdate = { is_connected: false };
    if (data.provider === "twilio") Object.assign(patch, {
      twilio_account_sid: null, twilio_auth_token: null, twilio_phone_number: null,
      twilio_status: "pending", twilio_last_error: null,
    });
    if (data.provider === "twilio_wa") Object.assign(patch, {
      twilio_wa_account_sid: null, twilio_wa_auth_token: null, twilio_wa_phone_number: null,
      twilio_wa_status: "pending", twilio_wa_last_error: null,
    });
    if (data.provider === "meta") Object.assign(patch, {
      meta_access_token: null,
      meta_phone_number_id: null,
      meta_business_account_id: null,
      meta_business_name: null,
      meta_verified_name: null,
      meta_display_phone_number: null,
      meta_quality_rating: null,
      meta_code_verification_status: null,
      meta_connection_type: null,
      meta_waba_subscribed_at: null,
      meta_webhook_verified_at: null,
      meta_status: "pending",
      meta_last_error: null,
      connector_enabled: false,
    });
    if (data.provider === "ai") Object.assign(patch, {
      ai_api_key: null, ai_status: "pending", ai_last_error: null,
    });
    await supabase.from("whatsapp_settings").update(patch).eq("owner_id", userId);
    await log(supabase, userId, data.provider, "warn", `${data.provider} disconnected`);
    return { ok: true };
  });

// ---------- Connection tests ----------

async function getRow(supabase: SupabaseClient, userId: string) {
  const { data } = await supabase.from("whatsapp_settings").select("*").eq("owner_id", userId).maybeSingle();
  if (!data) throw new Error("Settings not found");
  return data;
}

export const testTwilio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const s = await getRow(supabase, userId);
    const sid = s.twilio_account_sid;
    const token = s.twilio_auth_token;
    if (!sid || !token) {
      await supabase.from("whatsapp_settings").update({ twilio_status: "invalid", twilio_last_error: "Missing credentials", twilio_last_tested_at: new Date().toISOString() }).eq("owner_id", userId);
      return { ok: false, error: "Add Account SID and Auth Token first" };
    }
    try {
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}.json`, {
        headers: { Authorization: `Basic ${btoa(`${sid}:${token}`)}` },
      });
      const ok = res.ok;
      const body = ok ? null : await res.text();
      await supabase.from("whatsapp_settings").update({
        twilio_status: ok ? "connected" : "invalid",
        twilio_last_error: ok ? null : `HTTP ${res.status}`,
        twilio_last_tested_at: new Date().toISOString(),
        is_connected: ok || s.is_connected,
      }).eq("owner_id", userId);
      await log(supabase, userId, "twilio", ok ? "info" : "error", ok ? "Twilio connection OK" : `Twilio failed: ${res.status}`, { body: body?.slice(0, 200) });
      return { ok, error: ok ? null : `HTTP ${res.status}` };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      await supabase.from("whatsapp_settings").update({ twilio_status: "invalid", twilio_last_error: msg, twilio_last_tested_at: new Date().toISOString() }).eq("owner_id", userId);
      return { ok: false, error: msg };
    }
  });

export const testMeta = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const s = await getRow(supabase, userId);
    const token = s.meta_access_token;
    const phoneId = s.meta_phone_number_id;
    if (!token || !phoneId) {
      await supabase.from("whatsapp_settings").update({
        meta_status: "invalid",
        meta_last_error: "Missing WhatsApp credentials. Connect your WhatsApp Business account first.",
        meta_last_tested_at: new Date().toISOString(),
      }).eq("owner_id", userId);
      return { ok: false, error: "Connect your WhatsApp Business account first" };
    }
    try {
      const res = await fetch(
        `https://graph.facebook.com/v20.0/${phoneId}?fields=display_phone_number,verified_name,status,quality_rating,code_verification_status`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const ok = res.ok;
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!ok) {
        const errorObj = body?.error as { message?: string } | undefined;
        const errMsg = errorObj?.message ?? `HTTP ${res.status}`;
        await supabase.from("whatsapp_settings").update({
          meta_status: "invalid",
          meta_last_error: errMsg,
          meta_last_tested_at: new Date().toISOString(),
        }).eq("owner_id", userId);
        await log(supabase, userId, "meta", "error", `Meta test failed: ${errMsg}`);
        return { ok: false, error: errMsg };
      }

      await supabase.from("whatsapp_settings").update({
        meta_status: "connected",
        meta_last_error: null,
        meta_last_tested_at: new Date().toISOString(),
        meta_display_phone_number: (body.display_phone_number as string | undefined) ?? s.meta_display_phone_number,
        meta_verified_name: (body.verified_name as string | undefined) ?? s.meta_verified_name,
        meta_quality_rating: (body.quality_rating as string | undefined) ?? s.meta_quality_rating,
        meta_code_verification_status: (body.code_verification_status as string | undefined) ?? s.meta_code_verification_status,
        is_connected: true,
      }).eq("owner_id", userId);
      await log(supabase, userId, "meta", "info", "Meta WhatsApp connection verified OK", {
        phone: body.display_phone_number,
        verified_name: body.verified_name,
      });
      return {
        ok: true,
        phone: body.display_phone_number as string | undefined,
        verified_name: body.verified_name as string | undefined,
        quality_rating: body.quality_rating as string | undefined,
        code_verification_status: body.code_verification_status as string | undefined,
      };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      await supabase.from("whatsapp_settings").update({
        meta_status: "invalid",
        meta_last_error: msg,
        meta_last_tested_at: new Date().toISOString(),
      }).eq("owner_id", userId);
      return { ok: false, error: msg };
    }
  });

export const testAI = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const s = await getRow(supabase, userId);
    const provider = s.ai_provider ?? "lovable";
    try {
      let url = "https://ai.gateway.lovable.dev/v1/chat/completions";
      let key = process.env.LOVABLE_API_KEY!;
      const model = s.ai_model || "google/gemini-3-flash-preview";
      if (provider === "openai") { url = "https://api.openai.com/v1/chat/completions"; key = s.ai_api_key; }
      else if (provider === "openrouter") { url = "https://openrouter.ai/api/v1/chat/completions"; key = s.ai_api_key; }
      else if (provider === "anthropic") { url = "https://api.anthropic.com/v1/messages"; key = s.ai_api_key; }
      if (!key) throw new Error("Missing API key");

      let ok = false;
      if (provider === "anthropic") {
        const r = await fetch(url, {
          method: "POST",
          headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
          body: JSON.stringify({ model, max_tokens: 8, messages: [{ role: "user", content: "ping" }] }),
        });
        ok = r.ok;
        if (!ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 150)}`);
      } else {
        const r = await fetch(url, {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model, messages: [{ role: "user", content: "ping" }], max_tokens: 8 }),
        });
        ok = r.ok;
        if (!ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 150)}`);
      }
      await supabase.from("whatsapp_settings").update({
        ai_status: "connected",
        ai_last_error: null,
        ai_last_tested_at: new Date().toISOString(),
        onboarding_step: Math.max(s.onboarding_step ?? 1, 3),
      }).eq("owner_id", userId);
      await log(supabase, userId, "ai", "info", `AI (${provider}) OK`);
      return { ok: true };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      await supabase.from("whatsapp_settings").update({ ai_status: "invalid", ai_last_error: msg, ai_last_tested_at: new Date().toISOString() }).eq("owner_id", userId);
      await log(supabase, userId, "ai", "error", `AI test failed: ${msg}`);
      return { ok: false, error: msg };
    }
  });

// Send a real test WhatsApp message via the active provider
export const sendTestMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ to: z.string().min(6).max(40), body: z.string().min(1).max(1000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const s = await getRow(supabase, userId);
    try {
      if (s.provider === "twilio") {
        const sid = s.twilio_wa_account_sid || s.twilio_account_sid;
        const token = s.twilio_wa_auth_token || s.twilio_auth_token;
        const fromNumber = s.twilio_wa_phone_number || s.twilio_phone_number;
        if (!sid || !token || !fromNumber) throw new Error("Twilio WhatsApp not configured");
        const toNumber = data.to.replace(/^whatsapp:/, "");
        const params = new URLSearchParams({
          From: fromNumber.startsWith("whatsapp:") ? fromNumber : `whatsapp:${fromNumber}`,
          To: `whatsapp:${toNumber.startsWith("+") ? toNumber : `+${toNumber}`}`,
          Body: data.body,
        });
        const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
          method: "POST",
          headers: { Authorization: `Basic ${btoa(`${sid}:${token}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
          body: params.toString(),
        });
        if (!r.ok) throw new Error(`Twilio ${r.status}: ${(await r.text()).slice(0, 200)}`);
      } else {
        if (!s.meta_access_token || !s.meta_phone_number_id) throw new Error("Meta not configured");
        const r = await fetch(`https://graph.facebook.com/v20.0/${s.meta_phone_number_id}/messages`, {
          method: "POST",
          headers: { Authorization: `Bearer ${s.meta_access_token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ messaging_product: "whatsapp", to: data.to.replace(/^whatsapp:/, "").replace(/^\+/, ""), type: "text", text: { body: data.body } }),
        });
        if (!r.ok) throw new Error(`Meta ${r.status}: ${(await r.text()).slice(0, 200)}`);
      }
      await supabase.from("whatsapp_settings").update({
        onboarding_step: Math.max(s.onboarding_step ?? 1, 4),
      }).eq("owner_id", userId);
      await log(supabase, userId, s.provider, "info", `Test message sent to ${data.to}`);
      return { ok: true };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      await log(supabase, userId, s.provider, "error", `Test send failed: ${msg}`);
      throw new Error(msg);
    }
  });

export const getLogs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("provider_logs").select("*").eq("owner_id", context.userId)
      .order("created_at", { ascending: false }).limit(50);
    return { logs: data ?? [] };
  });

export const clearLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await context.supabase.from("provider_logs").delete().eq("owner_id", context.userId);
    return { ok: true };
  });

export const testTwilioWhatsApp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const s = await getRow(supabase, userId);
    const sid = s.twilio_wa_account_sid;
    const token = s.twilio_wa_auth_token;
    const phone = s.twilio_wa_phone_number;
    if (!sid || !token || !phone) {
      await supabase.from("whatsapp_settings").update({
        twilio_wa_status: "invalid",
        twilio_wa_last_error: "Missing credentials",
        twilio_wa_last_tested_at: new Date().toISOString(),
      }).eq("owner_id", userId);
      return { ok: false, error: "Add Account SID, Auth Token and WhatsApp sender number first" };
    }
    try {
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}.json`, {
        headers: { Authorization: `Basic ${btoa(`${sid}:${token}`)}` },
      });
      const ok = res.ok;
      await supabase.from("whatsapp_settings").update({
        twilio_wa_status: ok ? "connected" : "invalid",
        twilio_wa_last_error: ok ? null : `HTTP ${res.status}`,
        twilio_wa_last_tested_at: new Date().toISOString(),
        is_connected: ok || s.is_connected,
        onboarding_step: ok ? Math.max(s.onboarding_step ?? 1, 2) : (s.onboarding_step ?? 1),
      }).eq("owner_id", userId);
      await log(supabase, userId, "twilio_wa", ok ? "info" : "error",
        ok ? "Twilio WhatsApp OK" : `Twilio WhatsApp failed: ${res.status}`);
      return { ok, error: ok ? null : `HTTP ${res.status}` };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      await supabase.from("whatsapp_settings").update({
        twilio_wa_status: "invalid",
        twilio_wa_last_error: msg,
        twilio_wa_last_tested_at: new Date().toISOString(),
      }).eq("owner_id", userId);
      return { ok: false, error: msg };
    }
  });

export const getDeliveryLogs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("delivery_logs").select("*").eq("owner_id", context.userId)
      .order("created_at", { ascending: false }).limit(100);
    return { logs: data ?? [] };
  });

