import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export const Route = createFileRoute("/api/public/integrations/outlook/callback")({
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

        const { data: stateRow } = await supabaseAdmin.from("integration_oauth_states")
          .select("*").eq("state", state).maybeSingle();
        if (!stateRow || stateRow.provider !== "outlook_calendar") {
          return Response.redirect(`${settingsUrl}&oauth=error&msg=invalid_state`, 302);
        }
        await supabaseAdmin.from("integration_oauth_states").delete().eq("state", state);

        const { data: integ } = await supabaseAdmin.from("integrations").select("*")
          .eq("owner_id", stateRow.owner_id).eq("provider", "outlook_calendar").maybeSingle();
        const cfg = (integ?.config ?? {}) as Record<string, any>;
        if (!cfg.client_id || !cfg.client_secret) {
          return Response.redirect(`${settingsUrl}&oauth=error&msg=missing_credentials`, 302);
        }
        const tenant = String(cfg.tenant_id || "common");

        const redirectUri = `${url.origin}/api/public/integrations/outlook/callback`;
        const tokenRes = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            code, client_id: String(cfg.client_id), client_secret: String(cfg.client_secret),
            redirect_uri: redirectUri, grant_type: "authorization_code",
            scope: "offline_access Calendars.ReadWrite User.Read",
          }).toString(),
        });
        const tok = await tokenRes.json();
        if (!tokenRes.ok || !tok.refresh_token) {
          return Response.redirect(
            `${settingsUrl}&oauth=error&msg=${encodeURIComponent(tok.error_description || tok.error || "token_exchange_failed")}`,
            302,
          );
        }

        let email = cfg.email ?? null;
        try {
          const me = await fetch("https://graph.microsoft.com/v1.0/me", {
            headers: { Authorization: `Bearer ${tok.access_token}` },
          });
          if (me.ok) {
            const j = await me.json();
            email = j.mail ?? j.userPrincipalName ?? null;
          }
        } catch {}

        const expiresAt = new Date(Date.now() + (tok.expires_in ?? 3600) * 1000).toISOString();
        const newConfig = {
          ...cfg,
          refresh_token: tok.refresh_token,
          access_token: tok.access_token,
          access_token_expires_at: expiresAt,
          scope: tok.scope ?? null,
          email,
        };
        await supabaseAdmin.from("integrations").update({
          config: newConfig, status: "connected", is_connected: true,
          last_error: null, last_tested_at: new Date().toISOString(),
        }).eq("owner_id", stateRow.owner_id).eq("provider", "outlook_calendar");

        return Response.redirect(`${settingsUrl}&oauth=success&provider=outlook_calendar`, 302);
      },
    },
  },
});
