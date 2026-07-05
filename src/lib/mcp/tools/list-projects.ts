import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, authError } from "../_util";

export default defineTool({
  name: "list_projects",
  title: "List projects",
  description: "List projects for the signed-in user's workspace, optionally filtered by status.",
  inputSchema: {
    status: z.string().optional().describe("Filter by project status."),
    limit: z.number().int().min(1).max(100).optional(),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ status, limit }, ctx) => {
    if (!ctx.isAuthenticated()) return authError;
    const sb = supabaseForUser(ctx);
    let q = sb.from("projects")
      .select("id, name, status, contact_id, due_date, project_value_cents, assigned_to, description, created_at")
      .order("created_at", { ascending: false })
      .limit(limit ?? 25);
    if (status) q = q.eq("status", status);
    const { data, error } = await q;
    if (error) return { content: [{ type: "text", text: error.message }], isError: true };
    return {
      content: [{ type: "text", text: JSON.stringify(data ?? [], null, 2) }],
      structuredContent: { projects: data ?? [] },
    };
  },
});
