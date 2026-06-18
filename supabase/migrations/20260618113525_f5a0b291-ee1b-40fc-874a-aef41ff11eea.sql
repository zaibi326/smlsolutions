
-- ============================================================
-- 1. JOB QUEUE
-- ============================================================
CREATE TABLE IF NOT EXISTS public.job_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  contact_id uuid,
  job_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  run_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending',
  attempts int NOT NULL DEFAULT 0,
  last_error text,
  dedupe_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS job_queue_due_idx ON public.job_queue (status, run_at);
CREATE INDEX IF NOT EXISTS job_queue_contact_idx ON public.job_queue (contact_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS job_queue_dedupe_idx ON public.job_queue (owner_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

GRANT SELECT ON public.job_queue TO authenticated;
GRANT ALL ON public.job_queue TO service_role;
ALTER TABLE public.job_queue ENABLE ROW LEVEL SECURITY;
CREATE POLICY "owner read job_queue" ON public.job_queue FOR SELECT TO authenticated USING (owner_id = auth.uid());

CREATE TRIGGER job_queue_set_updated BEFORE UPDATE ON public.job_queue FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- ============================================================
-- 2. WORKFLOW EVENTS
-- ============================================================
CREATE TABLE IF NOT EXISTS public.workflow_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  contact_id uuid,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workflow_events_unprocessed_idx ON public.workflow_events (processed_at, created_at) WHERE processed_at IS NULL;
CREATE INDEX IF NOT EXISTS workflow_events_owner_idx ON public.workflow_events (owner_id, created_at DESC);

GRANT SELECT ON public.workflow_events TO authenticated;
GRANT ALL ON public.workflow_events TO service_role;
ALTER TABLE public.workflow_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "owner read workflow_events" ON public.workflow_events FOR SELECT TO authenticated USING (owner_id = auth.uid());

-- ============================================================
-- 3. CRM MEMORY column on contacts
-- ============================================================
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS collected_data jsonb NOT NULL DEFAULT '{}'::jsonb;

-- ============================================================
-- 4. HELPER: enqueue job (dedupe-safe)
-- ============================================================
CREATE OR REPLACE FUNCTION public.enqueue_job(
  _owner_id uuid, _contact_id uuid, _job_type text,
  _payload jsonb, _run_at timestamptz, _dedupe_key text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE jid uuid;
BEGIN
  INSERT INTO public.job_queue(owner_id, contact_id, job_type, payload, run_at, dedupe_key)
  VALUES (_owner_id, _contact_id, _job_type, COALESCE(_payload,'{}'::jsonb), _run_at, _dedupe_key)
  ON CONFLICT (owner_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
  RETURNING id INTO jid;
  RETURN jid;
END $$;

-- ============================================================
-- 5. HELPER: emit workflow event
-- ============================================================
CREATE OR REPLACE FUNCTION public.emit_workflow_event(
  _owner_id uuid, _contact_id uuid, _event_type text, _payload jsonb DEFAULT '{}'::jsonb
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  INSERT INTO public.workflow_events(owner_id, contact_id, event_type, payload)
  VALUES (_owner_id, _contact_id, _event_type, COALESCE(_payload,'{}'::jsonb));
EXCEPTION WHEN OTHERS THEN
  RAISE LOG '[workflow-events] emit failed: %', SQLERRM;
END $$;

-- ============================================================
-- 6. TRIGGER: contact created -> emit + enqueue follow-ups
-- ============================================================
CREATE OR REPLACE FUNCTION public.tg_contact_created()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  PERFORM public.emit_workflow_event(NEW.owner_id, NEW.id, 'lead_created',
    jsonb_build_object('email', NEW.email, 'phone', NEW.phone, 'source', NEW.source));
  PERFORM public.crm_log_activity(NEW.owner_id, NEW.id, 'lead_created', 'Lead Created', '{}'::jsonb);

  -- enqueue follow-up cadence
  PERFORM public.enqueue_job(NEW.owner_id, NEW.id, 'followup_24h', '{}'::jsonb,
    now() + interval '24 hours', 'followup_24h:'||NEW.id::text);
  PERFORM public.enqueue_job(NEW.owner_id, NEW.id, 'followup_72h', '{}'::jsonb,
    now() + interval '72 hours', 'followup_72h:'||NEW.id::text);
  PERFORM public.enqueue_job(NEW.owner_id, NEW.id, 'followup_7d', '{}'::jsonb,
    now() + interval '7 days', 'followup_7d:'||NEW.id::text);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS contacts_after_insert_workflow ON public.contacts;
CREATE TRIGGER contacts_after_insert_workflow AFTER INSERT ON public.contacts
  FOR EACH ROW EXECUTE FUNCTION public.tg_contact_created();

-- ============================================================
-- 7. TRIGGER: contact stage changed -> emit lead_qualified
-- ============================================================
CREATE OR REPLACE FUNCTION public.tg_contact_stage_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NEW.lead_stage IS DISTINCT FROM OLD.lead_stage THEN
    PERFORM public.emit_workflow_event(NEW.owner_id, NEW.id, 'lead_stage_changed',
      jsonb_build_object('from', OLD.lead_stage, 'to', NEW.lead_stage));
    IF NEW.lead_stage = 'qualified' THEN
      PERFORM public.emit_workflow_event(NEW.owner_id, NEW.id, 'lead_qualified', '{}'::jsonb);
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS contacts_stage_change_workflow ON public.contacts;
CREATE TRIGGER contacts_stage_change_workflow AFTER UPDATE OF lead_stage ON public.contacts
  FOR EACH ROW EXECUTE FUNCTION public.tg_contact_stage_changed();

-- ============================================================
-- 8. TRIGGER: appointment booked -> emit + qualify + cancel follow-ups
-- ============================================================
CREATE OR REPLACE FUNCTION public.tg_appointment_booked()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NEW.contact_id IS NOT NULL THEN
    PERFORM public.emit_workflow_event(NEW.owner_id, NEW.contact_id, 'appointment_booked',
      jsonb_build_object('appointmentId', NEW.id, 'scheduledAt', NEW.scheduled_at, 'source', NEW.source));
    PERFORM public.crm_log_activity(NEW.owner_id, NEW.contact_id, 'appointment_booked',
      'Appointment Booked',
      jsonb_build_object('appointmentId', NEW.id, 'scheduledAt', NEW.scheduled_at));
    PERFORM public.crm_advance_contact_stage(NEW.contact_id, 'appointment_scheduled', NEW.owner_id,
      jsonb_build_object('appointmentId', NEW.id));
    PERFORM public.crm_advance_contact_stage(NEW.contact_id, 'qualified', NEW.owner_id,
      jsonb_build_object('appointmentId', NEW.id, 'trigger','appointment_booked'));
    -- cancel pending follow-ups: customer engaged
    UPDATE public.job_queue SET status='canceled', updated_at=now()
      WHERE contact_id = NEW.contact_id AND status='pending'
        AND job_type IN ('followup_24h','followup_72h','followup_7d');
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS appointments_after_insert_workflow ON public.appointments;
CREATE TRIGGER appointments_after_insert_workflow AFTER INSERT ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.tg_appointment_booked();

-- ============================================================
-- 9. TRIGGER: inbound message -> cancel follow-ups + emit
-- ============================================================
CREATE OR REPLACE FUNCTION public.tg_inbound_message()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _contact_id uuid; _owner_id uuid;
BEGIN
  IF NEW.direction = 'inbound' AND NEW.conversation_id IS NOT NULL THEN
    SELECT contact_id, owner_id INTO _contact_id, _owner_id
      FROM public.conversations WHERE id = NEW.conversation_id;
    IF _contact_id IS NOT NULL THEN
      UPDATE public.job_queue SET status='canceled', updated_at=now()
        WHERE contact_id = _contact_id AND status='pending'
          AND job_type IN ('followup_24h','followup_72h','followup_7d');
      PERFORM public.emit_workflow_event(_owner_id, _contact_id, 'inbound_reply',
        jsonb_build_object('messageId', NEW.id));
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS messages_after_insert_workflow ON public.messages;
CREATE TRIGGER messages_after_insert_workflow AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.tg_inbound_message();

-- ============================================================
-- 10. TRIGGER: proposal lifecycle -> emit events
-- ============================================================
CREATE OR REPLACE FUNCTION public.tg_proposal_events()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.emit_workflow_event(NEW.owner_id, NEW.contact_id, 'proposal_sent',
      jsonb_build_object('proposalId', NEW.id));
  ELSIF TG_OP='UPDATE' AND OLD.status IS DISTINCT FROM NEW.status THEN
    IF NEW.status IN ('accepted','approved','signed') THEN
      PERFORM public.emit_workflow_event(NEW.owner_id, NEW.contact_id, 'proposal_accepted',
        jsonb_build_object('proposalId', NEW.id, 'status', NEW.status));
    ELSIF NEW.status = 'viewed' THEN
      PERFORM public.emit_workflow_event(NEW.owner_id, NEW.contact_id, 'proposal_viewed',
        jsonb_build_object('proposalId', NEW.id));
      PERFORM public.crm_log_activity(NEW.owner_id, NEW.contact_id, 'proposal_viewed',
        'Proposal Viewed by client', jsonb_build_object('proposalId', NEW.id));
    ELSIF NEW.status = 'rejected' THEN
      PERFORM public.emit_workflow_event(NEW.owner_id, NEW.contact_id, 'proposal_rejected',
        jsonb_build_object('proposalId', NEW.id));
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS proposals_workflow_events ON public.proposals;
CREATE TRIGGER proposals_workflow_events AFTER INSERT OR UPDATE ON public.proposals
  FOR EACH ROW EXECUTE FUNCTION public.tg_proposal_events();

-- ============================================================
-- 11. TRIGGER: invoice lifecycle -> emit
-- ============================================================
CREATE OR REPLACE FUNCTION public.tg_invoice_events()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    PERFORM public.emit_workflow_event(NEW.owner_id, NEW.contact_id, 'invoice_created',
      jsonb_build_object('invoiceId', NEW.id, 'amount_cents', NEW.amount_cents));
  END IF;
  IF NEW.status='paid' AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
    PERFORM public.emit_workflow_event(NEW.owner_id, NEW.contact_id, 'invoice_paid',
      jsonb_build_object('invoiceId', NEW.id, 'amount_cents', NEW.amount_cents));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS invoices_workflow_events ON public.invoices;
CREATE TRIGGER invoices_workflow_events AFTER INSERT OR UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.tg_invoice_events();

-- ============================================================
-- 12. TRIGGER: project lifecycle -> emit + completion
-- ============================================================
CREATE OR REPLACE FUNCTION public.tg_project_events()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    PERFORM public.emit_workflow_event(NEW.owner_id, NEW.contact_id, 'project_created',
      jsonb_build_object('projectId', NEW.id));
  ELSIF TG_OP='UPDATE' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status='completed' THEN
    PERFORM public.emit_workflow_event(NEW.owner_id, NEW.contact_id, 'project_completed',
      jsonb_build_object('projectId', NEW.id));
    PERFORM public.crm_log_activity(NEW.owner_id, NEW.contact_id, 'project_completed',
      'Project Completed', jsonb_build_object('projectId', NEW.id));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS projects_workflow_events ON public.projects;
CREATE TRIGGER projects_workflow_events AFTER INSERT OR UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.tg_project_events();
