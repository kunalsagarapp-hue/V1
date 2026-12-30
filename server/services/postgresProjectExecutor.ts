import crypto from 'node:crypto';
import { Pool, type PoolConfig } from 'pg';
import type { ServerDatabaseProject, ServerDatabaseTableColumn } from '../store.ts';

/**
 * VARKYRO EMAIL — Real PostgreSQL Pool & SQL Execution Engine (`pg`)
 *
 * Replaces simulated in-memory JavaScript array SQL matching with real `pg.Pool`
 * connections, transactional read-only enforcement (`BEGIN TRANSACTION READ ONLY`),
 * parameterized imports, live schema introspection (`information_schema`), and
 * authenticated query connectivity verification (`SELECT current_database(), version(), 1`).
 */

export interface PgClientLike {
  query: (
    text: string,
    values?: unknown[]
  ) => Promise<{
    command?: string;
    rowCount?: number | null;
    rows?: Array<Record<string, unknown>>;
    fields?: Array<{ name: string }>;
  }>;
  release: () => void;
}

export interface PgPoolLike {
  query: PgClientLike['query'];
  connect: () => Promise<PgClientLike>;
  end: () => Promise<void>;
}

export type PgPoolFactory = (connectionUri: string, config: PoolConfig) => PgPoolLike;

let testPgPoolFactory: PgPoolFactory | null = null;

/**
 * Registers an in-process PostgreSQL pool factory exclusively for automated tests
 * where external cloud PostgreSQL credentials/daemons are absent. Never simulated inside
 * application business logic.
 */
export function setPgPoolFactoryForTest(factory: PgPoolFactory | null): void {
  testPgPoolFactory = factory;
}

export function hasTestPgPoolFactory(): boolean {
  return testPgPoolFactory !== null;
}

const VALID_IDENTIFIER_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/;
const VALID_COLUMN_TYPES = new Set<ServerDatabaseTableColumn['type']>([
  'text',
  'integer',
  'numeric',
  'boolean',
  'jsonb',
  'timestamptz',
]);

export class PostgresConfigurationError extends Error {
  code = 'configuration_required';
  constructor(message: string) {
    super(message);
    this.name = 'PostgresConfigurationError';
  }
}

export function assertSafeIdentifier(raw: string, label: string): string {
  const cleaned = String(raw || '').trim();
  if (!VALID_IDENTIFIER_RE.test(cleaned)) {
    throw new Error(
      `Invalid ${label} "${cleaned}". Use 1–63 letters, digits, or underscores starting with a letter or underscore.`
    );
  }
  return cleaned;
}

export function quoteIdent(identifier: string, label = 'identifier'): string {
  const safe = assertSafeIdentifier(identifier, label);
  return `"${safe}"`;
}

export function buildPgPoolConfig(connectionUri: string, timeoutMs = 6000): PoolConfig {
  let ssl: PoolConfig['ssl'] = { rejectUnauthorized: true };
  try {
    const parsed = new URL(connectionUri);
    const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
    const isLoopback =
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === 'localhost' ||
      parsed.hostname === '::1';
    if (sslMode === 'disable' || (!sslMode && isLoopback)) {
      ssl = false;
    } else if (sslMode === 'no-verify' || sslMode === 'require') {
      ssl = { rejectUnauthorized: false };
    } else {
      ssl = { rejectUnauthorized: true };
    }
  } catch {
    ssl = { rejectUnauthorized: true };
  }

  return {
    connectionString: connectionUri,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: Math.max(1000, Math.min(timeoutMs, 15_000)),
    statement_timeout: 15_000,
    query_timeout: 15_000,
    ssl,
  };
}

function instantiatePool(connectionUri: string, timeoutMs = 6000): PgPoolLike {
  const cfg = buildPgPoolConfig(connectionUri, timeoutMs);
  if (testPgPoolFactory) {
    return testPgPoolFactory(connectionUri, cfg);
  }
  return new Pool(cfg) as unknown as PgPoolLike;
}

interface CachedPoolEntry {
  uriHash: string;
  pool: PgPoolLike;
}

