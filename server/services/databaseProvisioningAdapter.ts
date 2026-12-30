import crypto from 'node:crypto';
import { verifyPostgresConnectionWithQuery } from './postgresProjectExecutor.ts';

/**
 * VARKYRO EMAIL — Real PostgreSQL Provisioning Provider Adapter
 *
 * Addresses audit findings C-01 and H-01:
 * - Supports genuine PostgreSQL provisioning via pluggable provider APIs:
 *   1. Neon Serverless Postgres REST API (`NEON_API_KEY`)
 *   2. Supabase Management API (`SUPABASE_MANAGEMENT_TOKEN` + `SUPABASE_ORG_ID`)
 *   3. Verified external PostgreSQL endpoint (`VARKYRO_MANAGED_PG_PROVISION_URL`)
 * - NEVER fakes an `active` PostgreSQL database with a synthetic host like
 *   `db.<slug>.varkyro.internal` in production.
 * - Fails closed with HTTP 503-friendly configuration error when no real
 *   provider credentials are supplied in production (`NODE_ENV=production` or
 *   `REQUIRE_SUPABASE=true`).
 */

export type ProvisioningProviderId =
  | 'neon'
  | 'supabase_management'
  | 'external_postgres'
  | 'unconfigured_sandbox';

export interface ProvisionedPgResult {
  ok: boolean;
  provider: ProvisioningProviderId;
  status: 'active' | 'provisioning' | 'failed';
  connectionHost: string;
  connectionPort: number;
  databaseName: string;
  encryptedConnectionUri?: string;
  externalProjectRef?: string;
  verified: boolean;
  error?: string;
  detail?: string;
}

export function getActiveProvisioningProvider(): {
  provider: ProvisioningProviderId | null;
  configured: boolean;
  available: string[];
} {
  const available: string[] = [];
  if (process.env.NEON_API_KEY?.trim()) available.push('neon');
  if (process.env.SUPABASE_MANAGEMENT_TOKEN?.trim() && process.env.SUPABASE_ORG_ID?.trim()) {
    available.push('supabase_management');
  }
  if (process.env.VARKYRO_MANAGED_PG_PROVISION_URL?.trim()) {
    available.push('external_postgres');
  }
  return {
    provider: (available[0] as ProvisioningProviderId) || null,
    configured: available.length > 0,
    available,
  };
}

