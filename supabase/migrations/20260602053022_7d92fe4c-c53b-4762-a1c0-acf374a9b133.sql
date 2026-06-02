
-- Comms v2: separate Twilio WhatsApp from Twilio SMS, add routing & delivery logs

ALTER TABLE public.whatsapp_settings
  ADD COLUMN IF NOT EXISTS twilio_wa_account_sid text,
  ADD COLUMN IF NOT EXISTS twilio_wa_auth_token text,
  ADD COLUMN IF NOT EXISTS twilio_wa_phone_number text,
  ADD COLUMN IF NOT EXISTS twilio_wa_status text DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS twilio_wa_last_error text,
  ADD COLUMN IF NOT EXISTS twilio_wa_last_tested_at timestamptz,
  ADD COLUMN IF NOT EXISTS channel_priority text[] NOT NULL DEFAULT ARRAY['meta_whatsapp','twilio_whatsapp','twilio_sms','email'],
  ADD COLUMN IF NOT EXISTS auto_failover boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS max_retry_attempts integer NOT NULL DEFAULT 2;

CREATE TABLE IF NOT EXISTS public.delivery_logs (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  owner_id uuid NOT NULL,
  contact_id uuid,
  to_address text,
  channel text NOT NULL,
  attempt integer NOT NULL DEFAULT 1,
  status text NOT NULL,
  provider_message_id text,
  error text,
  body_preview text,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.delivery_logs TO authenticated;
GRANT ALL ON public.delivery_logs TO service_role;

ALTER TABLE public.delivery_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "delivery_logs owner read"
ON public.delivery_logs FOR SELECT
TO authenticated
USING ((auth.uid() = owner_id) OR has_role(auth.uid(), 'admin'::app_role));

CREATE INDEX IF NOT EXISTS idx_delivery_logs_owner_created
  ON public.delivery_logs (owner_id, created_at DESC);
