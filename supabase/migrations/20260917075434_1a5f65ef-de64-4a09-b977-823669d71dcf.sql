ALTER TABLE public.whatsapp_settings
  ADD COLUMN IF NOT EXISTS connector_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS connector_phone_number_id text,
  ADD COLUMN IF NOT EXISTS connector_display_phone_number text,
  ADD COLUMN IF NOT EXISTS connector_waba_id text,
  ADD COLUMN IF NOT EXISTS connector_status text DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS connector_last_error text,
  ADD COLUMN IF NOT EXISTS connector_last_tested_at timestamptz,
  ADD COLUMN IF NOT EXISTS connector_last_inbound_at timestamptz;

CREATE TABLE IF NOT EXISTS public.whatsapp_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid,
  delivery_id text NOT NULL UNIQUE,
  event text NOT NULL,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  processing_error text
);

GRANT SELECT ON public.whatsapp_webhook_events TO authenticated;
GRANT ALL ON public.whatsapp_webhook_events TO service_role;
ALTER TABLE public.whatsapp_webhook_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners can view their whatsapp webhook events"
  ON public.whatsapp_webhook_events FOR SELECT TO authenticated
  USING (owner_id = auth.uid());