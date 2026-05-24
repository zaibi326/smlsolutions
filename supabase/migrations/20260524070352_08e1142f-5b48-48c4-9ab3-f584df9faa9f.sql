
ALTER TABLE public.whatsapp_settings
  ADD COLUMN IF NOT EXISTS twilio_account_sid text,
  ADD COLUMN IF NOT EXISTS twilio_auth_token text,
  ADD COLUMN IF NOT EXISTS meta_access_token text,
  ADD COLUMN IF NOT EXISTS ai_provider text NOT NULL DEFAULT 'lovable',
  ADD COLUMN IF NOT EXISTS ai_api_key text,
  ADD COLUMN IF NOT EXISTS ai_model text NOT NULL DEFAULT 'google/gemini-3-flash-preview',
  ADD COLUMN IF NOT EXISTS twilio_status text DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS meta_status text DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS ai_status text DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS twilio_last_tested_at timestamptz,
  ADD COLUMN IF NOT EXISTS meta_last_tested_at timestamptz,
  ADD COLUMN IF NOT EXISTS ai_last_tested_at timestamptz,
  ADD COLUMN IF NOT EXISTS twilio_last_error text,
  ADD COLUMN IF NOT EXISTS meta_last_error text,
  ADD COLUMN IF NOT EXISTS ai_last_error text,
  ADD COLUMN IF NOT EXISTS onboarding_step int NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS public.provider_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  source text NOT NULL,
  level text NOT NULL DEFAULT 'info',
  message text NOT NULL,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.provider_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "logs owner all" ON public.provider_logs;
CREATE POLICY "logs owner all" ON public.provider_logs
  FOR ALL TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

CREATE INDEX IF NOT EXISTS idx_provider_logs_owner_created ON public.provider_logs (owner_id, created_at DESC);
