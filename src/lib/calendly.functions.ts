// Calendly API helpers (BYO Personal Access Token).
// Token stored in CALENDLY_PERSONAL_ACCESS_TOKEN env secret.
// Webhook signing key stored in CALENDLY_WEBHOOK_SIGNING_KEY.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const CAL_BASE = "https://api.calendly.com";

async function cf(path: string, init: RequestInit = {}) {
  const token = process.env.CALENDLY_PERSONAL_ACCESS_TOKEN;
  if (!token) throw new Error("CALENDLY_PERSONAL_ACCESS_TOKEN not configured");
  const r = await fetch(`${CAL_BASE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!r.ok) throw new Error(`Calendly ${r.status}: ${await r.text()}`);
  return r.json();
}

export const calendlyMe = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const me = await cf("/users/me");
    return me.resource;
  });

export const createCalendlyWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { callbackUrlBase: string }) => z.object({ callbackUrlBase: z.string().url() }).parse(d))
  .handler(async ({ data, context }) => {
    const me = await cf("/users/me");
    const user = me.resource;
    const signingKey = process.env.CALENDLY_WEBHOOK_SIGNING_KEY;
    if (!signingKey) throw new Error("CALENDLY_WEBHOOK_SIGNING_KEY not configured");
    const callbackUrl = `${data.callbackUrlBase.replace(/\/$/, "")}/api/public/webhooks/calendly?owner=${context.userId}`;
    const created = await cf("/webhook_subscriptions", {
      method: "POST",
      body: JSON.stringify({
        url: callbackUrl,
        events: ["invitee.created", "invitee.canceled"],
        organization: user.current_organization,
        user: user.uri,
        scope: "user",
        signing_key: signingKey,
      }),
    });
    return created.resource;
  });

export const listCalendlyWebhooks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const me = await cf("/users/me");
    const params = new URLSearchParams({
      organization: me.resource.current_organization, user: me.resource.uri, scope: "user",
    });
    const list = await cf(`/webhook_subscriptions?${params}`);
    return list.collection ?? [];
  });

export const deleteCalendlyWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { uri: string }) => z.object({ uri: z.string() }).parse(d))
  .handler(async ({ data }) => {
    const id = data.uri.split("/").pop();
    await cf(`/webhook_subscriptions/${id}`, { method: "DELETE" });
    return { ok: true };
  });
