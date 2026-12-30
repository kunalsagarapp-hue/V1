# Varkyro Operations Runbook: Self-Hosted SMTP, Backups, Migrations & Render Post-Redeploy Checklist

## 1. SMTP Client vs Self-Hosted SMTP Server

**Important architecture fact:**
- `server/providers/emailAdapter.ts` implements the **outbound TLS/STARTTLS SMTP Client** (`sendViaSmtp`) for delivering transactional mail through your relay or VPS MTA.
- `server/inbound/smtpServer.ts` implements the **separate inbound TCP/STARTTLS SMTP Server / MTA** (`EHLO`, `HELO`, `STARTTLS`, `MAIL FROM`, `RCPT TO`, `DATA`, dot-unstuffing, MIME parsing, attachment quarantine, spam scoring, bounce detection, and threading). Enable it via `INBOUND_SMTP_ENABLED=true` (and configure `INBOUND_SMTP_TLS_CERT_PATH` / `INBOUND_SMTP_TLS_KEY_PATH` for `STARTTLS`), or forward inbound mail via signed webhook to `POST /api/v1/inbound/webhook`.

### Provider-Neutral Configuration
Set `EMAIL_PROVIDER` explicitly so your preferred transport always wins (even if fallback keys exist):

| Variable | Values / Example | Notes |
| --- | --- | --- |
| `EMAIL_PROVIDER` | `smtp` \| `resend` \| `brevo` \| `auto` | Set `smtp` to force Varkyro's own SMTP server as primary. `auto` prefers SMTP if configured, then Resend, then Brevo. |
| `SMTP_HOST` | `mail.varkyro.com` | Hostname matching TLS certificate (`servername`). |
| `SMTP_PORT` | `587` (STARTTLS) or `465` (implicit TLS) | Defaults to `587`. |
| `SMTP_SECURE` | `true` \| `false` | `true` for implicit TLS (465); `false` for STARTTLS (587). |
| `SMTP_USER` | `noreply@varkyro.com` | Required unless `SMTP_ALLOW_NO_AUTH=true`. |
| `SMTP_PASS` | `<secret>` | Store only in Render / host secrets — never commit to Git. |
| `SMTP_ALLOW_NO_AUTH` | `false` (default) | Set `true` only for IP-allowlisted private VPC SMTP relays. |

In `NODE_ENV=production`, if no real transport is configured and the request is not a Free Sandbox send, `dispatchEmailThroughAdapter()` returns **`dispatched: false`** (`status: 'Failed'`) so the platform never falsely claims an email was delivered.

### Deploying Your Own Self-Hosted SMTP Server (Outside Render)
Render free/standard web services restrict outbound port 25 and ephemeral disks do not suit mail queues. Host your own MTA (e.g., **Stalwart Mail Server**, **Mailcow**, or **Postfix + OpenDKIM** via Docker on a VPS with clean static IPv4 & reverse DNS):

