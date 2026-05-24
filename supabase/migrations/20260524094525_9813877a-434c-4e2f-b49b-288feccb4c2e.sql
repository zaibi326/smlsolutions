create extension if not exists vector;

create table public.kb_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  name text not null,
  mime_type text,
  size_bytes integer,
  storage_path text,
  status text not null default 'processing',
  chunk_count integer not null default 0,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index kb_documents_owner_idx on public.kb_documents(owner_id, created_at desc);

alter table public.kb_documents enable row level security;
create policy "kb_docs owner all" on public.kb_documents
for all to authenticated
using (auth.uid() = owner_id or has_role(auth.uid(), 'admin'::app_role))
with check (auth.uid() = owner_id or has_role(auth.uid(), 'admin'::app_role));

create trigger kb_documents_updated_at
before update on public.kb_documents
for each row execute function public.tg_set_updated_at();

create table public.kb_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.kb_documents(id) on delete cascade,
  owner_id uuid not null,
  chunk_index integer not null,
  content text not null,
  embedding vector(1536),
  created_at timestamptz not null default now()
);
create index kb_chunks_doc_idx on public.kb_chunks(document_id);
create index kb_chunks_owner_idx on public.kb_chunks(owner_id);
create index kb_chunks_embedding_idx on public.kb_chunks
  using hnsw (embedding vector_cosine_ops);

alter table public.kb_chunks enable row level security;
create policy "kb_chunks owner all" on public.kb_chunks
for all to authenticated
using (auth.uid() = owner_id or has_role(auth.uid(), 'admin'::app_role))
with check (auth.uid() = owner_id or has_role(auth.uid(), 'admin'::app_role));

create or replace function public.match_kb_chunks(
  _owner_id uuid,
  _query_embedding vector(1536),
  _match_count int default 5
) returns table (
  id uuid,
  document_id uuid,
  content text,
  similarity float
) language sql stable security definer set search_path = public as $$
  select c.id, c.document_id, c.content,
    1 - (c.embedding <=> _query_embedding) as similarity
  from public.kb_chunks c
  where c.owner_id = _owner_id and c.embedding is not null
  order by c.embedding <=> _query_embedding
  limit _match_count;
$$;

insert into storage.buckets (id, name, public) values ('kb-files', 'kb-files', false)
on conflict (id) do nothing;

create policy "kb-files owner read" on storage.objects
for select to authenticated
using (bucket_id = 'kb-files' and auth.uid()::text = (storage.foldername(name))[1]);

create policy "kb-files owner insert" on storage.objects
for insert to authenticated
with check (bucket_id = 'kb-files' and auth.uid()::text = (storage.foldername(name))[1]);

create policy "kb-files owner delete" on storage.objects
for delete to authenticated
using (bucket_id = 'kb-files' and auth.uid()::text = (storage.foldername(name))[1]);