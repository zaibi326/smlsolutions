ALTER TABLE public.whatsapp_settings
  ADD COLUMN IF NOT EXISTS connector_api_key text;