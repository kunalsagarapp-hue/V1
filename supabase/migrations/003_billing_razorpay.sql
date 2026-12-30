-- Varkyro Billing, Dynamic Pricing & Razorpay Migration 003 (PostgreSQL / Supabase Compatible)
-- Eliminates hardcoded client prices/limits; enforces server-authoritative Razorpay verification & RLS.

-- 18. Dynamic Pricing Plans Catalog
create table if not exists public.pricing_plans (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  description text not null,
  currency text not null default 'USD',
  currency_symbol text not null default 'US$',
  monthly_price_minor integer, -- null when custom Contact Sales
  yearly_price_minor integer,  -- null when custom Contact Sales
  monthly_display text not null,
  yearly_display text not null,
  yearly_discount_percent integer not null default 20,
  ai_requests_limit integer,   -- null when custom unlimited
  ai_requests_label text not null,
  projects_limit integer,      -- null when custom unlimited
  projects_label text not null,
  features jsonb not null default '[]'::jsonb,
  is_popular boolean not null default false,
  is_enterprise boolean not null default false,
  sort_order integer not null default 0,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

-- Seed canonical 6-tier Varkyro pricing catalog
insert into public.pricing_plans (
  slug, name, description, currency, currency_symbol,
  monthly_price_minor, yearly_price_minor, monthly_display, yearly_display,
  yearly_discount_percent, ai_requests_limit, ai_requests_label,
  projects_limit, projects_label, features, is_popular, is_enterprise, sort_order
)
values
  (
    'free', 'Free', 'Explore Varkyro MMD Core and validate starter AI & email flows.',
    'INR', '₹', 0, 0, '₹0', '₹0', 20,
    20, '20 AI requests per day', 2, '2 active projects',
    '["20 AI requests per day", "2 active projects", "Basic AI models", "Shared DNS & OTP sandbox"]'::jsonb,
    false, false, 1
  ),
  (
    'creator', 'Creator', 'For independent builders shipping fast SaaS products and automations.',
    'USD', 'US$', 1900, 18240, 'US$19', 'US$15.20', 20,
    2500, '2,500 AI requests / mo', 25, '25 projects',
    '["2,500 AI requests", "25 projects", "Premium AI", "Verified custom sending domains"]'::jsonb,
    false, false, 2
  ),
  (
    'pro', 'Pro', 'Production capacity with GitHub CI integration and low-latency queues.',
    'USD', 'US$', 4900, 47040, 'US$49', 'US$39.20', 20,
    10000, '10,000 AI requests / mo', 100, '100 projects',
    '["10,000 AI requests", "100 projects", "Faster Queue", "GitHub Integration"]'::jsonb,
    true, false, 3
  ),
  (
    'business', 'Business', 'Multi-seat team collaboration, API platform access, and workflow automation.',
    'USD', 'US$', 9900, 95040, 'US$99', 'US$79.20', 20,
    35000, '35,000 AI requests / mo', 250, '250 projects',
    '["35,000 AI requests", "Team Workspace", "API Access", "Analytics", "Automation"]'::jsonb,
    false, false, 4
  ),
  (
    'scale', 'Scale', 'High-throughput orchestration with priority workers and full model access.',
    'USD', 'US$', 19900, 191040, 'US$199', 'US$159.20', 20,
    100000, '100,000 AI requests / mo', 1000, '1,000 projects',
    '["100,000 AI requests", "All Premium AI Models", "Priority Infrastructure", "Advanced Automation"]'::jsonb,
    false, false, 5
  ),
  (
    'enterprise', 'Enterprise', 'Tailored security, private clusters, and contractual SLA guarantees.',
    'USD', 'US$', null, null, 'Contact Sales', 'Contact Sales', 0,
    null, 'Custom AI usage', null, 'Unlimited private clusters',
    '["Custom AI usage", "Private deployment", "Enterprise security", "SLA", "Dedicated infrastructure"]'::jsonb,
    false, true, 6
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
  ai_requests_limit = excluded.ai_requests_limit,
  ai_requests_label = excluded.ai_requests_label,
  projects_limit = excluded.projects_limit,
  projects_label = excluded.projects_label,
  features = excluded.features,
  is_popular = excluded.is_popular,
  is_enterprise = excluded.is_enterprise,
  sort_order = excluded.sort_order,
  updated_at = now();

-- 19. Workspace Subscriptions (Razorpay Subscription Ledger)
create table if not exists public.billing_subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  plan_slug text not null references public.pricing_plans(slug),
  billing_cycle text not null check (billing_cycle in ('monthly', 'yearly', 'one_time')),
  status text not null default 'active' check (status in ('active', 'trialing', 'past_due', 'canceled')),
  razorpay_subscription_id text,
  current_period_start timestamptz not null default now(),
  current_period_end timestamptz not null default (now() + interval '30 days'),
  ai_requests_used integer not null default 0,
  bonus_credits integer not null default 0,
  updated_at timestamptz not null default now()
);

-- 20. Razorpay Verified Payments History
create table if not exists public.billing_payments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  plan_slug text not null references public.pricing_plans(slug),
  payment_mode text not null check (payment_mode in ('subscription', 'one_time')),
  billing_cycle text not null check (billing_cycle in ('monthly', 'yearly', 'one_time')),
  razorpay_order_id text not null,
  razorpay_payment_id text unique not null,
  amount_minor integer not null check (amount_minor >= 0),
  currency text not null,
  status text not null check (status in ('captured', 'refunded', 'failed')),
  signature_verified boolean not null default false,
  created_at timestamptz not null default now()
);

-- 21. Billing Invoices
create table if not exists public.billing_invoices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  payment_id uuid references public.billing_payments(id) on delete set null,
  invoice_number text unique not null,
  plan_name text not null,
  billing_cycle text not null,
  amount_minor integer not null,
  currency text not null,
  status text not null check (status in ('paid', 'refunded', 'void')),
  issued_at timestamptz not null default now()
);

-- 22. Billing Refunds
create table if not exists public.billing_refunds (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  payment_id uuid not null references public.billing_payments(id) on delete cascade,
  razorpay_refund_id text unique not null,
  amount_minor integer not null check (amount_minor > 0),
  currency text not null,
  reason text not null,
  status text not null check (status in ('processed', 'pending', 'failed')),
  created_at timestamptz not null default now()
);

-- 23. Idempotent Razorpay Webhook Log
create table if not exists public.billing_webhook_events (
  id uuid primary key default gen_random_uuid(),
  event_id text unique not null,
  event_type text not null,
  signature_valid boolean not null default false,
  payload jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default now()
);

-- RLS Policies
alter table public.pricing_plans enable row level security;
alter table public.billing_subscriptions enable row level security;
alter table public.billing_payments enable row level security;
alter table public.billing_invoices enable row level security;
alter table public.billing_refunds enable row level security;
alter table public.billing_webhook_events enable row level security;

create policy "Public read active pricing plans" on public.pricing_plans
  for select using (active = true);

create policy "Users manage own subscription" on public.billing_subscriptions
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "Users read own payments" on public.billing_payments
  for select using (auth.uid() = owner_id);

create policy "Users read own invoices" on public.billing_invoices
  for select using (auth.uid() = owner_id);

create policy "Users read own refunds" on public.billing_refunds
  for select using (auth.uid() = owner_id);
