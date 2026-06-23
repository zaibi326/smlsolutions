ALTER TABLE public.whatsapp_settings
  ADD COLUMN IF NOT EXISTS meta_connection_type text,
  ADD COLUMN IF NOT EXISTS meta_business_name text,
  ADD COLUMN IF NOT EXISTS meta_display_phone_number text,
  ADD COLUMN IF NOT EXISTS meta_waba_subscribed_at timestamptz;