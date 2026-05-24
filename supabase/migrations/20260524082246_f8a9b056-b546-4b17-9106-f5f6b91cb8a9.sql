
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS ai_lock_until timestamptz,
  ADD COLUMN IF NOT EXISTS ai_debounce_until timestamptz,
  ADD COLUMN IF NOT EXISTS last_ai_processed_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_messages_convo_inbound_time
  ON public.messages (conversation_id, created_at)
  WHERE direction = 'inbound';
