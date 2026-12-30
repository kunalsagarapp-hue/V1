import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_STORE_FILE =
  process.env.VARKYRO_STORE_FILE || path.resolve(__dirname, '..', '..', 'data', 'varkyro-store.json');

export const DEFAULT_BACKUP_DIR =
  process.env.VARKYRO_BACKUP_DIR || path.resolve(__dirname, '..', '..', 'backups');

export interface BackupEnvelope {
  format: 'varkyro-store-backup-v1';
  createdAtIso: string;
  sourceFile: string;
  redacted: boolean;
  sha256: string;
  recordCounts: Record<string, number>;
  data: Record<string, unknown>;
}

export interface BackupCreateResult {
  backupPath: string;
  sha256: string;
  bytes: number;
  redacted: boolean;
  recordCounts: Record<string, number>;
  createdAtIso: string;
}

export interface BackupVerifyResult {
  ok: boolean;
  backupPath: string;
  sha256?: string;
  computedSha256?: string;
  redacted?: boolean;
  recordCounts?: Record<string, number>;
  createdAtIso?: string;
  error?: string;
}

export interface BackupRestoreResult {
  ok: boolean;
  mode: 'merge' | 'overwrite';
  targetStorePath: string;
  safetyBackupPath?: string;
  sha256: string;
  addedCounts: Record<string, number>;
  preservedExistingCounts: Record<string, number>;
  error?: string;
}

const ARRAY_ID_COLLECTIONS = [
  'storageCatalog',
  'jobQueue',
  'auditLogStore',
  'mmdTimelineStore',
  'billingPaymentsStore',
  'billingInvoicesStore',
  'billingRefundsStore',
  'apiKeys',
  'emailRecords',
  'domains',
  'domainHealthReports',
  'templates',
  'webhooks',
  'webhookEvents',
  'otpChallenges',
  'systemEmailNotifications',
  'whatsappConsents',
  'whatsappMessages',
  'requestLogs',
  'contacts',
  'contactProperties',
  'segments',
  'topics',
  'broadcasts',
  'suppressions',
  'outboxQueue',
] as const;

const STRING_SET_COLLECTIONS = [
  'processedRazorpayWebhooks',
  'processedProviderWebhooks',
] as const;

const RECORD_MAP_COLLECTIONS = [
  'pendingBillingOrders',
  'workspaceSubscriptions',
  'billingProfiles',
  'workspaceSettings',
] as const;

function computePayloadSha256(data: Record<string, unknown>): string {
  return crypto.createHash('sha256').update(JSON.stringify(data), 'utf8').digest('hex');
}

function timingSafeHexEquals(expected: string, actual: string): boolean {
  try {
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(actual, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function countRecords(data: Record<string, unknown>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const key of ARRAY_ID_COLLECTIONS) {
    const val = data[key];
    counts[key] = Array.isArray(val) ? val.length : 0;
  }
  for (const key of STRING_SET_COLLECTIONS) {
    const val = data[key];
    counts[key] = Array.isArray(val) ? val.length : 0;
  }
  for (const key of RECORD_MAP_COLLECTIONS) {
    const val = data[key];
    counts[key] = val && typeof val === 'object' && !Array.isArray(val) ? Object.keys(val).length : 0;
  }
  return counts;
}

function redactSensitiveFields(raw: Record<string, unknown>): Record<string, unknown> {
  const cloned = JSON.parse(JSON.stringify(raw)) as Record<string, unknown>;
  if (Array.isArray(cloned.webhooks)) {
    cloned.webhooks = cloned.webhooks.map((item) => {
      if (item && typeof item === 'object') {
        const rec = { ...(item as Record<string, unknown>) };
        if ('signingSecret' in rec) rec.signingSecret = '[REDACTED]';
        return rec;
      }
      return item;
    });
  }
  if (Array.isArray(cloned.otpChallenges)) {
    cloned.otpChallenges = cloned.otpChallenges.map((item) => {
      if (item && typeof item === 'object') {
        const rec = { ...(item as Record<string, unknown>) };
        if ('codeHash' in rec) rec.codeHash = '[REDACTED]';
        if ('salt' in rec) rec.salt = '[REDACTED]';
        return rec;
      }
      return item;
    });
  }
  return cloned;
}

function writeFileAtomically(targetPath: string, content: string): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, targetPath);
}

