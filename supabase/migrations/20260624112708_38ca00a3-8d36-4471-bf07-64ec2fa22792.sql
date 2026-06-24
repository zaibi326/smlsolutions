
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS company_name text;

CREATE TABLE IF NOT EXISTS public.workspace_webhook_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(24), 'hex'),
  created_at timestamptz NOT NULL DEFAULT now(),
  rotated_at timestamptz,
  UNIQUE (owner_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.workspace_webhook_tokens TO authenticated;
GRANT ALL ON public.workspace_webhook_tokens TO service_role;

ALTER TABLE public.workspace_webhook_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY "workspace_webhook_tokens owner all" ON public.workspace_webhook_tokens
  FOR ALL TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);
