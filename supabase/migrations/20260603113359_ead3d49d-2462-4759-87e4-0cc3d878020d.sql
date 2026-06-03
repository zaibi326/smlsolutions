CREATE OR REPLACE FUNCTION public.crm_stage_rank(_stage text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT COALESCE(array_position(ARRAY[
    'new',
    'contacted',
    'qualified',
    'appointment_scheduled',
    'proposal_sent',
    'invoice_sent',
    'deposit_paid',
    'project_active',
    'won',
    'lost'
  ]::text[], COALESCE(_stage, 'new')), 1);
$$;

CREATE OR REPLACE FUNCTION public.crm_log_activity(
  _owner_id uuid,
  _contact_id uuid,
  _activity_type text,
  _description text,
  _metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.lead_activities (owner_id, contact_id, activity_type, description, metadata)
  VALUES (_owner_id, _contact_id, _activity_type, _description, COALESCE(_metadata, '{}'::jsonb));
EXCEPTION WHEN OTHERS THEN
  RAISE LOG '[crm-automation] crm_log_activity failed: %', SQLERRM;
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_advance_contact_stage(
  _contact_id uuid,
  _new_stage text,
  _owner_id uuid,
  _metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_stage text;
BEGIN
  SELECT lead_stage INTO current_stage
  FROM public.contacts
  WHERE id = _contact_id;

  IF current_stage IS NULL THEN
    RETURN false;
  END IF;

  IF current_stage IN ('lost', 'won') THEN
    RETURN false;
  END IF;

  IF public.crm_stage_rank(_new_stage) <= public.crm_stage_rank(current_stage) THEN
    RETURN false;
  END IF;

  UPDATE public.contacts
  SET lead_stage = _new_stage, updated_at = now()
  WHERE id = _contact_id;

  PERFORM public.crm_log_activity(
    _owner_id,
    _contact_id,
    'stage_changed',
    'Stage → ' || _new_stage,
    jsonb_build_object('from', current_stage, 'to', _new_stage) || COALESCE(_metadata, '{}'::jsonb)
  );

  RAISE LOG '[crm-automation] stage changed contact=% % -> %', _contact_id, current_stage, _new_stage;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_proposal_automation_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  invoice_id uuid;
  deposit_cents bigint;
  proposal_total bigint;
BEGIN
  IF NEW.contact_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    RAISE LOG '[crm-automation] Proposal Created proposal=% contact=%', NEW.id, NEW.contact_id;
    PERFORM public.crm_log_activity(
      NEW.owner_id,
      NEW.contact_id,
      'proposal_created',
      'Proposal Created: ' || NEW.title,
      jsonb_build_object('proposalId', NEW.id, 'status', NEW.status)
    );
    PERFORM public.crm_advance_contact_stage(
      NEW.contact_id,
      'proposal_sent',
      NEW.owner_id,
      jsonb_build_object('proposalId', NEW.id, 'trigger', 'proposal_created')
    );
  END IF;

  IF NEW.status IN ('accepted', 'approved', 'signed')
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
    RAISE LOG '[crm-automation] Proposal Accepted proposal=% status=% contact=%', NEW.id, NEW.status, NEW.contact_id;

    PERFORM public.crm_log_activity(
      NEW.owner_id,
      NEW.contact_id,
      'proposal_accepted',
      'Proposal Accepted: ' || NEW.title,
      jsonb_build_object('proposalId', NEW.id, 'status', NEW.status)
    );

    INSERT INTO public.notifications (owner_id, type, title, body, metadata)
    VALUES (
      NEW.owner_id,
      'system',
      'Proposal accepted',
      'Proposal accepted: ' || NEW.title,
      jsonb_build_object('proposalId', NEW.id, 'contactId', NEW.contact_id, 'status', NEW.status)
    );

    SELECT id INTO invoice_id
    FROM public.invoices
    WHERE contact_id = NEW.contact_id
      AND notes LIKE ('%proposal:' || NEW.id::text || '%')
    ORDER BY created_at ASC
    LIMIT 1;

    IF invoice_id IS NULL THEN
      proposal_total := COALESCE(NEW.amount_cents, 0);
      deposit_cents := CASE WHEN proposal_total > 0 THEN ROUND(proposal_total * 0.30)::bigint ELSE 0 END;

      INSERT INTO public.invoices (
        owner_id,
        contact_id,
        amount_cents,
        currency,
        status,
        sent_at,
        line_items,
        notes
      ) VALUES (
        NEW.owner_id,
        NEW.contact_id,
        deposit_cents,
        COALESCE(NEW.currency, 'USD'),
        'sent',
        now(),
        jsonb_build_array(jsonb_build_object(
          'description', 'Deposit (30%) — ' || NEW.title,
          'amount_cents', deposit_cents,
          'quantity', 1
        )),
        'Auto-generated deposit invoice for proposal:' || NEW.id::text
      )
      RETURNING id INTO invoice_id;

      RAISE LOG '[crm-automation] Invoice Generated invoice=% proposal=%', invoice_id, NEW.id;
      PERFORM public.crm_log_activity(
        NEW.owner_id,
        NEW.contact_id,
        'invoice_generated',
        'Invoice Generated: deposit invoice auto-created after proposal acceptance',
        jsonb_build_object('invoiceId', invoice_id, 'proposalId', NEW.id)
      );
    END IF;

    PERFORM public.crm_advance_contact_stage(
      NEW.contact_id,
      'invoice_sent',
      NEW.owner_id,
      jsonb_build_object('invoiceId', invoice_id, 'proposalId', NEW.id, 'trigger', 'proposal_accepted')
    );

    RAISE LOG '[crm-automation] Invoice Sent invoice=% proposal=%', invoice_id, NEW.id;
    PERFORM public.crm_log_activity(
      NEW.owner_id,
      NEW.contact_id,
      'invoice_sent',
      'Invoice Sent after proposal acceptance',
      jsonb_build_object('invoiceId', invoice_id, 'proposalId', NEW.id)
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crm_proposal_automation ON public.proposals;
CREATE TRIGGER trg_crm_proposal_automation
AFTER INSERT OR UPDATE OF status ON public.proposals
FOR EACH ROW
EXECUTE FUNCTION public.crm_proposal_automation_trigger();

CREATE OR REPLACE FUNCTION public.crm_invoice_paid_automation_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  project_id uuid;
  contact_row record;
  proposal_row record;
  appointment_row record;
  client_name text;
  service_name text;
  project_description text;
BEGIN
  IF NEW.contact_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'paid'
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
    RAISE LOG '[crm-automation] Invoice Paid invoice=% contact=%', NEW.id, NEW.contact_id;

    PERFORM public.crm_advance_contact_stage(
      NEW.contact_id,
      'deposit_paid',
      NEW.owner_id,
      jsonb_build_object('invoiceId', NEW.id, 'trigger', 'invoice_paid')
    );

    SELECT * INTO contact_row
    FROM public.contacts
    WHERE id = NEW.contact_id;

    SELECT id, title, amount_cents INTO proposal_row
    FROM public.proposals
    WHERE contact_id = NEW.contact_id
    ORDER BY created_at DESC
    LIMIT 1;

    SELECT id, scheduled_at INTO appointment_row
    FROM public.appointments
    WHERE contact_id = NEW.contact_id
    ORDER BY scheduled_at DESC NULLS LAST, created_at DESC
    LIMIT 1;

    SELECT id INTO project_id
    FROM public.projects
    WHERE contact_id = NEW.contact_id
    ORDER BY created_at ASC
    LIMIT 1;

    IF project_id IS NULL THEN
      client_name := COALESCE(contact_row.lead_data->>'full_name', contact_row.name, 'Client');
      service_name := COALESCE(contact_row.lead_data->>'project_type', contact_row.service_interest, 'Project');
      project_description := concat_ws(E'\n',
        'Client: ' || client_name,
        CASE WHEN contact_row.phone IS NOT NULL THEN 'Phone: ' || contact_row.phone END,
        CASE WHEN contact_row.email IS NOT NULL THEN 'Email: ' || contact_row.email END,
        'Service: ' || service_name,
        CASE WHEN contact_row.lead_data ? 'budget' THEN 'Budget: ' || (contact_row.lead_data->>'budget') END,
        CASE WHEN appointment_row.id IS NOT NULL THEN 'Appointment: ' || appointment_row.scheduled_at::text END,
        CASE WHEN proposal_row.id IS NOT NULL THEN 'Proposal: ' || proposal_row.title END,
        'Invoice: ' || NEW.id::text
      );

      INSERT INTO public.projects (
        owner_id,
        contact_id,
        name,
        description,
        status,
        priority,
        assigned_to,
        project_value_cents,
        currency
      ) VALUES (
        NEW.owner_id,
        NEW.contact_id,
        service_name || ' — ' || client_name,
        project_description,
        'active',
        'medium',
        COALESCE(contact_row.assigned_agent, NEW.owner_id),
        COALESCE(NEW.amount_cents, 0),
        COALESCE(NEW.currency, 'USD')
      )
      RETURNING id INTO project_id;

      RAISE LOG '[crm-automation] Project Created project=% invoice=%', project_id, NEW.id;
      PERFORM public.crm_log_activity(
        NEW.owner_id,
        NEW.contact_id,
        'project_created',
        'Project Created after deposit payment',
        jsonb_build_object(
          'projectId', project_id,
          'invoiceId', NEW.id,
          'proposalId', proposal_row.id,
          'appointmentId', appointment_row.id,
          'assignedTo', COALESCE(contact_row.assigned_agent, NEW.owner_id)
        )
      );
    END IF;

    PERFORM public.crm_advance_contact_stage(
      NEW.contact_id,
      'project_active',
      NEW.owner_id,
      jsonb_build_object('invoiceId', NEW.id, 'projectId', project_id, 'trigger', 'invoice_paid')
    );

    PERFORM public.crm_advance_contact_stage(
      NEW.contact_id,
      'won',
      NEW.owner_id,
      jsonb_build_object('invoiceId', NEW.id, 'projectId', project_id, 'trigger', 'invoice_paid')
    );

    RAISE LOG '[crm-automation] Lead Won contact=% invoice=% project=%', NEW.contact_id, NEW.id, project_id;
    PERFORM public.crm_log_activity(
      NEW.owner_id,
      NEW.contact_id,
      'lead_won',
      'Lead Won after deposit payment',
      jsonb_build_object('invoiceId', NEW.id, 'projectId', project_id)
    );

    INSERT INTO public.notifications (owner_id, type, title, body, metadata)
    VALUES (
      NEW.owner_id,
      'system',
      'Deposit paid — project created',
      'A deposit invoice was paid and the project is active.',
      jsonb_build_object('invoiceId', NEW.id, 'projectId', project_id, 'contactId', NEW.contact_id)
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crm_invoice_paid_automation ON public.invoices;
CREATE TRIGGER trg_crm_invoice_paid_automation
AFTER INSERT OR UPDATE OF status ON public.invoices
FOR EACH ROW
EXECUTE FUNCTION public.crm_invoice_paid_automation_trigger();