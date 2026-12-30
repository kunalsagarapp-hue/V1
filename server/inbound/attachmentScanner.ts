import crypto from 'node:crypto';
import net from 'node:net';

export interface AttachmentScanResult {
  clean: boolean;
  scanStatus: 'clean' | 'quarantined' | 'pending' | 'error';
  scanEngine: 'clamav' | 'heuristic_and_magic' | 'clamav+heuristic';
  clamavReachable: boolean;
  reason?: string;
  scannedAtIso: string;
}

const EICAR_SIGNATURE =
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

export const BLOCKED_ATTACHMENT_EXTENSIONS = new Set([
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
  '.lnk',
  '.iso',
]);

export const ALLOWED_MIME_PREFIXES = [
  'text/',
  'image/',
  'audio/',
  'video/',
  'application/pdf',
  'application/json',
  'application/xml',
  'application/zip',
  'application/gzip',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
  'application/octet-stream',
  'message/rfc822',
];

export function isAllowedMimeType(contentType: string): boolean {
  const clean = (contentType || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  if (
    clean === 'application/x-msdownload' ||
    clean === 'application/x-executable' ||
    clean === 'application/x-sh' ||
    clean === 'application/javascript' ||
    clean === 'text/javascript'
  ) {
    return false;
  }
  return ALLOWED_MIME_PREFIXES.some((prefix) => clean.startsWith(prefix));
}

export function detectHeuristicThreat(
  content: Buffer,
  filename: string,
  contentType: string
): string | undefined {
  const lowerName = (filename || '').toLowerCase();
  const dotIdx = lowerName.lastIndexOf('.');
  const ext = dotIdx >= 0 ? lowerName.slice(dotIdx) : '';

  if (BLOCKED_ATTACHMENT_EXTENSIONS.has(ext)) {
    return `Quarantined risky file extension (${ext})`;
  }
  if (!isAllowedMimeType(contentType)) {
    return `Quarantined disallowed MIME type (${contentType})`;
  }
  // EICAR standard AV test file detection
  if (content.length >= EICAR_SIGNATURE.length && content.toString('utf8', 0, Math.min(content.length, 4096)).includes(EICAR_SIGNATURE)) {
    return 'Quarantined antivirus test signature (EICAR-STANDARD-ANTIVIRUS-TEST-FILE)';
  }
  // Windows PE (MZ) or Linux ELF magic bytes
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
  // Mach-O 64-bit / 32-bit binary header
  if (
    content.length >= 4 &&
    ((content[0] === 0xcf && content[1] === 0xfa && content[2] === 0xed && content[3] === 0xfe) ||
      (content[0] === 0xfe && content[1] === 0xed && content[2] === 0xfa && content[3] === 0xcf))
  ) {
    return 'Quarantined executable binary signature (Mach-O)';
  }
  return undefined;
}

/**
 * Sends a buffer to ClamAV clamd over TCP using the standard zINSTREAM protocol.
 * Returns null if ClamAV is not configured.
 */
export async function scanBufferWithClamAv(
  content: Buffer,
  options?: { host?: string; port?: number; timeoutMs?: number }
): Promise<{ reachable: boolean; infected: boolean; virusName?: string; error?: string } | null> {
  const host = (options?.host ?? process.env.CLAMAV_HOST?.trim()) || '';
  if (!host) return null;
  const port = Number(options?.port ?? process.env.CLAMAV_PORT ?? 3310);
  const timeoutMs = options?.timeoutMs ?? 5000;

  return new Promise((resolve) => {
    let settled = false;
    let responseData = '';
    const socket = net.createConnection({ host, port });

    const done = (res: { reachable: boolean; infected: boolean; virusName?: string; error?: string }) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(res);
    };

    socket.setTimeout(timeoutMs, () => {
      done({ reachable: false, infected: false, error: `ClamAV scan timed out after ${timeoutMs}ms` });
    });

    socket.on('error', (err) => {
      done({ reachable: false, infected: false, error: err.message });
    });

    socket.on('connect', () => {
      if (socket.destroyed || !socket.writable) return;
      const chunkSize = 64 * 1024;
      const frames: Buffer[] = [Buffer.from('zINSTREAM\0')];
      for (let offset = 0; offset < content.length; offset += chunkSize) {
        const slice = content.subarray(offset, Math.min(offset + chunkSize, content.length));
        const lenBuf = Buffer.alloc(4);
        lenBuf.writeUInt32BE(slice.length, 0);
        frames.push(lenBuf, slice);
      }
      const terminator = Buffer.alloc(4);
      terminator.writeUInt32BE(0, 0);
      frames.push(terminator);
      if (content.length <= 512 * 1024) {
        socket.write(Buffer.concat(frames));
      } else {
        for (const frame of frames) {
          if (socket.destroyed || !socket.writable) break;
          socket.write(frame);
        }
      }
    });

    socket.on('data', (chunk) => {
      responseData += chunk.toString('utf8');
    });

    socket.on('end', () => {
      const cleanResp = responseData.replace(/\0/g, '').trim();
      if (/FOUND$/i.test(cleanResp)) {
        const virusName = cleanResp.replace(/^stream:\s*/i, '').replace(/\s*FOUND$/i, '').trim();
        done({ reachable: true, infected: true, virusName });
      } else if (/OK$/i.test(cleanResp)) {
        done({ reachable: true, infected: false });
      } else {
        done({ reachable: true, infected: false, error: cleanResp || 'Unexpected clamd response' });
      }
    });
  });
}

