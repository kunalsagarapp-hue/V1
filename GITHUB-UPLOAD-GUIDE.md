# GITHUB UPLOAD GUIDE — VARKYRO EMAIL PLATFORM

This repository is frozen and ready for upload to GitHub using **Bun (`bun.lock`)** as the single canonical package manager.

## 1. Prerequisites
- Git installed locally
- Bun `1.4.5` (matches `.bun-version`)
- Node.js `22` (matches `.node-version`)
- A private GitHub repository (recommended until production secrets/DNS are finalized)

## 2. Extract and Verify Locally
```bash
unzip VARKYRO-EMAIL-PLATFORM-FINAL.zip -d varkyro
cd varkyro
# Optional: verify checksum if VARKYRO-EMAIL-PLATFORM-FINAL.zip.sha256 is next to the archive
sha256sum -c ../VARKYRO-EMAIL-PLATFORM-FINAL.zip.sha256
```

## 3. Double-Check Excluded Files (No Secrets)
Confirm `.gitignore` is intact and none of these files are present before committing:
- `.env`, `.env.local`, `.env.production`
- `node_modules/`, `dist/`, `.wrangler/`
- `data/`, `backups/`, `storage_uploads/`
- `*.log`, `*.db`, `*.sqlite`, `*.pem`, `*.key`, `*service-account*.json`

Only `.env.example` (safe placeholder names, zero secrets) should be committed.

## 4. Initialize Git and Push to `main`
```bash
git init -b main
git add .
git status   # Confirm no .env, credentials, or logs are staged
git commit -m "chore: final unified VARKYRO Email Platform release"
git remote add origin https://github.com/<YOUR-ORG>/<YOUR-REPO>.git
git push -u origin main
```

## 5. Run CI Verification
On push to `main`, `.github/workflows/ci.yml` executes automatically:
1. `bun install --frozen-lockfile` & `bun audit`
2. `npm run typecheck` (`tsc --noEmit`)
3. `npm run lint` (`eslint .`)
4. Full backend, auth, security, MCP, and multi-tenant tests (`npm run test`)
5. SDK tests (Node, JavaScript, Python, Go)
6. SQL migration numbering & RLS verification (`001–021`)
7. Production frontend build (`bun run build`) & deployment config checks (Render + Cloudflare Pages)

## 6. Deployment Wiring After Push
- **Backend API (Render):** Connect the GitHub repo as a Blueprint using `render.yaml` (`varkyro-api`, `API_ONLY=true`, `startCommand: bun run start:api`). Fill `sync: false` secrets in the Render dashboard.
- **Edge Worker + SPA (`https://varkyro.com`):** Run `bun run build:workers && npx wrangler deploy` (configured in `wrangler.jsonc` and `cloudflare/web-worker.js`, proxying backend routes to `BACKEND_ORIGIN` on Render).
- **Alternative Static SPA (Cloudflare Pages):** Configured in `cloudflare/wrangler.pages.toml` with `public/_redirects`.
- **Database (Supabase):** Apply `supabase/migrations/001_*.sql` through `021_*.sql` in order using `docs/database-migration-guide.md`.

Never add `Dockerfile` or `railway.toml`; the supported production architecture is Render (API) + Cloudflare Workers/Pages (frontend edge).
