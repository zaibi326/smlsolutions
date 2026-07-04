// Manual + on-demand lead scoring server functions.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

export const recomputeLeadScoreFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { contactId: string }) => z.object({ contactId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    // Verify the caller owns / has access to this contact via RLS
    const { data: contact, error } = await context.supabase
      .from("contacts")
      .select("id")
      .eq("id", data.contactId)
      .maybeSingle();
    if (error || !contact) throw new Error("Contact not found");
    const { recomputeLeadScore } = await import("@/lib/lead-scoring.server");
    const result = await recomputeLeadScore(data.contactId);
    return result ?? { score: 0, qualification: "cold" as const };
  });

export const recomputeMyWorkspaceScoresFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { recomputeWorkspaceScores } = await import("@/lib/lead-scoring.server");
    return recomputeWorkspaceScores(context.userId, 200);
  });
