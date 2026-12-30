-- Varkyro Production Architecture Migration 002 (PostgreSQL / Supabase Compatible)
-- Adds Storage Assets, Background Job Queue, System Diagnostics, Audit Logs, and Workspace Backups.

-- 13. Storage Assets (logos, screenshots, attachments, static assets)
create table if not exists public.storage_assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in ('logo', 'screenshot', 'attachment', 'user_upload', 'static_asset')),
  file_name text not null,
  mime_type text not null,
  size_bytes integer not null check (size_bytes >= 0 and size_bytes <= 10485760),
  storage_path text not null,
  checksum_sha256 text not null,
  created_at timestamptz not null default now()
);

-- 14. Background Job Queue (email sending, OTP generation, DNS verification, scheduled jobs, retries)
create table if not exists public.background_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  job_type text not null check (job_type in ('email_send', 'otp_generate', 'dns_verify', 'webhook_dispatch', 'scheduled_digest')),
  status text not null default 'queued' check (status in ('queued', 'processing', 'completed', 'retrying', 'failed')),
  payload jsonb not null default '{}'::jsonb,
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  last_error text,
  run_after timestamptz not null default now(),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 15. System Diagnostics & Service Health Snapshots
create table if not exists public.system_diagnostics (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles(id) on delete set null,
  service_name text not null,
  status text not null check (status in ('operational', 'degraded', 'down')),
  latency_ms integer not null default 0,
  error_rate numeric(5,2) not null default 0.00,
  queue_depth integer not null default 0,
  recorded_at timestamptz not null default now()
);

-- 16. Audit Logs (Admin Console & Security Center)
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  actor_email text not null,
  action text not null,
  resource_type text not null,
  resource_id text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 17. Workspace Backups & Restore Snapshots
create table if not exists public.workspace_backups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  format text not null check (format in ('json', 'sql')),
  checksum_sha256 text not null,
  size_bytes integer not null default 0,
  created_at timestamptz not null default now()
);

-- Row-Level Security Isolation
alter table public.storage_assets enable row level security;
alter table public.background_jobs enable row level security;
alter table public.system_diagnostics enable row level security;
alter table public.audit_logs enable row level security;
alter table public.workspace_backups enable row level security;

create policy "Users manage own storage assets" on public.storage_assets
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "Users manage own background jobs" on public.background_jobs
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "Users read own diagnostics" on public.system_diagnostics
  for select using (owner_id is null or auth.uid() = owner_id);

create policy "Users manage own audit logs" on public.audit_logs
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "Users manage own backups" on public.workspace_backups
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
