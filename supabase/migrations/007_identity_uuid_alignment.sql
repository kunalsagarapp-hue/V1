-- Migration 007: Additive, Non-Destructive UUID Profile Identity Alignment
-- Aligns tables introduced in migrations 005 & 006 with public.profiles(id) UUID identity
-- while preserving all existing records and legacy owner_id TEXT columns during transition.
--
-- SAFETY REQUIREMENTS:
--   1. Take a verified Supabase backup / pg_dump BEFORE running this migration.
--   2. Run supabase/migrations/preflight_identity_check.sql first.
--   3. Contains ZERO DROP, TRUNCATE, DELETE, or destructive column type casts.

BEGIN;

-- 1. Preflight Guard: Abort cleanly if duplicate or blank external_uid rows exist
DO $$
DECLARE
  dup_count integer;
  blank_count integer;
BEGIN
  SELECT COUNT(*) INTO dup_count
  FROM (
    SELECT external_uid
    FROM public.profiles
    GROUP BY external_uid
    HAVING COUNT(*) > 1
  ) d;

  IF dup_count > 0 THEN
    RAISE EXCEPTION 'Migration 007 aborted: found % duplicate external_uid group(s) in public.profiles. Reconcile duplicates before retrying.', dup_count;
  END IF;

  SELECT COUNT(*) INTO blank_count
  FROM public.profiles
  WHERE external_uid IS NULL OR BTRIM(external_uid) = '';

  IF blank_count > 0 THEN
    RAISE EXCEPTION 'Migration 007 aborted: found % profile row(s) with NULL or blank external_uid.', blank_count;
  END IF;
END $$;

-- 2. Additive profile_id UUID FK columns referencing public.profiles(id)
-- ON DELETE SET NULL keeps historical logs/outbox rows safe and non-destructive.
ALTER TABLE public.api_request_logs
  ADD COLUMN IF NOT EXISTS profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.firestore_sync_outbox
  ADD COLUMN IF NOT EXISTS profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.domain_health_reports
  ADD COLUMN IF NOT EXISTS profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.otp_challenges
  ADD COLUMN IF NOT EXISTS profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.webhook_events
  ADD COLUMN IF NOT EXISTS profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.system_email_notifications
  ADD COLUMN IF NOT EXISTS profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.whatsapp_consents
  ADD COLUMN IF NOT EXISTS profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

