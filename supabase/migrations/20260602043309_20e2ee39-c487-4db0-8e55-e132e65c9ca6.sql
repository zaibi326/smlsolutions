
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS warning_7d_at timestamptz,
  ADD COLUMN IF NOT EXISTS warning_3d_at timestamptz,
  ADD COLUMN IF NOT EXISTS warning_1d_at timestamptz,
  ADD COLUMN IF NOT EXISTS overdue_escalated_at timestamptz,
  ADD COLUMN IF NOT EXISTS risk_score integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS risk_level text NOT NULL DEFAULT 'low',
  ADD COLUMN IF NOT EXISTS risk_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS satisfaction_rating integer,
  ADD COLUMN IF NOT EXISTS satisfaction_comment text,
  ADD COLUMN IF NOT EXISTS satisfaction_collected_at timestamptz,
  ADD COLUMN IF NOT EXISTS review_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS review_followup_at timestamptz,
  ADD COLUMN IF NOT EXISTS testimonial_text text,
  ADD COLUMN IF NOT EXISTS testimonial_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS testimonial_collected_at timestamptz,
  ADD COLUMN IF NOT EXISTS reopened_at timestamptz,
  ADD COLUMN IF NOT EXISTS reopen_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS final_approval_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS final_approval_at timestamptz,
  ADD COLUMN IF NOT EXISTS final_approval_by uuid,
  ADD COLUMN IF NOT EXISTS post_completion_followup_at timestamptz,
  ADD COLUMN IF NOT EXISTS project_value_cents bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'USD';

CREATE INDEX IF NOT EXISTS idx_projects_status_due ON public.projects(status, due_date);
CREATE INDEX IF NOT EXISTS idx_projects_risk ON public.projects(risk_level, risk_score DESC);
