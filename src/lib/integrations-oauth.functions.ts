// OAuth initiation for Google Calendar + Outlook Calendar.
// The callback routes (`/api/public/integrations/{google,outlook}/callback`)
// finish the code-exchange and store refresh_token in integrations.config.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const startSchema = z.object({
  provider: z.enum(["google_calendar", "outlook_calendar"]),
  redirect_uri: z.string().url().max(500),
});

export const startOAuth = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => startSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: integ } = await supabase.from("integrations")
      .select("config").eq("owner_id", userId).eq("provider", data.provider).maybeSingle();
    const cfg = (integ?.config ?? {}) as Record<string, any>;
    if (!cfg.client_id) {
      throw new Error("Save your Client ID & Secret first, then click Connect.");
    }

    // Create CSRF state row (service-role insert to bypass any policy edge cases is unnecessary — owner_id matches auth.uid())
    const state = crypto.randomUUID() + "." + crypto.randomUUID().slice(0, 8);
    await supabase.from("integration_oauth_states").insert({
      state, owner_id: userId, provider: data.provider,
    });

    const params = new URLSearchParams();
    params.set("client_id", String(cfg.client_id));
    params.set("redirect_uri", data.redirect_uri);
    params.set("response_type", "code");
    params.set("state", state);

    let authUrl: string;
    if (data.provider === "google_calendar") {
      params.set("scope", "https://www.googleapis.com/auth/calendar offline_access");
      params.set("access_type", "offline");
      params.set("prompt", "consent");
      params.set("include_granted_scopes", "true");
      authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
    } else {
      const tenant = String(cfg.tenant_id || "common");
      params.set("scope", "offline_access Calendars.ReadWrite User.Read");
      params.set("response_mode", "query");
      authUrl = `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize?${params.toString()}`;
    }
    return { authUrl };
  });
