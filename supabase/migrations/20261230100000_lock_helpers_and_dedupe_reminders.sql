-- These helpers are only meant to be called by triggers and the service role.
-- Left open, anyone with the public key could queue jobs for any workspace.
REVOKE EXECUTE ON FUNCTION public.enqueue_job(uuid, uuid, text, jsonb, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_job(uuid, uuid, text, jsonb, timestamptz, text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.emit_workflow_event(uuid, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.emit_workflow_event(uuid, uuid, text, jsonb) TO service_role;

-- Close duplicate "missed follow-up" reminders, keeping the newest one per lead.
UPDATE public.lead_reminders r
SET status = 'done', completed_at = now()
WHERE r.reminder_type = 'missed_followup' AND r.status = 'pending'
  AND EXISTS (
    SELECT 1 FROM public.lead_reminders n
    WHERE n.contact_id = r.contact_id AND n.reminder_type = 'missed_followup' AND n.status = 'pending'
      AND (n.created_at, n.id) > (r.created_at, r.id)
  );
