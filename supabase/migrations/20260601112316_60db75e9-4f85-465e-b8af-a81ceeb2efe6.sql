
-- G3: email_events table
CREATE TABLE public.email_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  contact_id uuid,
  message_ref text,
  event text NOT NULL,
  url text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON public.email_events TO authenticated;
GRANT ALL ON public.email_events TO service_role;

ALTER TABLE public.email_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "email_events ws read" ON public.email_events
  FOR SELECT TO authenticated
  USING (is_workspace_member(owner_id, auth.uid()));

CREATE INDEX idx_email_events_owner_created ON public.email_events(owner_id, created_at DESC);
CREATE INDEX idx_email_events_message ON public.email_events(message_ref);

-- G4: SMS delivery columns
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS delivered_at timestamptz,
  ADD COLUMN IF NOT EXISTS failed_reason text;

-- G5: inactive flag
ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS inactive_flagged_at timestamptz;
