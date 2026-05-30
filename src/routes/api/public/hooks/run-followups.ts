// Cron-callable endpoint: runs auto follow-ups for inactive leads.
import { createFileRoute } from "@tanstack/react-router";
import { runDueFollowups } from "@/lib/followup.server";

export const Route = createFileRoute("/api/public/hooks/run-followups")({
  server: {
    handlers: {
      POST: async () => {
        try {
          const result = await runDueFollowups(25);
          return new Response(JSON.stringify({ ok: true, ...result }), { headers: { "Content-Type": "application/json" } });
        } catch (e) {
          return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), {
            status: 500, headers: { "Content-Type": "application/json" },
          });
        }
      },
      GET: async () => {
        const result = await runDueFollowups(25);
        return new Response(JSON.stringify({ ok: true, ...result }), { headers: { "Content-Type": "application/json" } });
      },
    },
  },
});
