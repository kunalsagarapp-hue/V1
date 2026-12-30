import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const IP_STATE_FILE =
  process.env.VARKYRO_IP_POOL_FILE || path.resolve(__dirname, '..', '..', 'data', 'ip-pools.json');

export interface DedicatedIpPool {
  id: string;
  ownerId: string;
  name: string;
  region: string;
  poolType: 'shared' | 'dedicated' | 'warmup';
  isolationLevel: 'tenant' | 'shared';
  paused: boolean;
  pauseReason?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface DedicatedIpRecord {
  id: string;
  poolId: string;
  ownerId: string;
  ipAddress: string;
  ptrHostname?: string;
  region: string;
  provider: string;
  status: 'provisioning' | 'warming' | 'active' | 'paused' | 'retired';
  warmupEnabled: boolean;
  warmupDay: number;
  dailyLimit: number;
  sentToday: number;
  bounceRatePct: number;
  complaintRatePct: number;
  lastResetDate: string;
  createdAtIso: string;
  updatedAtIso: string;
}

interface IpPoolState {
  pools: DedicatedIpPool[];
  ips: DedicatedIpRecord[];
}

export const WARMUP_DAILY_SCHEDULE: readonly number[] = [
  50, 100, 200, 400, 800, 1_500, 2_500, 4_000, 6_500, 10_000, 15_000, 22_000, 35_000, 50_000,
] as const;

export const AUTO_PAUSE_BOUNCE_THRESHOLD_PCT = 2.0;
export const AUTO_PAUSE_COMPLAINT_THRESHOLD_PCT = 0.1;

function loadState(): IpPoolState {
  try {
    if (fs.existsSync(IP_STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(IP_STATE_FILE, 'utf8')) as Partial<IpPoolState>;
      return {
        pools: Array.isArray(parsed.pools) ? parsed.pools : [],
        ips: Array.isArray(parsed.ips) ? parsed.ips : [],
      };
    }
  } catch {
    // ignore corrupt/missing optional file
  }
  return { pools: [], ips: [] };
}

let state: IpPoolState = loadState();

function persist(): void {
  try {
    fs.mkdirSync(path.dirname(IP_STATE_FILE), { recursive: true });
    const tmp = `${IP_STATE_FILE}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, IP_STATE_FILE);
  } catch {
    // ignore disk errors in read-only environments
  }
}

export function getWarmupDailyCapForDay(day: number): number {
  const idx = Math.max(0, Math.min(WARMUP_DAILY_SCHEDULE.length - 1, Math.floor(day) - 1));
  return WARMUP_DAILY_SCHEDULE[idx];
}

export function createIpPool(input: {
  ownerId: string;
  name: string;
  region?: string;
  poolType?: 'shared' | 'dedicated' | 'warmup';
  isolationLevel?: 'tenant' | 'shared';
}): DedicatedIpPool {
  const nowIso = new Date().toISOString();
  const pool: DedicatedIpPool = {
    id: `ipp_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: input.ownerId,
    name: input.name.trim().slice(0, 80),
    region: (input.region || 'us-east-1').trim().toLowerCase(),
    poolType: input.poolType || 'dedicated',
    isolationLevel: input.isolationLevel || 'tenant',
    paused: false,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
  state.pools.push(pool);
  persist();
  return pool;
}

export function registerDedicatedIp(input: {
  ownerId: string;
  poolId: string;
  ipAddress: string;
  ptrHostname?: string;
  region?: string;
  provider?: string;
  warmupEnabled?: boolean;
}): { ok: boolean; ip?: DedicatedIpRecord; error?: string } {
  const pool = state.pools.find((p) => p.id === input.poolId && p.ownerId === input.ownerId);
  if (!pool) return { ok: false, error: 'IP pool not found for workspace.' };

  const cleanIp = input.ipAddress.trim();
  const validIpv4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(cleanIp);
  const validIpv6 = cleanIp.includes(':') && /^[0-9a-fA-F:]+$/.test(cleanIp);
  if (!validIpv4 && !validIpv6) {
    return { ok: false, error: 'Invalid IPv4/IPv6 address format.' };
  }

  const nowIso = new Date().toISOString();
  const warmupEnabled = input.warmupEnabled !== false;
  const record: DedicatedIpRecord = {
    id: `dip_${crypto.randomUUID().slice(0, 12)}`,
    poolId: pool.id,
    ownerId: input.ownerId,
    ipAddress: cleanIp,
    ptrHostname: input.ptrHostname?.trim(),
    region: (input.region || pool.region).trim().toLowerCase(),
    provider: input.provider?.trim().toLowerCase() || 'smtp',
    status: warmupEnabled ? 'warming' : 'active',
    warmupEnabled,
    warmupDay: 1,
    dailyLimit: warmupEnabled ? getWarmupDailyCapForDay(1) : 500_000,
    sentToday: 0,
    bounceRatePct: 0,
    complaintRatePct: 0,
    lastResetDate: nowIso.slice(0, 10),
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
  state.ips.push(record);
  persist();
  return { ok: true, ip: record };
}

export function listIpPoolsForOwner(ownerId: string) {
  const pools = state.pools.filter((p) => p.ownerId === ownerId);
  const ips = state.ips.filter((i) => i.ownerId === ownerId);
  return {
    pools,
    ips,
    warmupThresholds: {
      autoPauseBouncePct: AUTO_PAUSE_BOUNCE_THRESHOLD_PCT,
      autoPauseComplaintPct: AUTO_PAUSE_COMPLAINT_THRESHOLD_PCT,
      scheduleDays: WARMUP_DAILY_SCHEDULE.length,
    },
  };
}

export function checkAndReserveIpQuota(ipId: string, ownerId: string): {
  allowed: boolean;
  reason?: string;
  remainingToday?: number;
} {
  const rec = state.ips.find((i) => i.id === ipId && i.ownerId === ownerId);
  if (!rec) return { allowed: false, reason: 'Dedicated IP not found.' };
  const pool = state.pools.find((p) => p.id === rec.poolId);
  if (pool?.paused) {
    return { allowed: false, reason: `IP pool paused: ${pool.pauseReason || 'manual pause'}` };
  }
  if (rec.status === 'paused' || rec.status === 'retired') {
    return { allowed: false, reason: `Dedicated IP is ${rec.status}.` };
  }

  const today = new Date().toISOString().slice(0, 10);
  if (rec.lastResetDate !== today) {
    rec.lastResetDate = today;
    rec.sentToday = 0;
    if (rec.warmupEnabled && rec.status === 'warming') {
      rec.warmupDay += 1;
      rec.dailyLimit = getWarmupDailyCapForDay(rec.warmupDay);
      if (rec.warmupDay >= WARMUP_DAILY_SCHEDULE.length) {
        rec.status = 'active';
      }
    }
  }

  if (rec.sentToday >= rec.dailyLimit) {
    return {
      allowed: false,
      reason: `Warm-up daily limit reached (${rec.sentToday}/${rec.dailyLimit}) for day ${rec.warmupDay}.`,
      remainingToday: 0,
    };
  }

  rec.sentToday += 1;
  rec.updatedAtIso = new Date().toISOString();
  persist();
  return { allowed: true, remainingToday: Math.max(0, rec.dailyLimit - rec.sentToday) };
}

export function recordIpReputationFeedback(input: {
  ipId: string;
  ownerId: string;
  bounceRatePct: number;
  complaintRatePct: number;
}): { ok: boolean; autoPaused: boolean; ip?: DedicatedIpRecord } {
  const rec = state.ips.find((i) => i.id === input.ipId && i.ownerId === input.ownerId);
  if (!rec) return { ok: false, autoPaused: false };

  rec.bounceRatePct = Math.max(0, Number(input.bounceRatePct.toFixed(2)));
  rec.complaintRatePct = Math.max(0, Number(input.complaintRatePct.toFixed(3)));
  let autoPaused = false;
  if (
    rec.bounceRatePct >= AUTO_PAUSE_BOUNCE_THRESHOLD_PCT ||
    rec.complaintRatePct >= AUTO_PAUSE_COMPLAINT_THRESHOLD_PCT
  ) {
    rec.status = 'paused';
    autoPaused = true;
    const pool = state.pools.find((p) => p.id === rec.poolId);
    if (pool) {
      pool.paused = true;
      pool.pauseReason = `Auto-paused: bounce=${rec.bounceRatePct}%, complaint=${rec.complaintRatePct}%`;
      pool.updatedAtIso = new Date().toISOString();
    }
  }
  rec.updatedAtIso = new Date().toISOString();
  persist();
  return { ok: true, autoPaused, ip: rec };
}

export function setIpPoolPaused(poolId: string, ownerId: string, paused: boolean, reason?: string): DedicatedIpPool | null {
  const pool = state.pools.find((p) => p.id === poolId && p.ownerId === ownerId);
  if (!pool) return null;
  pool.paused = paused;
  pool.pauseReason = paused ? reason || 'Paused by operator' : undefined;
  pool.updatedAtIso = new Date().toISOString();
  for (const ip of state.ips) {
    if (ip.poolId === pool.id && ip.ownerId === ownerId && ip.status !== 'retired') {
      ip.status = paused ? 'paused' : ip.warmupEnabled && ip.warmupDay < WARMUP_DAILY_SCHEDULE.length ? 'warming' : 'active';
      ip.updatedAtIso = new Date().toISOString();
    }
  }
  persist();
  return pool;
}

export function resetIpPoolsForTest(): void {
  state = { pools: [], ips: [] };
}
