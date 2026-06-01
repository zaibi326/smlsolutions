-- Phase 11 schema

CREATE TABLE public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  contact_id uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  number text,
  amount_cents bigint NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'USD',
  status text NOT NULL DEFAULT 'draft',
  line_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text,
  stripe_checkout_session_id text,
  stripe_payment_intent_id text,
  stripe_invoice_id text,
  payment_url text,
  due_at timestamptz,
  sent_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.invoices TO authenticated;
GRANT ALL ON public.invoices TO service_role;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
CREATE POLICY "invoices ws read" ON public.invoices FOR SELECT TO authenticated USING (public.is_workspace_member(owner_id, auth.uid()));
CREATE POLICY "invoices ws write" ON public.invoices FOR ALL TO authenticated USING (public.is_workspace_member(owner_id, auth.uid())) WITH CHECK (public.is_workspace_member(owner_id, auth.uid()));
CREATE INDEX idx_invoices_owner ON public.invoices(owner_id, created_at DESC);
CREATE INDEX idx_invoices_contact ON public.invoices(contact_id);
CREATE TRIGGER trg_invoices_updated BEFORE UPDATE ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.payment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  invoice_id uuid REFERENCES public.invoices(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  provider text NOT NULL DEFAULT 'stripe',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.payment_events TO authenticated;
GRANT ALL ON public.payment_events TO service_role;
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "payment_events ws read" ON public.payment_events FOR SELECT TO authenticated USING (public.is_workspace_member(owner_id, auth.uid()));
CREATE INDEX idx_payment_events_invoice ON public.payment_events(invoice_id, created_at DESC);

CREATE TABLE public.proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  contact_id uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  title text NOT NULL,
  content_md text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft',
  public_token text NOT NULL UNIQUE,
  amount_cents bigint,
  currency text DEFAULT 'USD',
  sent_at timestamptz,
  viewed_at timestamptz,
  signed_at timestamptz,
  signer_name text,
  signer_ip text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.proposals TO authenticated;
GRANT ALL ON public.proposals TO service_role;
ALTER TABLE public.proposals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "proposals ws read" ON public.proposals FOR SELECT TO authenticated USING (public.is_workspace_member(owner_id, auth.uid()));
CREATE POLICY "proposals ws write" ON public.proposals FOR ALL TO authenticated USING (public.is_workspace_member(owner_id, auth.uid())) WITH CHECK (public.is_workspace_member(owner_id, auth.uid()));
CREATE INDEX idx_proposals_owner ON public.proposals(owner_id, created_at DESC);
CREATE INDEX idx_proposals_token ON public.proposals(public_token);
CREATE TRIGGER trg_proposals_updated BEFORE UPDATE ON public.proposals FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.client_portal_tokens (
  token text PRIMARY KEY,
  owner_id uuid NOT NULL,
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  scopes text[] NOT NULL DEFAULT ARRAY['summary','messages','invoices'],
  expires_at timestamptz,
  last_viewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.client_portal_tokens TO authenticated;
GRANT ALL ON public.client_portal_tokens TO service_role;
ALTER TABLE public.client_portal_tokens ENABLE ROW LEVEL SECURITY;
CREATE POLICY "portal tokens ws" ON public.client_portal_tokens FOR ALL TO authenticated USING (public.is_workspace_member(owner_id, auth.uid())) WITH CHECK (public.is_workspace_member(owner_id, auth.uid()));
CREATE INDEX idx_portal_tokens_contact ON public.client_portal_tokens(contact_id);

CREATE TABLE public.call_recordings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  contact_id uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  call_sid text,
  recording_url text,
  duration_sec integer,
  transcript text,
  direction text DEFAULT 'inbound',
  from_number text,
  to_number text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.call_recordings TO authenticated;
GRANT ALL ON public.call_recordings TO service_role;
ALTER TABLE public.call_recordings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "call_recordings ws" ON public.call_recordings FOR ALL TO authenticated USING (public.is_workspace_member(owner_id, auth.uid())) WITH CHECK (public.is_workspace_member(owner_id, auth.uid()));
CREATE INDEX idx_call_recordings_owner ON public.call_recordings(owner_id, created_at DESC);

ALTER TABLE public.business_profiles
  ADD COLUMN IF NOT EXISTS escalation_webhook_url text,
  ADD COLUMN IF NOT EXISTS default_currency text DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS default_tax_rate numeric(5,2) DEFAULT 0;

ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS currency text DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS tax_rate numeric(5,2) DEFAULT 0;