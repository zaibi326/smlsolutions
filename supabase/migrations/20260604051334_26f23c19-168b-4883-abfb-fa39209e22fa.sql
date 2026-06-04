
DROP TRIGGER IF EXISTS crm_proposal_automation ON public.proposals;
CREATE TRIGGER crm_proposal_automation
AFTER INSERT OR UPDATE ON public.proposals
FOR EACH ROW EXECUTE FUNCTION public.crm_proposal_automation_trigger();

DROP TRIGGER IF EXISTS crm_invoice_paid_automation ON public.invoices;
CREATE TRIGGER crm_invoice_paid_automation
AFTER INSERT OR UPDATE ON public.invoices
FOR EACH ROW EXECUTE FUNCTION public.crm_invoice_paid_automation_trigger();
