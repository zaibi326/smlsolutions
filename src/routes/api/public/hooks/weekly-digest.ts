// Weekly digest: aggregates open projects, overdue tasks, won deals + SLA
// breaches per workspace, writes an in-app notification, and (NEW) sends
// every workspace admin/manager a "request staff updates" nudge listing the
// agents who haven't logged activity this week.
import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendOwnerEmail } from "@/lib/email-sender.server";
import { emitNotification } from "@/lib/notifications.server";

export const Route = createFileRoute("/api/public/hooks/weekly-digest")({
  server: {
    handlers: {
      POST: async () => {
        const since = new Date(Date.now() - 7 * 86400000).toISOString();
        const { data: owners } = await supabaseAdmin
          .from("contacts").select("owner_id").limit(2000);
        const uniqueOwners = Array.from(new Set((owners ?? []).map((r: any) => r.owner_id)));
        let sent = 0, managerNudges = 0;
        for (const ownerId of uniqueOwners) {
          const [projects, tasks, won, members, activity, profile] = await Promise.all([
            supabaseAdmin.from("projects").select("id, status").eq("owner_id", ownerId).neq("status", "completed"),
            supabaseAdmin.from("project_tasks").select("id, assignee").eq("owner_id", ownerId).neq("status", "done").lt("due_date", new Date().toISOString().slice(0, 10)),
            supabaseAdmin.from("contacts").select("deal_value").eq("owner_id", ownerId).eq("lead_stage", "won").gte("updated_at", since),
            supabaseAdmin.from("team_members").select("member_user_id, role").eq("workspace_owner_id", ownerId),
            supabaseAdmin.from("lead_activities").select("owner_id, metadata").eq("owner_id", ownerId).gte("created_at", since),
            supabaseAdmin.from("business_profiles").select("support_email, business_name").eq("owner_id", ownerId).maybeSingle(),
          ]);
          const wonValue = (won.data ?? []).reduce((s: number, c: any) => s + (Number(c.deal_value) || 0), 0);
          const overdueByAgent = new Map<string, number>();
          for (const t of tasks.data ?? []) {
            if (!t.assignee) continue;
            overdueByAgent.set(t.assignee, (overdueByAgent.get(t.assignee) ?? 0) + 1);
          }

          // Existing workspace summary notification.
          await supabaseAdmin.from("notifications").insert({
            owner_id: ownerId,
            type: "weekly_digest",
            title: "Your weekly summary",
            body: `${projects.data?.length ?? 0} open projects · ${tasks.data?.length ?? 0} overdue tasks · ${won.data?.length ?? 0} deals won this week ($${wonValue.toFixed(0)})`,
            link: "/dashboard",
          });
          sent++;

          // NEW: manager staff-update nudge — list members with overdue tasks
          // and members who haven't logged any activity this week.
          const memberIds = (members.data ?? []).map((m: any) => m.member_user_id);
          const activeAgentIds = new Set<string>();
          for (const a of activity.data ?? []) {
            const aid = (a as any).metadata?.agent_id || (a as any).metadata?.assigned_agent;
            if (aid) activeAgentIds.add(aid);
          }
          const silentAgents = memberIds.filter((id) => !activeAgentIds.has(id));
          const totalOverdue = tasks.data?.length ?? 0;

          if (memberIds.length > 0) {
            const body = [
              `Time for this week's staff check-in.`,
              `${memberIds.length} team member${memberIds.length === 1 ? "" : "s"} on the workspace.`,
              `${totalOverdue} overdue task${totalOverdue === 1 ? "" : "s"} across the team.`,
              silentAgents.length
                ? `${silentAgents.length} member${silentAgents.length === 1 ? "" : "s"} logged no activity this week — request a status update.`
                : `All members logged activity this week. ✅`,
            ].join("\n");

            await emitNotification({
              ownerId,
              type: "system",
              title: "📋 Weekly staff-update reminder",
              body,
              link: "/team",
              metadata: {
                kind: "manager_staff_update_nudge",
                silent_agents: silentAgents,
                overdue_total: totalOverdue,
              },
            });

            const supportEmail = (profile.data as any)?.support_email;
            if (supportEmail) {
              await sendOwnerEmail(ownerId, supportEmail, "Weekly staff update reminder", {
                text: `${body}\n\nOpen SML Solutions → Team to request updates and review the dashboard.`,
              });
            }
            managerNudges++;
          }
        }
        return Response.json({ ok: true, workspaces: sent, manager_nudges: managerNudges });
      },
      GET: async () => new Response("weekly-digest live", { status: 200 }),
    },
  },
});
