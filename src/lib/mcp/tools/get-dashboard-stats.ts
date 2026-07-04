import { defineTool } from "@lovable.dev/mcp-js";
import { supabaseForUser, authError } from "../_util";

export default defineTool({
  name: "get_dashboard_stats",
  title: "Dashboard stats",
  description: "Returns counts of contacts, open leads, upcoming appointments, and active projects for the signed-in user.",
  inputSchema: {},
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (_input, ctx) => {
    if (!ctx.isAuthenticated()) return authError;
    const sb = supabaseForUser(ctx);
    const nowIso = new Date().toISOString();
    const [contacts, openLeads, appts, projects] = await Promise.all([
      sb.from("contacts").select("id", { count: "exact", head: true }),
      sb.from("contacts").select("id", { count: "exact", head: true }).not("lead_stage", "in", "(won,lost)"),
      sb.from("appointments").select("id", { count: "exact", head: true }).gte("starts_at", nowIso),
      sb.from("projects").select("id", { count: "exact", head: true }).eq("status", "active"),
    ]);
    const stats = {
      total_contacts: contacts.count ?? 0,
      open_leads: openLeads.count ?? 0,
      upcoming_appointments: appts.count ?? 0,
      active_projects: projects.count ?? 0,
    };
    return {
      content: [{ type: "text", text: JSON.stringify(stats, null, 2) }],
      structuredContent: stats,
    };
  },
});
