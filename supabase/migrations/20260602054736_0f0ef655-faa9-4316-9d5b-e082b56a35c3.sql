
ALTER TABLE public.whatsapp_settings
  ADD COLUMN IF NOT EXISTS meta_wa_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS twilio_wa_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS email_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS routing_mode text NOT NULL DEFAULT 'parallel';
