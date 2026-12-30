// Workflow execution engine. Evaluates active workflows for a given trigger
// and runs their action chains. Always best-effort: errors are logged to
// workflow_runs but never throw to the caller.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendOwnerEmail } from "./email-sender.server";
import { emitEvent } from "./webhooks-out.server";
import { normalizeStage } from "./stages";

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
      const min = Number(cfg.min_score ?? cfg.threshold ?? 80);
      return Number(ctx.contact?.lead_score ?? 0) >= min;
    }
    case "lead_qualification_changed":
    {
      // Installed templates store the target as "to"; the editor uses "qualification".
      const want = cfg.qualification ?? cfg.to;
      return !want || ctx.payload?.new_qualification === want;
    }
    case "lead_stage_changed":
    {
      const want = cfg.stage ?? cfg.to;
      return !want || ctx.payload?.new_stage === normalizeStage(want);
    }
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
        await supabaseAdmin.from("contacts").update({ lead_stage: normalizeStage(cfg.stage) }).eq("id", contactId).eq("owner_id", ownerId);
      }
      break;
    case "send_email": {
      const to = cfg.to || ctx.contact?.email;
      if (to) {
        let subject = String(cfg.subject ?? "Notification");
        let body = String(cfg.body ?? "");
        // Localize to contact's preferred_language so workflow messages never
        // arrive in the wrong language.
        try {
          let langContact: any = ctx.contact;
          if (contactId && !langContact?.preferred_language && !langContact?.conversation_language) {
            const { data } = await supabaseAdmin.from("contacts")
              .select("preferred_language, conversation_language, conversation_language_script")
              .eq("id", contactId).maybeSingle();
            langContact = { ...(langContact ?? {}), ...(data ?? {}) };
          }
          const lang: string | null =
            langContact?.preferred_language ||
            langContact?.conversation_language ||
            null;
          if (lang && lang !== "und" && lang !== "en" && (subject || body)) {
            const { languageInstruction } = await import("./language-detector.server");
            const { callAI } = await import("./ai.server");
            const directive = languageInstruction(lang, langContact?.conversation_language_script ?? null);
            const translated = await callAI([
              { role: "system", content: `You translate short transactional emails. Preserve names, dates, times, links, placeholders, emojis EXACTLY. Output JSON: {"subject":"...","body":"..."} only.\n\n${directive}` },
              { role: "user", content: JSON.stringify({ subject, body }) },
            ]);
            try {
              const parsed = JSON.parse((translated || "").trim().replace(/^```json|```$/g, ""));
              if (parsed?.subject) subject = String(parsed.subject);
              if (parsed?.body) body = String(parsed.body);
            } catch {}
            await supabaseAdmin.from("provider_logs").insert({
              owner_id: ownerId, level: "info", source: "workflow",
              message: `Language detected: ${lang} | Language used for workflow message: ${lang}`,
              metadata: { contact_id: contactId, preferred_language: lang, action: "send_email" },
            });
          }
        } catch {}
        await sendOwnerEmail(ownerId, String(to), subject, { text: body });
      }
      break;
    }
    case "create_reminder":
      if (contactId) {
        const hours = cfg.minutes_from_now != null ? Number(cfg.minutes_from_now) / 60 : Number(cfg.in_hours ?? 24);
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
