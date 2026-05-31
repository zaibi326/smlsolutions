// Cron: refresh OAuth tokens + pull calendar events for every connected integration.
// Schedule from pg_cron: every 15 minutes.
import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { pullCalendarEvents } from "@/lib/calendar-sync.server";

export const Route = createFileRoute("/api/public/hooks/sync-integrations")({
  server: {
    handlers: {
      POST: async () => {
        const { data: integs } = await supabaseAdmin.from("integrations").select("owner_id, provider")
          .in("provider", ["google_calendar", "outlook_calendar"])
          .eq("is_connected", true);
        const results: any[] = [];
        for (const row of integs ?? []) {
          try {
            const r = await pullCalendarEvents(row.owner_id);
            results.push({ owner: row.owner_id, provider: row.provider, ok: true, pulled: r.pulled });
          } catch (e: any) {
            await supabaseAdmin.from("integrations").update({
              status: "invalid", last_error: e.message, last_tested_at: new Date().toISOString(),
            }).eq("owner_id", row.owner_id).eq("provider", row.provider);
            results.push({ owner: row.owner_id, provider: row.provider, ok: false, error: e.message });
          }
        }
        return Response.json({ checked: integs?.length ?? 0, results });
      },
      GET: async () => new Response("sync-integrations live", { status: 200 }),
    },
  },
});
