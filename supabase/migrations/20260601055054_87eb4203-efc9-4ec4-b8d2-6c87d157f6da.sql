
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  name text not null,
  description text,
  status text not null default 'planning',
  priority text not null default 'medium',
  due_date date,
  contact_id uuid references public.contacts(id) on delete set null,
  assigned_to uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.project_tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null,
  title text not null,
  status text not null default 'todo',
  assignee uuid,
  due_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

grant select, insert, update, delete on public.projects to authenticated;
grant all on public.projects to service_role;
grant select, insert, update, delete on public.project_tasks to authenticated;
grant all on public.project_tasks to service_role;

alter table public.projects enable row level security;
alter table public.project_tasks enable row level security;

create policy "workspace members read projects" on public.projects for select to authenticated
  using (public.is_workspace_member(owner_id, auth.uid()) or public.has_role(auth.uid(),'admin'));
create policy "workspace members write projects" on public.projects for all to authenticated
  using (public.is_workspace_member(owner_id, auth.uid()) or public.has_role(auth.uid(),'admin'))
  with check (public.is_workspace_member(owner_id, auth.uid()) or public.has_role(auth.uid(),'admin'));

create policy "workspace members read tasks" on public.project_tasks for select to authenticated
  using (public.is_workspace_member(owner_id, auth.uid()) or public.has_role(auth.uid(),'admin'));
create policy "workspace members write tasks" on public.project_tasks for all to authenticated
  using (public.is_workspace_member(owner_id, auth.uid()) or public.has_role(auth.uid(),'admin'))
  with check (public.is_workspace_member(owner_id, auth.uid()) or public.has_role(auth.uid(),'admin'));

create index if not exists projects_owner_idx on public.projects(owner_id, status);
create index if not exists project_tasks_project_idx on public.project_tasks(project_id, status);

create trigger projects_updated before update on public.projects for each row execute function public.tg_set_updated_at();
create trigger project_tasks_updated before update on public.project_tasks for each row execute function public.tg_set_updated_at();
