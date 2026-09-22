ALTER TABLE public.whatsapp_settings
  ADD COLUMN IF NOT EXISTS meta_business_portfolio_id text;

CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_settings_meta_phone_number_id_key
  ON public.whatsapp_settings (meta_phone_number_id)
  WHERE meta_phone_number_id IS NOT NULL;