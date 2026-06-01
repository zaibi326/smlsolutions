// Cron-callable endpoint: runs auto follow-ups + inactive lead scan.
import { createFileRoute } from "@tanstack/react-router";
import { runDueFollowups, runInactiveLeadScan } from "@/lib/followup.server";

export const Route = createFileRoute("/api/public/hooks/run-followups")({
  server: {
    handlers: {
      POST: async () => {
        try {
          const [followups, inactive] = await Promise.all([
            runDueFollowups(25),
            runInactiveLeadScan(50),
          ]);
          return Response.json({ ok: true, ...followups, ...inactive });
        } catch (e) {
          return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), {
            status: 500, headers: { "Content-Type": "application/json" },
          });
        }
      },
      GET: async () => {
        const [followups, inactive] = await Promise.all([
          runDueFollowups(25),
          runInactiveLeadScan(50),
        ]);
        return Response.json({ ok: true, ...followups, ...inactive });
      },
    },
  },
});
