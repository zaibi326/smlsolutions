
-- Roles
create type public.app_role as enum ('admin', 'agent', 'member');

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role app_role not null default 'member',
  created_at timestamptz not null default now(),
  unique (user_id, role)
);
alter table public.user_roles enable row level security;

create or replace function public.has_role(_user_id uuid, _role app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

create policy "users read own roles" on public.user_roles for select to authenticated using (auth.uid() = user_id);
create policy "admins manage roles" on public.user_roles for all to authenticated using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

-- Profiles
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "profiles read own" on public.profiles for select to authenticated using (auth.uid() = id or public.has_role(auth.uid(), 'admin'));
create policy "profiles update own" on public.profiles for update to authenticated using (auth.uid() = id);
create policy "profiles insert own" on public.profiles for insert to authenticated with check (auth.uid() = id);

-- Auto-create profile + default role on signup
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name) values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)));
  insert into public.user_roles (user_id, role) values (new.id, 'admin');
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Updated_at helper
create or replace function public.tg_set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;

-- Contacts
create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  phone text not null,
  name text,
  email text,
  avatar_url text,
  tags text[] default '{}',
  lead_score int default 0,
  qualification text default 'new', -- new | qualified | unqualified | customer
  notes text,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, phone)
);
create index on public.contacts (owner_id);
alter table public.contacts enable row level security;
create trigger contacts_updated before update on public.contacts for each row execute function public.tg_set_updated_at();
create policy "contacts owner all" on public.contacts for all to authenticated using (auth.uid() = owner_id or public.has_role(auth.uid(), 'admin')) with check (auth.uid() = owner_id or public.has_role(auth.uid(), 'admin'));

-- Conversations
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  mode text not null default 'ai', -- ai | human
  status text not null default 'open', -- open | closed | snoozed
  last_message_at timestamptz,
  last_message_preview text,
  unread_count int default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.conversations (owner_id, last_message_at desc);
alter table public.conversations enable row level security;
create trigger conversations_updated before update on public.conversations for each row execute function public.tg_set_updated_at();
create policy "conversations owner all" on public.conversations for all to authenticated using (auth.uid() = owner_id or public.has_role(auth.uid(), 'admin')) with check (auth.uid() = owner_id or public.has_role(auth.uid(), 'admin'));

-- Messages
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  direction text not null, -- inbound | outbound
  sender text not null, -- contact | ai | human
  type text not null default 'text', -- text | image | audio | document
  content text,
  media_url text,
  transcription text,
  status text default 'sent', -- pending | sent | delivered | read | failed
  provider_message_id text,
  metadata jsonb default '{}',
  created_at timestamptz not null default now()
);
create index on public.messages (conversation_id, created_at);
create index on public.messages (owner_id, created_at desc);
alter table public.messages enable row level security;
create policy "messages owner all" on public.messages for all to authenticated using (auth.uid() = owner_id or public.has_role(auth.uid(), 'admin')) with check (auth.uid() = owner_id or public.has_role(auth.uid(), 'admin'));

-- AI Prompts
create table public.ai_prompts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  system_prompt text not null,
  model text not null default 'google/gemini-3-flash-preview',
  is_active boolean default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.ai_prompts enable row level security;
create trigger ai_prompts_updated before update on public.ai_prompts for each row execute function public.tg_set_updated_at();
create policy "prompts owner all" on public.ai_prompts for all to authenticated using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

-- WhatsApp settings
create table public.whatsapp_settings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade unique,
  provider text not null default 'twilio', -- twilio | meta
  twilio_phone_number text,
  meta_phone_number_id text,
  meta_business_account_id text,
  webhook_verify_token text,
  is_connected boolean default false,
  ai_voice_replies boolean default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.whatsapp_settings enable row level security;
create trigger ws_updated before update on public.whatsapp_settings for each row execute function public.tg_set_updated_at();
create policy "settings owner all" on public.whatsapp_settings for all to authenticated using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

-- Lead activity
create table public.lead_activities (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  activity_type text not null, -- note | qualification | follow_up | tag
  description text,
  metadata jsonb default '{}',
  created_at timestamptz not null default now()
);
create index on public.lead_activities (contact_id, created_at desc);
alter table public.lead_activities enable row level security;
create policy "activities owner all" on public.lead_activities for all to authenticated using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

-- Realtime
alter publication supabase_realtime add table public.conversations;
alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.contacts;
