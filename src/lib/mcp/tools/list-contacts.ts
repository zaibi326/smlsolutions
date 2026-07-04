import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, authError } from "../_util";

export default defineTool({
  name: "list_contacts",
  title: "List contacts",
  description: "List contacts in the signed-in user's workspace, optionally filtered by search text (name/email/phone) or lead stage.",
  inputSchema: {
    search: z.string().optional().describe("Substring to match against name, email, or phone."),
    lead_stage: z.string().optional().describe("Filter by lead_stage (e.g. new, contacted, qualified, won, lost)."),
    limit: z.number().int().min(1).max(100).optional().describe("Max rows to return (default 25)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ search, lead_stage, limit }, ctx) => {
    if (!ctx.isAuthenticated()) return authError;
    const sb = supabaseForUser(ctx);
    let q = sb.from("contacts")
      .select("id, name, email, phone, lead_stage, lead_score, qualification, channel, campaign_name, next_followup_at, created_at")
      .order("created_at", { ascending: false })
      .limit(limit ?? 25);
    if (lead_stage) q = q.eq("lead_stage", lead_stage);
    if (search) q = q.or(`name.ilike.%${search}%,email.ilike.%${search}%,phone.ilike.%${search}%`);
    const { data, error } = await q;
    if (error) return { content: [{ type: "text", text: error.message }], isError: true };
    return {
      content: [{ type: "text", text: JSON.stringify(data ?? [], null, 2) }],
      structuredContent: { contacts: data ?? [] },
    };
  },
});
