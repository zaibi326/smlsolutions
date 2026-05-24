ALTER TABLE public.whatsapp_settings
  ADD COLUMN IF NOT EXISTS meta_webhook_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS meta_last_inbound_at timestamptz,
  ADD COLUMN IF NOT EXISTS twilio_last_inbound_at timestamptz;