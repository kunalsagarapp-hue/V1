import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import tls from 'node:tls';
import {
  persistentStore,
  persistStoreSoon,
  type MailboxFolder,
  type ServerAuthUser,
  type ServerMailboxMessageRecord,
} from '../store.ts';
import {
  clearFailedLoginAttempts,
  recordFailedLoginAttempt,
  verifyPasswordAndUpgradeIfNeeded,
} from '../services/authService.ts';
import { deleteAttachmentFileSafely } from './attachmentStore.ts';

export interface ImapServerConfig {
  host?: string;
  port?: number;
  tlsCertPath?: string;
  tlsKeyPath?: string;
  implicitTls?: boolean;
  requireTls?: boolean;
  allowInsecureLocal?: boolean;
  maxConnections?: number;
  maxPerIp?: number;
  idleTimeoutMs?: number;
}

export interface ImapServerStatus {
  running: boolean;
  host: string;
  port: number;
  tlsEnabled: boolean;
  implicitTls: boolean;
  requireTls: boolean;
  activeConnections: number;
  startedAtIso: string | null;
}

const STANDARD_FOLDERS: ReadonlyArray<{ name: string; folder: MailboxFolder; attr: string }> = [
  { name: 'INBOX', folder: 'inbox', attr: '\\HasNoChildren' },
  { name: 'Sent', folder: 'sent', attr: '\\HasNoChildren \\Sent' },
  { name: 'Drafts', folder: 'drafts', attr: '\\HasNoChildren \\Drafts' },
  { name: 'Archive', folder: 'archive', attr: '\\HasNoChildren \\Archive' },
  { name: 'Spam', folder: 'spam', attr: '\\HasNoChildren \\Junk' },
  { name: 'Trash', folder: 'trash', attr: '\\HasNoChildren \\Trash' },
];

const STANDARD_FOLDER_NAMES = new Set(STANDARD_FOLDERS.map((f) => f.name.toLowerCase()));
const MAX_LINE_BYTES = 64 * 1024;
const AUTH_WINDOW_MS = 10 * 60 * 1000;
const AUTH_MAX_FAILURES_PER_IP = 20;

interface ImapSession {
  socket: net.Socket | tls.TLSSocket;
  remoteIp: string;
  tlsActive: boolean;
  authenticated: boolean;
  uid: string | null;
  loginEmail: string | null;
  selectedFolder: string | null;
  readOnly: boolean;
  awaitingPlainAuthTag: string | null;
  closed: boolean;
  buffer: Buffer;
  idleTimer: NodeJS.Timeout | null;
}

interface FailedIpEntry {
  count: number;
  windowStartMs: number;
}

let activeServer: net.Server | tls.Server | null = null;
let serverStatus: ImapServerStatus = {
  running: false,
  host: '0.0.0.0',
  port: 1143,
  tlsEnabled: false,
  implicitTls: false,
  requireTls: false,
  activeConnections: 0,
  startedAtIso: null,
};
const connectionsByIp = new Map<string, number>();
const failedAuthByIp = new Map<string, FailedIpEntry>();
const openSockets = new Set<net.Socket | tls.TLSSocket>();

function isLoopbackIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/, '').trim();
  return clean === '127.0.0.1' || clean === '::1' || clean === 'localhost';
}

function checkIpAuthRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = failedAuthByIp.get(ip);
  if (!entry || now - entry.windowStartMs > AUTH_WINDOW_MS) {
    return true;
  }
  return entry.count < AUTH_MAX_FAILURES_PER_IP;
}

function recordIpAuthFailure(ip: string): void {
  const now = Date.now();
  const entry = failedAuthByIp.get(ip);
  if (!entry || now - entry.windowStartMs > AUTH_WINDOW_MS) {
    failedAuthByIp.set(ip, { count: 1, windowStartMs: now });
  } else {
    entry.count += 1;
  }
  if (failedAuthByIp.size > 5000) {
    for (const [k, v] of failedAuthByIp.entries()) {
      if (now - v.windowStartMs > AUTH_WINDOW_MS) failedAuthByIp.delete(k);
    }
  }
}

