# VARKYRO EMAIL — Database Cloud, API Separation, Connectors & MCP Server

VARKYRO EMAIL preserves its existing transactional email platform, branding, authentication, billing, and homepage while adding an integrated **Database Cloud Platform** and **AI/Developer Ecosystem**.

## 1. Five Distinct Database Cloud Services

1. **Database (`/api/v1/db/projects`)**:
   - Managed PostgreSQL-compatible projects, table registry, safe SQL query runner (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `CREATE TABLE`, `DROP TABLE`), strict identifier validation, stacked-query and comment blocking, SQL/JSON/CSV exports, validated imports (`confirmOverwrite=true`), clone, and exact-name confirmed deletion.
   - Passwords are never returned through API responses.
2. **Object Storage (`/api/v1/db/storage`)**:
   - Buckets (`private` / `public_read`), real disk file storage under `VARKYRO_CLOUD_STORAGE_DIR` (defaults to `data/cloud-storage`), path traversal protection, SHA-256 checksums, HMAC signed expiring download URLs, and manifest export.
   - External Cloudflare R2 / S3-compatible bucket mounting requires your own credentials; no unverified partnership is implied.
3. **Realtime (`/api/v1/db/realtime`)**:
   - Authenticated channels, live Server-Sent Events (`GET /api/v1/db/realtime/stream?channelId=...`), publish endpoint with delivery counts, active connection tracking, and recent event history.
4. **Edge Functions (`/api/v1/db/functions`)**:
   - Versioned serverless code with AES-256-GCM encrypted environment secrets (never returned in API responses) and execution logs.
   - Local runtime executes inside an isolated `node:vm` sandbox without `require`, `fs`, or `process`. Production multi-tenant deployments should connect an isolated Deno/Firecracker worker runtime.
5. **Vector Database (`/api/v1/db/vector`)**:
   - `pgvector`-compatible collections (`dimensions`, `cosine` / `dot` / `euclidean` metrics, `hnsw` / `ivfflat` / `flat` index metadata), real math similarity ranking, metadata equality filtering, and JSON export.

## 2. Strict API System Separation

| System | Key Prefix | Allowed Routes | Cross-System Behavior |
|---|---|---|---|
| **Email API** | `vk_live_` / `vk_test_` | `/api/v1/emails`, `/api/v1/domains`, `/api/v1/templates`, etc. | Rejected with **HTTP 403 (`wrong_api_system`)** on `/api/v1/db/*` and `/api/v1/mcp` |
| **Database API** | `vk_db_live_` / `vk_db_test_` | `/api/v1/db/*`, `/api/v1/mcp` | Rejected with **HTTP 403 (`wrong_api_system`)** on Email API routes |

Both key types are SHA-256 hashed at rest, shown **once** on creation, support scoping, rate limits, revocation, regeneration, and deletion independently.

## 3. Connectors Marketplace & Custom Connector Builder

- Built-in catalog entries: `openai`, `gemini`, `anthropic`, `github`, `google_drive`, `notion`, `slack`, `custom_rest`.
- Bring-your-own credentials encrypted with AES-256-GCM (`AUTH_ENCRYPTION_KEY`) server-side only; never stored in browser storage and never returned in JSON.
- Custom REST Connector Builder blocks private/loopback/link-local/metadata IPs (`127.0.0.1`, `169.254.169.254`, `10.0.0.0/8`, `metadata.google.internal`) and disables automatic 30x redirects during live tests.

## 4. Production-Grade MCP Server (`POST /api/v1/mcp`)

- JSON-RPC 2.0 supporting `initialize`, `tools/list`, and `tools/call`.
- Requires `vk_db_*` API key or authenticated HttpOnly cookie session (no anonymous access).
- Enforces `read` vs `write` scopes per tool and writes immutable audit records to `mcp_audit_logs`.
- Tools: `list_projects`, `get_project_details`, `list_tables`, `get_table_schema`, `create_table`, `query_database`, `search_files`, `get_storage_usage`, `run_edge_function`, `vector_search`, `get_database_usage`, `list_backups`, `create_backup`.

## 5. Backups, Tested Restore & Migration Center

- Manual/scheduled snapshots store real SHA-256 checksums.
- **Restore testing** (`POST /api/v1/db/backups/:id/test-restore`) verifies checksum integrity and parses structure separately from backup creation, updating `restoreTestedAtIso` and `restoreTestStatus`.
- Server-to-server migration jobs encrypt destination credentials and generate verified SQL migration bundles with checksums. Live wire-level push to remote PostgreSQL requires reachable external credentials.

## 6. Scheduled Account Deletion (24–48 Hour Grace Window)

- `POST /api/v1/account/deletion/schedule` requires password re-confirmation (when user has a password) and exact phrase `DELETE MY ACCOUNT`.
- Users may cancel via `POST /api/v1/account/deletion/cancel` during the 24–48h window.
- Upon completion, all active sessions, Email/Database API keys, connectors, emails, and Database Cloud resources are deleted or anonymized while legally required billing invoices and payment records are retained.

## 7. Additive Migration

Apply `supabase/migrations/018_database_cloud_connectors_mcp_and_deletion.sql` after migrations `001`–`017`. Every table enables Row Level Security (`RLS`) and revokes `anon` access.
