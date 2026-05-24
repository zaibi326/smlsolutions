
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TABLE public.calendar_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL UNIQUE,
  provider TEXT NOT NULL DEFAULT 'calendly',
  booking_url TEXT,
  slot_minutes INTEGER NOT NULL DEFAULT 30,
  booking_instructions TEXT,
  ask_for_fields TEXT NOT NULL DEFAULT 'name,email,phone,preferred_time',
  auto_offer BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.calendar_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "calendar owner all" ON public.calendar_settings
  FOR ALL TO authenticated
  USING (auth.uid() = owner_id OR has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (auth.uid() = owner_id OR has_role(auth.uid(), 'admin'::app_role));

CREATE TABLE public.appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL,
  contact_id UUID,
  conversation_id UUID,
  customer_name TEXT,
  customer_email TEXT,
  customer_phone TEXT,
  title TEXT,
  notes TEXT,
  scheduled_at TIMESTAMPTZ,
  duration_minutes INTEGER NOT NULL DEFAULT 30,
  status TEXT NOT NULL DEFAULT 'requested',
  source TEXT NOT NULL DEFAULT 'manual',
  external_event_id TEXT,
  external_url TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "appointments owner all" ON public.appointments
  FOR ALL TO authenticated
  USING (auth.uid() = owner_id OR has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (auth.uid() = owner_id OR has_role(auth.uid(), 'admin'::app_role));
CREATE INDEX appointments_owner_time_idx ON public.appointments(owner_id, scheduled_at DESC);
CREATE INDEX appointments_status_idx ON public.appointments(owner_id, status);

CREATE TRIGGER trg_calendar_settings_updated
  BEFORE UPDATE ON public.calendar_settings
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_appointments_updated
  BEFORE UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
