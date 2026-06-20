
-- Per-tenant auto-provisioning on signup. Seeds default follow-up sequences and
-- a starter workflow for the new user's workspace. All rows are owner-scoped so
-- existing RLS (auth.uid() = owner_id) keeps them isolated.

CREATE OR REPLACE FUNCTION public.seed_workspace_defaults(_owner_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Default follow-up sequences (idempotent on name+owner)
  INSERT INTO public.followup_sequences (owner_id, name, trigger_stage, steps, is_active)
  SELECT _owner_id, '24 Hour Follow-up', 'new',
    jsonb_build_array(jsonb_build_object('delay_hours',24,'channel','whatsapp','message','Hi {{name}}, just following up — did you get a chance to look at our offer?')),
    true
  WHERE NOT EXISTS (SELECT 1 FROM public.followup_sequences WHERE owner_id=_owner_id AND name='24 Hour Follow-up');

  INSERT INTO public.followup_sequences (owner_id, name, trigger_stage, steps, is_active)
  SELECT _owner_id, '72 Hour Follow-up', 'contacted',
    jsonb_build_array(jsonb_build_object('delay_hours',72,'channel','whatsapp','message','Hi {{name}}, checking in again. Would a 15-min call this week help?')),
    true
  WHERE NOT EXISTS (SELECT 1 FROM public.followup_sequences WHERE owner_id=_owner_id AND name='72 Hour Follow-up');

  INSERT INTO public.followup_sequences (owner_id, name, trigger_stage, steps, is_active)
  SELECT _owner_id, '7 Day Follow-up', 'qualified',
    jsonb_build_array(jsonb_build_object('delay_hours',168,'channel','email','message','Hi {{name}}, last check-in from our side. Reply STOP if you''d like us to stop following up.')),
    true
  WHERE NOT EXISTS (SELECT 1 FROM public.followup_sequences WHERE owner_id=_owner_id AND name='7 Day Follow-up');

  -- Starter workflows (idempotent on name+owner)
  INSERT INTO public.workflows (owner_id, name, description, trigger_type, trigger_config, is_active)
  SELECT _owner_id, 'New Lead Follow-up', 'Auto-engage new leads', 'lead_created', '{}'::jsonb, true
  WHERE NOT EXISTS (SELECT 1 FROM public.workflows WHERE owner_id=_owner_id AND name='New Lead Follow-up');

  INSERT INTO public.workflows (owner_id, name, description, trigger_type, trigger_config, is_active)
  SELECT _owner_id, 'Proposal Accepted → Invoice', 'Auto-create deposit invoice on acceptance', 'proposal_accepted', '{}'::jsonb, true
  WHERE NOT EXISTS (SELECT 1 FROM public.workflows WHERE owner_id=_owner_id AND name='Proposal Accepted → Invoice');

  INSERT INTO public.workflows (owner_id, name, description, trigger_type, trigger_config, is_active)
  SELECT _owner_id, 'Invoice Paid → Project Active', 'Spin up project on deposit paid', 'invoice_paid', '{}'::jsonb, true
  WHERE NOT EXISTS (SELECT 1 FROM public.workflows WHERE owner_id=_owner_id AND name='Invoice Paid → Project Active');

  INSERT INTO public.workflows (owner_id, name, description, trigger_type, trigger_config, is_active)
  SELECT _owner_id, 'Project Active → Welcome Sequence', 'Kick off client onboarding', 'project_created', '{}'::jsonb, true
  WHERE NOT EXISTS (SELECT 1 FROM public.workflows WHERE owner_id=_owner_id AND name='Project Active → Welcome Sequence');
END;
$$;

REVOKE EXECUTE ON FUNCTION public.seed_workspace_defaults(uuid) FROM PUBLIC, anon, authenticated;

-- Patch handle_new_user to seed defaults for each newly created auth user.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_first boolean;
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (new.id, coalesce(new.raw_user_meta_data->>'display_name', new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)));

  SELECT NOT EXISTS(SELECT 1 FROM public.user_roles WHERE role = 'admin') INTO is_first;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (new.id, CASE WHEN is_first THEN 'admin'::app_role ELSE 'member'::app_role END);

  -- Per-tenant defaults — never shared across workspaces
  PERFORM public.seed_workspace_defaults(new.id);

  RETURN new;
EXCEPTION WHEN OTHERS THEN
  RAISE LOG '[handle_new_user] non-fatal: %', SQLERRM;
  RETURN new;
END;
$$;

-- Backfill defaults for existing users that have no sequences yet
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM auth.users LOOP
    PERFORM public.seed_workspace_defaults(r.id);
  END LOOP;
END $$;
