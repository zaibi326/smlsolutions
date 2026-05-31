import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const TRIGGERS = [
  "lead_created", "lead_score_threshold", "lead_qualification_changed",
  "lead_stage_changed", "tag_added", "no_reply_for_hours",
] as const;
const ACTIONS = [
  "assign_agent", "add_tag", "set_stage", "send_email", "create_reminder", "webhook_out",
] as const;

export const listWorkflows = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [wfRes, actRes, runsRes] = await Promise.all([
      context.supabase.from("workflows").select("*").eq("owner_id", context.userId).order("created_at", { ascending: false }),
      context.supabase.from("workflow_actions").select("*").eq("owner_id", context.userId).order("order_index", { ascending: true }),
      context.supabase.from("workflow_runs").select("workflow_id, status, ran_at").eq("owner_id", context.userId).order("ran_at", { ascending: false }).limit(200),
    ]);
    return {
      workflows: wfRes.data ?? [],
      actions: actRes.data ?? [],
      runs: runsRes.data ?? [],
    };
  });

const saveSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().min(1).max(120),
  description: z.string().max(500).optional().nullable(),
  trigger_type: z.enum(TRIGGERS),
  trigger_config: z.record(z.string(), z.any()).default({}),
  is_active: z.boolean().default(true),
  actions: z.array(z.object({
    action_type: z.enum(ACTIONS),
    action_config: z.record(z.string(), z.any()).default({}),
  })).max(20).default([]),
});

export const saveWorkflow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => saveSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { id, actions, ...patch } = data;
    let workflowId = id;
    if (workflowId) {
      const { error } = await context.supabase.from("workflows").update(patch).eq("id", workflowId).eq("owner_id", context.userId);
      if (error) throw new Error(error.message);
    } else {
      const { data: row, error } = await context.supabase.from("workflows").insert({ ...patch, owner_id: context.userId }).select("id").single();
      if (error) throw new Error(error.message);
      workflowId = row.id;
    }
    // Replace actions
    await context.supabase.from("workflow_actions").delete().eq("workflow_id", workflowId!).eq("owner_id", context.userId);
    if (actions.length) {
      const rows = actions.map((a, i) => ({
        workflow_id: workflowId!,
        owner_id: context.userId,
        action_type: a.action_type,
        action_config: a.action_config,
        order_index: i,
      }));
      const { error } = await context.supabase.from("workflow_actions").insert(rows);
      if (error) throw new Error(error.message);
    }
    return { ok: true, id: workflowId };
  });

export const deleteWorkflow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("workflows").delete().eq("id", data.id).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const toggleWorkflow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), is_active: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("workflows").update({ is_active: data.is_active }).eq("id", data.id).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