function isFailClosedEnabled(): boolean {
  const explicit = process.env.CLAMAV_FAIL_CLOSED?.trim().toLowerCase();
  if (explicit === 'true') return true;
  if (explicit === 'false') return false;
  return process.env.NODE_ENV === 'production' || process.env.API_ONLY === 'true';
}

export function getAntivirusScannerConfig() {
  const host = process.env.CLAMAV_HOST?.trim() || '';
  return {
    clamavConfigured: Boolean(host),
    clamavHost: host || null,
    clamavPort: Number(process.env.CLAMAV_PORT || 3310),
    failClosedOnScannerError: isFailClosedEnabled(),
    clamavRequired: process.env.CLAMAV_REQUIRED === 'true' || isFailClosedEnabled(),
    heuristicFallbackActive: true,
    blockedExtensionCount: BLOCKED_ATTACHMENT_EXTENSIONS.size,
  };
}

export async function scanAttachmentContent(input: {
  content: Buffer;
  filename: string;
  contentType: string;
  clamavHost?: string;
  clamavPort?: number;
}): Promise<AttachmentScanResult> {
  const scannedAtIso = new Date().toISOString();
  const heuristicReason = detectHeuristicThreat(input.content, input.filename, input.contentType);
  if (heuristicReason) {
    return {
      clean: false,
      scanStatus: 'quarantined',
      scanEngine: 'heuristic_and_magic',
      clamavReachable: false,
      reason: heuristicReason,
      scannedAtIso,
    };
  }

  const clamRes = await scanBufferWithClamAv(input.content, {
    host: input.clamavHost,
    port: input.clamavPort,
  });
  const failClosed = isFailClosedEnabled();

  if (!clamRes) {
    if (process.env.CLAMAV_REQUIRED === 'true' || (failClosed && process.env.CLAMAV_ALLOW_UNSCANNED !== 'true')) {
      return {
        clean: false,
        scanStatus: failClosed ? 'quarantined' : 'pending',
        scanEngine: 'heuristic_and_magic',
        clamavReachable: false,
        reason: 'ClamAV malware scanner is not configured; unscanned attachment cannot be marked clean.',
        scannedAtIso,
      };
    }
    return {
      clean: true,
      scanStatus: 'clean',
      scanEngine: 'heuristic_and_magic',
      clamavReachable: false,
      scannedAtIso,
    };
  }

  if (!clamRes.reachable) {
    return {
      clean: false,
      scanStatus: failClosed ? 'quarantined' : 'pending',
      scanEngine: 'clamav+heuristic',
      clamavReachable: false,
      reason: clamRes.error || 'ClamAV daemon unreachable',
      scannedAtIso,
    };
  }

  if (clamRes.infected) {
    return {
      clean: false,
      scanStatus: 'quarantined',
      scanEngine: 'clamav+heuristic',
      clamavReachable: true,
      reason: `ClamAV detected malware: ${clamRes.virusName || 'UNKNOWN'}`,
      scannedAtIso,
    };
  }

  return {
    clean: true,
    scanStatus: 'clean',
    scanEngine: 'clamav+heuristic',
    clamavReachable: true,
    scannedAtIso,
  };
}

export function hashAttachmentSha256(content: Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}