1. Open inbound **465/587** (authenticated submission from Varkyro API) and **25** (outbound/MX if receiving).
2. Configure **TLS certificate** (Let's Encrypt) matching `SMTP_HOST`.
3. Configure DNS records:
   - `A` record: `mail.varkyro.com` -> VPS IPv4
   - `PTR` (rDNS): VPS IPv4 -> `mail.varkyro.com`
   - `SPF` (`TXT`): `v=spf1 ip4:<VPS_IP> ~all`
   - `DKIM` (`TXT`): `<selector>._domainkey.varkyro.com`
   - `DMARC` (`TXT`): `_dmarc.varkyro.com` -> `v=DMARC1; p=quarantine; rua=mailto:dmarc@varkyro.com`
4. Point Varkyro API env vars to `EMAIL_PROVIDER=smtp`, `SMTP_HOST=mail.varkyro.com`, `SMTP_PORT=587`, `SMTP_USER=...`, `SMTP_PASS=...`.
5. Send a live test email and check SPF/DKIM/DMARC `pass` in Gmail/Outlook headers.

---

## 2. Database Durability & Safe Migrations

- **Primary production DB**: Supabase PostgreSQL (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`).
- **Sync outbox**: Legacy `firestore_sync_outbox` table name is retained strictly for backward-compatible SQL migrations; Firebase SDK/Firestore is completely removed.
- **Local JSON store (`data/varkyro-store.json`)**: Suitable for local dev and restart recovery on persistent disks, **NOT durable across Render redeploys** (ephemeral filesystem).

### Known Migration Notes (Inspect Before Applying to Live Supabase)
1. **`004_email_infrastructure_v2.sql`**: Soft-deactivates (`UPDATE ... SET active = false`) legacy pricing plan slugs instead of `DELETE`.
2. **UUID Identity Alignment (`007_identity_uuid_alignment.sql`)**: Keeps `profiles.id` (UUID) as the single internal owner identity. Run `supabase/migrations/preflight_identity_check.sql` (read-only) after backup, then apply additive migration `007_identity_uuid_alignment.sql` to add `profile_id` UUID FKs, backfill matches from `profiles.external_uid`, and enable missing RLS policies on `006` tables. **Never run `DROP TABLE` or `TRUNCATE` on production data.**

Full env var matrix and exact migration sequence: see `docs/render-env-and-migrations.md`.

### Backup & Non-Destructive Restore CLI
```bash
# Create a SHA-256 checksummed snapshot (default: full restorable JSON)
bun run tsx scripts/backup-restore.ts backup

# Optional: create a redacted snapshot for sharing/debugging (secrets & OTP hashes stripped)
bun run tsx scripts/backup-restore.ts backup --redact

# Verify snapshot integrity (SHA-256 checksum validation)
bun run tsx scripts/backup-restore.ts verify backups/<snapshot-file>.json

# Non-destructive merge restore (preserves existing records, creates pre-restore safety backup first)
bun run tsx scripts/backup-restore.ts restore backups/<snapshot-file>.json --mode merge
```

For Supabase PostgreSQL, also enable **scheduled daily `pg_dump` / Supabase Point-in-Time Recovery (PITR)** and test restoring into a staging project monthly.

---

## 3. Render Post-Redeploy Verification Checklist

**Lockfile note:** This repository standardizes on **Bun** with `bun.lock` (`.bun-version` = `1.4.5`, `.node-version` = `22`). Both Render services (`varkyro-api` and `varkyro-web`) execute `bun install --frozen-lockfile`. Note `autoDeploy: true` on `main`.

After every Render redeploy:

1. Check `GET https://<api-host>/api/health`:
   - Confirm `status` is `"ok"` (it honestly returns `"degraded"` in production when Supabase is not verified durable, Firebase Admin is misconfigured, or write/load errors exist).
   - Confirm `storageDurability.durable === true` and `storageDurability.ephemeral === false` for production durability.
   - Confirm `supabaseFailedWriteCount === 0` and `storeLoadError === null`.
2. Check `GET https://<api-host>/api/health/ready`:
   - Returns **HTTP `200`** when production blockers are cleared.
   - Returns **HTTP `503`** with a `blockers` array if Supabase, Firebase Admin, or local store loading is unhealthy.
3. Verify mutating `/api/v1/*` writes return **HTTP `503`** (`DATABASE_UNAVAILABLE`) if Supabase is unreachable in production (no silent ephemeral disk fallback).
4. Verify `TWILIO_WEBHOOK_URL` matches the exact public webhook URL configured in Twilio Console (production rejects Twilio callbacks with `503` if missing; spoofed `X-Forwarded-Host`/`X-Forwarded-Proto` headers are ignored).
5. Verify live Razorpay keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) are set; without them, production returns `503` on paid checkout, refunds, and webhooks.
6. Verify a record created **before** redeploy still exists **after** redeploy (proves durable DB instead of ephemeral Render disk).
7. Check `EMAIL_PROVIDER` (`smtp` / `resend` / `brevo`) and test one real email delivery + one OTP challenge (never rely on sandbox mode in production).
