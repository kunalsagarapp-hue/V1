#!/usr/bin/env bash
set -euo pipefail

LOG_FILE="${VERIFY_LOG_FILE:-verify.log}"
: > "$LOG_FILE"

run_step() {
  local label="$1"
  shift
  echo "=== [STEP] ${label} ===" | tee -a "$LOG_FILE"
  if "$@" 2>&1 | tee -a "$LOG_FILE"; then
    echo "=== [PASS] ${label} ===" | tee -a "$LOG_FILE"
    echo "" | tee -a "$LOG_FILE"
  else
    local code=$?
    echo "=== [FAIL] ${label} (exit ${code}) ===" | tee -a "$LOG_FILE"
    exit "$code"
  fi
}

echo "VARKYRO Release Verification Started: $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG_FILE"
echo "Node: $(node -v 2>/dev/null || echo 'missing') | Bun: $(bun -v 2>/dev/null || echo 'missing') | Python: $(python3 --version 2>/dev/null || echo 'missing')" | tee -a "$LOG_FILE"
echo "" | tee -a "$LOG_FILE"

run_step "Install frozen dependencies" bun install --frozen-lockfile
run_step "Security dependency audit" bun audit
run_step "TypeScript typecheck" npm run typecheck
run_step "ESLint code quality check" npm run lint
run_step "Single lockfile & dependency consistency check" bash -c '
  set -euo pipefail
  test -f bun.lock
  test ! -f package-lock.json
  test -f .bun-version
  test -f .node-version
  echo "Verified single canonical lockfile: bun.lock (Bun $(cat .bun-version), Node $(cat .node-version))."
'
run_step "Source secret scan" bash -c '
  set -euo pipefail
  hits=$(grep -rnIE "sk_live_[0-9A-Za-z]{16,}|rk_live_[0-9A-Za-z]{16,}|AIza[0-9A-Za-z_-]{35}|ghp_[0-9A-Za-z]{30,}|gho_[0-9A-Za-z]{30,}|AKIA[0-9A-Z]{16}|BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]{20,}" src/ server/ server.ts cloudflare/ scripts/ --exclude-dir=node_modules --exclude-dir=dist || true)
  if [ -n "$hits" ]; then
    echo "Potential secret detected:"
    echo "$hits"
    exit 1
  fi
  echo "Zero hardcoded secrets detected across source directories."
'
run_step "Database migration order check" bash -c '
  set -euo pipefail
  files=(supabase/migrations/[0-9][0-9][0-9]_*.sql)
  if [ "${#files[@]}" -lt 21 ]; then
    echo "Expected at least 21 numbered migrations, found ${#files[@]}"
    exit 1
  fi
  test -s supabase/migrations/020_durable_runtime_parity_and_fcm.sql
  test -s supabase/migrations/021_real_pg_connections_and_full_hydration.sql
  grep -q "ENABLE ROW LEVEL SECURITY" supabase/migrations/021_real_pg_connections_and_full_hydration.sql
  grep -q "encrypted_connection_uri" supabase/migrations/021_real_pg_connections_and_full_hydration.sql
  echo "Found ${#files[@]} numbered SQL migrations: ${files[0]} .. ${files[${#files[@]}-1]}"
'
run_step "Main backend, auth, payment & regression tests" npm run test
run_step "SDK tests (Node, JavaScript, Python)" npm run test:sdks
run_step "Cloudflare Worker build & Wrangler dry-run" bash -c '
  set -euo pipefail
  bun run build:workers
  npx wrangler deploy --dry-run
'
run_step "Production frontend build" npm run build

if [ -f "dist/index.html" ] && [ -f "dist/_redirects" ]; then
  echo "=== [PASS] Artifact validation (dist/index.html and dist/_redirects present) ===" | tee -a "$LOG_FILE"
else
  echo "=== [FAIL] Artifact validation (dist/index.html or dist/_redirects missing) ===" | tee -a "$LOG_FILE"
  exit 1
fi

run_step "Railway single-service deployment config validation" bash -c '
  set -euo pipefail
  test -f Dockerfile
  test -f railway.toml
  test -f .dockerignore
  grep -q "builder = \"DOCKERFILE\"" railway.toml
  grep -q "healthcheckPath = \"/api/health\"" railway.toml
  grep -q "API_ONLY = \"false\"" railway.toml
  grep -q "REQUIRE_SUPABASE = \"true\"" railway.toml
  grep -q "bun install --frozen-lockfile" Dockerfile
  grep -q "USER bun" Dockerfile
  echo "Validated single-service Railway (Dockerfile, railway.toml, .dockerignore) configuration."
'

echo "VARKYRO Release Verification COMPLETED: $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG_FILE"
