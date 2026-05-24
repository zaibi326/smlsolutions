create table public.business_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique,
  business_name text,
  industry text,
  tagline text,
  description text,
  services text,
  pricing text,
  faqs text,
  working_hours text,
  timezone text,
  support_email text,
  phone text,
  website text,
  social_links jsonb not null default '{}'::jsonb,
  ai_tone text not null default 'friendly',
  ai_language text not null default 'English',
  ai_greeting text,
  ai_sales_style text not null default 'consultative',
  ai_response_style text not null default 'concise',
  ai_forbidden_topics text,
  ai_extra_instructions text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.business_profiles enable row level security;

create policy "business owner all" on public.business_profiles
for all to authenticated
using (auth.uid() = owner_id or has_role(auth.uid(), 'admin'::app_role))
with check (auth.uid() = owner_id or has_role(auth.uid(), 'admin'::app_role));

create trigger business_profiles_updated_at
before update on public.business_profiles
for each row execute function public.tg_set_updated_at();