function escapeQuoted(value: string): string {
  return String(value || '')
    .replace(/[\r\n\0]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
}

function quoteImapString(value: string | undefined | null): string {
  if (value === undefined || value === null || value === '') return 'NIL';
  return `"${escapeQuoted(value)}"`;
}

function sanitizeMailboxName(raw: string): string {
  const cleaned = raw.trim().replace(/[\r\n\0]/g, '').replace(/^\/+|\/+$/g, '');
  const std = STANDARD_FOLDERS.find((f) => f.name.toLowerCase() === cleaned.toLowerCase());
  if (std) return std.name;
  return cleaned;
}

function isValidCustomFolderName(name: string): boolean {
  if (!name || name.length > 64) return false;
  if (name.includes('..') || /[\r\n\0*%]/.test(name)) return false;
  return /^[A-Za-z0-9][A-Za-z0-9 _.-]*$/.test(name);
}

function ensureOwnerImapState(uid: string): {
  uidValidity: number;
  customFolders: string[];
} {
  persistentStore.customImapFolders ??= {};
  persistentStore.nextImapUidByOwner ??= {};
  persistentStore.imapUidValidityByOwner ??= {};
  if (!persistentStore.imapUidValidityByOwner[uid]) {
    persistentStore.imapUidValidityByOwner[uid] = Math.max(
      1,
      Math.floor(Date.now() / 1000)
    );
    persistStoreSoon();
  }
  if (!persistentStore.nextImapUidByOwner[uid]) {
    persistentStore.nextImapUidByOwner[uid] = 1;
  }
  if (!Array.isArray(persistentStore.customImapFolders[uid])) {
    persistentStore.customImapFolders[uid] = [];
  }
  return {
    uidValidity: persistentStore.imapUidValidityByOwner[uid],
    customFolders: persistentStore.customImapFolders[uid],
  };
}

function allocateImapUid(uid: string): number {
  ensureOwnerImapState(uid);
  persistentStore.nextImapUidByOwner ??= {};
  const next = persistentStore.nextImapUidByOwner[uid] || 1;
  persistentStore.nextImapUidByOwner[uid] = next + 1;
  persistStoreSoon();
  return next;
}

function ensureMessageUid(msg: ServerMailboxMessageRecord): number {
  if (typeof msg.imapUid === 'number' && msg.imapUid > 0) {
    persistentStore.nextImapUidByOwner ??= {};
    if ((persistentStore.nextImapUidByOwner[msg.ownerId] || 1) <= msg.imapUid) {
      persistentStore.nextImapUidByOwner[msg.ownerId] = msg.imapUid + 1;
    }
    return msg.imapUid;
  }
  const allocated = allocateImapUid(msg.ownerId);
  msg.imapUid = allocated;
  return allocated;
}

function getMessageFolderName(msg: ServerMailboxMessageRecord): string {
  if (msg.customFolder && msg.customFolder.trim()) {
    return msg.customFolder.trim();
  }
  const match = STANDARD_FOLDERS.find((f) => f.folder === msg.folder);
  return match ? match.name : 'INBOX';
}

function listFoldersForOwner(uid: string): Array<{ name: string; attr: string }> {
  const { customFolders } = ensureOwnerImapState(uid);
  const out = STANDARD_FOLDERS.map((f) => ({ name: f.name, attr: f.attr }));
  for (const custom of customFolders) {
    if (!STANDARD_FOLDER_NAMES.has(custom.toLowerCase())) {
      out.push({ name: custom, attr: '\\HasNoChildren' });
    }
  }
  return out;
}

function folderExistsForOwner(uid: string, folderName: string): boolean {
  if (STANDARD_FOLDER_NAMES.has(folderName.toLowerCase())) return true;
  const { customFolders } = ensureOwnerImapState(uid);
  return customFolders.some((c) => c.toLowerCase() === folderName.toLowerCase());
}

function resolveCanonicalFolderName(uid: string, rawName: string): string | null {
  const name = sanitizeMailboxName(rawName);
  const std = STANDARD_FOLDERS.find((f) => f.name.toLowerCase() === name.toLowerCase());
  if (std) return std.name;
  const { customFolders } = ensureOwnerImapState(uid);
  const custom = customFolders.find((c) => c.toLowerCase() === name.toLowerCase());
  return custom || null;
}

function getMessagesInFolder(uid: string, folderName: string): ServerMailboxMessageRecord[] {
  const target = folderName.toLowerCase();
  const list = persistentStore.mailboxMessages.filter((m) => {
    if (m.ownerId !== uid) return false;
    if (m.deletedAtIso) return false;
    return getMessageFolderName(m).toLowerCase() === target;
  });
  for (const msg of list) ensureMessageUid(msg);
  list.sort((a, b) => (a.imapUid || 0) - (b.imapUid || 0));
  return list;
}

function getMessageFlags(msg: ServerMailboxMessageRecord): string[] {
  const flags = new Set<string>();
  if (Array.isArray(msg.imapFlags)) {
    for (const f of msg.imapFlags) {
      if (f && typeof f === 'string') flags.add(f);
    }
  }
  if (msg.read) flags.add('\\Seen');
  else flags.delete('\\Seen');
  if (msg.starred) flags.add('\\Flagged');
  else flags.delete('\\Flagged');
  if (msg.direction === 'draft' || msg.folder === 'drafts') flags.add('\\Draft');
  else flags.delete('\\Draft');
  return Array.from(flags);
}

function setMessageFlags(msg: ServerMailboxMessageRecord, flags: Iterable<string>): void {
  const next = new Set<string>();
  for (const raw of flags) {
    const f = raw.trim();
    if (!f) continue;
    if (f.toLowerCase() === '\\seen') next.add('\\Seen');
    else if (f.toLowerCase() === '\\flagged') next.add('\\Flagged');
    else if (f.toLowerCase() === '\\deleted') next.add('\\Deleted');
    else if (f.toLowerCase() === '\\answered') next.add('\\Answered');
    else if (f.toLowerCase() === '\\draft') next.add('\\Draft');
    else if (/^[A-Za-z0-9_.-]+$/.test(f)) next.add(f);
  }
  msg.read = next.has('\\Seen');
  msg.starred = next.has('\\Flagged');
  msg.imapFlags = Array.from(next);
  msg.updatedAtIso = new Date().toISOString();
  persistStoreSoon();
}

function formatImapDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '01-Jan-1970 00:00:00 +0000';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mon = months[d.getUTCMonth()];
  const yyyy = d.getUTCFullYear();
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${dd}-${mon}-${yyyy} ${hh}:${mm}:${ss} +0000`;
}

function parseAddressForEnvelope(addr: string): string {
  const clean = String(addr || '').trim();
  const angleMatch = clean.match(/^(?:"?([^"]*)"?\s*)?<([^>]+)>$/);
  const name = angleMatch?.[1]?.trim() || '';
  const email = (angleMatch?.[2] || clean).trim();
  const atIdx = email.lastIndexOf('@');
  const mailbox = atIdx > 0 ? email.slice(0, atIdx) : email;
  const host = atIdx > 0 ? email.slice(atIdx + 1) : '';
  return `(${quoteImapString(name || null)} NIL ${quoteImapString(mailbox || null)} ${quoteImapString(host || null)})`;
}

function formatAddressList(addrs: string[]): string {
  if (!addrs || addrs.length === 0) return 'NIL';
  return `(${addrs.map(parseAddressForEnvelope).join(' ')})`;
}

function buildEnvelope(msg: ServerMailboxMessageRecord): string {
  const dateStr = quoteImapString(new Date(msg.createdAtIso).toUTCString());
  const subj = quoteImapString(msg.subject || '');
  const from = formatAddressList(msg.fromAddress ? [msg.fromAddress] : []);
  const to = formatAddressList(msg.toAddresses);
  const cc = formatAddressList(msg.ccAddresses);
  const bcc = formatAddressList(msg.bccAddresses);
  const replyTo = formatAddressList(msg.replyTo ? [msg.replyTo] : msg.fromAddress ? [msg.fromAddress] : []);
  const inReplyTo = quoteImapString(msg.inReplyTo || null);
  const msgId = quoteImapString(msg.messageIdHeader || `<${msg.id}@localhost>`);
  return `(${dateStr} ${subj} ${from} ${from} ${replyTo} ${to} ${cc} ${bcc} ${inReplyTo} ${msgId})`;
}

function buildRfc5322Headers(msg: ServerMailboxMessageRecord, filterFields?: string[]): string {
  const headers: Array<[string, string]> = [
    ['Date', new Date(msg.createdAtIso).toUTCString()],
    ['From', (msg.fromAddress || '').replace(/[\r\n]/g, ' ')],
    ['To', (msg.toAddresses || []).join(', ').replace(/[\r\n]/g, ' ')],
  ];
  if (msg.ccAddresses?.length) {
    headers.push(['Cc', msg.ccAddresses.join(', ').replace(/[\r\n]/g, ' ')]);
  }
  if (msg.replyTo) {
    headers.push(['Reply-To', msg.replyTo.replace(/[\r\n]/g, ' ')]);
  }
  headers.push(['Subject', (msg.subject || '').replace(/[\r\n]/g, ' ')]);
  headers.push(['Message-ID', (msg.messageIdHeader || `<${msg.id}@localhost>`).replace(/[\r\n]/g, ' ')]);
  if (msg.inReplyTo) {
    headers.push(['In-Reply-To', msg.inReplyTo.replace(/[\r\n]/g, ' ')]);
  }
  if (msg.references?.length) {
    headers.push(['References', msg.references.join(' ').replace(/[\r\n]/g, ' ')]);
  }
  headers.push(['MIME-Version', '1.0']);
  headers.push(['Content-Type', 'text/plain; charset=UTF-8']);

  const filterSet = filterFields ? new Set(filterFields.map((f) => f.toLowerCase())) : null;
  const lines = headers
    .filter(([k]) => !filterSet || filterSet.has(k.toLowerCase()))
    .map(([k, v]) => `${k}: ${v}`);
  return `${lines.join('\r\n')}\r\n`;
}

function buildRfc5322Body(msg: ServerMailboxMessageRecord): string {
  const text = (msg.textBody || msg.snippet || '').replace(/\r?\n/g, '\r\n');
  return text;
}

function buildFullRfc5322(msg: ServerMailboxMessageRecord): string {
  return `${buildRfc5322Headers(msg)}\r\n${buildRfc5322Body(msg)}`;
}

function parseImapTokens(line: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  const len = line.length;
  while (i < len) {
    while (i < len && (line[i] === ' ' || line[i] === '\t')) i += 1;
    if (i >= len) break;

    if (line[i] === '"') {
      i += 1;
      let val = '';
      while (i < len && line[i] !== '"') {
        if (line[i] === '\\' && i + 1 < len) {
          i += 1;
          val += line[i];
        } else {
          val += line[i];
        }
        i += 1;
      }
      if (i < len && line[i] === '"') i += 1;
      tokens.push(val);
    } else if (line[i] === '(') {
      let depth = 1;
      const start = i;
      i += 1;
      let inQuote = false;
      while (i < len && depth > 0) {
        if (line[i] === '\\' && inQuote) {
          i += 2;
          continue;
        }
        if (line[i] === '"') inQuote = !inQuote;
        else if (!inQuote && line[i] === '(') depth += 1;
        else if (!inQuote && line[i] === ')') depth -= 1;
        i += 1;
      }
      tokens.push(line.slice(start, i));
    } else {
      const start = i;
      let bracketDepth = 0;
      while (i < len) {
        const ch = line[i];
        if (ch === '[') bracketDepth += 1;
        else if (ch === ']' && bracketDepth > 0) bracketDepth -= 1;
        else if ((ch === ' ' || ch === '\t') && bracketDepth === 0) break;
        i += 1;
      }
      tokens.push(line.slice(start, i));
    }
  }
  return tokens;
}

function parseSequenceSet(spec: string, maxVal: number): Set<number> {
  const result = new Set<number>();
  if (!spec || maxVal <= 0) return result;
  for (const part of spec.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(':');
    if (colon >= 0) {
      const rawA = trimmed.slice(0, colon);
      const rawB = trimmed.slice(colon + 1);
      const a = rawA === '*' ? maxVal : parseInt(rawA, 10);
      const b = rawB === '*' ? maxVal : parseInt(rawB, 10);
      if (Number.isNaN(a) || Number.isNaN(b)) continue;
      const low = Math.max(1, Math.min(a, b));
      const high = Math.min(maxVal, Math.max(a, b));
      for (let n = low; n <= high; n += 1) result.add(n);
    } else {
      const n = trimmed === '*' ? maxVal : parseInt(trimmed, 10);
      if (!Number.isNaN(n) && n >= 1 && n <= maxVal) result.add(n);
    }
  }
  return result;
}

function selectMessagesBySet(
  messages: ServerMailboxMessageRecord[],
  setSpec: string,
  useUid: boolean
): Array<{ seq: number; msg: ServerMailboxMessageRecord }> {
  if (messages.length === 0) return [];
  if (!useUid) {
    const nums = parseSequenceSet(setSpec, messages.length);
    const out: Array<{ seq: number; msg: ServerMailboxMessageRecord }> = [];
    for (let i = 0; i < messages.length; i += 1) {
      if (nums.has(i + 1)) out.push({ seq: i + 1, msg: messages[i] });
    }
    return out;
  }
  const maxUid = messages.reduce((acc, m) => Math.max(acc, ensureMessageUid(m)), 0);
  const uids = parseSequenceSet(setSpec, maxUid);
  const out: Array<{ seq: number; msg: ServerMailboxMessageRecord }> = [];
  for (let i = 0; i < messages.length; i += 1) {
    const uid = ensureMessageUid(messages[i]);
    if (uids.has(uid)) out.push({ seq: i + 1, msg: messages[i] });
  }
  return out;
}

function findAuthUserByLogin(login: string): ServerAuthUser | null {
  const clean = login.trim().toLowerCase();
  if (!clean) return null;

  for (const user of Object.values(persistentStore.authUsers)) {
    if (user.deletedAtIso) continue;
    if (user.email.toLowerCase() === clean) return user;
  }

  const mailbox = persistentStore.hostedMailboxes.find(
    (m) =>
      !m.suspended &&
      (m.address.toLowerCase() === clean ||
        (Array.isArray(m.aliases) && m.aliases.some((a) => a.toLowerCase() === clean)))
  );
  if (mailbox) {
    const owner = persistentStore.authUsers[mailbox.ownerId];
    if (owner && !owner.deletedAtIso) return owner;
  }
  return null;
}

function authenticateImapCredentials(
  login: string,
  password: string,
  remoteIp: string
): { ok: boolean; user?: ServerAuthUser; error?: string } {
  if (!checkIpAuthRateLimit(remoteIp)) {
    return { ok: false, error: 'Too many failed authentication attempts. Try again later.' };
  }
  const user = findAuthUserByLogin(login);
  if (!user || !user.passwordHash) {
    recordIpAuthFailure(remoteIp);
    return { ok: false, error: 'Invalid credentials.' };
  }
  if (user.lockedUntilIso && new Date(user.lockedUntilIso).getTime() > Date.now()) {
    recordIpAuthFailure(remoteIp);
    return { ok: false, error: 'Account temporarily locked due to failed attempts.' };
  }
  if (!verifyPasswordAndUpgradeIfNeeded(user, password)) {
    recordFailedLoginAttempt(user);
    recordIpAuthFailure(remoteIp);
    return { ok: false, error: 'Invalid credentials.' };
  }
  clearFailedLoginAttempts(user);
  return { ok: true, user };
}

function buildCapabilityList(session: ImapSession, tlsCertAvailable: boolean, requireTls: boolean, allowInsecureLocal: boolean): string {
  const caps = ['IMAP4rev1', 'MOVE', 'LITERAL-'];
  if (!session.tlsActive && tlsCertAvailable) {
    caps.push('STARTTLS');
  }
  const authPermitted =
    session.tlsActive || (!requireTls && (isLoopbackIp(session.remoteIp) || allowInsecureLocal));
  if (authPermitted) {
    caps.push('AUTH=PLAIN');
  } else {
    caps.push('LOGINDISABLED');
  }
  return caps.join(' ');
}

function parseFetchItems(raw: string): string[] {
  const trimmed = raw.trim();
  const inner =
    trimmed.startsWith('(') && trimmed.endsWith(')') ? trimmed.slice(1, -1).trim() : trimmed;
  if (!inner) return [];
  const items: string[] = [];
  let i = 0;
  while (i < inner.length) {
    while (i < inner.length && inner[i] === ' ') i += 1;
    if (i >= inner.length) break;
    const start = i;
    let bracketDepth = 0;
    let parenDepth = 0;
    while (i < inner.length) {
      const ch = inner[i];
      if (ch === '[') bracketDepth += 1;
      else if (ch === ']' && bracketDepth > 0) bracketDepth -= 1;
      else if (ch === '(') parenDepth += 1;
      else if (ch === ')' && parenDepth > 0) parenDepth -= 1;
      else if (ch === ' ' && bracketDepth === 0 && parenDepth === 0) break;
      i += 1;
    }
    items.push(inner.slice(start, i));
  }
  return items;
}

function matchesFolderPattern(folderName: string, reference: string, pattern: string): boolean {
  const fullPattern = `${reference || ''}${pattern || ''}`;
  if (!fullPattern || fullPattern === '*') return true;
  if (fullPattern === '%') return !folderName.includes('/');
  const escaped = fullPattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/%/g, '[^/]*');
  return new RegExp(`^${escaped}$`, 'i').test(folderName);
}

function writeLine(session: ImapSession, line: string): void {
  if (session.closed || session.socket.destroyed) return;
  session.socket.write(`${line}\r\n`);
}

function writeRaw(session: ImapSession, data: string | Buffer): void {
  if (session.closed || session.socket.destroyed) return;
  session.socket.write(data);
}

function resetIdleTimer(session: ImapSession, idleTimeoutMs: number): void {
  if (session.idleTimer) clearTimeout(session.idleTimer);
  session.idleTimer = setTimeout(() => {
    writeLine(session, '* BYE Autologout; idle for too long');
    session.socket.end();
  }, idleTimeoutMs);
  session.idleTimer.unref?.();
}

export function getImapServerStatus(): ImapServerStatus {
  return { ...serverStatus };
}

export async function startImapServer(overrideConfig?: ImapServerConfig): Promise<ImapServerStatus> {
  if (activeServer && serverStatus.running) {
    return getImapServerStatus();
  }

  const host = (overrideConfig?.host ?? process.env.IMAP_HOST ?? '0.0.0.0').trim() || '0.0.0.0';
  const port = Number(overrideConfig?.port ?? process.env.IMAP_PORT ?? 1143);
  const certPath = (overrideConfig?.tlsCertPath ?? process.env.IMAP_TLS_CERT_PATH ?? '').trim();
  const keyPath = (overrideConfig?.tlsKeyPath ?? process.env.IMAP_TLS_KEY_PATH ?? '').trim();
  const requireTls = overrideConfig?.requireTls ?? process.env.IMAP_REQUIRE_TLS === 'true';
  const allowInsecureLocal =
    overrideConfig?.allowInsecureLocal ?? process.env.IMAP_ALLOW_INSECURE_LOCAL === 'true';
  const maxConnections = Number(
    overrideConfig?.maxConnections ?? process.env.IMAP_MAX_CONNECTIONS ?? 100
  );
  const maxPerIp = Number(overrideConfig?.maxPerIp ?? process.env.IMAP_MAX_PER_IP ?? 20);
  const idleTimeoutMs = Number(
    overrideConfig?.idleTimeoutMs ?? process.env.IMAP_IDLE_TIMEOUT_MS ?? 300000
  );

  let tlsOptions: tls.TlsOptions | null = null;
  if (certPath && keyPath && fs.existsSync(certPath) && fs.existsSync(keyPath)) {
    tlsOptions = {
      cert: fs.readFileSync(certPath),
      key: fs.readFileSync(keyPath),
      minVersion: 'TLSv1.2',
    };
  }
  const implicitTls = Boolean(
    tlsOptions &&
      (overrideConfig?.implicitTls ?? (process.env.IMAP_IMPLICIT_TLS === 'true' || port === 993))
  );

  if (requireTls && !tlsOptions) {
    throw new Error(
      'IMAP_REQUIRE_TLS=true requires valid IMAP_TLS_CERT_PATH and IMAP_TLS_KEY_PATH files.'
    );
  }

  const handleCommand = (session: ImapSession, rawLine: string) => {
    if (session.awaitingPlainAuthTag) {
      const tag = session.awaitingPlainAuthTag;
      session.awaitingPlainAuthTag = null;
      if (rawLine.trim() === '*') {
        writeLine(session, `${tag} BAD Authentication cancelled`);
        return;
      }
      const decoded = Buffer.from(rawLine.trim(), 'base64').toString('utf8');
      const parts = decoded.split('\0');
      const authcid = parts.length >= 3 ? parts[1] : parts[0];
      const passwd = parts.length >= 3 ? parts[2] : parts[1] || '';
      const authRes = authenticateImapCredentials(authcid || '', passwd, session.remoteIp);
      if (!authRes.ok || !authRes.user) {
        writeLine(session, `${tag} NO [AUTHENTICATIONFAILED] ${authRes.error || 'Login failed'}`);
        return;
      }
      session.authenticated = true;
      session.uid = authRes.user.uid;
      session.loginEmail = authRes.user.email;
      ensureOwnerImapState(authRes.user.uid);
      writeLine(
        session,
        `${tag} OK [CAPABILITY ${buildCapabilityList(session, Boolean(tlsOptions), requireTls, allowInsecureLocal)}] Authenticated`
      );
      return;
    }

    const tokens = parseImapTokens(rawLine);
    if (tokens.length < 2) {
      writeLine(session, '* BAD Invalid command format');
      return;
    }

    const tag = tokens[0];
    if (!/^[A-Za-z0-9._-]+$/.test(tag)) {
      writeLine(session, '* BAD Invalid command tag');
      return;
    }

    let cursor = 1;
    let isUid = false;
    let cmd = tokens[cursor].toUpperCase();
    cursor += 1;

    if (cmd === 'UID' && cursor < tokens.length) {
      isUid = true;
      cmd = tokens[cursor].toUpperCase();
      cursor += 1;
    }

    const args = tokens.slice(cursor);
    const caps = buildCapabilityList(session, Boolean(tlsOptions), requireTls, allowInsecureLocal);

    if (cmd === 'CAPABILITY') {
      writeLine(session, `* CAPABILITY ${caps}`);
      writeLine(session, `${tag} OK CAPABILITY completed`);
      return;
    }

    if (cmd === 'NOOP') {
      if (session.authenticated && session.uid && session.selectedFolder) {
        const msgs = getMessagesInFolder(session.uid, session.selectedFolder);
        writeLine(session, `* ${msgs.length} EXISTS`);
      }
      writeLine(session, `${tag} OK NOOP completed`);
      return;
    }

    if (cmd === 'CHECK') {
      writeLine(session, `${tag} OK CHECK completed`);
      return;
    }

    if (cmd === 'LOGOUT') {
      writeLine(session, '* BYE Varkyro IMAP4rev1 Server signing off');
      writeLine(session, `${tag} OK LOGOUT completed`);
      session.socket.end();
      return;
    }

    if (cmd === 'STARTTLS') {
      if (session.tlsActive) {
        writeLine(session, `${tag} BAD TLS is already active`);
        return;
      }
      if (!tlsOptions) {
        writeLine(session, `${tag} NO STARTTLS unavailable on this server`);
        return;
      }
      writeLine(session, `${tag} OK Begin TLS negotiation now`);
      const plainSocket = session.socket;
      plainSocket.removeAllListeners('data');
      const secureSocket = new tls.TLSSocket(plainSocket, {
        isServer: true,
        cert: tlsOptions.cert,
        key: tlsOptions.key,
        minVersion: 'TLSv1.2',
      });
      session.socket = secureSocket;
      session.tlsActive = true;
      session.buffer = Buffer.alloc(0);
      openSockets.delete(plainSocket);
      openSockets.add(secureSocket);
      attachSocketHandlers(session);
      return;
    }

    const authAllowed =
      session.tlsActive || (!requireTls && (isLoopbackIp(session.remoteIp) || allowInsecureLocal));

    if (cmd === 'LOGIN') {
      if (!authAllowed) {
        writeLine(session, `${tag} NO [PRIVACYREQUIRED] TLS required for authentication`);
        return;
      }
      if (args.length < 2) {
        writeLine(session, `${tag} BAD LOGIN requires username and password`);
        return;
      }
      const authRes = authenticateImapCredentials(args[0], args[1], session.remoteIp);
      if (!authRes.ok || !authRes.user) {
        writeLine(session, `${tag} NO [AUTHENTICATIONFAILED] ${authRes.error || 'Login failed'}`);
        return;
      }
      session.authenticated = true;
      session.uid = authRes.user.uid;
      session.loginEmail = authRes.user.email;
      ensureOwnerImapState(authRes.user.uid);
      writeLine(session, `${tag} OK [CAPABILITY ${caps}] LOGIN completed`);
      return;
    }

    if (cmd === 'AUTHENTICATE') {
      const mechanism = (args[0] || '').toUpperCase();
      if (!authAllowed) {
        writeLine(session, `${tag} NO [PRIVACYREQUIRED] TLS required for authentication`);
        return;
      }
      if (mechanism !== 'PLAIN') {
        writeLine(session, `${tag} NO Unsupported authentication mechanism`);
        return;
      }
      if (args[1]) {
        const decoded = Buffer.from(args[1], 'base64').toString('utf8');
        const parts = decoded.split('\0');
        const authcid = parts.length >= 3 ? parts[1] : parts[0];
        const passwd = parts.length >= 3 ? parts[2] : parts[1] || '';
        const authRes = authenticateImapCredentials(authcid || '', passwd, session.remoteIp);
        if (!authRes.ok || !authRes.user) {
          writeLine(session, `${tag} NO [AUTHENTICATIONFAILED] ${authRes.error || 'Login failed'}`);
          return;
        }
        session.authenticated = true;
        session.uid = authRes.user.uid;
        session.loginEmail = authRes.user.email;
        ensureOwnerImapState(authRes.user.uid);
        writeLine(session, `${tag} OK [CAPABILITY ${caps}] Authenticated`);
        return;
      }
      session.awaitingPlainAuthTag = tag;
      writeLine(session, '+ ');
      return;
    }

    if (!session.authenticated || !session.uid) {
      writeLine(session, `${tag} NO Authenticate first`);
      return;
    }

    const uid = session.uid;

    if (cmd === 'LIST' || cmd === 'LSUB') {
      const reference = args[0] || '';
      const pattern = args[1] ?? '*';
      if (pattern === '') {
        writeLine(session, `* ${cmd} (\\Noselect) "/" ""`);
        writeLine(session, `${tag} OK ${cmd} completed`);
        return;
      }
      for (const folder of listFoldersForOwner(uid)) {
        if (matchesFolderPattern(folder.name, reference, pattern)) {
          writeLine(session, `* ${cmd} (${folder.attr}) "/" "${escapeQuoted(folder.name)}"`);
        }
      }
      writeLine(session, `${tag} OK ${cmd} completed`);
      return;
    }

    if (cmd === 'CREATE') {
      const rawName = args[0] || '';
      const name = sanitizeMailboxName(rawName);
      if (STANDARD_FOLDER_NAMES.has(name.toLowerCase()) || folderExistsForOwner(uid, name)) {
        writeLine(session, `${tag} NO [ALREADYEXISTS] Mailbox already exists`);
        return;
      }
      if (!isValidCustomFolderName(name)) {
        writeLine(session, `${tag} BAD Invalid mailbox name`);
        return;
      }
      const { customFolders } = ensureOwnerImapState(uid);
      customFolders.push(name);
      persistStoreSoon();
      writeLine(session, `${tag} OK CREATE completed`);
      return;
    }

    if (cmd === 'DELETE') {
      const rawName = args[0] || '';
      const name = sanitizeMailboxName(rawName);
      if (STANDARD_FOLDER_NAMES.has(name.toLowerCase())) {
        writeLine(session, `${tag} NO Cannot delete standard mailbox`);
        return;
      }
      const { customFolders } = ensureOwnerImapState(uid);
      const idx = customFolders.findIndex((f) => f.toLowerCase() === name.toLowerCase());
      if (idx < 0) {
        writeLine(session, `${tag} NO [NONEXISTENT] Mailbox does not exist`);
        return;
      }
      const removed = customFolders.splice(idx, 1)[0];
      for (const msg of persistentStore.mailboxMessages) {
        if (msg.ownerId === uid && msg.customFolder?.toLowerCase() === removed.toLowerCase()) {
          msg.customFolder = undefined;
          msg.folder = 'trash';
          msg.updatedAtIso = new Date().toISOString();
        }
      }
      if (session.selectedFolder?.toLowerCase() === removed.toLowerCase()) {
        session.selectedFolder = null;
      }
      persistStoreSoon();
      writeLine(session, `${tag} OK DELETE completed`);
      return;
    }

    if (cmd === 'RENAME') {
      const fromName = sanitizeMailboxName(args[0] || '');
      const toName = sanitizeMailboxName(args[1] || '');
      if (STANDARD_FOLDER_NAMES.has(fromName.toLowerCase())) {
        writeLine(session, `${tag} NO Cannot rename standard mailbox`);
        return;
      }
      if (!isValidCustomFolderName(toName) || STANDARD_FOLDER_NAMES.has(toName.toLowerCase())) {
        writeLine(session, `${tag} BAD Invalid target mailbox name`);
        return;
      }
      const { customFolders } = ensureOwnerImapState(uid);
      const idx = customFolders.findIndex((f) => f.toLowerCase() === fromName.toLowerCase());
      if (idx < 0) {
        writeLine(session, `${tag} NO [NONEXISTENT] Source mailbox does not exist`);
        return;
      }
      if (customFolders.some((f) => f.toLowerCase() === toName.toLowerCase())) {
        writeLine(session, `${tag} NO [ALREADYEXISTS] Target mailbox already exists`);
        return;
      }
      const oldName = customFolders[idx];
      customFolders[idx] = toName;
      for (const msg of persistentStore.mailboxMessages) {
        if (msg.ownerId === uid && msg.customFolder?.toLowerCase() === oldName.toLowerCase()) {
          msg.customFolder = toName;
          msg.updatedAtIso = new Date().toISOString();
        }
      }
      if (session.selectedFolder?.toLowerCase() === oldName.toLowerCase()) {
        session.selectedFolder = toName;
      }
      persistStoreSoon();
      writeLine(session, `${tag} OK RENAME completed`);
      return;
    }

    if (cmd === 'STATUS') {
      const canonical = resolveCanonicalFolderName(uid, args[0] || '');
      if (!canonical) {
        writeLine(session, `${tag} NO [NONEXISTENT] Mailbox does not exist`);
        return;
      }
      const rawItems = (args[1] || '').replace(/[()]/g, '').trim().split(/\s+/).filter(Boolean);
      const msgs = getMessagesInFolder(uid, canonical);
      const { uidValidity } = ensureOwnerImapState(uid);
      const uidNext = persistentStore.nextImapUidByOwner?.[uid] || 1;
      const unseen = msgs.filter((m) => !m.read).length;
      const pairs: string[] = [];
      for (const item of rawItems) {
        const upper = item.toUpperCase();
        if (upper === 'MESSAGES') pairs.push(`MESSAGES ${msgs.length}`);
        else if (upper === 'RECENT') pairs.push('RECENT 0');
        else if (upper === 'UIDNEXT') pairs.push(`UIDNEXT ${uidNext}`);
        else if (upper === 'UIDVALIDITY') pairs.push(`UIDVALIDITY ${uidValidity}`);
        else if (upper === 'UNSEEN') pairs.push(`UNSEEN ${unseen}`);
      }
      writeLine(session, `* STATUS "${escapeQuoted(canonical)}" (${pairs.join(' ')})`);
      writeLine(session, `${tag} OK STATUS completed`);
      return;
    }

    if (cmd === 'SELECT' || cmd === 'EXAMINE') {
      const canonical = resolveCanonicalFolderName(uid, args[0] || '');
      if (!canonical) {
        writeLine(session, `${tag} NO [NONEXISTENT] Mailbox does not exist`);
        return;
      }
      session.selectedFolder = canonical;
      session.readOnly = cmd === 'EXAMINE';
      const msgs = getMessagesInFolder(uid, canonical);
      const { uidValidity } = ensureOwnerImapState(uid);
      const uidNext = persistentStore.nextImapUidByOwner?.[uid] || 1;
      const firstUnseenIdx = msgs.findIndex((m) => !m.read);
      writeLine(session, `* ${msgs.length} EXISTS`);
      writeLine(session, '* 0 RECENT');
      writeLine(session, '* FLAGS (\\Answered \\Flagged \\Deleted \\Seen \\Draft)');
      writeLine(session, `* OK [PERMANENTFLAGS (\\Answered \\Flagged \\Deleted \\Seen \\Draft \\*)] Limited`);
      writeLine(session, `* OK [UIDVALIDITY ${uidValidity}] UIDs valid`);
      writeLine(session, `* OK [UIDNEXT ${uidNext}] Predicted next UID`);
      if (firstUnseenIdx >= 0) {
        writeLine(session, `* OK [UNSEEN ${firstUnseenIdx + 1}] First unseen message`);
      }
      writeLine(
        session,
        `${tag} OK [${session.readOnly ? 'READ-ONLY' : 'READ-WRITE'}] ${cmd} completed`
      );
      return;
    }

    if (!session.selectedFolder) {
      writeLine(session, `${tag} NO Select a mailbox first`);
      return;
    }

    const activeFolder = session.selectedFolder;

    if (cmd === 'EXPUNGE' || cmd === 'CLOSE') {
      if (cmd === 'EXPUNGE' && session.readOnly) {
        writeLine(session, `${tag} NO Mailbox is read-only`);
        return;
      }
      if (!session.readOnly) {
        const expungedSeqs: number[] = [];
        const current = getMessagesInFolder(uid, activeFolder);
        const idsToDelete = new Set<string>();
        for (let i = 0; i < current.length; i += 1) {
          if (getMessageFlags(current[i]).includes('\\Deleted')) {
            expungedSeqs.push(i + 1);
            idsToDelete.add(current[i].id);
            for (const att of current[i].attachments || []) {
              deleteAttachmentFileSafely(att);
            }
          }
        }
        if (idsToDelete.size > 0) {
          persistentStore.mailboxMessages = persistentStore.mailboxMessages.filter(
            (m) => !(m.ownerId === uid && idsToDelete.has(m.id))
          );
          persistStoreSoon();
        }
        if (cmd === 'EXPUNGE') {
          for (let i = expungedSeqs.length - 1; i >= 0; i -= 1) {
            writeLine(session, `* ${expungedSeqs[i]} EXPUNGE`);
          }
        }
      }
      if (cmd === 'CLOSE') {
        session.selectedFolder = null;
        session.readOnly = false;
      }
      writeLine(session, `${tag} OK ${cmd} completed`);
      return;
    }

    if (cmd === 'SEARCH') {
      const msgs = getMessagesInFolder(uid, activeFolder);
      const criteria = args.map((a) => a);
      const matches: number[] = [];

      for (let i = 0; i < msgs.length; i += 1) {
        const msg = msgs[i];
        const flags = getMessageFlags(msg);
        let ok = true;
        let idx = 0;
        while (idx < criteria.length && ok) {
          const term = criteria[idx].toUpperCase();
          if (term === 'ALL') {
            idx += 1;
          } else if (term === 'SEEN') {
            ok = flags.includes('\\Seen');
            idx += 1;
          } else if (term === 'UNSEEN') {
            ok = !flags.includes('\\Seen');
            idx += 1;
          } else if (term === 'FLAGGED') {
            ok = flags.includes('\\Flagged');
            idx += 1;
          } else if (term === 'UNFLAGGED') {
            ok = !flags.includes('\\Flagged');
            idx += 1;
          } else if (term === 'DELETED') {
            ok = flags.includes('\\Deleted');
            idx += 1;
          } else if (term === 'UNDELETED') {
            ok = !flags.includes('\\Deleted');
            idx += 1;
          } else if (term === 'DRAFT') {
            ok = flags.includes('\\Draft');
            idx += 1;
          } else if (term === 'FROM' && idx + 1 < criteria.length) {
            ok = (msg.fromAddress || '').toLowerCase().includes(criteria[idx + 1].toLowerCase());
            idx += 2;
          } else if (term === 'TO' && idx + 1 < criteria.length) {
            const needle = criteria[idx + 1].toLowerCase();
            ok = (msg.toAddresses || []).some((a) => a.toLowerCase().includes(needle));
            idx += 2;
          } else if (term === 'SUBJECT' && idx + 1 < criteria.length) {
            ok = (msg.subject || '').toLowerCase().includes(criteria[idx + 1].toLowerCase());
            idx += 2;
          } else if (term === 'BODY' && idx + 1 < criteria.length) {
            const needle = criteria[idx + 1].toLowerCase();
            ok = (msg.textBody || msg.snippet || '').toLowerCase().includes(needle);
            idx += 2;
          } else if (term === 'TEXT' && idx + 1 < criteria.length) {
            const needle = criteria[idx + 1].toLowerCase();
            ok = `${msg.subject || ''} ${msg.fromAddress || ''} ${msg.textBody || msg.snippet || ''}`
              .toLowerCase()
              .includes(needle);
            idx += 2;
          } else if (term === 'UID' && idx + 1 < criteria.length) {
            const maxUid = msgs.reduce((acc, m) => Math.max(acc, ensureMessageUid(m)), 0);
            const set = parseSequenceSet(criteria[idx + 1], maxUid);
            ok = set.has(ensureMessageUid(msg));
            idx += 2;
          } else if (/^[0-9,*:]+$/.test(term)) {
            const set = parseSequenceSet(term, msgs.length);
            ok = set.has(i + 1);
            idx += 1;
          } else {
            idx += 1;
          }
        }
        if (ok) matches.push(isUid ? ensureMessageUid(msg) : i + 1);
      }

      writeLine(session, matches.length ? `* SEARCH ${matches.join(' ')}` : '* SEARCH');
      writeLine(session, `${tag} OK ${isUid ? 'UID ' : ''}SEARCH completed`);
      return;
    }

    if (cmd === 'FETCH') {
      if (args.length < 2) {
        writeLine(session, `${tag} BAD FETCH requires sequence set and data items`);
        return;
      }
      const msgs = getMessagesInFolder(uid, activeFolder);
      const targets = selectMessagesBySet(msgs, args[0], isUid);
      let items = parseFetchItems(args.slice(1).join(' '));
      const expanded: string[] = [];
      for (const item of items) {
        const up = item.toUpperCase();
        if (up === 'ALL') expanded.push('FLAGS', 'INTERNALDATE', 'RFC822.SIZE', 'ENVELOPE');
        else if (up === 'FAST') expanded.push('FLAGS', 'INTERNALDATE', 'RFC822.SIZE');
        else if (up === 'FULL') expanded.push('FLAGS', 'INTERNALDATE', 'RFC822.SIZE', 'ENVELOPE', 'BODY[]');
        else expanded.push(item);
      }
      items = expanded;
      if (isUid && !items.some((i) => i.toUpperCase() === 'UID')) {
        items.unshift('UID');
      }

      for (const { seq, msg } of targets) {
        const parts: Array<string | Buffer> = [];
        let markSeen = false;
        let wroteItem = false;
        const appendItem = (text: string, literal?: Buffer) => {
          if (wroteItem) parts.push(' ');
          wroteItem = true;
          parts.push(text);
          if (literal !== undefined) {
            parts.push(` {${literal.length}}\r\n`);
            parts.push(literal);
          }
        };

        for (const rawItem of items) {
          const upper = rawItem.toUpperCase();
          if (upper === 'UID') {
            appendItem(`UID ${ensureMessageUid(msg)}`);
          } else if (upper === 'FLAGS') {
            appendItem(`FLAGS (${getMessageFlags(msg).join(' ')})`);
          } else if (upper === 'INTERNALDATE') {
            appendItem(`INTERNALDATE "${formatImapDate(msg.createdAtIso)}"`);
          } else if (upper === 'RFC822.SIZE') {
            const fullBuf = Buffer.from(buildFullRfc5322(msg), 'utf8');
            appendItem(`RFC822.SIZE ${Math.max(fullBuf.length, msg.rawSizeBytes || 0)}`);
          } else if (upper === 'ENVELOPE') {
            appendItem(`ENVELOPE ${buildEnvelope(msg)}`);
          } else if (upper === 'BODY[]' || upper === 'BODY.PEEK[]' || upper === 'RFC822') {
            if (!upper.includes('PEEK') && !session.readOnly) markSeen = true;
            const buf = Buffer.from(buildFullRfc5322(msg), 'utf8');
            appendItem(upper === 'RFC822' ? 'RFC822' : 'BODY[]', buf);
          } else if (upper === 'BODY[HEADER]' || upper === 'BODY.PEEK[HEADER]' || upper === 'RFC822.HEADER') {
            if (!upper.includes('PEEK') && upper !== 'RFC822.HEADER' && !session.readOnly) {
              markSeen = true;
            }
            const buf = Buffer.from(buildRfc5322Headers(msg), 'utf8');
            appendItem(upper === 'RFC822.HEADER' ? 'RFC822.HEADER' : 'BODY[HEADER]', buf);
          } else if (upper === 'BODY[TEXT]' || upper === 'BODY.PEEK[TEXT]' || upper === 'RFC822.TEXT') {
            if (!upper.includes('PEEK') && !session.readOnly) markSeen = true;
            const buf = Buffer.from(buildRfc5322Body(msg), 'utf8');
            appendItem(upper === 'RFC822.TEXT' ? 'RFC822.TEXT' : 'BODY[TEXT]', buf);
          } else {
            const hdrFieldsMatch = rawItem.match(/^BODY(\.PEEK)?\[HEADER\.FIELDS\s+\(([^)]*)\)\]$/i);
            if (hdrFieldsMatch) {
              if (!hdrFieldsMatch[1] && !session.readOnly) markSeen = true;
              const fieldNames = hdrFieldsMatch[2].trim().split(/\s+/).filter(Boolean);
              const buf = Buffer.from(buildRfc5322Headers(msg, fieldNames), 'utf8');
              appendItem(`BODY[HEADER.FIELDS (${fieldNames.join(' ')})]`, buf);
            }
          }
        }

        if (markSeen && !msg.read) {
          const flags = getMessageFlags(msg);
          flags.push('\\Seen');
          setMessageFlags(msg, flags);
        }

        writeRaw(session, `* ${seq} FETCH (`);
        for (const p of parts) writeRaw(session, p);
        writeRaw(session, ')\r\n');
      }
      writeLine(session, `${tag} OK ${isUid ? 'UID ' : ''}FETCH completed`);
      return;
    }

    if (cmd === 'STORE') {
      if (session.readOnly) {
        writeLine(session, `${tag} NO Mailbox is read-only`);
        return;
      }
      if (args.length < 3) {
        writeLine(session, `${tag} BAD STORE requires sequence set, action, and flags`);
        return;
      }
      const action = args[1].toUpperCase();
      const silent = action.endsWith('.SILENT');
      const baseAction = silent ? action.slice(0, -7) : action;
      const flagTokens = args[2].replace(/[()]/g, '').trim().split(/\s+/).filter(Boolean);
      const msgs = getMessagesInFolder(uid, activeFolder);
      const targets = selectMessagesBySet(msgs, args[0], isUid);

      for (const { seq, msg } of targets) {
        const current = new Set(getMessageFlags(msg));
        if (baseAction === 'FLAGS') {
          current.clear();
          for (const f of flagTokens) current.add(f);
        } else if (baseAction === '+FLAGS') {
          for (const f of flagTokens) current.add(f);
        } else if (baseAction === '-FLAGS') {
          for (const f of flagTokens) {
            for (const existing of Array.from(current)) {
              if (existing.toLowerCase() === f.toLowerCase()) current.delete(existing);
            }
          }
        } else {
          writeLine(session, `${tag} BAD Unsupported STORE mode`);
          return;
        }
        setMessageFlags(msg, current);
        if (!silent) {
          writeLine(
            session,
            `* ${seq} FETCH (UID ${ensureMessageUid(msg)} FLAGS (${getMessageFlags(msg).join(' ')}))`
          );
        }
      }
      writeLine(session, `${tag} OK ${isUid ? 'UID ' : ''}STORE completed`);
      return;
    }

    if (cmd === 'COPY' || cmd === 'MOVE') {
      if (cmd === 'MOVE' && session.readOnly) {
        writeLine(session, `${tag} NO Mailbox is read-only`);
        return;
      }
      if (args.length < 2) {
        writeLine(session, `${tag} BAD ${cmd} requires sequence set and target mailbox`);
        return;
      }
      const targetFolder = resolveCanonicalFolderName(uid, args[1]);
      if (!targetFolder) {
        writeLine(session, `${tag} NO [TRYCREATE] Target mailbox does not exist`);
        return;
      }
      const stdTarget = STANDARD_FOLDERS.find(
        (f) => f.name.toLowerCase() === targetFolder.toLowerCase()
      );
      const msgs = getMessagesInFolder(uid, activeFolder);
      const targets = selectMessagesBySet(msgs, args[0], isUid);

      if (cmd === 'COPY') {
        for (const { msg } of targets) {
          const cloneId = `msg_${crypto.randomBytes(10).toString('hex')}`;
          const cloned: ServerMailboxMessageRecord = {
            ...msg,
            id: cloneId,
            toAddresses: [...(msg.toAddresses || [])],
            ccAddresses: [...(msg.ccAddresses || [])],
            bccAddresses: [...(msg.bccAddresses || [])],
            references: [...(msg.references || [])],
            labels: msg.labels ? [...msg.labels] : undefined,
            spamReasons: [...(msg.spamReasons || [])],
            attachments: [...(msg.attachments || [])],
            imapFlags: [...getMessageFlags(msg)],
            imapUid: allocateImapUid(uid),
            folder: stdTarget ? stdTarget.folder : msg.folder,
            customFolder: stdTarget ? undefined : targetFolder,
            updatedAtIso: new Date().toISOString(),
          };
          persistentStore.mailboxMessages.push(cloned);
        }
        persistStoreSoon();
        writeLine(session, `${tag} OK ${isUid ? 'UID ' : ''}COPY completed`);
        return;
      }

      const movedSeqs: number[] = [];
      for (const { seq, msg } of targets) {
        msg.folder = stdTarget ? stdTarget.folder : msg.folder;
        msg.customFolder = stdTarget ? undefined : targetFolder;
        msg.imapUid = allocateImapUid(uid);
        msg.updatedAtIso = new Date().toISOString();
        movedSeqs.push(seq);
      }
      persistStoreSoon();
      for (let i = movedSeqs.length - 1; i >= 0; i -= 1) {
        writeLine(session, `* ${movedSeqs[i]} EXPUNGE`);
      }
      writeLine(session, `${tag} OK ${isUid ? 'UID ' : ''}MOVE completed`);
      return;
    }

    writeLine(session, `${tag} BAD Command not implemented or invalid`);
  };

  const attachSocketHandlers = (session: ImapSession) => {
    session.socket.on('data', (chunk: Buffer) => {
      resetIdleTimer(session, idleTimeoutMs);
      session.buffer = Buffer.concat([session.buffer, chunk]);
      if (session.buffer.length > MAX_LINE_BYTES) {
        writeLine(session, '* BYE Line too long');
        session.socket.destroy();
        return;
      }
      while (true) {
        const nlIdx = session.buffer.indexOf(0x0a);
        if (nlIdx < 0) break;
        const lineBuf = session.buffer.subarray(0, nlIdx);
        session.buffer = session.buffer.subarray(nlIdx + 1);
        const line = lineBuf.toString('utf8').replace(/\r$/, '');
        if (!line.trim()) continue;
        try {
          handleCommand(session, line);
        } catch {
          writeLine(session, '* BAD Internal server error');
        }
      }
    });
  };

  const onConnection = (socket: net.Socket | tls.TLSSocket) => {
    const remoteIp = socket.remoteAddress || 'unknown';
    const ipCount = connectionsByIp.get(remoteIp) || 0;
    if (openSockets.size >= maxConnections || ipCount >= maxPerIp) {
      socket.write('* BYE Server connection limit reached\r\n');
      socket.destroy();
      return;
    }

    openSockets.add(socket);
    connectionsByIp.set(remoteIp, ipCount + 1);
    serverStatus.activeConnections = openSockets.size;

    const session: ImapSession = {
      socket,
      remoteIp,
      tlsActive: socket instanceof tls.TLSSocket,
      authenticated: false,
      uid: null,
      loginEmail: null,
      selectedFolder: null,
      readOnly: false,
      awaitingPlainAuthTag: null,
      closed: false,
      buffer: Buffer.alloc(0),
      idleTimer: null,
    };

    const cleanup = () => {
      if (session.closed) return;
      session.closed = true;
      if (session.idleTimer) clearTimeout(session.idleTimer);
      openSockets.delete(socket);
      openSockets.delete(session.socket);
      const cur = connectionsByIp.get(remoteIp) || 1;
      if (cur <= 1) connectionsByIp.delete(remoteIp);
      else connectionsByIp.set(remoteIp, cur - 1);
      serverStatus.activeConnections = openSockets.size;
    };

    socket.on('close', cleanup);
    socket.on('error', cleanup);
    resetIdleTimer(session, idleTimeoutMs);
    attachSocketHandlers(session);

    const caps = buildCapabilityList(session, Boolean(tlsOptions), requireTls, allowInsecureLocal);
    writeLine(session, `* OK [CAPABILITY ${caps}] Varkyro IMAP4rev1 Server Ready`);
  };

  const server = implicitTls && tlsOptions
    ? tls.createServer(tlsOptions, onConnection)
    : net.createServer(onConnection);

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const boundPort = addr && typeof addr !== 'string' ? addr.port : port;
  activeServer = server;
  serverStatus = {
    running: true,
    host,
    port: boundPort,
    tlsEnabled: Boolean(tlsOptions),
    implicitTls,
    requireTls,
    activeConnections: 0,
    startedAtIso: new Date().toISOString(),
  };

  return getImapServerStatus();
}

export async function stopImapServer(): Promise<void> {
  if (!activeServer) {
    serverStatus.running = false;
    serverStatus.activeConnections = 0;
    return;
  }
  const srv = activeServer;
  activeServer = null;
  for (const sock of Array.from(openSockets)) {
    try {
      sock.destroy();
    } catch {
      // ignore
    }
  }
  openSockets.clear();
  connectionsByIp.clear();
  await new Promise<void>((resolve) => {
    srv.close(() => resolve());
  });
  serverStatus = {
    ...serverStatus,
    running: false,
    activeConnections: 0,
    startedAtIso: null,
  };
}
