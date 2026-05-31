import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export const Route = createFileRoute("/api/public/integrations/google/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const code = url.searchParams.get("code");
        const state = url.searchParams.get("state");
        const error = url.searchParams.get("error");
        const settingsUrl = `${url.origin}/settings?tab=integrations`;

        if (error) return Response.redirect(`${settingsUrl}&oauth=error&msg=${encodeURIComponent(error)}`, 302);
        if (!code || !state) return Response.redirect(`${settingsUrl}&oauth=error&msg=missing_code`, 302);

        // Resolve state → owner_id
        const { data: stateRow } = await supabaseAdmin.from("integration_oauth_states")
          .select("*").eq("state", state).maybeSingle();
        if (!stateRow || stateRow.provider !== "google_calendar") {
          return Response.redirect(`${settingsUrl}&oauth=error&msg=invalid_state`, 302);
        }
        await supabaseAdmin.from("integration_oauth_states").delete().eq("state", state);

        const { data: integ } = await supabaseAdmin.from("integrations").select("*")
          .eq("owner_id", stateRow.owner_id).eq("provider", "google_calendar").maybeSingle();
        const cfg = (integ?.config ?? {}) as Record<string, any>;
        if (!cfg.client_id || !cfg.client_secret) {
          return Response.redirect(`${settingsUrl}&oauth=error&msg=missing_credentials`, 302);
        }

        // Exchange code for tokens
        const redirectUri = `${url.origin}/api/public/integrations/google/callback`;
        const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            code, client_id: String(cfg.client_id), client_secret: String(cfg.client_secret),
            redirect_uri: redirectUri, grant_type: "authorization_code",
          }).toString(),
        });
        const tok = await tokenRes.json();
        if (!tokenRes.ok || !tok.refresh_token) {
          return Response.redirect(
            `${settingsUrl}&oauth=error&msg=${encodeURIComponent(tok.error_description || tok.error || "token_exchange_failed")}`,
            302,
          );
        }

        // Fetch profile (email) + ensure calendar works
        let email = cfg.email ?? null;
        try {
          const profile = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
            headers: { Authorization: `Bearer ${tok.access_token}` },
          });
          if (profile.ok) email = (await profile.json()).email ?? null;
        } catch {}

        const expiresAt = new Date(Date.now() + (tok.expires_in ?? 3600) * 1000).toISOString();
        const newConfig = {
          ...cfg,
          refresh_token: tok.refresh_token,
          access_token: tok.access_token,
          access_token_expires_at: expiresAt,
          calendar_id: cfg.calendar_id || "primary",
          scope: tok.scope ?? null,
          email,
        };
        await supabaseAdmin.from("integrations").update({
          config: newConfig, status: "connected", is_connected: true,
          last_error: null, last_tested_at: new Date().toISOString(),
        }).eq("owner_id", stateRow.owner_id).eq("provider", "google_calendar");

        return Response.redirect(`${settingsUrl}&oauth=success&provider=google_calendar`, 302);
      },
    },
  },
});
