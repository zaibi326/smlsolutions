ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS outcome text,
  ADD COLUMN IF NOT EXISTS outcome_notes text,
  ADD COLUMN IF NOT EXISTS reminder_sent_24h_at timestamptz,
  ADD COLUMN IF NOT EXISTS reminder_sent_1h_at timestamptz,
  ADD COLUMN IF NOT EXISTS followup_sent_at timestamptz;

ALTER TABLE public.lead_reminders
  ADD COLUMN IF NOT EXISTS escalated_at timestamptz,
  ADD COLUMN IF NOT EXISTS assigned_agent uuid,
  ADD COLUMN IF NOT EXISTS reminder_type text DEFAULT 'manual';

CREATE INDEX IF NOT EXISTS idx_appointments_reminders
  ON public.appointments(scheduled_at, status)
  WHERE status IN ('requested','confirmed');

CREATE INDEX IF NOT EXISTS idx_appointments_followup
  ON public.appointments(scheduled_at, status, followup_sent_at);