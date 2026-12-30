-- Varkyro Dual-DB Outbox, Safe Request Audit Logs & Extended Template Columns (PostgreSQL / Supabase Compatible)

alter table public.templates
  add column if not exists html text default '',
  add column if not exists variables jsonb not null default '[]'::jsonb;

create table if not exists public.api_request_logs (
  id text primary key,
  owner_id text not null,
  method text not null,
  endpoint text not null,
  status_code integer not null,
  ip_address text not null default '',
  user_agent text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_api_request_logs_owner_created
  on public.api_request_logs (owner_id, created_at desc);

create table if not exists public.firestore_sync_outbox (
  id text primary key,
  owner_id text not null,
  table_name text not null,
  action text not null check (action in ('insert', 'update', 'delete')),
  document_id text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'synced', 'failed')),
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  synced_at timestamptz
);

create index if not exists idx_firestore_sync_outbox_status
  on public.firestore_sync_outbox (status, created_at asc);

alter table public.api_request_logs enable row level security;
alter table public.firestore_sync_outbox enable row level security;

create policy "Owners view own api request logs" on public.api_request_logs
  for select using (auth.uid()::text = owner_id);
