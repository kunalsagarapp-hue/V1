-- Varkyro Migration-Friendly Relational Schema (PostgreSQL / Supabase Compatible)
-- Designed for clean server-independent export and direct import into self-hosted PostgreSQL or Supabase.

create extension if not exists "pgcrypto";

-- 1. Users & Auth Profiles
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  external_uid text unique not null,
  email text unique not null,
  display_name text not null,
  auth_provider text not null check (auth_provider in ('google', 'github', 'email')),
  workspace_name text not null default 'varkyro.app',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Workspaces (SaaS Services)
create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  slug text not null,
  plan_tier text not null default 'scale',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Workspace Permissions (SaaS Services RBAC)
create table if not exists public.permissions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  member_email text not null,
  member_name text not null,
  role text not null check (role in ('owner', 'admin', 'developer', 'viewer')),
  scopes text[] not null default array['email', 'otp', 'domains', 'api', 'analytics'],
  status text not null default 'active' check (status in ('active', 'invited', 'suspended')),
  created_at timestamptz not null default now()
);

-- 4. MMD Core Service Configurations
create table if not exists public.mmd_configs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  service_key text not null check (service_key in ('email', 'otp', 'domain', 'api', 'analytics', 'automation', 'saas')),
  enabled boolean not null default true,
  primary_region text not null default 'ap-northeast-1',
  webhook_url text,
  rate_limit_rpm integer not null default 1200,
  updated_at timestamptz not null default now(),
  unique (owner_id, service_key)
);

-- 5. Domains
create table if not exists public.domains (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  domain_name text not null,
  region text not null default 'ap-northeast-1',
  status text not null default 'pending' check (status in ('pending', 'checking', 'verified', 'failed')),
  enable_sending boolean not null default true,
  enable_receiving boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 6. DNS Records
create table if not exists public.dns_records (
  id uuid primary key default gen_random_uuid(),
  domain_id uuid not null references public.domains(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in ('DKIM', 'SPF', 'A_RECORD', 'DMARC', 'MX')),
  record_type text not null check (record_type in ('TXT', 'CNAME', 'A', 'MX')),
  host_name text not null,
  content text not null,
  ttl text not null default 'Auto',
  priority text,
  status text not null default 'Pending'
);

-- 7. API Keys
create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  key_prefix text not null,
  key_hash text,
  permission text not null check (permission in ('full_access', 'sending_access')),
  domain_scope text not null default 'All domains',
  created_at timestamptz not null default now()
);

-- 8. Transactional Email Logs (Email Engine)
create table if not exists public.email_logs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  from_address text not null,
  to_address text not null,
  subject text not null,
  delivery_status text not null check (delivery_status in ('Delivered', 'Opened', 'Queued', 'Bounced')),
  region text not null default 'us-east-1',
  latency_ms integer not null default 14,
  created_at timestamptz not null default now()
);

-- 9. OTP Verification Codes (OTP Service)
create table if not exists public.otp_codes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  recipient text not null,
  channel text not null check (channel in ('email', 'sms', 'totp')),
  code_masked text not null,
  status text not null check (status in ('Pending', 'Verified', 'Expired')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- 10. Automation Workflows (Automation Engine)
create table if not exists public.automations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  trigger_event text not null check (trigger_event in ('domain.verified', 'email.bounced', 'otp.expired', 'api.threshold')),
  action_type text not null check (action_type in ('send_email', 'dispatch_webhook', 'issue_otp')),
  target text not null,
  enabled boolean not null default true,
  executions_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 11. Signed Webhooks
create table if not exists public.webhooks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  url text not null,
  events text[] not null default array['email.delivered'],
  signing_prefix text not null,
  active boolean not null default true,
  last_status_code integer not null default 200,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 12. Email Templates
create table if not exists public.templates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  slug text not null,
  subject text not null,
  body_preview text not null,
  category text not null check (category in ('transactional', 'otp', 'digest')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Row-Level Security (Strict per-user isolation)
alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.permissions enable row level security;
alter table public.mmd_configs enable row level security;
alter table public.domains enable row level security;
alter table public.dns_records enable row level security;
alter table public.api_keys enable row level security;
alter table public.email_logs enable row level security;
alter table public.otp_codes enable row level security;
alter table public.automations enable row level security;
alter table public.webhooks enable row level security;
alter table public.templates enable row level security;

create policy "Users manage own profile" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

create policy "Users manage own workspaces" on public.workspaces
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "Users manage own permissions" on public.permissions
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "Users manage own mmd configs" on public.mmd_configs
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "Users manage own domains" on public.domains
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "Users manage own dns records" on public.dns_records
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "Users manage own api keys" on public.api_keys
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "Users manage own email logs" on public.email_logs
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "Users manage own otp codes" on public.otp_codes
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "Users manage own automations" on public.automations
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "Users manage own webhooks" on public.webhooks
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "Users manage own templates" on public.templates
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
