
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS language text,
  ADD COLUMN IF NOT EXISTS language_confidence numeric;

COMMENT ON COLUMN public.conversations.language IS 'ISO 639-1 code of detected customer language (en, ur, ar, fa, hi, fr, de, es, etc.). Sticky; updated when high-confidence change detected.';
COMMENT ON COLUMN public.conversations.language_confidence IS 'Detector confidence 0..1 for conversations.language.';

CREATE INDEX IF NOT EXISTS idx_conversations_language ON public.conversations(owner_id, language);
