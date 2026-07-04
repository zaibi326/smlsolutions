// Cron-callable endpoint: runs auto follow-ups, inactive lead scan, onboarding,
// missed follow-up flagging, and lead-score recompute.
import { createFileRoute } from "@tanstack/react-router";
import { runDueFollowups, runInactiveLeadScan, runMissedFollowupScan } from "@/lib/followup.server";
import { runClientOnboarding } from "@/lib/onboarding.server";
import { recomputeAllScores } from "@/lib/lead-scoring.server";

async function runAll() {
  const [followups, inactive, onboarding, missed, scores] = await Promise.all([
    runDueFollowups(25),
    runInactiveLeadScan(50),
    runClientOnboarding(25),
    runMissedFollowupScan(100),
    recomputeAllScores(200),
  ]);
  return { ok: true, ...followups, ...inactive, ...onboarding, ...missed, scores };
}

export const Route = createFileRoute("/api/public/hooks/run-followups")({
  server: {
    handlers: {
      POST: async () => {
        try { return Response.json(await runAll()); }
        catch (e) {
          return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), {
            status: 500, headers: { "Content-Type": "application/json" },
          });
        }
      },
      GET: async () => Response.json(await runAll()),
    },
  },
});

