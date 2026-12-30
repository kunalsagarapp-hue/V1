# Varkyro Database Migration Guide (Fresh Install & Safe Upgrade)

Varkyro uses **Supabase PostgreSQL** as its single authoritative primary database via ordered, additive SQL migrations (`supabase/migrations/001_varkyro_schema.sql` through `021_real_pg_connections_and_full_hydration.sql`).

> **Important Rule:** Migrations `001`–`021` are immutable historical artifacts. Never rewrite applied migrations in place; create a new numbered additive migration (`022_*.sql`) only if future schema additions are required.

---

## Option A — Fresh Database Installation

Use this path when provisioning a brand-new Supabase or PostgreSQL database:

1. **Create a Supabase Project** (with PostgreSQL 15+ and `pgvector` extension support).
2. **Apply All Migrations Strictly in Numeric Order (`001` → `021`)**:
   - `001_varkyro_schema.sql`
   - `002_production_architecture.sql`
   - `003_billing_razorpay.sql`
   - `004_email_infrastructure_v2.sql`
   - `005_sync_outbox_and_request_logs.sql`
   - `006_domain_health_notifications_otp.sql`
   - `007_identity_uuid_alignment.sql`
   - `008_domains_owner_name_unique_index.sql`
   - `009_messaging_providers_and_routing.sql`
   - `010_inbound_mailboxes_and_subscriptions.sql`
   - `011_distributed_queue_dkim_ip_and_observability.sql`
   - `012_enterprise_intelligence_automation_agents.sql`
   - `013_festival_intelligence_engine.sql`
   - `014_varkyro_native_auth_mailboxes_storage.sql`
   - `015_varkyro_durable_source_of_truth.sql`
   - `016_security_definer_lockdown.sql`
   - `017_auth_session_rotation_and_security.sql`
   - `018_database_cloud_connectors_mcp_and_deletion.sql`
   - `019_mcp_oauth21_and_architecture_registry.sql`
   - `020_durable_runtime_parity_and_fcm.sql`
   - `021_real_pg_connections_and_full_hydration.sql`

   Example via `psql`:
   ```bash
   for f in supabase/migrations/[0-9][0-9][0-9]_*.sql; do
     echo "Applying $f ..."
     psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f"
   done
   ```

3. **Verify Production Fail-Closed Readiness**:
   - Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `REQUIRE_SUPABASE=true` in Render.
   - Hit `GET /api/health/ready` and confirm HTTP `200` with `supabaseDurable: true`.

---

## Option B — Safe Existing Database Upgrade (Non-Destructive)

Use this path when upgrading an existing production or staging database:

1. **Take a Point-in-Time Snapshot / `pg_dump` Backup First** (or export workspace backup via `GET /api/v1/workspace/export` / `POST /api/v1/db/backups`).
2. **Run the Read-Only Identity Preflight Audit Before Migration `007+`**:
   ```bash
   psql "$DATABASE_URL" -f supabase/migrations/preflight_identity_check.sql
   ```
   - Confirm query #1 returns `0` duplicate `external_uid` rows.
   - Confirm query #2 returns `0` blank/null `external_uid` rows.
   - Reconcile any unmapped non-`system` rows listed by queries #3/#4 before continuing.
3. **Apply Only Unapplied Migrations in Numeric Order**:
   - Migrations `008`–`021` use `CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`, and idempotent RLS/`REVOKE ALL ... FROM anon` statements.
   - Never skip `016_security_definer_lockdown.sql` or `021_real_pg_connections_and_full_hydration.sql`.
4. **Verify Post-Migration Security & Integrity**:
   - Verify RLS is enabled on all tables added in `018`–`021` and `anon` role has zero direct access.
   - Confirm `GET /api/health/ready` reports `supabaseDurable: true` and `REQUIRE_SUPABASE=true` is enforced.

---

## Rollback & Recovery Procedure

1. Pause traffic or deploy the previous known-good Render API release tag (`render.yaml`).
2. Restore the pre-migration Supabase PITR snapshot or `pg_dump` backup if schema/data rollback is needed.
3. Verify SHA-256 backup integrity via `POST /api/v1/db/backups/:id/test-restore` for Database Cloud projects.