function getRecordMergeKey(item: unknown, fallbackIndex: number): string {
  if (item && typeof item === 'object' && !Array.isArray(item)) {
    const rec = item as Record<string, unknown>;
    if (typeof rec.id === 'string' && rec.id) return `id:${rec.id}`;
    if (typeof rec.idempotencyKey === 'string' && rec.idempotencyKey) return `idem:${rec.idempotencyKey}`;
    if (typeof rec.orderId === 'string' && rec.orderId) return `order:${rec.orderId}`;
    if (typeof rec.ownerId === 'string' && typeof rec.phoneE164 === 'string') {
      return `phone:${rec.ownerId}:${rec.phoneE164}`;
    }
  }
  return `hash:${crypto.createHash('sha256').update(JSON.stringify(item ?? fallbackIndex)).digest('hex')}`;
}

export function createBackupSnapshot(options?: {
  storePath?: string;
  backupDir?: string;
  outputPath?: string;
  redactSecrets?: boolean;
}): BackupCreateResult {
  const storePath = options?.storePath || DEFAULT_STORE_FILE;
  if (!fs.existsSync(storePath)) {
    throw new Error(`Store file not found: ${storePath}`);
  }

  const rawText = fs.readFileSync(storePath, 'utf8');
  const parsed = JSON.parse(rawText) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Store file does not contain a valid JSON object.');
  }

  const redact = Boolean(options?.redactSecrets);
  const data = redact ? redactSensitiveFields(parsed) : parsed;
  const sha256 = computePayloadSha256(data);
  const recordCounts = countRecords(data);
  const createdAtIso = new Date().toISOString();

  const envelope: BackupEnvelope = {
    format: 'varkyro-store-backup-v1',
    createdAtIso,
    sourceFile: path.basename(storePath),
    redacted: redact,
    sha256,
    recordCounts,
    data,
  };

  const backupDir = options?.backupDir || DEFAULT_BACKUP_DIR;
  const safeStamp = createdAtIso.replace(/[:.]/g, '-');
  const backupPath =
    options?.outputPath || path.join(backupDir, `varkyro-backup-${safeStamp}.json`);

  const serialized = JSON.stringify(envelope, null, 2);
  writeFileAtomically(backupPath, serialized);
  const bytes = Buffer.byteLength(serialized, 'utf8');

  return {
    backupPath,
    sha256,
    bytes,
    redacted: redact,
    recordCounts,
    createdAtIso,
  };
}

