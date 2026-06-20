-- Drop the broader duplicates; keep the status-scoped triggers
DROP TRIGGER IF EXISTS crm_proposal_automation ON public.proposals;
DROP TRIGGER IF EXISTS crm_invoice_paid_automation ON public.invoices;