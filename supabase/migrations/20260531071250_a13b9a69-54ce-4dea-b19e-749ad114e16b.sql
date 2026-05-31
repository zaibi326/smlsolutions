-- Extend app_role enum with manager + sales_agent
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'manager';
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'sales_agent';

-- Add AI intelligence columns to conversations
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS ai_summary text,
  ADD COLUMN IF NOT EXISTS urgency text,
  ADD COLUMN IF NOT EXISTS buying_intent text,
  ADD COLUMN IF NOT EXISTS ai_priority integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ai_analyzed_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_conversations_owner_priority
  ON public.conversations (owner_id, ai_priority DESC, last_message_at DESC);