# VARKYRO Master Fix Progress

## Round 1 (Preserved)
- [x] 1.1 OTP brute force — DONE (`tests/master-fix-regressions.test.ts`)
- [x] 1.2 2FA bypass (server + client) — DONE (`tests/master-fix-regressions.test.ts`, `tests/round2-fixes.test.ts` C1/C2)
- [x] 1.3 2FA guessing — DONE (`tests/master-fix-regressions.test.ts`)
- [x] 1.4 Admin takeover — DONE (`tests/master-fix-regressions.test.ts`)
- [x] 1.5 Account pre-hijacking — DONE (`tests/master-fix-regressions.test.ts`)
- [x] 2.1 Self-service refund approval + Razorpay cancel — DONE with mocked Razorpay/Supabase (`tests/round2-fixes.test.ts` B2/B3/A4); live Razorpay & PostgreSQL execution NOT VERIFIED
- [x] 2.2 Server crash — DONE (`tests/master-fix-regressions.test.ts`)
- [ ] 3.0 Permanent data — PARTLY VERIFIED (mock Supabase + static SQL migration checks pass in `tests/round2-fixes.test.ts` A1–A5; live Supabase PostgreSQL deployment NOT VERIFIED)
- [x] 4.1 `/mmd/otp/issue` & `/mmd/otp/magic-link` quotas, cooldown & suppression — DONE (`tests/master-fix-regressions.test.ts`, `tests/security-and-api.test.ts`)
- [x] 4.2 Restrict `from` address on every send path — DONE (`tests/round2-fixes.test.ts` B1, `tests/master-audit-regressions.test.ts`, `tests/native-auth-mailboxes.test.ts`)
- [x] 4.3 Webhook DNS pinning & no redirect following — DONE (`tests/master-fix-regressions.test.ts`)
- [x] 4.4 Monitoring health & diagnostics access — DONE (`tests/master-fix-regressions.test.ts`)
- [x] 4.5 Signed unsubscribe — DONE (`tests/round2-fixes.test.ts` D1/D2)
- [x] 5.1 Persistent auth mail retry queue with expiry & honest `verificationSent` — DONE (`tests/master-fix-regressions.test.ts`)
- [x] 5.2 Provider daily counter independent of `emailRecords` — DONE (`tests/master-fix-regressions.test.ts`)
- [x] 5.3 Welcome email sent once — DONE (`tests/master-fix-regressions.test.ts`)
- [x] 5.4 Self-hosted Postfix MTA VPS guide — DONE

## Round 2
- [x] A1 `profiles.auth_provider` column mismatch — DONE (`tests/round2-fixes.test.ts`: `A1: syncAuthUserToSupabase writes profiles.auth_provider (never provider) and hydrates it back`)
- [x] A2 Write all durable tables (`user_identities`, `user_sessions`, `api_keys_durable`, `durable_subscriptions`, `durable_billing_payments`, `durable_billing_refunds`, `durable_otp_challenges`, `durable_consents`) + hydrate OTP/consents — DONE with mock Supabase (`tests/round2-fixes.test.ts`: `A2: writes all 8 durable tables and omits non-UUID sess_ id on user_sessions`); live PostgreSQL NOT VERIFIED
- [x] A3 Sync password change/reset, 2FA enable/disable, backup code use, lockout, account deletion, email verification — DONE with mock Supabase (`tests/round2-fixes.test.ts`: `A3: syncs backup code consumption, failed login lockout, password change, and account deletion + fails 503 on DB error`); live PostgreSQL NOT VERIFIED
- [x] A4 Authoritative atomic quota & refund RPCs + migration `016_security_definer_lockdown.sql` — DONE with mock RPC + static SQL check (`tests/round2-fixes.test.ts`: `A4`, `A5`, `A1-A4 Acceptance`); applying migration 016 to live PostgreSQL NOT VERIFIED
- [x] A5 Static SQL migration vs code column verification — DONE (`tests/round2-fixes.test.ts`: `A5: every table & column referenced in durableStateRepository.ts and import-json-to-supabase.ts exists in SQL migrations, and 016 locks down all 4 SECURITY DEFINER functions`)
- [x] B1 Enforce sender ownership, quota, sandbox limit, suppression (to/cc/bcc) on send paths, `/api/v1/mailbox/send`, `jobWorker`, OTP/magic-link — DONE (`tests/round2-fixes.test.ts`: `B1`)
- [x] B2 Cancel Razorpay subscription on approved refund before downgrading/reporting success; preserve `canceledRazorpaySubscriptionId` — DONE with mocked Razorpay API (`tests/round2-fixes.test.ts`: `B2`); live Razorpay API NOT VERIFIED
- [x] B3 `GET /api/v1/admin/billing/refunds` + AdminConsolePage Refunds UI + PricingPage pending text — DONE (`tests/round2-fixes.test.ts`: `B3`)
- [x] C1 Fix `verifyEmailOtpLogin` + `AuthPage.tsx` for `requires2fa` — DONE (`tests/round2-fixes.test.ts`: `C1`)
- [x] C2 Fix `AuthPage.tsx` & `App.tsx` for OAuth 2FA (popup + `oauth_status=2fa_required` redirect) — DONE (`tests/round2-fixes.test.ts`: `C2`)
- [x] C3 Fix `AuthPage.tsx` `/verify-email/confirm` to send `email`/`uid` alongside `token` — DONE (`tests/round2-fixes.test.ts`: `C3`)
- [x] D1 Require `UNSUBSCRIBE_SECRET` in production; added to `render.yaml` & `.env.example` — DONE (`tests/round2-fixes.test.ts`: `D1`)
- [x] D2 Use `API_PUBLIC_URL` for unsubscribe links (backend, not SPA); added to `render.yaml` & `.env.example` — DONE (`tests/round2-fixes.test.ts`: `D2`)
