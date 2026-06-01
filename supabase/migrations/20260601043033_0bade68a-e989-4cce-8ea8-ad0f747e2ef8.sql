ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS lead_priority text NOT NULL DEFAULT 'normal';
CREATE INDEX IF NOT EXISTS idx_contacts_lead_priority ON public.contacts(owner_id, lead_priority);