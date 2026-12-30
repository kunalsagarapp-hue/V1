-- =============================================================================
-- Migration 010: Inbound Email Infrastructure, Mailboxes & Razorpay Subscriptions
-- Strictly additive & non-destructive. Zero DROP TABLE / TRUNCATE / DELETE.
-- Aligns owner_id UUID REFERENCES public.profiles(id) with strict RLS enabled.
-- =============================================================================

-- 1. Hosted / Receiving Mailboxes per verified workspace domain
CREATE TABLE IF NOT EXISTS public.mailboxes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  domain_id UUID REFERENCES public.domains(id) ON DELETE SET NULL,
  address TEXT NOT NULL,
  display_name TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_mailboxes_owner_address
  ON public.mailboxes (owner_id, lower(address));
CREATE INDEX IF NOT EXISTS idx_mailboxes_owner_id ON public.mailboxes (owner_id);

-- 2. Conversation Threads
CREATE TABLE IF NOT EXISTS public.message_threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  thread_key TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '(No subject)',
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  message_count INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_message_threads_owner_key
  ON public.message_threads (owner_id, thread_key);
CREATE INDEX IF NOT EXISTS idx_message_threads_owner_last_msg
  ON public.message_threads (owner_id, last_message_at DESC);

-- 3. Inbound & Outbound Mailbox Messages (Inbox, Sent, Drafts, Archive, Spam, Trash)
CREATE TABLE IF NOT EXISTS public.inbound_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  thread_id UUID REFERENCES public.message_threads(id) ON DELETE SET NULL,
  mailbox_id UUID REFERENCES public.mailboxes(id) ON DELETE SET NULL,
  external_message_id TEXT,
  in_reply_to TEXT,
  references_headers TEXT[] NOT NULL DEFAULT '{}',
  folder TEXT NOT NULL DEFAULT 'inbox'
    CHECK (folder IN ('inbox', 'sent', 'drafts', 'archive', 'spam', 'trash')),
  direction TEXT NOT NULL DEFAULT 'inbound'
    CHECK (direction IN ('inbound', 'outbound', 'draft')),
  from_address TEXT NOT NULL,
  to_addresses TEXT[] NOT NULL DEFAULT '{}',
  cc_addresses TEXT[] NOT NULL DEFAULT '{}',
  reply_to TEXT,
  subject TEXT NOT NULL DEFAULT '(No subject)',
  text_body TEXT NOT NULL DEFAULT '',
  html_body_sanitized TEXT NOT NULL DEFAULT '',
  snippet TEXT NOT NULL DEFAULT '',
  is_read BOOLEAN NOT NULL DEFAULT false,
  is_starred BOOLEAN NOT NULL DEFAULT false,
  spam_score NUMERIC(4,1) NOT NULL DEFAULT 0,
  spam_reasons TEXT[] NOT NULL DEFAULT '{}',
  is_bounce BOOLEAN NOT NULL DEFAULT false,
  bounce_reason TEXT,
  auth_results JSONB NOT NULL DEFAULT '{}'::jsonb,
  source TEXT,
  raw_size_bytes INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inbound_messages_owner_folder
  ON public.inbound_messages (owner_id, folder, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inbound_messages_owner_thread
  ON public.inbound_messages (owner_id, thread_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_inbound_messages_message_id_hdr
  ON public.inbound_messages (owner_id, external_message_id)
  WHERE external_message_id IS NOT NULL;

-- 4. Attachment Metadata & Quarantine State
CREATE TABLE IF NOT EXISTS public.inbound_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  message_id UUID NOT NULL REFERENCES public.inbound_messages(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes BIGINT NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL,
  storage_rel_path TEXT NOT NULL DEFAULT '',
  scan_status TEXT NOT NULL DEFAULT 'clean'
    CHECK (scan_status IN ('clean', 'quarantined', 'scan_pending')),
  quarantine_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inbound_attachments_owner_msg
  ON public.inbound_attachments (owner_id, message_id);

-- 5. Razorpay Plans Mapping Cache
CREATE TABLE IF NOT EXISTS public.razorpay_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_slug TEXT NOT NULL UNIQUE,
  razorpay_plan_id TEXT NOT NULL UNIQUE,
  currency TEXT NOT NULL DEFAULT 'INR',
  amount_minor INTEGER NOT NULL,
  period TEXT NOT NULL DEFAULT 'monthly',
  mode TEXT NOT NULL DEFAULT 'sandbox' CHECK (mode IN ('live', 'sandbox')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Razorpay Subscription Lifecycle Event Ledger
CREATE TABLE IF NOT EXISTS public.razorpay_subscription_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subscription_id TEXT NOT NULL,
  event_id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  payload_summary TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rzp_sub_events_owner
  ON public.razorpay_subscription_events (owner_id, created_at DESC);

-- =============================================================================
-- Enable Row Level Security (RLS) on every new table
-- =============================================================================
ALTER TABLE public.mailboxes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inbound_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inbound_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.razorpay_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.razorpay_subscription_events ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'mailboxes' AND policyname = 'mailboxes_owner_all') THEN
    CREATE POLICY mailboxes_owner_all ON public.mailboxes
      FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'message_threads' AND policyname = 'message_threads_owner_all') THEN
    CREATE POLICY message_threads_owner_all ON public.message_threads
      FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'inbound_messages' AND policyname = 'inbound_messages_owner_all') THEN
    CREATE POLICY inbound_messages_owner_all ON public.inbound_messages
      FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'inbound_attachments' AND policyname = 'inbound_attachments_owner_all') THEN
    CREATE POLICY inbound_attachments_owner_all ON public.inbound_attachments
      FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'razorpay_plans' AND policyname = 'razorpay_plans_public_read') THEN
    CREATE POLICY razorpay_plans_public_read ON public.razorpay_plans
      FOR SELECT USING (true);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'razorpay_subscription_events' AND policyname = 'rzp_sub_events_owner_read') THEN
    CREATE POLICY rzp_sub_events_owner_read ON public.razorpay_subscription_events
      FOR SELECT USING (auth.uid() = owner_id);
  END IF;
END $$;
