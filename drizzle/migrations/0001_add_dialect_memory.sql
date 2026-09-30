ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS dialect text,
  ADD COLUMN IF NOT EXISTS dialect_confidence numeric,
  ADD COLUMN IF NOT EXISTS dialect_source text,
  ADD COLUMN IF NOT EXISTS dialect_detected_at timestamptz,
  ADD COLUMN IF NOT EXISTS dialect_debug jsonb;
ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS customer_language text,
  ADD COLUMN IF NOT EXISTS customer_language_confidence numeric,
  ADD COLUMN IF NOT EXISTS customer_language_source text,
  ADD COLUMN IF NOT EXISTS customer_language_detected_at timestamptz;