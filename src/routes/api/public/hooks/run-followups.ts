// Cron-callable endpoint: runs auto follow-ups, inactive lead scan, onboarding.
import { createFileRoute } from "@tanstack/react-router";
import { runDueFollowups, runInactiveLeadScan } from "@/lib/followup.server";
import { runClientOnboarding } from "@/lib/onboarding.server";

export const Route = createFileRoute("/api/public/hooks/run-followups")({
  server: {
    handlers: {
      POST: async () => {
        try {
          const [followups, inactive, onboarding] = await Promise.all([
            runDueFollowups(25),
            runInactiveLeadScan(50),
            runClientOnboarding(25),
          ]);
          return Response.json({ ok: true, ...followups, ...inactive, ...onboarding });
        } catch (e) {
          return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), {
            status: 500, headers: { "Content-Type": "application/json" },
          });
        }
      },
      GET: async () => {
        const [followups, inactive, onboarding] = await Promise.all([
          runDueFollowups(25),
          runInactiveLeadScan(50),
          runClientOnboarding(25),
        ]);
        return Response.json({ ok: true, ...followups, ...inactive, ...onboarding });
      },
    },
  },
});
