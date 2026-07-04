import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, authError } from "../_util";

export default defineTool({
  name: "create_contact",
  title: "Create contact / lead",
  description: "Create a new contact (lead) for the signed-in user. Phone is required.",
  inputSchema: {
    phone: z.string().min(4).describe("Phone number (E.164 preferred)."),
    name: z.string().optional(),
    email: z.string().email().optional(),
    service_interest: z.string().optional(),
    lead_source: z.string().optional().describe("Where the lead came from (e.g. mcp, referral, website)."),
    campaign_name: z.string().optional(),
    notes: z.string().optional(),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  handler: async (input, ctx) => {
    if (!ctx.isAuthenticated()) return authError;
    const sb = supabaseForUser(ctx);
    const row = {
      owner_id: ctx.getUserId(),
      phone: input.phone,
      name: input.name ?? null,
      email: input.email ?? null,
      service_interest: input.service_interest ?? null,
      lead_source: input.lead_source ?? "mcp",
      lead_source_at: new Date().toISOString(),
      campaign_name: input.campaign_name ?? null,
      notes: input.notes ?? null,
      lead_stage: "new",
    };
    const { data, error } = await sb.from("contacts").insert(row).select().single();
    if (error) return { content: [{ type: "text", text: error.message }], isError: true };
    return {
      content: [{ type: "text", text: `Created contact ${data.id}` }],
      structuredContent: { contact: data },
    };
  },
});
