ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS language_script TEXT;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS conversation_language TEXT;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS conversation_language_script TEXT;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS conversation_language_confidence DOUBLE PRECISION;