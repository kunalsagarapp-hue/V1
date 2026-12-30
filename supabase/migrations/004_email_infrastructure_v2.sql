-- Varkyro Email Infrastructure v2 Migration 004 (PostgreSQL / Supabase Compatible)
-- Updates pricing_plans to the 5 established INR/Custom launch tiers and adds
-- Audience, Broadcasts, Suppressions, Billing Profiles, API Keys, and Quota Ledger.

-- 1. Soft-deactivate legacy plans (non-destructive) and upsert 5 Launch Plans (INR Monthly + Custom Scale)
update public.pricing_plans set active = false where slug in ('creator', 'pro', 'enterprise');

alter table public.pricing_plans
  add column if not exists daily_limit integer,
  add column if not exists sandbox_only boolean not null default false,
  add column if not exists gst_note text not null default 'GST extra where applicable';

insert into public.pricing_plans (
  slug, name, description, currency, currency_symbol,
  monthly_price_minor, yearly_price_minor, monthly_display, yearly_display,
  yearly_discount_percent, ai_requests_limit, ai_requests_label,
  projects_limit, projects_label, daily_limit, sandbox_only, gst_note,
  features, is_popular, is_enterprise, sort_order, active
)
values
  (
    'free', 'Free', 'Sandbox testing with strict daily caps, domain checks, and abuse protection.',
    'INR', '₹', 0, null, '₹0', '₹0', 0,
    1000, '1,000 test emails (Sandbox only)', 1, '1 domain', 50, true, 'No card required',
    '["1,000 test emails (Sandbox only)", "50 emails/day limit", "Sender & domain verification", "Abuse protection", "Marketing campaigns & hosted mailboxes excluded"]'::jsonb,
    false, false, 1, true
  ),
  (
    'starter', 'Starter', 'Production transactional emails for early apps and developer workloads.',
    'INR', '₹', 99900, null, '₹999', '₹999', 0,
    10000, '10,000 emails / mo', 3, '3 domains', null, false, 'GST extra where applicable',
    '["10,000 transactional emails / mo", "DKIM / SPF / DMARC verification", "Scoped API keys & signed webhooks", "GST extra where applicable", "Marketing campaigns & hosted mailboxes excluded"]'::jsonb,
    false, false, 2, true
  ),
  (
    'growth', 'Growth', 'Growing SaaS infrastructure with templates, teams, and analytics.',
    'INR', '₹', 299900, null, '₹2,999', '₹2,999', 0,
    50000, '50,000 emails / mo', 10, '10 domains', null, false, 'GST extra where applicable',
    '["50,000 transactional emails / mo", "Priority queue & delivery metrics", "Templates, Webhooks & Automation", "GST extra where applicable", "Marketing campaigns & hosted mailboxes excluded"]'::jsonb,
    true, false, 3, true
  ),
  (
    'business', 'Business', 'High-scale transactional delivery with extended logs and MFA enforcement.',
    'INR', '₹', 699900, null, '₹6,999', '₹6,999', 0,
    150000, '150,000 emails / mo', 25, '25 domains', null, false, 'GST extra where applicable',
    '["150,000 transactional emails / mo", "Multi-region routing & audit logs", "Team RBAC & MFA enforcement", "GST extra where applicable", "Marketing campaigns & hosted mailboxes excluded"]'::jsonb,
    false, false, 4, true
  ),
  (
    'scale', 'Scale', 'Custom volume and dedicated support engineered for high-throughput teams.',
    'INR', '₹', null, null, 'Custom', 'Custom', 0,
    null, 'Custom volume and dedicated support', null, 'Custom domains', null, false, 'GST extra where applicable',
    '["Custom monthly email volume", "Dedicated support & onboarding", "Custom deliverability & SLA", "GST extra where applicable"]'::jsonb,
    false, true, 5, true
  )
