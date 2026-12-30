import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ServerAttachmentMeta } from '../store.ts';
import {
  detectHeuristicThreat,
  scanAttachmentContent,
} from './attachmentScanner.ts';
import {
  createSignedObjectGetUrl,
  deleteObjectFromCompatibleStorage,
  getObjectFromCompatibleStorage,
  getObjectStorageConfig,
  putObjectToCompatibleStorage,
} from './objectStorage.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ATTACHMENTS_DIR = path.resolve(__dirname, '..', '..', 'data', 'attachments');

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB per file

const BLOCKED_EXTENSIONS = new Set([
  '.exe',
  '.bat',
  '.cmd',
  '.sh',
  '.scr',
  '.msi',
  '.vbs',
  '.vbe',
  '.js',
  '.jse',
  '.ps1',
  '.dll',
  '.jar',
  '.com',
  '.pif',
  '.hta',
  '.wsf',
  '.reg',
]);

function getAttachmentsBaseDir(): string {
  return path.resolve(process.env.VARKYRO_ATTACHMENTS_DIR || DEFAULT_ATTACHMENTS_DIR);
}

function sanitizeOwnerSegment(ownerId: string): string {
  return (ownerId || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'unknown';
}

function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName || 'attachment.bin');
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return (cleaned || 'attachment.bin').slice(0, 120);
}

function resolveConfinedPath(baseDir: string, relPath: string): string | null {
  const normalizedBase = path.resolve(baseDir);
  const candidate = path.resolve(normalizedBase, relPath);
  if (!candidate.startsWith(normalizedBase + path.sep)) {
    return null;
  }
  return candidate;
}

function detectBinaryThreat(content: Buffer, filename: string): string | undefined {
  const ext = path.extname(filename).toLowerCase();
  if (BLOCKED_EXTENSIONS.has(ext)) {
    return `Quarantined risky file extension (${ext})`;
  }
  if (content.length >= 2 && content[0] === 0x4d && content[1] === 0x5a) {
    return 'Quarantined executable binary signature (PE/MZ)';
  }
  if (
    content.length >= 4 &&
    content[0] === 0x7f &&
    content[1] === 0x45 &&
    content[2] === 0x4c &&
    content[3] === 0x46
  ) {
    return 'Quarantined executable binary signature (ELF)';
  }
  return undefined;
}

export function saveInboundAttachment(input: {
  ownerId: string;
  messageId: string;
  filename: string;
  contentType: string;
  content: Buffer;
}): ServerAttachmentMeta {
  const id = `att_${crypto.randomUUID().slice(0, 12)}`;
  const safeOwner = sanitizeOwnerSegment(input.ownerId);
  const safeFilename = sanitizeFilename(input.filename);
  const sha256 = crypto.createHash('sha256').update(input.content).digest('hex');
  const sizeBytes = input.content.byteLength;

  let scanStatus: ServerAttachmentMeta['scanStatus'] = 'clean';
  let quarantineReason: string | undefined;

  if (sizeBytes > MAX_ATTACHMENT_BYTES) {
    scanStatus = 'quarantined';
    quarantineReason = `Attachment exceeds maximum size limit (${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB)`;
  } else {
    const threat =
      detectHeuristicThreat(input.content, safeFilename, input.contentType || 'application/octet-stream') ||
      detectBinaryThreat(input.content, safeFilename);
    if (threat) {
      scanStatus = 'quarantined';
      quarantineReason = threat;
    }
  }

  const baseDir = getAttachmentsBaseDir();
  const relPath = path.join(safeOwner, `${id}_${safeFilename}`);
  const targetPath = resolveConfinedPath(baseDir, relPath);
  if (!targetPath) {
    throw new Error('Attachment path escapes storage boundary.');
  }

  if (sizeBytes <= MAX_ATTACHMENT_BYTES) {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const actualRelPath = scanStatus === 'quarantined' ? `${relPath}.quarantined` : relPath;
    const actualTarget = resolveConfinedPath(baseDir, actualRelPath);
    if (!actualTarget) {
      throw new Error('Quarantined attachment path escapes storage boundary.');
    }
    fs.writeFileSync(actualTarget, input.content);
    return {
      id,
      ownerId: input.ownerId,
      messageId: input.messageId,
      filename: safeFilename,
      contentType: input.contentType || 'application/octet-stream',
      sizeBytes,
      sha256,
      storageRelPath: actualRelPath,
      scanStatus,
      objectStorageProvider: 'local_confined',
      ...(quarantineReason ? { quarantineReason } : {}),
      createdAtIso: new Date().toISOString(),
    };
  }

  return {
    id,
    ownerId: input.ownerId,
    messageId: input.messageId,
    filename: safeFilename,
    contentType: input.contentType || 'application/octet-stream',
    sizeBytes,
    sha256,
    storageRelPath: '',
    scanStatus,
    quarantineReason,
    objectStorageProvider: 'local_confined',
    createdAtIso: new Date().toISOString(),
  };
}

