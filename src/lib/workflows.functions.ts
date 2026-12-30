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

// ============================================================================
// Phase 7 — Workflow Templates Library
// ============================================================================

export type WorkflowTemplate = {
  slug: string;
  name: string;
  description: string;
  category: "lead-capture" | "follow-up" | "qualification" | "alerts" | "ops";
  icon: string;
  trigger_type: typeof TRIGGERS[number];
  trigger_config: Record<string, any>;
  actions: { action_type: typeof ACTIONS[number]; action_config: Record<string, any> }[];
};

export const WORKFLOW_TEMPLATES: WorkflowTemplate[] = [
  {
    slug: "welcome-new-lead",
    name: "Welcome new leads",
    description: "Auto-tag every new lead and create a 15-minute first-touch reminder.",
    category: "lead-capture",
    icon: "Sparkles",
    trigger_type: "lead_created",
    trigger_config: {},
    actions: [
      { action_type: "add_tag", action_config: { tag: "new-lead" } },
      { action_type: "create_reminder", action_config: { title: "First touch", minutes_from_now: 15 } },
    ],
  },
  {
    slug: "hot-lead-alert",
    name: "Hot-lead instant alert",
    description: "When a lead's score crosses 80, tag as hot and email the team.",
    category: "alerts",
    icon: "Flame",
    trigger_type: "lead_score_threshold",
    trigger_config: { threshold: 80 },
    actions: [
      { action_type: "add_tag", action_config: { tag: "hot" } },
      { action_type: "set_stage", action_config: { stage: "qualified" } },
      { action_type: "send_email", action_config: { subject: "🔥 Hot lead detected", body: "A lead just crossed the 80-point threshold. Reach out now." } },
    ],
  },
  {
    slug: "stale-lead-nudge",
    name: "Stale lead nudge",
    description: "If a lead hasn't replied in 48h, create a follow-up reminder.",
    category: "follow-up",
    icon: "Clock",
    trigger_type: "no_reply_for_hours",
    trigger_config: { hours: 48 },
    actions: [
      { action_type: "create_reminder", action_config: { title: "Re-engage stale lead", minutes_from_now: 0 } },
      { action_type: "add_tag", action_config: { tag: "needs-followup" } },
    ],
  },
  {
    slug: "qualified-to-proposal",
    name: "Qualified → Proposal",
    description: "When qualification flips to qualified, move to proposal stage and notify sales.",
    category: "qualification",
    icon: "CheckCircle2",
    trigger_type: "lead_qualification_changed",
    trigger_config: { to: "qualified" },
    actions: [
      { action_type: "set_stage", action_config: { stage: "proposal_sent" } },
      { action_type: "send_email", action_config: { subject: "Lead qualified", body: "A lead just moved to qualified — time to send a proposal." } },
    ],
  },
  {
    slug: "vip-tag-assignment",
    name: "VIP routing",
    description: "Any lead tagged 'vip' is assigned to your top agent and reminded immediately.",
    category: "ops",
    icon: "Crown",
    trigger_type: "tag_added",
    trigger_config: { tag: "vip" },
    actions: [
      { action_type: "create_reminder", action_config: { title: "VIP lead — personal call", minutes_from_now: 5 } },
      { action_type: "send_email", action_config: { subject: "VIP lead arrived", body: "A VIP-tagged lead just landed. Handle personally." } },
    ],
  },
  {
    slug: "webhook-on-won",
    name: "Webhook on deal won",
    description: "When stage flips to 'won', fire an outbound webhook (Zapier/CRM sync).",
    category: "ops",
    icon: "Webhook",
    trigger_type: "lead_stage_changed",
    trigger_config: { to: "won" },
    actions: [
      { action_type: "webhook_out", action_config: { event: "lead.won" } },
      { action_type: "add_tag", action_config: { tag: "customer" } },
    ],
  },
];

export const listWorkflowTemplates = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("workflows")
      .select("name")
      .eq("owner_id", context.userId);
    const installedNames = new Set((data ?? []).map((w: any) => w.name));
    return {
      templates: WORKFLOW_TEMPLATES.map((t) => ({ ...t, installed: installedNames.has(t.name) })),
    };
  });

export const installWorkflowTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ slug: z.string().min(1).max(100) }).parse(d))
  .handler(async ({ data, context }) => {
    const tpl = WORKFLOW_TEMPLATES.find((t) => t.slug === data.slug);
    if (!tpl) throw new Error("Template not found");
    const { data: wf, error } = await context.supabase
      .from("workflows")
      .insert({
        owner_id: context.userId,
        name: tpl.name,
        description: tpl.description,
        trigger_type: tpl.trigger_type,
        trigger_config: tpl.trigger_config,
        is_active: true,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    if (tpl.actions.length) {
      const rows = tpl.actions.map((a, i) => ({
        workflow_id: wf.id,
        owner_id: context.userId,
        action_type: a.action_type,
        action_config: a.action_config,
        order_index: i,
      }));
      const { error: aErr } = await context.supabase.from("workflow_actions").insert(rows);
      if (aErr) throw new Error(aErr.message);
    }
    return { ok: true, id: wf.id };
  });
