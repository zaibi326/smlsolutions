
CREATE OR REPLACE FUNCTION public.tg_contact_created()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.emit_workflow_event(NEW.owner_id, NEW.id, 'lead_created',
    jsonb_build_object(
      'email', NEW.email,
      'phone', NEW.phone,
      'source', COALESCE(NEW.lead_source, NEW.channel, 'whatsapp')
    ));
  PERFORM public.crm_log_activity(NEW.owner_id, NEW.id, 'lead_created', 'Lead Created', '{}'::jsonb);

  PERFORM public.enqueue_job(NEW.owner_id, NEW.id, 'followup_24h', '{}'::jsonb,
    now() + interval '24 hours', 'followup_24h:'||NEW.id::text);
  PERFORM public.enqueue_job(NEW.owner_id, NEW.id, 'followup_72h', '{}'::jsonb,
    now() + interval '72 hours', 'followup_72h:'||NEW.id::text);
  PERFORM public.enqueue_job(NEW.owner_id, NEW.id, 'followup_7d', '{}'::jsonb,
    now() + interval '7 days', 'followup_7d:'||NEW.id::text);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE LOG '[tg_contact_created] non-fatal: %', SQLERRM;
  RETURN NEW;
END $function$;
