import {
  getSupabaseHealth,
  checkSupabaseConnectivity,
} from '../db/supabaseClient.ts';
import {
  getObjectStorageConfig,
  putObjectToCompatibleStorage,
  getObjectFromCompatibleStorage,
  deleteObjectFromCompatibleStorage,
} from '../inbound/objectStorage.ts';
import {
  countRealtimeConnectionsForOwner,
  invokeEdgeFunction,
} from '../services/databaseCloudService.ts';
import { persistentStore } from '../store.ts';
import { getAllCircuitStatuses } from '../services/failureIsolation.ts';

/**
 * VARKYRO EMAIL — Provider Adapter Registry
 * Decouples business logic from hard-coded hosting/provider endpoints so any
 * module can later move from Render -> Cloudflare R2 / Workers / Dedicated PG
 * without breaking callers or rewriting core modules.
 */

export interface ProviderAdapterStatus {
  adapter: 'postgres' | 'object_storage' | 'edge_runtime' | 'realtime' | 'email_transport' | 'mcp';
  activeProvider: string;
  configured: boolean;
  zeroCostCompatible: boolean;
  freeTierLimitsNote: string;
  status: 'healthy' | 'degraded' | 'local_fallback';
}

export interface ObjectStorageAdapter {
  readonly backend: 's3' | 'r2' | 'local_confined';
  put(key: string, buffer: Buffer, contentType: string): Promise<{ ok: boolean; error?: string }>;
  get(key: string): Promise<{ ok: boolean; buffer?: Buffer; error?: string }>;
  remove(key: string): Promise<{ ok: boolean; error?: string }>;
}

export function getObjectStorageAdapter(): ObjectStorageAdapter {
  const cfg = getObjectStorageConfig();
  return {
    backend: cfg.backend,
    async put(key, buffer, contentType) {
      const res = await putObjectToCompatibleStorage({
        objectKey: key,
        content: buffer,
        contentType,
      });
      return { ok: res.ok, error: res.error };
    },
    async get(key) {
      const buf = await getObjectFromCompatibleStorage({ objectKey: key });
      if (!buf) {
        return { ok: false, error: 'Object not found or storage unavailable.' };
      }
      return { ok: true, buffer: buf };
    },
    async remove(key) {
      const ok = await deleteObjectFromCompatibleStorage({ objectKey: key });
      return { ok, error: ok ? undefined : 'Object delete failed or storage unavailable.' };
    },
  };
}

export interface EdgeExecutionAdapter {
  readonly runtime: 'node_vm_sandbox' | 'cloudflare_worker_remote';
  invoke(params: { ownerId: string; functionId: string; input: unknown }): Promise<{
    result?: unknown;
    status: string;
    durationMs: number;
    errorMessage?: string;
  }>;
}

export function getEdgeExecutionAdapter(): EdgeExecutionAdapter {
  const workerUrl = process.env.CLOUDFLARE_WORKER_URL?.trim();
  if (workerUrl) {
    return {
      runtime: 'cloudflare_worker_remote',
      async invoke(params) {
        const started = Date.now();
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000);
          try {
            const headers: Record<string, string> = { 'Content-Type': 'application/json' };
            if (process.env.CLOUDFLARE_WORKER_SHARED_SECRET?.trim()) {
              headers['X-Varkyro-Edge-Secret'] = process.env.CLOUDFLARE_WORKER_SHARED_SECRET.trim();
            }
            const res = await fetch(workerUrl, {
              method: 'POST',
              headers,
              body: JSON.stringify(params),
              signal: controller.signal,
            });
            const data = await res.json().catch(() => ({}));
            return {
              result: data,
              status: res.ok ? 'ok' : 'error',
              durationMs: Date.now() - started,
              errorMessage: res.ok ? undefined : `Worker returned HTTP ${res.status}`,
            };
          } finally {
            clearTimeout(timer);
          }
        } catch (err) {
          return {
            status: 'error',
            durationMs: Date.now() - started,
            errorMessage: err instanceof Error ? err.message.slice(0, 180) : 'Worker call failed',
          };
        }
      },
    };
  }

  return {
    runtime: 'node_vm_sandbox',
    async invoke(params) {
      const out = invokeEdgeFunction(params);
      return {
        result: out.result,
        status: out.log.status,
        durationMs: out.log.durationMs,
        errorMessage: out.log.errorMessage,
      };
    },
  };
}

