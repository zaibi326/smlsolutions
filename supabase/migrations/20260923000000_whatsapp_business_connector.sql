-- Multi-tenant WhatsApp Business Connector (Meta Embedded Signup)
-- Adds metadata fields for verified name, quality rating, and code verification status,
-- plus indexes on phone_number_id and business_account_id for fast multi-tenant webhook routing.

ALTER TABLE public.whatsapp_settings
  ADD COLUMN IF NOT EXISTS meta_verified_name text,
  ADD COLUMN IF NOT EXISTS meta_quality_rating text,
  ADD COLUMN IF NOT EXISTS meta_code_verification_status text;

CREATE INDEX IF NOT EXISTS idx_whatsapp_settings_meta_phone
  ON public.whatsapp_settings (meta_phone_number_id);

CREATE INDEX IF NOT EXISTS idx_whatsapp_settings_meta_waba
  ON public.whatsapp_settings (meta_business_account_id);
