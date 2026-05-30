
ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS lead_source text,
  ADD COLUMN IF NOT EXISTS campaign_name text,
  ADD COLUMN IF NOT EXISTS service_interest text,
  ADD COLUMN IF NOT EXISTS assigned_agent uuid,
  ADD COLUMN IF NOT EXISTS followup_stage text DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS last_followup_at timestamptz,
  ADD COLUMN IF NOT EXISTS lead_source_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_contacts_lead_source ON public.contacts(owner_id, lead_source);
CREATE INDEX IF NOT EXISTS idx_contacts_assigned_agent ON public.contacts(assigned_agent);
CREATE INDEX IF NOT EXISTS idx_contacts_followup_stage ON public.contacts(owner_id, followup_stage);
