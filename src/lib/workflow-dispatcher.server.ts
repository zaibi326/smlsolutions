// Drains unprocessed workflow_events and routes them through the workflow engine.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { runWorkflowsForEvent, type TriggerType } from "./workflows.server";

const BATCH = 50;

// Map DB event_type -> workflow engine trigger (only those engine handles get dispatched)
const TRIGGER_MAP: Record<string, TriggerType | null> = {
  lead_created: "lead_created",
  lead_qualified: "lead_qualified",
  lead_stage_changed: null, // run at once by onStageChanged; again here would double every action
  appointment_booked: "appointment_booked",
  proposal_sent: "proposal_sent",
  proposal_viewed: "proposal_viewed",
  proposal_accepted: "proposal_accepted",
  proposal_rejected: "proposal_rejected",
  invoice_created: "invoice_created",
  invoice_paid: "invoice_paid",
  project_created: "project_created",
  project_completed: "project_completed",
  inbound_reply: null, // handled elsewhere; cancels follow-ups via DB trigger
};

export async function drainWorkflowEvents(limit = BATCH) {
  const { data: events } = await supabaseAdmin
    .from("workflow_events")
    .select("id, owner_id, contact_id, event_type, payload")
    .is("processed_at", null)
    .order("created_at", { ascending: true })
    .limit(limit);

  if (!events?.length) return { processed: 0 };

  let dispatched = 0;
  for (const ev of events) {
    const trigger = TRIGGER_MAP[ev.event_type];
    try {
      if (trigger) {
        let contact: any = null;
        if (ev.contact_id) {
          const { data } = await supabaseAdmin.from("contacts").select("*").eq("id", ev.contact_id).maybeSingle();
          contact = data;
        }
        await runWorkflowsForEvent(ev.owner_id, trigger, {
          contactId: ev.contact_id ?? undefined,
          contact,
          payload: (ev.payload as Record<string, any>) || {},
        });
        dispatched++;
      }
      await supabaseAdmin.from("workflow_events").update({ processed_at: new Date().toISOString() }).eq("id", ev.id);
    } catch (err: any) {
      console.error("[workflow-dispatcher]", ev.event_type, err?.message);
      await supabaseAdmin.from("workflow_events").update({ processed_at: new Date().toISOString() }).eq("id", ev.id);
    }
  }
  return { processed: events.length, dispatched };
}