export function verifyBackupSnapshot(backupPath: string): BackupVerifyResult {
  if (!fs.existsSync(backupPath)) {
    return { ok: false, backupPath, error: `Backup file not found: ${backupPath}` };
  }
  try {
    const raw = fs.readFileSync(backupPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<BackupEnvelope>;
    if (
      !parsed ||
      parsed.format !== 'varkyro-store-backup-v1' ||
      typeof parsed.sha256 !== 'string' ||
      !parsed.data ||
      typeof parsed.data !== 'object' ||
      Array.isArray(parsed.data)
    ) {
      return { ok: false, backupPath, error: 'Invalid backup envelope format.' };
    }

    const computedSha256 = computePayloadSha256(parsed.data);
    if (!timingSafeHexEquals(parsed.sha256, computedSha256)) {
      return {
        ok: false,
        backupPath,
        sha256: parsed.sha256,
        computedSha256,
        error: 'Backup SHA-256 checksum mismatch — file may be corrupted or tampered with.',
      };
    }

    return {
      ok: true,
      backupPath,
      sha256: parsed.sha256,
      computedSha256,
      redacted: Boolean(parsed.redacted),
      recordCounts: countRecords(parsed.data),
      createdAtIso: parsed.createdAtIso,
    };
  } catch (err) {
    return {
      ok: false,
      backupPath,
      error: err instanceof Error ? err.message : 'Unable to parse backup snapshot.',
    };
  }
}

export function restoreBackupSafely(
  backupPath: string,
  options?: {
    targetStorePath?: string;
    backupDir?: string;
    mode?: 'merge' | 'overwrite';
    allowRedactedRestore?: boolean;
  }
): BackupRestoreResult {
  const mode = options?.mode || 'merge';
  const targetStorePath = options?.targetStorePath || DEFAULT_STORE_FILE;
  const verification = verifyBackupSnapshot(backupPath);

  if (!verification.ok || !verification.sha256) {
    return {
      ok: false,
      mode,
      targetStorePath,
      sha256: verification.sha256 || '',
      addedCounts: {},
      preservedExistingCounts: {},
      error: verification.error || 'Backup verification failed.',
    };
  }

  const envelope = JSON.parse(fs.readFileSync(backupPath, 'utf8')) as BackupEnvelope;
  if (envelope.redacted && !options?.allowRedactedRestore) {
    return {
      ok: false,
      mode,
      targetStorePath,
      sha256: envelope.sha256,
      addedCounts: {},
      preservedExistingCounts: {},
      error:
        'Refusing to restore a redacted backup without allowRedactedRestore=true (secrets/hashes were stripped).',
    };
  }

  let safetyBackupPath: string | undefined;
  let currentStore: Record<string, unknown> = {};
  if (fs.existsSync(targetStorePath)) {
    const safetyStamp = new Date().toISOString().replace(/[:.]/g, '-');
    const safetyDir = options?.backupDir || DEFAULT_BACKUP_DIR;
    safetyBackupPath = path.join(safetyDir, `pre-restore-safety-${safetyStamp}.json`);
    const existingText = fs.readFileSync(targetStorePath, 'utf8');
    writeFileAtomically(safetyBackupPath, existingText);
    const parsedExisting = JSON.parse(existingText) as unknown;
    if (parsedExisting && typeof parsedExisting === 'object' && !Array.isArray(parsedExisting)) {
      currentStore = parsedExisting as Record<string, unknown>;
    }
  }

  const addedCounts: Record<string, number> = {};
  const preservedExistingCounts: Record<string, number> = {};

  if (mode === 'overwrite') {
    const counts = countRecords(envelope.data);
    writeFileAtomically(targetStorePath, JSON.stringify(envelope.data, null, 2));
    return {
      ok: true,
      mode,
      targetStorePath,
      safetyBackupPath,
      sha256: envelope.sha256,
      addedCounts: counts,
      preservedExistingCounts: {},
    };
  }

  // Non-destructive merge: keep every existing record untouched and insert missing records from backup.
  const merged: Record<string, unknown> = {
    ...envelope.data,
    ...currentStore,
  };

  for (const key of ARRAY_ID_COLLECTIONS) {
    const existingArr = Array.isArray(currentStore[key]) ? (currentStore[key] as unknown[]) : [];
    const backupArr = Array.isArray(envelope.data[key]) ? (envelope.data[key] as unknown[]) : [];
    const seen = new Set(existingArr.map((item, idx) => getRecordMergeKey(item, idx)));
    const nextArr = [...existingArr];
    let added = 0;

    for (let i = 0; i < backupArr.length; i++) {
      const item = backupArr[i];
      const mergeKey = getRecordMergeKey(item, i);
      if (!seen.has(mergeKey)) {
        seen.add(mergeKey);
        nextArr.push(item);
        added += 1;
      }
    }

    merged[key] = nextArr;
    addedCounts[key] = added;
    preservedExistingCounts[key] = existingArr.length;
  }

  for (const key of STRING_SET_COLLECTIONS) {
    const existingArr = Array.isArray(currentStore[key])
      ? (currentStore[key] as string[])
      : [];
    const backupArr = Array.isArray(envelope.data[key])
      ? (envelope.data[key] as string[])
      : [];
    const seen = new Set(existingArr);
    const nextArr = [...existingArr];
    let added = 0;
    for (const val of backupArr) {
      if (!seen.has(val)) {
        seen.add(val);
        nextArr.push(val);
        added += 1;
      }
    }
    merged[key] = nextArr;
    addedCounts[key] = added;
    preservedExistingCounts[key] = existingArr.length;
  }

  for (const key of RECORD_MAP_COLLECTIONS) {
    const existingMap =
      currentStore[key] && typeof currentStore[key] === 'object' && !Array.isArray(currentStore[key])
        ? (currentStore[key] as Record<string, unknown>)
        : {};
    const backupMap =
      envelope.data[key] && typeof envelope.data[key] === 'object' && !Array.isArray(envelope.data[key])
        ? (envelope.data[key] as Record<string, unknown>)
        : {};
    const nextMap: Record<string, unknown> = { ...existingMap };
    let added = 0;
    for (const [k, v] of Object.entries(backupMap)) {
      if (!(k in nextMap)) {
        nextMap[k] = v;
        added += 1;
      }
    }
    merged[key] = nextMap;
    addedCounts[key] = added;
    preservedExistingCounts[key] = Object.keys(existingMap).length;
  }

  writeFileAtomically(targetStorePath, JSON.stringify(merged, null, 2));

  return {
    ok: true,
    mode: 'merge',
    targetStorePath,
    safetyBackupPath,
    sha256: envelope.sha256,
    addedCounts,
    preservedExistingCounts,
  };
}
