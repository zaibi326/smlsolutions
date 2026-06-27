// Generic third-party integrations: Google Calendar, Outlook Calendar, Meta Messenger/Instagram.
// All credentials are stored per-user in the `integrations` table (RLS scoped to owner).
// The app works fine when these are not connected — integrations are purely additive.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type ProviderId = "google_calendar" | "outlook_calendar" | "meta_messenger" | "email_smtp" | "calendly";

const SECRET_FIELDS: Record<ProviderId, string[]> = {
  google_calendar: ["client_secret", "refresh_token", "access_token"],
  outlook_calendar: ["client_secret", "refresh_token", "access_token"],
  meta_messenger: ["page_access_token"],
  email_smtp: ["smtp_password"],
  calendly: ["personal_access_token", "webhook_signing_key"],
};

const PROVIDER_ENUM = ["google_calendar", "outlook_calendar", "meta_messenger", "email_smtp", "calendly"] as const;

const mask = (v: any) => {
  if (typeof v !== "string" || !v) return v;
  if (v.length <= 6) return "••••";
  return `${v.slice(0, 3)}••••${v.slice(-3)}`;
};

function sanitize(row: any) {
  if (!row) return row;
  const config = { ...(row.config ?? {}) };
  const secretKeys = SECRET_FIELDS[row.provider as ProviderId] ?? [];
  const flags: Record<string, boolean> = {};
  for (const k of secretKeys) {
    flags[`${k}_set`] = !!config[k];
    if (config[k]) config[k] = mask(config[k]);
  }
  return { ...row, config: { ...config, ...flags } };
}

// --------- List all integrations for the current user ---------
export const listIntegrations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("integrations").select("*")
      .eq("owner_id", context.userId);
    return { integrations: (data ?? []).map(sanitize) };
  });

// --------- Save / upsert one integration ---------
const saveSchema = z.object({
  provider: z.enum(PROVIDER_ENUM),
  config: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).default({}),
});

export const saveIntegration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => saveSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    // Merge with existing config so blank secret inputs don't wipe stored secrets
    const { data: existing } = await supabase.from("integrations")
      .select("config").eq("owner_id", userId).eq("provider", data.provider).maybeSingle();
    const existingCfg = (existing?.config ?? {}) as Record<string, any>;
    const merged: Record<string, any> = { ...existingCfg };
    const secretKeys = SECRET_FIELDS[data.provider];

    for (const [k, v] of Object.entries(data.config)) {
      if (secretKeys.includes(k)) {
        if (v && v !== "") merged[k] = v; // skip empty so we keep existing
      } else {
        merged[k] = v;
      }
    }
    const row = {
      owner_id: userId,
      provider: data.provider,
      config: merged,
      updated_at: new Date().toISOString(),
    };
    if (existing) {
      await supabase.from("integrations").update(row).eq("owner_id", userId).eq("provider", data.provider);
    } else {
      await supabase.from("integrations").insert(row);
    }
    return { ok: true };
  });

