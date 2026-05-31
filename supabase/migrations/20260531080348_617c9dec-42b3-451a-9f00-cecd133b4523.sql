-- Per-user Google OAuth tokens (Calendar + Gmail-ready)
CREATE TABLE public.google_oauth_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL UNIQUE,
  access_token text NOT NULL,
  refresh_token text NOT NULL,
  expires_at timestamptz NOT NULL,
  scope text,
  google_email text,
  calendar_id text DEFAULT 'primary',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.google_oauth_tokens TO authenticated;
GRANT ALL ON public.google_oauth_tokens TO service_role;

ALTER TABLE public.google_oauth_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY "google_tokens owner all"
  ON public.google_oauth_tokens FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE TRIGGER tg_google_oauth_tokens_updated
  BEFORE UPDATE ON public.google_oauth_tokens
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Short-lived OAuth state tokens (CSRF protection)
CREATE TABLE public.google_oauth_states (
  state text PRIMARY KEY,
  owner_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, DELETE ON public.google_oauth_states TO authenticated;
GRANT ALL ON public.google_oauth_states TO service_role;

ALTER TABLE public.google_oauth_states ENABLE ROW LEVEL SECURITY;

CREATE POLICY "oauth_states owner all"
  ON public.google_oauth_states FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- Track instagram/facebook page tokens (Step 3)
CREATE TABLE public.meta_messaging_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL UNIQUE,
  fb_page_id text,
  fb_page_access_token text,
  ig_business_account_id text,
  webhook_verify_token text,
  is_connected boolean DEFAULT false,
  last_inbound_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.meta_messaging_settings TO authenticated;
GRANT ALL ON public.meta_messaging_settings TO service_role;

ALTER TABLE public.meta_messaging_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "meta_messaging owner all"
  ON public.meta_messaging_settings FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE TRIGGER tg_meta_messaging_updated
  BEFORE UPDATE ON public.meta_messaging_settings
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Add channel field to conversations so we can distinguish whatsapp/instagram/facebook
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT 'whatsapp';

CREATE INDEX IF NOT EXISTS idx_conversations_channel ON public.conversations(owner_id, channel);

-- Add external_id on contacts for IG/FB sender IDs (separate from phone)
ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS external_id text,
  ADD COLUMN IF NOT EXISTS channel text DEFAULT 'whatsapp';

CREATE INDEX IF NOT EXISTS idx_contacts_external_id ON public.contacts(owner_id, channel, external_id);