const projectPools = new Map<string, CachedPoolEntry>();

export async function closeProjectPgPool(projectId: string): Promise<void> {
  const entry = projectPools.get(projectId);
  if (!entry) return;
  projectPools.delete(projectId);
  await entry.pool.end().catch(() => undefined);
}

export async function closeAllProjectPgPools(): Promise<void> {
  const entries = Array.from(projectPools.values());
  projectPools.clear();
  await Promise.all(entries.map((e) => e.pool.end().catch(() => undefined)));
}

export function resolveProjectConnectionUri(
  project: ServerDatabaseProject,
  decryptSecret: (cipher: string) => string | null
): string {
  if (project.encryptedConnectionUri) {
    const decrypted = decryptSecret(project.encryptedConnectionUri);
    if (decrypted && /^postgres(ql)?:\/\//i.test(decrypted.trim())) {
      return decrypted.trim();
    }
  }
  if (testPgPoolFactory) {
    const host = project.connectionHost || '127.0.0.1';
    const port = Number(project.connectionPort || 5432);
    const db = project.databaseName || 'postgres';
    return `postgresql://test_user:test_pass@${host}:${port}/${db}?sslmode=disable`;
  }
  throw new PostgresConfigurationError(
    `Database project "${project.name}" has no encrypted PostgreSQL connection URI. Configure NEON_API_KEY, SUPABASE_MANAGEMENT_TOKEN, or VARKYRO_MANAGED_PG_PROVISION_URL to provision a real PostgreSQL database.`
  );
}

export function getOrCreateProjectPool(
  project: ServerDatabaseProject,
  decryptSecret: (cipher: string) => string | null
): PgPoolLike {
  const uri = resolveProjectConnectionUri(project, decryptSecret);
  const uriHash = crypto
    .createHash('sha256')
    .update(testPgPoolFactory ? `test:${uri}` : uri)
    .digest('hex');

  const existing = projectPools.get(project.id);
  if (existing && existing.uriHash === uriHash) {
    return existing.pool;
  }
  if (existing) {
    void existing.pool.end().catch(() => undefined);
  }
  const pool = instantiatePool(uri);
  projectPools.set(project.id, { uriHash, pool });
  return pool;
}

/**
 * Strips quoted string literals so lexical security checks (stacked semicolons, comments,
 * admin keywords) do not falsely trigger on legitimate string values like `'a;b'`.
 */
