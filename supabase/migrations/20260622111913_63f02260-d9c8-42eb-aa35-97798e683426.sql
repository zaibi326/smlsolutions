ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS preferred_language text,
  ADD COLUMN IF NOT EXISTS last_detected_language text;

UPDATE public.contacts
  SET preferred_language = COALESCE(preferred_language, conversation_language),
      last_detected_language = COALESCE(last_detected_language, conversation_language)
  WHERE conversation_language IS NOT NULL;

CREATE INDEX IF NOT EXISTS contacts_preferred_language_idx ON public.contacts(preferred_language);