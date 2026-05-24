
-- Dedup inbound by provider message id (Twilio SID / Meta wamid)
CREATE UNIQUE INDEX IF NOT EXISTS messages_provider_msg_unique
  ON public.messages (provider_message_id)
  WHERE provider_message_id IS NOT NULL;

-- Background job table
CREATE TABLE IF NOT EXISTS public.ai_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  conversation_id uuid NOT NULL,
  provider text NOT NULL,
  status text NOT NULL DEFAULT 'queued', -- queued | processing | done | failed
  attempts int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 4,
  next_run_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_jobs_pickup_idx
  ON public.ai_jobs (status, next_run_at)
  WHERE status IN ('queued','processing');

CREATE INDEX IF NOT EXISTS ai_jobs_convo_idx
  ON public.ai_jobs (conversation_id, status);

ALTER TABLE public.ai_jobs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "jobs owner read" ON public.ai_jobs
  FOR SELECT TO authenticated
  USING (auth.uid() = owner_id OR public.has_role(auth.uid(), 'admin'));

CREATE TRIGGER ai_jobs_set_updated
  BEFORE UPDATE ON public.ai_jobs
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