// --------- Test connection ---------
export const testIntegration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    provider: z.enum(PROVIDER_ENUM),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: row } = await supabase.from("integrations").select("*")
      .eq("owner_id", userId).eq("provider", data.provider).maybeSingle();
    if (!row) return await markStatus(supabase, userId, data.provider, "invalid", "No credentials saved");

    const cfg = (row.config ?? {}) as Record<string, any>;
    try {
      if (data.provider === "google_calendar") {
        if (!cfg.client_id || !cfg.client_secret) throw new Error("Add Client ID and Client Secret");
        if (!cfg.refresh_token) throw new Error("Not connected — complete OAuth flow to get a refresh token");
        const tok = await refreshGoogleToken(String(cfg.client_id), String(cfg.client_secret), String(cfg.refresh_token));
        const r = await fetch("https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=1", {
          headers: { Authorization: `Bearer ${tok}` },
        });
        if (!r.ok) throw new Error(`Calendar API ${r.status}`);
      } else if (data.provider === "outlook_calendar") {
        if (!cfg.client_id || !cfg.client_secret) throw new Error("Add Client ID and Client Secret");
        if (!cfg.refresh_token) throw new Error("Not connected — complete OAuth flow to get a refresh token");
        const tok = await refreshOutlookToken(String(cfg.client_id), String(cfg.client_secret), String(cfg.refresh_token), String(cfg.tenant_id || "common"));
        const r = await fetch("https://graph.microsoft.com/v1.0/me/calendars?$top=1", {
          headers: { Authorization: `Bearer ${tok}` },
        });
        if (!r.ok) throw new Error(`Graph API ${r.status}`);
      } else if (data.provider === "meta_messenger") {
        if (!cfg.page_access_token || !cfg.page_id) throw new Error("Add Page ID and Page Access Token");
        const r = await fetch(`https://graph.facebook.com/v20.0/${cfg.page_id}?fields=name,id&access_token=${encodeURIComponent(String(cfg.page_access_token))}`);
        const body = await r.text();
        if (!r.ok) throw new Error(`Meta Graph ${r.status}: ${body.slice(0, 120)}`);
      } else if (data.provider === "email_smtp") {
        if (!cfg.smtp_host) throw new Error("Add SMTP host");
        if (!cfg.smtp_port) throw new Error("Add SMTP port");
        if (!cfg.smtp_username) throw new Error("Add SMTP username");
        if (!cfg.smtp_password) throw new Error("Add SMTP password");
        if (!cfg.sender_email) throw new Error("Add sender email");
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(cfg.sender_email))) throw new Error("Sender email is invalid");
        const port = Number(cfg.smtp_port);
        if (!port || port < 1 || port > 65535) throw new Error("SMTP port must be 1-65535");
        // Try sending a probe email if a test address is provided
        const testTo = cfg.test_email ? String(cfg.test_email) : String(cfg.sender_email);
        const { sendEmailWithIntegration } = await import("@/lib/email-sender.server");
        await sendEmailWithIntegration({
          cfg,
          to: testTo,
          subject: "SML Solutions SMTP test ✓",
          text: "Your SMTP integration is configured correctly. You can now receive automated notifications from SML Solutions.",
        });
      } else if (data.provider === "calendly") {
        if (!cfg.personal_access_token) throw new Error("Add your Calendly Personal Access Token");
        if (!cfg.webhook_signing_key) throw new Error("Add a Webhook Signing Key (any random string)");
        const r = await fetch("https://api.calendly.com/users/me", {
          headers: { Authorization: `Bearer ${cfg.personal_access_token}` },
        });
        if (!r.ok) throw new Error(`Calendly API ${r.status}: ${(await r.text()).slice(0, 120)}`);
      }

      return await markStatus(supabase, userId, data.provider, "connected", null);
    } catch (e: any) {
      return await markStatus(supabase, userId, data.provider, "invalid", e.message);
    }
  });

async function markStatus(supabase: any, userId: string, provider: string, status: "connected" | "invalid", error: string | null) {
  await supabase.from("integrations").update({
    status,
    is_connected: status === "connected",
    last_error: error,
    last_tested_at: new Date().toISOString(),
  }).eq("owner_id", userId).eq("provider", provider);
  return { ok: status === "connected", error };
}

// --------- Disconnect ---------
export const disconnectIntegration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    provider: z.enum(PROVIDER_ENUM),
  }).parse(d))
  .handler(async ({ data, context }) => {
    await context.supabase.from("integrations")
      .delete().eq("owner_id", context.userId).eq("provider", data.provider);
    return { ok: true };
  });

// --------- OAuth token helpers (used by test + future sync) ---------
export async function refreshGoogleToken(clientId: string, clientSecret: string, refreshToken: string): Promise<string> {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId, client_secret: clientSecret,
      refresh_token: refreshToken, grant_type: "refresh_token",
    }).toString(),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Google token refresh failed: ${j.error_description || j.error || r.status}`);
  return j.access_token;
}

export async function refreshOutlookToken(clientId: string, clientSecret: string, refreshToken: string, tenantId = "common"): Promise<string> {
  const r = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId, client_secret: clientSecret,
      refresh_token: refreshToken, grant_type: "refresh_token",
      scope: "offline_access Calendars.ReadWrite",
    }).toString(),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Outlook token refresh failed: ${j.error_description || j.error || r.status}`);
  return j.access_token;
}
