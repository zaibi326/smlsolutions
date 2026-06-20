
ALTER TABLE public.messages       REPLICA IDENTITY FULL;
ALTER TABLE public.conversations  REPLICA IDENTITY FULL;
ALTER TABLE public.contacts       REPLICA IDENTITY FULL;
ALTER TABLE public.proposals      REPLICA IDENTITY FULL;
ALTER TABLE public.invoices       REPLICA IDENTITY FULL;
ALTER TABLE public.projects       REPLICA IDENTITY FULL;
ALTER TABLE public.appointments   REPLICA IDENTITY FULL;
ALTER TABLE public.notifications  REPLICA IDENTITY FULL;
ALTER TABLE public.lead_activities REPLICA IDENTITY FULL;

DO $$
DECLARE
  t text;
  tbls text[] := ARRAY[
    'messages','conversations','contacts','proposals','invoices',
    'projects','appointments','notifications','lead_activities'
  ];
BEGIN
  FOREACH t IN ARRAY tbls LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename=t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
