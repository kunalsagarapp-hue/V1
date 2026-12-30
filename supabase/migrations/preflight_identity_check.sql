-- Varkyro Read-Only Preflight Identity Audit (Run AFTER backup and BEFORE migration 007)
-- Contains ZERO DDL/DML mutations — safe to execute against production Supabase PostgreSQL.

-- 1. Check for duplicate external_uid rows in public.profiles (MUST return 0 rows)
SELECT external_uid, COUNT(*) AS duplicate_count
FROM public.profiles
GROUP BY external_uid
HAVING COUNT(*) > 1;

-- 2. Check for NULL or blank external_uid rows (MUST return 0 rows)
SELECT id, email, external_uid
FROM public.profiles
WHERE external_uid IS NULL OR BTRIM(external_uid) = '';

-- 3. Audit legacy 005/006 tables: total rows, mapped rows (matching profiles.external_uid or profiles.id), and unmapped rows
SELECT 'api_request_logs' AS table_name,
       COUNT(*) AS total_rows,
       COUNT(*) FILTER (WHERE EXISTS (
         SELECT 1 FROM public.profiles p
         WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id
       )) AS mappable_rows,
       COUNT(*) FILTER (WHERE NOT EXISTS (
         SELECT 1 FROM public.profiles p
         WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id
       )) AS unmapped_rows
FROM public.api_request_logs t
UNION ALL
SELECT 'firestore_sync_outbox',
       COUNT(*),
       COUNT(*) FILTER (WHERE EXISTS (
         SELECT 1 FROM public.profiles p
         WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id
       )),
       COUNT(*) FILTER (WHERE NOT EXISTS (
         SELECT 1 FROM public.profiles p
         WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id
       ))
FROM public.firestore_sync_outbox t
UNION ALL
SELECT 'domain_health_reports',
       COUNT(*),
       COUNT(*) FILTER (WHERE EXISTS (
         SELECT 1 FROM public.profiles p
         WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id
       )),
       COUNT(*) FILTER (WHERE NOT EXISTS (
         SELECT 1 FROM public.profiles p
         WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id
       ))
FROM public.domain_health_reports t
UNION ALL
SELECT 'otp_challenges',
       COUNT(*),
       COUNT(*) FILTER (WHERE EXISTS (
         SELECT 1 FROM public.profiles p
         WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id
       )),
       COUNT(*) FILTER (WHERE NOT EXISTS (
         SELECT 1 FROM public.profiles p
         WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id
       ))
FROM public.otp_challenges t
UNION ALL
SELECT 'webhook_events',
       COUNT(*),
       COUNT(*) FILTER (WHERE EXISTS (
         SELECT 1 FROM public.profiles p
         WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id
       )),
       COUNT(*) FILTER (WHERE NOT EXISTS (
         SELECT 1 FROM public.profiles p
         WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id
       ))
FROM public.webhook_events t
UNION ALL
SELECT 'system_email_notifications',
       COUNT(*),
       COUNT(*) FILTER (WHERE EXISTS (
         SELECT 1 FROM public.profiles p
         WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id
       )),
       COUNT(*) FILTER (WHERE NOT EXISTS (
         SELECT 1 FROM public.profiles p
         WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id
       ))
FROM public.system_email_notifications t
UNION ALL
SELECT 'whatsapp_consents',
       COUNT(*),
       COUNT(*) FILTER (WHERE EXISTS (
         SELECT 1 FROM public.profiles p
         WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id
       )),
       COUNT(*) FILTER (WHERE NOT EXISTS (
         SELECT 1 FROM public.profiles p
         WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id
       ))
FROM public.whatsapp_consents t;

-- 4. List distinct non-system unmapped owner_id values for manual reconciliation (no deletes)
SELECT DISTINCT 'api_request_logs' AS source_table, owner_id
FROM public.api_request_logs t
WHERE owner_id <> 'system'
  AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id)
UNION ALL
SELECT DISTINCT 'domain_health_reports', owner_id
FROM public.domain_health_reports t
WHERE owner_id <> 'system'
  AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id)
UNION ALL
SELECT DISTINCT 'otp_challenges', owner_id
FROM public.otp_challenges t
WHERE owner_id <> 'system'
  AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id)
UNION ALL
SELECT DISTINCT 'webhook_events', owner_id
FROM public.webhook_events t
WHERE owner_id <> 'system'
  AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id)
UNION ALL
SELECT DISTINCT 'whatsapp_consents', owner_id
FROM public.whatsapp_consents t
WHERE owner_id <> 'system'
  AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.external_uid = t.owner_id OR p.id::text = t.owner_id)
LIMIT 100;
