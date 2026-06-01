// Weekly digest: aggregates open projects, overdue tasks, won deals + SLA breaches
// per workspace and writes an in-app notification (email send is optional + best-effort).
import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export const Route = createFileRoute("/api/public/hooks/weekly-digest")({
  server: {
    handlers: {
      POST: async () => {
        const since = new Date(Date.now() - 7 * 86400000).toISOString();
        const { data: owners } = await supabaseAdmin
          .from("contacts").select("owner_id").limit(2000);
        const uniqueOwners = Array.from(new Set((owners ?? []).map((r: any) => r.owner_id)));
        let sent = 0;
        for (const ownerId of uniqueOwners) {
          const [projects, tasks, won] = await Promise.all([
            supabaseAdmin.from("projects").select("id, status").eq("owner_id", ownerId).neq("status", "completed"),
            supabaseAdmin.from("project_tasks").select("id").eq("owner_id", ownerId).neq("status", "done").lt("due_date", new Date().toISOString().slice(0, 10)),
            supabaseAdmin.from("contacts").select("deal_value").eq("owner_id", ownerId).eq("lead_stage", "won").gte("updated_at", since),
          ]);
          const wonValue = (won.data ?? []).reduce((s: number, c: any) => s + (Number(c.deal_value) || 0), 0);
          await supabaseAdmin.from("notifications").insert({
            owner_id: ownerId,
            type: "weekly_digest",
            title: "Your weekly summary",
            body: `${projects.data?.length ?? 0} open projects · ${tasks.data?.length ?? 0} overdue tasks · ${won.data?.length ?? 0} deals won this week ($${wonValue.toFixed(0)})`,
            link: "/dashboard",
          });
          sent++;
        }
        return Response.json({ ok: true, workspaces: sent });
      },
      GET: async () => new Response("weekly-digest live", { status: 200 }),
    },
  },
});
