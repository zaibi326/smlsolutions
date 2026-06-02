// Cron-callable endpoint: project deadline monitoring, multi-stage warnings,
// risk scoring, completion workflow, and post-completion follow-ups.
import { createFileRoute } from "@tanstack/react-router";
import {
  runProjectDeadlineMonitoring,
  runProjectCompletionWorkflow,
  runDeadlineWarnings,
  runRiskScoring,
  runPostCompletionFollowups,
} from "@/lib/project-automation.server";

async function runAll() {
  const [warnings, deadline, completion, post, risk] = await Promise.all([
    runDeadlineWarnings(200),
    runProjectDeadlineMonitoring(100),
    runProjectCompletionWorkflow(50),
    runPostCompletionFollowups(100),
    runRiskScoring(500),
  ]);
  return { ok: true, warnings, ...deadline, ...completion, ...post, ...risk };
}

export const Route = createFileRoute("/api/public/hooks/run-project-automation")({
  server: {
    handlers: {
      POST: async () => {
        try { return Response.json(await runAll()); }
        catch (e) {
          return new Response(JSON.stringify({ ok: false, error: (e as Error).message }),
            { status: 500, headers: { "Content-Type": "application/json" } });
        }
      },
      GET: async () => Response.json(await runAll()),
    },
  },
});
