// Cron-callable: drains job_queue and workflow_events.
// Wired via pg_cron every minute.
import { createFileRoute } from "@tanstack/react-router";
import { runJobQueue } from "@/lib/job-runner.server";
import { drainWorkflowEvents } from "@/lib/workflow-dispatcher.server";
import { processDueJobs } from "@/lib/whatsapp-pipeline.server";

async function run() {
  // AI replies first: a webhook worker can be killed mid-drain, leaving the
  // conversation's ai_job stuck in "queued". This guarantees the reply goes out.
  const ai = await processDueJobs(10);
  const [jobs, events] = await Promise.all([runJobQueue(25), drainWorkflowEvents(50)]);
  return { ok: true, ai, jobs, events };
}

export const Route = createFileRoute("/api/public/hooks/run-queue")({
  server: {
    handlers: {
      POST: async () => {
        try { return Response.json(await run()); }
        catch (e) { return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), { status: 500, headers: { "Content-Type": "application/json" } }); }
      },
      GET: async () => Response.json(await run()),
    },
  },
});
