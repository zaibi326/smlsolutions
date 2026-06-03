REVOKE ALL ON FUNCTION public.crm_log_activity(uuid, uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_advance_contact_stage(uuid, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_proposal_automation_trigger() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_invoice_paid_automation_trigger() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_log_activity(uuid, uuid, text, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.crm_advance_contact_stage(uuid, text, uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.crm_proposal_automation_trigger() TO service_role;
GRANT EXECUTE ON FUNCTION public.crm_invoice_paid_automation_trigger() TO service_role;