-- 3. Indexes for fast UUID joins and RLS checks
CREATE INDEX IF NOT EXISTS idx_api_request_logs_profile_created
  ON public.api_request_logs (profile_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_firestore_sync_outbox_profile_status
  ON public.firestore_sync_outbox (profile_id, status, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_domain_health_profile_domain
  ON public.domain_health_reports (profile_id, domain, scanned_at DESC);

CREATE INDEX IF NOT EXISTS idx_otp_challenges_profile_created
  ON public.otp_challenges (profile_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_webhook_events_profile_created
  ON public.webhook_events (profile_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_system_notifications_profile_created
  ON public.system_email_notifications (profile_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_whatsapp_consents_profile_phone
  ON public.whatsapp_consents (profile_id, phone_e164);

-- 4. Safe, Idempotent Backfill (only updates rows where profile_id IS NULL)
-- Resolves either Firebase external_uid (TEXT) OR an already-UUID owner_id string.
UPDATE public.api_request_logs t
SET profile_id = p.id
FROM public.profiles p
WHERE t.profile_id IS NULL
  AND (p.external_uid = t.owner_id OR p.id::text = t.owner_id);

UPDATE public.firestore_sync_outbox t
SET profile_id = p.id
FROM public.profiles p
WHERE t.profile_id IS NULL
  AND (p.external_uid = t.owner_id OR p.id::text = t.owner_id);

UPDATE public.domain_health_reports t
SET profile_id = p.id
FROM public.profiles p
WHERE t.profile_id IS NULL
  AND (p.external_uid = t.owner_id OR p.id::text = t.owner_id);

UPDATE public.otp_challenges t
SET profile_id = p.id
FROM public.profiles p
WHERE t.profile_id IS NULL
  AND (p.external_uid = t.owner_id OR p.id::text = t.owner_id);

UPDATE public.webhook_events t
SET profile_id = p.id
FROM public.profiles p
WHERE t.profile_id IS NULL
  AND (p.external_uid = t.owner_id OR p.id::text = t.owner_id);

UPDATE public.system_email_notifications t
SET profile_id = p.id
FROM public.profiles p
WHERE t.profile_id IS NULL
  AND (p.external_uid = t.owner_id OR p.id::text = t.owner_id);

UPDATE public.whatsapp_consents t
SET profile_id = p.id
FROM public.profiles p
WHERE t.profile_id IS NULL
  AND (p.external_uid = t.owner_id OR p.id::text = t.owner_id);

-- 5. Enable RLS on all 006 tables & add consistent UUID-based policies (idempotent)
ALTER TABLE public.domain_health_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.otp_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_email_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_consents ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'api_request_logs'
      AND policyname = 'Owners view own api request logs by profile_id'
  ) THEN
    CREATE POLICY "Owners view own api request logs by profile_id"
      ON public.api_request_logs FOR SELECT
      USING (profile_id = auth.uid());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'firestore_sync_outbox'
      AND policyname = 'Owners view own outbox events by profile_id'
  ) THEN
    CREATE POLICY "Owners view own outbox events by profile_id"
      ON public.firestore_sync_outbox FOR SELECT
      USING (profile_id = auth.uid());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'domain_health_reports'
      AND policyname = 'Owners manage own domain health reports by profile_id'
  ) THEN
    CREATE POLICY "Owners manage own domain health reports by profile_id"
      ON public.domain_health_reports FOR ALL
      USING (profile_id = auth.uid())
      WITH CHECK (profile_id = auth.uid());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'otp_challenges'
      AND policyname = 'Owners view own otp challenges by profile_id'
  ) THEN
    CREATE POLICY "Owners view own otp challenges by profile_id"
      ON public.otp_challenges FOR SELECT
      USING (profile_id = auth.uid());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'webhook_events'
      AND policyname = 'Owners view own webhook events by profile_id'
  ) THEN
    CREATE POLICY "Owners view own webhook events by profile_id"
      ON public.webhook_events FOR SELECT
      USING (profile_id = auth.uid());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'system_email_notifications'
      AND policyname = 'Owners view own system notifications by profile_id'
  ) THEN
    CREATE POLICY "Owners view own system notifications by profile_id"
      ON public.system_email_notifications FOR SELECT
      USING (profile_id = auth.uid());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'whatsapp_consents'
      AND policyname = 'Owners manage own whatsapp consents by profile_id'
  ) THEN
    CREATE POLICY "Owners manage own whatsapp consents by profile_id"
      ON public.whatsapp_consents FOR ALL
      USING (profile_id = auth.uid())
      WITH CHECK (profile_id = auth.uid());
  END IF;
END $$;

-- 6. Diagnostic notice of remaining unmapped non-system rows (does not delete or fail valid system rows)
DO $$
DECLARE
  unmapped_req integer;
  unmapped_outbox integer;
  unmapped_health integer;
  unmapped_otp integer;
  unmapped_wh integer;
  unmapped_notif integer;
  unmapped_wa integer;
BEGIN
  SELECT COUNT(*) INTO unmapped_req FROM public.api_request_logs WHERE profile_id IS NULL AND owner_id <> 'system';
  SELECT COUNT(*) INTO unmapped_outbox FROM public.firestore_sync_outbox WHERE profile_id IS NULL AND owner_id <> 'system';
  SELECT COUNT(*) INTO unmapped_health FROM public.domain_health_reports WHERE profile_id IS NULL AND owner_id <> 'system';
  SELECT COUNT(*) INTO unmapped_otp FROM public.otp_challenges WHERE profile_id IS NULL AND owner_id <> 'system';
  SELECT COUNT(*) INTO unmapped_wh FROM public.webhook_events WHERE profile_id IS NULL AND owner_id <> 'system';
  SELECT COUNT(*) INTO unmapped_notif FROM public.system_email_notifications WHERE profile_id IS NULL AND owner_id <> 'system';
  SELECT COUNT(*) INTO unmapped_wa FROM public.whatsapp_consents WHERE profile_id IS NULL AND owner_id <> 'system';

  RAISE NOTICE 'Migration 007 complete. Remaining unmapped non-system rows -> api_request_logs: %, firestore_sync_outbox: %, domain_health_reports: %, otp_challenges: %, webhook_events: %, system_email_notifications: %, whatsapp_consents: %',
    unmapped_req, unmapped_outbox, unmapped_health, unmapped_otp, unmapped_wh, unmapped_notif, unmapped_wa;
END $$;

COMMIT;
