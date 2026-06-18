// Calendly per-user helpers. Token & signing key stored in the `integrations`
// table (provider: 'calendly') via the Settings UI — no project-level secret.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const CAL_BASE = "https://api.calendly.com";

async function getCfg(supabase: any, userId: string) {
  const { data } = await supabase.from("integrations").select("config")
    .eq("owner_id", userId).eq("provider", "calendly").maybeSingle();
  const cfg = (data?.config ?? {}) as Record<string, any>;
  if (!cfg.personal_access_token) throw new Error("Calendly not connected — add token in Settings");
  return cfg;
}

async function cf(token: string, path: string, init: RequestInit = {}) {
  const r = await fetch(`${CAL_BASE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!r.ok) throw new Error(`Calendly ${r.status}: ${await r.text()}`);
  return r.json();
}

export const calendlyMe = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const cfg = await getCfg(context.supabase, context.userId);
    const me = await cf(String(cfg.personal_access_token), "/users/me");
    return me.resource;
  });

export const createCalendlyWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { callbackUrlBase: string }) => z.object({ callbackUrlBase: z.string().url() }).parse(d))
  .handler(async ({ data, context }) => {
    const cfg = await getCfg(context.supabase, context.userId);
    if (!cfg.webhook_signing_key) throw new Error("Add Webhook Signing Key in Settings first");
    const token = String(cfg.personal_access_token);
    const me = await cf(token, "/users/me");
    const user = me.resource;
    const callbackUrl = `${data.callbackUrlBase.replace(/\/$/, "")}/api/public/webhooks/calendly?owner=${context.userId}`;
    const created = await cf(token, "/webhook_subscriptions", {
      method: "POST",
      body: JSON.stringify({
        url: callbackUrl,
        events: ["invitee.created", "invitee.canceled"],
        organization: user.current_organization,
        user: user.uri,
        scope: "user",
        signing_key: String(cfg.webhook_signing_key),
      }),
    });
    return created.resource;
  });

export const listCalendlyWebhooks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const cfg = await getCfg(context.supabase, context.userId);
    const token = String(cfg.personal_access_token);
    const me = await cf(token, "/users/me");
    const params = new URLSearchParams({
      organization: me.resource.current_organization, user: me.resource.uri, scope: "user",
    });
    const list = await cf(token, `/webhook_subscriptions?${params}`);
    return list.collection ?? [];
  });

export const deleteCalendlyWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { uri: string }) => z.object({ uri: z.string() }).parse(d))
  .handler(async ({ data, context }) => {
    const cfg = await getCfg(context.supabase, context.userId);
    const id = data.uri.split("/").pop();
    await cf(String(cfg.personal_access_token), `/webhook_subscriptions/${id}`, { method: "DELETE" });
    return { ok: true };
  });
