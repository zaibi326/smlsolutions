import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, authError } from "../_util";

export default defineTool({
  name: "list_appointments",
  title: "List appointments",
  description: "List upcoming or recent appointments for the signed-in user's workspace.",
  inputSchema: {
    from: z.string().optional().describe("ISO date/time lower bound (default: now)."),
    to: z.string().optional().describe("ISO date/time upper bound."),
    status: z.string().optional().describe("Filter by status (e.g. scheduled, completed, cancelled)."),
    limit: z.number().int().min(1).max(100).optional(),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ from, to, status, limit }, ctx) => {
    if (!ctx.isAuthenticated()) return authError;
    const sb = supabaseForUser(ctx);
    let q = sb.from("appointments")
      .select("id, contact_id, title, starts_at, ends_at, status, notes, meeting_url, created_at")
      .order("starts_at", { ascending: true })
      .limit(limit ?? 25);
    q = q.gte("starts_at", from ?? new Date().toISOString());
    if (to) q = q.lte("starts_at", to);
    if (status) q = q.eq("status", status);
    const { data, error } = await q;
    if (error) return { content: [{ type: "text", text: error.message }], isError: true };
    return {
      content: [{ type: "text", text: JSON.stringify(data ?? [], null, 2) }],
      structuredContent: { appointments: data ?? [] },
    };
  },
});
