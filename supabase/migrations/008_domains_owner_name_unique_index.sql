-- Migration 008: Safe, Additive Unique Index on public.domains (owner_id, lower(domain_name))
--
-- SAFETY REQUIREMENTS:
--   1. Take a verified Supabase backup / pg_dump BEFORE running this migration.
--   2. Run supabase/migrations/preflight_identity_check.sql and migration 007 first.
--   3. Contains ZERO DROP, TRUNCATE, DELETE, or destructive column mutations.
--
-- READ-ONLY DUPLICATE CHECK (run standalone first if desired):
--   SELECT owner_id, lower(btrim(domain_name)) AS normalized_domain,
--          COUNT(*) AS duplicate_count,
--          array_agg(id ORDER BY created_at ASC) AS domain_ids
--   FROM public.domains
--   GROUP BY owner_id, lower(btrim(domain_name))
--   HAVING COUNT(*) > 1;

BEGIN;

-- 1. Preflight Guard: Abort cleanly if duplicate domains exist for the same owner (case-insensitive)
DO $$
DECLARE
  dup_count integer;
BEGIN
  SELECT COUNT(*) INTO dup_count
  FROM (
    SELECT owner_id, lower(btrim(domain_name)) AS normalized_domain
    FROM public.domains
    GROUP BY owner_id, lower(btrim(domain_name))
    HAVING COUNT(*) > 1
  ) d;

  IF dup_count > 0 THEN
    RAISE EXCEPTION 'Migration 008 aborted: found % duplicate (owner_id, lower(domain_name)) group(s) in public.domains. Reconcile duplicates manually before creating the unique index (no rows were modified or deleted).', dup_count;
  END IF;
END $$;

-- 2. Safely normalize domain_name casing/whitespace (only reached when zero collisions exist)
UPDATE public.domains
SET domain_name = lower(btrim(domain_name)),
    updated_at = now()
WHERE domain_name <> lower(btrim(domain_name));

-- 3. Enforce database-level uniqueness matching application-level UUID sync & concurrency lock
CREATE UNIQUE INDEX IF NOT EXISTS idx_domains_owner_name
  ON public.domains (owner_id, lower(domain_name));

COMMIT;
