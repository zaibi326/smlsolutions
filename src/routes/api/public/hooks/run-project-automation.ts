// Cron-callable endpoint: project deadline monitoring + completion workflow.
import { createFileRoute } from "@tanstack/react-router";
import {
  runProjectDeadlineMonitoring,
  runProjectCompletionWorkflow,
} from "@/lib/project-automation.server";

export const Route = createFileRoute("/api/public/hooks/run-project-automation")({
  server: {
    handlers: {
      POST: async () => {
        try {
          const [deadline, completion] = await Promise.all([
            runProjectDeadlineMonitoring(100),
            runProjectCompletionWorkflow(50),
          ]);
          return Response.json({ ok: true, ...deadline, ...completion });
        } catch (e) {
          return new Response(
            JSON.stringify({ ok: false, error: (e as Error).message }),
            { status: 500, headers: { "Content-Type": "application/json" } },
          );
        }
      },
      GET: async () => {
        const [deadline, completion] = await Promise.all([
          runProjectDeadlineMonitoring(100),
          runProjectCompletionWorkflow(50),
        ]);
        return Response.json({ ok: true, ...deadline, ...completion });
      },
    },
  },
});