function stripSqlQuotedLiterals(sql: string): string {
  let out = '';
  let i = 0;
  let quote: string | null = null;
  while (i < sql.length) {
    const ch = sql[i];
    if (quote) {
      if (ch === quote && sql[i + 1] === quote) {
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
        out += "' '";
      }
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

const FORBIDDEN_SQL_RE =
  /\b(pg_read_file|pg_write_file|pg_ls_dir|pg_stat_file|pg_sleep|lo_import|lo_export|copy|grant|revoke|alter\s+role|create\s+role|drop\s+role|alter\s+system|drop\s+database|create\s+database|truncate\s+public|information_schema\.user_mappings)\b/i;

export function classifyAndValidateSql(sql: string, allowWrite: boolean): {
  cleaned: string;
  isReadOnly: boolean;
  commandHint: string;
} {
  const cleaned = String(sql || '').trim().replace(/;+\s*$/, '');
  if (!cleaned) {
    throw new Error('SQL query cannot be empty.');
  }

  const unquoted = stripSqlQuotedLiterals(cleaned);
  if (/--|\*\/|\/\*/.test(unquoted)) {
    throw new Error('SQL comments (-- or /* */) are not permitted in the safe query runner.');
  }
  if (unquoted.includes(';')) {
    throw new Error('Stacked SQL statements (multiple semicolon-separated queries) are blocked for security.');
  }
  if (FORBIDDEN_SQL_RE.test(unquoted)) {
    throw new Error('Query contains restricted administrative or filesystem keywords.');
  }

  const firstWord = (cleaned.match(/^([a-zA-Z_]+)/)?.[1] || 'QUERY').toUpperCase();
  const isReadKeyword = firstWord === 'SELECT' || firstWord === 'SHOW' || firstWord === 'VALUES';
  const isSafeWithRead =
    firstWord === 'WITH' &&
    !/\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|TRUNCATE|MERGE)\b/i.test(unquoted);
  const isSafeExplain =
    firstWord === 'EXPLAIN' &&
    !/\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|TRUNCATE|MERGE)\b/i.test(unquoted);

  const isReadOnly = isReadKeyword || isSafeWithRead || isSafeExplain;
  if (!isReadOnly && !allowWrite) {
    throw new Error(`Write scope required to execute ${firstWord}.`);
  }

  return { cleaned, isReadOnly, commandHint: firstWord };
}

export async function verifyPostgresConnectionWithQuery(
  connectionUri: string,
  options?: { timeoutMs?: number }
): Promise<{
  ok: boolean;
  databaseName?: string;
  serverVersion?: string;
  latencyMs: number;
  error?: string;
}> {
  const started = Date.now();
  const timeoutMs = Math.max(1000, Math.min(options?.timeoutMs ?? 6000, 15_000));
  const pool = instantiatePool(connectionUri, timeoutMs);
  let client: PgClientLike | null = null;
  try {
    client = await pool.connect();
    const res = await client.query(
      'SELECT current_database() AS database_name, version() AS server_version, 1 AS ok'
    );
    const row = res.rows?.[0] || {};
    return {
      ok: Number(row.ok ?? 1) === 1,
      databaseName: typeof row.database_name === 'string' ? row.database_name : undefined,
      serverVersion: typeof row.server_version === 'string' ? row.server_version.slice(0, 120) : undefined,
      latencyMs: Math.max(1, Date.now() - started),
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.max(1, Date.now() - started),
      error: err instanceof Error ? err.message.slice(0, 220) : 'PostgreSQL query verification failed.',
    };
  } finally {
    if (client) {
      try {
        client.release();
      } catch {
        // ignore release errors
      }
    }
    await pool.end().catch(() => undefined);
  }
}

function mapPgDataTypeToUiType(pgType: string): ServerDatabaseTableColumn['type'] {
  const t = String(pgType || 'text').toLowerCase();
  if (t.includes('int') || t === 'serial' || t === 'bigserial') return 'integer';
  if (t.includes('num') || t.includes('dec') || t.includes('float') || t.includes('double') || t === 'real') {
    return 'numeric';
  }
  if (t.includes('bool')) return 'boolean';
  if (t.includes('json')) return 'jsonb';
  if (t.includes('time') || t.includes('date')) return 'timestamptz';
  return 'text';
}

function mapUiTypeToPgType(uiType: ServerDatabaseTableColumn['type']): string {
  switch (uiType) {
    case 'integer':
      return 'BIGINT';
    case 'numeric':
      return 'NUMERIC';
    case 'boolean':
      return 'BOOLEAN';
    case 'jsonb':
      return 'JSONB';
    case 'timestamptz':
      return 'TIMESTAMPTZ';
    default:
      return 'TEXT';
  }
}

export async function introspectPostgresTables(
  project: ServerDatabaseProject,
  decryptSecret: (cipher: string) => string | null
): Promise<
  Array<{
    tableName: string;
    columns: ServerDatabaseTableColumn[];
    rowCount: number;
  }>
> {
  const pool = getOrCreateProjectPool(project, decryptSecret);
  const colsRes = await pool.query(
    `SELECT c.table_name, c.column_name, c.data_type, c.is_nullable
       FROM information_schema.columns c
       JOIN information_schema.tables t
         ON t.table_schema = c.table_schema AND t.table_name = c.table_name
      WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
      ORDER BY c.table_name ASC, c.ordinal_position ASC`
  );

  const grouped = new Map<string, ServerDatabaseTableColumn[]>();
  for (const row of colsRes.rows || []) {
    const tbl = String(row.table_name || '').toLowerCase();
    const col = String(row.column_name || '').toLowerCase();
    if (!tbl || !col) continue;
    const cols = grouped.get(tbl) || [];
    cols.push({
      name: col,
      type: mapPgDataTypeToUiType(String(row.data_type || 'text')),
      nullable: String(row.is_nullable || 'YES').toUpperCase() !== 'NO',
      primaryKey: col === 'id',
    });
    grouped.set(tbl, cols);
  }

  const out: Array<{ tableName: string; columns: ServerDatabaseTableColumn[]; rowCount: number }> = [];
  for (const [tableName, columns] of grouped.entries()) {
    let rowCount = 0;
    try {
      const cntRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM ${quoteIdent(tableName, 'table name')}`);
      rowCount = Number(cntRes.rows?.[0]?.cnt ?? 0);
    } catch {
      rowCount = 0;
    }
    out.push({ tableName, columns, rowCount });
  }
  return out;
}

export async function createPostgresTableOnServer(params: {
  project: ServerDatabaseProject;
  tableName: string;
  columns: ServerDatabaseTableColumn[];
  decryptSecret: (cipher: string) => string | null;
}): Promise<ServerDatabaseTableColumn[]> {
  const pool = getOrCreateProjectPool(params.project, params.decryptSecret);
  const tableIdent = quoteIdent(params.tableName.toLowerCase(), 'table name');

  const normalizedCols: ServerDatabaseTableColumn[] = [];
  const seen = new Set<string>();
  for (const raw of params.columns || []) {
    const colName = assertSafeIdentifier(raw.name, 'column name').toLowerCase();
    if (seen.has(colName)) continue;
    seen.add(colName);
    const colType = VALID_COLUMN_TYPES.has(raw.type) ? raw.type : 'text';
    normalizedCols.push({
      name: colName,
      type: colType,
      nullable: raw.nullable !== false,
      primaryKey: Boolean(raw.primaryKey),
    });
  }
  if (!seen.has('id')) {
    normalizedCols.unshift({ name: 'id', type: 'text', nullable: false, primaryKey: true });
  }

  const colDefs = normalizedCols
    .map((c) => {
      const pgType = mapUiTypeToPgType(c.type);
      const pk = c.primaryKey ? ' PRIMARY KEY' : '';
      const nn = c.nullable === false && !c.primaryKey ? ' NOT NULL' : '';
      return `${quoteIdent(c.name, 'column name')} ${pgType}${pk}${nn}`;
    })
    .join(', ');

  await pool.query(`CREATE TABLE ${tableIdent} (${colDefs})`);
  return normalizedCols;
}

export async function executePostgresSqlOnServer(params: {
  project: ServerDatabaseProject;
  sql: string;
  allowWrite: boolean;
  decryptSecret: (cipher: string) => string | null;
}): Promise<{
  command: string;
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  fields: string[];
  durationMs: number;
}> {
  const started = Date.now();
  const { cleaned, isReadOnly, commandHint } = classifyAndValidateSql(params.sql, params.allowWrite);
  const pool = getOrCreateProjectPool(params.project, params.decryptSecret);
  const client = await pool.connect();

  try {
    if (isReadOnly) {
      await client.query('BEGIN TRANSACTION READ ONLY');
    }
    const res = await client.query(cleaned);
    if (isReadOnly) {
      await client.query('COMMIT');
    }
    const rows = Array.isArray(res.rows) ? res.rows.slice(0, 1000) : [];
    const rowCount = typeof res.rowCount === 'number' ? res.rowCount : rows.length;
    const fields = Array.isArray(res.fields) ? res.fields.map((f) => f.name) : [];
    return {
      command: (res.command || commandHint).toUpperCase(),
      rows,
      rowCount,
      fields,
      durationMs: Math.max(1, Date.now() - started),
    };
  } catch (err) {
    if (isReadOnly) {
      await client.query('ROLLBACK').catch(() => undefined);
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function exportPostgresProjectTables(
  project: ServerDatabaseProject,
  decryptSecret: (cipher: string) => string | null
): Promise<
  Array<{
    tableName: string;
    columns: ServerDatabaseTableColumn[];
    rows: Array<Record<string, unknown>>;
  }>
> {
  const pool = getOrCreateProjectPool(project, decryptSecret);
  const tables = await introspectPostgresTables(project, decryptSecret);
  const out: Array<{
    tableName: string;
    columns: ServerDatabaseTableColumn[];
    rows: Array<Record<string, unknown>>;
  }> = [];
  for (const t of tables) {
    const res = await pool.query(`SELECT * FROM ${quoteIdent(t.tableName, 'table name')} LIMIT 5000`);
    out.push({
      tableName: t.tableName,
      columns: t.columns,
      rows: Array.isArray(res.rows) ? res.rows : [],
    });
  }
  return out;
}

export async function importPostgresProjectTables(params: {
  project: ServerDatabaseProject;
  tables: Array<{
    tableName: string;
    columns?: ServerDatabaseTableColumn[];
    rows?: Array<Record<string, unknown>>;
  }>;
  decryptSecret: (cipher: string) => string | null;
}): Promise<{ importedTables: number; importedRows: number }> {
  const pool = getOrCreateProjectPool(params.project, params.decryptSecret);
  const client = await pool.connect();
  let importedTables = 0;
  let importedRows = 0;

  try {
    await client.query('BEGIN');
    for (const t of params.tables) {
      const tableName = assertSafeIdentifier(t.tableName, 'table name').toLowerCase();
      const colsInput =
        Array.isArray(t.columns) && t.columns.length > 0
          ? t.columns
          : [{ name: 'id', type: 'text' as const, nullable: false, primaryKey: true }];
      const normalizedCols: ServerDatabaseTableColumn[] = [];
      const seen = new Set<string>();
      for (const c of colsInput) {
        const cn = assertSafeIdentifier(c.name, 'column name').toLowerCase();
        if (seen.has(cn)) continue;
        seen.add(cn);
        normalizedCols.push({
          name: cn,
          type: VALID_COLUMN_TYPES.has(c.type) ? c.type : 'text',
          nullable: c.nullable !== false,
          primaryKey: Boolean(c.primaryKey),
        });
      }
      if (!seen.has('id')) {
        normalizedCols.unshift({ name: 'id', type: 'text', nullable: false, primaryKey: true });
      }
      const colDefs = normalizedCols
        .map(
          (c) =>
            `${quoteIdent(c.name, 'column name')} ${mapUiTypeToPgType(c.type)}${c.primaryKey ? ' PRIMARY KEY' : ''}`
        )
        .join(', ');
      const tableIdent = quoteIdent(tableName, 'table name');
      await client.query(`CREATE TABLE IF NOT EXISTS ${tableIdent} (${colDefs})`);
      await client.query(`TRUNCATE TABLE ${tableIdent}`);

      const rows = Array.isArray(t.rows) ? t.rows.slice(0, 5000) : [];
      for (const row of rows) {
        const entries = Object.entries(row).filter(([k]) => VALID_IDENTIFIER_RE.test(k));
        if (entries.length === 0) continue;
        const colList = entries.map(([k]) => quoteIdent(k.toLowerCase(), 'column name')).join(', ');
        const placeholders = entries.map((_, idx) => `$${idx + 1}`).join(', ');
        const values = entries.map(([, v]) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v));
        await client.query(`INSERT INTO ${tableIdent} (${colList}) VALUES (${placeholders})`, values);
        importedRows += 1;
      }
      importedTables += 1;
    }
    await client.query('COMMIT');
    return { importedTables, importedRows };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function queryPostgresProjectSizeBytes(
  project: ServerDatabaseProject,
  decryptSecret: (cipher: string) => string | null
): Promise<number | null> {
  try {
    const pool = getOrCreateProjectPool(project, decryptSecret);
    const res = await pool.query('SELECT pg_database_size(current_database())::bigint AS bytes');
    const val = Number(res.rows?.[0]?.bytes);
    return Number.isFinite(val) ? val : null;
  } catch {
    return null;
  }
}
