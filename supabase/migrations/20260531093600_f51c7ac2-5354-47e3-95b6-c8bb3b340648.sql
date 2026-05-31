-- Generic OAuth state table for Google/Outlook callback CSRF protection
CREATE TABLE IF NOT EXISTS public.integration_oauth_states (
  state text PRIMARY KEY,
  owner_id uuid NOT NULL,
  provider text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, DELETE ON public.integration_oauth_states TO authenticated;
GRANT ALL ON public.integration_oauth_states TO service_role;

ALTER TABLE public.integration_oauth_states ENABLE ROW LEVEL SECURITY;

CREATE POLICY "oauth_states owner all"
ON public.integration_oauth_states
FOR ALL TO authenticated
USING (auth.uid() = owner_id)
WITH CHECK (auth.uid() = owner_id);

-- Helpful index for Meta webhook lookup by page_id / ig account inside JSONB
CREATE INDEX IF NOT EXISTS idx_integrations_provider ON public.integrations(provider);
CREATE INDEX IF NOT EXISTS idx_integrations_config_gin ON public.integrations USING gin (config);

-- Ensure conversations channel column has an index
CREATE INDEX IF NOT EXISTS idx_conversations_channel ON public.conversations(channel);

-- Cleanup expired oauth states (older than 30 min)
CREATE OR REPLACE FUNCTION public.cleanup_expired_oauth_states()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.integration_oauth_states WHERE created_at < now() - interval '30 minutes';
$$;