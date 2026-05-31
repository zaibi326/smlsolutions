-- ai_prompts: category + routing
ALTER TABLE public.ai_prompts
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS intent_keywords text[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS description text;

-- team_invites
CREATE TABLE IF NOT EXISTS public.team_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_owner_id uuid NOT NULL,
  email text NOT NULL,
  role public.app_role NOT NULL DEFAULT 'sales'::public.app_role,
  token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(24), 'hex'),
  status text NOT NULL DEFAULT 'pending',
  invited_by uuid NOT NULL,
  accepted_by uuid,
  expires_at timestamp with time zone NOT NULL DEFAULT (now() + interval '7 days'),
  accepted_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.team_invites TO authenticated;
GRANT ALL ON public.team_invites TO service_role;

ALTER TABLE public.team_invites ENABLE ROW LEVEL SECURITY;

CREATE POLICY "workspace admins manage invites"
ON public.team_invites FOR ALL TO authenticated
USING (auth.uid() = workspace_owner_id OR auth.uid() = invited_by OR public.has_role(auth.uid(), 'admin'))
WITH CHECK (auth.uid() = workspace_owner_id OR auth.uid() = invited_by OR public.has_role(auth.uid(), 'admin'));

CREATE INDEX IF NOT EXISTS idx_team_invites_workspace ON public.team_invites(workspace_owner_id, status);
CREATE INDEX IF NOT EXISTS idx_team_invites_email ON public.team_invites(lower(email), status);

-- team_members
CREATE TABLE IF NOT EXISTS public.team_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_owner_id uuid NOT NULL,
  member_user_id uuid NOT NULL,
  role public.app_role NOT NULL DEFAULT 'sales'::public.app_role,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (workspace_owner_id, member_user_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.team_members TO authenticated;
GRANT ALL ON public.team_members TO service_role;

ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;

CREATE POLICY "workspace admin and member can read"
ON public.team_members FOR SELECT TO authenticated
USING (auth.uid() = workspace_owner_id OR auth.uid() = member_user_id OR public.has_role(auth.uid(), 'admin'));

CREATE POLICY "workspace admin manages members"
ON public.team_members FOR ALL TO authenticated
USING (auth.uid() = workspace_owner_id OR public.has_role(auth.uid(), 'admin'))
WITH CHECK (auth.uid() = workspace_owner_id OR public.has_role(auth.uid(), 'admin'));

CREATE INDEX IF NOT EXISTS idx_team_members_member ON public.team_members(member_user_id);

CREATE OR REPLACE FUNCTION public.is_workspace_member(_workspace_owner uuid, _user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _workspace_owner = _user_id
      OR EXISTS (
        SELECT 1 FROM public.team_members
        WHERE workspace_owner_id = _workspace_owner AND member_user_id = _user_id
      );
$$;