async function provisionViaNeon(params: {
  name: string;
  region: string;
  databaseName: string;
  encrypt: (plain: string) => string;
}): Promise<ProvisionedPgResult> {
  const apiKey = process.env.NEON_API_KEY!.trim();
  const neonRegion = params.region.startsWith('aws-') ? params.region : `aws-${params.region}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch('https://console.neon.tech/api/v2/projects', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        project: {
          name: `varkyro-${params.name.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40)}`,
          region_id: neonRegion,
          pg_version: 16,
          branch: { database_name: params.databaseName },
        },
      }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as {
      project?: { id?: string };
      connection_uris?: Array<{ connection_uri?: string; connection_parameters?: { host?: string; port?: number; database?: string } }>;
      message?: string;
    };
    if (!res.ok || !body.project?.id) {
      return {
        ok: false,
        provider: 'neon',
        status: 'failed',
        connectionHost: '',
        connectionPort: 5432,
        databaseName: params.databaseName,
        verified: false,
        error: body.message || `Neon API rejected provisioning (HTTP ${res.status}).`,
      };
    }
    const conn = body.connection_uris?.[0];
    const uri = conn?.connection_uri || '';
    const host = conn?.connection_parameters?.host || (uri ? new URL(uri).hostname : '');
    const port = Number(conn?.connection_parameters?.port || (uri ? Number(new URL(uri).port) || 5432 : 5432));
    const dbName = conn?.connection_parameters?.database || params.databaseName;
    const pgCheck = uri ? await verifyPostgresConnectionWithQuery(uri, { timeoutMs: 5000 }) : { ok: false };
    const verified = pgCheck.ok;
    return {
      ok: true,
      provider: 'neon',
      status: verified ? 'active' : 'provisioning',
      connectionHost: host,
      connectionPort: port,
      databaseName: dbName,
      encryptedConnectionUri: uri ? params.encrypt(uri) : undefined,
      externalProjectRef: body.project.id,
      verified,
      detail: verified
        ? 'Provisioned via Neon API and authenticated PostgreSQL SELECT query succeeded.'
        : 'Provisioned via Neon API; awaiting PostgreSQL readiness verification.',
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'neon',
      status: 'failed',
      connectionHost: '',
      connectionPort: 5432,
      databaseName: params.databaseName,
      verified: false,
      error: err instanceof Error ? err.message.slice(0, 180) : 'Neon provisioning failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function provisionViaSupabaseManagement(params: {
  name: string;
  region: string;
  databaseName: string;
  encrypt: (plain: string) => string;
}): Promise<ProvisionedPgResult> {
  const token = process.env.SUPABASE_MANAGEMENT_TOKEN!.trim();
  const orgId = process.env.SUPABASE_ORG_ID!.trim();
  const dbPass = crypto.randomBytes(24).toString('base64url');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch('https://api.supabase.com/v1/projects', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        name: `varkyro-${params.name.slice(0, 40)}`,
        organization_id: orgId,
        db_pass: dbPass,
        region: params.region || 'ap-south-1',
        plan: 'free',
      }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; ref?: string; message?: string };
    const ref = body.ref || body.id;
    if (!res.ok || !ref) {
      return {
        ok: false,
        provider: 'supabase_management',
        status: 'failed',
        connectionHost: '',
        connectionPort: 5432,
        databaseName: params.databaseName,
        verified: false,
        error: body.message || `Supabase Management API rejected provisioning (HTTP ${res.status}).`,
      };
    }
    const host = `db.${ref}.supabase.co`;
    const uri = `postgresql://postgres:${encodeURIComponent(dbPass)}@${host}:5432/postgres`;
    return {
      ok: true,
      provider: 'supabase_management',
      status: 'provisioning', // Supabase PG instances boot asynchronously; stays provisioning until verified
      connectionHost: host,
      connectionPort: 5432,
      databaseName: 'postgres',
      encryptedConnectionUri: params.encrypt(uri),
      externalProjectRef: ref,
      verified: false,
      detail: 'Provisioning initiated via Supabase Management API; run connectivity verification once ready.',
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'supabase_management',
      status: 'failed',
      connectionHost: '',
      connectionPort: 5432,
      databaseName: params.databaseName,
      verified: false,
      error: err instanceof Error ? err.message.slice(0, 180) : 'Supabase Management provisioning failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function provisionRealPostgresProject(params: {
  name: string;
  slug: string;
  region: string;
  databaseName: string;
  encryptSecret: (plain: string) => string;
}): Promise<ProvisionedPgResult> {
  if (process.env.NEON_API_KEY?.trim()) {
    return provisionViaNeon({
      name: params.name,
      region: params.region,
      databaseName: params.databaseName,
      encrypt: params.encryptSecret,
    });
  }
  if (process.env.SUPABASE_MANAGEMENT_TOKEN?.trim() && process.env.SUPABASE_ORG_ID?.trim()) {
    return provisionViaSupabaseManagement({
      name: params.name,
      region: params.region,
      databaseName: params.databaseName,
      encrypt: params.encryptSecret,
    });
  }
  const externalUrl = process.env.VARKYRO_MANAGED_PG_PROVISION_URL?.trim();
  if (externalUrl) {
    try {
      const parsed = new URL(externalUrl);
      const port = Number(parsed.port || 5432);
      const pgCheck = await verifyPostgresConnectionWithQuery(externalUrl, { timeoutMs: 5000 });
      if (!pgCheck.ok) {
        return {
          ok: false,
          provider: 'external_postgres',
          status: 'failed',
          connectionHost: parsed.hostname,
          connectionPort: port,
          databaseName: params.databaseName,
          verified: false,
          error:
            pgCheck.error ||
            'Could not verify PostgreSQL connectivity and authentication to configured external PostgreSQL host.',
        };
      }
      return {
        ok: true,
        provider: 'external_postgres',
        status: 'active',
        connectionHost: parsed.hostname,
        connectionPort: port,
        databaseName: pgCheck.databaseName || parsed.pathname.replace(/^\//, '') || params.databaseName,
        encryptedConnectionUri: params.encryptSecret(externalUrl),
        verified: true,
        detail: `External PostgreSQL authenticated query verified (${pgCheck.latencyMs}ms).`,
      };
    } catch {
      return {
        ok: false,
        provider: 'external_postgres',
        status: 'failed',
        connectionHost: '',
        connectionPort: 5432,
        databaseName: params.databaseName,
        verified: false,
        error: 'Invalid VARKYRO_MANAGED_PG_PROVISION_URL format.',
      };
    }
  }

  return {
    ok: false,
    provider: 'unconfigured_sandbox',
    status: 'failed',
    connectionHost: '',
    connectionPort: 5432,
    databaseName: params.databaseName,
    verified: false,
    error:
      'No real PostgreSQL provisioning provider is configured. Set NEON_API_KEY, SUPABASE_MANAGEMENT_TOKEN + SUPABASE_ORG_ID, or VARKYRO_MANAGED_PG_PROVISION_URL.',
  };
}
