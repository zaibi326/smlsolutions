CREATE TABLE public.saved_views (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  owner_id UUID NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('inbox','pipeline','contacts')),
  name TEXT NOT NULL,
  filters JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.saved_views TO authenticated;
GRANT ALL ON public.saved_views TO service_role;

ALTER TABLE public.saved_views ENABLE ROW LEVEL SECURITY;

CREATE POLICY "saved_views owner all" ON public.saved_views
FOR ALL TO authenticated
USING (auth.uid() = owner_id OR has_role(auth.uid(), 'admin'::app_role))
WITH CHECK (auth.uid() = owner_id OR has_role(auth.uid(), 'admin'::app_role));

CREATE INDEX idx_saved_views_owner_scope ON public.saved_views(owner_id, scope);

CREATE TRIGGER saved_views_updated_at
BEFORE UPDATE ON public.saved_views
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();