on conflict (slug) do update set
  name = excluded.name,
  description = excluded.description,
  currency = excluded.currency,
  currency_symbol = excluded.currency_symbol,
  monthly_price_minor = excluded.monthly_price_minor,
  yearly_price_minor = excluded.yearly_price_minor,
  monthly_display = excluded.monthly_display,
  yearly_display = excluded.yearly_display,
  yearly_discount_percent = excluded.yearly_discount_percent,
  ai_requests_limit = excluded.ai_requests_limit,
  ai_requests_label = excluded.ai_requests_label,
  projects_limit = excluded.projects_limit,
  projects_label = excluded.projects_label,
  daily_limit = excluded.daily_limit,
  sandbox_only = excluded.sandbox_only,
  gst_note = excluded.gst_note,
  features = excluded.features,
  is_popular = excluded.is_popular,
  is_enterprise = excluded.is_enterprise,
  sort_order = excluded.sort_order,
  active = excluded.active,
  updated_at = now();

-- 2. Hashed API Keys Table (Never stores plaintext tokens)
create table if not exists public.api_keys_v2 (
  id text primary key,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  prefix text not null,
  hash_sha256 text not null unique,
  permission text not null check (permission in ('full_access', 'sending_access')),
  domain_scope text not null default 'All domains',
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

-- 3. Audience Tables (Contacts, Properties, Segments, Topics)
create table if not exists public.audience_contacts (
  id text primary key,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  email text not null,
  first_name text default '',
  last_name text default '',
  subscribed boolean not null default true,
  segments jsonb not null default '[]'::jsonb,
  properties jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, email)
);

create table if not exists public.audience_properties (
  id text primary key,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  prop_key text not null,
  label text not null,
  prop_type text not null check (prop_type in ('string', 'number', 'boolean')),
  default_value text default '',
  created_at timestamptz not null default now()
);

create table if not exists public.audience_segments (
  id text primary key,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  description text default '',
  created_at timestamptz not null default now()
);

create table if not exists public.audience_topics (
  id text primary key,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  description text default '',
  visibility text not null default 'public' check (visibility in ('public', 'private')),
  default_opt_in boolean not null default true,
  created_at timestamptz not null default now()
);

-- 4. Broadcasts & Suppressions
create table if not exists public.email_broadcasts (
  id text primary key,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  subject text not null,
  from_address text not null,
  segment_id text default '',
  status text not null default 'Draft' check (status in ('Draft', 'Queued', 'Sent')),
  recipient_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.email_suppressions (
  id text primary key,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  email text not null,
  reason text not null check (reason in ('hard_bounce', 'spam_complaint', 'manual_unsubscribe')),
  created_at timestamptz not null default now(),
  unique (owner_id, email)
);

-- 5. Workspace Billing Profiles (GSTIN / Tax ID / Billing Address)
create table if not exists public.billing_profiles (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  billing_email text not null default '',
  billing_address text not null default '',
  tax_id_gstin text not null default '',
  updated_at timestamptz not null default now()
);

-- 6. Daily & Monthly Quota Ledger
create table if not exists public.email_quota_ledger (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  period_key text not null, -- YYYY-MM or YYYY-MM-DD
  sent_count integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (owner_id, period_key)
);

-- Enable RLS
alter table public.api_keys_v2 enable row level security;
alter table public.audience_contacts enable row level security;
alter table public.audience_properties enable row level security;
alter table public.audience_segments enable row level security;
alter table public.audience_topics enable row level security;
alter table public.email_broadcasts enable row level security;
alter table public.email_suppressions enable row level security;
alter table public.billing_profiles enable row level security;
alter table public.email_quota_ledger enable row level security;

create policy "Owners manage api keys v2" on public.api_keys_v2 for all using (auth.uid() = owner_id);
create policy "Owners manage contacts" on public.audience_contacts for all using (auth.uid() = owner_id);
create policy "Owners manage contact properties" on public.audience_properties for all using (auth.uid() = owner_id);
create policy "Owners manage segments" on public.audience_segments for all using (auth.uid() = owner_id);
create policy "Owners manage topics" on public.audience_topics for all using (auth.uid() = owner_id);
create policy "Owners manage broadcasts" on public.email_broadcasts for all using (auth.uid() = owner_id);
create policy "Owners manage suppressions" on public.email_suppressions for all using (auth.uid() = owner_id);
create policy "Owners manage billing profile" on public.billing_profiles for all using (auth.uid() = owner_id);
create policy "Owners view quota ledger" on public.email_quota_ledger for select using (auth.uid() = owner_id);
