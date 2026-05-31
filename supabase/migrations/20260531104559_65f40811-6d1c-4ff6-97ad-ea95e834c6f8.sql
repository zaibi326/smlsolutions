-- Phase E: notification prefs, prompt analytics
ALTER TABLE public.business_profiles
  ADD COLUMN IF NOT EXISTS notification_prefs jsonb NOT NULL DEFAULT '{"email_new_lead":true,"email_hot_lead":true,"email_appointment":true,"email_escalation":true,"inapp_all":true}'::jsonb;

ALTER TABLE public.ai_prompts
  ADD COLUMN IF NOT EXISTS usage_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_used_at timestamptz,
  ADD COLUMN IF NOT EXISTS success_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ab_variant text;

CREATE INDEX IF NOT EXISTS lead_activities_owner_created_idx
  ON public.lead_activities (owner_id, created_at DESC);