
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS deadline_notified_at timestamptz,
  ADD COLUMN IF NOT EXISTS overdue_notified_at timestamptz,
  ADD COLUMN IF NOT EXISTS completion_workflow_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;

CREATE INDEX IF NOT EXISTS projects_due_status_idx
  ON public.projects(due_date, status);
CREATE INDEX IF NOT EXISTS projects_status_completion_idx
  ON public.projects(status, completion_workflow_at);
