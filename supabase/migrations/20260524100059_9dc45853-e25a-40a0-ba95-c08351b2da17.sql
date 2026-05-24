
-- Extend contacts for CRM
ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS lead_stage text NOT NULL DEFAULT 'new',
  ADD COLUMN IF NOT EXISTS deal_value numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS next_followup_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_contacted_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_contacts_stage ON public.contacts(owner_id, lead_stage);
CREATE INDEX IF NOT EXISTS idx_contacts_followup ON public.contacts(owner_id, next_followup_at);

-- Reminders table
CREATE TABLE IF NOT EXISTS public.lead_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  contact_id uuid NOT NULL,
  conversation_id uuid,
  title text NOT NULL,
  note text,
  due_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.lead_reminders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "reminders owner all" ON public.lead_reminders
  FOR ALL TO authenticated
  USING (auth.uid() = owner_id OR has_role(auth.uid(), 'admin'))
  WITH CHECK (auth.uid() = owner_id OR has_role(auth.uid(), 'admin'));

CREATE INDEX IF NOT EXISTS idx_reminders_owner_due ON public.lead_reminders(owner_id, due_at, status);
CREATE INDEX IF NOT EXISTS idx_reminders_contact ON public.lead_reminders(contact_id);

CREATE TRIGGER trg_reminders_updated_at
  BEFORE UPDATE ON public.lead_reminders
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
