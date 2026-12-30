# Varkyro SEO, Search Indexing & Production Deployment Guide

This guide outlines the exact owner-executed steps required after deploying Varkyro (`https://varkyro.com`) so search engines index canonical public pages (`/`, `/about`, `/founder`, `/services`) cleanly and all authentication & webhook integrations operate reliably.

---

## 1. Canonical Domain & DNS Setup (`varkyro.com`)

1. Point the apex domain `varkyro.com` (ALIAS / ANAME / A record) and `www.varkyro.com` (CNAME) to your production Node/Express or reverse-proxy target.
2. Redirect `www.varkyro.com` -> `https://varkyro.com` (301) or set `APP_URL=https://varkyro.com` so SSR canonical tags, OpenGraph URLs, and JSON-LD always emit `https://varkyro.com/...`.
3. Verify `/sitemap.xml` and `/robots.txt` return HTTP `200` with clean non-hash URLs:
   - `https://varkyro.com/`
   - `https://varkyro.com/about`
   - `https://varkyro.com/founder`
   - `https://varkyro.com/services`
   - `https://varkyro.com/security`
   - `https://varkyro.com/privacy`
   - `https://varkyro.com/terms`
   - `https://varkyro.com/cookies`
4. Verify unknown routes (for example `https://varkyro.com/non-existent-route-check`) return HTTP status `404` from the Express server so Google Search Console never flags Soft-404 errors.

---

## 2. Google Search Console Verification & Sitemap Submission

1. Sign in to [Google Search Console](https://search.google.com/search-console) and add property `https://varkyro.com` (or Domain property `varkyro.com`).
2. Copy the HTML meta verification token string from Google Search Console (`google-site-verification` `content="..."`).
3. Set `GOOGLE_SITE_VERIFICATION=<token>` in your server environment variables and restart the server. The Express SSR renderer automatically injects `<meta name="google-site-verification" content="..." />` into public HTML responses.
4. Click **Verify** in Google Search Console.
5. Navigate to **Indexing → Sitemaps**, submit `https://varkyro.com/sitemap.xml`, and inspect `/`, `/founder`, `/about`, and `/services` via **URL Inspection → Request Indexing**.

*(Note: Search ranking positions depend on Google's indexing algorithms, crawl history, and external authority signals; setting metadata and structured JSON-LD provides accurate machine-readable identity without guaranteeing specific search rank positions.)*

---

## 3. Bing Webmaster Tools

1. Sign in to [Bing Webmaster Tools](https://www.bing.com/webmasters) (you can import directly from Google Search Console once verified).
2. Submit `https://varkyro.com/sitemap.xml`.

---

## 4. Identity & Scoped Push Boundary

Varkyro uses native Varkyro Authentication (email/password, Email OTP, TOTP 2FA, and direct Google/GitHub OAuth) with Supabase PostgreSQL sessions — Firebase Authentication is not used. If enabling mobile/web push notifications via Firebase Cloud Messaging (FCM), configure `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` strictly on the backend API server.

---

## 5. Meta WhatsApp Cloud Webhook Registration

1. Configure server environment variables:
   - `WHATSAPP_CLOUD_TOKEN`
   - `WHATSAPP_PHONE_NUMBER_ID`
   - `WHATSAPP_VERIFY_TOKEN`
   - `WHATSAPP_APP_SECRET`
2. In the Meta Developers App Dashboard (**WhatsApp → Configuration → Webhook**):
   - Callback URL: `https://varkyro.com/api/v1/whatsapp/webhook`
   - Verify token: exact value of `WHATSAPP_VERIFY_TOKEN`
   - Subscribe to `messages` field events.

---

## 6. Strict Production Database Enforcement

Before public production launch:
1. Apply Supabase migrations through `020_durable_runtime_parity_and_fcm.sql`.
2. Set `REQUIRE_SUPABASE=true`, `SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY`. When `REQUIRE_SUPABASE=true` and Supabase is unreachable/unconfigured, the server intentionally returns HTTP `503` rather than running with ephemeral fallback storage.
3. Configure your own OAuth credentials (`GOOGLE_*`, `GITHUB_*`, `APP_URL`, `*_REDIRECT_URI`) if enabling social sign-in; native email/password, Email OTP, and TOTP 2FA work independently without Firebase.
4. Complete the legal/entity details in `/src/Pages/PublicInfoPages.tsx` and keep Cloudflare Pages (`cloudflare/wrangler.pages.toml` + `public/_redirects`) + Render backend (`render.yaml`) origins aligned in `ALLOWED_ORIGINS`.
