// Workflow execution engine. Evaluates active workflows for a given trigger
// and runs their action chains. Always best-effort: errors are logged to
// workflow_runs but never throw to the caller.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendOwnerEmail } from "./email-sender.server";
import { emitEvent } from "./webhooks-out.server";

export type TriggerType =
  | "lead_created"
  | "lead_qualified"
  | "lead_score_threshold"
  | "lead_qualification_changed"
  | "lead_stage_changed"
  | "tag_added"
  | "no_reply_for_hours"
  | "appointment_booked"
  | "proposal_sent"
  | "proposal_viewed"
  | "proposal_accepted"
  | "proposal_rejected"
  | "invoice_created"
  | "invoice_paid"
  | "project_created"
  | "project_completed";

export type ActionType =
  | "assign_agent"
  | "add_tag"
  | "set_stage"
  | "send_email"
  | "create_reminder"
  | "webhook_out";

interface EventCtx {
  contactId?: string;
  contact?: any;
  payload?: Record<string, any>;
}

function matches(trigger: { trigger_type: string; trigger_config: any }, ctx: EventCtx): boolean {
  const cfg = trigger.trigger_config ?? {};
  switch (trigger.trigger_type) {
    case "lead_created":
      return true;
    case "lead_score_threshold": {
      const min = Number(cfg.min_score ?? 80);
      return Number(ctx.contact?.lead_score ?? 0) >= min;
    }
    case "lead_qualification_changed":
      return !cfg.qualification || ctx.payload?.new_qualification === cfg.qualification;
    case "lead_stage_changed":
      return !cfg.stage || ctx.payload?.new_stage === cfg.stage;
    case "tag_added":
      return !cfg.tag || ctx.payload?.tag === cfg.tag;
    case "no_reply_for_hours":
      return true;
    default:
      return false;
  }
}

async function runAction(
  ownerId: string,
  action: { action_type: string; action_config: any },
  ctx: EventCtx,
) {
  const cfg = action.action_config ?? {};
  const contactId = ctx.contactId;
  switch (action.action_type) {
    case "assign_agent":
      if (contactId && cfg.agent_id) {
        await supabaseAdmin.from("contacts").update({ assigned_agent: cfg.agent_id }).eq("id", contactId).eq("owner_id", ownerId);
      }
      break;
    case "add_tag":
      if (contactId && cfg.tag) {
        const { data } = await supabaseAdmin.from("contacts").select("tags").eq("id", contactId).maybeSingle();
        const tags = new Set<string>([...(data?.tags ?? []), String(cfg.tag)]);
        await supabaseAdmin.from("contacts").update({ tags: Array.from(tags) }).eq("id", contactId).eq("owner_id", ownerId);
      }
      break;
    case "set_stage":
      if (contactId && cfg.stage) {
        await supabaseAdmin.from("contacts").update({ lead_stage: cfg.stage }).eq("id", contactId).eq("owner_id", ownerId);
      }
      break;
    case "send_email": {
      const to = cfg.to || ctx.contact?.email;
      if (to) {
        await sendOwnerEmail(ownerId, String(to), String(cfg.subject ?? "Notification"), {
          text: String(cfg.body ?? ""),
        });
      }
      break;
    }
    case "create_reminder":
      if (contactId) {
        const hours = Number(cfg.in_hours ?? 24);
        await supabaseAdmin.from("lead_reminders").insert({
          owner_id: ownerId,
          contact_id: contactId,
          title: cfg.title ?? "Follow up",
          note: cfg.note ?? null,
          due_at: new Date(Date.now() + hours * 3600_000).toISOString(),
          status: "pending",
        });
      }
      break;
    case "webhook_out":
      await emitEvent(ownerId, (cfg.event ?? "lead.created") as any, { contact: ctx.contact, ...ctx.payload });
      break;
  }
}

export async function runWorkflowsForEvent(
  ownerId: string,
  triggerType: TriggerType,
  ctx: EventCtx,
) {
  try {
    const { data: workflows } = await supabaseAdmin
      .from("workflows")
      .select("id, trigger_type, trigger_config")
      .eq("owner_id", ownerId)
      .eq("trigger_type", triggerType)
      .eq("is_active", true);

    if (!workflows?.length) return { ran: 0 };

    let ran = 0;
    for (const wf of workflows) {
      if (!matches(wf, ctx)) continue;
      const { data: actions } = await supabaseAdmin
        .from("workflow_actions")
        .select("action_type, action_config, order_index")
        .eq("workflow_id", wf.id)
        .order("order_index", { ascending: true });

      let actionsRun = 0;
      let error: string | null = null;
      try {
        for (const a of actions ?? []) {
          await runAction(ownerId, a, ctx);
          actionsRun++;
        }
        ran++;
      } catch (err: any) {
        error = String(err?.message ?? err);
      }

      await supabaseAdmin.from("workflow_runs").insert({
        workflow_id: wf.id,
        owner_id: ownerId,
        contact_id: ctx.contactId ?? null,
        status: error ? "failed" : "success",
        error,
        actions_run: actionsRun,
      });
    }
    return { ran };
  } catch (err: any) {
    console.error("[workflows] runWorkflowsForEvent failed:", err?.message);
    return { ran: 0, error: err?.message };
  }
}
