import crypto from 'node:crypto';
import type { PoolConfig } from 'pg';
import type { PgClientLike, PgPoolFactory, PgPoolLike } from '../../server/services/postgresProjectExecutor.ts';

interface TestTableState {
  columns: Array<{ name: string; dataType: string; nullable: boolean; primaryKey: boolean }>;
  rows: Array<Record<string, unknown>>;
}

function splitTopLevel(input: string): string[] {
  const parts: string[] = [];
  let cur = '';
  let inSingle = false;
  let depth = 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === "'" && input[i - 1] !== '\\') inSingle = !inSingle;
    if (!inSingle) {
      if (ch === '(') depth += 1;
      else if (ch === ')' && depth > 0) depth -= 1;
      else if (ch === ',' && depth === 0) {
        parts.push(cur.trim());
        cur = '';
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function stripQuotes(ident: string): string {
  return ident.trim().replace(/^["`]|["`]$/g, '').toLowerCase();
}

function parseSqlLiteral(token: string): unknown {
  const t = token.trim();
  if (/^NULL$/i.test(t)) return null;
  if (/^TRUE$/i.test(t)) return true;
  if (/^FALSE$/i.test(t)) return false;
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (t.startsWith("'") && t.endsWith("'")) {
    return t.slice(1, -1).replace(/''/g, "'");
  }
  return t;
}

/**
 * Test-only in-process `PgPoolLike` harness for testing `postgresProjectExecutor`
 * and HTTP Database Cloud routes without an external PostgreSQL daemon.
 */
export function createTestPgPoolFactory(): PgPoolFactory {
  const databases = new Map<string, Map<string, TestTableState>>();

  const getDbTables = (dbName: string): Map<string, TestTableState> => {
    let tables = databases.get(dbName);
    if (!tables) {
      tables = new Map<string, TestTableState>();
      databases.set(dbName, tables);
    }
    return tables;
  };

  return (connectionUri: string, _config: PoolConfig): PgPoolLike => {
    let dbName = 'postgres';
    try {
      const u = new URL(connectionUri);
      dbName = u.pathname.replace(/^\//, '') || 'postgres';
    } catch {
      dbName = 'postgres';
    }

    const executeQuery = async (
      text: string,
      values: unknown[] = [],
      state: { readOnly: boolean; inTx: boolean }
    ) => {
      const sql = String(text || '').trim().replace(/;+\s*$/, '');
      const upper = sql.toUpperCase();
      const tables = getDbTables(dbName);

      if (upper === 'BEGIN TRANSACTION READ ONLY') {
        state.inTx = true;
        state.readOnly = true;
        return { command: 'BEGIN', rowCount: 0, rows: [], fields: [] };
      }
      if (upper === 'BEGIN') {
        state.inTx = true;
        state.readOnly = false;
        return { command: 'BEGIN', rowCount: 0, rows: [], fields: [] };
      }
      if (upper === 'COMMIT' || upper === 'ROLLBACK') {
        state.inTx = false;
        state.readOnly = false;
        return { command: upper, rowCount: 0, rows: [], fields: [] };
      }

      if (/current_database\(\)/i.test(sql) && /version\(\)/i.test(sql)) {
        return {
          command: 'SELECT',
          rowCount: 1,
          rows: [{ database_name: dbName, server_version: 'PostgreSQL 16.4 (test)', ok: 1 }],
          fields: [{ name: 'database_name' }, { name: 'server_version' }, { name: 'ok' }],
        };
      }

      if (/pg_database_size/i.test(sql)) {
        let bytes = 4096;
        for (const t of tables.values()) {
          bytes += JSON.stringify(t).length;
        }
        return {
          command: 'SELECT',
          rowCount: 1,
          rows: [{ bytes }],
          fields: [{ name: 'bytes' }],
        };
      }

      if (/information_schema\.columns/i.test(sql)) {
        const rows: Array<Record<string, unknown>> = [];
        for (const [tableName, tbl] of Array.from(tables.entries()).sort(([a], [b]) => a.localeCompare(b))) {
          for (const col of tbl.columns) {
            rows.push({
              table_name: tableName,
              column_name: col.name,
              data_type: col.dataType,
              is_nullable: col.nullable ? 'YES' : 'NO',
            });
          }
        }
        return {
          command: 'SELECT',
          rowCount: rows.length,
          rows,
          fields: [
            { name: 'table_name' },
            { name: 'column_name' },
            { name: 'data_type' },
            { name: 'is_nullable' },
          ],
        };
      }

      const countMatch = sql.match(/^SELECT\s+COUNT\(\*\)(?:::int)?(?:\s+AS\s+([a-zA-Z_][a-zA-Z0-9_]*))?\s+FROM\s+("?[a-zA-Z_][a-zA-Z0-9_]*"?)$/i);
      if (countMatch) {
        const alias = countMatch[1] || 'count';
        const tblName = stripQuotes(countMatch[2]);
        const tbl = tables.get(tblName);
        if (!tbl) throw new Error(`relation "${tblName}" does not exist`);
        return {
          command: 'SELECT',
          rowCount: 1,
          rows: [{ [alias]: tbl.rows.length }],
          fields: [{ name: alias }],
        };
      }

      const createMatch = sql.match(/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?("?[a-zA-Z_][a-zA-Z0-9_]*"?)\s*\(([\s\S]+)\)$/i);
      if (createMatch) {
        if (state.readOnly) throw new Error('cannot execute CREATE TABLE in a read-only transaction');
        const tblName = stripQuotes(createMatch[1]);
        if (!tables.has(tblName) || !/IF\s+NOT\s+EXISTS/i.test(sql)) {
          if (tables.has(tblName)) throw new Error(`relation "${tblName}" already exists`);
          const colSpecs = splitTopLevel(createMatch[2]);
          const cols = colSpecs.map((spec) => {
            const parts = spec.trim().split(/\s+/);
            return {
              name: stripQuotes(parts[0]),
              dataType: (parts[1] || 'text').toLowerCase(),
              nullable: !/NOT\s+NULL/i.test(spec) && !/PRIMARY\s+KEY/i.test(spec),
              primaryKey: /PRIMARY\s+KEY/i.test(spec),
            };
          });
          tables.set(tblName, { columns: cols, rows: [] });
        }
        return { command: 'CREATE', rowCount: 0, rows: [], fields: [] };
      }

      const truncateMatch = sql.match(/^TRUNCATE\s+TABLE\s+("?[a-zA-Z_][a-zA-Z0-9_]*"?)$/i);
      if (truncateMatch) {
        if (state.readOnly) throw new Error('cannot execute TRUNCATE in a read-only transaction');
        const tbl = tables.get(stripQuotes(truncateMatch[1]));
        if (tbl) tbl.rows = [];
        return { command: 'TRUNCATE', rowCount: 0, rows: [], fields: [] };
      }

      const dropMatch = sql.match(/^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?("?[a-zA-Z_][a-zA-Z0-9_]*"?)$/i);
      if (dropMatch) {
        if (state.readOnly) throw new Error('cannot execute DROP TABLE in a read-only transaction');
        tables.delete(stripQuotes(dropMatch[1]));
        return { command: 'DROP', rowCount: 0, rows: [], fields: [] };
      }

      const insertMatch = sql.match(/^INSERT\s+INTO\s+("?[a-zA-Z_][a-zA-Z0-9_]*"?)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/i);
      if (insertMatch) {
        if (state.readOnly) throw new Error('cannot execute INSERT in a read-only transaction');
        const tblName = stripQuotes(insertMatch[1]);
        const tbl = tables.get(tblName);
        if (!tbl) throw new Error(`relation "${tblName}" does not exist`);
        const colNames = splitTopLevel(insertMatch[2]).map(stripQuotes);
        const valTokens = splitTopLevel(insertMatch[3]);
        const row: Record<string, unknown> = { id: `row_${crypto.randomBytes(6).toString('hex')}` };
        colNames.forEach((col, idx) => {
          const tok = valTokens[idx] ?? 'NULL';
          const paramMatch = tok.match(/^\$(\d+)$/);
          row[col] = paramMatch ? values[Number(paramMatch[1]) - 1] : parseSqlLiteral(tok);
        });
        tbl.rows.push(row);
        return { command: 'INSERT', rowCount: 1, rows: [row], fields: Object.keys(row).map((name) => ({ name })) };
      }

      const selectMatch = sql.match(
        /^SELECT\s+(.+?)\s+FROM\s+("?[a-zA-Z_][a-zA-Z0-9_]*"?)(?:\s+WHERE\s+(.+?))?(?:\s+LIMIT\s+(\d+))?$/i
      );
      if (selectMatch) {
        const selectExpr = selectMatch[1].trim();
        const tblName = stripQuotes(selectMatch[2]);
        const whereRaw = selectMatch[3]?.trim();
        const limit = selectMatch[4] ? Number(selectMatch[4]) : undefined;
        const tbl = tables.get(tblName);
        if (!tbl) throw new Error(`relation "${tblName}" does not exist`);

        let matched = [...tbl.rows];
        if (whereRaw) {
          const eqMatch = whereRaw.match(/^("?[a-zA-Z_][a-zA-Z0-9_]*"?)\s*=\s*(.+)$/);
          if (eqMatch) {
            const wCol = stripQuotes(eqMatch[1]);
            const wVal = parseSqlLiteral(eqMatch[2]);
            matched = matched.filter((r) => r[wCol] === wVal);
          }
        }
        if (typeof limit === 'number') {
          matched = matched.slice(0, limit);
        }

        const projected =
          selectExpr === '*'
            ? matched.map((r) => ({ ...r }))
            : matched.map((r) => {
                const obj: Record<string, unknown> = {};
                for (const colRaw of splitTopLevel(selectExpr)) {
                  const col = stripQuotes(colRaw);
                  obj[col] = r[col] ?? null;
                }
                return obj;
              });

        const fields =
          projected.length > 0
            ? Object.keys(projected[0]).map((name) => ({ name }))
            : tbl.columns.map((c) => ({ name: c.name }));
        return { command: 'SELECT', rowCount: projected.length, rows: projected, fields };
      }

      throw new Error(`Unsupported test SQL statement: ${sql}`);
    };

    const pool: PgPoolLike = {
      query: (text, values) => executeQuery(text, values, { readOnly: false, inTx: false }),
      connect: async (): Promise<PgClientLike> => {
        const txState = { readOnly: false, inTx: false };
        return {
          query: (text, values) => executeQuery(text, values, txState),
          release: () => {
            txState.readOnly = false;
            txState.inTx = false;
          },
        };
      },
      end: async () => undefined,
    };
    return pool;
  };
}