export function readAttachmentBufferSafely(meta: ServerAttachmentMeta): Buffer | null {
  if (!meta.storageRelPath) return null;
  const baseDir = getAttachmentsBaseDir();
  const targetPath = resolveConfinedPath(baseDir, meta.storageRelPath);
  if (!targetPath || !fs.existsSync(targetPath)) return null;
  return fs.readFileSync(targetPath);
}

export async function readAttachmentBufferSafelyAsync(
  meta: ServerAttachmentMeta
): Promise<Buffer | null> {
  const local = readAttachmentBufferSafely(meta);
  if (local) return local;
  const objectKey =
    meta.objectStorageKey ||
    (meta.storageRelPath ? `attachments/${meta.storageRelPath.replace(/\\/g, '/')}` : '');
  if (!objectKey) return null;
  const remote = await getObjectFromCompatibleStorage({ objectKey }).catch(() => null);
  if (remote && meta.storageRelPath && meta.scanStatus !== 'quarantined') {
    try {
      const baseDir = getAttachmentsBaseDir();
      const targetPath = resolveConfinedPath(baseDir, meta.storageRelPath);
      if (targetPath) {
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, remote);
      }
    } catch {
      // ignore local cache rehydration failure
    }
  }
  return remote;
}

export function getPresignedAttachmentDownloadUrl(
  meta: ServerAttachmentMeta,
  expiresInSeconds = 300
): { url: string; expiresAtIso: string } | null {
  if (meta.scanStatus === 'quarantined') return null;
  const objectKey =
    meta.objectStorageKey ||
    (meta.storageRelPath && meta.objectStorageProvider && meta.objectStorageProvider !== 'local_confined'
      ? `attachments/${meta.storageRelPath.replace(/\\/g, '/')}`
      : '');
  if (!objectKey) return null;
  return createSignedObjectGetUrl({ objectKey, expiresInSeconds });
}

export function deleteAttachmentFileSafely(meta: ServerAttachmentMeta): void {
  if (meta.storageRelPath) {
    const baseDir = getAttachmentsBaseDir();
    const targetPath = resolveConfinedPath(baseDir, meta.storageRelPath);
    if (targetPath && fs.existsSync(targetPath)) {
      try {
        fs.unlinkSync(targetPath);
      } catch {
        // ignore cleanup error
      }
    }
  }
  if (meta.objectStorageKey) {
    void deleteObjectFromCompatibleStorage({ objectKey: meta.objectStorageKey }).catch(() => {});
  }
}

export async function saveInboundAttachmentAsync(input: {
  ownerId: string;
  messageId: string;
  filename: string;
  contentType: string;
  content: Buffer;
  clamavHost?: string;
  clamavPort?: number;
}): Promise<
  ServerAttachmentMeta & {
    scanEngine: string;
    clamavReachable: boolean;
    storageBackend: 's3' | 'r2' | 'local_confined';
  }
> {
  const baseMeta = saveInboundAttachment(input);
  if (input.content.byteLength > MAX_ATTACHMENT_BYTES) {
    return {
      ...baseMeta,
      scanEngine: 'size_limit_guard',
      clamavReachable: false,
      storageBackend: 'local_confined',
    };
  }

  const scan = await scanAttachmentContent({
    content: input.content,
    filename: input.filename,
    contentType: input.contentType || 'application/octet-stream',
    clamavHost: input.clamavHost,
    clamavPort: input.clamavPort,
  });

  if (scan.scanStatus === 'quarantined') {
    baseMeta.scanStatus = 'quarantined';
    baseMeta.quarantineReason = scan.reason;
    if (baseMeta.storageRelPath && !baseMeta.storageRelPath.endsWith('.quarantined')) {
      const baseDir = getAttachmentsBaseDir();
      const currentPath = resolveConfinedPath(baseDir, baseMeta.storageRelPath);
      const qRelPath = `${baseMeta.storageRelPath}.quarantined`;
      const qTargetPath = resolveConfinedPath(baseDir, qRelPath);
      if (currentPath && qTargetPath && fs.existsSync(currentPath)) {
        try {
          fs.renameSync(currentPath, qTargetPath);
          baseMeta.storageRelPath = qRelPath;
        } catch {
          // keep original path marked quarantined in metadata
        }
      }
    }
  }

  const objCfg = getObjectStorageConfig();
  let storageBackend: 's3' | 'r2' | 'local_confined' = 'local_confined';
  let objectStorageKey: string | undefined;
  if (objCfg.configured && baseMeta.scanStatus === 'clean' && baseMeta.storageRelPath) {
    const key = `attachments/${baseMeta.storageRelPath.replace(/\\/g, '/')}`;
    const putRes = await putObjectToCompatibleStorage({
      objectKey: key,
      content: input.content,
      contentType: baseMeta.contentType,
    });
    if (putRes.ok) {
      storageBackend = putRes.backend;
      objectStorageKey = key;
    }
  }

  baseMeta.objectStorageProvider = storageBackend;
  if (objectStorageKey) baseMeta.objectStorageKey = objectStorageKey;

  return {
    ...baseMeta,
    scanEngine: scan.scanEngine,
    clamavReachable: scan.clamavReachable,
    storageBackend,
  };
}
