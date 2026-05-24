// Cron-callable endpoint: picks up stuck/failed AI jobs and retries them.
import { createFileRoute } from "@tanstack/react-router";
import { processDueJobs } from "@/lib/whatsapp-pipeline.server";

export const Route = createFileRoute("/api/public/hooks/drain-ai-jobs")({
  server: {
    handlers: {
      POST: async () => {
        try {
          const result = await processDueJobs(15);
          return new Response(JSON.stringify({ ok: true, ...result }), {
            headers: { "Content-Type": "application/json" },
          });
        } catch (e) {
          return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), {
            status: 500, headers: { "Content-Type": "application/json" },
          });
        }
      },
      GET: async () => {
        const result = await processDueJobs(15);
        return new Response(JSON.stringify({ ok: true, ...result }), {
          headers: { "Content-Type": "application/json" },
        });
      },
    },
  },
});
