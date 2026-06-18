// Persistent delayed job runner. Called by pg_cron every minute.
// Picks pending jobs whose run_at has passed, executes by job_type,
// marks done/failed. Best-effort; errors logged to job_queue.last_error.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendOwnerEmail } from "./email-sender.server";
import { sendOwnerMessageRouted } from "./comms-router.server";
import { runWorkflowsForEvent } from "./workflows.server";

const MAX_ATTEMPTS = 3;
const BATCH = 25;

type Job = {
  id: string;
  owner_id: string;
  contact_id: string | null;
  job_type: string;
  payload: any;
  attempts: number;
};

async function loadContact(id: string) {
  const { data } = await supabaseAdmin.from("contacts").select("*").eq("id", id).maybeSingle();
  return data;
}

const FOLLOWUP_TEMPLATES: Record<string, { subject: string; body: string }> = {
  followup_24h: {
    subject: "Quick follow-up",
    body: "Hi {{name}}, just checking in on your inquiry. Anything I can help clarify?",
  },
  followup_72h: {
    subject: "Still interested?",
    body: "Hi {{name}}, wanted to make sure your questions didn't slip through. Happy to jump on a quick call.",
  },
  followup_7d: {
    subject: "One last note",
    body: "Hi {{name}}, this is my last note unless you'd like to continue. Reply anytime and I'll pick it back up.",
  },
};

function render(tpl: string, contact: any): string {
  const name = contact?.name || contact?.lead_data?.full_name || "there";
  return tpl.replace(/\{\{\s*name\s*\}\}/g, String(name).split(" ")[0]);
}

async function executeJob(job: Job): Promise<void> {
  switch (job.job_type) {
    case "followup_24h":
    case "followup_72h":
    case "followup_7d": {
      if (!job.contact_id) return;
      const contact = await loadContact(job.contact_id);
      if (!contact) return;
      const tpl = FOLLOWUP_TEMPLATES[job.job_type];
      const body = render(tpl.body, contact);
      let delivered = false;
      // try messaging channel first (WhatsApp/SMS), fallback email
      try {
        if (contact.phone || contact.email) {
          const res = await sendOwnerMessageRouted({
            ownerId: job.owner_id,
            contactId: contact.id,
            to: { phone: contact.phone, email: contact.email },
            subject: tpl.subject,
            body,
          });
          delivered = !!res?.ok;
        }
      } catch (_) {/* fall through */}
      if (!delivered && contact.email) {
        await sendOwnerEmail(job.owner_id, contact.email, tpl.subject, { text: body });
        delivered = true;
      }
      await supabaseAdmin.from("lead_activities").insert({
        owner_id: job.owner_id,
        contact_id: contact.id,
        activity_type: "followup_sent",
        description: `Follow-up sent (${job.job_type})`,
        metadata: { jobId: job.id, channel: contact.phone ? "message" : "email" },
      });
      return;
    }
    case "reminder": {
      await supabaseAdmin.from("notifications").insert({
        owner_id: job.owner_id,
        type: "reminder",
        title: job.payload?.title || "Reminder",
        body: job.payload?.body || "",
        metadata: { contactId: job.contact_id, ...(job.payload?.metadata || {}) },
      });
      return;
    }
    case "workflow_action": {
      // re-dispatch a delayed workflow action
      const { trigger_type, ctx } = job.payload || {};
      if (trigger_type) {
        await runWorkflowsForEvent(job.owner_id, trigger_type, ctx || {});
      }
      return;
    }
    default:
      throw new Error(`unknown job_type ${job.job_type}`);
  }
}

export async function runJobQueue(limit = BATCH) {
  const { data: jobs } = await supabaseAdmin
    .from("job_queue")
    .select("id, owner_id, contact_id, job_type, payload, attempts")
    .eq("status", "pending")
    .lte("run_at", new Date().toISOString())
    .order("run_at", { ascending: true })
    .limit(limit);

  if (!jobs?.length) return { processed: 0 };

  let done = 0, failed = 0;
  for (const j of jobs as Job[]) {
    // claim
    const { data: claimed } = await supabaseAdmin
      .from("job_queue")
      .update({ status: "running", attempts: j.attempts + 1 })
      .eq("id", j.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (!claimed) continue;

    try {
      await executeJob(j);
      await supabaseAdmin.from("job_queue").update({ status: "done", last_error: null }).eq("id", j.id);
      done++;
    } catch (err: any) {
      const msg = String(err?.message ?? err);
      const nextStatus = j.attempts + 1 >= MAX_ATTEMPTS ? "failed" : "pending";
      const retryAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
      await supabaseAdmin.from("job_queue").update({
        status: nextStatus, last_error: msg,
        run_at: nextStatus === "pending" ? retryAt : undefined,
      } as any).eq("id", j.id);
      failed++;
      console.error("[job-runner]", j.job_type, msg);
    }
  }
  return { processed: jobs.length, done, failed };
}
