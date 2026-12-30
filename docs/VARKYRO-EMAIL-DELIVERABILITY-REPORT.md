# Varkyro Email Deliverability & Inbound Authentication Report

**Date:** 2026-12-22  
**Canonical Domain:** `varkyro.com`

---

## 1. Outbound Email Infrastructure & Failover Routing

- **8 Provider Routes & Multi-Region Router (`server/routing/regionRouter.ts`):** Expanded `supportedTransports` across all 8 routes in all 5 regions and added `resolveRegionFailoverRoute` with strict GDPR/residency-zone pinning (when `strictResidency: true`, failover never crosses residency boundaries).
- **Templates & OTP:** HTML-escaped template rendering prevents injection; OTP enforces cooldown, attempt lockout, expiration, constant-time HMAC-SHA256 verification, and single-use consumption.
- **Extended Domain Health Diagnostics (`server/services/domainHealth.ts`):**
  - Retains the 6 core `checks` (`SPF`, `DKIM`, `DMARC`, `MX`, `Edge A/CNAME`, `STARTTLS`) for backward-compatible scoring.
  - Adds real DNS lookups in `extendedChecks` for **MTA-STS (`_mta-sts`)**, **TLS-RPT (`_smtp._tls`)**, **BIMI (`default._bimi`)**, and **PTR / reverse DNS**.

---

## 2. Complete RFC 6376 DKIM Signing Pipeline (Implemented & Verified)

| Aspect | Status |
| :--- | :--- |
| Key Material | Unique **2048-bit RSA key pair per `(ownerId, domainName)`** (`server/services/dkimKeyService.ts`) |
| Private Key Protection | **AES-256-GCM** encrypted at rest (HKDF key from `DKIM_ENCRYPTION_KEY` / `API_SIGNING_SECRET`) |
| Canonicalization & Signing | Full **RFC 6376 `relaxed/relaxed`** (`signMimeMessageWithDkim` + `verifyDkimSignatureLocal`) |
| SMTP Wire Integration | Wired directly into `sendViaSmtp` (`server/providers/emailAdapter.ts`), returning `dkimSigned`, `dkimSelector`, `dkimError`, and supporting `requireDkimSignature` |
| API Self-Test & Rotation | `POST /api/v1/domains/:id/dkim/rotate` and `POST /api/v1/domains/:id/dkim/self-test` |

Verified end-to-end against a real loopback SMTP server and tamper-detection tests in `tests/production-master-hardening.test.ts` and `tests/security-hardening-master.test.ts`.

---

## 3. Dedicated IP Pools & Automated Warm-Up (`server/services/ipWarmupService.ts`)

- Tenant-isolated IP pools (`/api/v1/ip-pools`, `/api/v1/ip-pools/:poolId/ips`, `/api/v1/ip-pools/:poolId/pause`, `/api/v1/ip-pools/ips/:ipId/feedback`, `/api/v1/ip-pools/ips/:ipId/reserve`).
- 14-day staged daily warm-up cap progression (`50` → `50,000` emails/day) with quota reservation.
- Automatic pause thresholds when **bounce rate ≥ `2.0%`** or **complaint rate ≥ `0.1%`**, plus manual pause/resume.

---

## 4. Inbound Email, Attachment Scanning & Authentication Trust Boundary

- **Raw TCP / STARTTLS SMTP Server (`server/inbound/smtpServer.ts`):** Strictly enforces `trustedAuthBoundary: false`; ignores spoofed `Authentication-Results` headers (`none` + `[untrusted-sender-header-ignored]`).
- **Abuse Controls:** `INBOUND_SMTP_MAX_CONNECTIONS` (100), `INBOUND_SMTP_MAX_PER_IP_MIN` (30/min), invalid-command cap (`5` → `421`), `INBOUND_SMTP_REQUIRE_TLS=true`.
- **MIME & Malware Scanning:** `MAX_MIME_PARTS = 64`; ClamAV `clamd` TCP `zINSTREAM\0` scanner + EICAR/PE/ELF/Mach-O/MIME heuristics (`server/inbound/attachmentScanner.ts`) wired into `saveInboundAttachmentAsync`.

---

## 5. Required Live DNS & External Deliverability Steps Before Public Launch

These items are **blocked by external DNS/SMTP infrastructure** (never fabricated):

1. Publish **SPF**, unique **DKIM TXT**, **DMARC** (`p=none` → `p=quarantine` → `p=reject`), **MX**, and matching **PTR / rDNS** records.
2. Publish **MTA-STS**, **TLS-RPT**, and optional **BIMI** records for optimal trust posture.
3. Mount valid CA-signed TLS certificates for STARTTLS on inbound SMTP port 25/587.
4. Run real inbox placement testing across **Gmail, Outlook, Yahoo, and Apple Mail**, plus seed-list spam score checks and Google Postmaster Tools verification.
5. Configure live ClamAV daemon and S3/R2 bucket storage for untrusted inbound attachments.