export async function getArchitectureProviderReport(): Promise<{
  adapters: ProviderAdapterStatus[];
  circuits: ReturnType<typeof getAllCircuitStatuses>;
  pgHealth: Awaited<ReturnType<typeof checkSupabaseConnectivity>> | ReturnType<typeof getSupabaseHealth>;
  realtimeActiveConnections: number;
  emailProvidersConfigured: string[];
}> {
  const pgHealth = getSupabaseHealth();
  const storageCfg = getObjectStorageConfig();
  const workerConfigured = Boolean(process.env.CLOUDFLARE_WORKER_URL?.trim());
  const emailProvidersConfigured: string[] = [];
  if (process.env.SMTP_HOST?.trim()) emailProvidersConfigured.push('smtp');
  if (process.env.RESEND_API_KEY?.trim()) emailProvidersConfigured.push('resend');
  if (process.env.BREVO_API_KEY?.trim()) emailProvidersConfigured.push('brevo');

  const adapters: ProviderAdapterStatus[] = [
    {
      adapter: 'postgres',
      activeProvider: pgHealth.configured ? 'supabase_postgresql' : 'local_json_fallback',
      configured: pgHealth.configured,
      zeroCostCompatible: true,
      freeTierLimitsNote: 'Supabase PostgreSQL Free tier pauses after inactivity and has 500 MB DB cap; verify pgvector availability before production vector indexing.',
      status: pgHealth.durable ? 'healthy' : pgHealth.configured ? 'degraded' : 'local_fallback',
    },
    {
      adapter: 'object_storage',
      activeProvider: storageCfg.backend,
      configured: storageCfg.configured,
      zeroCostCompatible: true,
      freeTierLimitsNote: 'Cloudflare R2 Free tier (if enabled) offers 10 GB storage and 0 egress. Local fallback disk on Render Free is ephemeral.',
      status: storageCfg.configured ? 'healthy' : 'local_fallback',
    },
    {
      adapter: 'edge_runtime',
      activeProvider: workerConfigured ? 'cloudflare_worker_remote' : 'node_vm_sandbox',
      configured: true,
      zeroCostCompatible: true,
      freeTierLimitsNote: 'Local node:vm sandbox runs zero-cost inside Render. Optional Cloudflare Workers Free tier has strict CPU/request limits.',
      status: 'healthy',
    },
    {
      adapter: 'realtime',
      activeProvider: 'render_sse_gateway',
      configured: true,
      zeroCostCompatible: true,
      freeTierLimitsNote: 'In-process SSE gateway works inside single Render Web Service; multi-instance scale requires Redis/PG LISTEN-NOTIFY pub/sub.',
      status: 'healthy',
    },
    {
      adapter: 'email_transport',
      activeProvider: emailProvidersConfigured.length > 0 ? emailProvidersConfigured.join(',') : 'sandbox_only',
      configured: emailProvidersConfigured.length > 0,
      zeroCostCompatible: true,
      freeTierLimitsNote: 'Supports self-hosted SMTP, Resend, or Brevo via adapter failover. Sandbox mode activates when no credentials are supplied.',
      status: emailProvidersConfigured.length > 0 ? 'healthy' : 'local_fallback',
    },
    {
      adapter: 'mcp',
      activeProvider: 'varkyro_remote_mcp_sdk_oauth21',
      configured: true,
      zeroCostCompatible: true,
      freeTierLimitsNote: 'Official @modelcontextprotocol/sdk Streamable HTTP + OAuth 2.1 PKCE hosted inside Render backend. No paid MCP gateway needed.',
      status: 'healthy',
    },
  ];

  // Count distinct active realtime owners safely
  const uniqueOwners = new Set(persistentStore.realtimeChannels.map((c) => c.ownerId));
  let totalConns = 0;
  for (const uid of uniqueOwners) {
    totalConns += countRealtimeConnectionsForOwner(uid);
  }

  return {
    adapters,
    circuits: getAllCircuitStatuses(),
    pgHealth,
    realtimeActiveConnections: totalConns,
    emailProvidersConfigured,
  };
}
