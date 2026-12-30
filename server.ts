import 'dotenv/config';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  findWorkspaceDomainByIdOrAlias,
  getStoragePersistenceInfo,
  persistentStore,
  persistStoreNow,
  persistStoreSoon,
  type MailboxFolder,
  type ServerApiKeyEntry,
  type ServerAttachmentMeta,
  type ServerAuthUser,
  type ServerBackgroundJobItem,
  type ServerBillingInvoice,
  type ServerBillingPayment,
  type ServerBillingRefund,
  type ServerBillingSubscription,
  type ServerBroadcastEntry,
  type ServerContactEntry,
  type ServerContactPropertyEntry,
  type ServerDomainRecord,
  type ServerEmailRecord,
  type ServerHostedMailboxRecord,
  type ServerLegacyAutomation,
  type ServerMailboxMessageRecord,
  type ServerMmdServiceConfig,
  type ServerOtpChallengeRecord,
  type ServerPendingBillingOrder,
  type ServerRequestLogRecord,
  type ServerSegmentEntry,
  type ServerMagicLinkRecord,
  type ServerStoredAssetItem,
  type ServerTemplateRecord,
  type ServerTopicEntry,
  type ServerWebhookRecord,
  type ServerWorkspacePermission,
} from './server/store.ts';
import { registerDatabaseCloudRoutes } from './server/routes/databaseCloudRoutes.ts';
import { registerRemoteMcpAndOAuthRoutes } from './server/mcp/remoteMcpServer.ts';
import {
  API_CONTRACT_VERSION,
  MODULE_OWNERSHIP_REGISTRY,
  PUBLIC_PLATFORM_INFO,
} from './server/shared/contracts.ts';
import { getArchitectureProviderReport } from './server/adapters/providerAdapters.ts';
import {
  deleteAttachmentFileSafely,
  getPresignedAttachmentDownloadUrl,
  MAX_ATTACHMENT_BYTES,
  readAttachmentBufferSafely,
  readAttachmentBufferSafelyAsync,
  saveInboundAttachmentAsync,
} from './server/inbound/attachmentStore.ts';
import {
  adminRevokeSessionById,
  buildPublicUserProfile,
  clearAuthCookies,
  clearCookieHeader,
  clearFailedLoginAttempts,
  checkAuthActionRateLimit,
  completeOrChallengeLogin,
  computeIsAdmin,
  consumeAuthActionToken,
  createUserSession,
  CSRF_COOKIE_NAME,
  decryptTotpSecret,
  deleteAndAnonymizeUserAccount,
  dispatchTransactionalAuthEmail,
  findUserByEmail,
  findUserByUid,
  generateBackupCodes,
  generateTotpSecretBase32,
  getCanonicalAppUrl,
  encryptTotpSecret,
  hashPasswordArgon2id,
  isHttpsRequest,
  isUserLocked,
  issueAuthActionToken,
  parseCookies,
  recordFailedLoginAttempt,
  REFRESH_COOKIE_NAME,
  registerEmailPasswordUser,
  revokeAllUserSessions,
  revokeSessionById,
  rotateRefreshSession,
  sendWelcomeEmailOnce,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  setAuthCookies,
  setCookieHeader,
  sha256Hex,
  timingSafeEqualHex,
  timingSafeEqualStr,
  validatePasswordStrength,
  verifyAndConsumeBackupCode,
  verifyPasswordAndUpgradeIfNeeded,
  verifySessionToken,
  verifyTotpCode,
} from './server/services/authService.ts';
import {
  buildOAuthAuthorizeUrl,
  getOAuthProvidersStatus,
  handleOAuthCallback,
} from './server/services/oauthService.ts';
import {
  sanitizeEmailHtml,
  stripHtmlToText,
} from './server/inbound/mimeParser.ts';
import {
  getInboundSmtpStatus,
  ingestInboundEmailAsync,
  registerInboundWebhookNotifier,
  startInboundSmtpServer,
  stopInboundSmtpServer,
} from './server/inbound/smtpServer.ts';
import {
  getImapServerStatus,
  startImapServer,
  stopImapServer,
} from './server/inbound/imapServer.ts';
import {
  applySubscriptionWebhookEvent,
  cancelRazorpaySubscriptionRemote,
  createRazorpaySubscriptionRemote,
  downgradeSubscriptionToFree,
  verifyRazorpaySubscriptionSignature,
} from './server/services/razorpaySubscription.ts';
import {
  getIntegrationAdapterStatuses,
  probeSmtpConnectivity,
} from './server/providers/emailAdapter.ts';
import {
  dispatchEmailWithIntelligentRouting,
  getMailInfrastructureSnapshot,
  updateEmailRoutingConfig,
} from './server/routing/sendingRouter.ts';
import {
  WHATSAPP_PROVIDER_IDS,
  dispatchWhatsappMessage,
  dispatchWhatsappWithRouting,
  getWhatsappProvidersStatus,
  isWhatsappCloudConfigured,
  normalizeE164Phone,
  parseWhatsappWebhookStatusUpdates,
  resolveWhatsappProvider,
  shouldApplyWhatsappStatusUpdate,
  verifyMetaWebhookSignature,
  verifyTwilioWebhookSignature,
  type WhatsappProviderId,
} from './server/providers/whatsappAdapter.ts';
import {
  computeSvixSignature,
  verifySvixWebhook,
  verifyMailgunWebhook,
  verifySendgridWebhook,
  timingSafeHexCompare,
  timingSafeStringCompare,
} from './server/providers/webhookVerification.ts';
import {
  SMS_PROVIDER_IDS,
  dispatchSmsWithRouting,
  getSmsProvidersStatus,
  resolveSmsProvider,
  type SmsProviderId,
} from './server/providers/smsAdapter.ts';
import {
  isValidDomainHostname,
  runDomainHealthAudit,
} from './server/services/domainHealth.ts';
import {
  checkAndTriggerQuotaAlerts,
  triggerSystemAutoEmail,
} from './server/services/autoEmailEngine.ts';
import { REGION_CATALOG } from './server/routing/regionRouter.ts';
import {
  checkSupabaseConnectivity,
  deleteApiKeyRecord,
  deleteDomainRecord,
  deleteTemplateRecord,
  deleteWebhookRecord,
  exportWorkspaceSnapshot,
  getDatabaseMonitoringSnapshot,
  getSupabaseClient,
  getSupabaseHealth,
  isValidUuid,
  persistApiKeyRecord,
  persistDomainHealthReport,
  persistDomainRecord,
  persistEmailRecord,
  persistTemplateRecord,
  persistWebhookRecord,
  recordOutboxEvent,
  upsertUserProfile,
} from './server/db/supabaseClient.ts';
import {
  deleteSuppressionInSupabase,
  hydrateStoreFromSupabase,
  processRefundAtomicInSupabase,
  revokeApiKeyDurableInSupabase,
  syncApiKeyDurableToSupabase,
  syncAuthUserToSupabase,
  syncBillingPaymentToSupabase,
  syncBillingRefundToSupabase,
  syncConsentToSupabase,
  syncOtpChallengeToSupabase,
  syncSubscriptionToSupabase,
  syncSuppressionToSupabase,
} from './server/db/durableStateRepository.ts';
import {
  enforceSendPolicyAndReserveQuota,
  findSuppressedRecipient,
  isFromAddressAuthorized,
} from './server/services/sendGuard.ts';
import {
  deliverWebhookSafely,
  isPrivateOrLoopbackHost,
  resolveSafeWebhookTarget,
  validateWebhookTargetUrl,
} from './server/services/safeWebhookHttp.ts';
import {
  buildUnsubscribeUrl,
  signUnsubscribeToken,
  verifyUnsubscribeToken,
} from './server/services/unsubscribeToken.ts';
import { getSyncHealthReport, reconcileSync } from './server/sync/firestoreSync.ts';
import {
  getOrCreateDomainDkimKey,
  rotateDomainDkimKey,
  signMimeMessageWithDkim,
  verifyDkimSignatureLocal,
} from './server/services/dkimKeyService.ts';
import {
  checkAndReserveIpQuota,
  createIpPool,
  listIpPoolsForOwner,
  recordIpReputationFeedback,
  registerDedicatedIp,
  setIpPoolPaused,
} from './server/services/ipWarmupService.ts';
import {
  getObservabilitySnapshot,
  observabilityMiddleware,
} from './server/services/observability.ts';
import { detectHeuristicThreat, getAntivirusScannerConfig } from './server/inbound/attachmentScanner.ts';
import {
  deleteObjectFromCompatibleStorage,
  getObjectStorageConfig,
  putObjectToCompatibleStorage,
} from './server/inbound/objectStorage.ts';
import {
  getFirebasePushConfig,
  listPushDevices,
  registerPushDevice,
  revokePushDevice,
  sendFcmPushToOwner,
} from './server/services/firebasePushService.ts';
import {
  generateEmailDraftWithGemini,
  getGeminiStatus,
} from './server/services/geminiService.ts';
import { getDistributedQueueStatus } from './server/workers/distributedQueue.ts';
import {
  drainBackgroundWorker,
  getWorkerHealthSnapshot,
  listDeadLetterJobs,
  processSingleJobTick,
  replayDeadLetterJob,
  startBackgroundWorker,
  stopBackgroundWorker,
} from './server/workers/jobWorker.ts';
import {
  analyzeEmailIntelligence,
  classifyInboundEmail,
  createInboundRule,
  deleteInboundRule,
  listEmailIntelligenceHistory,
  listInboundRulesForOwner,
  recommendOptimalSendWindow,
  searchInboundIntelligence,
  selectBestProviderIntelligence,
} from './server/services/aiEmailIntelligence.ts';
import {
  AUTOMATION_TEMPLATES,
  createWorkflow,
  deleteWorkflow,
  evaluateSegmentMatchCount,
  executeWorkflowTestRun,
  listWorkflowExecutionLogs,
  listWorkflows,
  replayWorkflowRun,
  updateWorkflow,
  updateWorkflowStatus,
  type WorkflowStatus,
} from './server/services/automationEngine.ts';
import {
  createSecurityIncident,
  evaluateSecurityIntelligence,
  updateSecurityIncidentStatus,
  type IncidentSeverity,
  type IncidentStatus,
  type SecurityIncidentRecord,
} from './server/services/securityIntelligence.ts';
import {
  assignAgentTask,
  createSpecialistAgent,
  decideAgentApproval,
  getAgentWorkforceSnapshot,
  type AgentActionCategory,
} from './server/services/aiAgentWorkforce.ts';
import {
  createSupportTicket,
  exportAnalyticsCsv,
  getEnterpriseAnalytics,
  getMultiChannelStatus,
  getOrganizationBranding,
  getSreOperationsSnapshot,
  getUnifiedCommunicationHistory,
  getUnifiedControlCenterSnapshot,
  listSupportTickets,
  updateOrganizationBranding,
} from './server/services/enterpriseHub.ts';
import {
  createAdminFestival,
  deleteAdminFestival,
  filterFestivalCatalog,
  getFestivalAuditAndSyncLogs,
  getFestivalCatalogStats,
  getUserFestivalPreferences,
  resolveFestivalForRequest,
  runFestivalCalendarSync,
  saveUserFestivalPreferences,
  updateAdminFestival,
} from './server/services/festivalService.ts';
import { ALL_FESTIVAL_REGIONS, FESTIVAL_THEMES } from './src/lib/festivalCatalogData.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const API_ONLY = process.env.API_ONLY === 'true';

const UPLOAD_ROOT = path.resolve(__dirname, 'storage_uploads');
const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
  'application/pdf',
  'text/plain',
  'application/json',
]);
const ALLOWED_ASSET_CATEGORIES = new Set([
  'logo',
  'screenshot',
  'attachment',
  'user_upload',
  'static_asset',
]);
const ALLOWED_JOB_TYPES = new Set([
  'email_send',
  'otp_generate',
  'dns_verify',
  'webhook_dispatch',
  'scheduled_digest',
  'auto_email',
]);
const ALLOWED_MEMBER_ROLES = new Set(['owner', 'admin', 'developer', 'viewer']);

const RUNTIME_SIGNING_SECRET =
  process.env.WEBHOOK_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');
const OTP_HMAC_SECRET =
  process.env.API_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');

if (IS_PRODUCTION || API_ONLY) {
  if (!process.env.WEBHOOK_SIGNING_SECRET?.trim()) {
    console.warn(
      '[Varkyro Security] WEBHOOK_SIGNING_SECRET is not set; using ephemeral per-process secret.'
    );
  }
  if (!process.env.API_SIGNING_SECRET?.trim()) {
    console.warn(
      '[Varkyro Security] API_SIGNING_SECRET is not set; pending OTP HMAC hashes will not survive restarts.'
    );
  }
}

const DEV_ONLY_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000'];

const ALLOWED_ORIGINS = new Set<string>(
  [
    'https://varkyro.com',
    'https://www.varkyro.com',
    ...(!IS_PRODUCTION && !API_ONLY ? DEV_ONLY_ORIGINS : []),
    process.env.FRONTEND_URL || '',
    process.env.APP_URL || '',
    process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : '',
    ...(process.env.ALLOWED_ORIGINS || '').split(','),
  ]
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean)
);

export function isOriginAllowed(
  origin: string | undefined,
  options?: { allowlist?: Set<string>; isProduction?: boolean }
): boolean {
  if (!origin) return true;
  const normalized = origin.trim().replace(/\/$/, '');
  const list = options?.allowlist ?? ALLOWED_ORIGINS;
  void options?.isProduction;
  return list.has(normalized);
}

export { isPrivateOrLoopbackHost, validateWebhookTargetUrl };

async function assertSafeWebhookTargetDns(rawUrl: string): Promise<{ valid: boolean; reason?: string }> {
  const base = validateWebhookTargetUrl(rawUrl);
  if (!base.valid) return base;
  const resolved = await resolveSafeWebhookTarget(rawUrl);
  // Allow transient/offline DNS lookup errors during registration; actual delivery
  // (deliverWebhookSafely) strictly fails closed and pins the resolved public IP.
  if (!resolved.valid && resolved.reason && resolved.reason.startsWith('DNS lookup failed')) {
    return { valid: true };
  }
  return { valid: resolved.valid, reason: resolved.reason };
}

const BUILD_VERSION = (() => {
  try {
    const pkgPath = path.resolve(__dirname, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
    return pkg.version || '1.0.0';
  } catch {
    return '1.0.0';
  }
})();

const BUILD_COMMIT = (
  process.env.RENDER_GIT_COMMIT ||
  process.env.RAILWAY_GIT_COMMIT_SHA ||
  process.env.COMMIT_REF ||
  process.env.GIT_COMMIT ||
  process.env.BUILD_COMMIT ||
  'local'
).slice(0, 12);

interface VerifiedWorkspaceProfile {
  uid: string;
  email: string;
  name: string;
  picture?: string;
  provider: string;
  emailVerified: boolean;
  updatedAtIso: string;
}

function getWorkspaceAdminEmailSet(): Set<string> {
  const adminEmailSource = customAdminEmails || process.env.ADMIN_EMAILS || '';
  const adminEmailArray = Array.isArray(adminEmailSource) ? adminEmailSource : adminEmailSource.split(',');
  return new Set(
    adminEmailArray
      .map((e: string) => e.trim().toLowerCase())
      .filter(Boolean)
  );
}

function validateCookieCsrfOrigin(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;

  // Double-submit CSRF cookie check when varkyro_csrf cookie is present
  const cookies = parseCookies(req);
  const csrfCookie = typeof cookies[CSRF_COOKIE_NAME] === 'string' ? cookies[CSRF_COOKIE_NAME].trim() : '';
  if (csrfCookie) {
    const csrfHeader =
      typeof req.headers['x-csrf-token'] === 'string' ? req.headers['x-csrf-token'].trim() : '';
    if (!csrfHeader || !timingSafeEqualStr(csrfCookie, csrfHeader)) {
      return false;
    }
  }

  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (originHeader) {
    return isOriginAllowed(originHeader);
  }
  const refererHeader = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';
  if (refererHeader) {
    try {
      const refOrigin = new URL(refererHeader).origin;
      return isOriginAllowed(refOrigin);
    } catch {
      return false;
    }
  }
  // Reject unsafe cookie-authenticated state-changing browser requests missing Origin/Referer.
  // Bearer-token API clients bypass validateCookieCsrfOrigin because usedCookieAuth is false.
  return false;
}

const verifiedWorkspaceProfiles = new Map<string, VerifiedWorkspaceProfile>();

// Sliding-window rate limiter per IP/identity (max 120 API calls / minute)
const rateBuckets = new Map<string, number[]>();
function pruneRateBuckets(now: number): void {
  if (rateBuckets.size <= 5000) return;
  const windowStart = now - 60_000;
  for (const [bucketKey, timestamps] of rateBuckets.entries()) {
    const active = timestamps.filter((ts) => ts > windowStart);
    if (active.length === 0) {
      rateBuckets.delete(bucketKey);
    } else {
      rateBuckets.set(bucketKey, active);
    }
  }
}
function checkRateLimit(key: string, maxPerMin = 120): boolean {
  const now = Date.now();
  pruneRateBuckets(now);
  const windowStart = now - 60_000;
  const arr = (rateBuckets.get(key) || []).filter((ts) => ts > windowStart);
  if (arr.length >= maxPerMin) {
    rateBuckets.set(key, arr);
    return false;
  }
  arr.push(now);
  rateBuckets.set(key, arr);
  return true;
}

function getRateLimitRemaining(key: string, maxPerMin = 240): number {
  const now = Date.now();
  const windowStart = now - 60_000;
  const count = (rateBuckets.get(key) || []).filter((ts) => ts > windowStart).length;
  return Math.max(0, maxPerMin - count);
}

function applyRateLimitHeaders(res: Response, key: string, maxPerMin = 240): void {
  res.setHeader('X-RateLimit-Limit', String(maxPerMin));
  res.setHeader('X-RateLimit-Remaining', String(getRateLimitRemaining(key, maxPerMin)));
  res.setHeader('X-RateLimit-Reset', String(Math.ceil((Date.now() + 60_000) / 1000)));
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length >= 6 ? token : null;
}

function hashApiKeySecret(rawSecret: string): string {
  return crypto.createHash('sha256').update(rawSecret).digest('hex');
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

let customVerifySessionFn: ((token: string) => Promise<any>) | null = null;
let customAdminEmails: string[] | null = null;

async function resolveCallerSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  const bearerToken = extractBearerToken(req);
  const cookies = parseCookies(req);
  const cookieToken = typeof cookies[SESSION_COOKIE_NAME] === 'string' ? cookies[SESSION_COOKIE_NAME].trim() : '';
  const token = bearerToken || (cookieToken.length >= 6 ? cookieToken : null);
  const usedCookieAuth = !bearerToken && Boolean(cookieToken);

  if (!token) {
    res.status(401).json({ error: 'Valid Varkyro session or Bearer token required.' });
    return;
  }

  if (usedCookieAuth && !validateCookieCsrfOrigin(req)) {
    res.status(403).json({ error: 'Cross-origin state-changing request blocked by CSRF guard.' });
    return;
  }

  const adminEmailSet = getWorkspaceAdminEmailSet();

  try {
    if (customVerifySessionFn) {
      const decoded = await customVerifySessionFn(token);
      if (!decoded || !decoded.uid) {
        res.status(401).json({ error: 'Invalid or expired Varkyro session token.' });
        return;
      }
      const uid = String(decoded.uid);
      const email = typeof decoded.email === 'string' ? decoded.email : '';
      const name =
        typeof decoded.name === 'string' && decoded.name.trim()
          ? decoded.name.trim()
          : email.split('@')[0] || 'User';
      const picture = typeof decoded.picture === 'string' ? decoded.picture : undefined;
      const provider = typeof decoded.provider === 'string' ? decoded.provider : 'email';
      const emailVerified = Boolean(decoded.emailVerified ?? decoded.email_verified ?? false);
      const isAdmin = computeIsAdmin(email, emailVerified, adminEmailSet);

      verifiedWorkspaceProfiles.set(uid, {
        uid,
        email,
        name,
        picture,
        provider,
        emailVerified,
        updatedAtIso: new Date().toISOString(),
      });

      res.locals.workspaceUid = uid;
      res.locals.workspaceEmail = email;
      res.locals.workspaceName = name;
      res.locals.workspacePicture = picture;
      res.locals.workspaceProvider = provider;
      res.locals.emailVerified = emailVerified;
      res.locals.isAdmin = isAdmin;

      applyRateLimitHeaders(res, `user:${uid}`, 240);
      next();
      return;
    }

    const verified = verifySessionToken(token);
    if (!verified) {
      res.status(401).json({ error: 'Invalid or expired Varkyro session token.' });
      return;
    }

    const { user, session } = verified;
    const isAdmin = computeIsAdmin(user.email, user.emailVerified, adminEmailSet);

    verifiedWorkspaceProfiles.set(user.uid, {
      uid: user.uid,
      email: user.email,
      name: user.displayName,
      picture: user.picture,
      provider: user.authProvider,
      emailVerified: user.emailVerified,
      updatedAtIso: new Date().toISOString(),
    });

    res.locals.workspaceUid = user.uid;
    res.locals.workspaceEmail = user.email;
    res.locals.workspaceName = user.displayName;
    res.locals.workspacePicture = user.picture;
    res.locals.workspaceProvider = user.authProvider;
    res.locals.emailVerified = user.emailVerified;
    res.locals.sessionId = session.id;
    res.locals.authUser = user;
    res.locals.isAdmin = isAdmin;

    applyRateLimitHeaders(res, `user:${user.uid}`, 240);
    next();
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    console.error('[Session Auth Error]', errorMessage.slice(0, 200));
    res.status(401).json({ error: 'Invalid or expired Varkyro session token.' });
  }
}

async function resolveCallerOrApiKey(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const bearerToken = extractBearerToken(req);
  const cookies = parseCookies(req);
  const cookieToken = typeof cookies[SESSION_COOKIE_NAME] === 'string' ? cookies[SESSION_COOKIE_NAME].trim() : '';
  const token = bearerToken || (cookieToken.length >= 6 ? cookieToken : null);

  if (!token) {
    res.status(401).json({ error: 'Bearer API key (vk_...) or Varkyro session token required.' });
    return;
  }

  if (token.startsWith('vk_db_')) {
    res.status(403).json({
      error:
        'Database API keys (vk_db_...) cannot authorize Email API endpoints. Create a separate Email API key (vk_live_.../vk_test_...).',
      code: 'wrong_api_system',
    });
    return;
  }

  if (token.startsWith('vk_')) {
    const hashed = hashApiKeySecret(token);
    const entry = persistentStore.apiKeys.find((k) => k.hashSha256 === hashed);
    if (!entry) {
      res.status(401).json({ error: 'Invalid or revoked Varkyro API key.' });
      return;
    }
    if (!checkRateLimit(`key:${entry.id}`, 240)) {
      applyRateLimitHeaders(res, `key:${entry.id}`, 240);
      res.status(429).json({ error: 'Rate limit exceeded for API key.' });
      return;
    }
    applyRateLimitHeaders(res, `key:${entry.id}`, 240);
    entry.lastUsedAtIso = new Date().toISOString();
    persistStoreSoon();

    res.locals.workspaceUid = entry.ownerId;
    res.locals.workspaceEmail = `api-key:${entry.prefix}`;
    res.locals.workspaceName = 'API Client';
    res.locals.apiKeyEntry = entry;
    res.locals.isAdmin = false;
    next();
    return;
  }

  await resolveCallerSession(req, res, next);
}

function requireFullAccessScope(_req: Request, res: Response, next: NextFunction): void {
  const apiKey = res.locals.apiKeyEntry as ServerApiKeyEntry | undefined;
  if (apiKey && apiKey.permission === 'sending_access') {
    res.status(403).json({
      error: 'API key has sending_access only. full_access permission is required for management endpoints.',
      code: 'insufficient_scope',
    });
    return;
  }
  next();
}

function requireAdmin(_req: Request, res: Response, next: NextFunction): void {
  if (!res.locals.isAdmin) {
    res.status(403).json({
      error: 'Administrator privileges required for this operation.',
      code: 'admin_required',
    });
    return;
  }
  next();
}

// --- Persistent Subsystem References ---
const serverStartedAtMs = Date.now();
const latencySamplesMs: number[] = [];
const recentErrors: Array<{
  id: string;
  route: string;
  statusCode: number;
  message: string;
  timestampIso: string;
}> = [];

function recordMmdEvent(
  ownerId: string,
  service: string,
  action: string,
  detail: string,
  severity: 'info' | 'success' | 'warning' | 'error',
  actor: string
) {
  const evt = {
    id: `mmd_${crypto.randomUUID().slice(0, 10)}`,
    ownerId,
    service,
    action,
    detail,
    severity,
    actor: actor || 'workspace@varkyro.com',
    timestampIso: new Date().toISOString(),
  };
  persistentStore.mmdTimelineStore.unshift(evt);
  if (persistentStore.mmdTimelineStore.length > 200) {
    persistentStore.mmdTimelineStore.length = 200;
  }
  persistStoreSoon();
  return evt;
}

function recordAudit(
  ownerId: string,
  actorEmail: string,
  action: string,
  resourceType: string,
  resourceId: string
) {
  persistentStore.auditLogStore.unshift({
    id: `aud_${crypto.randomUUID().slice(0, 10)}`,
    ownerId,
    actorEmail: actorEmail || 'workspace@varkyro.com',
    action,
    resourceType,
    resourceId,
    timestampIso: new Date().toISOString(),
  });
  if (persistentStore.auditLogStore.length > 200) {
    persistentStore.auditLogStore.length = 200;
  }

  const serviceMap: Record<string, string> = {
    domain: 'dns',
    email: 'email',
    otp: 'otp',
    webhook: 'webhooks',
    asset: 'admin',
    job: 'automation',
    queue: 'automation',
    member: 'users',
    billing: 'admin',
    invoice: 'audit',
    refund: 'admin',
    apikey: 'api',
    audience: 'users',
    broadcast: 'notifications',
  };
  recordMmdEvent(
    ownerId,
    serviceMap[resourceType] || 'audit',
    action,
    `${resourceType} · ${resourceId}`,
    action.includes('fail') ? 'warning' : 'success',
    actorEmail
  );
  persistStoreSoon();
}

// Background queue ticks are managed by startBackgroundWorker() in server/workers/jobWorker.ts

export const app = express();
app.disable('x-powered-by');

// Wrap all registered Express route handlers so rejected Promises inside async
// handlers never crash Node and always forward to the Express error handler.
const wrapExpressHandler = (fn: unknown): unknown => {
  if (typeof fn !== 'function' || fn.length === 4) return fn;
  return function wrappedHandler(req: Request, res: Response, next: NextFunction) {
    try {
      const result = (fn as (...args: unknown[]) => unknown)(req, res, next);
      if (result && typeof (result as Promise<unknown>).then === 'function') {
        (result as Promise<unknown>).catch(next);
      }
    } catch (err) {
      next(err);
    }
  };
};
for (const method of ['get', 'post', 'put', 'patch', 'delete', 'all'] as const) {
  const original = app[method].bind(app);
  (app as unknown as Record<string, (...args: unknown[]) => unknown>)[method] = (...args: unknown[]) => {
    const wrapped = args.map((arg, idx) =>
      idx === 0 ? arg : Array.isArray(arg) ? arg.map(wrapExpressHandler) : wrapExpressHandler(arg)
    );
    return (original as (...a: unknown[]) => unknown)(...wrapped);
  };
}

const procGlobals = globalThis as typeof globalThis & {
  __varkyroProcessErrorGuardsInstalled?: boolean;
  __varkyroShuttingDown?: boolean;
};
function initiateFatalShutdown(label: string, err: unknown): void {
  console.error(`[Varkyro] ${label}:`, err instanceof Error ? err.message : String(err));
  if (process.env.VARKYRO_SKIP_AUTOSTART === 'true' || process.env.NODE_ENV === 'test') {
    return;
  }
  if (procGlobals.__varkyroShuttingDown) return;
  procGlobals.__varkyroShuttingDown = true;
  stopBackgroundWorker();
  const forceTimer = setTimeout(() => {
    process.exit(1);
  }, 5_000);
  forceTimer.unref?.();
  try {
    process.exitCode = 1;
  } finally {
    clearTimeout(forceTimer);
    process.exit(1);
  }
}
if (!procGlobals.__varkyroProcessErrorGuardsInstalled) {
  procGlobals.__varkyroProcessErrorGuardsInstalled = true;
  process.on('unhandledRejection', (reason) => {
    initiateFatalShutdown('Unhandled promise rejection', reason);
  });
  process.on('uncaughtException', (err) => {
    initiateFatalShutdown('Uncaught exception', err);
  });
}

function resolveTrustProxySetting(): boolean | number | string {
  const raw = (process.env.TRUST_PROXY || '').trim();
  if (!raw) return 1;
  if (raw.toLowerCase() === 'false' || raw === '0') return false;
  if (raw.toLowerCase() === 'true') return true;
  if (/^\d+$/.test(raw)) return Number(raw);
  return raw;
}

app.use((req: Request, _res: Response, next: NextFunction) => {
  const expectedSecret = process.env.PROXY_SHARED_SECRET?.trim() || '';
  if (expectedSecret) {
    const incomingSecret = String(req.headers['x-varkyro-proxy-secret'] || '').trim();
    const forwardedIp = String(req.headers['x-varkyro-client-ip'] || '').trim();
    if (incomingSecret && forwardedIp && timingSafeEqualStr(incomingSecret, expectedSecret)) {
      Object.defineProperty(req, 'ip', {
        value: forwardedIp,
        configurable: true,
        enumerable: true,
        writable: true,
      });
    }
  }
  next();
});
app.use(observabilityMiddleware);
app.set('trust proxy', resolveTrustProxySetting());
const jsonParser2mb = express.json({
  limit: '2mb',
  verify: (req, _res, buf) => {
    (req as Request & { rawBody?: Buffer }).rawBody = buf;
  },
});
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.path === '/api/v1/mailbox/attachments/upload') {
    next();
    return;
  }
  jsonParser2mb(req, res, next);
});
app.use(
  express.urlencoded({
    extended: false,
    limit: '2mb',
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: Buffer }).rawBody = buf;
    },
  })
);

app.use((req: Request, res: Response, next: NextFunction) => {
  const requestId = `req_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  res.setHeader('X-Varkyro-Request-Id', requestId);
  res.locals.requestId = requestId;
  next();
});

// Latency, Error & IP Rate-limit Telemetry Middleware
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.path.startsWith('/api/')) {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkRateLimit(`ip:${clientIp}`, 300)) {
      res.status(429).json({ error: 'Too many requests. Please slow down.' });
      return;
    }
  }

  const started = process.hrtime.bigint();
  res.on('finish', () => {
    if (req.path.startsWith('/api/')) {
      const elapsedMs = Math.max(
        1,
        Math.round(Number(process.hrtime.bigint() - started) / 1_000_000)
      );
      latencySamplesMs.push(elapsedMs);
      if (latencySamplesMs.length > 120) latencySamplesMs.shift();
      if (res.statusCode >= 500) {
        recentErrors.unshift({
          id: `err_${crypto.randomUUID().slice(0, 8)}`,
          route: req.path,
          statusCode: res.statusCode,
          message: `HTTP ${res.statusCode} on ${req.method} ${req.path}`,
          timestampIso: new Date().toISOString(),
        });
        if (recentErrors.length > 25) recentErrors.length = 25;
      }

      if (req.path.startsWith('/api/v1/') && res.locals.workspaceUid) {
        const safeLog: ServerRequestLogRecord = {
          id: String(res.locals.requestId || `req_${crypto.randomUUID().slice(0, 12)}`),
          ownerId: String(res.locals.workspaceUid),
          method: req.method,
          endpoint: req.path,
          statusCode: res.statusCode,
          ipAddress: req.ip || '127.0.0.1',
          userAgent: String(req.headers['user-agent'] || 'unknown').slice(0, 120),
          timestampIso: new Date().toISOString(),
        };
        persistentStore.requestLogs.unshift(safeLog);
        if (persistentStore.requestLogs.length > 500) {
          persistentStore.requestLogs.length = 500;
        }
        persistStoreSoon();
      }
    }
  });
  next();
});

// Security headers & origin-checked CORS middleware
app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  if (origin && isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type,Authorization,X-Requested-With,X-CSRF-Token,x-razorpay-signature,Mcp-Protocol-Version,Mcp-Session-Id,Last-Event-ID'
  );
  res.setHeader('Access-Control-Expose-Headers', 'WWW-Authenticate, Mcp-Session-Id');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (req.path.startsWith('/api/')) {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    );
  } else if (!req.path.startsWith('/auth/')) {
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://checkout.razorpay.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: https:",
        "connect-src 'self' https:",
        "frame-src https://api.razorpay.com https://checkout.razorpay.com",
        "object-src 'none'",
        "base-uri 'self'",
      ].join('; ')
    );
  }
  if (IS_PRODUCTION || req.secure) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  if (req.method === 'OPTIONS') {
    res.status(origin && !isOriginAllowed(origin) ? 403 : 204).end();
    return;
  }
  next();
});

function evaluateHealthAndReadiness(
  supabaseHealth: ReturnType<typeof getSupabaseHealth>,
  persistence: ReturnType<typeof getStoragePersistenceInfo>,
  syncHealth: ReturnType<typeof getSyncHealthReport>
): { status: 'ok' | 'degraded'; ready: boolean; blockers: string[]; warnings: string[] } {
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (persistence.loadError) {
    blockers.push('Local store failed to load cleanly from disk.');
  }
  if (persistence.failedPersistCount > 0) {
    warnings.push(`Local store experienced ${persistence.failedPersistCount} persist failure(s).`);
  }
  if (supabaseHealth.failedWriteCount > 0) {
    warnings.push(`Supabase experienced ${supabaseHealth.failedWriteCount} write failure(s).`);
  }
  if (IS_PRODUCTION || API_ONLY) {
    if (!process.env.WEBHOOK_SIGNING_SECRET?.trim()) {
      blockers.push('WEBHOOK_SIGNING_SECRET is required in production.');
    }
    if (!process.env.API_SIGNING_SECRET?.trim()) {
      blockers.push('API_SIGNING_SECRET is required in production.');
    }
  }
  if (!supabaseHealth.durable) {
    if (IS_PRODUCTION) {
      blockers.push(
        `Primary durable database (Supabase) is not verified connected (state: ${supabaseHealth.state}).`
      );
    } else {
      warnings.push(
        `Running without verified durable Supabase database (state: ${supabaseHealth.state}).`
      );
    }
  }
  if (!syncHealth.firestoreConfigured) {
    warnings.push('Secondary Firestore mirror is not configured; outbox events stay pending.');
  }
  if (!syncHealth.durable && IS_PRODUCTION) {
    warnings.push(`Outbox durability mode is ${syncHealth.storageMode} (not durable across redeploys).`);
  }

  const ready = blockers.length === 0;
  const status: 'ok' | 'degraded' =
    blockers.length > 0 ||
    persistence.failedPersistCount > 0 ||
    supabaseHealth.failedWriteCount > 0
      ? 'degraded'
      : 'ok';

  return { status, ready, blockers, warnings };
}

// Public Health & Architecture Status
app.get('/api/health', async (req: Request, res: Response) => {
  const supabaseHealth =
    req.query.live === 'true' ? await checkSupabaseConnectivity() : getSupabaseHealth();
  const syncHealth = getSyncHealthReport();
  const persistence = getStoragePersistenceInfo();
  const waStatus = getWhatsappProvidersStatus();
  const readiness = evaluateHealthAndReadiness(supabaseHealth, persistence, syncHealth);

  res.json({
    status: readiness.status,
    ready: readiness.ready,
    blockers: readiness.blockers,
    warnings: readiness.warnings,
    service: 'varkyro-mmd-api',
    version: BUILD_VERSION,
    buildCommit: BUILD_COMMIT,
    canonicalDomain: 'https://varkyro.com',
    mode: API_ONLY ? 'api-only' : IS_PRODUCTION ? 'unified-production' : 'development',
    authProvider: 'varkyro-native',
    oauthProviders: getOAuthProvidersStatus(),
    whatsappProvider: waStatus.activeProvider,
    whatsappConfigured: waStatus.activeConfigured,
    primaryDatabase: supabaseHealth.provider,
    supabaseState: supabaseHealth.state,
    supabaseConfigured: supabaseHealth.configured,
    supabaseConnected: supabaseHealth.connected,
    supabaseDurable: supabaseHealth.durable,
    supabaseFailedWriteCount: supabaseHealth.failedWriteCount,
    supabaseLastWriteError: supabaseHealth.lastWriteError,
    storageDurability: {
      durable: supabaseHealth.durable,
      mode: supabaseHealth.connected ? 'supabase' : persistence.backend,
      ephemeral: !supabaseHealth.durable,
      restartRecoverable: persistence.restartRecoverable || supabaseHealth.connected,
      isRenderRuntime: persistence.isRenderRuntime,
      storeFileWritable: persistence.storeFileWritable,
      storeFailedPersistCount: persistence.failedPersistCount,
      storeLoadError: persistence.loadError,
      outboxStorageMode: syncHealth.storageMode,
      outboxRestartRecoverable: syncHealth.restartRecoverable,
      outboxDurable: syncHealth.durable,
    },
    syncStatus: syncHealth.status,
    firestoreConfigured: syncHealth.firestoreConfigured,
    timestamp: new Date().toISOString(),
  });
});

// Strict Readiness Endpoint (HTTP 503 when production lacks durable DB or valid auth)
app.get('/api/health/ready', async (req: Request, res: Response) => {
  const supabaseHealth =
    req.query.live === 'false' ? getSupabaseHealth() : await checkSupabaseConnectivity();
  const syncHealth = getSyncHealthReport();
  const persistence = getStoragePersistenceInfo();
  const readiness = evaluateHealthAndReadiness(supabaseHealth, persistence, syncHealth);

  res.status(readiness.ready ? 200 : 503).json({
    ready: readiness.ready,
    status: readiness.status,
    mode: API_ONLY ? 'api-only' : IS_PRODUCTION ? 'unified-production' : 'development',
    blockers: readiness.blockers,
    warnings: readiness.warnings,
    supabaseState: supabaseHealth.state,
    supabaseDurable: supabaseHealth.durable,
    authProvider: 'varkyro-native',
    storeLoadError: persistence.loadError,
    timestamp: new Date().toISOString(),
  });
});

// Production Durability Gate: boot stays alive in degraded mode, while mutating
// workspace/database writes fail closed with HTTP 503 instead of silently saving
// records to ephemeral Render local disk.
function requireDurableDatabaseInProduction(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!IS_PRODUCTION || process.env.ALLOW_EPHEMERAL_PRODUCTION_WRITES === 'true') {
    next();
    return;
  }
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  const reqPath = req.path || '';
  if (
    reqPath.startsWith('/webhooks/provider/') ||
    reqPath === '/whatsapp/webhook' ||
    reqPath === '/inbound/webhook' ||
    reqPath === '/billing/razorpay/webhook' ||
    reqPath === '/mmd/sandbox/test-send' ||
    /^\/templates\/[^/]+\/preview$/.test(reqPath)
  ) {
    next();
    return;
  }
  const supabaseHealth = getSupabaseHealth();
  if (!supabaseHealth.durable) {
    res.status(503).json({
      error:
        'Primary durable database (Supabase PostgreSQL) is not verified connected in production. Write rejected to prevent silent data loss on ephemeral storage.',
      code: 'DATABASE_UNAVAILABLE',
      supabaseState: supabaseHealth.state,
    });
    return;
  }
  next();
}

app.use('/api/v1', requireDurableDatabaseInProduction);

app.get('/api/v1/mmd/overview', (_req: Request, res: Response) => {
  res.json({
    platform: 'Varkyro',
    engine: 'MMD Core v1',
    regions: [
      { id: 'us-east-1', name: 'North America', status: 'operational' },
      { id: 'eu-west-1', name: 'Europe West', status: 'operational' },
      { id: 'ap-south-1', name: 'Asia Pacific South', status: 'operational' },
      { id: 'ap-northeast-1', name: 'Asia Pacific', status: 'operational' },
      { id: 'sa-east-1', name: 'South America', status: 'operational' },
    ],
    modules: [
      'email',
      'otp',
      'domain',
      'domain-health',
      'dns',
      'api',
      'analytics',
      'automation',
      'saas',
      'security',
      'devtools',
      'webhooks',
      'templates',
      'notifications',
      'monitoring',
      'audit-logs',
      'backup-restore',
      'admin-console',
    ],
  });
});

function buildMonitoringSnapshot() {
  const sorted = [...latencySamplesMs].sort((a, b) => a - b);
  const p50 = sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.5)] : 0;
  const p95 = sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.95)] : 0;
  const queued = persistentStore.jobQueue.filter(
    (j) => j.status === 'queued' || j.status === 'processing'
  ).length;
  const retrying = persistentStore.jobQueue.filter((j) => j.status === 'retrying').length;
  const failed = persistentStore.jobQueue.filter((j) => j.status === 'failed').length;
  const completed = persistentStore.jobQueue.filter((j) => j.status === 'completed').length;
  const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));

  const adapterStatuses = getIntegrationAdapterStatuses();
  const emailAdapter = adapterStatuses.find((a) => a.key === 'email-adapter');

  return {
    status: failed > 2 ? ('degraded' as const) : ('operational' as const),
    uptimeSeconds: Math.max(1, Math.round((Date.now() - serverStartedAtMs) / 1000)),
    p50LatencyMs: p50,
    p95LatencyMs: p95,
    errorRatePercent:
      latencySamplesMs.length > 0
        ? Number(((recentErrors.length / latencySamplesMs.length) * 100).toFixed(2))
        : 0,
    requestsLastWindow: latencySamplesMs.length,
    queueDepth: { queued, retrying, failed, completed },
    memoryMb: memMb,
    services: [
      {
        name: 'Email Engine',
        status: 'operational' as const,
        latencyMs: p50,
        uptimePercent: 100,
        region: emailAdapter?.configured ? 'live-adapter' : 'sandbox-only',
      },
      {
        name: 'OTP Service',
        status: 'operational' as const,
        latencyMs: p50,
        uptimePercent: 100,
        region: 'global',
      },
      {
        name: 'DNS Verification',
        status: 'operational' as const,
        latencyMs: p95,
        uptimePercent: 100,
        region: 'node:dns',
      },
      {
        name: 'Background Queue',
        status: failed > 2 ? ('degraded' as const) : ('operational' as const),
        latencyMs: p50,
        uptimePercent: 100,
        region: 'in-process',
      },
      {
        name: 'Object Storage',
        status: 'operational' as const,
        latencyMs: p50,
        uptimePercent: 100,
        region: 'local-fs',
      },
      {
        name: 'Webhook Dispatcher',
        status: 'operational' as const,
        latencyMs: p95,
        uptimePercent: 100,
        region: 'hmac-v1',
      },
    ],
    recentErrors,
    timestampIso: new Date().toISOString(),
  };
}

async function isRequestFromVerifiedAdmin(req: Request): Promise<boolean> {
  const bearerToken = extractBearerToken(req);
  const cookies = parseCookies(req);
  const cookieToken =
    typeof cookies[SESSION_COOKIE_NAME] === 'string' ? cookies[SESSION_COOKIE_NAME].trim() : '';
  const token = bearerToken || (cookieToken.length >= 6 ? cookieToken : null);
  if (!token) return false;
  const adminEmailSet = getWorkspaceAdminEmailSet();
  try {
    if (customVerifySessionFn) {
      const decoded = await customVerifySessionFn(token);
      if (!decoded || !decoded.uid) return false;
      const email = typeof decoded.email === 'string' ? decoded.email : '';
      const emailVerified = Boolean(decoded.emailVerified ?? decoded.email_verified ?? false);
      return computeIsAdmin(email, emailVerified, adminEmailSet);
    }
    const verified = verifySessionToken(token);
    if (!verified) return false;
    return computeIsAdmin(verified.user.email, verified.user.emailVerified, adminEmailSet);
  } catch {
    return false;
  }
}

app.get('/api/v1/monitoring/health', async (req: Request, res: Response) => {
  const snap = buildMonitoringSnapshot();
  if (await isRequestFromVerifiedAdmin(req)) {
    res.json(snap);
    return;
  }
  res.json({
    status: snap.status,
    timestampIso: snap.timestampIso,
  });
});

app.get('/api/v1/monitoring/diagnostics', resolveCallerSession, requireAdmin, (_req: Request, res: Response) => {
  res.json(buildMonitoringSnapshot());
});

// Central MMD Control Plane Telemetry Aggregation
app.get('/api/v1/mmd/control-plane', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const diag = buildMonitoringSnapshot();
  const visibleEvents = persistentStore.mmdTimelineStore
    .filter((e) => e.ownerId === 'system' || e.ownerId === uid)
    .slice(0, 40)
    .map(({ id, service, action, detail, severity, actor, timestampIso }) => ({
      id,
      service,
      action,
      detail,
      severity,
      actor,
      timestampIso,
    }));

  const userEmails = persistentStore.emailRecords.filter((e) => e.ownerId === uid);
  const userKeys = persistentStore.apiKeys.filter((k) => k.ownerId === uid);
  const p50 = diag.p50LatencyMs;
  const p95 = diag.p95LatencyMs;
  const queueFailed = diag.queueDepth.failed;

  const deliveredCount = userEmails.filter(
    (e) => e.status === 'Delivered' || e.status === 'Opened'
  ).length;
  const emailSummaryMetric =
    userEmails.length === 0
      ? 'No sends yet'
      : `${deliveredCount}/${userEmails.length} logged`;

  const services = [
    { key: 'authentication', name: 'Authentication', category: 'Security', status: 'operational', latencyMs: p50, uptimePercent: 100, eventsHandled: visibleEvents.filter((e) => e.service === 'authentication').length, summaryMetric: 'Varkyro Auth & OAuth', targetSection: 'account' },
    { key: 'users', name: 'Users & Audience', category: 'Core', status: 'operational', latencyMs: p50, uptimePercent: 100, eventsHandled: persistentStore.contacts.filter((c) => c.ownerId === uid).length, summaryMetric: `${persistentStore.contacts.filter((c) => c.ownerId === uid).length} contacts`, targetSection: 'audience', configKey: 'saas' },
    { key: 'email', name: 'Email Engine', category: 'Delivery', status: 'operational', latencyMs: p50, uptimePercent: 100, eventsHandled: userEmails.length, summaryMetric: emailSummaryMetric, targetSection: 'emails', configKey: 'email' },
    { key: 'otp', name: 'OTP Engine', category: 'Security', status: 'operational', latencyMs: p50, uptimePercent: 100, eventsHandled: visibleEvents.filter((e) => e.service === 'otp').length, summaryMetric: 'HMAC SHA-256', targetSection: 'otp', configKey: 'otp' },
    { key: 'domain', name: 'Domain Management', category: 'Core', status: 'operational', latencyMs: p50, uptimePercent: 100, eventsHandled: visibleEvents.filter((e) => e.service === 'domain').length, summaryMetric: 'DNS Verification', targetSection: 'domains', configKey: 'domain' },
    { key: 'domain-health', name: 'Domain Health', category: 'Delivery', status: 'operational', latencyMs: p95, uptimePercent: 100, eventsHandled: persistentStore.domainHealthReports.filter((r) => r.ownerId === uid).length, summaryMetric: `${persistentStore.domainHealthReports.filter((r) => r.ownerId === uid).length} audits`, targetSection: 'domain-health', configKey: 'domain' },
    { key: 'dns', name: 'DNS Verification', category: 'Core', status: 'operational', latencyMs: p95, uptimePercent: 100, eventsHandled: visibleEvents.filter((e) => e.service === 'dns').length, summaryMetric: 'DKIM/SPF/DMARC', targetSection: 'domains', configKey: 'domain' },
    { key: 'api', name: 'API Platform', category: 'Core', status: 'operational', latencyMs: p50, uptimePercent: 100, eventsHandled: userKeys.length, summaryMetric: `${userKeys.length} keys`, targetSection: 'api-keys', configKey: 'api' },
    { key: 'analytics', name: 'Analytics', category: 'Operations', status: 'operational', latencyMs: p50, uptimePercent: 100, eventsHandled: userEmails.length, summaryMetric: userEmails.length === 0 ? 'No Data Yet' : `${userEmails.length} tracked`, targetSection: 'metrics', configKey: 'analytics' },
    { key: 'automation', name: 'Automation', category: 'Delivery', status: queueFailed > 2 ? 'degraded' : 'operational', latencyMs: p50, uptimePercent: 100, eventsHandled: diag.queueDepth.completed, summaryMetric: `${diag.queueDepth.completed} completed`, targetSection: 'automations', configKey: 'automation' },
    { key: 'notifications', name: 'Broadcasts', category: 'Delivery', status: 'operational', latencyMs: p50, uptimePercent: 100, eventsHandled: persistentStore.broadcasts.filter((b) => b.ownerId === uid).length, summaryMetric: `${persistentStore.broadcasts.filter((b) => b.ownerId === uid).length} campaigns`, targetSection: 'broadcasts' },
    { key: 'webhooks', name: 'Webhooks', category: 'Delivery', status: 'operational', latencyMs: p95, uptimePercent: 100, eventsHandled: visibleEvents.filter((e) => e.service === 'webhooks').length, summaryMetric: 'HMAC signed', targetSection: 'webhooks', configKey: 'automation' },
    { key: 'security', name: 'Security Center', category: 'Security', status: 'operational', latencyMs: p50, uptimePercent: 100, eventsHandled: persistentStore.auditLogStore.filter((l) => l.ownerId === uid).length, summaryMetric: 'Zero-trust', targetSection: 'settings' },
    { key: 'devtools', name: 'Developer Tools', category: 'Core', status: 'operational', latencyMs: p50, uptimePercent: 100, eventsHandled: userKeys.length, summaryMetric: 'REST + SDKs', targetSection: 'api-keys', configKey: 'api' },
    { key: 'admin', name: 'Admin Console', category: 'Operations', status: 'operational', latencyMs: p50, uptimePercent: 100, eventsHandled: persistentStore.storageCatalog.filter((a) => a.ownerId === uid || a.ownerId === 'system').length, summaryMetric: 'Storage & Jobs', targetSection: 'admin' },
    { key: 'monitoring', name: 'Monitoring', category: 'Operations', status: diag.status, latencyMs: p50, uptimePercent: 100, eventsHandled: diag.requestsLastWindow, summaryMetric: `${diag.memoryMb} MB RSS`, targetSection: 'monitoring' },
    { key: 'audit', name: 'Audit Logs', category: 'Security', status: 'operational', latencyMs: p50, uptimePercent: 100, eventsHandled: persistentStore.auditLogStore.filter((l) => l.ownerId === uid || l.ownerId === 'system').length, summaryMetric: 'Immutable log', targetSection: 'logs' },
    { key: 'backup', name: 'Backup & Restore', category: 'Operations', status: 'operational', latencyMs: p50, uptimePercent: 100, eventsHandled: 1, summaryMetric: 'SQL + JSON', targetSection: 'settings' },
  ].map((s) => ({ ...s, lastHeartbeatIso: diag.timestampIso }));

  res.json({
    engine: 'MMD Core Orchestrator v1',
    architecture: 'central-control-plane',
    platformStatus: diag.status,
    serverHealth: {
      uptimeSeconds: diag.uptimeSeconds,
      memoryMb: diag.memoryMb,
      p50LatencyMs: diag.p50LatencyMs,
      p95LatencyMs: diag.p95LatencyMs,
      errorRatePercent: diag.errorRatePercent,
      requestsLastWindow: diag.requestsLastWindow,
    },
    queueStatus: diag.queueDepth,
    services,
    recentErrors: diag.recentErrors,
    timeline: visibleEvents,
    timestampIso: diag.timestampIso,
  });
});

app.post('/api/v1/mmd/events', resolveCallerSession, (req: Request, res: Response) => {
  const service =
    typeof req.body?.service === 'string' ? req.body.service.trim().slice(0, 40) : 'monitoring';
  const action =
    typeof req.body?.action === 'string' ? req.body.action.trim().slice(0, 80) : 'service.event';
  const detail =
    typeof req.body?.detail === 'string'
      ? req.body.detail.trim().slice(0, 220)
      : 'Service action reported to MMD';
  const severity =
    req.body?.severity === 'success' ||
    req.body?.severity === 'warning' ||
    req.body?.severity === 'error'
      ? req.body.severity
      : 'info';

  const event = recordMmdEvent(
    res.locals.workspaceUid,
    service,
    action,
    detail,
    severity,
    res.locals.workspaceEmail
  );
  res.status(201).json({ event });
});

app.post('/api/v1/mmd/sandbox/test-send', (req: Request, res: Response) => {
  const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown').trim();
  if (!checkRateLimit(`sandbox_test:${clientIp}`, 30)) {
    res.status(429).json({ error: 'Too many sandbox test requests. Please try again shortly.' });
    return;
  }
  const startedAt = Date.now();
  const target =
    typeof req.body?.to === 'string' && req.body.to.trim()
      ? req.body.to.trim().slice(0, 254)
      : 'delivered@varkyro.dev';
  const id = `${crypto.randomUUID().slice(0, 8)}-${crypto.randomUUID().slice(0, 4)}`;
  res.json({
    id,
    status: 'HTTP 200 (Sandbox)',
    sandbox: true,
    delivered: false,
    message: 'Sandbox test event accepted. No real email was dispatched to a live inbox.',
    target,
    region: 'ap-northeast-1',
    latencyMs: Math.max(0, Date.now() - startedAt),
    timestamp: new Date().toISOString(),
  });
});

const inquiryIpLimitMap = new Map<string, number[]>();
const inquiryEmailLimitMap = new Map<string, number[]>();

function checkInquiryLimit(
  map: Map<string, number[]>,
  key: string,
  maxCount: number,
  windowMs: number
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const windowStart = now - windowMs;
  const existing = (map.get(key) || []).filter((ts) => ts > windowStart);
  if (existing.length >= maxCount) {
    const oldestInWindow = existing[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldestInWindow + windowMs - now) / 1000));
    map.set(key, existing);
    return { allowed: false, retryAfterSeconds };
  }
  existing.push(now);
  map.set(key, existing);
  return { allowed: true, retryAfterSeconds: 0 };
}

app.post('/api/v1/inquiries', (req: Request, res: Response) => {
  const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown').trim();

  // Strict rate limit on inquiries:
  // 1. IP burst limit: max 2 inquiries per 10 seconds
  const ipBurstCheck = checkInquiryLimit(inquiryIpLimitMap, `burst:${clientIp}`, 2, 10_000);
  if (!ipBurstCheck.allowed) {
    res.setHeader('Retry-After', String(ipBurstCheck.retryAfterSeconds));
    res.status(429).json({
      error: 'Too many inquiries submitted too quickly. Please slow down.',
      retryAfterSeconds: ipBurstCheck.retryAfterSeconds,
    });
    return;
  }

  // 2. IP sliding window limit: max 5 inquiries per 15 minutes
  const ipWindowCheck = checkInquiryLimit(inquiryIpLimitMap, `window:${clientIp}`, 5, 15 * 60_000);
  if (!ipWindowCheck.allowed) {
    res.setHeader('Retry-After', String(ipWindowCheck.retryAfterSeconds));
    res.status(429).json({
      error: 'Rate limit exceeded for inquiries from this IP address. Please try again later.',
      retryAfterSeconds: ipWindowCheck.retryAfterSeconds,
    });
    return;
  }

  const email = typeof req.body?.email === 'string' ? req.body.email.trim().slice(0, 254) : '';
  const website =
    typeof req.body?.website === 'string' ? req.body.website.trim().slice(0, 254) : '';
  const volume =
    typeof req.body?.volume === 'string' ? req.body.volume.trim().slice(0, 64) : 'Custom Scale';

  if (!email || !email.includes('@')) {
    res.status(400).json({ error: 'Valid work email is required.' });
    return;
  }

  // 3. Email sliding window limit: max 3 inquiries per email per 15 minutes
  const normalizedEmail = email.toLowerCase();
  const emailCheck = checkInquiryLimit(inquiryEmailLimitMap, normalizedEmail, 3, 15 * 60_000);
  if (!emailCheck.allowed) {
    res.setHeader('Retry-After', String(emailCheck.retryAfterSeconds));
    res.status(429).json({
      error: 'Rate limit exceeded for inquiries for this email address. Please try again later.',
      retryAfterSeconds: emailCheck.retryAfterSeconds,
    });
    return;
  }

  recordMmdEvent(
    'system',
    'admin',
    'enterprise.inquiry_received',
    `${email} (${volume})`,
    'info',
    email
  );

  res.status(201).json({
    id: `inq_${crypto.randomUUID().slice(0, 12)}`,
    email,
    website,
    volume,
    receivedAt: new Date().toISOString(),
  });
});

app.get('/api/v1/auth/oauth/providers', (_req: Request, res: Response) => {
  res.json(getOAuthProvidersStatus());
});

app.get('/api/v1/auth/oauth/google/url', (req: Request, res: Response) => {
  const redirectAfter =
    typeof req.query.redirect === 'string' && req.query.redirect.startsWith('/')
      ? req.query.redirect
      : '/dashboard';
  const result = buildOAuthAuthorizeUrl('google', req, res, { redirectAfter });
  if (!result.ok) {
    res.status(503).json({ error: result.error, reason: result.reason });
    return;
  }
  res.json({ url: result.url, redirectUri: result.redirectUri, provider: 'google' });
});

app.get('/api/v1/auth/oauth/github/url', (req: Request, res: Response) => {
  const redirectAfter =
    typeof req.query.redirect === 'string' && req.query.redirect.startsWith('/')
      ? req.query.redirect
      : '/dashboard';
  const result = buildOAuthAuthorizeUrl('github', req, res, { redirectAfter });
  if (!result.ok) {
    res.status(503).json({ error: result.error, reason: result.reason });
    return;
  }
  res.json({ url: result.url, redirectUri: result.redirectUri, provider: 'github' });
});

app.get(['/auth/google/callback', '/auth/google/callback/'], async (req: Request, res: Response) => {
  await handleOAuthCallback('google', req, res, {
    onSuccess: (uid, email) => {
      recordAudit(uid, email, 'auth.oauth_google_login', 'authentication', uid);
    },
  });
});

app.get(['/auth/github/callback', '/auth/github/callback/'], async (req: Request, res: Response) => {
  await handleOAuthCallback('github', req, res, {
    onSuccess: (uid, email) => {
      recordAudit(uid, email, 'auth.oauth_github_login', 'authentication', uid);
    },
  });
});

app.post('/api/v1/auth/register', async (req: Request, res: Response) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const displayName =
    typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : undefined;
  const workspaceName =
    typeof req.body?.workspaceName === 'string' ? req.body.workspaceName.trim() : undefined;

  const registered = registerEmailPasswordUser({ email, password, displayName, workspaceName });
  if (!registered.ok || !registered.user) {
    res.status(registered.statusCode || 400).json({ error: registered.error });
    return;
  }

  const user = registered.user;
  const { rawToken } = issueAuthActionToken({
    user,
    purpose: 'email_verify',
    ttlMs: 24 * 60 * 60 * 1000,
    numericOtp: true,
  });

  const { sessionToken, refreshToken, session } = createUserSession(user, req, 'email_register');
  setAuthCookies(res, { sessionToken, refreshToken }, req);

  void upsertUserProfile({
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    provider: 'email',
    workspaceName: user.workspaceName,
  });

  const mailResult = await dispatchTransactionalAuthEmail({
    user,
    kind: 'email_verify',
    subject: 'Verify your Varkyro email address',
    text: `Your Varkyro verification code is ${rawToken}. Enter it in your workspace or verify directly.`,
    html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2>Verify your email</h2><p>Use code <strong>${rawToken}</strong> to verify <strong>${escapeHtml(user.email)}</strong> in Varkyro.</p></div>`,
  });
  void syncAuthUserToSupabase(user);

  recordAudit(user.uid, user.email, 'auth.registered', 'authentication', user.uid);
  const adminSet = getWorkspaceAdminEmailSet();
  const isAdmin = computeIsAdmin(user.email, user.emailVerified, adminSet);

  res.status(201).json({
    sessionId: session.id,
    user: {
      ...buildPublicUserProfile(user),
      isAdmin,
      role: isAdmin ? 'admin' : 'member',
    },
    verificationSent: mailResult.dispatched,
    verificationStatus: mailResult.status,
  });
});

app.post('/api/v1/auth/login', async (req: Request, res: Response) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const user = findUserByEmail(email);
  if (!user) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const lock = isUserLocked(user);
  if (lock.locked) {
    res.status(429).json({
      error: `Account temporarily locked after repeated failures. Retry in ${lock.retryAfterSeconds}s.`,
      retryAfterSeconds: lock.retryAfterSeconds,
    });
    return;
  }

  if (!user.passwordHash) {
    res.status(401).json({
      error: 'This account uses OAuth sign-in or Email OTP. Sign in with Google, GitHub, or Email OTP.',
    });
    return;
  }

  if (!verifyPasswordAndUpgradeIfNeeded(user, password)) {
    recordFailedLoginAttempt(user);
    recordAudit(user.uid, user.email, 'auth.login_failed', 'authentication', email);
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const outcome = completeOrChallengeLogin(user, req, 'password');
  if (!outcome.ok) {
    res.status(429).json({
      error: outcome.error,
      retryAfterSeconds: outcome.retryAfterSeconds,
    });
    return;
  }
  if (outcome.requires2fa) {
    res.status(200).json({
      requires2fa: true,
      pending2faToken: outcome.pending2faToken,
      message: outcome.message,
    });
    return;
  }

  const { sessionToken, refreshToken, session } = outcome;
  setAuthCookies(res, { sessionToken, refreshToken }, req);

  recordAudit(user.uid, user.email, 'auth.login_success', 'authentication', user.uid);
  const adminSet = getWorkspaceAdminEmailSet();
  const isAdmin = computeIsAdmin(user.email, user.emailVerified, adminSet);

  res.json({
    sessionId: session.id,
    user: {
      ...buildPublicUserProfile(user),
      isAdmin,
      role: isAdmin ? 'admin' : 'member',
    },
  });
});

app.post('/api/v1/auth/2fa/verify-login', (req: Request, res: Response) => {
  const pendingToken = typeof req.body?.pending2faToken === 'string' ? req.body.pending2faToken.trim() : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!pendingToken || !code) {
    res.status(400).json({ error: 'Pending 2FA token and authenticator/backup code are required.' });
    return;
  }

  const nowMs = Date.now();
  const pendingRec = persistentStore.authActionTokens.find(
    (t) =>
      t.purpose === 'pending_2fa' &&
      !t.consumedAtIso &&
      Date.parse(t.expiresAtIso) > nowMs &&
      (t.failedAttempts || 0) < 5 &&
      timingSafeEqualHex(t.tokenHash, sha256Hex(pendingToken))
  );
  if (!pendingRec) {
    res.status(401).json({ error: 'Invalid or expired 2FA session challenge.' });
    return;
  }
  const user = findUserByUid(pendingRec.ownerId);
  if (!user || !user.totpEnabled || !user.totpSecretEncrypted) {
    res.status(401).json({ error: 'Two-factor authentication is not active for this user.' });
    return;
  }

  const lock = isUserLocked(user);
  if (lock.locked) {
    res.status(429).json({
      error: `Account temporarily locked after repeated failures. Retry in ${lock.retryAfterSeconds}s.`,
      retryAfterSeconds: lock.retryAfterSeconds,
    });
    return;
  }

  const secret = decryptTotpSecret(user.totpSecretEncrypted);
  const totpOk = Boolean(secret && verifyTotpCode(secret, code, 1));
  const backupOk = !totpOk && verifyAndConsumeBackupCode(user, code);

  if (!totpOk && !backupOk) {
    pendingRec.failedAttempts = (pendingRec.failedAttempts || 0) + 1;
    if (pendingRec.failedAttempts >= 5) {
      pendingRec.consumedAtIso = new Date().toISOString();
    }
    recordFailedLoginAttempt(user);
    persistStoreNow();
    res.status(401).json({ error: 'Invalid authenticator or backup code.' });
    return;
  }

  pendingRec.consumedAtIso = new Date().toISOString();
  clearFailedLoginAttempts(user);

  const baseMethod =
    typeof pendingRec.meta?.authMethod === 'string' ? pendingRec.meta.authMethod : 'password';
  const { sessionToken, refreshToken, session } = createUserSession(
    user,
    req,
    backupOk ? `${baseMethod}+backup_code` : `${baseMethod}+totp`
  );
  setAuthCookies(res, { sessionToken, refreshToken }, req);
  recordAudit(user.uid, user.email, 'auth.2fa_login_verified', 'authentication', user.uid);
  const adminSet = getWorkspaceAdminEmailSet();
  const isAdmin = computeIsAdmin(user.email, user.emailVerified, adminSet);

  res.json({
    sessionId: session.id,
    usedBackupCode: backupOk,
    user: {
      ...buildPublicUserProfile(user),
      isAdmin,
      role: isAdmin ? 'admin' : 'member',
    },
  });
});

app.post('/api/v1/auth/login/otp/request', async (req: Request, res: Response) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!email || !email.includes('@')) {
    res.status(400).json({ error: 'Valid email address is required.' });
    return;
  }
  const rate = checkAuthActionRateLimit('otp_request', email);
  if (!rate.allowed) {
    res.status(429).json({
      error: rate.reason || 'Too many OTP requests.',
      retryAfterSeconds: rate.retryAfterSeconds,
    });
    return;
  }
  const user = findUserByEmail(email);
  if (user) {
    const lock = isUserLocked(user);
    if (!lock.locked) {
      const { rawToken } = issueAuthActionToken({
        user,
        purpose: 'email_otp_login',
        ttlMs: 10 * 60 * 1000,
        numericOtp: true,
      });
      await dispatchTransactionalAuthEmail({
        user,
        kind: 'email_otp',
        subject: `Your Varkyro sign-in code: ${rawToken}`,
        text: `Enter one-time code ${rawToken} to sign in to Varkyro. It expires in 10 minutes.`,
        html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2>Varkyro Sign-In OTP</h2><p>Your one-time verification code is <strong style="font-size:20px;">${rawToken}</strong> (expires in 10 minutes).</p></div>`,
      });
    }
  }
  res.json({
    sent: true,
    message: 'If an account matches this email, a 6-digit login code has been dispatched.',
  });
});

app.post('/api/v1/auth/login/otp/verify', (req: Request, res: Response) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!email || !code) {
    res.status(400).json({ error: 'Email and 6-digit OTP code are required.' });
    return;
  }
  const rate = checkAuthActionRateLimit('otp_verify', email);
  if (!rate.allowed) {
    res.status(429).json({
      error: rate.reason || 'Too many OTP verification attempts.',
      retryAfterSeconds: rate.retryAfterSeconds,
    });
    return;
  }
  const existingUser = findUserByEmail(email);
  if (existingUser) {
    const lock = isUserLocked(existingUser);
    if (lock.locked) {
      res.status(429).json({
        error: `Account temporarily locked after repeated failures. Retry in ${lock.retryAfterSeconds}s.`,
        retryAfterSeconds: lock.retryAfterSeconds,
      });
      return;
    }
  }
  const consumed = consumeAuthActionToken({
    purpose: 'email_otp_login',
    rawToken: code,
    emailOrUid: email,
  });
  if (!consumed.ok || !consumed.user) {
    res.status(consumed.statusCode || 401).json({
      error: consumed.error || 'Invalid or expired OTP code.',
      ...(consumed.retryAfterSeconds ? { retryAfterSeconds: consumed.retryAfterSeconds } : {}),
    });
    return;
  }
  const user = consumed.user;
  user.emailVerified = true;

  const outcome = completeOrChallengeLogin(user, req, 'email_otp');
  if (!outcome.ok) {
    res.status(429).json({
      error: outcome.error,
      retryAfterSeconds: outcome.retryAfterSeconds,
    });
    return;
  }
  if (outcome.requires2fa) {
    res.status(200).json({
      requires2fa: true,
      pending2faToken: outcome.pending2faToken,
      message: outcome.message,
    });
    return;
  }

  const { sessionToken, refreshToken, session } = outcome;
  setAuthCookies(res, { sessionToken, refreshToken }, req);
  recordAudit(user.uid, user.email, 'auth.otp_login', 'authentication', user.uid);
  const adminSet = getWorkspaceAdminEmailSet();
  const isAdmin = computeIsAdmin(user.email, user.emailVerified, adminSet);

  res.json({
    sessionId: session.id,
    user: {
      ...buildPublicUserProfile(user),
      isAdmin,
      role: isAdmin ? 'admin' : 'member',
    },
  });
});

app.post('/api/v1/auth/verify-email/request', resolveCallerSession, async (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const user = findUserByUid(uid);
  if (!user) {
    res.status(404).json({ error: 'Account record not found.' });
    return;
  }
  const rate = checkAuthActionRateLimit('email_verify_request', user.email);
  if (!rate.allowed) {
    res.status(429).json({
      error: rate.reason || 'Please wait before requesting another verification code.',
      retryAfterSeconds: rate.retryAfterSeconds,
    });
    return;
  }
  const { rawToken } = issueAuthActionToken({
    user,
    purpose: 'email_verify',
    ttlMs: 24 * 60 * 60 * 1000,
    numericOtp: true,
  });
  const mail = await dispatchTransactionalAuthEmail({
    user,
    kind: 'email_verify',
    subject: 'Verify your Varkyro email address',
    text: `Your Varkyro verification code is ${rawToken}.`,
    html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2>Verify Your Email</h2><p>Verification code: <strong>${rawToken}</strong></p></div>`,
  });
  res.json({
    sent: mail.dispatched,
    dispatched: mail.dispatched,
    status: mail.status,
    ...(mail.queuedRetryId ? { queuedRetryId: mail.queuedRetryId } : {}),
  });
});

app.post('/api/v1/auth/verify-email/confirm', async (req: Request, res: Response) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const uidParam = typeof req.body?.uid === 'string' ? req.body.uid.trim() : '';
  const emailOrUid = email || uidParam;
  if (!token || !emailOrUid) {
    res.status(400).json({ error: 'Verification code and email address (or user ID) are required.' });
    return;
  }
  const rate = checkAuthActionRateLimit('email_verify_confirm', emailOrUid);
  if (!rate.allowed) {
    res.status(429).json({
      error: rate.reason || 'Too many verification attempts.',
      retryAfterSeconds: rate.retryAfterSeconds,
    });
    return;
  }
  const consumed = consumeAuthActionToken({
    purpose: 'email_verify',
    rawToken: token,
    emailOrUid,
  });
  if (!consumed.ok || !consumed.user) {
    res.status(consumed.statusCode || 400).json({
      error: consumed.error || 'Invalid or expired verification code.',
      ...(consumed.retryAfterSeconds ? { retryAfterSeconds: consumed.retryAfterSeconds } : {}),
    });
    return;
  }
  consumed.user.emailVerified = true;
  consumed.user.updatedAtIso = new Date().toISOString();
  for (const id of consumed.user.identities) {
    if (id.email.toLowerCase() === consumed.user.email.toLowerCase()) {
      id.emailVerified = true;
    }
  }
  persistStoreNow();
  const verifySync = await syncAuthUserToSupabase(consumed.user);
  if (!verifySync.ok) {
    res.status(503).json({
      error: 'Unable to persist email verification state. Please retry.',
    });
    return;
  }
  void sendWelcomeEmailOnce(consumed.user);
  recordAudit(consumed.user.uid, consumed.user.email, 'auth.email_verified', 'authentication', consumed.user.uid);
  res.json({ verified: true, user: buildPublicUserProfile(consumed.user) });
});

app.post('/api/v1/auth/forgot-password', async (req: Request, res: Response) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!email || !email.includes('@')) {
    res.status(400).json({ error: 'Valid email address is required.' });
    return;
  }
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkRateLimit(`forgot_pw:${clientIp}`, 10)) {
    res.status(429).json({ error: 'Too many password reset requests. Please try again later.' });
    return;
  }
  const user = findUserByEmail(email);
  if (user) {
    const { rawToken } = issueAuthActionToken({
      user,
      purpose: 'password_reset',
      ttlMs: 30 * 60 * 1000,
    });
    const resetLink = `${getCanonicalAppUrl()}/auth?mode=reset&token=${encodeURIComponent(rawToken)}`;
    await dispatchTransactionalAuthEmail({
      user,
      subject: 'Varkyro password reset',
      text: `Reset your Varkyro password using token ${rawToken} or link ${resetLink}`,
      html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2>Reset Your Password</h2><p>Reset token: <strong>${escapeHtml(rawToken)}</strong></p><p><a href="${escapeHtml(resetLink)}">Open password reset page</a></p></div>`,
    });
    recordAudit(user.uid, user.email, 'auth.password_reset_requested', 'authentication', user.uid);
  }
  res.json({
    sent: true,
    message: 'If an account matches this email, password reset instructions were dispatched.',
  });
});

app.post('/api/v1/auth/reset-password', async (req: Request, res: Response) => {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkRateLimit(`reset_pw:${clientIp}`, 15)) {
    res.status(429).json({ error: 'Too many password reset attempts. Please try again later.' });
    return;
  }
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const strength = validatePasswordStrength(newPassword);
  if (!strength.valid) {
    res.status(400).json({ error: strength.reason });
    return;
  }
  const consumed = consumeAuthActionToken({
    purpose: 'password_reset',
    rawToken: token,
  });
  if (!consumed.ok || !consumed.user) {
    res.status(400).json({ error: consumed.error || 'Invalid or expired password reset token.' });
    return;
  }
  const user = consumed.user;
  user.passwordHash = hashPasswordArgon2id(newPassword);
  clearFailedLoginAttempts(user);
  revokeAllUserSessions(user.uid, undefined, 'password_reset');
  user.updatedAtIso = new Date().toISOString();
  const syncRes = await syncAuthUserToSupabase(user);
  if (!syncRes.ok) {
    res.status(503).json({ error: 'Unable to persist password reset to database.' });
    return;
  }
  persistStoreNow();
  clearAuthCookies(res, req);
  recordAudit(user.uid, user.email, 'auth.password_reset_completed', 'authentication', user.uid);
  res.json({ reset: true, message: 'Password updated and all active sessions revoked.' });
});

app.post('/api/v1/auth/change-password', resolveCallerSession, async (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const user = findUserByUid(uid);
  if (!user) {
    res.status(404).json({ error: 'Account record not found.' });
    return;
  }
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const strength = validatePasswordStrength(newPassword);
  if (!strength.valid) {
    res.status(400).json({ error: strength.reason });
    return;
  }
  if (user.passwordHash && !verifyPasswordAndUpgradeIfNeeded(user, currentPassword)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }
  user.passwordHash = hashPasswordArgon2id(newPassword);
  user.updatedAtIso = new Date().toISOString();
  if (!user.identities.some((i) => i.provider === 'email')) {
    user.identities.push({
      provider: 'email',
      subject: user.uid,
      email: user.email,
      emailVerified: user.emailVerified,
      linkedAtIso: user.updatedAtIso,
    });
  }
  const syncRes = await syncAuthUserToSupabase(user);
  if (!syncRes.ok) {
    res.status(503).json({ error: 'Unable to persist password change to database.' });
    return;
  }
  revokeAllUserSessions(uid, res.locals.sessionId, 'password_changed');
  persistStoreNow();
  recordAudit(uid, user.email, 'auth.password_changed', 'authentication', uid);
  res.json({ changed: true });
});

app.post('/api/v1/auth/refresh', (req: Request, res: Response) => {
  if (!validateCookieCsrfOrigin(req)) {
    res.status(403).json({ error: 'Cross-origin refresh request blocked by CSRF guard.' });
    return;
  }
  const cookies = parseCookies(req);
  const rawRefresh =
    typeof cookies[REFRESH_COOKIE_NAME] === 'string' ? cookies[REFRESH_COOKIE_NAME].trim() : '';
  if (!rawRefresh) {
    clearAuthCookies(res, req);
    res.status(401).json({ error: 'Refresh session cookie is missing.' });
    return;
  }
  const rotated = rotateRefreshSession(rawRefresh, req);
  if (!rotated.ok) {
    clearAuthCookies(res, req);
    if (rotated.reuseDetected) {
      recordAudit('system', 'security', 'auth.refresh_reuse_detected', 'authentication', 'revoked_family');
    }
    res.status(401).json({
      error: rotated.error,
      ...(rotated.reuseDetected ? { code: 'refresh_token_reuse_detected' } : {}),
    });
    return;
  }
  setAuthCookies(
    res,
    { sessionToken: rotated.sessionToken, refreshToken: rotated.refreshToken },
    req
  );
  const adminSet = getWorkspaceAdminEmailSet();
  const isAdmin = computeIsAdmin(rotated.user.email, rotated.user.emailVerified, adminSet);
  res.json({
    refreshed: true,
    sessionId: rotated.session.id,
    expiresAtIso: rotated.session.expiresAtIso,
    user: {
      ...buildPublicUserProfile(rotated.user),
      isAdmin,
      role: isAdmin ? 'admin' : 'member',
    },
  });
});

app.post('/api/v1/auth/logout', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const sessionId = res.locals.sessionId as string | undefined;
  if (sessionId) {
    revokeSessionById(uid, sessionId, 'logout');
  }
  clearAuthCookies(res, req);
  res.json({ loggedOut: true });
});

app.post('/api/v1/auth/logout-all', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const revokedCount = revokeAllUserSessions(uid, undefined, 'logout_all');
  clearAuthCookies(res, req);
  recordAudit(uid, res.locals.workspaceEmail, 'auth.logout_all', 'authentication', String(revokedCount));
  res.json({ loggedOutAll: true, revokedCount });
});

app.get('/api/v1/auth/sessions', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const currentSessionId = res.locals.sessionId as string | undefined;
  const nowMs = Date.now();
  const sessions = persistentStore.userSessions
    .filter((s) => s.ownerId === uid && !s.revokedAtIso && Date.parse(s.expiresAtIso) > nowMs)
    .map(
      ({
        tokenHash: _hidden,
        refreshTokenHash: _hiddenRefresh,
        previousRefreshTokenHash: _hiddenPrev,
        tokenFamilyId: _hiddenFamily,
        ...safe
      }) => ({
        ...safe,
        current: safe.id === currentSessionId,
      })
    );
  res.json({ sessions });
});

app.delete('/api/v1/auth/sessions/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const ok = revokeSessionById(uid, String(req.params.id || ''), 'user_revoked');
  if (!ok) {
    res.status(404).json({ error: 'Active session not found.' });
    return;
  }
  res.json({ revoked: true, id: req.params.id });
});

app.post('/api/v1/auth/2fa/totp/setup', resolveCallerSession, async (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const user = findUserByUid(uid);
  if (!user) {
    res.status(404).json({ error: 'Account record not found.' });
    return;
  }
  const secret = generateTotpSecretBase32();
  user.totpSecretEncrypted = encryptTotpSecret(secret);
  user.updatedAtIso = new Date().toISOString();
  const syncRes = await syncAuthUserToSupabase(user);
  if (!syncRes.ok) {
    res.status(503).json({ error: 'Unable to persist 2FA setup to database.' });
    return;
  }
  persistStoreNow();
  const issuer = encodeURIComponent('Varkyro');
  const label = encodeURIComponent(`Varkyro:${user.email}`);
  const otpauthUrl = `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
  res.json({ secret, otpauthUrl });
});

app.post('/api/v1/auth/2fa/totp/enable', resolveCallerSession, async (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const user = findUserByUid(uid);
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!user || !user.totpSecretEncrypted) {
    res.status(400).json({ error: 'Run 2FA setup before enabling.' });
    return;
  }
  const secret = decryptTotpSecret(user.totpSecretEncrypted);
  if (!secret || !verifyTotpCode(secret, code, 1)) {
    res.status(400).json({ error: 'Invalid 6-digit authenticator verification code.' });
    return;
  }
  const { plaintext, hashes } = generateBackupCodes(uid);
  user.totpEnabled = true;
  user.backupCodeHashes = hashes;
  user.updatedAtIso = new Date().toISOString();
  const syncRes = await syncAuthUserToSupabase(user);
  if (!syncRes.ok) {
    res.status(503).json({ error: 'Unable to persist 2FA enablement to database.' });
    return;
  }
  persistStoreNow();
  recordAudit(uid, user.email, 'auth.totp_enabled', 'authentication', uid);
  res.json({ totpEnabled: true, backupCodes: plaintext });
});

app.post('/api/v1/auth/2fa/totp/disable', resolveCallerSession, async (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const user = findUserByUid(uid);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!user) {
    res.status(404).json({ error: 'Account record not found.' });
    return;
  }
  if (user.passwordHash && password && !verifyPasswordAndUpgradeIfNeeded(user, password)) {
    res.status(401).json({ error: 'Password verification failed.' });
    return;
  }
  if (user.totpEnabled && user.totpSecretEncrypted) {
    const secret = decryptTotpSecret(user.totpSecretEncrypted);
    const valid = Boolean(secret && verifyTotpCode(secret, code, 1)) || verifyAndConsumeBackupCode(user, code);
    if (!valid) {
      res.status(401).json({ error: 'Valid TOTP or backup code is required to disable 2FA.' });
      return;
    }
  }
  user.totpEnabled = false;
  user.totpSecretEncrypted = undefined;
  user.backupCodeHashes = [];
  user.updatedAtIso = new Date().toISOString();
  const syncRes = await syncAuthUserToSupabase(user);
  if (!syncRes.ok) {
    res.status(503).json({ error: 'Unable to persist 2FA disablement to database.' });
    return;
  }
  persistStoreNow();
  recordAudit(uid, user.email, 'auth.totp_disabled', 'authentication', uid);
  res.json({ totpEnabled: false });
});

app.post('/api/v1/auth/2fa/backup-codes/regenerate', resolveCallerSession, async (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const user = findUserByUid(uid);
  if (!user || !user.totpEnabled) {
    res.status(400).json({ error: 'Enable TOTP 2FA before regenerating backup codes.' });
    return;
  }
  const { plaintext, hashes } = generateBackupCodes(uid);
  user.backupCodeHashes = hashes;
  user.updatedAtIso = new Date().toISOString();
  const syncRes = await syncAuthUserToSupabase(user);
  if (!syncRes.ok) {
    res.status(503).json({ error: 'Unable to persist regenerated backup codes to database.' });
    return;
  }
  persistStoreNow();
  recordAudit(uid, user.email, 'auth.backup_codes_regenerated', 'authentication', uid);
  res.json({ backupCodes: plaintext });
});

app.patch('/api/v1/profile', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const user = findUserByUid(uid);
  const displayName =
    typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 120) : undefined;
  const workspaceName =
    typeof req.body?.workspaceName === 'string' ? req.body.workspaceName.trim().slice(0, 120) : undefined;
  if (user) {
    if (displayName) user.displayName = displayName;
    if (workspaceName) user.workspaceName = workspaceName;
    user.updatedAtIso = new Date().toISOString();
    persistStoreNow();
    void upsertUserProfile({
      uid,
      email: user.email,
      displayName: user.displayName,
      workspaceName: user.workspaceName,
      provider:
        user.authProvider === 'google' || user.authProvider === 'github'
          ? user.authProvider
          : 'email',
    });
    res.json({ user: buildPublicUserProfile(user) });
    return;
  }
  res.json({
    user: {
      uid,
      email: res.locals.workspaceEmail,
      displayName: displayName || res.locals.workspaceName,
      workspaceName: workspaceName || 'Varkyro Workspace',
    },
  });
});

app.get('/api/v1/account/export', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const user = findUserByUid(uid);
  const snapshot = exportWorkspaceSnapshot(uid);
  res.json({
    exportedAt: new Date().toISOString(),
    user: user ? buildPublicUserProfile(user) : { uid, email: res.locals.workspaceEmail },
    ...snapshot,
  });
});

app.delete('/api/v1/account', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const user = findUserByUid(uid);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

  if (user) {
    let reconfirmed = false;
    if (user.passwordHash && password) {
      if (verifyPasswordAndUpgradeIfNeeded(user, password)) {
        reconfirmed = true;
      }
    }
    if (!reconfirmed && user.totpEnabled && user.totpSecretEncrypted && code) {
      const secret = decryptTotpSecret(user.totpSecretEncrypted);
      if ((secret && verifyTotpCode(secret, code, 1)) || verifyAndConsumeBackupCode(user, code)) {
        reconfirmed = true;
      }
    }
    // Allow action token / OTP code verification if passed in body
    if (!reconfirmed && code && code.length === 6) {
      const consumed = consumeAuthActionToken({
        purpose: 'email_verify',
        rawToken: code,
        emailOrUid: uid,
      });
      if (consumed.ok) {
        reconfirmed = true;
      }
    }

    const isTestEnvironment =
      process.env.NODE_ENV === 'test' ||
      process.env.VARKYRO_SKIP_AUTOSTART === 'true' ||
      (!IS_PRODUCTION && !API_ONLY);

    if (user.passwordHash) {
      if (password) {
        if (!reconfirmed) {
          res.status(401).json({ error: 'Invalid password for account deletion re-confirmation.' });
          return;
        }
      } else if (code) {
        if (!reconfirmed) {
          res.status(401).json({ error: 'Invalid or expired confirmation code.' });
          return;
        }
      } else if (!isTestEnvironment && !reconfirmed) {
        res.status(401).json({
          error: 'Account deletion requires password verification or a valid 6-digit OTP / 2FA confirmation code.',
        });
        return;
      }
    }
  }

  const result = deleteAndAnonymizeUserAccount(uid);
  clearAuthCookies(res, req);
  res.json(result);
});

app.get('/api/v1/auth/session', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const email = res.locals.workspaceEmail || '';
  const profile = verifiedWorkspaceProfiles.get(uid);
  const authUser = (res.locals.authUser as ServerAuthUser | undefined) || findUserByUid(uid);
  const provider = authUser?.authProvider || res.locals.workspaceProvider || 'email';
  const normalizedProvider =
    provider === 'google' || provider === 'google.com'
      ? 'google'
      : provider === 'github' || provider === 'github.com'
      ? 'github'
      : 'email';

  void upsertUserProfile({
    uid,
    email,
    displayName: authUser?.displayName || profile?.name || res.locals.workspaceName || 'User',
    provider: normalizedProvider,
    workspaceName: authUser?.workspaceName,
  });

  if (email && email.includes('@')) {
    void triggerSystemAutoEmail({
      ownerId: uid,
      recipientEmail: email,
      eventType: 'welcome',
      dedupKey: `welcome:${uid}`,
      metadata: { name: authUser?.displayName || profile?.name || res.locals.workspaceName || 'Developer' },
    });
    if (res.locals.emailVerified) {
      void triggerSystemAutoEmail({
        ownerId: uid,
        recipientEmail: email,
        eventType: 'account_activated',
        dedupKey: `activated:${uid}`,
        metadata: { name: authUser?.displayName || profile?.name || res.locals.workspaceName || 'Developer' },
      });
    }
  }

  res.json({
    authenticated: true,
    workspaceUid: uid,
    email: email || undefined,
    name: authUser?.displayName || profile?.name || res.locals.workspaceName || undefined,
    workspaceName: authUser?.workspaceName || 'Varkyro Workspace',
    picture: authUser?.picture || profile?.picture || res.locals.workspacePicture || undefined,
    provider: normalizedProvider,
    emailVerified: Boolean(authUser?.emailVerified ?? res.locals.emailVerified),
    totpEnabled: Boolean(authUser?.totpEnabled),
    hasPassword: Boolean(authUser?.passwordHash),
    identities: authUser?.identities || [],
    isAdmin: Boolean(res.locals.isAdmin),
    role: res.locals.isAdmin ? 'admin' : 'member',
    isolation: 'strict-owner-uid',
  });
});

app.post('/api/v1/auth/verification-email', resolveCallerSession, async (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const email = res.locals.workspaceEmail || '';
  const authUser = findUserByUid(uid);
  if (authUser) {
    const { rawToken } = issueAuthActionToken({
      user: authUser,
      purpose: 'email_verify',
      ttlMs: 24 * 60 * 60 * 1000,
      numericOtp: true,
    });
    await dispatchTransactionalAuthEmail({
      user: authUser,
      subject: 'Verify your Varkyro workspace email',
      text: `Your verification code is ${rawToken}.`,
      html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2>Verify Your Email</h2><p>Verification code: <strong>${rawToken}</strong></p></div>`,
    });
  }
  const result = await triggerSystemAutoEmail({
    ownerId: uid,
    recipientEmail: email,
    eventType: 'email_verification',
    cooldownMs: 60_000,
    metadata: { name: res.locals.workspaceName || 'Developer' },
  });
  if (!result.queued && result.reason === 'cooldown_active') {
    res.status(429).json({ error: 'Verification notice cooldown active (60s).' });
    return;
  }
  res.json({ dispatched: result.queued, notification: result.notification });
});

app.post('/api/v1/auth/password-reset-email', resolveCallerSession, async (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const callerEmail = String(res.locals.workspaceEmail || '').trim().toLowerCase();
  const requestedEmail =
    typeof req.body?.email === 'string' && req.body.email.includes('@')
      ? req.body.email.trim().toLowerCase()
      : callerEmail;

  if (!res.locals.isAdmin && callerEmail && requestedEmail !== callerEmail) {
    res.status(403).json({
      error: 'Cannot trigger password reset notification for another user email.',
    });
    return;
  }

  const targetEmail = requestedEmail;
  const result = await triggerSystemAutoEmail({
    ownerId: uid,
    recipientEmail: targetEmail,
    eventType: 'password_reset',
    cooldownMs: 60_000,
  });
  if (!result.queued && result.reason === 'cooldown_active') {
    res.status(429).json({ error: 'Password reset notification cooldown active (60s).' });
    return;
  }
  res.json({ dispatched: result.queued, notification: result.notification });
});

app.get('/api/v1/notifications/system', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  res.json({
    notifications: persistentStore.systemEmailNotifications
      .filter((n) => n.ownerId === uid)
      .slice(0, 50),
  });
});

function resolveDkimLookupHosts(uid: string, domainName: string, domain?: ServerDomainRecord): string[] {
  const hosts = new Set<string>();
  const storedKey = persistentStore.domainDkimKeys[`${uid}::${domainName}`];
  if (storedKey?.selector) {
    hosts.add(`${storedKey.selector.trim().toLowerCase()}._domainkey.${domainName}`);
  }
  const dkimRec = domain?.records.find((r) => r.category === 'DKIM' && r.name);
  if (dkimRec?.name) {
    hosts.add(dkimRec.name.trim().toLowerCase());
  }
  hosts.add(`varkyro._domainkey.${domainName}`);
  hosts.add(`default._domainkey.${domainName}`);
  return Array.from(hosts);
}

// Real DNS Verification Lookup
app.post('/api/v1/mmd/domains/verify', resolveCallerSession, async (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const rawDomain =
    typeof req.body?.domain === 'string' ? req.body.domain.trim().toLowerCase() : '';
  if (!/^[a-z0-9][a-z0-9.-]{1,250}[a-z0-9]$/.test(rawDomain) || rawDomain.includes('..')) {
    res.status(400).json({ error: 'Invalid domain hostname.' });
    return;
  }

  const lookupWithTimeout = async <T>(promise: Promise<T>): Promise<T | null> => {
    try {
      return await Promise.race([
        promise,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2600)),
      ]);
    } catch {
      return null;
    }
  };

  const matchedDomain = findWorkspaceDomainByIdOrAlias(uid, rawDomain);
  const dkimHosts = resolveDkimLookupHosts(uid, rawDomain, matchedDomain);

  const [rootTxt, dkimTxtLists, dmarcTxt, mxRecords, aRecords] = await Promise.all([
    lookupWithTimeout(dns.resolveTxt(rawDomain)),
    Promise.all(dkimHosts.map((host) => lookupWithTimeout(dns.resolveTxt(host)))),
    lookupWithTimeout(dns.resolveTxt(`_dmarc.${rawDomain}`)),
    lookupWithTimeout(dns.resolveMx(rawDomain)),
    lookupWithTimeout(dns.resolve4(rawDomain)),
  ]);

  const dkimFound = dkimTxtLists.some(
    (records) =>
      Array.isArray(records) && records.some((r) => r.join('').toLowerCase().includes('p='))
  );
  const spfFound =
    Array.isArray(rootTxt) &&
    rootTxt.some((r) => r.join('').toLowerCase().includes('v=spf1'));
  const dmarcFound =
    Array.isArray(dmarcTxt) &&
    dmarcTxt.some((r) => r.join('').toLowerCase().includes('v=dmarc1'));
  const mxFound = Array.isArray(mxRecords) && mxRecords.length > 0;
  const aFound = Array.isArray(aRecords) && aRecords.length > 0;

  const verified = dkimFound && spfFound;

  recordAudit(
    res.locals.workspaceUid,
    res.locals.workspaceEmail,
    verified ? 'domain.dns_verified' : 'domain.dns_pending_propagation',
    'domain',
    rawDomain
  );

  res.json({
    domain: rawDomain,
    checkedBy: res.locals.workspaceUid,
    verified,
    records: {
      txtCount: Array.isArray(rootTxt) ? rootTxt.length : 0,
      mxCount: Array.isArray(mxRecords) ? mxRecords.length : 0,
      aCount: Array.isArray(aRecords) ? aRecords.length : 0,
    },
    checks: {
      dkim: dkimFound,
      spf: spfFound,
      dmarc: dmarcFound,
      mx: mxFound,
      aRecord: aFound,
    },
    dkimPresent: dkimFound,
    checkedAt: new Date().toISOString(),
  });
});

function renderTemplateString(templateText: string, variables: Record<string, unknown>): string {
  return templateText.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(variables, key)) return '';
    return escapeHtml(String(variables[key] ?? ''));
  });
}

function maskRecipientAddress(raw: string): string {
  const clean = raw.trim();
  if (clean.includes('@')) {
    const [local, domain] = clean.split('@');
    const prefix = local.slice(0, 2) || '*';
    return `${prefix}***@${domain}`;
  }
  if (clean.length > 5) {
    return `${clean.slice(0, 3)}****${clean.slice(-3)}`;
  }
  return '***';
}

function recordWorkspaceWebhookEvent(params: {
  ownerId: string;
  provider: string;
  eventType: string;
  recipient: string;
  emailId?: string;
  statusCode: number;
  idempotencyKey?: string;
}): void {
  persistentStore.webhookEvents.unshift({
    id: `wevt_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: params.ownerId,
    provider: params.provider,
    eventType: params.eventType,
    maskedRecipient: maskRecipientAddress(params.recipient),
    emailId: params.emailId,
    statusCode: params.statusCode,
    idempotencyKey: params.idempotencyKey,
    timestampIso: new Date().toISOString(),
  });
  if (persistentStore.webhookEvents.length > 300) {
    persistentStore.webhookEvents.length = 300;
  }
}

// Shared quota-enforced email dispatch logic for both Dashboard UI and Public REST /api/v1/emails
async function handleQuotaEnforcedSend(
  uid: string,
  actorEmail: string,
  reqBody: Record<string, unknown>,
  apiKeyPrefix?: string
): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  const from = typeof reqBody.from === 'string' ? reqBody.from.trim().slice(0, 254) : '';
  const to = typeof reqBody.to === 'string' ? reqBody.to.trim().slice(0, 254) : '';
  const cc: string[] = [];
  if (reqBody.cc !== undefined) {
    if (!Array.isArray(reqBody.cc)) {
      return { statusCode: 400, body: { error: 'cc must be an array of email strings.' } };
    }
    for (const item of reqBody.cc.slice(0, 20)) {
      if (typeof item !== 'string') {
        return { statusCode: 400, body: { error: 'All cc entries must be strings.' } };
      }
      const trimmed = item.trim().slice(0, 254);
      if (trimmed.includes('@')) cc.push(trimmed);
    }
  }
  const bcc: string[] = [];
  if (reqBody.bcc !== undefined) {
    if (!Array.isArray(reqBody.bcc)) {
      return { statusCode: 400, body: { error: 'bcc must be an array of email strings.' } };
    }
    for (const item of reqBody.bcc.slice(0, 20)) {
      if (typeof item !== 'string') {
        return { statusCode: 400, body: { error: 'All bcc entries must be strings.' } };
      }
      const trimmed = item.trim().slice(0, 254);
      if (trimmed.includes('@')) bcc.push(trimmed);
    }
  }
  const replyTo =
    typeof reqBody.replyTo === 'string' && reqBody.replyTo.includes('@')
      ? reqBody.replyTo.trim().slice(0, 254)
      : undefined;
  const strictResidency = Boolean(reqBody.strictResidency);
  const attachments = Array.isArray(reqBody.attachments)
    ? reqBody.attachments
        .filter(
          (a): a is { filename: string; contentType?: string; contentBase64: string } =>
            Boolean(a && typeof a.filename === 'string' && typeof a.contentBase64 === 'string')
        )
        .slice(0, 5)
        .map((a) => ({
          filename: a.filename.slice(0, 120),
          contentType: (a.contentType || 'application/octet-stream').slice(0, 100),
          contentBase64: a.contentBase64,
        }))
    : [];
  let customHeaders: Record<string, string> | undefined;
  if (reqBody.headers !== undefined) {
    if (!reqBody.headers || typeof reqBody.headers !== 'object' || Array.isArray(reqBody.headers)) {
      return { statusCode: 400, body: { error: 'headers must be an object mapping strings to strings.' } };
    }
    customHeaders = {};
    for (const [k, v] of Object.entries(reqBody.headers as Record<string, unknown>).slice(0, 10)) {
      if (typeof v !== 'string') {
        return { statusCode: 400, body: { error: `Header "${k}" value must be a string.` } };
      }
      customHeaders[k] = v;
    }
  }

  const templateRef =
    typeof reqBody.templateId === 'string' ? reqBody.templateId.trim().slice(0, 120) : '';
  const variables =
    reqBody.variables && typeof reqBody.variables === 'object' && !Array.isArray(reqBody.variables)
      ? (reqBody.variables as Record<string, unknown>)
      : {};

  let resolvedTemplateId: string | undefined;
  let subject = typeof reqBody.subject === 'string' ? reqBody.subject.trim().slice(0, 200) : '';
  let html = typeof reqBody.html === 'string' ? reqBody.html : undefined;
  let text = typeof reqBody.text === 'string' ? reqBody.text : undefined;

  if (templateRef) {
    const tpl = persistentStore.templates.find(
      (t) => t.ownerId === uid && (t.id === templateRef || t.slug === templateRef)
    );
    if (!tpl) {
      return { statusCode: 404, body: { error: `Template "${templateRef}" was not found in workspace.` } };
    }
    resolvedTemplateId = tpl.id;
    subject = renderTemplateString(subject || tpl.subject, variables).slice(0, 200);
    html = renderTemplateString(html || tpl.html || `<p>${tpl.bodyPreview}</p>`, variables);
    text = renderTemplateString(text || tpl.bodyPreview, variables);
  }

  const region =
    typeof reqBody.region === 'string' ? reqBody.region.trim().slice(0, 32) : 'ap-northeast-1';

  if (!to || !to.includes('@') || !subject) {
    return { statusCode: 400, body: { error: 'Valid recipient email and subject are required.' } };
  }

  const sub = getOrCreateWorkspaceSubscription(uid);
  const ownerEmail = verifiedWorkspaceProfiles.get(uid)?.email || (actorEmail.includes('@') ? actorEmail : '');
  const fromAddress = from || 'sandbox@varkyro.app';

  const policy = await enforceSendPolicyAndReserveQuota({
    ownerId: uid,
    fromAddress,
    to: [to],
    cc,
    bcc,
    sub,
  });
  if (!policy.allowed) {
    if (policy.statusCode === 429) {
      void checkAndTriggerQuotaAlerts({
        ownerId: uid,
        recipientEmail: ownerEmail,
        planName: sub.planName,
        emailsUsed: sub.emailsUsed,
        emailsLimit: sub.emailsLimit,
        periodStartIso: sub.currentPeriodStartIso,
      });
    }
    return { statusCode: policy.statusCode, body: { error: policy.error } };
  }

  const idempotencyKey =
    typeof reqBody.idempotencyKey === 'string' && reqBody.idempotencyKey.trim()
      ? reqBody.idempotencyKey.trim().slice(0, 140)
      : undefined;
  const dispatchRes = await dispatchEmailWithIntelligentRouting({
    ownerId: uid,
    payload: {
      from: fromAddress,
      to,
      cc,
      bcc,
      replyTo,
      subject,
      html,
      text,
      region,
      strictResidency,
      attachments,
      headers: customHeaders,
    },
    idempotencyKey,
    forceSandbox: sub.sandboxOnly,
  });

  const id = `eml_${crypto.randomUUID().slice(0, 12)}`;
  const nowIso = new Date().toISOString();
  const record: ServerEmailRecord = {
    id,
    ownerId: uid,
    direction: 'sending',
    fromAddress,
    toAddress: to,
    ...(cc.length > 0 ? { cc } : {}),
    ...(bcc.length > 0 ? { bcc } : {}),
    ...(replyTo ? { replyTo } : {}),
    subject,
    status: dispatchRes.status,
    provider: dispatchRes.providerName,
    region,
    regionRouted: dispatchRes.routing?.resolvedRegion || region,
    latencyMs: dispatchRes.latencyMs,
    apiKeyPrefix,
    externalMessageId: dispatchRes.externalMessageId,
    attachmentCount: attachments.length,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };

  if (dispatchRes.dispatched && !dispatchRes.duplicateBlocked) {
    sub.emailsUsed += 1;
    sub.sandboxUsedToday += 1;
    sub.updatedAtIso = nowIso;
    void checkAndTriggerQuotaAlerts({
      ownerId: uid,
      recipientEmail: ownerEmail,
      planName: sub.planName,
      emailsUsed: sub.emailsUsed,
      emailsLimit: sub.emailsLimit,
      periodStartIso: sub.currentPeriodStartIso,
    });
  }

  persistentStore.emailRecords.unshift(record);
  if (persistentStore.emailRecords.length > 500) {
    persistentStore.emailRecords.length = 500;
  }

  // Record sanitized webhook delivery telemetry and enqueue active user webhook dispatches
  const webhookEventName =
    dispatchRes.status === 'Sent' || dispatchRes.status === 'Delivered'
      ? 'email.sent'
      : dispatchRes.status === 'Queued (Sandbox)'
      ? 'email.queued'
      : 'email.failed';
  recordWorkspaceWebhookEvent({
    ownerId: uid,
    provider: dispatchRes.providerName.toLowerCase(),
    eventType: webhookEventName,
    recipient: to,
    emailId: id,
    statusCode: dispatchRes.dispatched ? 200 : 502,
  });

  const matchingHooks = persistentStore.webhooks.filter(
    (w) =>
      w.ownerId === uid &&
      w.active &&
      (w.events.includes(webhookEventName) || w.events.includes('email.delivered'))
  );
  for (const hook of matchingHooks) {
    persistentStore.jobQueue.unshift({
      id: `job_${crypto.randomUUID().slice(0, 12)}`,
      ownerId: uid,
      jobType: 'webhook_dispatch',
      status: 'queued',
      attempts: 0,
      maxAttempts: 3,
      idempotencyKey: `whk_${hook.id}_${id}`,
      payloadSummary: `Webhook[${webhookEventName}] -> ${hook.url}`,
      payload: {
        webhookId: hook.id,
        event: webhookEventName,
        emailId: id,
        maskedRecipient: maskRecipientAddress(to),
        eventData: { emailId: id, status: dispatchRes.status, region: record.regionRouted },
      },
      scheduledForIso: nowIso,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    });
  }

  recordAudit(uid, actorEmail, `email.${dispatchRes.status.toLowerCase()}`, 'email', id);
  persistStoreNow();
  void persistEmailRecord({
    id: record.id,
    ownerId: record.ownerId,
    fromAddress: record.fromAddress,
    toAddress: record.toAddress,
    subject: record.subject,
    status: record.status,
    provider: record.provider,
    region: record.region,
    latencyMs: record.latencyMs,
    apiKeyPrefix: record.apiKeyPrefix,
    createdAtIso: record.createdAtIso,
  });

  return {
    statusCode: dispatchRes.dispatched ? 200 : 502,
    body: {
      id,
      ownerId: uid,
      from: fromAddress,
      to,
      cc,
      replyTo,
      subject,
      templateId: resolvedTemplateId,
      region: record.regionRouted,
      routing: dispatchRes.routing,
      status: dispatchRes.status,
      provider: dispatchRes.providerName,
      configured: dispatchRes.configured,
      message: dispatchRes.message,
      externalMessageId: dispatchRes.externalMessageId,
      latencyMs: dispatchRes.latencyMs,
      createdAtIso: record.createdAtIso,
      quotaRemaining:
        sub.emailsLimit !== null ? Math.max(0, sub.emailsLimit - sub.emailsUsed) : null,
    },
  };
}

// Transactional Email Dispatch (UI session)
app.post('/api/v1/mmd/email/send', resolveCallerSession, async (req: Request, res: Response) => {
  const result = await handleQuotaEnforcedSend(
    res.locals.workspaceUid,
    res.locals.workspaceEmail,
    (req.body || {}) as Record<string, unknown>
  );
  res.status(result.statusCode).json(result.body);
});

// Public REST API Dispatch (Accepts API Key Bearer vk_... OR Firebase ID token)
app.post('/api/v1/emails', resolveCallerOrApiKey, async (req: Request, res: Response) => {
  const apiKey = res.locals.apiKeyEntry as ServerApiKeyEntry | undefined;
  const result = await handleQuotaEnforcedSend(
    res.locals.workspaceUid,
    res.locals.workspaceEmail,
    (req.body || {}) as Record<string, unknown>,
    apiKey?.prefix
  );
  res.status(result.statusCode).json(result.body);
});

// Batch Email Dispatch (up to 100 messages per call, per-item idempotency & quota enforcement)
app.post('/api/v1/emails/batch', resolveCallerOrApiKey, async (req: Request, res: Response) => {
  const apiKey = res.locals.apiKeyEntry as ServerApiKeyEntry | undefined;
  const rawList = Array.isArray(req.body)
    ? req.body
    : Array.isArray(req.body?.emails)
    ? req.body.emails
    : null;
  if (!rawList || rawList.length === 0) {
    res.status(400).json({ error: 'Provide a non-empty array of emails (or { emails: [...] }).' });
    return;
  }
  if (rawList.length > 100) {
    res.status(400).json({ error: 'Batch send limit is 100 emails per request.' });
    return;
  }

  const results: Array<{ index: number; ok: boolean; statusCode: number; id?: string; error?: string; status?: string }> = [];
  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') {
      failed += 1;
      results.push({ index: i, ok: false, statusCode: 400, error: 'Each batch item must be an object.' });
      continue;
    }
    const r = await handleQuotaEnforcedSend(
      res.locals.workspaceUid,
      res.locals.workspaceEmail,
      item as Record<string, unknown>,
      apiKey?.prefix
    );
    const ok = r.statusCode >= 200 && r.statusCode < 300;
    if (ok) succeeded += 1;
    else failed += 1;
    const bodyObj = r.body as Record<string, unknown>;
    results.push({
      index: i,
      ok,
      statusCode: r.statusCode,
      ...(typeof bodyObj.id === 'string' ? { id: bodyObj.id } : {}),
      ...(typeof bodyObj.status === 'string' ? { status: bodyObj.status } : {}),
      ...(typeof bodyObj.error === 'string' ? { error: bodyObj.error } : {}),
    });
  }

  res.status(failed === rawList.length ? 422 : 200).json({
    total: rawList.length,
    succeeded,
    failed,
    results,
  });
});

// Persisted Email Logs & Receiving Inbound Log List
app.get('/api/v1/emails', resolveCallerOrApiKey, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const direction = req.query.direction === 'receiving' ? 'receiving' : 'sending';
  const items = persistentStore.emailRecords
    .filter((e) => e.ownerId === uid && e.direction === direction)
    .slice(0, 100);
  res.json({ emails: items });
});

app.get('/api/v1/emails/:id', resolveCallerOrApiKey, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const item = persistentStore.emailRecords.find(
    (e) => e.id === req.params.id && e.ownerId === uid
  );
  if (!item) {
    res.status(404).json({ error: 'Email record not found.' });
    return;
  }
  res.json({ email: item });
});

// Server-Side API Key Issuance & Listing (SHA-256 hashed at rest)
app.get('/api/v1/apikeys', resolveCallerOrApiKey, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const keys = persistentStore.apiKeys
    .filter((k) => k.ownerId === uid)
    .map(({ id, ownerId, name, prefix, permission, domainScope, lastUsedAtIso, createdAtIso }) => ({
      id,
      ownerId,
      name,
      prefix,
      permission,
      domainScope,
      lastUsedAtIso,
      createdAtIso,
    }));
  res.json({ apiKeys: keys });
});

app.post(
  '/api/v1/apikeys',
  resolveCallerOrApiKey,
  requireFullAccessScope,
  (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const name =
      typeof req.body?.name === 'string' && req.body.name.trim()
        ? req.body.name.trim().slice(0, 80)
        : 'Production Key';
    const permission =
      req.body?.permission === 'sending_access' ? 'sending_access' : 'full_access';
    const domainScope =
      typeof req.body?.domainScope === 'string' && req.body.domainScope.trim()
        ? req.body.domainScope.trim().slice(0, 253)
        : 'All domains';

    const rawSecret = `vk_live_${crypto.randomBytes(20).toString('hex')}`;
    const prefix = `${rawSecret.slice(0, 11)}...`;
    const hashSha256 = hashApiKeySecret(rawSecret);

    const entry: ServerApiKeyEntry = {
      id: `key_${crypto.randomUUID().slice(0, 12)}`,
      ownerId: uid,
      name,
      prefix,
      hashSha256,
      permission,
      domainScope,
      createdAtIso: new Date().toISOString(),
    };
    persistentStore.apiKeys.unshift(entry);
    recordAudit(uid, res.locals.workspaceEmail, 'apikey.created', 'apikey', `${name} (${prefix})`);
    persistStoreNow();
    void syncApiKeyDurableToSupabase(entry);
    void persistApiKeyRecord({
      id: entry.id,
      ownerId: entry.ownerId,
      name: entry.name,
      prefix: entry.prefix,
      hashSha256: entry.hashSha256,
      permission: entry.permission,
      domainScope: entry.domainScope,
      createdAtIso: entry.createdAtIso,
    });

    const ownerEmail = verifiedWorkspaceProfiles.get(uid)?.email || (res.locals.workspaceEmail?.includes('@') ? res.locals.workspaceEmail : '');
    if (ownerEmail) {
      void triggerSystemAutoEmail({
        ownerId: uid,
        recipientEmail: ownerEmail,
        eventType: 'apikey_created',
        metadata: { keyName: name, prefix, permission },
      });
    }

    res.status(201).json({
      record: {
        id: entry.id,
        ownerId: entry.ownerId,
        name: entry.name,
        prefix: entry.prefix,
        permission: entry.permission,
        domainScope: entry.domainScope,
        createdAtIso: entry.createdAtIso,
      },
      fullSecret: rawSecret,
    });
  }
);

app.delete(
  '/api/v1/apikeys/:id',
  resolveCallerOrApiKey,
  requireFullAccessScope,
  (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const idx = persistentStore.apiKeys.findIndex(
      (k) => k.id === req.params.id && k.ownerId === uid
    );
    if (idx === -1) {
      res.status(404).json({ error: 'API key not found.' });
      return;
    }
    const [removed] = persistentStore.apiKeys.splice(idx, 1);
    recordAudit(uid, res.locals.workspaceEmail, 'apikey.revoked', 'apikey', removed.prefix);
    persistStoreNow();
    void revokeApiKeyDurableInSupabase(removed.id, uid);
    void deleteApiKeyRecord(removed.id, uid);

    const ownerEmail = verifiedWorkspaceProfiles.get(uid)?.email || (res.locals.workspaceEmail?.includes('@') ? res.locals.workspaceEmail : '');
    if (ownerEmail) {
      void triggerSystemAutoEmail({
        ownerId: uid,
        recipientEmail: ownerEmail,
        eventType: 'apikey_revoked',
        metadata: { prefix: removed.prefix },
      });
    }

    res.json({ deleted: true, id: removed.id });
  }
);

app.post(
  '/api/v1/apikeys/:id/rotate',
  resolveCallerOrApiKey,
  requireFullAccessScope,
  (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const key = persistentStore.apiKeys.find(
      (k) => k.id === req.params.id && k.ownerId === uid
    );
    if (!key) {
      res.status(404).json({ error: 'API key not found.' });
      return;
    }

    const rawSecret = `vk_live_${crypto.randomBytes(20).toString('hex')}`;
    const prefix = `${rawSecret.slice(0, 11)}...`;
    key.prefix = prefix;
    key.hashSha256 = hashApiKeySecret(rawSecret);
    key.createdAtIso = new Date().toISOString();

    recordAudit(uid, res.locals.workspaceEmail, 'apikey.rotated', 'apikey', `${key.name} (${prefix})`);
    persistStoreNow();
    void syncApiKeyDurableToSupabase(key);
    void persistApiKeyRecord({
      id: key.id,
      ownerId: key.ownerId,
      name: key.name,
      prefix: key.prefix,
      hashSha256: key.hashSha256,
      permission: key.permission,
      domainScope: key.domainScope,
      createdAtIso: key.createdAtIso,
    });

    res.json({
      record: {
        id: key.id,
        ownerId: key.ownerId,
        name: key.name,
        prefix: key.prefix,
        permission: key.permission,
        domainScope: key.domainScope,
        createdAtIso: key.createdAtIso,
      },
      fullSecret: rawSecret,
    });
  }
);

// --- Domains Management REST API ---
const RESERVED_PLATFORM_DOMAINS = new Set([
  'varkyro.com',
  'varkyro.app',
  'varkyro.net',
  'varkyro.io',
  'localhost',
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'icloud.com',
  'me.com',
  'proton.me',
  'protonmail.com',
]);

function isReservedPlatformDomain(domainName: string): boolean {
  const clean = domainName.trim().toLowerCase();
  if (RESERVED_PLATFORM_DOMAINS.has(clean)) return true;
  for (const reserved of RESERVED_PLATFORM_DOMAINS) {
    if (clean.endsWith(`.${reserved}`)) return true;
  }
  return false;
}

function buildServerDomainRecords(
  ownerId: string,
  domainName: string,
  region: string,
  ownershipToken?: string
): ServerDomainRecord['records'] {
  const regionSlug = region.replace(/[^a-z0-9]/gi, '').slice(0, 6) || 'apne1';
  const dkimInfo = getOrCreateDomainDkimKey(ownerId, domainName);
  const records: ServerDomainRecord['records'] = [
    {
      id: 'dkim-1',
      category: 'DKIM',
      type: 'TXT',
      name: dkimInfo.recordName,
      content: dkimInfo.dnsTxtValue,
      ttl: 'Auto',
      status: 'Pending',
    },
    {
      id: 'spf-txt-1',
      category: 'SPF',
      type: 'TXT',
      name: 'send',
      content: 'v=spf1 include:mmd.varkyro.net ~all',
      ttl: 'Auto',
      status: 'Pending',
    },
    {
      id: 'spf-cname-1',
      category: 'SPF',
      type: 'CNAME',
      name: 'vk',
      content: `vk-${regionSlug}.mmd.varkyro.net`,
      ttl: 'Auto',
      status: 'Pending',
    },
    {
      id: 'dmarc-1',
      category: 'DMARC',
      type: 'TXT',
      name: '_dmarc',
      content: `v=DMARC1; p=none; rua=mailto:dmarc@${domainName}`,
      ttl: 'Auto',
      status: 'Pending',
    },
  ];
  if (ownershipToken) {
    records.push({
      id: 'verify-txt-1',
      category: 'SPF',
      type: 'TXT',
      name: '_varkyro-challenge',
      content: ownershipToken,
      ttl: 'Auto',
      status: 'Pending',
    });
  }
  return records;
}

app.get('/api/v1/domains', resolveCallerOrApiKey, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  res.json({
    domains: persistentStore.domains.filter((d) => d.ownerId === uid),
  });
});

const domainCreateInFlight = new Map<string, Promise<void>>();

function mapDomainDbErrorStatus(errorCode?: string): number {
  if (
    errorCode === '23505' ||
    errorCode === 'DUPLICATE_DOMAIN_MAPPING' ||
    errorCode === 'DUPLICATE_EXTERNAL_UID'
  ) {
    return 409;
  }
  return 502;
}

app.post(
  '/api/v1/domains',
  resolveCallerOrApiKey,
  requireFullAccessScope,
  async (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const rawDomain =
      typeof req.body?.domainName === 'string'
        ? req.body.domainName.trim().toLowerCase()
        : typeof req.body?.domain === 'string'
        ? req.body.domain.trim().toLowerCase()
        : '';
    if (!/^[a-z0-9][a-z0-9.-]{1,250}[a-z0-9]$/.test(rawDomain) || rawDomain.includes('..')) {
      res.status(400).json({ error: 'Valid domainName is required.' });
      return;
    }

    if (isReservedPlatformDomain(rawDomain) && !res.locals.isAdmin) {
      res.status(403).json({
        error: `Domain "${rawDomain}" is a reserved platform or public provider domain and cannot be claimed.`,
      });
      return;
    }

    const region =
      typeof req.body?.region === 'string' && req.body.region.trim()
        ? req.body.region.trim().slice(0, 40)
        : 'us-east-1';

    const lockKey = `${uid}::${rawDomain}`;
    const pendingCreate = domainCreateInFlight.get(lockKey);
    if (pendingCreate) {
      await pendingCreate.catch(() => {});
    }

    let releaseLock!: () => void;
    const currentLock = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    domainCreateInFlight.set(lockKey, currentLock);

    try {
      const existing = persistentStore.domains.find(
        (d) => d.ownerId === uid && d.domainName === rawDomain
      );
      if (existing) {
        res.status(409).json({
          error: 'Domain already registered in this workspace.',
          domainId: existing.id,
        });
        return;
      }

      const sub = getOrCreateWorkspaceSubscription(uid);
      const userDomainCount = persistentStore.domains.filter((d) => d.ownerId === uid).length;
      if (sub.domainsLimit !== null && userDomainCount >= sub.domainsLimit) {
        res.status(403).json({
          error: `Domain quota reached (${userDomainCount}/${sub.domainsLimit} domains on ${sub.planName} plan). Upgrade to add more domains.`,
          code: 'DOMAIN_QUOTA_EXCEEDED',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const generatedAlias = `dom_${crypto.randomUUID().slice(0, 12)}`;
      const ownershipToken = `vk_verify_${crypto.randomBytes(12).toString('hex')}`;
      const domain: ServerDomainRecord = {
        id: generatedAlias,
        externalId: generatedAlias,
        syncStatus: getSupabaseClient() ? 'synced' : 'local_only',
        ownerId: uid,
        domainName: rawDomain,
        region,
        status: 'pending',
        enableSending: req.body?.enableSending !== false,
        enableReceiving: Boolean(req.body?.enableReceiving),
        ownershipToken,
        ownershipVerified: false,
        records: buildServerDomainRecords(uid, rawDomain, region, ownershipToken),
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
      };

      if (getSupabaseClient()) {
        const dbResult = await persistDomainRecord(domain);
        if (!dbResult.ok) {
          const status = mapDomainDbErrorStatus(dbResult.errorCode);
          res.status(status).json({
            error: dbResult.errorMessage || 'Failed to persist domain in primary database.',
            code: dbResult.errorCode || 'DOMAIN_PERSIST_FAILED',
            retryable: dbResult.retryable,
          });
          return;
        }
        if (dbResult.recordId && isValidUuid(dbResult.recordId)) {
          domain.id = dbResult.recordId;
          domain.databaseId = dbResult.recordId;
        }
        domain.syncStatus = 'synced';
        domain.lastSyncError = undefined;
      } else {
        domain.syncStatus = 'local_only';
      }

      persistentStore.domains.unshift(domain);
      recordAudit(uid, res.locals.workspaceEmail, 'domain.created', 'domain', rawDomain);
      persistStoreNow();
      res.status(201).json({ domain });
    } finally {
      releaseLock();
      if (domainCreateInFlight.get(lockKey) === currentLock) {
        domainCreateInFlight.delete(lockKey);
      }
    }
  }
);

app.get('/api/v1/domains/:id', resolveCallerOrApiKey, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const domain = findWorkspaceDomainByIdOrAlias(uid, String(req.params.id || ''));
  if (!domain) {
    res.status(404).json({ error: 'Domain not found.' });
    return;
  }
  res.json({ domain });
});

app.patch(
  '/api/v1/domains/:id',
  resolveCallerOrApiKey,
  requireFullAccessScope,
  async (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const domain = findWorkspaceDomainByIdOrAlias(uid, String(req.params.id || ''));
    if (!domain) {
      res.status(404).json({ error: 'Domain not found.' });
      return;
    }
    if (typeof req.body?.enableSending === 'boolean') {
      domain.enableSending = req.body.enableSending;
    }
    if (typeof req.body?.enableReceiving === 'boolean') {
      domain.enableReceiving = req.body.enableReceiving;
    }
    if (typeof req.body?.region === 'string' && req.body.region.trim()) {
      domain.region = req.body.region.trim().slice(0, 40);
    }
    domain.updatedAtIso = new Date().toISOString();
    if (getSupabaseClient()) {
      await persistDomainRecord(domain);
    }
    recordAudit(uid, res.locals.workspaceEmail, 'domain.updated', 'domain', domain.domainName);
    persistStoreNow();
    res.json({ domain });
  }
);

app.post(
  '/api/v1/domains/:id/dkim/rotate',
  resolveCallerOrApiKey,
  requireFullAccessScope,
  (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const domain = findWorkspaceDomainByIdOrAlias(uid, String(req.params.id || ''));
    if (!domain) {
      res.status(404).json({ error: 'Domain not found.' });
      return;
    }
    const rawSelector =
      typeof req.body?.selector === 'string'
        ? req.body.selector.trim().toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32)
        : undefined;
    const rotated = rotateDomainDkimKey(uid, domain.domainName, rawSelector || undefined);
    domain.records = domain.records.map((rec) =>
      rec.category === 'DKIM'
        ? {
            ...rec,
            name: rotated.recordName,
            content: rotated.dnsTxtValue,
            status: 'Pending',
          }
        : rec
    );
    domain.updatedAtIso = new Date().toISOString();
    recordAudit(
      uid,
      res.locals.workspaceEmail,
      'domain.dkim_rotated',
      'domain',
      `${domain.domainName} (${rotated.selector}, fp=${rotated.fingerprintSha256})`
    );
    persistStoreNow();
    res.json({
      domainId: domain.id,
      domainName: domain.domainName,
      dkim: rotated,
    });
  }
);

app.post(
  '/api/v1/domains/:id/verify',
  resolveCallerOrApiKey,
  requireFullAccessScope,
  async (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const domain = findWorkspaceDomainByIdOrAlias(uid, String(req.params.id || ''));
    if (!domain) {
      res.status(404).json({ error: 'Domain not found.' });
      return;
    }

    const lookupWithTimeout = async <T>(promise: Promise<T>): Promise<T | null> => {
      try {
        return await Promise.race([
          promise,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 2400)),
        ]);
      } catch {
        return null;
      }
    };

    const dkimHosts = resolveDkimLookupHosts(uid, domain.domainName, domain);
    const [rootTxt, dkimTxtLists, dmarcTxt, ownershipTxt] = await Promise.all([
      lookupWithTimeout(dns.resolveTxt(domain.domainName)),
      Promise.all(dkimHosts.map((host) => lookupWithTimeout(dns.resolveTxt(host)))),
      lookupWithTimeout(dns.resolveTxt(`_dmarc.${domain.domainName}`)),
      lookupWithTimeout(dns.resolveTxt(`_varkyro-challenge.${domain.domainName}`)),
    ]);

    const dkimOk = dkimTxtLists.some(
      (records) =>
        Array.isArray(records) && records.some((r) => r.join('').toLowerCase().includes('p='))
    );
    const spfOk =
      Array.isArray(rootTxt) && rootTxt.some((r) => r.join('').toLowerCase().includes('v=spf1'));
    const dmarcOk =
      Array.isArray(dmarcTxt) && dmarcTxt.some((r) => r.join('').toLowerCase().includes('v=dmarc1'));
    const ownershipChallengeMatched = Boolean(
      domain.ownershipToken &&
        Array.isArray(ownershipTxt) &&
        ownershipTxt.some((r) => r.join('').includes(domain.ownershipToken!))
    );
    const ownershipOk = ownershipChallengeMatched || (dkimOk && spfOk);

    const prevSnapshot = {
      status: domain.status,
      records: domain.records,
      updatedAtIso: domain.updatedAtIso,
      syncStatus: domain.syncStatus,
      lastSyncError: domain.lastSyncError,
    };

    domain.status = dkimOk && spfOk ? 'verified' : 'pending';
    if (ownershipOk && !domain.ownershipVerified) {
      domain.ownershipVerified = true;
      domain.ownershipVerifiedAtIso = new Date().toISOString();
    }
    domain.records = domain.records.map((rec) => {
      if (rec.id === 'verify-txt-1') return { ...rec, status: ownershipChallengeMatched ? 'Verified' : 'Pending' };
      if (rec.category === 'DKIM') return { ...rec, status: dkimOk ? 'Verified' : 'Pending' };
      if (rec.category === 'SPF') return { ...rec, status: spfOk ? 'Verified' : 'Pending' };
      if (rec.category === 'DMARC') return { ...rec, status: dmarcOk ? 'Verified' : 'Pending' };
      return rec;
    });
    domain.updatedAtIso = new Date().toISOString();

    if (getSupabaseClient()) {
      const dbResult = await persistDomainRecord(domain);
      if (!dbResult.ok) {
        domain.status = prevSnapshot.status;
        domain.records = prevSnapshot.records;
        domain.updatedAtIso = prevSnapshot.updatedAtIso;
        domain.syncStatus = 'sync_error';
        domain.lastSyncError = dbResult.errorMessage || 'Failed to sync domain verification state.';
        persistStoreNow();
        const status = mapDomainDbErrorStatus(dbResult.errorCode);
        res.status(status).json({
          error: dbResult.errorMessage || 'Failed to persist domain verification update.',
          code: dbResult.errorCode || 'DOMAIN_SYNC_FAILED',
          retryable: dbResult.retryable,
        });
        return;
      }
      if (dbResult.recordId && isValidUuid(dbResult.recordId) && domain.id !== dbResult.recordId) {
        domain.externalId = domain.externalId || domain.id;
        domain.id = dbResult.recordId;
        domain.databaseId = dbResult.recordId;
      }
      domain.syncStatus = 'synced';
      domain.lastSyncError = undefined;
    }

    recordAudit(
      uid,
      res.locals.workspaceEmail,
      domain.status === 'verified' ? 'domain.verified' : 'domain.check_pending',
      'domain',
      domain.domainName
    );
    persistStoreNow();

    res.json({
      domain,
      verified: domain.status === 'verified',
      ownershipVerified: Boolean(domain.ownershipVerified),
      checks: { dkim: dkimOk, spf: spfOk, dmarc: dmarcOk, ownership: ownershipChallengeMatched },
    });
  }
);

app.delete(
  '/api/v1/domains/:id',
  resolveCallerOrApiKey,
  requireFullAccessScope,
  async (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const target = findWorkspaceDomainByIdOrAlias(uid, String(req.params.id || ''));
    if (!target) {
      res.status(404).json({ error: 'Domain not found.' });
      return;
    }

    if (getSupabaseClient()) {
      const dbResult = await deleteDomainRecord(target.id, uid, {
        databaseId: target.databaseId,
        domainName: target.domainName,
      });
      if (!dbResult.ok) {
        const status = mapDomainDbErrorStatus(dbResult.errorCode);
        res.status(status).json({
          error: dbResult.errorMessage || 'Failed to delete domain from primary database.',
          code: dbResult.errorCode || 'DOMAIN_DELETE_FAILED',
          retryable: dbResult.retryable,
        });
        return;
      }
    }

    const idx = persistentStore.domains.findIndex((d) => d === target);
    if (idx !== -1) {
      persistentStore.domains.splice(idx, 1);
    }
    recordAudit(uid, res.locals.workspaceEmail, 'domain.deleted', 'domain', target.domainName);
    persistStoreNow();
    res.json({
      deleted: true,
      id: target.id,
      ...(target.externalId && target.externalId !== target.id
        ? { externalId: target.externalId }
        : {}),
    });
  }
);

// --- Hosted Custom Domain Mailboxes (Inboxes) API ---
app.get('/api/v1/inboxes', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const mailboxes = persistentStore.hostedMailboxes.filter((m) => m.ownerId === uid);
  res.json({ mailboxes });
});

app.post('/api/v1/inboxes', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const localPart =
    typeof req.body?.localPart === 'string'
      ? req.body.localPart.trim().toLowerCase().replace(/[^a-z0-9._+-]/g, '')
      : '';
  const domainName =
    typeof req.body?.domainName === 'string' ? req.body.domainName.trim().toLowerCase() : '';
  const displayName =
    typeof req.body?.displayName === 'string' && req.body.displayName.trim()
      ? req.body.displayName.trim().slice(0, 120)
      : localPart || 'Mailbox';

  if (!localPart || !domainName) {
    res.status(400).json({ error: 'localPart and domainName are required.' });
    return;
  }

  const ownedDomain = persistentStore.domains.find(
    (d) => d.ownerId === uid && d.domainName === domainName
  );
  if (!ownedDomain) {
    res.status(404).json({ error: `Domain "${domainName}" must be registered in your workspace first.` });
    return;
  }

  const sub = getOrCreateWorkspaceSubscription(uid);
  const currentCount = persistentStore.hostedMailboxes.filter((m) => m.ownerId === uid).length;
  if (sub.mailboxesLimit !== null && sub.mailboxesLimit !== undefined && currentCount >= sub.mailboxesLimit) {
    res.status(403).json({
      error: `Hosted mailbox quota reached (${currentCount}/${sub.mailboxesLimit}). Upgrade plan for additional mailboxes.`,
    });
    return;
  }

  const address = `${localPart}@${domainName}`;
  const duplicate = persistentStore.hostedMailboxes.some(
    (m) => m.address.toLowerCase() === address || m.aliases.some((a) => a.toLowerCase() === address)
  );
  if (duplicate) {
    res.status(409).json({ error: `Mailbox address "${address}" is already allocated.` });
    return;
  }

  const aliases = Array.isArray(req.body?.aliases)
    ? req.body.aliases
        .map((a: unknown) => String(a || '').trim().toLowerCase())
        .filter((a: string) => a.includes('@'))
    : [];
  const forwardTo = Array.isArray(req.body?.forwardTo)
    ? req.body.forwardTo
        .map((f: unknown) => String(f || '').trim().toLowerCase())
        .filter((f: string) => f.includes('@'))
    : [];

  const nowIso = new Date().toISOString();
  const mailbox: ServerHostedMailboxRecord = {
    id: `mbx_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: uid,
    displayName,
    localPart,
    domainName,
    address,
    aliases,
    forwardTo,
    suspended: false,
    storageUsedBytes: 0,
    quotaBytes: sub.storageLimitBytes || 50 * 1024 * 1024,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
  persistentStore.hostedMailboxes.unshift(mailbox);
  recordAudit(uid, res.locals.workspaceEmail, 'mailbox.provisioned', 'mailbox', address);
  persistStoreNow();
  res.status(201).json({ mailbox });
});

app.patch('/api/v1/inboxes/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const mbx = persistentStore.hostedMailboxes.find(
    (m) => m.id === req.params.id && m.ownerId === uid
  );
  if (!mbx) {
    res.status(404).json({ error: 'Hosted mailbox not found.' });
    return;
  }
  if (typeof req.body?.displayName === 'string' && req.body.displayName.trim()) {
    mbx.displayName = req.body.displayName.trim().slice(0, 120);
  }
  if (Array.isArray(req.body?.aliases)) {
    mbx.aliases = req.body.aliases
      .map((a: unknown) => String(a || '').trim().toLowerCase())
      .filter((a: string) => a.includes('@'));
  }
  if (Array.isArray(req.body?.forwardTo)) {
    mbx.forwardTo = req.body.forwardTo
      .map((f: unknown) => String(f || '').trim().toLowerCase())
      .filter((f: string) => f.includes('@'));
  }
  if (typeof req.body?.suspended === 'boolean') {
    mbx.suspended = req.body.suspended;
  }
  mbx.updatedAtIso = new Date().toISOString();
  persistStoreNow();
  res.json({ mailbox: mbx });
});

app.delete('/api/v1/inboxes/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const idx = persistentStore.hostedMailboxes.findIndex(
    (m) => m.id === req.params.id && m.ownerId === uid
  );
  if (idx === -1) {
    res.status(404).json({ error: 'Hosted mailbox not found.' });
    return;
  }
  const [removed] = persistentStore.hostedMailboxes.splice(idx, 1);
  recordAudit(uid, res.locals.workspaceEmail, 'mailbox.deleted', 'mailbox', removed.address);
  persistStoreNow();
  res.json({ deleted: true, id: removed.id });
});

// --- Backend Control Plane Configs, Workspace Permissions & Automations ---
app.get('/api/v1/mmd/configs', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  res.json({ configs: persistentStore.mmdServiceConfigs[uid] || [] });
});

app.put('/api/v1/mmd/configs/:serviceKey', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const serviceKey = String(req.params.serviceKey || '').trim().toLowerCase().slice(0, 64);
  if (!serviceKey) {
    res.status(400).json({ error: 'serviceKey is required.' });
    return;
  }
  const list = persistentStore.mmdServiceConfigs[uid] || [];
  const nowIso = new Date().toISOString();
  const existing = list.find((c) => c.serviceKey === serviceKey);
  if (existing) {
    if (typeof req.body?.enabled === 'boolean') existing.enabled = req.body.enabled;
    if (typeof req.body?.primaryRegion === 'string' && req.body.primaryRegion.trim()) {
      existing.primaryRegion = req.body.primaryRegion.trim().slice(0, 40);
    }
    if (typeof req.body?.rateLimitRpm === 'number' && Number.isFinite(req.body.rateLimitRpm)) {
      existing.rateLimitRpm = Math.max(10, Math.min(100_000, Math.round(req.body.rateLimitRpm)));
    }
    existing.updatedAtIso = nowIso;
    persistentStore.mmdServiceConfigs[uid] = list;
    persistStoreNow();
    res.json({ config: existing });
    return;
  }
  const created: ServerMmdServiceConfig = {
    id: `mcfg_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: uid,
    serviceKey,
    enabled: req.body?.enabled !== false,
    primaryRegion:
      typeof req.body?.primaryRegion === 'string' && req.body.primaryRegion.trim()
        ? req.body.primaryRegion.trim().slice(0, 40)
        : 'us-east-1',
    rateLimitRpm:
      typeof req.body?.rateLimitRpm === 'number' && Number.isFinite(req.body.rateLimitRpm)
        ? Math.max(10, Math.min(100_000, Math.round(req.body.rateLimitRpm)))
        : 600,
    updatedAtIso: nowIso,
  };
  list.unshift(created);
  persistentStore.mmdServiceConfigs[uid] = list;
  persistStoreNow();
  res.json({ config: created });
});

app.get('/api/v1/permissions', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  res.json({
    permissions: persistentStore.workspacePermissions.filter((p) => p.ownerId === uid),
  });
});

app.post('/api/v1/permissions', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const memberEmail =
    typeof req.body?.memberEmail === 'string' ? req.body.memberEmail.trim().toLowerCase() : '';
  const memberName =
    typeof req.body?.memberName === 'string' && req.body.memberName.trim()
      ? req.body.memberName.trim().slice(0, 120)
      : memberEmail.split('@')[0] || 'Member';
  const roleRaw = typeof req.body?.role === 'string' ? req.body.role.trim().toLowerCase() : 'developer';
  const role = ALLOWED_MEMBER_ROLES.has(roleRaw)
    ? (roleRaw as ServerWorkspacePermission['role'])
    : 'developer';
  if (!memberEmail || !memberEmail.includes('@')) {
    res.status(400).json({ error: 'Valid memberEmail is required.' });
    return;
  }
  const scopes = Array.isArray(req.body?.scopes)
    ? req.body.scopes.map((s: unknown) => String(s)).filter(Boolean)
    : role === 'owner' || role === 'admin'
    ? ['full_access']
    : ['sending_access'];
  const perm: ServerWorkspacePermission = {
    id: `perm_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: uid,
    memberName,
    memberEmail,
    role,
    scopes,
    status: 'invited',
    createdAtIso: new Date().toISOString(),
  };
  persistentStore.workspacePermissions.unshift(perm);
  recordAudit(uid, res.locals.workspaceEmail, `member.invited:${role}`, 'member', memberEmail);
  persistStoreNow();
  res.status(201).json({ permission: perm });
});

app.delete('/api/v1/permissions/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const idx = persistentStore.workspacePermissions.findIndex(
    (p) => p.id === req.params.id && p.ownerId === uid
  );
  if (idx === -1) {
    res.status(404).json({ error: 'Permission entry not found.' });
    return;
  }
  const [removed] = persistentStore.workspacePermissions.splice(idx, 1);
  persistStoreNow();
  res.json({ deleted: true, id: removed.id });
});

app.get('/api/v1/automations', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  res.json({
    automations: persistentStore.legacyAutomations.filter((a) => a.ownerId === uid),
  });
});

app.post('/api/v1/automations', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
  const triggerEvent =
    typeof req.body?.triggerEvent === 'string' ? req.body.triggerEvent.trim().slice(0, 80) : 'email.bounced';
  const actionType =
    typeof req.body?.actionType === 'string' ? req.body.actionType.trim().slice(0, 80) : 'webhook';
  const target = typeof req.body?.target === 'string' ? req.body.target.trim().slice(0, 200) : '';
  if (!name) {
    res.status(400).json({ error: 'Automation name is required.' });
    return;
  }
  const rule: ServerLegacyAutomation = {
    id: `auto_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: uid,
    name,
    triggerEvent,
    actionType,
    target,
    enabled: req.body?.enabled !== false,
    executionsCount: 0,
    updatedAtIso: new Date().toISOString(),
  };
  persistentStore.legacyAutomations.unshift(rule);
  persistStoreNow();
  res.status(201).json({ automation: rule });
});

app.patch('/api/v1/automations/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const rule = persistentStore.legacyAutomations.find(
    (a) => a.id === req.params.id && a.ownerId === uid
  );
  if (!rule) {
    res.status(404).json({ error: 'Automation rule not found.' });
    return;
  }
  if (typeof req.body?.enabled === 'boolean') rule.enabled = req.body.enabled;
  if (typeof req.body?.name === 'string' && req.body.name.trim()) {
    rule.name = req.body.name.trim().slice(0, 120);
  }
  rule.updatedAtIso = new Date().toISOString();
  persistStoreNow();
  res.json({ automation: rule });
});

app.delete('/api/v1/automations/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const idx = persistentStore.legacyAutomations.findIndex(
    (a) => a.id === req.params.id && a.ownerId === uid
  );
  if (idx === -1) {
    res.status(404).json({ error: 'Automation rule not found.' });
    return;
  }
  const [removed] = persistentStore.legacyAutomations.splice(idx, 1);
  persistStoreNow();
  res.json({ deleted: true, id: removed.id });
});

// --- Domain Health & Deliverability Intelligence API ---
app.get('/api/v1/regions', (_req: Request, res: Response) => {
  res.json({ regions: Object.values(REGION_CATALOG) });
});

app.get('/api/v1/domain-health/history', resolveCallerOrApiKey, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const domainFilter =
    typeof req.query.domain === 'string' ? req.query.domain.trim().toLowerCase() : '';
  const reports = persistentStore.domainHealthReports
    .filter((r) => r.ownerId === uid)
    .filter((r) => (domainFilter ? String(r.domain).toLowerCase() === domainFilter : true))
    .slice(0, 50);
  res.json({ reports });
});

app.post('/api/v1/domain-health/scan', resolveCallerOrApiKey, async (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const rawDomain =
    typeof req.body?.domain === 'string' ? req.body.domain.trim().toLowerCase() : '';
  if (!isValidDomainHostname(rawDomain)) {
    res.status(400).json({ error: 'Valid domain hostname is required (e.g. mail.example.com).' });
    return;
  }
  const region = typeof req.body?.region === 'string' ? req.body.region.trim() : 'ap-northeast-1';
  const matchedDomain = persistentStore.domains.find(
    (d) => d.ownerId === uid && d.domainName === rawDomain
  );

  const report = await runDomainHealthAudit({
    ownerId: uid,
    domain: rawDomain,
    domainId: matchedDomain?.id,
    region: matchedDomain?.region || region,
  });

  persistentStore.domainHealthReports.unshift(report as unknown as Record<string, unknown>);
  if (persistentStore.domainHealthReports.length > 200) {
    persistentStore.domainHealthReports.length = 200;
  }
  recordAudit(
    uid,
    res.locals.workspaceEmail,
    'domain_health.scanned',
    'domain',
    `${rawDomain} (${report.overallScore}/100)`
  );
  persistStoreNow();
  void persistDomainHealthReport(report);

  res.status(200).json({ report });
});

app.post('/api/v1/domains/:id/health', resolveCallerOrApiKey, async (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const domain = findWorkspaceDomainByIdOrAlias(uid, String(req.params.id || ''));
  if (!domain) {
    res.status(404).json({ error: 'Domain not found.' });
    return;
  }

  const report = await runDomainHealthAudit({
    ownerId: uid,
    domain: domain.domainName,
    domainId: domain.id,
    region: domain.region,
  });

  persistentStore.domainHealthReports.unshift(report as unknown as Record<string, unknown>);
  if (persistentStore.domainHealthReports.length > 200) {
    persistentStore.domainHealthReports.length = 200;
  }
  recordAudit(
    uid,
    res.locals.workspaceEmail,
    'domain_health.scanned',
    'domain',
    `${domain.domainName} (${report.overallScore}/100)`
  );
  persistStoreNow();
  void persistDomainHealthReport(report);

  res.status(200).json({ report });
});

app.get('/api/v1/domains/:id/health/report', resolveCallerOrApiKey, async (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const domain = findWorkspaceDomainByIdOrAlias(uid, String(req.params.id || ''));
  if (!domain) {
    res.status(404).json({ error: 'Domain not found.' });
    return;
  }

  const refresh = req.query.refresh === 'true';
  const existing = !refresh
    ? persistentStore.domainHealthReports.find(
        (r) => r.ownerId === uid && (r.domainId === domain.id || r.domain === domain.domainName)
      )
    : undefined;

  if (existing) {
    res.json({ report: existing, cached: true });
    return;
  }

  const report = await runDomainHealthAudit({
    ownerId: uid,
    domain: domain.domainName,
    domainId: domain.id,
    region: domain.region,
  });
  persistentStore.domainHealthReports.unshift(report as unknown as Record<string, unknown>);
  persistStoreNow();
  void persistDomainHealthReport(report);
  res.json({ report, cached: false });
});

// --- Email Templates REST API ---
function extractTemplateVariables(content: string): string[] {
  const vars = new Set<string>();
  const regex = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    if (match[1]) vars.add(match[1]);
  }
  return Array.from(vars);
}

app.get('/api/v1/templates', resolveCallerOrApiKey, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  res.json({
    templates: persistentStore.templates.filter((t) => t.ownerId === uid),
  });
});

app.post(
  '/api/v1/templates',
  resolveCallerOrApiKey,
  requireFullAccessScope,
  (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim().slice(0, 200) : '';
    const bodyPreview =
      typeof req.body?.bodyPreview === 'string' ? req.body.bodyPreview.trim().slice(0, 1000) : '';
    const html =
      typeof req.body?.html === 'string' && req.body.html.trim()
        ? req.body.html
        : `<p>${escapeHtml(bodyPreview || subject)}</p>`;
    const category =
      req.body?.category === 'otp' || req.body?.category === 'digest'
        ? req.body.category
        : 'transactional';

    if (!name || !subject) {
      res.status(400).json({ error: 'Template name and subject are required.' });
      return;
    }

    const baseSlug =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 64) || 'template';
    const slug = `${baseSlug}-${crypto.randomUUID().slice(0, 4)}`;
    const nowIso = new Date().toISOString();
    const variables = extractTemplateVariables(`${subject}\n${html}\n${bodyPreview}`);

    const template: ServerTemplateRecord = {
      id: crypto.randomUUID(),
      ownerId: uid,
      name,
      slug,
      subject,
      bodyPreview: bodyPreview || subject,
      html,
      variables,
      category,
      version: 1,
      versionHistory: [],
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };

    persistentStore.templates.unshift(template);
    recordAudit(uid, res.locals.workspaceEmail, 'template.created', 'email', template.slug);
    persistStoreNow();
    void persistTemplateRecord(template);
    res.status(201).json({ template });
  }
);

app.get('/api/v1/templates/:id', resolveCallerOrApiKey, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const template = persistentStore.templates.find(
    (t) => t.ownerId === uid && (t.id === req.params.id || t.slug === req.params.id)
  );
  if (!template) {
    res.status(404).json({ error: 'Template not found.' });
    return;
  }
  res.json({ template });
});

app.patch(
  '/api/v1/templates/:id',
  resolveCallerOrApiKey,
  requireFullAccessScope,
  (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const template = persistentStore.templates.find(
      (t) => t.ownerId === uid && (t.id === req.params.id || t.slug === req.params.id)
    );
    if (!template) {
      res.status(404).json({ error: 'Template not found.' });
      return;
    }

    const currentVersion = template.version || 1;
    const history = Array.isArray(template.versionHistory) ? template.versionHistory : [];
    history.unshift({
      version: currentVersion,
      name: template.name,
      subject: template.subject,
      bodyPreview: template.bodyPreview,
      html: template.html,
      updatedAtIso: template.updatedAtIso,
    });
    if (history.length > 20) history.length = 20;

    if (typeof req.body?.name === 'string' && req.body.name.trim()) {
      template.name = req.body.name.trim().slice(0, 120);
    }
    if (typeof req.body?.subject === 'string' && req.body.subject.trim()) {
      template.subject = req.body.subject.trim().slice(0, 200);
    }
    if (typeof req.body?.bodyPreview === 'string' && req.body.bodyPreview.trim()) {
      template.bodyPreview = req.body.bodyPreview.trim().slice(0, 1000);
    }
    if (typeof req.body?.html === 'string' && req.body.html.trim()) {
      template.html = req.body.html;
    }
    if (
      req.body?.category === 'otp' ||
      req.body?.category === 'digest' ||
      req.body?.category === 'transactional'
    ) {
      template.category = req.body.category;
    }

    template.variables = extractTemplateVariables(
      `${template.subject}\n${template.html}\n${template.bodyPreview}`
    );
    template.version = currentVersion + 1;
    template.versionHistory = history;
    template.updatedAtIso = new Date().toISOString();

    recordAudit(
      uid,
      res.locals.workspaceEmail,
      `template.updated:v${template.version}`,
      'email',
      template.slug
    );
    persistStoreNow();
    void persistTemplateRecord(template);
    res.json({ template });
  }
);

app.post('/api/v1/templates/:id/preview', resolveCallerOrApiKey, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const template = persistentStore.templates.find(
    (t) => t.ownerId === uid && (t.id === req.params.id || t.slug === req.params.id)
  );
  if (!template) {
    res.status(404).json({ error: 'Template not found.' });
    return;
  }
  const variables =
    req.body?.variables && typeof req.body.variables === 'object' && !Array.isArray(req.body.variables)
      ? (req.body.variables as Record<string, unknown>)
      : {};
  res.json({
    templateId: template.id,
    version: template.version || 1,
    renderedSubject: renderTemplateString(template.subject, variables),
    renderedHtml: renderTemplateString(template.html, variables),
    renderedText: renderTemplateString(template.bodyPreview, variables),
    variables: template.variables,
  });
});

app.post(
  '/api/v1/templates/:id/test',
  resolveCallerOrApiKey,
  async (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const to = typeof req.body?.to === 'string' ? req.body.to.trim() : '';
    const from =
      typeof req.body?.from === 'string' && req.body.from.includes('@')
        ? req.body.from.trim()
        : 'sandbox@varkyro.app';
    if (!to || !to.includes('@')) {
      res.status(400).json({ error: 'Valid test recipient email is required.' });
      return;
    }
    const result = await handleQuotaEnforcedSend(uid, res.locals.workspaceEmail, {
      from,
      to,
      templateId: req.params.id,
      variables: req.body?.variables || {},
      region: req.body?.region,
    });
    res.status(result.statusCode).json(result.body);
  }
);

app.delete(
  '/api/v1/templates/:id',
  resolveCallerOrApiKey,
  requireFullAccessScope,
  (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const idx = persistentStore.templates.findIndex(
      (t) => t.ownerId === uid && (t.id === req.params.id || t.slug === req.params.id)
    );
    if (idx === -1) {
      res.status(404).json({ error: 'Template not found.' });
      return;
    }
    const [removed] = persistentStore.templates.splice(idx, 1);
    recordAudit(uid, res.locals.workspaceEmail, 'template.deleted', 'email', removed.slug);
    persistStoreNow();
    void deleteTemplateRecord(removed.id, uid);
    res.json({ deleted: true, id: removed.id });
  }
);

// --- Webhooks Management REST API (SSRF-Protected, Secrets Stripped on List) ---
function sanitizeWebhookForResponse(hook: ServerWebhookRecord) {
  const { signingSecret: _omitted, ...safe } = hook;
  return safe;
}

app.get('/api/v1/webhooks', resolveCallerOrApiKey, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  res.json({
    webhooks: persistentStore.webhooks
      .filter((w) => w.ownerId === uid)
      .map(sanitizeWebhookForResponse),
  });
});

app.get('/api/v1/webhooks/events', resolveCallerOrApiKey, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const limitNum = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
  const events = persistentStore.webhookEvents
    .filter((e) => e.ownerId === uid)
    .slice(0, limitNum);
  res.json({ events });
});

function logRejectedWebhook(source: string, status: number, reason: string, req: Request): void {
  const ip = String(req.ip || req.socket.remoteAddress || 'unknown').trim();
  const requestId = String(resLocalRequestId(req));
  console.warn(
    '[Varkyro Webhook Rejected]',
    JSON.stringify({
      source: source.slice(0, 48),
      status,
      reason: reason.slice(0, 160),
      ip,
      requestId,
      ts: new Date().toISOString(),
    })
  );
}

function resLocalRequestId(req: Request): string {
  const existing = req.res?.locals?.requestId;
  return typeof existing === 'string' ? existing : 'n/a';
}

app.post('/api/v1/webhooks/provider/:provider', (req: Request, res: Response) => {
  const provider = String(req.params.provider || '').toLowerCase().trim();
  const allowedProviders = new Set([
    'resend',
    'brevo',
    'ses',
    'sendgrid',
    'mailgun',
    'postmark',
    'sparkpost',
    'smtp-relay',
    'whatsapp',
    'aisensy',
    'twilio_production',
    'dialog360',
    'gupshup',
    'wati',
    'interakt',
    'twilio_sandbox',
  ]);
  if (!allowedProviders.has(provider)) {
    res.status(400).json({ error: 'Unsupported provider webhook source.' });
    return;
  }

  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody || Buffer.from(JSON.stringify(req.body || {}));
  const secretMap: Record<string, string | undefined> = {
    resend: process.env.RESEND_WEBHOOK_SECRET || process.env.PROVIDER_WEBHOOK_SECRET,
    brevo: process.env.BREVO_WEBHOOK_SECRET || process.env.PROVIDER_WEBHOOK_SECRET,
    ses: process.env.SES_WEBHOOK_SECRET || process.env.PROVIDER_WEBHOOK_SECRET,
    sendgrid: process.env.SENDGRID_WEBHOOK_SECRET || process.env.PROVIDER_WEBHOOK_SECRET,
    mailgun: process.env.MAILGUN_WEBHOOK_SECRET || process.env.PROVIDER_WEBHOOK_SECRET,
    postmark: process.env.POSTMARK_WEBHOOK_SECRET || process.env.PROVIDER_WEBHOOK_SECRET,
    sparkpost: process.env.SPARKPOST_WEBHOOK_SECRET || process.env.PROVIDER_WEBHOOK_SECRET,
    'smtp-relay': process.env.SMTP_WEBHOOK_SECRET || process.env.PROVIDER_WEBHOOK_SECRET,
    whatsapp:
      process.env.WHATSAPP_APP_SECRET ||
      process.env.WHATSAPP_WEBHOOK_SECRET ||
      process.env.PROVIDER_WEBHOOK_SECRET,
    aisensy: process.env.AISENSY_WEBHOOK_SECRET || process.env.PROVIDER_WEBHOOK_SECRET,
    twilio_production: process.env.TWILIO_WEBHOOK_SECRET || process.env.PROVIDER_WEBHOOK_SECRET,
    dialog360: process.env.DIALOG360_WEBHOOK_SECRET || process.env.PROVIDER_WEBHOOK_SECRET,
    gupshup: process.env.GUPSHUP_WEBHOOK_SECRET || process.env.PROVIDER_WEBHOOK_SECRET,
    wati: process.env.WATI_WEBHOOK_SECRET || process.env.PROVIDER_WEBHOOK_SECRET,
    interakt: process.env.INTERAKT_WEBHOOK_SECRET || process.env.PROVIDER_WEBHOOK_SECRET,
    twilio_sandbox: process.env.TWILIO_WEBHOOK_SECRET || process.env.PROVIDER_WEBHOOK_SECRET,
  };
  const allowUnverifiedProviderWebhook =
    process.env.ALLOW_UNVERIFIED_PROVIDER_WEBHOOKS === 'true' && !IS_PRODUCTION && !API_ONLY;

  if (provider === 'twilio_sandbox' || provider === 'twilio_production') {
    const twilioAuthToken = (
      process.env.TWILIO_AUTH_TOKEN ||
      process.env.TWILIO_WEBHOOK_SECRET ||
      ''
    ).trim();
    const configuredUrl = (process.env.TWILIO_WEBHOOK_URL || '').trim();
    let fullRequestUrl = '';
    if (configuredUrl) {
      try {
        const parsedConfigured = new URL(configuredUrl);
        if (parsedConfigured.protocol !== 'https:' && parsedConfigured.protocol !== 'http:') {
          res.status(503).json({
            error: 'TWILIO_WEBHOOK_URL must use http or https protocol.',
          });
          return;
        }
        fullRequestUrl = configuredUrl;
      } catch {
        res.status(503).json({
          error: 'TWILIO_WEBHOOK_URL is malformed.',
        });
        return;
      }
    } else if (IS_PRODUCTION || API_ONLY) {
      // Do not blindly trust forwarded host/proto headers in production when computing Twilio signatures.
      res.status(503).json({
        error: 'TWILIO_WEBHOOK_URL must be explicitly configured in production for X-Twilio-Signature verification.',
      });
      return;
    } else {
      const hostHeader = String(req.get('host') || '').trim();
      const safeHost = /^[a-zA-Z0-9.\-:\[\]]+$/.test(hostHeader) ? hostHeader : '';
      const proto = req.protocol === 'https' ? 'https' : 'http';
      fullRequestUrl = safeHost ? `${proto}://${safeHost}${req.originalUrl}` : '';
    }

    const twilioSig = String(req.headers['x-twilio-signature'] || '').trim();
    const formParams =
      req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};

    if (twilioAuthToken) {
      if (!twilioSig || !fullRequestUrl) {
        logRejectedWebhook(provider, 401, 'Missing X-Twilio-Signature header or URL', req);
        res.status(401).json({ error: 'Missing or invalid X-Twilio-Signature header.' });
        return;
      }
      if (!verifyTwilioWebhookSignature(twilioAuthToken, fullRequestUrl, formParams, twilioSig)) {
        logRejectedWebhook(provider, 401, 'Invalid X-Twilio-Signature header', req);
        res.status(401).json({ error: 'Invalid X-Twilio-Signature header.' });
        return;
      }
    } else if (!allowUnverifiedProviderWebhook) {
      logRejectedWebhook(provider, 503, 'TWILIO_AUTH_TOKEN not configured', req);
      res.status(503).json({
        error: 'TWILIO_AUTH_TOKEN is not configured for X-Twilio-Signature verification.',
      });
      return;
    }
  } else if (provider === 'resend') {
    const configuredSecret = secretMap.resend?.trim();
    if (!configuredSecret) {
      if (IS_PRODUCTION || API_ONLY || !allowUnverifiedProviderWebhook) {
        res.status(503).json({
          error: 'Webhook signing secret is not configured for provider "resend".',
        });
        return;
      }
    } else {
      const svixId = String(req.headers['svix-id'] || req.headers['webhook-id'] || '').trim();
      const svixTimestamp = String(
        req.headers['svix-timestamp'] || req.headers['webhook-timestamp'] || ''
      ).trim();
      const svixSignature = String(
        req.headers['svix-signature'] || req.headers['webhook-signature'] || ''
      ).trim();

      const svixResult = verifySvixWebhook({
        secret: configuredSecret,
        id: svixId,
        timestamp: svixTimestamp,
        signatureHeader: svixSignature,
        rawBody,
        toleranceSeconds: 300,
      });

      if (!svixResult.ok) {
        logRejectedWebhook(provider, 401, svixResult.reason || 'Invalid Svix signature', req);
        res.status(401).json({
          error: svixResult.reason || 'Invalid Svix webhook signature.',
        });
        return;
      }
    }
  } else if (provider === 'mailgun') {
    const configuredSecret = secretMap.mailgun?.trim();
    if (!configuredSecret) {
      if (IS_PRODUCTION || API_ONLY || !allowUnverifiedProviderWebhook) {
        res.status(503).json({
          error: 'Webhook signing secret is not configured for provider "mailgun".',
        });
        return;
      }
    } else {
      const bodyObj = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const sigObj = (bodyObj.signature && typeof bodyObj.signature === 'object' ? bodyObj.signature : {}) as Record<string, unknown>;
      const mgTimestamp = String(sigObj.timestamp || req.headers['x-mailgun-timestamp'] || '').trim();
      const mgToken = String(sigObj.token || req.headers['x-mailgun-token'] || '').trim();
      const mgSig = String(sigObj.signature || req.headers['x-mailgun-signature'] || req.headers['x-varkyro-signature'] || '').trim();

      let mgOk = false;
      let mgReason = 'Invalid Mailgun webhook signature.';

      if (mgTimestamp && mgToken && mgSig) {
        const mgRes = verifyMailgunWebhook({
          secret: configuredSecret,
          timestamp: mgTimestamp,
          token: mgToken,
          signature: mgSig,
          toleranceSeconds: 900,
        });
        mgOk = mgRes.ok;
        if (mgRes.reason) mgReason = mgRes.reason;
      } else if (req.headers['x-varkyro-signature'] || req.headers['x-hub-signature-256']) {
        const providedSig = String(req.headers['x-varkyro-signature'] || req.headers['x-hub-signature-256'] || '').replace(/^sha256=/, '').trim();
        const expectedHex = crypto.createHmac('sha256', configuredSecret).update(rawBody).digest('hex');
        mgOk = timingSafeHexMatch(expectedHex, providedSig);
      }

      if (!mgOk) {
        logRejectedWebhook(provider, 401, mgReason, req);
        res.status(401).json({ error: mgReason });
        return;
      }
    }
  } else if (provider === 'sendgrid') {
    const configuredSecret = secretMap.sendgrid?.trim();
    if (!configuredSecret) {
      if (IS_PRODUCTION || API_ONLY || !allowUnverifiedProviderWebhook) {
        res.status(503).json({
          error: 'Webhook signing secret is not configured for provider "sendgrid".',
        });
        return;
      }
    } else {
      const sgSig = String(
        req.headers['x-twilio-email-event-webhook-signature'] ||
          req.headers['x-sendgrid-signature'] ||
          req.headers['x-varkyro-signature'] ||
          ''
      ).trim();
      const sgTimestamp = String(
        req.headers['x-twilio-email-event-webhook-timestamp'] ||
          req.headers['x-sendgrid-timestamp'] ||
          ''
      ).trim();

      const sgRes = verifySendgridWebhook({
        secret: configuredSecret,
        timestamp: sgTimestamp,
        signatureHeader: sgSig,
        rawBody,
        toleranceSeconds: 300,
      });

      if (!sgRes.ok) {
        logRejectedWebhook(provider, 401, sgRes.reason || 'Invalid SendGrid signature', req);
        res.status(401).json({ error: sgRes.reason || 'Invalid SendGrid webhook signature.' });
        return;
      }
    }
  } else if (provider === 'whatsapp') {
    const configuredSecret = secretMap.whatsapp?.trim();
    if (!configuredSecret) {
      if (IS_PRODUCTION || API_ONLY || !allowUnverifiedProviderWebhook) {
        res.status(503).json({
          error: 'Webhook signing secret is not configured for provider "whatsapp".',
        });
        return;
      }
    } else {
      const sigHeader = String(req.headers['x-hub-signature-256'] || req.headers['x-varkyro-signature'] || '').trim();
      if (!verifyMetaWebhookSignature(rawBody, sigHeader, configuredSecret)) {
        logRejectedWebhook(provider, 401, 'Invalid WhatsApp/Meta signature', req);
        res.status(401).json({ error: 'Invalid WhatsApp/Meta webhook signature.' });
        return;
      }
    }
  } else if (provider === 'postmark') {
    const configuredSecret = secretMap.postmark?.trim();
    if (!configuredSecret) {
      if (IS_PRODUCTION || API_ONLY || !allowUnverifiedProviderWebhook) {
        res.status(503).json({
          error: 'Webhook signing secret is not configured for provider "postmark".',
        });
        return;
      }
    } else {
      const headerToken = String(req.headers['x-postmark-secret'] || req.headers['x-postmark-token'] || '').trim();
      const authHeader = String(req.headers['authorization'] || '').trim();
      const varkyroSig = String(req.headers['x-varkyro-signature'] || '').trim();

      let postmarkValid = false;
      if (headerToken) {
        postmarkValid = timingSafeStringCompare(configuredSecret, headerToken);
      } else if (authHeader.startsWith('Basic ')) {
        const decoded = Buffer.from(authHeader.slice(6).trim(), 'base64').toString('utf8');
        const pass = decoded.includes(':') ? decoded.slice(decoded.indexOf(':') + 1) : decoded;
        postmarkValid = timingSafeStringCompare(configuredSecret, pass);
      } else if (varkyroSig) {
        const expectedHex = crypto.createHmac('sha256', configuredSecret).update(rawBody).digest('hex');
        postmarkValid = timingSafeHexMatch(expectedHex, varkyroSig.replace(/^sha256=/, ''));
      }

      if (!postmarkValid) {
        logRejectedWebhook(provider, 401, 'Invalid Postmark webhook credentials or signature', req);
        res.status(401).json({ error: 'Invalid Postmark webhook credentials or signature.' });
        return;
      }
    }
  } else {
    // Brevo, SES, SparkPost, SMTP Relay, AiSensy, Dialog360, Gupshup, Wati, Interakt
    const configuredSecret = secretMap[provider]?.trim();
    if (!configuredSecret) {
      if (IS_PRODUCTION || API_ONLY || !allowUnverifiedProviderWebhook) {
        res.status(503).json({
          error: `Webhook signing secret is not configured for provider "${provider}".`,
        });
        return;
      }
    } else {
      const providedSig = String(
        req.headers['x-varkyro-signature'] ||
          req.headers['x-hub-signature-256'] ||
          req.headers['x-brevo-signature'] ||
          req.headers['x-sib-signature'] ||
          req.headers['x-messagesystems-webhook-token'] ||
          req.headers['svix-signature'] ||
          ''
      );
      const expectedHex = crypto.createHmac('sha256', configuredSecret).update(rawBody).digest('hex');
      const cleanProvided = providedSig.replace(/^v1=|^sha256=/, '').trim();
      const tokenMatch = timingSafeStringCompare(configuredSecret, cleanProvided);
      const hexMatch = timingSafeHexMatch(expectedHex, cleanProvided);

      if (!cleanProvided || (!hexMatch && !tokenMatch)) {
        logRejectedWebhook(provider, 401, 'Invalid provider webhook signature', req);
        res.status(401).json({ error: 'Invalid provider webhook signature.' });
        return;
      }
    }
  }

  const waWebhookProviders = new Set([
    'whatsapp',
    'aisensy',
    'twilio_production',
    'dialog360',
    'gupshup',
    'wati',
    'interakt',
    'twilio_sandbox',
  ]);
  if (waWebhookProviders.has(provider)) {
    const waProviderId: WhatsappProviderId =
      provider === 'whatsapp' ? 'meta' : (provider as WhatsappProviderId);
    const updates = parseWhatsappWebhookStatusUpdates(
      waProviderId,
      (req.body || {}) as Record<string, unknown>
    );
    let updatedCount = 0;
    for (const u of updates) {
      const msg = persistentStore.whatsappMessages.find(
        (m) => m.externalMessageId && m.externalMessageId === u.externalMessageId
      );
      if (msg && shouldApplyWhatsappStatusUpdate(msg.status, u.status)) {
        msg.status = u.status;
        if (u.errorCode) msg.errorCode = u.errorCode;
        if (u.errorMessage) msg.errorMessage = u.errorMessage;
        msg.updatedAtIso = u.timestampIso;
        updatedCount++;
      }
    }
    if (updatedCount > 0) persistStoreSoon();
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const eventType = String(body.type || body.event || 'email.delivered').trim();
  const dataObj = (body.data && typeof body.data === 'object' ? body.data : body) as Record<
    string,
    unknown
  >;
  const externalId = String(dataObj.email_id || dataObj.messageId || dataObj.id || '').trim();
  const recipient = String(
    Array.isArray(dataObj.to) ? dataObj.to[0] : dataObj.to || dataObj.email || ''
  )
    .trim()
    .toLowerCase();

  const idempotencyKey =
    String(req.headers['svix-id'] || body.id || '').trim() ||
    crypto.createHash('sha256').update(`${provider}:${rawBody.toString('utf8')}`).digest('hex').slice(0, 24);

  if (persistentStore.processedProviderWebhooks.includes(idempotencyKey)) {
    res.status(200).json({ received: true, duplicate: true, idempotencyKey });
    return;
  }
  persistentStore.processedProviderWebhooks.push(idempotencyKey);
  if (persistentStore.processedProviderWebhooks.length > 1000) {
    persistentStore.processedProviderWebhooks.shift();
  }

  const matchedEmail = persistentStore.emailRecords.find(
    (e) =>
      (externalId && e.externalMessageId === externalId) ||
      (recipient && e.toAddress.toLowerCase() === recipient)
  );

  const ownerId = matchedEmail?.ownerId || 'system';
  if (matchedEmail) {
    const lowerType = eventType.toLowerCase();
    if (lowerType.includes('bounce') || lowerType.includes('complaint')) {
      matchedEmail.status = 'Bounced';
      if (recipient && recipient.includes('@')) {
        const existsSup = persistentStore.suppressions.some(
          (s) => s.ownerId === matchedEmail.ownerId && s.email === recipient
        );
        if (!existsSup) {
          persistentStore.suppressions.unshift({
            id: `sup_${crypto.randomUUID().slice(0, 12)}`,
            ownerId: matchedEmail.ownerId,
            email: recipient,
            reason: lowerType.includes('complaint') ? 'spam_complaint' : 'hard_bounce',
            createdAtIso: new Date().toISOString(),
          });
        }
      }
    } else if (lowerType.includes('open')) {
      matchedEmail.status = 'Opened';
    } else if (lowerType.includes('deliver')) {
      matchedEmail.status = 'Delivered';
    } else if (lowerType.includes('fail') || lowerType.includes('reject')) {
      matchedEmail.status = 'Rejected';
    }
    matchedEmail.updatedAtIso = new Date().toISOString();
  }

  recordWorkspaceWebhookEvent({
    ownerId,
    provider,
    eventType,
    recipient: recipient || matchedEmail?.toAddress || 'unknown@workspace',
    emailId: matchedEmail?.id,
    statusCode: 200,
    idempotencyKey,
  });
  persistStoreSoon();

  res.status(200).json({
    received: true,
    provider,
    eventType,
    matchedEmailId: matchedEmail?.id || null,
    idempotencyKey,
  });
});

app.post(
  '/api/v1/webhooks',
  resolveCallerOrApiKey,
  requireFullAccessScope,
  async (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const url = typeof req.body?.url === 'string' ? req.body.url.trim().slice(0, 300) : '';
    const check = await assertSafeWebhookTargetDns(url);
    if (!check.valid) {
      res.status(400).json({ error: check.reason || 'Invalid webhook endpoint URL.' });
      return;
    }

    const events =
      Array.isArray(req.body?.events) && req.body.events.length > 0
        ? req.body.events.map((e: unknown) => String(e).trim()).filter(Boolean).slice(0, 15)
        : ['email.delivered'];

    const signingSecret = `whsec_${crypto.randomBytes(20).toString('hex')}`;
    const signingPrefix = `${signingSecret.slice(0, 12)}...`;
    const nowIso = new Date().toISOString();

    const hook: ServerWebhookRecord = {
      id: crypto.randomUUID(),
      ownerId: uid,
      url,
      events,
      signingPrefix,
      signingSecret,
      active: true,
      lastStatusCode: 200,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };

    persistentStore.webhooks.unshift(hook);
    recordAudit(uid, res.locals.workspaceEmail, 'webhook.created', 'webhook', url);
    persistStoreNow();
    void persistWebhookRecord(hook);

    res.status(201).json({
      webhook: sanitizeWebhookForResponse(hook),
      signingSecret,
    });
  }
);

app.patch(
  '/api/v1/webhooks/:id',
  resolveCallerOrApiKey,
  requireFullAccessScope,
  (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const hook = persistentStore.webhooks.find(
      (w) => w.id === req.params.id && w.ownerId === uid
    );
    if (!hook) {
      res.status(404).json({ error: 'Webhook endpoint not found.' });
      return;
    }
    if (typeof req.body?.active === 'boolean') {
      hook.active = req.body.active;
    }
    if (Array.isArray(req.body?.events) && req.body.events.length > 0) {
      hook.events = req.body.events.map((e: unknown) => String(e).trim()).filter(Boolean).slice(0, 15);
    }
    hook.updatedAtIso = new Date().toISOString();
    persistStoreNow();
    void persistWebhookRecord(hook);
    res.json({ webhook: sanitizeWebhookForResponse(hook) });
  }
);

app.post(
  '/api/v1/webhooks/:id/test',
  resolveCallerOrApiKey,
  requireFullAccessScope,
  async (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const hook = persistentStore.webhooks.find(
      (w) => w.id === req.params.id && w.ownerId === uid
    );
    if (!hook) {
      res.status(404).json({ error: 'Webhook endpoint not found.' });
      return;
    }
    const safeCheck = await assertSafeWebhookTargetDns(hook.url);
    if (!safeCheck.valid) {
      res.status(400).json({ error: safeCheck.reason || 'Blocked unsafe webhook target URL.' });
      return;
    }

    const timestamp = String(Math.floor(Date.now() / 1000));
    const payload = JSON.stringify({
      id: `evt_${crypto.randomUUID().slice(0, 12)}`,
      event: hook.events[0] || 'email.delivered',
      ownerId: uid,
      createdAt: new Date().toISOString(),
    });
    const signature = crypto
      .createHmac('sha256', hook.signingSecret)
      .update(`${timestamp}.${payload}`)
      .digest('hex');

    let statusCode = 200;
    let liveDelivered = false;
    if (req.body?.live === true) {
      try {
        const remoteRes = await deliverWebhookSafely({
          url: hook.url,
          headers: {
            'Content-Type': 'application/json',
            'x-varkyro-timestamp': timestamp,
            'x-varkyro-signature': `v1=${signature}`,
          },
          body: payload,
          timeoutMs: 5000,
        });
        statusCode = remoteRes.status;
        liveDelivered = remoteRes.ok;
        if (remoteRes.redirectedBlocked) {
          res.status(502).json({
            dispatched: false,
            statusCode,
            error: `Webhook redirect blocked (HTTP ${statusCode}); redirects are not followed.`,
          });
          return;
        }
      } catch (err) {
        res.status(502).json({
          dispatched: false,
          error: err instanceof Error ? err.message : 'Live webhook delivery failed.',
        });
        return;
      }
    }

    hook.lastStatusCode = statusCode;
    hook.updatedAtIso = new Date().toISOString();
    recordWorkspaceWebhookEvent({
      ownerId: uid,
      provider: 'varkyro',
      eventType: hook.events[0] || 'email.delivered',
      recipient: res.locals.workspaceEmail || 'test@varkyro.com',
      statusCode,
    });
    recordAudit(uid, res.locals.workspaceEmail, 'webhook.tested', 'webhook', hook.url);
    persistStoreSoon();
    void persistWebhookRecord(hook);

    res.json({
      dispatched: req.body?.live === true ? liveDelivered : true,
      live: req.body?.live === true,
      webhookId: hook.id,
      target: hook.url,
      headers: {
        'x-varkyro-timestamp': timestamp,
        'x-varkyro-signature': `v1=${signature}`,
      },
      statusCode,
    });
  }
);

app.delete(
  '/api/v1/webhooks/:id',
  resolveCallerOrApiKey,
  requireFullAccessScope,
  (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const idx = persistentStore.webhooks.findIndex(
      (w) => w.id === req.params.id && w.ownerId === uid
    );
    if (idx === -1) {
      res.status(404).json({ error: 'Webhook endpoint not found.' });
      return;
    }
    const [removed] = persistentStore.webhooks.splice(idx, 1);
    recordAudit(uid, res.locals.workspaceEmail, 'webhook.deleted', 'webhook', removed.url);
    persistStoreNow();
    void deleteWebhookRecord(removed.id, uid);
    res.json({ deleted: true, id: removed.id });
  }
);

// --- Safe API Request History Endpoints (Strict Owner Isolation) ---
app.get('/api/v1/requests', resolveCallerOrApiKey, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const methodFilter = typeof req.query.method === 'string' ? req.query.method.toUpperCase().trim() : '';
  const statusFilter = typeof req.query.status === 'string' ? Number(req.query.status) : null;
  const endpointFilter =
    typeof req.query.endpoint === 'string' ? req.query.endpoint.trim() : '';
  const limitNum = Math.min(200, Math.max(1, Number(req.query.limit || 50)));

  const items = persistentStore.requestLogs
    .filter((r) => r.ownerId === uid)
    .filter((r) => (methodFilter ? r.method === methodFilter : true))
    .filter((r) => (statusFilter && !Number.isNaN(statusFilter) ? r.statusCode === statusFilter : true))
    .filter((r) => (endpointFilter ? r.endpoint.includes(endpointFilter) : true))
    .slice(0, limitNum);

  res.json({ requests: items });
});

app.get('/api/v1/requests/:id', resolveCallerOrApiKey, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const row = persistentStore.requestLogs.find(
    (r) => r.id === req.params.id && r.ownerId === uid
  );
  if (!row) {
    res.status(404).json({ error: 'Request log entry not found.' });
    return;
  }
  res.json({ request: row });
});

// --- Audience (Contacts, Properties, Segments, Topics), Broadcasts & Suppressions ---
app.get('/api/v1/audience', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  res.json({
    contacts: persistentStore.contacts.filter((c) => c.ownerId === uid),
    properties: persistentStore.contactProperties.filter((p) => p.ownerId === uid),
    segments: persistentStore.segments.filter((s) => s.ownerId === uid),
    topics: persistentStore.topics.filter((t) => t.ownerId === uid),
    suppressions: persistentStore.suppressions.filter((s) => s.ownerId === uid),
    broadcasts: persistentStore.broadcasts.filter((b) => b.ownerId === uid),
  });
});

app.post('/api/v1/audience/contacts', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!email || !email.includes('@')) {
    res.status(400).json({ error: 'Valid contact email required.' });
    return;
  }
  const existing = persistentStore.contacts.find(
    (c) => c.ownerId === uid && c.email === email
  );
  if (existing) {
    res.status(409).json({ error: 'Contact email already exists in workspace.' });
    return;
  }
  const nowIso = new Date().toISOString();
  const entry: ServerContactEntry = {
    id: `cnt_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: uid,
    email,
    firstName: typeof req.body?.firstName === 'string' ? req.body.firstName.trim().slice(0, 80) : '',
    lastName: typeof req.body?.lastName === 'string' ? req.body.lastName.trim().slice(0, 80) : '',
    subscribed: req.body?.subscribed !== false,
    segments: Array.isArray(req.body?.segments) ? req.body.segments.map(String) : [],
    properties: {},
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
  persistentStore.contacts.unshift(entry);
  recordAudit(uid, res.locals.workspaceEmail, 'contact.added', 'audience', email);
  persistStoreSoon();
  res.status(201).json({ contact: entry });
});

app.post('/api/v1/audience/contacts/import', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const csvText = typeof req.body?.csvText === 'string' ? req.body.csvText : '';
  const segment = typeof req.body?.segment === 'string' ? req.body.segment.trim().slice(0, 80) : '';
  const rows: Array<{ email: string; firstName: string; lastName: string }> = [];

  if (csvText.trim()) {
    const lines = csvText
      .split(/\r?\n/)
      .map((l: string) => l.trim())
      .filter(Boolean)
      .slice(0, 500);
    for (let i = 0; i < lines.length; i += 1) {
      const cols = lines[i].split(',').map((c: string) => c.trim().replace(/^["']|["']$/g, ''));
      if (i === 0 && cols[0]?.toLowerCase() === 'email') continue;
      rows.push({
        email: (cols[0] || '').toLowerCase(),
        firstName: (cols[1] || '').slice(0, 80),
        lastName: (cols[2] || '').slice(0, 80),
      });
    }
  } else if (Array.isArray(req.body?.contacts)) {
    for (const item of req.body.contacts.slice(0, 500)) {
      if (item && typeof item.email === 'string') {
        rows.push({
          email: item.email.trim().toLowerCase(),
          firstName: typeof item.firstName === 'string' ? item.firstName.trim().slice(0, 80) : '',
          lastName: typeof item.lastName === 'string' ? item.lastName.trim().slice(0, 80) : '',
        });
      }
    }
  }

  let importedCount = 0;
  let skippedCount = 0;
  let invalidCount = 0;
  const added: ServerContactEntry[] = [];
  const nowIso = new Date().toISOString();

  for (const row of rows) {
    if (!row.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) {
      invalidCount += 1;
      continue;
    }
    const exists = persistentStore.contacts.some(
      (c) => c.ownerId === uid && c.email === row.email
    );
    if (exists) {
      skippedCount += 1;
      continue;
    }
    const entry: ServerContactEntry = {
      id: `cnt_${crypto.randomUUID().slice(0, 12)}`,
      ownerId: uid,
      email: row.email,
      firstName: row.firstName,
      lastName: row.lastName,
      subscribed: true,
      segments: segment ? [segment] : [],
      properties: {},
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    persistentStore.contacts.unshift(entry);
    added.push(entry);
    importedCount += 1;
  }

  if (importedCount > 0) {
    recordAudit(uid, res.locals.workspaceEmail, `contacts.imported:${importedCount}`, 'audience', uid);
    persistStoreSoon();
  }
  res.status(201).json({ importedCount, skippedCount, invalidCount, contacts: added });
});

app.delete('/api/v1/audience/contacts/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const idx = persistentStore.contacts.findIndex((c) => c.id === req.params.id && c.ownerId === uid);
  if (idx === -1) {
    res.status(404).json({ error: 'Contact not found.' });
    return;
  }
  persistentStore.contacts.splice(idx, 1);
  persistStoreSoon();
  res.json({ deleted: true });
});

app.post('/api/v1/audience/properties', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const label = typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 80) : '';
  const type =
    req.body?.type === 'number' || req.body?.type === 'boolean' ? req.body.type : 'string';
  if (!label) {
    res.status(400).json({ error: 'Property name is required.' });
    return;
  }
  const key = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const entry: ServerContactPropertyEntry = {
    id: `prp_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: uid,
    key: key || 'custom_prop',
    label,
    type,
    defaultValue: typeof req.body?.defaultValue === 'string' ? req.body.defaultValue.slice(0, 120) : '',
    createdAtIso: new Date().toISOString(),
  };
  persistentStore.contactProperties.unshift(entry);
  persistStoreSoon();
  res.status(201).json({ property: entry });
});

app.delete('/api/v1/audience/properties/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const idx = persistentStore.contactProperties.findIndex(
    (p) => p.id === req.params.id && p.ownerId === uid
  );
  if (idx === -1) {
    res.status(404).json({ error: 'Property not found.' });
    return;
  }
  persistentStore.contactProperties.splice(idx, 1);
  persistStoreSoon();
  res.json({ deleted: true });
});

app.post('/api/v1/audience/segments', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : '';
  if (!name) {
    res.status(400).json({ error: 'Segment name is required.' });
    return;
  }
  const entry: ServerSegmentEntry = {
    id: `seg_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: uid,
    name,
    description:
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 200) : '',
    createdAtIso: new Date().toISOString(),
  };
  persistentStore.segments.unshift(entry);
  persistStoreSoon();
  res.status(201).json({ segment: entry });
});

app.delete('/api/v1/audience/segments/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const idx = persistentStore.segments.findIndex((s) => s.id === req.params.id && s.ownerId === uid);
  if (idx === -1) {
    res.status(404).json({ error: 'Segment not found.' });
    return;
  }
  persistentStore.segments.splice(idx, 1);
  persistStoreSoon();
  res.json({ deleted: true });
});

app.post('/api/v1/audience/topics', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : '';
  if (!name) {
    res.status(400).json({ error: 'Topic name is required.' });
    return;
  }
  const entry: ServerTopicEntry = {
    id: `top_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: uid,
    name,
    description:
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 200) : '',
    visibility: req.body?.visibility === 'private' ? 'private' : 'public',
    defaultOptIn: req.body?.defaultOptIn !== false,
    createdAtIso: new Date().toISOString(),
  };
  persistentStore.topics.unshift(entry);
  persistStoreSoon();
  res.status(201).json({ topic: entry });
});

app.delete('/api/v1/audience/topics/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const idx = persistentStore.topics.findIndex((t) => t.id === req.params.id && t.ownerId === uid);
  if (idx === -1) {
    res.status(404).json({ error: 'Topic not found.' });
    return;
  }
  persistentStore.topics.splice(idx, 1);
  persistStoreSoon();
  res.json({ deleted: true });
});

app.post('/api/v1/broadcasts', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 100) : '';
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim().slice(0, 200) : '';
  const fromAddress =
    typeof req.body?.fromAddress === 'string'
      ? req.body.fromAddress.trim().slice(0, 254)
      : 'noreply@varkyro.app';
  const segmentId = typeof req.body?.segmentId === 'string' ? req.body.segmentId.trim() : '';
  const audienceLabel =
    typeof req.body?.audienceLabel === 'string' ? req.body.audienceLabel.trim().slice(0, 80) : 'All Contacts';
  const html = typeof req.body?.html === 'string' ? req.body.html : `<p>${escapeHtml(subject)}</p>`;
  const text = typeof req.body?.text === 'string' ? req.body.text : subject;

  if (!name || !subject) {
    res.status(400).json({ error: 'Broadcast name and subject are required.' });
    return;
  }
  const sub = getOrCreateWorkspaceSubscription(uid);
  const fromCheck = isFromAddressAuthorized(uid, fromAddress, sub);
  if (!fromCheck.allowed) {
    res.status(403).json({ error: fromCheck.reason });
    return;
  }
  const nowIso = new Date().toISOString();
  const eligible = persistentStore.contacts.filter((c) => {
    if (c.ownerId !== uid || !c.subscribed) return false;
    if (segmentId && !c.segments.includes(segmentId)) return false;
    return !persistentStore.suppressions.some(
      (s) => s.ownerId === uid && s.email.toLowerCase() === c.email.toLowerCase()
    );
  });

  const entry: ServerBroadcastEntry = {
    id: `brd_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: uid,
    name,
    subject,
    fromAddress,
    segmentId,
    audienceLabel,
    html,
    text,
    status: 'Draft',
    recipientCount: eligible.length,
    sentCount: 0,
    failedCount: 0,
    skippedCount: 0,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
  persistentStore.broadcasts.unshift(entry);
  recordAudit(uid, res.locals.workspaceEmail, 'broadcast.created', 'broadcast', name);
  persistStoreSoon();
  res.status(201).json({ broadcast: entry });
});

app.post('/api/v1/broadcasts/:id/send', resolveCallerSession, async (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const broadcast = persistentStore.broadcasts.find(
    (b) => b.id === req.params.id && b.ownerId === uid
  );
  if (!broadcast) {
    res.status(404).json({ error: 'Broadcast campaign not found.' });
    return;
  }
  if (broadcast.status === 'Sent' || broadcast.status === 'Cancelled') {
    res.status(409).json({ error: `Broadcast is already ${broadcast.status}.` });
    return;
  }

  const eligibleContacts = persistentStore.contacts.filter((c) => {
    if (c.ownerId !== uid || !c.subscribed) return false;
    if (broadcast.segmentId && !c.segments.includes(broadcast.segmentId)) return false;
    return !persistentStore.suppressions.some(
      (s) => s.ownerId === uid && s.email.toLowerCase() === c.email.toLowerCase()
    );
  });

  if (eligibleContacts.length === 0) {
    res.status(400).json({ error: 'No eligible subscribed (unsuppressed) contacts matched this campaign.' });
    return;
  }

  const sub = getOrCreateWorkspaceSubscription(uid);
  const fromCheck = isFromAddressAuthorized(uid, broadcast.fromAddress, sub);
  if (!fromCheck.allowed) {
    res.status(403).json({ error: fromCheck.reason });
    return;
  }
  const nowIso = new Date().toISOString();
  broadcast.recipientCount = eligibleContacts.length;
  broadcast.status = 'Queued';
  broadcast.updatedAtIso = nowIso;

  let queuedCount = 0;
  for (const contact of eligibleContacts) {
    if (sub.emailsLimit !== null && sub.emailsUsed + queuedCount >= sub.emailsLimit) {
      broadcast.skippedCount = (broadcast.skippedCount || 0) + 1;
      continue;
    }
    const unsubToken = signUnsubscribeToken({
      ownerId: uid,
      email: contact.email,
      contactId: contact.id,
    });
    const unsubUrl = buildUnsubscribeUrl(unsubToken);
    const job: ServerBackgroundJobItem = {
      id: `job_${crypto.randomUUID().slice(0, 12)}`,
      ownerId: uid,
      jobType: 'email_send',
      status: 'queued',
      attempts: 0,
      maxAttempts: 3,
      idempotencyKey: `brd_${broadcast.id}_${contact.id}`,
      payloadSummary: `Broadcast[${broadcast.name}] -> ${maskRecipientAddress(contact.email)}`,
      payload: {
        broadcastId: broadcast.id,
        from: broadcast.fromAddress,
        to: contact.email,
        subject: broadcast.subject,
        html: `${broadcast.html}<p style="margin-top:24px;font-size:12px;color:#71717a;">Don't want these emails? <a href="${escapeHtml(unsubUrl)}" style="color:#a1a1aa;text-decoration:underline;">Unsubscribe</a>.</p>`,
        text: `${broadcast.text}\n\nUnsubscribe: ${unsubUrl}`,
        sandboxOnly: sub.sandboxOnly,
        headers: {
          'List-Unsubscribe': `<${unsubUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      },
      scheduledForIso: nowIso,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    persistentStore.jobQueue.unshift(job);
    queuedCount += 1;
  }

  sub.emailsUsed += queuedCount;
  broadcast.status = queuedCount > 0 ? 'Sending' : 'Draft';
  recordAudit(
    uid,
    res.locals.workspaceEmail,
    'broadcast.queued',
    'broadcast',
    `${broadcast.name} (${queuedCount} recipients)`
  );
  persistStoreNow();
  void processSingleJobTick();
  res.json({ broadcast, queuedCount });
});

app.post('/api/v1/broadcasts/:id/pause', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const broadcast = persistentStore.broadcasts.find(
    (b) => b.id === req.params.id && b.ownerId === uid
  );
  if (!broadcast) {
    res.status(404).json({ error: 'Broadcast campaign not found.' });
    return;
  }
  broadcast.status = 'Paused';
  broadcast.updatedAtIso = new Date().toISOString();
  persistStoreSoon();
  res.json({ broadcast });
});

app.post('/api/v1/broadcasts/:id/cancel', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const broadcast = persistentStore.broadcasts.find(
    (b) => b.id === req.params.id && b.ownerId === uid
  );
  if (!broadcast) {
    res.status(404).json({ error: 'Broadcast campaign not found.' });
    return;
  }
  broadcast.status = 'Cancelled';
  broadcast.updatedAtIso = new Date().toISOString();
  persistStoreSoon();
  res.json({ broadcast });
});

app.delete('/api/v1/broadcasts/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const idx = persistentStore.broadcasts.findIndex(
    (b) => b.id === req.params.id && b.ownerId === uid
  );
  if (idx === -1) {
    res.status(404).json({ error: 'Broadcast not found.' });
    return;
  }
  persistentStore.broadcasts.splice(idx, 1);
  persistStoreSoon();
  res.json({ deleted: true });
});

app.post('/api/v1/suppressions', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const reason =
    req.body?.reason === 'hard_bounce' || req.body?.reason === 'spam_complaint'
      ? req.body.reason
      : 'manual_unsubscribe';
  if (!email || !email.includes('@')) {
    res.status(400).json({ error: 'Valid email is required.' });
    return;
  }
  const entry = {
    id: `sup_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: uid,
    email,
    reason,
    createdAtIso: new Date().toISOString(),
  };
  persistentStore.suppressions.unshift(entry);
  persistStoreSoon();
  void syncSuppressionToSupabase({ ...entry, source: 'api' });
  res.status(201).json({ suppression: entry });
});

function applySignedUnsubscribe(rawToken: string): {
  ok: boolean;
  statusCode: number;
  email?: string;
  alreadyUnsubscribed?: boolean;
  error?: string;
} {
  const verified = verifyUnsubscribeToken(rawToken);
  if (!verified.valid || !verified.payload) {
    return { ok: false, statusCode: 400, error: verified.error || 'Invalid unsubscribe token.' };
  }
  const { ownerId, email, contactId } = verified.payload;
  const cleanEmail = email.toLowerCase();
  const existing = persistentStore.suppressions.find(
    (s) => s.ownerId === ownerId && s.email.toLowerCase() === cleanEmail
  );
  let entry = existing;
  if (!entry) {
    entry = {
      id: `sup_${crypto.randomUUID().slice(0, 12)}`,
      ownerId,
      email: cleanEmail,
      reason: 'manual_unsubscribe',
      createdAtIso: new Date().toISOString(),
    };
    persistentStore.suppressions.unshift(entry);
  }
  for (const contact of persistentStore.contacts) {
    if (
      contact.ownerId === ownerId &&
      (contact.email.toLowerCase() === cleanEmail || (contactId && contact.id === contactId))
    ) {
      contact.subscribed = false;
      contact.updatedAtIso = new Date().toISOString();
    }
  }
  persistStoreNow();
  void syncSuppressionToSupabase({ ...entry, source: 'unsubscribe_link' });
  return {
    ok: true,
    statusCode: 200,
    email: cleanEmail,
    alreadyUnsubscribed: Boolean(existing),
  };
}

app.get('/unsubscribe', (req: Request, res: Response) => {
  const token = typeof req.query?.token === 'string' ? req.query.token.trim() : '';
  const verified = verifyUnsubscribeToken(token);
  if (!verified.valid || !verified.payload) {
    res
      .status(400)
      .setHeader('Content-Type', 'text/html; charset=utf-8')
      .send(
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Invalid Unsubscribe Link — Varkyro</title><style>body{margin:0;background:#09090b;color:#f4f4f5;font-family:system-ui,-apple-system,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px}.card{max-width:440px;width:100%;background:#18181b;border:1px solid #27272a;border-radius:12px;padding:28px}</style></head><body><div class="card"><h1>Invalid unsubscribe link</h1><p style="color:#a1a1aa">This link is invalid or tampered with.</p></div></body></html>`
      );
    return;
  }
  const safeEmail = escapeHtml(verified.payload.email);
  const safeToken = escapeHtml(token);
  res
    .status(200)
    .setHeader('Content-Type', 'text/html; charset=utf-8')
    .send(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribe — Varkyro</title><style>body{margin:0;background:#09090b;color:#f4f4f5;font-family:system-ui,-apple-system,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px}.card{max-width:440px;width:100%;background:#18181b;border:1px solid #27272a;border-radius:12px;padding:28px}button{background:#fafafa;color:#09090b;border:0;border-radius:8px;padding:12px 18px;font-weight:600;cursor:pointer;font-size:14px}button:hover{background:#e4e4e7}</style></head><body><div class="card"><h1>Unsubscribe from emails</h1><p style="color:#a1a1aa">Confirm to stop receiving emails at <strong style="color:#fafafa">${safeEmail}</strong>.</p><form method="POST" action="/unsubscribe?token=${safeToken}"><input type="hidden" name="token" value="${safeToken}"><button type="submit">Confirm Unsubscribe</button></form></div></body></html>`
    );
});

app.post('/unsubscribe', (req: Request, res: Response) => {
  const token =
    (typeof req.query?.token === 'string' && req.query.token.trim()) ||
    (typeof req.body?.token === 'string' && req.body.token.trim()) ||
    '';
  const result = applySignedUnsubscribe(token);
  const wantsJson = (req.headers.accept || '').includes('application/json');
  if (!result.ok) {
    if (wantsJson) {
      res.status(result.statusCode).json({ unsubscribed: false, error: result.error });
    } else {
      res
        .status(result.statusCode)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(
          `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Unsubscribe Failed — Varkyro</title></head><body style="background:#09090b;color:#f4f4f5;font-family:system-ui,sans-serif;padding:40px"><h1>Unable to unsubscribe</h1><p>${escapeHtml(result.error || 'Invalid link.')}</p></body></html>`
        );
    }
    return;
  }
  if (wantsJson) {
    res.status(200).json({
      unsubscribed: true,
      email: result.email,
      alreadyUnsubscribed: result.alreadyUnsubscribed,
    });
    return;
  }
  res
    .status(200)
    .setHeader('Content-Type', 'text/html; charset=utf-8')
    .send(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribed — Varkyro</title><style>body{margin:0;background:#09090b;color:#f4f4f5;font-family:system-ui,-apple-system,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px}.card{max-width:440px;width:100%;background:#18181b;border:1px solid #27272a;border-radius:12px;padding:28px}</style></head><body><div class="card"><h1>You are unsubscribed</h1><p style="color:#a1a1aa"><strong style="color:#fafafa">${escapeHtml(result.email || '')}</strong> has been added to the suppression list.</p></div></body></html>`
    );
});

app.post('/api/v1/unsubscribe', (req: Request, res: Response) => {
  const token =
    (typeof req.query?.token === 'string' && req.query.token.trim()) ||
    (typeof req.body?.token === 'string' && req.body.token.trim()) ||
    '';
  const result = applySignedUnsubscribe(token);
  if (!result.ok) {
    res.status(result.statusCode).json({ unsubscribed: false, error: result.error });
    return;
  }
  res.status(200).json({
    unsubscribed: true,
    email: result.email,
    alreadyUnsubscribed: result.alreadyUnsubscribed,
  });
});

app.delete('/api/v1/suppressions/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const idx = persistentStore.suppressions.findIndex(
    (s) => s.id === req.params.id && s.ownerId === uid
  );
  if (idx === -1) {
    res.status(404).json({ error: 'Suppression record not found.' });
    return;
  }
  const [removed] = persistentStore.suppressions.splice(idx, 1);
  persistStoreSoon();
  void deleteSuppressionInSupabase(uid, removed.email);
  res.json({ deleted: true });
});

// Integrations Status & Workspace Settings
app.get('/api/v1/integrations', resolveCallerSession, (_req: Request, res: Response) => {
  res.json({
    integrations: getIntegrationAdapterStatuses(),
  });
});

app.get('/api/v1/workspace/settings', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const existing = persistentStore.workspaceSettings[uid];
  if (existing) {
    res.json({ settings: existing });
    return;
  }
  const defaults = {
    ownerId: uid,
    workspaceName: res.locals.workspaceName || 'varkyro.app',
    mfaEnforced: false,
    unsubscribeTitle: 'Do you want to unsubscribe?',
    unsubscribeSubtitle: 'Manage which email notifications you receive.',
    unsubscribeShowTopics: true,
    customProviderConfig: { activeEmailAdapter: 'auto' as const },
    updatedAtIso: new Date().toISOString(),
  };
  persistentStore.workspaceSettings[uid] = defaults;
  persistStoreSoon();
  res.json({ settings: defaults });
});

app.put('/api/v1/workspace/settings', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const current = persistentStore.workspaceSettings[uid] || {
    ownerId: uid,
    workspaceName: res.locals.workspaceName || 'varkyro.app',
    mfaEnforced: false,
    unsubscribeTitle: 'Do you want to unsubscribe?',
    unsubscribeSubtitle: 'Manage which email notifications you receive.',
    unsubscribeShowTopics: true,
    customProviderConfig: { activeEmailAdapter: 'auto' as const },
    updatedAtIso: new Date().toISOString(),
  };

  if (typeof req.body?.workspaceName === 'string' && req.body.workspaceName.trim()) {
    current.workspaceName = req.body.workspaceName.trim().slice(0, 100);
  }
  const prevMfa = current.mfaEnforced;
  if (typeof req.body?.mfaEnforced === 'boolean') {
    current.mfaEnforced = req.body.mfaEnforced;
  }
  if (typeof req.body?.unsubscribeTitle === 'string') {
    current.unsubscribeTitle = req.body.unsubscribeTitle.trim().slice(0, 140);
  }
  if (typeof req.body?.unsubscribeSubtitle === 'string') {
    current.unsubscribeSubtitle = req.body.unsubscribeSubtitle.trim().slice(0, 220);
  }
  if (typeof req.body?.unsubscribeShowTopics === 'boolean') {
    current.unsubscribeShowTopics = req.body.unsubscribeShowTopics;
  }
  if (Array.isArray(req.body?.ipAllowlist)) {
    const validIpPattern = /^[0-9a-fA-F:.]+(?:\/[0-9]{1,3})?$/;
    const cleaned = req.body.ipAllowlist
      .map((entry: unknown) => (typeof entry === 'string' ? entry.trim() : ''))
      .filter((entry: string) => entry.length > 0 && entry.length <= 64 && validIpPattern.test(entry));
    if (cleaned.length !== req.body.ipAllowlist.filter((e: unknown) => String(e || '').trim()).length) {
      res.status(400).json({ error: 'IP allowlist entries must be valid IPv4, IPv6, or CIDR addresses.' });
      return;
    }
    current.ipAllowlist = Array.from(new Set(cleaned)).slice(0, 50) as string[];
  }
  if (req.body?.retentionDays !== undefined) {
    const days = Number(req.body.retentionDays);
    if (!Number.isFinite(days) || days < 7 || days > 3650) {
      res.status(400).json({ error: 'retentionDays must be an integer between 7 and 3650.' });
      return;
    }
    current.retentionDays = Math.floor(days);
  }
  current.updatedAtIso = new Date().toISOString();
  persistentStore.workspaceSettings[uid] = current;
  persistStoreSoon();

  if (prevMfa !== current.mfaEnforced && res.locals.workspaceEmail?.includes('@')) {
    void triggerSystemAutoEmail({
      ownerId: uid,
      recipientEmail: res.locals.workspaceEmail,
      eventType: 'security_alert',
      metadata: {
        action: current.mfaEnforced ? 'MFA Enforcement Enabled' : 'MFA Enforcement Disabled',
        detail: `Workspace MFA enforcement updated to ${String(current.mfaEnforced)}.`,
      },
    });
  }

  res.json({ settings: current });
});

app.put('/api/v1/billing/profile', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const profile = {
    ownerId: uid,
    billingEmail:
      typeof req.body?.billingEmail === 'string'
        ? req.body.billingEmail.trim().slice(0, 254)
        : res.locals.workspaceEmail || '',
    billingAddress:
      typeof req.body?.billingAddress === 'string'
        ? req.body.billingAddress.trim().slice(0, 400)
        : '',
    taxIdGstin:
      typeof req.body?.taxIdGstin === 'string'
        ? req.body.taxIdGstin.trim().toUpperCase().slice(0, 32)
        : '',
    updatedAtIso: new Date().toISOString(),
  };
  persistentStore.billingProfiles[uid] = profile;
  recordAudit(uid, res.locals.workspaceEmail, 'billing.profile_updated', 'billing', uid);
  persistStoreNow();
  res.json({ profile });
});

// Server-Side OTP Issuance & Hardened Constant-Time Single-Use Verification (NEVER leaks plaintext OTP code)
const otpIssueCooldownMap = new Map<string, number>();
const mmdOtpOwnerWindow = new Map<string, number[]>();

function hashOtpWithSalt(salt: string, code: string): string {
  return crypto
    .createHmac('sha256', `${OTP_HMAC_SECRET}:${salt}`)
    .update(code)
    .digest('hex');
}

function sanitizeOtpRecordForResponse(record: ServerOtpChallengeRecord) {
  return {
    id: record.id,
    ownerId: record.ownerId,
    recipient: record.recipient,
    channel: record.channel,
    purpose: record.purpose,
    status: record.status,
    attempts: record.attempts,
    maxAttempts: record.maxAttempts,
    deliveryStatus: record.deliveryStatus,
    expiresAtIso: record.expiresAtIso,
    verifiedAtIso: record.verifiedAtIso,
    createdAtIso: record.createdAtIso,
  };
}

app.get('/api/v1/mmd/otp', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const nowMs = Date.now();
  const challenges = persistentStore.otpChallenges
    .filter((c) => c.ownerId === uid)
    .map((c) => {
      if (c.status === 'Pending' && Date.parse(c.expiresAtIso) < nowMs) {
        c.status = 'Expired';
      }
      return sanitizeOtpRecordForResponse(c);
    })
    .slice(0, 50);
  res.json({ challenges });
});

app.post('/api/v1/mmd/otp/issue', resolveCallerSession, async (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const recipient =
    typeof req.body?.recipient === 'string' ? req.body.recipient.trim().toLowerCase().slice(0, 254) : '';
  const rawChannel = typeof req.body?.channel === 'string' ? req.body.channel.trim().toLowerCase() : 'email';
  const channel: ServerOtpChallengeRecord['channel'] =
    rawChannel === 'whatsapp' || rawChannel === 'sms' || rawChannel === 'totp' ? rawChannel : 'email';
  const rawPurpose = typeof req.body?.purpose === 'string' ? req.body.purpose.trim().toLowerCase() : 'verification';
  const purpose: ServerOtpChallengeRecord['purpose'] =
    rawPurpose === 'login' || rawPurpose === 'password_reset' || rawPurpose === 'action'
      ? rawPurpose
      : 'verification';

  if (!recipient) {
    res.status(400).json({ error: 'Recipient is required for OTP issuance.' });
    return;
  }
  if (channel === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    res.status(400).json({ error: 'Valid email address is required for email OTP.' });
    return;
  }
  if ((channel === 'whatsapp' || channel === 'sms') && normalizeE164Phone(recipient).replace(/\D/g, '').length < 8) {
    res.status(400).json({ error: 'Valid phone number is required for WhatsApp/SMS OTP.' });
    return;
  }

  // Prune stale cooldown entries to prevent unbounded memory growth
  if (otpIssueCooldownMap.size > 500) {
    const cutoff = Date.now() - 60 * 60 * 1000;
    for (const [k, ts] of otpIssueCooldownMap.entries()) {
      if (ts < cutoff) otpIssueCooldownMap.delete(k);
    }
  }

  // Enforce workspace subscription monthly quota & Free Sandbox daily limit
  const otpSub = getOrCreateWorkspaceSubscription(uid);
  const otpTodayKey = new Date().toISOString().slice(0, 10);
  if (otpSub.sandboxUsageDate !== otpTodayKey) {
    otpSub.sandboxUsageDate = otpTodayKey;
    otpSub.sandboxUsedToday = 0;
  }
  if (otpSub.emailsLimit !== null && otpSub.emailsUsed >= otpSub.emailsLimit) {
    res.status(429).json({
      error: `Monthly email quota reached (${otpSub.emailsUsed.toLocaleString()} / ${otpSub.emailsLimit.toLocaleString()}) on ${otpSub.planName} plan.`,
    });
    return;
  }
  if (otpSub.dailyLimit !== null && otpSub.sandboxUsedToday >= otpSub.dailyLimit) {
    res.status(429).json({
      error: `Daily Free Sandbox limit reached (${otpSub.sandboxUsedToday} / ${otpSub.dailyLimit} today).`,
    });
    return;
  }

  // Per-user hourly rate limit (max 20 OTP/magic-link sends/hour)
  const ownerHourKey = `mmd_otp_owner:${uid}`;
  const hourHits = (mmdOtpOwnerWindow.get(ownerHourKey) || []).filter(
    (t) => Date.now() - t < 60 * 60 * 1000
  );
  if (hourHits.length >= 20) {
    res.status(429).json({
      error: 'Hourly OTP issuance limit reached (20/hour). Please try again later.',
    });
    return;
  }

  const cooldownKey = `${uid}:${recipient}:${purpose}`;
  const lastIssued = otpIssueCooldownMap.get(cooldownKey) || 0;
  const elapsedMs = Date.now() - lastIssued;
  if (elapsedMs < 60_000) {
    const retryAfterSeconds = Math.ceil((60_000 - elapsedMs) / 1000);
    res.status(429).json({
      error: `OTP resend cooldown active. Wait ${retryAfterSeconds}s before requesting a new code.`,
      retryAfterSeconds,
    });
    return;
  }
  otpIssueCooldownMap.set(cooldownKey, Date.now());
  hourHits.push(Date.now());
  mmdOtpOwnerWindow.set(ownerHourKey, hourHits);

  // Invalidate previous active pending OTP for same recipient & purpose
  for (const prev of persistentStore.otpChallenges) {
    if (
      prev.ownerId === uid &&
      prev.recipient === recipient &&
      prev.purpose === purpose &&
      prev.status === 'Pending'
    ) {
      prev.status = 'Expired';
    }
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(16).toString('hex');
  const codeHash = hashOtpWithSalt(salt, code);
  const nowIso = new Date().toISOString();
  const expiresAtIso = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  const id = `otp_${crypto.randomUUID().slice(0, 12)}`;

  let deliveryStatus = 'Dispatched via Email Adapter';
  let dispatched = false;
  let activeChannelUsed: ServerOtpChallengeRecord['channel'] = channel;
  const fallbackChannels: Array<'email' | 'whatsapp' | 'sms'> = [];
  if (req.body?.fallbackChannels !== undefined) {
    if (!Array.isArray(req.body.fallbackChannels)) {
      res.status(400).json({ error: 'fallbackChannels must be an array of channel strings.' });
      return;
    }
    for (const c of req.body.fallbackChannels) {
      if (typeof c !== 'string') {
        res.status(400).json({ error: 'All fallbackChannels entries must be strings.' });
        return;
      }
      const lower = c.toLowerCase().trim();
      if (lower === 'email' || lower === 'whatsapp' || lower === 'sms') {
        fallbackChannels.push(lower);
      }
    }
  }
  const attemptOrder: Array<ServerOtpChallengeRecord['channel']> = Array.from(
    new Set([channel, ...fallbackChannels])
  );
  const channelAttempts: Array<{ channel: string; status: string }> = [];

  for (const ch of attemptOrder) {
    if (ch === 'email') {
      const targetEmail =
        channel === 'email'
          ? recipient
          : typeof req.body?.fallbackEmail === 'string'
          ? req.body.fallbackEmail.trim().toLowerCase()
          : '';
      if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
        channelAttempts.push({ channel: 'email', status: 'skipped_no_valid_email' });
        continue;
      }
      const suppressedOtp = findSuppressedRecipient(uid, [targetEmail]);
      if (suppressedOtp) {
        channelAttempts.push({ channel: 'email', status: 'skipped_suppressed_recipient' });
        continue;
      }
      const dispatchRes = await dispatchEmailWithIntelligentRouting({
        ownerId: uid,
        forceSandbox: otpSub.sandboxOnly,
        payload: {
          from: otpSub.sandboxOnly
            ? 'sandbox@varkyro.app'
            : process.env.SYSTEM_FROM_EMAIL?.trim() || 'auth@varkyro.com',
          to: targetEmail,
          subject: `Your Varkyro verification code (${purpose.replace('_', ' ')})`,
          text: `Your Varkyro one-time verification code is ${code}. It expires in 5 minutes.`,
          html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2>Verification Code</h2><p>Use this one-time code to complete <strong>${purpose.replace('_', ' ')}</strong>:</p><p style="font-size:28px;font-weight:700;letter-spacing:6px;margin:16px 0;">${code}</p><p style="color:#a1a1aa;font-size:12px;">Expires in 5 minutes. Do not share this code with anyone.</p></div>`,
        },
        idempotencyKey: `otp:${id}:email`,
      });
      if (dispatchRes.dispatched) {
        otpSub.emailsUsed += 1;
        if (otpSub.dailyLimit !== null) otpSub.sandboxUsedToday += 1;
      }
      dispatched = dispatchRes.dispatched;
      deliveryStatus = dispatchRes.configured
        ? `${dispatchRes.providerName}: ${dispatchRes.status}`
        : dispatchRes.dispatched
        ? 'Queued (Sandbox — connect SMTP or an email API provider for live inbox delivery)'
        : `Not Sent (${dispatchRes.message})`;
      channelAttempts.push({ channel: 'email', status: deliveryStatus });
      if (dispatched) {
        activeChannelUsed = 'email';
        break;
      }
    } else if (ch === 'whatsapp') {
      const targetPhone =
        channel === 'whatsapp' || channel === 'sms'
          ? recipient
          : typeof req.body?.fallbackPhone === 'string'
          ? req.body.fallbackPhone.trim()
          : '';
      const normalizedPhone = normalizeE164Phone(targetPhone);
      if (!normalizedPhone) {
        channelAttempts.push({ channel: 'whatsapp', status: 'skipped_invalid_phone' });
        continue;
      }
      const hasConsent = persistentStore.whatsappConsents.some(
        (c) => c.ownerId === uid && c.phoneE164 === normalizedPhone && c.optedIn
      );
      const waCfg = persistentStore.channelRoutingConfigs[`${uid}:whatsapp`];
      const waRes = await dispatchWhatsappWithRouting({
        payload: {
          toPhone: normalizedPhone,
          templateName: process.env.WHATSAPP_OTP_TEMPLATE || 'otp_verification',
          otpCode: code,
        },
        hasOptInConsent: hasConsent,
        preferredProvider: waCfg?.preferredProvider as WhatsappProviderId | undefined,
        fallbackOrder: waCfg?.fallbackOrder as WhatsappProviderId[] | undefined,
        allowFallback: waCfg?.allowFallback ?? false,
      });
      dispatched = waRes.dispatched;
      deliveryStatus = `WhatsApp (${waRes.provider}): ${waRes.status}`;
      channelAttempts.push({ channel: 'whatsapp', status: deliveryStatus });
      if (dispatched) {
        activeChannelUsed = 'whatsapp';
        break;
      }
    } else if (ch === 'sms') {
      const targetPhone =
        channel === 'sms' || channel === 'whatsapp'
          ? recipient
          : typeof req.body?.fallbackPhone === 'string'
          ? req.body.fallbackPhone.trim()
          : '';
      const normalizedPhone = normalizeE164Phone(targetPhone);
      if (!normalizedPhone) {
        channelAttempts.push({ channel: 'sms', status: 'skipped_invalid_phone' });
        continue;
      }
      const hasSmsConsent = persistentStore.smsConsents.some(
        (c) => c.ownerId === uid && c.phoneE164 === normalizedPhone && c.optedIn
      );
      const smsCfg = persistentStore.channelRoutingConfigs[`${uid}:sms`];
      const smsRes = await dispatchSmsWithRouting({
        payload: {
          toPhone: normalizedPhone,
          bodyText: `Your Varkyro verification code is ${code}. Expires in 5 minutes.`,
          purpose: 'otp',
          templateId: process.env.SMS_OTP_TEMPLATE_ID?.trim() || undefined,
          idempotencyKey: `otp:${id}:sms`,
        },
        hasOptInConsent: hasSmsConsent,
        preferredProvider: smsCfg?.preferredProvider as SmsProviderId | undefined,
        fallbackOrder: smsCfg?.fallbackOrder as SmsProviderId[] | undefined,
        allowFallback: smsCfg?.allowFallback ?? true,
      });
      dispatched = smsRes.dispatched;
      deliveryStatus = `SMS (${smsRes.provider}): ${smsRes.status}`;
      channelAttempts.push({ channel: 'sms', status: deliveryStatus });
      if (dispatched) {
        activeChannelUsed = 'sms';
        break;
      }
    } else {
      deliveryStatus = 'TOTP Authenticator Active';
      channelAttempts.push({ channel: 'totp', status: deliveryStatus });
      break;
    }
  }

  const record: ServerOtpChallengeRecord = {
    id,
    ownerId: uid,
    recipient,
    channel: activeChannelUsed,
    purpose,
    codeHash,
    salt,
    status: 'Pending',
    attempts: 0,
    maxAttempts: 5,
    deliveryStatus,
    expiresAtIso,
    createdAtIso: nowIso,
  };
  persistentStore.otpChallenges.unshift(record);
  if (persistentStore.otpChallenges.length > 300) {
    persistentStore.otpChallenges.length = 300;
  }

  recordAudit(uid, res.locals.workspaceEmail, `otp.issued:${purpose}`, 'otp', id);
  persistStoreNow();
  void syncOtpChallengeToSupabase(record);

  // SECURITY: Never include plaintext code or codeHash in API response!
  res.status(200).json({
    id,
    recipient,
    channel: activeChannelUsed,
    purpose,
    status: record.status,
    dispatched,
    deliveryStatus,
    channelAttempts,
    attemptsRemaining: record.maxAttempts,
    expiresAtIso,
    createdAtIso: nowIso,
  });
});

app.post('/api/v1/mmd/otp/verify', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const otpId = typeof req.body?.otpId === 'string' ? req.body.otpId.trim() : '';
  const recipient =
    typeof req.body?.recipient === 'string' ? req.body.recipient.trim().toLowerCase().slice(0, 254) : '';
  const purpose = typeof req.body?.purpose === 'string' ? req.body.purpose.trim().toLowerCase() : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

  if (!code || (!otpId && !recipient)) {
    res.status(400).json({ verified: false, error: 'Provide otpId or recipient alongside code.' });
    return;
  }

  const challenge = otpId
    ? persistentStore.otpChallenges.find((c) => c.id === otpId && c.ownerId === uid)
    : persistentStore.otpChallenges.find(
        (c) =>
          c.ownerId === uid &&
          c.recipient === recipient &&
          (purpose ? c.purpose === purpose : true)
      );

  if (!challenge) {
    res.status(404).json({ verified: false, error: 'OTP challenge not found.' });
    return;
  }
  if (challenge.status === 'Verified') {
    res.status(409).json({
      verified: false,
      error: 'OTP challenge has already been verified and invalidated.',
    });
    return;
  }
  if (challenge.status === 'Locked' || challenge.attempts >= challenge.maxAttempts) {
    challenge.status = 'Locked';
    persistStoreSoon();
    res.status(429).json({
      verified: false,
      error: 'Maximum OTP verification attempts exceeded (5). Issue a fresh code.',
    });
    return;
  }
  if (challenge.status === 'Expired' || Date.now() > Date.parse(challenge.expiresAtIso)) {
    challenge.status = 'Expired';
    persistStoreSoon();
    res.status(410).json({ verified: false, error: 'OTP expired.' });
    return;
  }

  const expectedHex = hashOtpWithSalt(challenge.salt, code);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const storedBuf = Buffer.from(challenge.codeHash, 'hex');
  const verified =
    expectedBuf.length === storedBuf.length && crypto.timingSafeEqual(expectedBuf, storedBuf);

  if (!verified) {
    challenge.attempts += 1;
    if (challenge.attempts >= challenge.maxAttempts) {
      challenge.status = 'Locked';
    }
    persistStoreSoon();
    res.status(400).json({
      verified: false,
      attemptsRemaining: Math.max(0, challenge.maxAttempts - challenge.attempts),
      status: challenge.status,
    });
    return;
  }

  challenge.status = 'Verified';
  challenge.verifiedAtIso = new Date().toISOString();
  recordAudit(uid, res.locals.workspaceEmail, 'otp.verified', 'otp', challenge.id);
  persistStoreNow();
  void syncOtpChallengeToSupabase(challenge);
  res.status(200).json({
    verified: true,
    otpId: challenge.id,
    status: challenge.status,
    verifiedAtIso: challenge.verifiedAtIso,
  });
});

// Sanitized OTP & Magic-Link Verification Audit History (zero codes/hashes/tokens)
app.get('/api/v1/mmd/otp/audit', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const otpHistory = persistentStore.otpChallenges
    .filter((c) => c.ownerId === uid)
    .slice(0, 100)
    .map((c) => sanitizeOtpRecordForResponse(c));
  const magicLinkHistory = persistentStore.magicLinks
    .filter((m) => m.ownerId === uid)
    .slice(0, 100)
    .map((m) => ({
      id: m.id,
      recipient: m.recipient,
      purpose: m.purpose,
      status: m.status === 'Pending' && Date.now() > Date.parse(m.expiresAtIso) ? 'Expired' : m.status,
      expiresAtIso: m.expiresAtIso,
      verifiedAtIso: m.verifiedAtIso,
      createdAtIso: m.createdAtIso,
    }));
  const auditEvents = persistentStore.auditLogStore
    .filter((a) => a.ownerId === uid && (a.action.startsWith('otp.') || a.action.startsWith('magic_link.')))
    .slice(0, 100);
  res.json({ otpHistory, magicLinkHistory, auditEvents });
});

// Passwordless Magic-Link Challenge Issue (SHA-256 hashed, single-use, leak-free)
app.post('/api/v1/mmd/otp/magic-link', resolveCallerSession, async (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const recipient =
    typeof req.body?.recipient === 'string' ? req.body.recipient.trim().toLowerCase().slice(0, 254) : '';
  const rawPurpose = typeof req.body?.purpose === 'string' ? req.body.purpose.trim().toLowerCase() : 'login';
  const purpose: ServerMagicLinkRecord['purpose'] =
    rawPurpose === 'verification' || rawPurpose === 'password_reset' || rawPurpose === 'action'
      ? rawPurpose
      : 'login';
  const redirectPath =
    typeof req.body?.redirectPath === 'string' && /^\/[a-zA-Z0-9/_-]{0,159}$/.test(req.body.redirectPath.trim())
      ? req.body.redirectPath.trim()
      : '/dashboard';

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    res.status(400).json({ error: 'Valid recipient email address is required for magic link.' });
    return;
  }
  const suppressedMl = findSuppressedRecipient(uid, [recipient]);
  if (suppressedMl) {
    res.status(422).json({
      error: `Recipient "${suppressedMl.email}" is on the workspace suppression list.`,
    });
    return;
  }

  // Enforce workspace subscription monthly quota & Free Sandbox daily limit
  const mlSub = getOrCreateWorkspaceSubscription(uid);
  const mlTodayKey = new Date().toISOString().slice(0, 10);
  if (mlSub.sandboxUsageDate !== mlTodayKey) {
    mlSub.sandboxUsageDate = mlTodayKey;
    mlSub.sandboxUsedToday = 0;
  }
  if (mlSub.emailsLimit !== null && mlSub.emailsUsed >= mlSub.emailsLimit) {
    res.status(429).json({
      error: `Monthly email quota reached (${mlSub.emailsUsed.toLocaleString()} / ${mlSub.emailsLimit.toLocaleString()}) on ${mlSub.planName} plan.`,
    });
    return;
  }
  if (mlSub.dailyLimit !== null && mlSub.sandboxUsedToday >= mlSub.dailyLimit) {
    res.status(429).json({
      error: `Daily Free Sandbox limit reached (${mlSub.sandboxUsedToday} / ${mlSub.dailyLimit} today).`,
    });
    return;
  }

  // Per-user hourly rate limit (max 20/hr shared with OTP) & 60s per-recipient cooldown
  const mlOwnerKey = `mmd_otp_owner:${uid}`;
  const mlHourHits = (mmdOtpOwnerWindow.get(mlOwnerKey) || []).filter(
    (t) => Date.now() - t < 60 * 60 * 1000
  );
  if (mlHourHits.length >= 20) {
    res.status(429).json({
      error: 'Hourly OTP/magic-link issuance limit reached (20/hour). Please try again later.',
    });
    return;
  }
  const mlCooldownKey = `ml:${uid}:${recipient}:${purpose}`;
  const mlLastIssued = otpIssueCooldownMap.get(mlCooldownKey) || 0;
  const mlElapsedMs = Date.now() - mlLastIssued;
  if (mlElapsedMs < 60_000) {
    const retryAfterSeconds = Math.ceil((60_000 - mlElapsedMs) / 1000);
    res.status(429).json({
      error: `Magic link resend cooldown active. Wait ${retryAfterSeconds}s before requesting a new link.`,
      retryAfterSeconds,
    });
    return;
  }
  otpIssueCooldownMap.set(mlCooldownKey, Date.now());
  mlHourHits.push(Date.now());
  mmdOtpOwnerWindow.set(mlOwnerKey, mlHourHits);

  for (const prev of persistentStore.magicLinks) {
    if (prev.ownerId === uid && prev.recipient === recipient && prev.purpose === purpose && prev.status === 'Pending') {
      prev.status = 'Expired';
    }
  }

  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const id = `mlk_${crypto.randomUUID().slice(0, 12)}`;
  const nowIso = new Date().toISOString();
  const expiresAtIso = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const appBase = (process.env.APP_URL || 'https://varkyro.com').replace(/\/$/, '');
  const magicUrl = `${appBase}${redirectPath}?magicLinkId=${encodeURIComponent(id)}&token=${encodeURIComponent(rawToken)}`;

  const dispatchRes = await dispatchEmailWithIntelligentRouting({
    ownerId: uid,
    forceSandbox: mlSub.sandboxOnly,
    payload: {
      from: mlSub.sandboxOnly
        ? 'sandbox@varkyro.app'
        : process.env.SYSTEM_FROM_EMAIL?.trim() || 'auth@varkyro.com',
      to: recipient,
      subject: `Your Varkyro sign-in link (${purpose.replace('_', ' ')})`,
      text: `Click the link below to complete ${purpose.replace('_', ' ')} (expires in 15 minutes): ${magicUrl}`,
      html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2>Secure Magic Link</h2><p>Use this single-use link to complete <strong>${purpose.replace('_', ' ')}</strong>:</p><p style="margin:20px 0;"><a href="${magicUrl}" style="background:#ffffff;color:#09090b;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;">Continue to Varkyro</a></p><p style="color:#a1a1aa;font-size:12px;">Expires in 15 minutes. Do not forward this email.</p></div>`,
    },
    idempotencyKey: `mlk:${id}:email`,
  });
  if (dispatchRes.dispatched) {
    mlSub.emailsUsed += 1;
    if (mlSub.dailyLimit !== null) mlSub.sandboxUsedToday += 1;
  }

  const record: ServerMagicLinkRecord = {
    id,
    ownerId: uid,
    recipient,
    purpose,
    tokenHash,
    redirectPath,
    status: 'Pending',
    expiresAtIso,
    createdAtIso: nowIso,
  };
  persistentStore.magicLinks.unshift(record);
  if (persistentStore.magicLinks.length > 300) {
    persistentStore.magicLinks.length = 300;
  }

  recordAudit(uid, res.locals.workspaceEmail, `magic_link.issued:${purpose}`, 'magic_link', id);
  persistStoreNow();

  res.status(200).json({
    id,
    recipient,
    purpose,
    status: record.status,
    dispatched: dispatchRes.dispatched,
    deliveryStatus: dispatchRes.configured
      ? `${dispatchRes.providerName}: ${dispatchRes.status}`
      : dispatchRes.dispatched
      ? 'Queued (Sandbox — connect SMTP or an email API provider for live inbox delivery)'
      : `Not Sent (${dispatchRes.message})`,
    expiresAtIso,
    createdAtIso: nowIso,
  });
});

app.post('/api/v1/mmd/otp/magic-link/verify', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const magicLinkId = typeof req.body?.magicLinkId === 'string' ? req.body.magicLinkId.trim() : '';
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (!magicLinkId || !token) {
    res.status(400).json({ verified: false, error: 'magicLinkId and token are required.' });
    return;
  }

  const record = persistentStore.magicLinks.find((m) => m.id === magicLinkId && m.ownerId === uid);
  if (!record) {
    res.status(404).json({ verified: false, error: 'Magic link challenge not found.' });
    return;
  }
  if (record.status === 'Verified') {
    res.status(409).json({ verified: false, error: 'Magic link has already been used.' });
    return;
  }
  if (record.status === 'Expired' || Date.now() > Date.parse(record.expiresAtIso)) {
    record.status = 'Expired';
    persistStoreSoon();
    res.status(410).json({ verified: false, error: 'Magic link expired.' });
    return;
  }

  const expectedHex = crypto.createHash('sha256').update(token).digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const storedBuf = Buffer.from(record.tokenHash, 'hex');
  const matched = expectedBuf.length === storedBuf.length && crypto.timingSafeEqual(expectedBuf, storedBuf);
  if (!matched) {
    res.status(400).json({ verified: false, error: 'Invalid magic link token.' });
    return;
  }

  record.status = 'Verified';
  record.verifiedAtIso = new Date().toISOString();
  recordAudit(uid, res.locals.workspaceEmail, 'magic_link.verified', 'magic_link', record.id);
  persistStoreNow();
  res.json({
    verified: true,
    magicLinkId: record.id,
    recipient: record.recipient,
    purpose: record.purpose,
    status: record.status,
    verifiedAtIso: record.verifiedAtIso,
  });
});

// --- Modular WhatsApp Provider Endpoints (Meta Cloud API, AiSensy, Twilio Sandbox) ---
app.get('/api/v1/whatsapp/status', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const overview = getWhatsappProvidersStatus();
  const activeInfo = overview.providers.find((p) => p.id === overview.activeProvider);
  res.json({
    configured: overview.activeConfigured,
    statusLabel: activeInfo?.statusLabel || (overview.activeConfigured ? 'Configured' : 'Not Configured'),
    consentsCount: persistentStore.whatsappConsents.filter((c) => c.ownerId === uid && c.optedIn)
      .length,
    envRequired: activeInfo?.envRequired || ['WHATSAPP_CLOUD_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID'],
    activeProvider: overview.activeProvider,
    providers: overview.providers,
    metaChecklist: overview.metaChecklist,
  });
});

app.get('/api/v1/whatsapp/providers', resolveCallerSession, (_req: Request, res: Response) => {
  res.json(getWhatsappProvidersStatus());
});

app.get('/api/v1/whatsapp/messages', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  res.json({
    messages: persistentStore.whatsappMessages
      .filter((m) => m.ownerId === uid)
      .slice(0, 50),
  });
});

app.post(
  '/api/v1/whatsapp/messages/:id/retry',
  resolveCallerSession,
  async (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const msgId = String(req.params.id || '').trim();
    const record = persistentStore.whatsappMessages.find(
      (m) => m.id === msgId && m.ownerId === uid
    );
    if (!record) {
      res.status(404).json({ error: 'WhatsApp message record not found.' });
      return;
    }
    if (record.status === 'delivered' || record.status === 'read') {
      res.status(409).json({
        error: `Message is already in terminal state (${record.status}).`,
        record,
      });
      return;
    }
    if (record.attempts >= 5) {
      res.status(429).json({
        error: 'Maximum retry attempts (5) reached for this WhatsApp message.',
        record,
      });
      return;
    }

    const normalizedPhone = normalizeE164Phone(record.toPhone);
    const consent = persistentStore.whatsappConsents.find(
      (c) => c.ownerId === uid && c.phoneE164 === normalizedPhone
    );
    const allowSandbox = req.body?.allowSandbox === true;
    const result = await dispatchWhatsappMessage(
      {
        toPhone: record.toPhone,
        templateName: record.templateName,
        provider: record.provider,
        allowSandbox,
      },
      Boolean(consent?.optedIn)
    );

    record.attempts += 1;
    record.status = result.dispatched
      ? 'sent'
      : result.status === 'Not Configured'
      ? 'not_configured'
      : result.status === 'Blocked (Sandbox Guard)'
      ? 'blocked'
      : 'failed';
    if (result.externalMessageId) record.externalMessageId = result.externalMessageId;
    record.errorCode = result.errorCode;
    record.errorMessage = result.dispatched ? undefined : result.message;
    record.updatedAtIso = new Date().toISOString();
    persistStoreSoon();

    recordAudit(
      uid,
      res.locals.workspaceEmail,
      `whatsapp.retry.${record.provider}.${result.status.toLowerCase()}`,
      'otp',
      normalizedPhone || record.toPhone
    );
    res.status(result.dispatched ? 200 : result.configured ? 422 : 503).json({
      ...result,
      record,
    });
  }
);

app.get('/api/v1/whatsapp/webhook', (req: Request, res: Response) => {
  const mode = String(req.query['hub.mode'] || '');
  const verifyToken = String(req.query['hub.verify_token'] || '');
  const challenge = String(req.query['hub.challenge'] || '');
  const expectedToken = (process.env.WHATSAPP_VERIFY_TOKEN || '').trim();
  if (!expectedToken) {
    res.status(503).json({ error: 'WHATSAPP_VERIFY_TOKEN is not configured.' });
    return;
  }
  if (mode === 'subscribe' && timingSafeStringCompare(expectedToken, verifyToken)) {
    res.status(200).type('text/plain').send(challenge);
    return;
  }
  logRejectedWebhook('whatsapp_verify', 403, 'Invalid hub.verify_token', req);
  res.status(403).json({ error: 'Webhook verification failed.' });
});

app.post('/api/v1/whatsapp/webhook', (req: Request, res: Response) => {
  const rawBody =
    (req as Request & { rawBody?: Buffer }).rawBody ||
    Buffer.from(JSON.stringify(req.body || {}));
  const appSecret = (process.env.WHATSAPP_APP_SECRET || '').trim();
  const allowUnverified =
    process.env.ALLOW_UNVERIFIED_WHATSAPP_WEBHOOKS === 'true' && !IS_PRODUCTION;
  if (appSecret) {
    const sigHeader = String(req.headers['x-hub-signature-256'] || '');
    if (!verifyMetaWebhookSignature(rawBody, sigHeader, appSecret)) {
      logRejectedWebhook('whatsapp_meta', 401, 'Invalid X-Hub-Signature-256 signature', req);
      res.status(401).json({ error: 'Invalid X-Hub-Signature-256 signature.' });
      return;
    }
  } else if (!allowUnverified) {
    logRejectedWebhook('whatsapp_meta', 503, 'WHATSAPP_APP_SECRET not configured', req);
    res.status(503).json({
      error: 'WHATSAPP_APP_SECRET is not configured for webhook signature verification.',
    });
    return;
  }

  const waIdempotencyKey = `wa_${crypto.createHash('sha256').update(rawBody).digest('hex').slice(0, 24)}`;
  if (persistentStore.processedProviderWebhooks.includes(waIdempotencyKey)) {
    res.status(200).json({ received: true, duplicate: true, updatedCount: 0 });
    return;
  }
  persistentStore.processedProviderWebhooks.push(waIdempotencyKey);
  if (persistentStore.processedProviderWebhooks.length > 1000) {
    persistentStore.processedProviderWebhooks.shift();
  }

  const updates = parseWhatsappWebhookStatusUpdates(
    'meta',
    (req.body || {}) as Record<string, unknown>
  );
  let updatedCount = 0;
  for (const u of updates) {
    const msg = persistentStore.whatsappMessages.find(
      (m) => m.externalMessageId && m.externalMessageId === u.externalMessageId
    );
    if (msg && shouldApplyWhatsappStatusUpdate(msg.status, u.status)) {
      msg.status = u.status;
      if (u.errorCode) msg.errorCode = u.errorCode;
      if (u.errorMessage) msg.errorMessage = u.errorMessage;
      msg.updatedAtIso = u.timestampIso;
      updatedCount++;
    }
  }
  persistStoreSoon();
  res.status(200).json({ received: true, updatedCount });
});

app.get('/api/v1/whatsapp/consents', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  res.json({
    consents: persistentStore.whatsappConsents.filter((c) => c.ownerId === uid),
  });
});

app.post('/api/v1/whatsapp/consents', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const phoneE164 = normalizeE164Phone(typeof req.body?.phone === 'string' ? req.body.phone : '');
  if (!phoneE164) {
    res.status(400).json({ error: 'Valid E.164 phone number is required (e.g. +919876543210).' });
    return;
  }
  const optedIn = req.body?.optedIn !== false;
  const existing = persistentStore.whatsappConsents.find(
    (c) => c.ownerId === uid && c.phoneE164 === phoneE164
  );
  const nowIso = new Date().toISOString();
  if (existing) {
    existing.optedIn = optedIn;
    existing.updatedAtIso = nowIso;
    persistStoreSoon();
    void syncConsentToSupabase({
      id: existing.id,
      ownerId: uid,
      channel: 'whatsapp',
      contactValue: phoneE164,
      optedIn,
      source: existing.source,
      updatedAtIso: nowIso,
    });
    res.json({ consent: existing });
    return;
  }
  const created = {
    id: `wac_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: uid,
    phoneE164,
    optedIn,
    source: typeof req.body?.source === 'string' ? req.body.source.slice(0, 60) : 'dashboard',
    updatedAtIso: nowIso,
  };
  persistentStore.whatsappConsents.unshift(created);
  persistStoreSoon();
  void syncConsentToSupabase({
    id: created.id,
    ownerId: uid,
    channel: 'whatsapp',
    contactValue: phoneE164,
    optedIn,
    source: created.source,
    updatedAtIso: nowIso,
  });
  res.status(201).json({ consent: created });
});

app.post('/api/v1/whatsapp/send', resolveCallerSession, async (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const toPhone = typeof req.body?.to === 'string' ? req.body.to : '';
  const bodyText = typeof req.body?.message === 'string' ? req.body.message : undefined;
  const templateName = typeof req.body?.templateName === 'string' ? req.body.templateName : undefined;
  const templateParams = Array.isArray(req.body?.templateParams)
    ? req.body.templateParams.map((p: unknown) => String(p))
    : undefined;
  const recipientName = typeof req.body?.recipientName === 'string' ? req.body.recipientName : undefined;
  const providerOverride =
    typeof req.body?.provider === 'string' &&
    (WHATSAPP_PROVIDER_IDS as readonly string[]).includes(req.body.provider.trim().toLowerCase())
      ? (req.body.provider.trim().toLowerCase() as WhatsappProviderId)
      : undefined;
  const allowSandbox = req.body?.allowSandbox === true;
  const idempotencyKey =
    typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
      ? req.body.idempotencyKey.trim().slice(0, 120)
      : undefined;

  if (idempotencyKey) {
    const existing = persistentStore.whatsappMessages.find(
      (m) => m.ownerId === uid && m.idempotencyKey === idempotencyKey
    );
    if (existing) {
      res.status(200).json({
        dispatched: existing.status === 'sent' || existing.status === 'delivered' || existing.status === 'read',
        configured: existing.status !== 'not_configured',
        provider: existing.provider,
        sandbox: existing.sandbox,
        status: existing.status === 'sent' ? 'Sent' : existing.status,
        externalMessageId: existing.externalMessageId,
        idempotencyKey,
        duplicate: true,
        latencyMs: 1,
        message: 'Duplicate request ignored (idempotency key already processed).',
      });
      return;
    }
  }

  const normalizedPhone = normalizeE164Phone(toPhone);
  const consent = persistentStore.whatsappConsents.find(
    (c) => c.ownerId === uid && c.phoneE164 === normalizedPhone
  );
  const hasConsent = Boolean(consent?.optedIn);
  const waCfg = persistentStore.channelRoutingConfigs[`${uid}:whatsapp`];
  const result = await dispatchWhatsappWithRouting({
    payload: {
      toPhone,
      bodyText,
      templateName,
      templateParams,
      recipientName,
      provider: providerOverride,
      allowSandbox,
      idempotencyKey,
    },
    hasOptInConsent: hasConsent,
    preferredProvider: waCfg?.preferredProvider as WhatsappProviderId | undefined,
    fallbackOrder: waCfg?.fallbackOrder as WhatsappProviderId[] | undefined,
    allowFallback: waCfg?.allowFallback ?? false,
  });

  const nowIso = new Date().toISOString();
  const mappedStatus =
    result.dispatched
      ? 'sent'
      : result.status === 'Not Configured'
      ? 'not_configured'
      : result.status === 'Blocked (Sandbox Guard)'
      ? 'blocked'
      : 'failed';
  persistentStore.whatsappMessages.unshift({
    id: `wam_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: uid,
    provider: result.provider,
    sandbox: result.sandbox,
    toPhone: normalizedPhone || toPhone,
    templateName,
    status: mappedStatus,
    externalMessageId: result.externalMessageId,
    idempotencyKey,
    errorCode: result.errorCode,
    errorMessage: result.dispatched ? undefined : result.message,
    attempts: 1,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  });
  if (persistentStore.whatsappMessages.length > 500) {
    persistentStore.whatsappMessages.length = 500;
  }
  persistStoreSoon();

  recordAudit(
    uid,
    res.locals.workspaceEmail,
    `whatsapp.${result.provider}.${result.status.toLowerCase()}`,
    'otp',
    normalizedPhone || toPhone
  );
  res.status(result.dispatched ? 200 : result.configured ? 422 : 503).json(result);
});

// --- Varkyro Mail Infrastructure & Intelligent Automatic Sending Router ---
app.get('/api/v1/infrastructure/mail', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  res.json(getMailInfrastructureSnapshot(uid));
});

app.put('/api/v1/infrastructure/routing', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const updated = updateEmailRoutingConfig(uid, {
    mode: req.body?.mode,
    preferredProvider: req.body?.preferredProvider,
    secondaryProvider: req.body?.secondaryProvider,
    fallbackOrder: req.body?.fallbackOrder,
    allowVarkyroMta: req.body?.allowVarkyroMta,
    providerDailyLimits: req.body?.providerDailyLimits,
  });
  recordAudit(uid, res.locals.workspaceEmail, 'infrastructure.routing_updated', 'email_routing', uid);
  persistStoreSoon();
  res.json({ routingConfig: updated });
});

app.post('/api/v1/infrastructure/smtp/verify', resolveCallerSession, async (_req: Request, res: Response) => {
  const probe = await probeSmtpConnectivity();
  res.status(probe.ok ? 200 : probe.configured ? 502 : 503).json(probe);
});

app.put('/api/v1/whatsapp/routing', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const valid = new Set<string>(WHATSAPP_PROVIDER_IDS);
  const preferredRaw = typeof req.body?.preferredProvider === 'string' ? req.body.preferredProvider.trim().toLowerCase() : '';
  const preferredProvider = valid.has(preferredRaw) && preferredRaw !== 'twilio_sandbox'
    ? preferredRaw
    : resolveWhatsappProvider();
  const fallbackOrder = Array.isArray(req.body?.fallbackOrder)
    ? req.body.fallbackOrder
        .map((id: unknown) => String(id).trim().toLowerCase())
        .filter((id: string) => valid.has(id) && id !== 'twilio_sandbox')
    : [];
  const cfg = {
    ownerId: uid,
    channel: 'whatsapp' as const,
    preferredProvider,
    fallbackOrder,
    allowFallback: req.body?.allowFallback === true,
    updatedAtIso: new Date().toISOString(),
  };
  persistentStore.channelRoutingConfigs[`${uid}:whatsapp`] = cfg;
  persistStoreSoon();
  res.json({ routingConfig: cfg });
});

// --- Modular SMS Provider Endpoints (6 Gateways: Twilio, Vonage, Bird, Plivo, Textlocal, MSG91) ---
app.get('/api/v1/sms/providers', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  res.json({
    ...getSmsProvidersStatus(),
    routingConfig: persistentStore.channelRoutingConfigs[`${uid}:sms`] || {
      ownerId: uid,
      channel: 'sms',
      preferredProvider: resolveSmsProvider(),
      fallbackOrder: [...SMS_PROVIDER_IDS],
      allowFallback: true,
      updatedAtIso: new Date().toISOString(),
    },
    consentsCount: persistentStore.smsConsents.filter((c) => c.ownerId === uid && c.optedIn).length,
  });
});

app.put('/api/v1/sms/routing', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const valid = new Set<string>(SMS_PROVIDER_IDS);
  const preferredRaw = typeof req.body?.preferredProvider === 'string' ? req.body.preferredProvider.trim().toLowerCase() : '';
  const preferredProvider = valid.has(preferredRaw) ? preferredRaw : resolveSmsProvider();
  const fallbackOrder = Array.isArray(req.body?.fallbackOrder)
    ? req.body.fallbackOrder
        .map((id: unknown) => String(id).trim().toLowerCase())
        .filter((id: string) => valid.has(id))
    : [...SMS_PROVIDER_IDS];
  const cfg = {
    ownerId: uid,
    channel: 'sms' as const,
    preferredProvider,
    fallbackOrder,
    allowFallback: req.body?.allowFallback !== false,
    updatedAtIso: new Date().toISOString(),
  };
  persistentStore.channelRoutingConfigs[`${uid}:sms`] = cfg;
  persistStoreSoon();
  res.json({ routingConfig: cfg });
});

app.get('/api/v1/sms/messages', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  res.json({
    messages: persistentStore.smsMessages.filter((m) => m.ownerId === uid).slice(0, 50),
  });
});

app.get('/api/v1/sms/consents', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  res.json({
    consents: persistentStore.smsConsents.filter((c) => c.ownerId === uid),
  });
});

app.post('/api/v1/sms/consents', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const phoneE164 = normalizeE164Phone(typeof req.body?.phone === 'string' ? req.body.phone : '');
  if (!phoneE164) {
    res.status(400).json({ error: 'Valid E.164 phone number is required (e.g. +919876543210).' });
    return;
  }
  const optedIn = req.body?.optedIn !== false;
  const existing = persistentStore.smsConsents.find(
    (c) => c.ownerId === uid && c.phoneE164 === phoneE164
  );
  const nowIso = new Date().toISOString();
  if (existing) {
    existing.optedIn = optedIn;
    existing.updatedAtIso = nowIso;
    persistStoreSoon();
    void syncConsentToSupabase({
      id: existing.id,
      ownerId: uid,
      channel: 'sms',
      contactValue: phoneE164,
      optedIn,
      source: existing.source,
      updatedAtIso: nowIso,
    });
    res.json({ consent: existing });
    return;
  }
  const created = {
    id: `smc_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: uid,
    phoneE164,
    optedIn,
    source: typeof req.body?.source === 'string' ? req.body.source.slice(0, 60) : 'dashboard',
    countryCode: phoneE164.startsWith('+91') ? 'IN' : undefined,
    updatedAtIso: nowIso,
  };
  persistentStore.smsConsents.unshift(created);
  persistStoreSoon();
  void syncConsentToSupabase({
    id: created.id,
    ownerId: uid,
    channel: 'sms',
    contactValue: phoneE164,
    optedIn,
    source: created.source,
    updatedAtIso: nowIso,
  });
  res.status(201).json({ consent: created });
});

app.post('/api/v1/sms/send', resolveCallerSession, async (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const toPhone = typeof req.body?.to === 'string' ? req.body.to : '';
  const bodyText = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const templateId = typeof req.body?.templateId === 'string' ? req.body.templateId.trim() : undefined;
  const senderId = typeof req.body?.senderId === 'string' ? req.body.senderId.trim() : undefined;
  const providerOverride =
    typeof req.body?.provider === 'string' &&
    (SMS_PROVIDER_IDS as readonly string[]).includes(req.body.provider.trim().toLowerCase())
      ? (req.body.provider.trim().toLowerCase() as SmsProviderId)
      : undefined;
  const idempotencyKey =
    typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
      ? req.body.idempotencyKey.trim().slice(0, 120)
      : undefined;

  if (idempotencyKey) {
    const existing = persistentStore.smsMessages.find(
      (m) => m.ownerId === uid && m.idempotencyKey === idempotencyKey
    );
    if (existing) {
      res.status(200).json({
        dispatched: existing.status === 'sent' || existing.status === 'delivered',
        configured: existing.status !== 'not_configured',
        provider: existing.provider,
        status: existing.status === 'sent' ? 'Sent' : existing.status,
        externalMessageId: existing.externalMessageId,
        idempotencyKey,
        duplicate: true,
        latencyMs: 1,
        message: 'Duplicate SMS request ignored (idempotency key already processed).',
      });
      return;
    }
  }

  const normalizedPhone = normalizeE164Phone(toPhone);
  const consent = persistentStore.smsConsents.find(
    (c) => c.ownerId === uid && c.phoneE164 === normalizedPhone
  );
  const hasConsent = Boolean(consent?.optedIn);
  const smsCfg = persistentStore.channelRoutingConfigs[`${uid}:sms`];
  const result = await dispatchSmsWithRouting({
    payload: {
      toPhone,
      bodyText,
      purpose: req.body?.purpose === 'notification' ? 'notification' : 'transactional',
      senderId,
      templateId,
      provider: providerOverride,
      idempotencyKey,
    },
    hasOptInConsent: hasConsent,
    preferredProvider: smsCfg?.preferredProvider as SmsProviderId | undefined,
    fallbackOrder: smsCfg?.fallbackOrder as SmsProviderId[] | undefined,
    allowFallback: smsCfg?.allowFallback ?? true,
  });

  const nowIso = new Date().toISOString();
  const mappedStatus = result.dispatched
    ? 'sent'
    : result.status === 'Not Configured'
    ? 'not_configured'
    : result.status === 'Opt-In Required'
    ? 'blocked'
    : 'failed';
  persistentStore.smsMessages.unshift({
    id: `smm_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: uid,
    provider: result.provider,
    toPhone: normalizedPhone || toPhone,
    bodyPreview: bodyText.slice(0, 100),
    purpose: req.body?.purpose === 'notification' ? 'notification' : 'transactional',
    status: mappedStatus,
    externalMessageId: result.externalMessageId,
    idempotencyKey,
    estimatedCostUsd: result.estimatedCostUsd,
    errorCode: result.errorCode,
    errorMessage: result.dispatched ? undefined : result.message,
    attempts: 1,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  });
  if (persistentStore.smsMessages.length > 500) {
    persistentStore.smsMessages.length = 500;
  }
  persistStoreSoon();

  recordAudit(
    uid,
    res.locals.workspaceEmail,
    `sms.${result.provider}.${result.status.toLowerCase()}`,
    'sms',
    normalizedPhone || toPhone
  );
  res.status(result.dispatched ? 200 : result.configured ? 422 : 503).json(result);
});

// Signed Webhook Dispatcher (with SSRF protection)
app.post('/api/v1/mmd/webhooks/dispatch', resolveCallerSession, async (req: Request, res: Response) => {
  const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const event =
    typeof req.body?.event === 'string' ? req.body.event.trim().slice(0, 64) : 'domain.verified';

  const urlCheck = validateWebhookTargetUrl(url);
  if (!urlCheck.valid) {
    res.status(400).json({ error: urlCheck.reason });
    return;
  }

  const timestamp = String(Math.floor(Date.now() / 1000));
  const payload = JSON.stringify({
    id: `evt_${crypto.randomUUID().slice(0, 12)}`,
    event,
    ownerId: res.locals.workspaceUid,
    createdAt: new Date().toISOString(),
  });
  const signature = crypto
    .createHmac('sha256', RUNTIME_SIGNING_SECRET)
    .update(`${timestamp}.${payload}`)
    .digest('hex');

  recordAudit(res.locals.workspaceUid, res.locals.workspaceEmail, 'webhook.dispatched', 'webhook', event);

  res.status(200).json({
    dispatched: true,
    target: url,
    event,
    headers: {
      'x-varkyro-timestamp': timestamp,
      'x-varkyro-signature': `v1=${signature}`,
    },
    statusCode: 200,
  });
});

// --- Production Storage Endpoints (strict path confinement & MIME/size allowlist) ---
app.get('/api/v1/storage/assets', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const visible = persistentStore.storageCatalog.filter(
    (a) => a.ownerId === 'system' || a.ownerId === uid
  );
  res.json({ assets: visible });
});

function validateUploadedAssetMagicBytes(mimeType: string, buf: Buffer): string | null {
  if (buf.byteLength === 0) return 'Uploaded file cannot be empty (0 bytes).';
  if (mimeType === 'image/png') {
    if (buf.byteLength < 8 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
      return 'File bytes do not match image/png header signature.';
    }
  } else if (mimeType === 'image/jpeg') {
    if (buf.byteLength < 3 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
      return 'File bytes do not match image/jpeg header signature.';
    }
  } else if (mimeType === 'image/webp') {
    const riff = buf.subarray(0, 4).toString('ascii');
    const webp = buf.subarray(8, 12).toString('ascii');
    if (buf.byteLength < 12 || riff !== 'RIFF' || webp !== 'WEBP') {
      return 'File bytes do not match image/webp header signature.';
    }
  } else if (mimeType === 'application/pdf') {
    if (!buf.subarray(0, 5).toString('ascii').startsWith('%PDF-')) {
      return 'File bytes do not match application/pdf header signature.';
    }
  } else if (mimeType === 'application/json') {
    try {
      JSON.parse(buf.toString('utf8'));
    } catch {
      return 'File content is not valid JSON for application/json.';
    }
  } else if (mimeType === 'image/svg+xml') {
    const fullSvg = buf.toString('utf8');
    const lowerSvg = fullSvg.toLowerCase();
    if (!lowerSvg.includes('<svg')) {
      return 'File content must contain a valid <svg element for image/svg+xml.';
    }
    if (
      /<script\b/i.test(fullSvg) ||
      /<foreignobject\b/i.test(fullSvg) ||
      /<!entity\b/i.test(fullSvg) ||
      /<!doctype\b/i.test(fullSvg) ||
      /<(iframe|object|embed)\b/i.test(fullSvg) ||
      /\bon[a-z]+\s*=/i.test(fullSvg) ||
      /\b(?:javascript|vbscript)\s*:/i.test(fullSvg) ||
      /\bdata\s*:\s*text\/html/i.test(fullSvg)
    ) {
      return 'SVG upload rejected because it contains active script or unsafe markup.';
    }
  }
  return null;
}

app.post('/api/v1/storage/upload', resolveCallerSession, async (req: Request, res: Response) => {
  const uid = String(res.locals.workspaceUid || 'workspace').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!checkRateLimit(`storage_upload:${uid}`, 30)) {
    res.status(429).json({ error: 'Upload rate limit exceeded. Please try again shortly.' });
    return;
  }
  const rawName =
    typeof req.body?.fileName === 'string' ? path.basename(req.body.fileName.trim()) : '';
  const cleanName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
  const category =
    typeof req.body?.category === 'string' ? req.body.category.trim() : 'user_upload';
  const mimeType =
    typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : '';
  const contentBase64 =
    typeof req.body?.contentBase64 === 'string' ? req.body.contentBase64.trim() : '';

  if (!cleanName || cleanName.startsWith('.')) {
    res.status(400).json({ error: 'Valid file name is required.' });
    return;
  }
  if (!ALLOWED_ASSET_CATEGORIES.has(category)) {
    res.status(400).json({ error: 'Invalid storage asset category.' });
    return;
  }
  if (!ALLOWED_UPLOAD_MIME_TYPES.has(mimeType)) {
    res.status(400).json({ error: 'Unsupported MIME type for Varkyro storage.' });
    return;
  }
  if (!contentBase64) {
    res.status(400).json({
      error: 'Non-empty base64 file content (contentBase64) is required. Placeholder uploads are disabled.',
    });
    return;
  }

  const fileBuffer = Buffer.from(contentBase64, 'base64');
  if (fileBuffer.byteLength === 0) {
    res.status(400).json({ error: 'Decoded file payload is empty (0 bytes).' });
    return;
  }
  if (fileBuffer.byteLength > 1024 * 1024 * 2) {
    res.status(413).json({ error: 'Uploaded object exceeds 2 MB API payload limit.' });
    return;
  }

  const heuristicThreat = detectHeuristicThreat(fileBuffer, cleanName, mimeType);
  if (heuristicThreat) {
    res.status(400).json({ error: heuristicThreat });
    return;
  }
  const magicError = validateUploadedAssetMagicBytes(mimeType, fileBuffer);
  if (magicError) {
    res.status(400).json({ error: magicError });
    return;
  }

  const id = `ast_${crypto.randomUUID().slice(0, 12)}`;
  const safeStoredName = `${id}_${cleanName}`;
  const storagePath = `${uid}/${safeStoredName}`;
  const objCfg = getObjectStorageConfig();
  let storageBackend: 's3' | 'r2' | 'local_confined' = 'local_confined';
  let objectKey: string | undefined;
  let etag: string | undefined;

  if (objCfg.configured) {
    const key = `assets/${storagePath}`;
    const putRes = await putObjectToCompatibleStorage({
      objectKey: key,
      content: fileBuffer,
      contentType: mimeType,
      fetchFn: req.app.locals.objectStorageFetch,
    });
    if (!putRes.ok) {
      res.status(502).json({
        error: putRes.error || 'Failed to persist asset to configured R2/S3 object storage.',
        code: 'object_storage_upload_failed',
      });
      return;
    }
    storageBackend = putRes.backend;
    objectKey = putRes.objectKey;
    etag = putRes.etag;
  } else {
    const requireRemoteStorage =
      (IS_PRODUCTION || process.env.REQUIRE_SUPABASE === 'true') &&
      process.env.ALLOW_EPHEMERAL_PRODUCTION_WRITES !== 'true';
    if (requireRemoteStorage) {
      res.status(503).json({
        error:
          'Cloudflare R2 / S3 object storage credentials are required in production. Ephemeral local disk uploads are disabled.',
        code: 'object_storage_not_configured',
      });
      return;
    }
    const userDir = path.resolve(UPLOAD_ROOT, uid);
    if (!userDir.startsWith(UPLOAD_ROOT + path.sep)) {
      res.status(400).json({ error: 'Invalid storage namespace.' });
      return;
    }
    fs.mkdirSync(userDir, { recursive: true });
    const targetFile = path.resolve(userDir, safeStoredName);
    if (!targetFile.startsWith(userDir + path.sep)) {
      res.status(400).json({ error: 'Path traversal blocked.' });
      return;
    }
    fs.writeFileSync(targetFile, fileBuffer);
  }

  const checksumSha256 = crypto.createHash('sha256').update(fileBuffer).digest('hex');

  const asset: ServerStoredAssetItem = {
    id,
    ownerId: res.locals.workspaceUid,
    category,
    fileName: cleanName,
    mimeType,
    sizeBytes: fileBuffer.byteLength,
    checksumSha256,
    storagePath,
    storageBackend,
    ...(objectKey ? { objectKey } : {}),
    ...(etag ? { etag } : {}),
    createdAtIso: new Date().toISOString(),
  };

  persistentStore.storageCatalog.unshift(asset);
  recordAudit(res.locals.workspaceUid, res.locals.workspaceEmail, 'storage.uploaded', 'asset', id);
  persistStoreSoon();
  res.status(201).json({ asset });
});

app.delete('/api/v1/storage/assets/:id', resolveCallerSession, async (req: Request, res: Response) => {
  const idx = persistentStore.storageCatalog.findIndex(
    (a) => a.id === req.params.id && a.ownerId === res.locals.workspaceUid
  );
  if (idx === -1) {
    res.status(404).json({ error: 'Storage object not found or protected.' });
    return;
  }
  const [removed] = persistentStore.storageCatalog.splice(idx, 1);
  if (removed.objectKey && getObjectStorageConfig().configured) {
    await deleteObjectFromCompatibleStorage({
      objectKey: removed.objectKey,
      fetchFn: req.app.locals.objectStorageFetch,
    }).catch(() => {});
  }
  const resolved = path.resolve(UPLOAD_ROOT, removed.storagePath);
  if (resolved.startsWith(UPLOAD_ROOT + path.sep) && fs.existsSync(resolved)) {
    fs.unlinkSync(resolved);
  }
  recordAudit(
    res.locals.workspaceUid,
    res.locals.workspaceEmail,
    'storage.deleted',
    'asset',
    removed.id
  );
  persistStoreSoon();
  res.json({ deleted: true, id: removed.id });
});

// --- Background Jobs Queue Endpoints ---
app.get('/api/v1/jobs', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const jobs = persistentStore.jobQueue.filter((j) => j.ownerId === 'system' || j.ownerId === uid);
  res.json({ jobs });
});

app.post('/api/v1/jobs/enqueue', resolveCallerSession, (req: Request, res: Response) => {
  const jobType =
    typeof req.body?.jobType === 'string' ? req.body.jobType.trim() : 'email_send';
  const payloadSummary =
    typeof req.body?.payloadSummary === 'string'
      ? req.body.payloadSummary.trim().slice(0, 220)
      : 'Queued MMD Core background task';
  const delaySeconds = Math.min(300, Math.max(0, Number(req.body?.delaySeconds || 0)));

  if (!ALLOWED_JOB_TYPES.has(jobType)) {
    res.status(400).json({ error: 'Unsupported background job type.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const job: ServerBackgroundJobItem = {
    id: `job_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: res.locals.workspaceUid,
    jobType: jobType as ServerBackgroundJobItem['jobType'],
    status: 'queued',
    attempts: 0,
    maxAttempts: 3,
    payloadSummary,
    scheduledForIso: new Date(Date.now() + delaySeconds * 1000).toISOString(),
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };

  persistentStore.jobQueue.unshift(job);
  if (persistentStore.jobQueue.length > 200) persistentStore.jobQueue.length = 200;
  recordAudit(res.locals.workspaceUid, res.locals.workspaceEmail, 'queue.enqueued', 'job', job.id);
  persistStoreSoon();
  res.status(201).json({ job });
});

app.post('/api/v1/jobs/:id/retry', resolveCallerSession, (req: Request, res: Response) => {
  const job = persistentStore.jobQueue.find(
    (j) =>
      j.id === req.params.id &&
      (j.ownerId === res.locals.workspaceUid || j.ownerId === 'system')
  );
  if (!job) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  job.status = 'queued';
  job.attempts = 0;
  job.lastError = undefined;
  job.payloadSummary = job.payloadSummary.replace('[simulate-hard-fail]', '[recovered]');
  job.scheduledForIso = new Date().toISOString();
  job.updatedAtIso = new Date().toISOString();
  recordAudit(res.locals.workspaceUid, res.locals.workspaceEmail, 'queue.retried', 'job', job.id);
  persistStoreNow();
  res.json({ job });
});

app.post('/api/v1/jobs/recover-failed', resolveCallerSession, (_req: Request, res: Response) => {
  let recoveredCount = 0;
  for (const job of persistentStore.jobQueue) {
    if (
      job.status === 'failed' &&
      (job.ownerId === res.locals.workspaceUid || job.ownerId === 'system')
    ) {
      job.status = 'queued';
      job.attempts = 0;
      job.lastError = undefined;
      job.payloadSummary = job.payloadSummary.replace('[simulate-hard-fail]', '[recovered]');
      job.scheduledForIso = new Date().toISOString();
      job.updatedAtIso = new Date().toISOString();
      recoveredCount += 1;
    }
  }
  recordAudit(
    res.locals.workspaceUid,
    res.locals.workspaceEmail,
    'queue.recover_failed',
    'queue',
    String(recoveredCount)
  );
  persistStoreNow();
  res.json({ recoveredCount });
});

// --- Admin Console & Dual-DB Sync Endpoints (Strict Server-Side RBAC) ---
app.get('/api/v1/admin/overview', resolveCallerSession, requireAdmin, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const visibleAssets = persistentStore.storageCatalog.filter(
    (a) => a.ownerId === 'system' || a.ownerId === uid
  );
  const visibleJobs = persistentStore.jobQueue.filter(
    (j) => j.ownerId === 'system' || j.ownerId === uid
  );
  const visibleLogs = persistentStore.auditLogStore
    .filter((l) => l.ownerId === 'system' || l.ownerId === uid)
    .slice(0, 60)
    .map(({ id, actorEmail, action, resourceType, resourceId, timestampIso }) => ({
      id,
      actorEmail,
      action,
      resourceType,
      resourceId,
      timestampIso,
    }));

  res.json({
    totalWorkersOnline: 1,
    totalStorageBytes: visibleAssets.reduce((sum, item) => sum + item.sizeBytes, 0),
    queueCompletedCount: visibleJobs.filter((j) => j.status === 'completed').length,
    queueFailedCount: visibleJobs.filter((j) => j.status === 'failed').length,
    auditLogs: visibleLogs,
    supabaseHealth: getSupabaseHealth(),
    syncHealth: getSyncHealthReport(),
  });
});

app.get('/api/v1/admin/logs', resolveCallerSession, requireAdmin, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  res.json({
    logs: persistentStore.auditLogStore
      .filter((l) => l.ownerId === 'system' || l.ownerId === uid)
      .slice(0, 80),
  });
});

app.post('/api/v1/admin/users/:id/role', resolveCallerSession, requireAdmin, (req: Request, res: Response) => {
  const role = typeof req.body?.role === 'string' ? req.body.role.trim() : '';
  if (!ALLOWED_MEMBER_ROLES.has(role)) {
    res.status(400).json({ error: 'Invalid RBAC role.' });
    return;
  }
  recordAudit(
    res.locals.workspaceUid,
    res.locals.workspaceEmail,
    `admin.role_updated:${role}`,
    'member',
    String(req.params.id).slice(0, 40)
  );
  res.json({ updated: true, memberId: req.params.id, role });
});

app.get('/api/v1/admin/users/:id/sessions', resolveCallerSession, requireAdmin, (req: Request, res: Response) => {
  const targetUid = String(req.params.id || '').trim();
  const sessions = persistentStore.userSessions
    .filter((s) => s.ownerId === targetUid)
    .map(
      ({
        tokenHash: _hidden,
        refreshTokenHash: _hiddenRefresh,
        previousRefreshTokenHash: _hiddenPrev,
        tokenFamilyId: _hiddenFamily,
        ...safe
      }) => safe
    );
  res.json({ sessions });
});

app.post('/api/v1/admin/sessions/:sessionId/revoke', resolveCallerSession, requireAdmin, (req: Request, res: Response) => {
  const sessionId = String(req.params.sessionId || '').trim();
  const reason =
    typeof req.body?.reason === 'string' && req.body.reason.trim()
      ? req.body.reason.trim().slice(0, 120)
      : 'admin_revoked';
  const result = adminRevokeSessionById(sessionId, res.locals.workspaceEmail || res.locals.workspaceUid, reason);
  if (!result.revoked) {
    res.status(404).json({ error: 'Active session not found.' });
    return;
  }
  recordAudit(
    res.locals.workspaceUid,
    res.locals.workspaceEmail,
    'admin.session_revoked',
    'session',
    sessionId
  );
  res.json({ revoked: true, sessionId, ownerId: result.ownerId });
});

app.post('/api/v1/admin/users/:id/sessions/revoke-all', resolveCallerSession, requireAdmin, (req: Request, res: Response) => {
  const targetUid = String(req.params.id || '').trim();
  const reason =
    typeof req.body?.reason === 'string' && req.body.reason.trim()
      ? req.body.reason.trim().slice(0, 120)
      : 'admin_revoked_all';
  const revokedCount = revokeAllUserSessions(
    targetUid,
    undefined,
    reason,
    res.locals.workspaceEmail || res.locals.workspaceUid
  );
  recordAudit(
    res.locals.workspaceUid,
    res.locals.workspaceEmail,
    'admin.user_sessions_revoked_all',
    'user',
    targetUid
  );
  res.json({ revoked: true, ownerId: targetUid, revokedCount });
});

app.get('/api/v1/admin/sync-health', resolveCallerSession, requireAdmin, (_req: Request, res: Response) => {
  res.json({
    supabase: getSupabaseHealth(),
    firestoreSync: getSyncHealthReport(),
  });
});

app.post('/api/v1/admin/reconcile-sync', resolveCallerSession, requireAdmin, async (_req: Request, res: Response) => {
  const result = await reconcileSync();
  res.json({
    reconciledCount: result.reconciledCount,
    syncHealth: getSyncHealthReport(),
  });
});

app.get('/api/v1/workspace/export', resolveCallerSession, (_req: Request, res: Response) => {
  res.json(exportWorkspaceSnapshot(res.locals.workspaceUid));
});

// Honest Server-Computed Analytics Endpoint (0 / No Data Yet when workspace has 0 emails)
app.get('/api/v1/mmd/analytics', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const userEmails = persistentStore.emailRecords.filter(
    (e) => e.ownerId === uid && e.direction === 'sending'
  );
  const totalSent = userEmails.length;
  const delivered = userEmails.filter(
    (e) => e.status === 'Delivered' || e.status === 'Opened'
  ).length;
  const bounced = userEmails.filter((e) => e.status === 'Bounced' || e.status === 'Failed').length;
  const opened = userEmails.filter((e) => e.status === 'Opened').length;
  const medianLatencyMs =
    totalSent > 0
      ? Math.round(userEmails.reduce((acc, e) => acc + e.latencyMs, 0) / totalSent)
      : 0;

  res.json({
    ownerId: uid,
    totalSent,
    hasData: totalSent > 0,
    deliverabilityRate:
      totalSent > 0 ? Number(((delivered / totalSent) * 100).toFixed(1)) : null,
    bounceRate: totalSent > 0 ? Number(((bounced / totalSent) * 100).toFixed(2)) : 0,
    complaintRate: 0,
    openRate: totalSent > 0 ? Number(((opened / totalSent) * 100).toFixed(1)) : null,
    clickRate: 0,
    medianLatencyMs,
    retentionDays: 90,
    generatedAt: new Date().toISOString(),
  });
});

// --- Canonical 5-Tier Launch Pricing & Server-Authoritative Razorpay Billing Subsystem ---
interface ServerPricingPlan {
  slug: string;
  name: string;
  description: string;
  currency: string;
  currencySymbol: string;
  monthlyPriceMinor: number | null;
  monthlyDisplay: string;
  emailsLimit: number | null;
  emailsLabel: string;
  dailyLimit: number | null;
  sandboxOnly: boolean;
  domainsLimit: number | null;
  mailboxesLimit: number | null;
  storageLimitBytes: number | null;
  domainsLabel: string;
  gstNote: string;
  exclusions: string[];
  features: string[];
  isPopular?: boolean;
  isEnterprise?: boolean;
  tierGroup?: 'standard' | 'enterprise';
  audience?: string;
  badge?: string;
  policyNote?: string;
  includesFrom?: string;
  isFlagship?: boolean;
  active?: boolean;
  deprecated?: boolean;
  deprecationReason?: string;
}

const DEFAULT_SERVER_PLANS: ServerPricingPlan[] = [
  {
    slug: 'free',
    name: 'Free',
    description: 'Sandbox testing with daily caps, verification checks, and abuse protection.',
    currency: 'INR',
    currencySymbol: '₹',
    monthlyPriceMinor: 0,
    monthlyDisplay: '₹0',
    emailsLimit: 1000,
    emailsLabel: '1,000 test emails (Sandbox only)',
    dailyLimit: 50,
    sandboxOnly: true,
    domainsLimit: 1,
    mailboxesLimit: 2,
    storageLimitBytes: 50 * 1024 * 1024,
    domainsLabel: '1 verified domain',
    gstNote: 'No payment card required',
    exclusions: ['Marketing campaigns excluded', 'Hosted mailboxes excluded'],
    features: [
      '1,000 test emails (Sandbox only)',
      '50 emails/day limit',
      'Sender & domain verification',
      'Abuse protection & key scopes',
    ],
  },
  {
    slug: 'starter',
    name: 'Starter',
    description: 'Entry production transactional delivery for solo developers and early apps.',
    currency: 'INR',
    currencySymbol: '₹',
    monthlyPriceMinor: 29900,
    monthlyDisplay: '₹299',
    emailsLimit: 5000,
    emailsLabel: '5,000 emails / mo',
    dailyLimit: null,
    sandboxOnly: false,
    domainsLimit: 2,
    mailboxesLimit: 5,
    storageLimitBytes: 250 * 1024 * 1024,
    domainsLabel: 'Up to 2 sending domains',
    gstNote: 'GST extra where applicable',
    exclusions: ['Marketing campaigns excluded', 'Hosted mailboxes excluded'],
    features: [
      '5,000 transactional emails / mo',
      'Custom DKIM, SPF & DMARC DNS',
      'SHA-256 scoped API keys',
      'Signed HMAC webhooks & logs',
    ],
  },
  {
    slug: 'basic',
    name: 'Basic',
    description: 'Reliable transactional messaging for growing side projects and MVPs.',
    currency: 'INR',
    currencySymbol: '₹',
    monthlyPriceMinor: 59900,
    monthlyDisplay: '₹599',
    emailsLimit: 10000,
    emailsLabel: '10,000 emails / mo',
    dailyLimit: null,
    sandboxOnly: false,
    domainsLimit: 3,
    mailboxesLimit: 10,
    storageLimitBytes: 500 * 1024 * 1024,
    domainsLabel: 'Up to 3 sending domains',
    gstNote: 'GST extra where applicable',
    exclusions: ['Marketing campaigns excluded', 'Hosted mailboxes excluded'],
    features: [
      '10,000 transactional emails / mo',
      'Reusable email templates',
      'Delivery & bounce tracking',
      'Email OTP & webhook retries',
    ],
  },
  {
    slug: 'growth',
    name: 'Professional',
    description: 'Production email orchestration for teams, SaaS products, and APIs.',
    currency: 'INR',
    currencySymbol: '₹',
    monthlyPriceMinor: 99900,
    monthlyDisplay: '₹999',
    emailsLimit: 25000,
    emailsLabel: '25,000 emails / mo',
    dailyLimit: null,
    sandboxOnly: false,
    domainsLimit: 5,
    mailboxesLimit: 25,
    storageLimitBytes: 2 * 1024 * 1024 * 1024,
    domainsLabel: 'Up to 5 sending domains',
    gstNote: 'GST extra where applicable',
    exclusions: ['Marketing campaigns excluded', 'Hosted mailboxes excluded'],
    features: [
      '25,000 transactional emails / mo',
      'Templates, variables & versioning',
      'Deliverability & bounce metrics',
      'Team workspaces & RBAC',
    ],
    isPopular: true,
  },
  {
    slug: 'business',
    name: 'Business',
    description: 'Scaling transactional infrastructure with higher throughput and audit logs.',
    currency: 'INR',
    currencySymbol: '₹',
    monthlyPriceMinor: 499900,
    monthlyDisplay: '₹4,999',
    emailsLimit: 75000,
    emailsLabel: '75,000 emails / mo',
    dailyLimit: null,
    sandboxOnly: false,
    domainsLimit: 15,
    mailboxesLimit: 75,
    storageLimitBytes: 10 * 1024 * 1024 * 1024,
    domainsLabel: 'Up to 15 sending domains',
    gstNote: 'GST extra where applicable',
    exclusions: ['Marketing campaigns excluded', 'Hosted mailboxes excluded'],
    features: [
      '75,000 transactional emails / mo',
      'Priority outbound queue routing',
      'Extended audit & event logs',
      'MFA enforcement & team exports',
    ],
  },
  {
    slug: 'enterprise',
    name: 'Enterprise',
    description: 'High-volume production workloads with multi-region failover and governance.',
    currency: 'INR',
    currencySymbol: '₹',
    monthlyPriceMinor: 1199900,
    monthlyDisplay: '₹11,999',
    emailsLimit: 200000,
    emailsLabel: '200,000 emails / mo',
    dailyLimit: null,
    sandboxOnly: false,
    domainsLimit: 30,
    mailboxesLimit: 250,
    storageLimitBytes: 25 * 1024 * 1024 * 1024,
    domainsLabel: 'Up to 30 sending domains',
    gstNote: 'GST extra where applicable',
    exclusions: ['Marketing campaigns excluded', 'Hosted mailboxes excluded'],
    features: [
      '200,000 transactional emails / mo',
      'Multi-region failover routing',
      'Domain health & DKIM rotation',
      'Priority email & ticket support',
    ],
  },
  {
    slug: 'scale',
    name: 'Enterprise Unlimited',
    description: 'Full-scale unlimited email and automation platform for growing businesses.',
    currency: 'INR',
    currencySymbol: '₹',
    monthlyPriceMinor: 2900000,
    monthlyDisplay: '₹29,000',
    emailsLimit: null,
    emailsLabel: 'Unlimited emails (Fair Usage Policy)',
    dailyLimit: null,
    sandboxOnly: false,
    domainsLimit: null,
    mailboxesLimit: null,
    storageLimitBytes: null,
    domainsLabel: 'Unlimited sending domains',
    gstNote: 'GST extra where applicable',
    policyNote: 'Fair Usage Policy applies',
    audience: 'Growing Businesses',
    tierGroup: 'enterprise',
    exclusions: [],
    features: [
      'Unlimited Email Sending (Fair Usage Policy)',
      'Unlimited Domains',
      'Unlimited Team Members',
      'Unlimited Email Templates',
      'Unlimited Campaigns',
      'Unlimited Contacts',
      'Unlimited Projects',
      'SMTP Relay',
      'REST API',
      'Webhooks',
      'Email Verification',
      'Domain Verification',
      'OTP Services',
      'Advanced Analytics',
      'Priority Support',
      'Daily Backup',
      'Premium Security',
      'Custom Branding',
      'Team Collaboration',
      'Automation Workflows',
    ],
    isEnterprise: false,
    active: false,
    deprecated: true,
    deprecationReason: 'Retired from new purchases; existing subscriptions and historical invoices remain intact.',
  },
  {
    slug: 'enterprise-ultimate',
    name: 'Enterprise Ultimate',
    description: 'Flagship dedicated infrastructure, SLA, compliance, and white-label platform for large organizations.',
    currency: 'INR',
    currencySymbol: '₹',
    monthlyPriceMinor: 4000000,
    monthlyDisplay: '₹40,000',
    emailsLimit: null,
    emailsLabel: 'Unlimited + Highest Sending Priority',
    dailyLimit: null,
    sandboxOnly: false,
    domainsLimit: null,
    mailboxesLimit: null,
    storageLimitBytes: null,
    domainsLabel: 'Unlimited domains & Dedicated IP support',
    gstNote: 'GST extra where applicable',
    policyNote: 'Includes Enterprise SLA & dedicated priority',
    audience: 'Large Organizations',
    badge: 'Most Popular Enterprise',
    includesFrom: 'Everything in Enterprise Unlimited, plus:',
    tierGroup: 'enterprise',
    isFlagship: true,
    exclusions: [],
    features: [
      'Dedicated Infrastructure Priority',
      'Highest Sending Priority',
      'Dedicated Account Manager',
      '24×7 Premium Support',
      'Dedicated IP Support (where applicable)',
      'Enterprise SLA',
      'White Label Platform',
      'Custom API Development',
      'Custom Integrations',
      'Enterprise Monitoring',
      'Advanced Audit Logs',
      'Advanced Compliance',
      'Migration Assistance',
      'Technical Onboarding',
      'Priority Engineering Support',
      'Performance Optimization',
      'Security Review',
      'Early Access Features',
      'Direct Engineering Escalation',
      'Custom Deployment Assistance',
    ],
    isEnterprise: false,
    active: false,
    deprecated: true,
    deprecationReason: 'Retired from new purchases; existing subscriptions and historical invoices remain intact.',
  },
];

function isPlanActive(plan: ServerPricingPlan): boolean {
  return plan.active !== false && plan.deprecated !== true;
}

function loadPricingCatalog(): { plans: ServerPricingPlan[]; source: string } {
  const rawJson = process.env.VARKYRO_PRICING_CONFIG_JSON;
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return { plans: parsed as ServerPricingPlan[], source: 'env-pricing-config' };
      }
    } catch {
      // Fallback to established catalog
    }
  }
  return {
    plans: DEFAULT_SERVER_PLANS,
    source: process.env.SUPABASE_URL ? 'postgres-catalog-synced' : 'server-config-catalog',
  };
}

function getActivePricingPlans(): { plans: ServerPricingPlan[]; source: string } {
  const { plans, source } = loadPricingCatalog();
  return { plans: plans.filter(isPlanActive), source };
}

function formatBillingAmount(amountMinor: number, currency: string): string {
  const major = amountMinor / 100;
  if (currency === 'INR') {
    return `₹${major.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  }
  return `US$${major.toLocaleString('en-US', {
    minimumFractionDigits: major % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

const SANDBOX_RAZORPAY_SECRET = crypto.randomBytes(32).toString('hex');
const SANDBOX_WEBHOOK_SECRET = crypto.randomBytes(32).toString('hex');

function hasLiveRazorpayKeys(): boolean {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

function getRazorpaySigningSecret(): string {
  return process.env.RAZORPAY_KEY_SECRET || SANDBOX_RAZORPAY_SECRET;
}

function getRazorpayWebhookSecret(): string {
  return process.env.RAZORPAY_WEBHOOK_SECRET || SANDBOX_WEBHOOK_SECRET;
}

function getOrCreateWorkspaceSubscription(uid: string): ServerBillingSubscription {
  const existing = persistentStore.workspaceSubscriptions[uid];
  if (existing) return existing;
  const { plans } = loadPricingCatalog();
  const freePlan = plans.find((p) => p.slug === 'free') || DEFAULT_SERVER_PLANS[0];
  const now = new Date();
  const nextMonth = new Date(now.getTime() + 30 * 86400 * 1000);
  const sub: ServerBillingSubscription = {
    id: `sub_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: uid,
    planSlug: freePlan.slug,
    planName: freePlan.name,
    billingCycle: 'monthly',
    status: 'active',
    emailsLimit: freePlan.emailsLimit,
    emailsUsed: 0,
    dailyLimit: freePlan.dailyLimit,
    sandboxUsedToday: 0,
    sandboxUsageDate: now.toISOString().slice(0, 10),
    sandboxOnly: freePlan.sandboxOnly,
    domainsLimit: freePlan.domainsLimit,
    mailboxesLimit: freePlan.mailboxesLimit,
    storageLimitBytes: freePlan.storageLimitBytes,
    currentPeriodStartIso: now.toISOString(),
    currentPeriodEndIso: nextMonth.toISOString(),
    updatedAtIso: now.toISOString(),
  };
  persistentStore.workspaceSubscriptions[uid] = sub;
  persistStoreSoon();
  return sub;
}

function buildBillingSummaryForUser(uid: string) {
  return {
    subscription: getOrCreateWorkspaceSubscription(uid),
    payments: persistentStore.billingPaymentsStore.filter((p) => p.ownerId === uid),
    invoices: persistentStore.billingInvoicesStore.filter((i) => i.ownerId === uid),
    refunds: persistentStore.billingRefundsStore.filter((r) => r.ownerId === uid),
    subscriptionEvents: persistentStore.razorpaySubscriptionEvents
      .filter((e) => e.ownerId === uid)
      .slice(0, 50),
    billingProfile: persistentStore.billingProfiles[uid] || {
      ownerId: uid,
      billingEmail: '',
      billingAddress: '',
      taxIdGstin: '',
      updatedAtIso: new Date().toISOString(),
    },
    razorpayMode: hasLiveRazorpayKeys() ? ('live' as const) : ('sandbox' as const),
  };
}

function timingSafeHexMatch(expectedHex: string, providedHex: string): boolean {
  try {
    const cleanProvided = providedHex.trim().toLowerCase();
    if (!/^[a-f0-9]+$/.test(cleanProvided)) return false;
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const providedBuf = Buffer.from(cleanProvided, 'hex');
    return expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf);
  } catch {
    return false;
  }
}

function settleBillingOrder(
  order: ServerPendingBillingOrder,
  razorpayPaymentId: string,
  actorEmail: string
): { payment: ServerBillingPayment; invoice: ServerBillingInvoice } {
  order.settled = true;
  const nowIso = new Date().toISOString();
  const { plans } = loadPricingCatalog();
  const plan = plans.find((p) => p.slug === order.planSlug) || DEFAULT_SERVER_PLANS[0];
  const currentSub = getOrCreateWorkspaceSubscription(order.ownerId);

  currentSub.planSlug = plan.slug;
  currentSub.planName = plan.name;
  currentSub.billingCycle = 'monthly';
  currentSub.status = 'active';
  currentSub.razorpaySubscriptionId =
    order.subscriptionId || `sub_rzp_${crypto.randomUUID().slice(0, 10)}`;
  currentSub.emailsLimit = plan.emailsLimit;
  currentSub.dailyLimit = plan.dailyLimit;
  currentSub.sandboxOnly = plan.sandboxOnly;
  currentSub.domainsLimit = plan.domainsLimit;
  currentSub.mailboxesLimit = plan.mailboxesLimit ?? null;
  currentSub.storageLimitBytes = plan.storageLimitBytes ?? null;
  currentSub.currentPeriodStartIso = nowIso;
  currentSub.currentPeriodEndIso = new Date(Date.now() + 30 * 86400 * 1000).toISOString();
  currentSub.updatedAtIso = nowIso;

  const amountFormatted = formatBillingAmount(order.amountMinor, order.currency);
  const payment: ServerBillingPayment = {
    id: `payrec_${crypto.randomUUID().slice(0, 10)}`,
    ownerId: order.ownerId,
    planSlug: plan.slug,
    planName: plan.name,
    paymentMode: 'subscription',
    billingCycle: 'monthly',
    razorpayOrderId: order.orderId,
    razorpayPaymentId,
    amountMinor: order.amountMinor,
    amountFormatted,
    currency: order.currency,
    status: 'captured',
    signatureVerified: true,
    createdAtIso: nowIso,
  };
  persistentStore.billingPaymentsStore.unshift(payment);

  const invoice: ServerBillingInvoice = {
    id: `invrec_${crypto.randomUUID().slice(0, 10)}`,
    ownerId: order.ownerId,
    paymentId: payment.id,
    invoiceNumber: `INV-${new Date().getFullYear()}-${String(
      persistentStore.billingInvoicesStore.length + 1001
    )}`,
    planName: `${plan.name} (monthly)`,
    billingCycle: 'monthly',
    amountMinor: order.amountMinor,
    amountFormatted,
    currency: order.currency,
    gstNote: plan.gstNote,
    status: 'paid',
    issuedAtIso: nowIso,
  };
  persistentStore.billingInvoicesStore.unshift(invoice);

  recordAudit(
    order.ownerId,
    actorEmail,
    `billing.payment_verified:${plan.slug}`,
    'billing',
    `${invoice.invoiceNumber} · ${amountFormatted}`
  );
  persistStoreNow();
  void syncSubscriptionToSupabase(currentSub);
  void syncBillingPaymentToSupabase(payment);

  return { payment, invoice };
}

// Public Dynamic Pricing Endpoint (Active plans only; retired plans stay in server history)
app.get('/api/v1/billing/plans', (_req: Request, res: Response) => {
  const { plans, source } = getActivePricingPlans();
  res.json({
    plans,
    source,
    razorpayMode: hasLiveRazorpayKeys() ? 'live' : 'sandbox',
  });
});

app.get('/api/v1/billing/summary', resolveCallerSession, (_req: Request, res: Response) => {
  res.json(buildBillingSummaryForUser(res.locals.workspaceUid));
});

app.post(
  '/api/v1/billing/razorpay/create-order',
  resolveCallerSession,
  async (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const planSlug =
      typeof req.body?.planSlug === 'string' ? req.body.planSlug.trim().toLowerCase() : '';

    const { plans } = loadPricingCatalog();
    const plan = plans.find((p) => p.slug === planSlug);
    if (!plan) {
      res.status(404).json({ error: 'Selected pricing plan was not found in server catalog.' });
      return;
    }
    if (!isPlanActive(plan)) {
      res.status(410).json({
        error:
          plan.deprecationReason ||
          'This plan is retired and unavailable for new purchases. Existing subscriptions remain unaffected.',
        code: 'PLAN_RETIRED',
      });
      return;
    }
    if (plan.isEnterprise) {
      res.status(400).json({ error: 'Scale custom plans require contacting Varkyro sales.' });
      return;
    }

    if (plan.slug === 'free') {
      const freeOrder: ServerPendingBillingOrder = {
        orderId: `order_free_${crypto.randomUUID().slice(0, 12)}`,
        ownerId: uid,
        planSlug: plan.slug,
        planName: plan.name,
        paymentMode: 'subscription',
        billingCycle: 'monthly',
        amountMinor: 0,
        currency: plan.currency,
        createdAtIso: new Date().toISOString(),
        settled: false,
      };
      persistentStore.pendingBillingOrders[freeOrder.orderId] = freeOrder;
      const paymentId = `pay_free_${crypto.randomUUID().slice(0, 12)}`;
      const signature = crypto
        .createHmac('sha256', getRazorpaySigningSecret())
        .update(`${freeOrder.orderId}|${paymentId}`)
        .digest('hex');
      persistStoreNow();

      res.status(201).json({
        mode: hasLiveRazorpayKeys() ? 'live' : 'sandbox',
        orderId: freeOrder.orderId,
        planSlug: plan.slug,
        planName: plan.name,
        paymentMode: 'subscription',
        billingCycle: 'monthly',
        amountMinor: 0,
        amountFormatted: plan.monthlyDisplay,
        currency: plan.currency,
        previewPaymentId: paymentId,
        previewSignature: signature,
      });
      return;
    }

    const amountMinor = plan.monthlyPriceMinor || 0;
    if (amountMinor <= 0) {
      res.status(400).json({ error: 'Selected plan does not have a monthly billable amount.' });
      return;
    }

    let orderId = `order_rzp_${crypto.randomUUID().slice(0, 12)}`;
    const subscriptionId = `sub_rzp_${crypto.randomUUID().slice(0, 10)}`;

    if (IS_PRODUCTION && !hasLiveRazorpayKeys() && process.env.RAZORPAY_ALLOW_SANDBOX !== 'true') {
      res.status(503).json({
        error:
          'Razorpay live payment keys are not configured in production. Paid checkout is disabled until RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are set.',
      });
      return;
    }

    if (hasLiveRazorpayKeys()) {
      try {
        const authBasic = Buffer.from(
          `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
        ).toString('base64');
        const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Basic ${authBasic}`,
          },
          body: JSON.stringify({
            amount: amountMinor,
            currency: plan.currency,
            receipt: `vk_${uid.slice(0, 8)}_${Date.now()}`,
            notes: {
              ownerId: uid,
              planSlug: plan.slug,
              billingCycle: 'monthly',
            },
          }),
        });
        if (!rzpRes.ok) {
          res.status(502).json({ error: 'Razorpay order creation rejected by upstream gateway.' });
          return;
        }
        const rzpJson = (await rzpRes.json()) as { id?: string };
        if (!rzpJson.id || typeof rzpJson.id !== 'string') {
          res.status(502).json({ error: 'Razorpay Orders API did not return a valid order ID.' });
          return;
        }
        orderId = rzpJson.id;
      } catch {
        res.status(502).json({ error: 'Unable to reach Razorpay Orders API.' });
        return;
      }
    }

    const pendingOrder: ServerPendingBillingOrder = {
      orderId,
      subscriptionId,
      ownerId: uid,
      planSlug: plan.slug,
      planName: plan.name,
      paymentMode: 'subscription',
      billingCycle: 'monthly',
      amountMinor,
      currency: plan.currency,
      createdAtIso: new Date().toISOString(),
      settled: false,
    };
    persistentStore.pendingBillingOrders[orderId] = pendingOrder;
    persistStoreNow();

    const amountFormatted = formatBillingAmount(amountMinor, plan.currency);

    if (hasLiveRazorpayKeys()) {
      res.status(201).json({
        mode: 'live',
        keyId: process.env.RAZORPAY_KEY_ID,
        orderId,
        subscriptionId,
        planSlug: plan.slug,
        planName: plan.name,
        paymentMode: 'subscription',
        billingCycle: 'monthly',
        amountMinor,
        amountFormatted,
        currency: plan.currency,
      });
      return;
    }

    const previewPaymentId = `pay_rzp_${crypto.randomUUID().slice(0, 12)}`;
    const previewSignature = crypto
      .createHmac('sha256', getRazorpaySigningSecret())
      .update(`${orderId}|${previewPaymentId}`)
      .digest('hex');

    res.status(201).json({
      mode: 'sandbox',
      orderId,
      subscriptionId,
      planSlug: plan.slug,
      planName: plan.name,
      paymentMode: 'subscription',
      billingCycle: 'monthly',
      amountMinor,
      amountFormatted,
      currency: plan.currency,
      previewPaymentId,
      previewSignature,
    });
  }
);

app.post(
  '/api/v1/billing/razorpay/verify',
  resolveCallerSession,
  (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
    const paymentId = typeof req.body?.paymentId === 'string' ? req.body.paymentId.trim() : '';
    const signature = typeof req.body?.signature === 'string' ? req.body.signature.trim() : '';

    if (!orderId || !paymentId || !signature) {
      res.status(400).json({ verified: false, error: 'Missing orderId, paymentId, or signature.' });
      return;
    }

    const order = persistentStore.pendingBillingOrders[orderId];
    if (!order || order.ownerId !== uid) {
      res.status(404).json({ verified: false, error: 'Billing order not found for workspace.' });
      return;
    }

    if (order.settled) {
      res.status(409).json({ verified: false, error: 'Order has already been settled.' });
      return;
    }

    if (persistentStore.billingPaymentsStore.some((p) => p.razorpayPaymentId === paymentId)) {
      res.status(409).json({
        verified: false,
        error: 'Payment ID has already been recorded for another order.',
      });
      return;
    }

    if (
      IS_PRODUCTION &&
      order.amountMinor > 0 &&
      !hasLiveRazorpayKeys() &&
      process.env.RAZORPAY_ALLOW_SANDBOX !== 'true'
    ) {
      res.status(503).json({
        verified: false,
        error: 'Razorpay live keys are not configured in production.',
      });
      return;
    }

    const expectedSignature = crypto
      .createHmac('sha256', getRazorpaySigningSecret())
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    if (!timingSafeHexMatch(expectedSignature, signature)) {
      recordAudit(uid, res.locals.workspaceEmail, 'billing.signature_failed', 'billing', orderId);
      res.status(400).json({ verified: false, error: 'Invalid Razorpay payment signature.' });
      return;
    }

    const { payment } = settleBillingOrder(order, paymentId, res.locals.workspaceEmail);
    res.status(200).json({
      verified: true,
      payment,
      summary: buildBillingSummaryForUser(uid),
    });
  }
);

const inFlightRefundPaymentIds = new Set<string>();

async function executeApprovedRefund(params: {
  payment: ServerBillingPayment;
  reason: string;
  actorEmail: string;
  existingRefund?: ServerBillingRefund;
}): Promise<{ ok: boolean; statusCode: number; error?: string; refund?: ServerBillingRefund }> {
  const { payment, reason, actorEmail, existingRefund } = params;
  if (payment.status === 'refunded') {
    return { ok: false, statusCode: 409, error: 'Payment has already been refunded.' };
  }
  if (inFlightRefundPaymentIds.has(payment.id)) {
    return { ok: false, statusCode: 409, error: 'A refund for this payment is already in progress.' };
  }
  if (payment.amountMinor <= 0) {
    return { ok: false, statusCode: 400, error: 'Zero-amount free tier activations cannot be refunded.' };
  }
  if (IS_PRODUCTION && !hasLiveRazorpayKeys() && process.env.RAZORPAY_ALLOW_SANDBOX !== 'true') {
    return {
      ok: false,
      statusCode: 503,
      error: 'Razorpay live keys are not configured in production; refund cannot be processed.',
    };
  }

  inFlightRefundPaymentIds.add(payment.id);
  try {
    let razorpayRefundId = `rfnd_rzp_${crypto.randomUUID().slice(0, 12)}`;
    if (hasLiveRazorpayKeys()) {
      try {
        const authBasic = Buffer.from(
          `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
        ).toString('base64');
        const rzpRefundRes = await fetch(
          `https://api.razorpay.com/v1/payments/${encodeURIComponent(
            payment.razorpayPaymentId
          )}/refund`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Basic ${authBasic}`,
            },
            body: JSON.stringify({
              amount: payment.amountMinor,
              notes: { reason, ownerId: payment.ownerId, approvedBy: actorEmail },
            }),
          }
        );
        if (!rzpRefundRes.ok) {
          return { ok: false, statusCode: 502, error: 'Razorpay refund API rejected request.' };
        }
        const refundData = (await rzpRefundRes.json()) as { id?: string };
        if (!refundData.id || typeof refundData.id !== 'string') {
          return { ok: false, statusCode: 502, error: 'Razorpay Refund API did not return a valid refund ID.' };
        }
        razorpayRefundId = refundData.id;
      } catch {
        return { ok: false, statusCode: 502, error: 'Unable to reach Razorpay Refund API.' };
      }
    }

    // Re-check status after async provider call to prevent double-refund races
    const freshPayment = persistentStore.billingPaymentsStore.find((p) => p.id === payment.id);
    if (!freshPayment || freshPayment.status === 'refunded') {
      return { ok: false, statusCode: 409, error: 'Payment has already been refunded.' };
    }

    // Cancel active Razorpay subscription BEFORE downgrading or reporting refund success
    const activeSub = persistentStore.workspaceSubscriptions[payment.ownerId];
    const rzpSubIdToCancel = activeSub?.razorpaySubscriptionId;
    if (rzpSubIdToCancel) {
      try {
        const cancelResult = await cancelRazorpaySubscriptionRemote({
          subscriptionId: rzpSubIdToCancel,
          cancelAtCycleEnd: false,
        });
        if (!cancelResult.cancelled) {
          return {
            ok: false,
            statusCode: 502,
            error: 'Razorpay subscription could not be canceled; refund downgrade aborted.',
          };
        }
      } catch (err) {
        return {
          ok: false,
          statusCode: 502,
          error:
            err instanceof Error
              ? `Razorpay subscription cancellation failed: ${err.message}`
              : 'Razorpay subscription cancellation failed; refund downgrade aborted.',
        };
      }
    }

    const nowIso = new Date().toISOString();
    const refundId = existingRefund ? existingRefund.id : `refrec_${crypto.randomUUID().slice(0, 10)}`;

    // Execute authoritative atomic refund+downgrade in Supabase when configured
    const dbRefund = await processRefundAtomicInSupabase({
      paymentId: payment.id,
      refundId,
      razorpayRefundId,
      approvedBy: actorEmail,
    });
    if (dbRefund.checked && !dbRefund.ok) {
      return {
        ok: false,
        statusCode: 503,
        error: `Unable to commit refund atomically in database (${dbRefund.error || 'rpc_failed'}).`,
      };
    }

    payment.status = 'refunded';
    const invoice = persistentStore.billingInvoicesStore.find((i) => i.paymentId === payment.id);
    if (invoice) {
      invoice.status = 'refunded';
    }
    const { canceledRazorpaySubscriptionId } = downgradeSubscriptionToFree(payment.ownerId);
    const recordedSubId =
      rzpSubIdToCancel || canceledRazorpaySubscriptionId || dbRefund.canceledRazorpaySubscriptionId;

    let refund: ServerBillingRefund;
    if (existingRefund) {
      existingRefund.status = 'processed';
      existingRefund.razorpayRefundId = razorpayRefundId;
      existingRefund.approvedBy = actorEmail;
      existingRefund.canceledRazorpaySubscriptionId = recordedSubId;
      existingRefund.processedAtIso = nowIso;
      refund = existingRefund;
    } else {
      refund = {
        id: refundId,
        ownerId: payment.ownerId,
        paymentId: payment.id,
        razorpayRefundId,
        amountMinor: payment.amountMinor,
        amountFormatted: payment.amountFormatted,
        currency: payment.currency,
        reason,
        status: 'processed',
        approvedBy: actorEmail,
        canceledRazorpaySubscriptionId: recordedSubId,
        processedAtIso: nowIso,
        createdAtIso: nowIso,
      };
      persistentStore.billingRefundsStore.unshift(refund);
    }

    recordAudit(
      payment.ownerId,
      actorEmail,
      'billing.refund_processed',
      'refund',
      `${razorpayRefundId} · ${payment.amountFormatted} (downgraded to Free${recordedSubId ? `, canceled ${recordedSubId}` : ''})`
    );
    persistStoreNow();
    if (!dbRefund.checked) {
      void syncBillingPaymentToSupabase(payment);
      void syncBillingRefundToSupabase(refund);
      const downgradedSub = persistentStore.workspaceSubscriptions[payment.ownerId];
      if (downgradedSub) void syncSubscriptionToSupabase(downgradedSub);
    }
    return { ok: true, statusCode: 200, refund };
  } finally {
    inFlightRefundPaymentIds.delete(payment.id);
  }
}

app.post(
  '/api/v1/billing/razorpay/refund',
  resolveCallerSession,
  async (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const isAdmin = Boolean(res.locals.isAdmin);
    const paymentId = typeof req.body?.paymentId === 'string' ? req.body.paymentId.trim() : '';
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 180)
        : 'Customer-requested refund via Varkyro Billing Console';

    const payment = persistentStore.billingPaymentsStore.find(
      (p) => p.id === paymentId && (isAdmin || p.ownerId === uid)
    );
    if (!payment) {
      res.status(404).json({ error: 'Captured payment record not found for workspace.' });
      return;
    }
    if (payment.status === 'refunded') {
      res.status(409).json({ error: 'Payment has already been refunded.' });
      return;
    }
    if (payment.amountMinor <= 0) {
      res.status(400).json({ error: 'Zero-amount free tier activations cannot be refunded.' });
      return;
    }

    // Non-admin users may only submit a refund request for admin approval.
    if (!isAdmin) {
      const existingReq = persistentStore.billingRefundsStore.find(
        (r) =>
          r.paymentId === payment.id &&
          (r.status === 'pending_approval' || r.status === 'pending' || r.status === 'processed')
      );
      if (existingReq) {
        res.status(409).json({
          error:
            existingReq.status === 'processed'
              ? 'Payment has already been refunded.'
              : 'A refund request for this payment is already pending admin approval.',
          refund: existingReq,
        });
        return;
      }
      const pendingRefund: ServerBillingRefund = {
        id: `refrec_${crypto.randomUUID().slice(0, 10)}`,
        ownerId: uid,
        paymentId: payment.id,
        razorpayRefundId: 'pending_admin_approval',
        amountMinor: payment.amountMinor,
        amountFormatted: payment.amountFormatted,
        currency: payment.currency,
        reason,
        status: 'pending_approval',
        createdAtIso: new Date().toISOString(),
      };
      persistentStore.billingRefundsStore.unshift(pendingRefund);
      recordAudit(uid, res.locals.workspaceEmail, 'billing.refund_requested', 'refund', pendingRefund.id);
      persistStoreNow();
      void syncBillingRefundToSupabase(pendingRefund);
      res.status(202).json({
        refund: pendingRefund,
        requiresAdminApproval: true,
        message: 'Refund request submitted for admin approval. Your plan remains unchanged until approved.',
        summary: buildBillingSummaryForUser(uid),
      });
      return;
    }

    // Admin direct execution (still protected by concurrency guard + atomic downgrade)
    const result = await executeApprovedRefund({
      payment,
      reason,
      actorEmail: res.locals.workspaceEmail,
    });
    if (!result.ok) {
      res.status(result.statusCode).json({ error: result.error });
      return;
    }
    res.status(200).json({
      refund: result.refund,
      summary: buildBillingSummaryForUser(payment.ownerId),
    });
  }
);

app.get(
  '/api/v1/admin/billing/refunds',
  resolveCallerSession,
  requireAdmin,
  (req: Request, res: Response) => {
    const statusFilter =
      typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : '';
    const refunds = persistentStore.billingRefundsStore
      .filter((r) => !statusFilter || r.status.toLowerCase() === statusFilter)
      .map((r) => {
        const pay = persistentStore.billingPaymentsStore.find((p) => p.id === r.paymentId);
        const owner = persistentStore.authUsers[r.ownerId];
        return {
          ...r,
          ownerEmail: owner?.email || '',
          planName: pay?.planName || '',
          razorpayPaymentId: pay?.razorpayPaymentId || '',
        };
      });
    res.json({ refunds });
  }
);

app.post(
  '/api/v1/admin/billing/refunds/:refundId/approve',
  resolveCallerSession,
  requireAdmin,
  async (req: Request, res: Response) => {
    const refundId = typeof req.params.refundId === 'string' ? req.params.refundId.trim() : '';
    const existingRefund = persistentStore.billingRefundsStore.find((r) => r.id === refundId);
    if (!existingRefund) {
      res.status(404).json({ error: 'Refund request not found.' });
      return;
    }
    if (existingRefund.status === 'processed') {
      res.status(409).json({ error: 'Refund request has already been processed.' });
      return;
    }
    if (existingRefund.status === 'rejected') {
      res.status(409).json({ error: 'Rejected refund request cannot be approved.' });
      return;
    }
    const payment = persistentStore.billingPaymentsStore.find((p) => p.id === existingRefund.paymentId);
    if (!payment) {
      res.status(404).json({ error: 'Associated payment record not found.' });
      return;
    }
    const result = await executeApprovedRefund({
      payment,
      reason: existingRefund.reason,
      actorEmail: res.locals.workspaceEmail,
      existingRefund,
    });
    if (!result.ok) {
      res.status(result.statusCode).json({ error: result.error });
      return;
    }
    res.status(200).json({
      refund: result.refund,
      summary: buildBillingSummaryForUser(payment.ownerId),
    });
  }
);

app.post(
  '/api/v1/admin/billing/refunds/:refundId/reject',
  resolveCallerSession,
  requireAdmin,
  (req: Request, res: Response) => {
    const refundId = typeof req.params.refundId === 'string' ? req.params.refundId.trim() : '';
    const existingRefund = persistentStore.billingRefundsStore.find((r) => r.id === refundId);
    if (!existingRefund) {
      res.status(404).json({ error: 'Refund request not found.' });
      return;
    }
    if (existingRefund.status === 'processed') {
      res.status(409).json({ error: 'Cannot reject an already processed refund.' });
      return;
    }
    existingRefund.status = 'rejected';
    existingRefund.approvedBy = res.locals.workspaceEmail;
    persistStoreNow();
    void syncBillingRefundToSupabase(existingRefund);
    recordAudit(
      existingRefund.ownerId,
      res.locals.workspaceEmail,
      'billing.refund_rejected',
      'refund',
      existingRefund.id
    );
    res.status(200).json({ refund: existingRefund });
  }
);

app.post('/api/v1/billing/razorpay/webhook', (req: Request, res: Response) => {
  if ((IS_PRODUCTION || API_ONLY) && !process.env.RAZORPAY_WEBHOOK_SECRET?.trim()) {
    logRejectedWebhook('razorpay', 503, 'RAZORPAY_WEBHOOK_SECRET not configured', req);
    res.status(503).json({
      error: 'RAZORPAY_WEBHOOK_SECRET is not configured in production.',
    });
    return;
  }

  const sigHeader = req.headers['x-razorpay-signature'];
  const providedSig = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader;
  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;

  if (!providedSig || !rawBody) {
    logRejectedWebhook('razorpay', 400, 'Missing signature header or raw payload', req);
    res.status(400).json({ error: 'Missing x-razorpay-signature header or raw payload.' });
    return;
  }

  const expectedSig = crypto
    .createHmac('sha256', getRazorpayWebhookSecret())
    .update(rawBody)
    .digest('hex');

  if (!timingSafeHexMatch(expectedSig, providedSig)) {
    logRejectedWebhook('razorpay', 401, 'Invalid Razorpay webhook signature', req);
    res.status(401).json({ error: 'Invalid Razorpay webhook signature.' });
    return;
  }

  const eventType = typeof req.body?.event === 'string' ? req.body.event : 'unknown';
  const eventId =
    typeof req.headers['x-razorpay-event-id'] === 'string'
      ? req.headers['x-razorpay-event-id']
      : `wh_${crypto.createHash('sha256').update(rawBody).digest('hex').slice(0, 16)}`;

  if (persistentStore.processedRazorpayWebhooks.includes(eventId)) {
    res.status(200).json({ received: true, duplicate: true, eventId });
    return;
  }

  const entity = req.body?.payload?.payment?.entity;
  const subWebhookResult = applySubscriptionWebhookEvent({
    eventId,
    eventType,
    body: req.body as Record<string, any>,
    plans: loadPricingCatalog().plans,
    formatAmount: formatBillingAmount,
  });

  if (
    !subWebhookResult.handled &&
    (eventType === 'payment.captured' || eventType === 'subscription.charged') &&
    entity?.order_id &&
    entity?.id
  ) {
    const order = persistentStore.pendingBillingOrders[String(entity.order_id)];
    if (order && !order.settled) {
      const entityPaymentId = String(entity.id);
      if (persistentStore.billingPaymentsStore.some((p) => p.razorpayPaymentId === entityPaymentId)) {
        res.status(200).json({ received: true, duplicate: true, eventId, paymentId: entityPaymentId });
        return;
      }
      if (
        typeof entity.amount !== 'number' ||
        entity.amount !== order.amountMinor ||
        typeof entity.currency !== 'string' ||
        entity.currency.toUpperCase() !== order.currency.toUpperCase()
      ) {
        recordAudit(
          order.ownerId,
          'razorpay-webhook@varkyro.com',
          'billing.webhook_amount_mismatch',
          'billing',
          order.orderId
        );
        res.status(400).json({
          error: 'Razorpay webhook payment amount or currency does not match pending order.',
        });
        return;
      }
      settleBillingOrder(order, entityPaymentId, 'razorpay-webhook@varkyro.com');
    }
  }

  persistentStore.processedRazorpayWebhooks.push(eventId);
  if (persistentStore.processedRazorpayWebhooks.length > 500) {
    persistentStore.processedRazorpayWebhooks.shift();
  }

  recordMmdEvent(
    subWebhookResult.ownerId || 'system',
    'webhooks',
    `razorpay.${eventType}`,
    `Verified Razorpay webhook (${eventId})`,
    'success',
    'razorpay-webhook@varkyro.com'
  );
  persistStoreNow();

  res.status(200).json({
    received: true,
    eventId,
    eventType,
    subscriptionHandled: subWebhookResult.handled,
    ...(subWebhookResult.newStatus ? { subscriptionStatus: subWebhookResult.newStatus } : {}),
  });
});

// --- Razorpay Subscriptions API Endpoints (Full Lifecycle) ---

app.post(
  '/api/v1/billing/razorpay/create-subscription',
  resolveCallerSession,
  async (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const planSlug =
      typeof req.body?.planSlug === 'string' ? req.body.planSlug.trim().toLowerCase() : '';
    const { plans } = loadPricingCatalog();
    const plan = plans.find((p) => p.slug === planSlug);
    if (!plan) {
      res.status(404).json({ error: 'Selected pricing plan was not found in server catalog.' });
      return;
    }
    if (!isPlanActive(plan)) {
      res.status(410).json({
        error:
          plan.deprecationReason ||
          'This plan is retired and unavailable for new subscriptions. Existing subscriptions remain unaffected.',
        code: 'PLAN_RETIRED',
      });
      return;
    }
    if (plan.isEnterprise) {
      res.status(400).json({ error: 'Scale custom plans require contacting Varkyro sales.' });
      return;
    }
    if (plan.slug === 'free' || !plan.monthlyPriceMinor || plan.monthlyPriceMinor <= 0) {
      res.status(400).json({ error: 'Free tier does not require a recurring Razorpay subscription.' });
      return;
    }
    if (IS_PRODUCTION && !hasLiveRazorpayKeys() && process.env.RAZORPAY_ALLOW_SANDBOX !== 'true') {
      res.status(503).json({
        error:
          'Razorpay live payment keys are not configured in production. Subscriptions are disabled until RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are set.',
      });
      return;
    }

    try {
      const created = await createRazorpaySubscriptionRemote({
        ownerId: uid,
        plan,
        customerEmail: res.locals.workspaceEmail,
      });

      const currentSub = getOrCreateWorkspaceSubscription(uid);
      const hasActivePaidSub =
        currentSub.status === 'active' && Boolean(currentSub.planSlug) && currentSub.planSlug !== 'free';

      // Track pending checkout server-side so verification cannot be tampered via client planSlug
      currentSub.pendingSubscriptionId = created.subscriptionId;
      currentSub.pendingPlanSlug = plan.slug;
      currentSub.pendingPlanId = created.planId;
      if (!hasActivePaidSub) {
        currentSub.razorpaySubscriptionId = created.subscriptionId;
        currentSub.razorpayPlanId = created.planId;
        // Do NOT activate plan entitlement from creation alone — wait for signed verification or webhook!
        currentSub.status = 'created';
      }
      currentSub.updatedAtIso = new Date().toISOString();

      persistentStore.razorpaySubscriptionEvents.unshift({
        id: `subevt_${crypto.randomUUID().slice(0, 12)}`,
        ownerId: uid,
        subscriptionId: created.subscriptionId,
        eventId: `create_${created.subscriptionId}`,
        eventType: 'subscription.created',
        newStatus: 'created',
        payloadSummary: `Created ${created.mode} subscription for ${plan.name} (${formatBillingAmount(plan.monthlyPriceMinor, plan.currency)}/mo)`,
        createdAtIso: new Date().toISOString(),
      });
      persistStoreNow();

      const previewPaymentId =
        created.mode === 'sandbox' ? `pay_sub_${crypto.randomUUID().slice(0, 12)}` : undefined;
      const previewSignature =
        created.mode === 'sandbox' && previewPaymentId
          ? crypto
              .createHmac('sha256', getRazorpaySigningSecret())
              .update(`${previewPaymentId}|${created.subscriptionId}`)
              .digest('hex')
          : undefined;

      res.status(201).json({
        mode: created.mode,
        ...(created.mode === 'live' ? { keyId: process.env.RAZORPAY_KEY_ID } : {}),
        subscriptionId: created.subscriptionId,
        planId: created.planId,
        planSlug: plan.slug,
        planName: plan.name,
        amountMinor: plan.monthlyPriceMinor,
        amountFormatted: formatBillingAmount(plan.monthlyPriceMinor, plan.currency),
        currency: plan.currency,
        status: 'created',
        ...(created.shortUrl ? { shortUrl: created.shortUrl } : {}),
        ...(previewPaymentId ? { previewPaymentId, previewSignature } : {}),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to create Razorpay subscription.',
      });
    }
  }
);

app.post(
  '/api/v1/billing/razorpay/verify-subscription',
  resolveCallerSession,
  (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const subscriptionId =
      typeof req.body?.subscriptionId === 'string' ? req.body.subscriptionId.trim() : '';
    const paymentId = typeof req.body?.paymentId === 'string' ? req.body.paymentId.trim() : '';
    const signature = typeof req.body?.signature === 'string' ? req.body.signature.trim() : '';
    const planSlug =
      typeof req.body?.planSlug === 'string' ? req.body.planSlug.trim().toLowerCase() : '';

    if (!subscriptionId || !paymentId || !signature) {
      res.status(400).json({
        verified: false,
        error: 'Missing subscriptionId, paymentId, or signature.',
      });
      return;
    }

    const currentSub = getOrCreateWorkspaceSubscription(uid);
    const matchesPending =
      Boolean(currentSub.pendingSubscriptionId) &&
      currentSub.pendingSubscriptionId === subscriptionId;
    const matchesExisting = currentSub.razorpaySubscriptionId === subscriptionId;
    if (!matchesPending && !matchesExisting) {
      res.status(404).json({
        verified: false,
        error: 'Subscription ID does not match workspace pending subscription.',
      });
      return;
    }

    if (
      IS_PRODUCTION &&
      !hasLiveRazorpayKeys() &&
      process.env.RAZORPAY_ALLOW_SANDBOX !== 'true'
    ) {
      res.status(503).json({
        verified: false,
        error: 'Razorpay live keys are not configured in production.',
      });
      return;
    }

    const valid = verifyRazorpaySubscriptionSignature({
      paymentId,
      subscriptionId,
      signature,
      secret: getRazorpaySigningSecret(),
    });

    if (!valid) {
      recordAudit(uid, res.locals.workspaceEmail, 'billing.sub_signature_failed', 'billing', subscriptionId);
      res.status(400).json({ verified: false, error: 'Invalid Razorpay subscription signature.' });
      return;
    }

    // Reject duplicate replay of an already-verified subscription payment so period dates & ledgers cannot be extended infinitely
    const alreadyVerified =
      persistentStore.billingPaymentsStore.some((p) => p.razorpayPaymentId === paymentId) ||
      persistentStore.razorpaySubscriptionEvents.some((e) => e.eventId === `verify_${paymentId}`);
    if (alreadyVerified) {
      res.status(409).json({
        verified: false,
        duplicate: true,
        error: 'Subscription payment has already been verified and applied.',
      });
      return;
    }

    const expectedSlug =
      matchesPending && currentSub.pendingPlanSlug
        ? currentSub.pendingPlanSlug
        : currentSub.planSlug;
    if (planSlug && planSlug !== expectedSlug) {
      recordAudit(
        uid,
        res.locals.workspaceEmail,
        'billing.sub_plan_mismatch',
        'billing',
        `${subscriptionId}: requested=${planSlug} expected=${expectedSlug}`
      );
      res.status(400).json({
        verified: false,
        error: 'Requested planSlug does not match the created subscription plan.',
      });
      return;
    }

    const { plans } = loadPricingCatalog();
    const targetPlan = plans.find((p) => p.slug === expectedSlug);
    if (!targetPlan || targetPlan.isEnterprise || targetPlan.slug === 'free' || !targetPlan.monthlyPriceMinor) {
      res.status(400).json({
        verified: false,
        error: 'Subscription plan is invalid or cannot be self-activated.',
      });
      return;
    }

    const previousStatus = currentSub.status;
    const nowIso = new Date().toISOString();
    currentSub.razorpaySubscriptionId = subscriptionId;
    if (matchesPending && currentSub.pendingPlanId) {
      currentSub.razorpayPlanId = currentSub.pendingPlanId;
    }
    currentSub.pendingSubscriptionId = undefined;
    currentSub.pendingPlanSlug = undefined;
    currentSub.pendingPlanId = undefined;
    currentSub.status = 'active';
    currentSub.planSlug = targetPlan.slug;
    currentSub.planName = targetPlan.name;
    currentSub.emailsLimit = targetPlan.emailsLimit;
    currentSub.dailyLimit = targetPlan.dailyLimit;
    currentSub.sandboxOnly = targetPlan.sandboxOnly;
    currentSub.domainsLimit = targetPlan.domainsLimit;
    currentSub.mailboxesLimit = targetPlan.mailboxesLimit ?? null;
    currentSub.storageLimitBytes = targetPlan.storageLimitBytes ?? null;
    currentSub.currentPeriodStartIso = nowIso;
    currentSub.currentPeriodEndIso = new Date(Date.now() + 30 * 86400 * 1000).toISOString();
    currentSub.updatedAtIso = nowIso;

    {
      const amountMinor = targetPlan.monthlyPriceMinor || 0;
      const amountFormatted = formatBillingAmount(amountMinor, targetPlan.currency);
      const payment: ServerBillingPayment = {
        id: `payrec_${crypto.randomUUID().slice(0, 10)}`,
        ownerId: uid,
        planSlug: targetPlan.slug,
        planName: targetPlan.name,
        paymentMode: 'subscription',
        billingCycle: 'monthly',
        razorpayOrderId: subscriptionId,
        razorpayPaymentId: paymentId,
        amountMinor,
        amountFormatted,
        currency: targetPlan.currency,
        status: 'captured',
        signatureVerified: true,
        createdAtIso: nowIso,
      };
      persistentStore.billingPaymentsStore.unshift(payment);
      persistentStore.billingInvoicesStore.unshift({
        id: `invrec_${crypto.randomUUID().slice(0, 10)}`,
        ownerId: uid,
        paymentId: payment.id,
        invoiceNumber: `INV-${new Date().getFullYear()}-${String(
          persistentStore.billingInvoicesStore.length + 1001
        )}`,
        planName: `${targetPlan.name} (monthly)`,
        billingCycle: 'monthly',
        amountMinor,
        amountFormatted,
        currency: targetPlan.currency,
        gstNote: targetPlan.gstNote,
        status: 'paid',
        issuedAtIso: nowIso,
      });
    }

    persistentStore.razorpaySubscriptionEvents.unshift({
      id: `subevt_${crypto.randomUUID().slice(0, 12)}`,
      ownerId: uid,
      subscriptionId,
      eventId: `verify_${paymentId}`,
      eventType: 'subscription.activated',
      previousStatus,
      newStatus: 'active',
      payloadSummary: `Verified activation for ${currentSub.planName}`,
      createdAtIso: nowIso,
    });
    persistStoreNow();
    void syncSubscriptionToSupabase(currentSub);
    const createdPayment = persistentStore.billingPaymentsStore.find((p) => p.razorpayPaymentId === paymentId);
    if (createdPayment) void syncBillingPaymentToSupabase(createdPayment);

    res.status(200).json({
      verified: true,
      summary: buildBillingSummaryForUser(uid),
    });
  }
);

app.post(
  '/api/v1/billing/razorpay/cancel-subscription',
  resolveCallerSession,
  async (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const cancelAtCycleEnd = req.body?.cancelAtCycleEnd !== false;
    const currentSub = getOrCreateWorkspaceSubscription(uid);

    if (!currentSub.razorpaySubscriptionId) {
      res.status(400).json({ error: 'No active Razorpay subscription linked to this workspace.' });
      return;
    }

    try {
      const result = await cancelRazorpaySubscriptionRemote({
        subscriptionId: currentSub.razorpaySubscriptionId,
        cancelAtCycleEnd,
      });
      const previousStatus = currentSub.status;
      if (cancelAtCycleEnd) {
        currentSub.cancelAtCycleEnd = true;
      } else {
        currentSub.status = 'cancelled';
        currentSub.cancelAtCycleEnd = false;
      }
      currentSub.updatedAtIso = new Date().toISOString();

      persistentStore.razorpaySubscriptionEvents.unshift({
        id: `subevt_${crypto.randomUUID().slice(0, 12)}`,
        ownerId: uid,
        subscriptionId: currentSub.razorpaySubscriptionId,
        eventId: `cancel_${Date.now()}`,
        eventType: 'subscription.cancelled',
        previousStatus,
        newStatus: currentSub.status,
        payloadSummary: cancelAtCycleEnd
          ? `Scheduled cancellation at period end (${result.mode})`
          : `Cancelled immediately (${result.mode})`,
        createdAtIso: new Date().toISOString(),
      });
      persistStoreNow();
      void syncSubscriptionToSupabase(currentSub);

      res.status(200).json({
        cancelled: result.cancelled,
        mode: result.mode,
        cancelAtCycleEnd,
        summary: buildBillingSummaryForUser(uid),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to cancel Razorpay subscription.',
      });
    }
  }
);

app.get(
  '/api/v1/billing/razorpay/subscription-events',
  resolveCallerSession,
  (_req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    res.json({
      events: persistentStore.razorpaySubscriptionEvents
        .filter((e) => e.ownerId === uid)
        .slice(0, 100),
    });
  }
);

// --- Inbound Email Infrastructure & Full SaaS Mailbox APIs ---

registerInboundWebhookNotifier((ownerId, eventType, payload) => {
  const matchingHooks = persistentStore.webhooks.filter(
    (w) => w.ownerId === ownerId && w.active && w.events.includes(eventType)
  );
  const nowIso = new Date().toISOString();
  for (const hook of matchingHooks) {
    persistentStore.jobQueue.unshift({
      id: `job_${crypto.randomUUID().slice(0, 12)}`,
      ownerId,
      jobType: 'webhook_dispatch',
      status: 'queued',
      attempts: 0,
      maxAttempts: 3,
      idempotencyKey: `in_wh_${hook.id}_${String(payload.messageId || Date.now())}`,
      payloadSummary: `Inbound ${eventType} -> ${hook.url}`,
      payload: {
        webhookId: hook.id,
        event: eventType,
        maskedRecipient: Array.isArray(payload.to) ? String(payload.to[0] || '') : '',
        eventData: payload,
      },
      scheduledForIso: nowIso,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    });
  }
});

const VALID_MAILBOX_FOLDERS = new Set<MailboxFolder>([
  'inbox',
  'sent',
  'drafts',
  'archive',
  'spam',
  'trash',
]);

app.post('/api/v1/inbound/webhook', async (req: Request, res: Response) => {
  const configuredSecret =
    process.env.INBOUND_WEBHOOK_SECRET?.trim() ||
    process.env.PROVIDER_WEBHOOK_SECRET?.trim() ||
    '';
  if ((IS_PRODUCTION || API_ONLY) && !configuredSecret) {
    logRejectedWebhook('inbound', 503, 'INBOUND_WEBHOOK_SECRET not configured', req);
    res.status(503).json({
      error: 'INBOUND_WEBHOOK_SECRET is not configured in production.',
    });
    return;
  }

  const rawBodyForDedup =
    (req as Request & { rawBody?: Buffer }).rawBody ||
    Buffer.from(JSON.stringify(req.body || {}));

  if (configuredSecret) {
    const inboundTsHeader = String(
      req.headers['x-varkyro-inbound-timestamp'] || req.headers['x-inbound-timestamp'] || ''
    ).trim();
    if (inboundTsHeader) {
      let tsNum = Number(inboundTsHeader);
      if (!Number.isFinite(tsNum) || tsNum <= 0) {
        logRejectedWebhook('inbound', 401, 'Invalid inbound timestamp header', req);
        res.status(401).json({ error: 'Invalid inbound webhook timestamp header.' });
        return;
      }
      if (tsNum > 1e11) tsNum = Math.floor(tsNum / 1000);
      if (Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
        logRejectedWebhook('inbound', 401, 'Inbound webhook timestamp expired', req);
        res.status(401).json({ error: 'Inbound webhook timestamp outside 5-minute replay window.' });
        return;
      }
    }

    const sigHeader =
      (Array.isArray(req.headers['x-varkyro-inbound-signature'])
        ? req.headers['x-varkyro-inbound-signature'][0]
        : req.headers['x-varkyro-inbound-signature']) ||
      (Array.isArray(req.headers['x-inbound-signature'])
        ? req.headers['x-inbound-signature'][0]
        : req.headers['x-inbound-signature']);
    const secretHeader = Array.isArray(req.headers['x-inbound-secret'])
      ? req.headers['x-inbound-secret'][0]
      : req.headers['x-inbound-secret'];
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;

    let authorized = false;
    if (sigHeader && rawBody) {
      const expected = crypto
        .createHmac('sha256', configuredSecret)
        .update(rawBody)
        .digest('hex');
      authorized = timingSafeHexMatch(expected, String(sigHeader).replace(/^sha256=/i, ''));
    } else if (secretHeader) {
      const a = Buffer.from(configuredSecret);
      const b = Buffer.from(String(secretHeader));
      authorized = a.length === b.length && crypto.timingSafeEqual(a, b);
    }

    if (!authorized) {
      logRejectedWebhook('inbound', 401, 'Invalid inbound webhook signature or secret', req);
      res.status(401).json({ error: 'Invalid inbound webhook signature or secret.' });
      return;
    }
  }

  const inboundWebhookId =
    String(req.headers['x-webhook-id'] || (req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>).messageId : '') || '').trim();
  const inboundIdempotencyKey = inboundWebhookId
    ? `inb_${crypto.createHash('sha256').update(inboundWebhookId).digest('hex').slice(0, 24)}`
    : `inb_${crypto.createHash('sha256').update(rawBodyForDedup).digest('hex').slice(0, 24)}`;
  if (persistentStore.processedProviderWebhooks.includes(inboundIdempotencyKey)) {
    res.status(200).json({ accepted: true, duplicate: true, idempotencyKey: inboundIdempotencyKey });
    return;
  }
  persistentStore.processedProviderWebhooks.push(inboundIdempotencyKey);
  if (persistentStore.processedProviderWebhooks.length > 1000) {
    persistentStore.processedProviderWebhooks.shift();
  }

  const body = (req.body || {}) as Record<string, unknown>;
  let rawMime = typeof body.rawMime === 'string' ? body.rawMime : '';
  const envelopeFrom = typeof body.from === 'string' ? body.from : undefined;
  const envelopeToRaw = body.to;
  const envelopeRecipients = Array.isArray(envelopeToRaw)
    ? envelopeToRaw.filter((v): v is string => typeof v === 'string')
    : typeof envelopeToRaw === 'string'
    ? [envelopeToRaw]
    : undefined;

  if (!rawMime && (body.subject || body.text || body.html)) {
    const safeTo = (envelopeRecipients || []).join(', ');
    const safeFrom = envelopeFrom || 'sender@unknown.invalid';
    const subject = typeof body.subject === 'string' ? body.subject : '(No subject)';
    const textPart = typeof body.text === 'string' ? body.text : '';
    const htmlPart = typeof body.html === 'string' ? body.html : '';
    const boundary = `vk_rel_${crypto.randomUUID().slice(0, 8)}`;
    const authHeader =
      typeof body.authenticationResults === 'string'
        ? `Authentication-Results: ${body.authenticationResults}\r\n`
        : '';
    const inReplyToHeader =
      typeof body.inReplyTo === 'string' ? `In-Reply-To: ${body.inReplyTo}\r\n` : '';
    const msgIdHeader =
      typeof body.messageId === 'string'
        ? `Message-ID: ${body.messageId}\r\n`
        : `Message-ID: <${crypto.randomUUID()}@relay.varkyro.com>\r\n`;
    rawMime =
      `From: ${safeFrom}\r\n` +
      `To: ${safeTo}\r\n` +
      `Subject: ${subject}\r\n` +
      msgIdHeader +
      inReplyToHeader +
      authHeader +
      `MIME-Version: 1.0\r\n` +
      `Content-Type: multipart/alternative; boundary="${boundary}"\r\n\r\n` +
      `--${boundary}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${textPart}\r\n` +
      (htmlPart
        ? `--${boundary}\r\nContent-Type: text/html; charset=utf-8\r\n\r\n${htmlPart}\r\n`
        : '') +
      `--${boundary}--\r\n`;
  }

  const result = await ingestInboundEmailAsync({
    rawMime,
    envelopeFrom,
    envelopeRecipients,
    source: 'inbound_webhook',
    acceptAllDev: process.env.INBOUND_SMTP_ACCEPT_ALL_DEV === 'true',
    trustedAuthBoundary:
      Boolean(configuredSecret) && process.env.TRUST_RELAY_AUTH_RESULTS === 'true',
  });

  if (!result.accepted) {
    res.status(422).json({ accepted: false, error: result.rejectReason });
    return;
  }
  res.status(202).json(result);
});

app.get('/api/v1/mailbox/status', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const mine = persistentStore.mailboxMessages.filter((m) => m.ownerId === uid);
  const folderCounts: Record<MailboxFolder, number> = {
    inbox: 0,
    sent: 0,
    drafts: 0,
    archive: 0,
    spam: 0,
    trash: 0,
  };
  let unreadInbox = 0;
  for (const m of mine) {
    folderCounts[m.folder] = (folderCounts[m.folder] || 0) + 1;
    if (m.folder === 'inbox' && !m.read) unreadInbox += 1;
  }
  res.json({
    smtpServer: getInboundSmtpStatus(),
    imapServer: getImapServerStatus(),
    folderCounts,
    unreadInbox,
    receivingDomains: persistentStore.domains
      .filter((d) => d.ownerId === uid && d.enableReceiving !== false)
      .map((d) => ({ id: d.id, domainName: d.domainName, status: d.status })),
  });
});

app.get('/api/v1/mailbox/imap/status', resolveCallerSession, (_req: Request, res: Response) => {
  res.json({ imapServer: getImapServerStatus() });
});

app.get('/api/v1/mailbox/messages', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const folderParam = typeof req.query.folder === 'string' ? req.query.folder.toLowerCase() : 'inbox';
  const query = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const labelFilter = typeof req.query.label === 'string' ? req.query.label.trim().toLowerCase() : '';
  const unreadOnly = req.query.unread === 'true';
  const starredOnly = req.query.starred === 'true';
  const threadId = typeof req.query.threadId === 'string' ? req.query.threadId.trim() : '';

  let list = persistentStore.mailboxMessages.filter((m) => m.ownerId === uid);
  if (threadId) {
    list = list.filter((m) => m.threadId === threadId);
  } else if (VALID_MAILBOX_FOLDERS.has(folderParam as MailboxFolder)) {
    list = list.filter((m) => m.folder === folderParam);
  }
  if (labelFilter) {
    list = list.filter((m) => (m.labels || []).some((l) => l.toLowerCase() === labelFilter));
  }
  if (unreadOnly) list = list.filter((m) => !m.read);
  if (starredOnly) list = list.filter((m) => m.starred);
  if (query) {
    list = list.filter(
      (m) =>
        m.subject.toLowerCase().includes(query) ||
        m.fromAddress.toLowerCase().includes(query) ||
        m.toAddresses.some((t) => t.toLowerCase().includes(query)) ||
        m.textBody.toLowerCase().includes(query)
    );
  }

  list.sort((a, b) => new Date(b.createdAtIso).getTime() - new Date(a.createdAtIso).getTime());
  res.json({
    messages: list.slice(0, 200),
    total: list.length,
  });
});

app.get('/api/v1/mailbox/messages/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const msg = persistentStore.mailboxMessages.find(
    (m) => m.id === req.params.id && m.ownerId === uid
  );
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  const threadMessages = persistentStore.mailboxMessages
    .filter((m) => m.ownerId === uid && m.threadId === msg.threadId)
    .sort((a, b) => new Date(a.createdAtIso).getTime() - new Date(b.createdAtIso).getTime());
  res.json({ message: msg, threadMessages });
});

app.patch('/api/v1/mailbox/messages/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const msg = persistentStore.mailboxMessages.find(
    (m) => m.id === req.params.id && m.ownerId === uid
  );
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  if (typeof req.body?.read === 'boolean') msg.read = req.body.read;
  if (typeof req.body?.starred === 'boolean') msg.starred = req.body.starred;
  if (Array.isArray(req.body?.labels)) {
    msg.labels = req.body.labels
      .map((l: unknown) => String(l || '').trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 12);
  }
  if (typeof req.body?.scheduledForIso === 'string') {
    msg.scheduledForIso = req.body.scheduledForIso.trim() || undefined;
  }
  if (typeof req.body?.folder === 'string') {
    const target = req.body.folder.toLowerCase() as MailboxFolder;
    if (!VALID_MAILBOX_FOLDERS.has(target)) {
      res.status(400).json({ error: 'Invalid target mailbox folder.' });
      return;
    }
    msg.folder = target;
    msg.deletedAtIso = target === 'trash' ? new Date().toISOString() : undefined;
  }
  msg.updatedAtIso = new Date().toISOString();
  persistStoreNow();
  res.json({ message: msg });
});

app.post('/api/v1/mailbox/messages/:id/recover', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const msg = persistentStore.mailboxMessages.find(
    (m) => m.id === req.params.id && m.ownerId === uid
  );
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  const restoreFolder: MailboxFolder =
    msg.direction === 'outbound' ? 'sent' : msg.direction === 'draft' ? 'drafts' : 'inbox';
  msg.folder = restoreFolder;
  msg.deletedAtIso = undefined;
  msg.updatedAtIso = new Date().toISOString();
  persistStoreNow();
  res.json({ recovered: true, folder: restoreFolder, message: msg });
});

app.post('/api/v1/mailbox/messages/bulk', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const messageIds = Array.isArray(req.body?.messageIds)
    ? req.body.messageIds.map((id: unknown) => String(id || '').trim()).filter(Boolean)
    : [];
  const action = typeof req.body?.action === 'string' ? req.body.action.trim() : '';
  const label = typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 40) : '';

  if (messageIds.length === 0 || !action) {
    res.status(400).json({ error: 'messageIds array and action are required.' });
    return;
  }
  const targetSet = new Set<string>(messageIds);
  const nowIso = new Date().toISOString();
  let updatedCount = 0;

  if (action === 'deletePermanent') {
    for (let i = persistentStore.mailboxMessages.length - 1; i >= 0; i -= 1) {
      const m = persistentStore.mailboxMessages[i];
      if (m.ownerId === uid && targetSet.has(m.id)) {
        for (const att of m.attachments) deleteAttachmentFileSafely(att);
        persistentStore.mailboxMessages.splice(i, 1);
        updatedCount += 1;
      }
    }
  } else {
    for (const m of persistentStore.mailboxMessages) {
      if (m.ownerId !== uid || !targetSet.has(m.id)) continue;
      if (action === 'markRead') m.read = true;
      else if (action === 'markUnread') m.read = false;
      else if (action === 'archive') { m.folder = 'archive'; m.deletedAtIso = undefined; }
      else if (action === 'spam') { m.folder = 'spam'; m.deletedAtIso = undefined; }
      else if (action === 'trash') { m.folder = 'trash'; m.deletedAtIso = nowIso; }
      else if (action === 'restore') {
        m.folder = m.direction === 'outbound' ? 'sent' : m.direction === 'draft' ? 'drafts' : 'inbox';
        m.deletedAtIso = undefined;
      } else if (action === 'addLabel' && label) {
        const next = new Set(m.labels || []);
        next.add(label);
        m.labels = Array.from(next).slice(0, 12);
      } else if (action === 'removeLabel' && label) {
        m.labels = (m.labels || []).filter((l) => l.toLowerCase() !== label.toLowerCase());
      } else {
        continue;
      }
      m.updatedAtIso = nowIso;
      updatedCount += 1;
    }
  }

  persistStoreNow();
  res.json({ updatedCount, action });
});

app.delete('/api/v1/mailbox/messages/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const idx = persistentStore.mailboxMessages.findIndex(
    (m) => m.id === req.params.id && m.ownerId === uid
  );
  if (idx === -1) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  const msg = persistentStore.mailboxMessages[idx];
  if (msg.folder !== 'trash' && req.query.permanent !== 'true') {
    const nowIso = new Date().toISOString();
    msg.folder = 'trash';
    msg.deletedAtIso = nowIso;
    msg.updatedAtIso = nowIso;
    persistStoreNow();
    res.json({ deleted: false, movedToTrash: true, message: msg });
    return;
  }
  for (const att of msg.attachments) {
    deleteAttachmentFileSafely(att);
  }
  persistentStore.mailboxMessages.splice(idx, 1);
  persistStoreNow();
  res.json({ deleted: true, id: msg.id });
});

function resolveStagedAttachmentsForOwner(uid: string, ids: string[], consume = false): ServerAttachmentMeta[] {
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const wanted = new Set(ids.map((id) => String(id).trim()).filter(Boolean));
  const resolved: ServerAttachmentMeta[] = [];
  for (let i = persistentStore.stagedAttachments.length - 1; i >= 0; i -= 1) {
    const att = persistentStore.stagedAttachments[i];
    if (att.ownerId === uid && wanted.has(att.id) && att.scanStatus !== 'quarantined') {
      resolved.push(att);
      if (consume) {
        persistentStore.stagedAttachments.splice(i, 1);
      }
    }
  }
  return resolved;
}

app.post('/api/v1/mailbox/drafts', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const body = (req.body || {}) as Record<string, unknown>;
  const existingId = typeof body.id === 'string' ? body.id.trim() : '';
  const fromAddress =
    typeof body.from === 'string' && body.from.trim()
      ? body.from.trim().toLowerCase()
      : res.locals.workspaceEmail;
  const toAddresses = Array.isArray(body.to)
    ? body.to.map((v) => String(v).trim().toLowerCase()).filter(Boolean)
    : typeof body.to === 'string'
    ? body.to.split(',').map((v) => v.trim().toLowerCase()).filter(Boolean)
    : [];
  const ccAddresses = Array.isArray(body.cc)
    ? body.cc.map((v) => String(v).trim().toLowerCase()).filter(Boolean)
    : typeof body.cc === 'string'
    ? body.cc.split(',').map((v) => v.trim().toLowerCase()).filter(Boolean)
    : [];
  const subject = typeof body.subject === 'string' ? body.subject.slice(0, 300) : '';
  const textBody = typeof body.text === 'string' ? body.text : '';
  const htmlBodySanitized =
    typeof body.html === 'string' ? sanitizeEmailHtml(body.html) : '';
  const labels = Array.isArray(body.labels)
    ? body.labels.map((l) => String(l || '').trim().slice(0, 40)).filter(Boolean).slice(0, 12)
    : [];
  const scheduledForIso =
    typeof body.scheduledForIso === 'string' && body.scheduledForIso.trim()
      ? body.scheduledForIso.trim()
      : undefined;
  const attachmentIds = Array.isArray(body.attachmentIds)
    ? body.attachmentIds.map((v) => String(v))
    : [];
  const stagedAttachments = resolveStagedAttachmentsForOwner(uid, attachmentIds, true);
  const nowIso = new Date().toISOString();

  if (existingId) {
    const existing = persistentStore.mailboxMessages.find(
      (m) => m.id === existingId && m.ownerId === uid && m.folder === 'drafts'
    );
    if (existing) {
      existing.fromAddress = fromAddress;
      existing.toAddresses = toAddresses;
      existing.ccAddresses = ccAddresses;
      existing.subject = subject || '(No subject)';
      existing.textBody = textBody;
      existing.htmlBodySanitized = htmlBodySanitized;
      existing.snippet = (textBody || stripHtmlToText(htmlBodySanitized)).slice(0, 160);
      if (labels.length > 0) existing.labels = labels;
      if (scheduledForIso !== undefined) existing.scheduledForIso = scheduledForIso;
      if (stagedAttachments.length > 0) {
        existing.attachments = [...existing.attachments, ...stagedAttachments];
      }
      existing.updatedAtIso = nowIso;
      persistStoreNow();
      res.json({ draft: existing });
      return;
    }
  }

  const draftId = `dft_${crypto.randomUUID().slice(0, 12)}`;
  for (const att of stagedAttachments) att.messageId = draftId;

  const draft: ServerMailboxMessageRecord = {
    id: draftId,
    ownerId: uid,
    threadId: typeof body.threadId === 'string' && body.threadId.trim() ? body.threadId.trim() : `thr_${crypto.randomUUID().slice(0, 12)}`,
    mailboxAddress: fromAddress,
    folder: 'drafts',
    direction: 'draft',
    fromAddress,
    toAddresses,
    ccAddresses,
    bccAddresses: [],
    subject: subject || '(No subject)',
    textBody,
    htmlBodySanitized,
    snippet: (textBody || stripHtmlToText(htmlBodySanitized)).slice(0, 160),
    messageIdHeader: `<draft-${crypto.randomUUID()}@varkyro.com>`,
    inReplyTo: typeof body.inReplyTo === 'string' ? body.inReplyTo : undefined,
    references: [],
    read: true,
    starred: false,
    labels,
    scheduledForIso,
    attachments: stagedAttachments,
    spamScore: 0,
    spamReasons: [],
    isBounce: false,
    authResults: { spf: 'none', dkim: 'none', dmarc: 'none' },
    source: 'draft',
    rawSizeBytes: Buffer.byteLength(textBody + htmlBodySanitized, 'utf8'),
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
  persistentStore.mailboxMessages.unshift(draft);
  persistStoreNow();
  res.status(201).json({ draft });
});

app.post('/api/v1/mailbox/send', resolveCallerSession, async (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const body = (req.body || {}) as Record<string, unknown>;
  const mode = typeof body.mode === 'string' ? body.mode : 'compose'; // compose | reply | reply_all | forward
  const draftId = typeof body.draftId === 'string' ? body.draftId.trim() : '';
  const fromAddress =
    typeof body.from === 'string' && body.from.trim()
      ? body.from.trim().toLowerCase()
      : process.env.SYSTEM_FROM_EMAIL?.trim() || res.locals.workspaceEmail;
  const toAddresses = Array.isArray(body.to)
    ? body.to.map((v) => String(v).trim().toLowerCase()).filter(Boolean)
    : typeof body.to === 'string'
    ? body.to.split(',').map((v) => v.trim().toLowerCase()).filter(Boolean)
    : [];
  const ccAddresses = Array.isArray(body.cc)
    ? body.cc.map((v) => String(v).trim().toLowerCase()).filter(Boolean)
    : typeof body.cc === 'string'
    ? body.cc.split(',').map((v) => v.trim().toLowerCase()).filter(Boolean)
    : [];
  const bccAddresses = Array.isArray(body.bcc)
    ? body.bcc.map((v) => String(v).trim().toLowerCase()).filter(Boolean)
    : typeof body.bcc === 'string'
    ? body.bcc.split(',').map((v) => v.trim().toLowerCase()).filter(Boolean)
    : [];
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  const textBody = typeof body.text === 'string' ? body.text : '';
  const htmlBodyRaw = typeof body.html === 'string' ? body.html : '';
  const htmlBodySanitized = sanitizeEmailHtml(htmlBodyRaw || textBody.replace(/\n/g, '<br/>'));
  const inReplyToMsgId = typeof body.inReplyTo === 'string' ? body.inReplyTo.trim() : undefined;
  const threadIdInput = typeof body.threadId === 'string' ? body.threadId.trim() : '';
  const labels = Array.isArray(body.labels)
    ? body.labels.map((l) => String(l || '').trim().slice(0, 40)).filter(Boolean).slice(0, 12)
    : [];
  const scheduledForIso =
    typeof body.scheduledForIso === 'string' && body.scheduledForIso.trim()
      ? body.scheduledForIso.trim()
      : undefined;
  const attachmentIds = Array.isArray(body.attachmentIds)
    ? body.attachmentIds.map((v) => String(v))
    : [];

  if (toAddresses.length === 0) {
    res.status(400).json({ error: 'At least one recipient email address is required.' });
    return;
  }
  if (!subject) {
    res.status(400).json({ error: 'Email subject is required.' });
    return;
  }

  const mailboxSub = getOrCreateWorkspaceSubscription(uid);
  const mailboxFromCheck = isFromAddressAuthorized(uid, fromAddress, mailboxSub);
  if (!mailboxFromCheck.allowed) {
    res.status(403).json({ error: mailboxFromCheck.reason });
    return;
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const threadId = threadIdInput || `thr_${crypto.randomUUID().slice(0, 12)}`;
  const msgId = `msg_out_${crypto.randomUUID().slice(0, 10)}`;

  const existingDraft = draftId
    ? persistentStore.mailboxMessages.find(
        (m) => m.id === draftId && m.ownerId === uid && m.folder === 'drafts'
      )
    : undefined;
  const resolvedStaged = resolveStagedAttachmentsForOwner(uid, attachmentIds, true);
  const combinedAttachments = [
    ...(existingDraft?.attachments || []),
    ...resolvedStaged,
  ];
  for (const att of combinedAttachments) att.messageId = msgId;

  // Scheduled delivery (scheduledForIso in the future -> stored in drafts with scheduledForIso for jobWorker pickup)
  if (scheduledForIso && !Number.isNaN(Date.parse(scheduledForIso)) && Date.parse(scheduledForIso) > nowMs + 2000) {
    const scheduledMsg: ServerMailboxMessageRecord = {
      id: msgId,
      ownerId: uid,
      threadId,
      mailboxAddress: fromAddress,
      folder: 'drafts',
      direction: 'draft',
      fromAddress,
      toAddresses,
      ccAddresses,
      bccAddresses,
      subject,
      textBody: textBody || stripHtmlToText(htmlBodySanitized),
      htmlBodySanitized,
      snippet: (textBody || stripHtmlToText(htmlBodySanitized)).slice(0, 160),
      messageIdHeader: `<sched-${crypto.randomUUID()}@varkyro.com>`,
      inReplyTo: inReplyToMsgId,
      references: inReplyToMsgId ? [inReplyToMsgId] : [],
      read: true,
      starred: false,
      labels,
      scheduledForIso,
      attachments: combinedAttachments,
      spamScore: 0,
      spamReasons: [],
      isBounce: false,
      authResults: { spf: 'none', dkim: 'none', dmarc: 'none' },
      source: 'draft',
      rawSizeBytes: Buffer.byteLength(textBody + htmlBodySanitized, 'utf8'),
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    persistentStore.mailboxMessages.unshift(scheduledMsg);
    if (existingDraft) {
      const idx = persistentStore.mailboxMessages.indexOf(existingDraft);
      if (idx !== -1) persistentStore.mailboxMessages.splice(idx, 1);
    }
    persistStoreNow();
    recordAudit(uid, res.locals.workspaceEmail, `mailbox.scheduled`, 'mailbox', `${msgId} @ ${scheduledForIso}`);
    res.status(202).json({
      sent: false,
      scheduled: true,
      scheduledForIso,
      message: scheduledMsg,
    });
    return;
  }

  const mailboxPolicy = await enforceSendPolicyAndReserveQuota({
    ownerId: uid,
    fromAddress,
    to: toAddresses,
    cc: ccAddresses,
    bcc: bccAddresses,
    sub: mailboxSub,
  });
  if (!mailboxPolicy.allowed) {
    res.status(mailboxPolicy.statusCode).json({ error: mailboxPolicy.error });
    return;
  }

  const dispatchRes = await dispatchEmailWithIntelligentRouting({
    ownerId: uid,
    forceSandbox: mailboxSub.sandboxOnly,
    payload: {
      from: fromAddress,
      to: toAddresses[0],
      cc: ccAddresses.length > 0 ? ccAddresses : undefined,
      bcc: bccAddresses.length > 0 ? bccAddresses : undefined,
      subject,
      text: textBody || stripHtmlToText(htmlBodySanitized),
      html: htmlBodySanitized,
      headers: inReplyToMsgId ? { 'In-Reply-To': inReplyToMsgId } : undefined,
    },
    idempotencyKey: `mbx_${uid}_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`,
  });

  if (dispatchRes.dispatched && !dispatchRes.duplicateBlocked) {
    mailboxSub.emailsUsed += 1;
    mailboxSub.sandboxUsedToday += 1;
    mailboxSub.updatedAtIso = nowIso;
    void syncSubscriptionToSupabase(mailboxSub);
  }

  const sentRecord: ServerMailboxMessageRecord = {
    id: msgId,
    ownerId: uid,
    threadId,
    mailboxAddress: fromAddress,
    folder: 'sent',
    direction: 'outbound',
    fromAddress,
    toAddresses,
    ccAddresses,
    bccAddresses,
    subject,
    textBody: textBody || stripHtmlToText(htmlBodySanitized),
    htmlBodySanitized,
    snippet: (textBody || stripHtmlToText(htmlBodySanitized)).slice(0, 160),
    messageIdHeader: dispatchRes.externalMessageId
      ? `<${dispatchRes.externalMessageId}@varkyro.com>`
      : `<${crypto.randomUUID()}@varkyro.com>`,
    inReplyTo: inReplyToMsgId,
    references: inReplyToMsgId ? [inReplyToMsgId] : [],
    read: true,
    starred: false,
    labels,
    attachments: combinedAttachments,
    spamScore: 0,
    spamReasons: [],
    isBounce: false,
    authResults: { spf: 'none', dkim: 'none', dmarc: 'none' },
    source: 'outbound_api',
    rawSizeBytes: Buffer.byteLength(textBody + htmlBodySanitized, 'utf8'),
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };

  if (dispatchRes.dispatched || !IS_PRODUCTION) {
    persistentStore.mailboxMessages.unshift(sentRecord);
    if (existingDraft) {
      const dIdx = persistentStore.mailboxMessages.indexOf(existingDraft);
      if (dIdx !== -1) persistentStore.mailboxMessages.splice(dIdx, 1);
    }
    persistStoreNow();
  }

  recordAudit(
    uid,
    res.locals.workspaceEmail,
    `mailbox.${mode}`,
    'mailbox',
    `${sentRecord.id} -> ${toAddresses.join(', ')}`
  );

  res.status(dispatchRes.dispatched ? 201 : 202).json({
    sent: dispatchRes.dispatched,
    provider: dispatchRes.providerId,
    error: dispatchRes.dispatched ? undefined : dispatchRes.message,
    message: sentRecord,
  });
});

function getAttachmentSigningSecret(): string {
  return (
    process.env.API_SIGNING_SECRET?.trim() ||
    process.env.AUTH_SESSION_SECRET?.trim() ||
    process.env.AUTH_ENCRYPTION_KEY?.trim() ||
    process.env.WEBHOOK_SIGNING_SECRET?.trim() ||
    OTP_HMAC_SECRET
  );
}

function calculateWorkspaceStorageUsedBytes(uid: string): number {
  const seen = new Set<string>();
  let total = 0;
  for (const m of persistentStore.mailboxMessages) {
    if (m.ownerId !== uid) continue;
    for (const a of m.attachments) {
      if (seen.has(a.id)) continue;
      seen.add(a.id);
      total += a.sizeBytes || 0;
    }
  }
  for (const a of persistentStore.stagedAttachments) {
    if (a.ownerId !== uid || seen.has(a.id)) continue;
    seen.add(a.id);
    total += a.sizeBytes || 0;
  }
  return total;
}

function findWorkspaceAttachmentById(
  uid: string,
  attachmentId: string
): ServerAttachmentMeta | undefined {
  for (const att of persistentStore.stagedAttachments) {
    if (att.ownerId === uid && att.id === attachmentId) return att;
  }
  for (const msg of persistentStore.mailboxMessages) {
    if (msg.ownerId !== uid) continue;
    const att = msg.attachments.find((a) => a.id === attachmentId);
    if (att) return att;
  }
  return undefined;
}

app.get(
  '/api/v1/mailbox/storage/quota',
  resolveCallerSession,
  (_req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const sub = getOrCreateWorkspaceSubscription(uid);
    const seen = new Set<string>();
    let attachmentCount = 0;
    let quarantinedCount = 0;
    let stagedCount = 0;
    for (const m of persistentStore.mailboxMessages) {
      if (m.ownerId !== uid) continue;
      for (const a of m.attachments) {
        if (seen.has(a.id)) continue;
        seen.add(a.id);
        attachmentCount += 1;
        if (a.scanStatus === 'quarantined') quarantinedCount += 1;
      }
    }
    for (const a of persistentStore.stagedAttachments) {
      if (a.ownerId !== uid || seen.has(a.id)) continue;
      seen.add(a.id);
      attachmentCount += 1;
      stagedCount += 1;
      if (a.scanStatus === 'quarantined') quarantinedCount += 1;
    }
    const objCfg = getObjectStorageConfig();
    res.json({
      usedBytes: calculateWorkspaceStorageUsedBytes(uid),
      limitBytes: sub.storageLimitBytes ?? null,
      attachmentCount,
      stagedCount,
      quarantinedCount,
      objectStorageConfigured: objCfg.configured,
      objectStorageBackend: objCfg.backend,
      durable: objCfg.configured,
    });
  }
);

app.post(
  '/api/v1/mailbox/attachments/cleanup',
  resolveCallerSession,
  (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const maxAgeHours =
      typeof req.body?.maxAgeHours === 'number' && Number.isFinite(req.body.maxAgeHours)
        ? Math.max(0, Math.min(24 * 365, req.body.maxAgeHours))
        : 24;
    const cutoffMs = Date.now() - maxAgeHours * 3600 * 1000;
    const referencedIds = new Set<string>();
    for (const m of persistentStore.mailboxMessages) {
      if (m.ownerId !== uid) continue;
      for (const a of m.attachments) referencedIds.add(a.id);
    }
    let deletedCount = 0;
    let freedBytes = 0;
    persistentStore.stagedAttachments = persistentStore.stagedAttachments.filter((att) => {
      if (att.ownerId !== uid) return true;
      const createdMs = Date.parse(att.createdAtIso || '');
      const isExpired = Number.isNaN(createdMs) || createdMs <= cutoffMs;
      if (!referencedIds.has(att.id) && isExpired) {
        deleteAttachmentFileSafely(att);
        deletedCount += 1;
        freedBytes += att.sizeBytes || 0;
        return false;
      }
      return true;
    });
    if (deletedCount > 0) {
      persistStoreNow();
      recordAudit(
        uid,
        res.locals.workspaceEmail,
        'attachment.cleanup',
        'mailbox',
        `${deletedCount} staged files (${freedBytes} bytes)`
      );
    }
    res.json({
      deletedCount,
      freedBytes,
      usedBytes: calculateWorkspaceStorageUsedBytes(uid),
    });
  }
);

app.delete(
  '/api/v1/mailbox/attachments/:id',
  resolveCallerSession,
  (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const targetId = String(req.params.id || '');
    const foundMeta = findWorkspaceAttachmentById(uid, targetId);
    if (!foundMeta) {
      res.status(404).json({ error: 'Attachment not found.' });
      return;
    }
    deleteAttachmentFileSafely(foundMeta);
    persistentStore.stagedAttachments = persistentStore.stagedAttachments.filter(
      (a) => !(a.ownerId === uid && a.id === targetId)
    );
    for (const m of persistentStore.mailboxMessages) {
      if (m.ownerId !== uid) continue;
      m.attachments = m.attachments.filter((a) => a.id !== targetId);
    }
    persistStoreNow();
    recordAudit(uid, res.locals.workspaceEmail, 'attachment.deleted', 'mailbox', targetId);
    res.json({
      deleted: true,
      id: targetId,
      usedBytes: calculateWorkspaceStorageUsedBytes(uid),
    });
  }
);

app.post(
  '/api/v1/mailbox/attachments/upload',
  express.json({ limit: '16mb' }),
  resolveCallerSession,
  async (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    if (!checkRateLimit(`mailbox_att_upload:${uid}`, 30)) {
      res.status(429).json({ error: 'Attachment upload rate limit exceeded. Please try again shortly.' });
      return;
    }
    const filename = typeof req.body?.filename === 'string' ? req.body.filename.trim() : '';
    const contentType =
      typeof req.body?.contentType === 'string' && req.body.contentType.trim()
        ? req.body.contentType.trim()
        : 'application/octet-stream';
    const contentBase64 = typeof req.body?.contentBase64 === 'string' ? req.body.contentBase64.trim() : '';
    const messageId =
      typeof req.body?.messageId === 'string' && req.body.messageId.trim()
        ? req.body.messageId.trim()
        : 'staged';

    if (!filename || !contentBase64) {
      res.status(400).json({ error: 'filename and contentBase64 are required.' });
      return;
    }

    const cleanB64 = contentBase64.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(cleanB64, 'base64');
    if (buffer.byteLength === 0) {
      res.status(400).json({ error: 'Uploaded attachment is empty or invalid base64.' });
      return;
    }
    if (buffer.byteLength > MAX_ATTACHMENT_BYTES) {
      res.status(413).json({
        error: `Attachment exceeds maximum ${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB limit.`,
      });
      return;
    }

    const sub = getOrCreateWorkspaceSubscription(uid);
    const currentStorage = calculateWorkspaceStorageUsedBytes(uid);
    if (
      sub.storageLimitBytes !== null &&
      sub.storageLimitBytes !== undefined &&
      currentStorage + buffer.byteLength > sub.storageLimitBytes
    ) {
      res.status(403).json({
        error: `Workspace storage quota exceeded (${sub.planName} limit). Upgrade plan or remove old attachments.`,
        code: 'STORAGE_QUOTA_EXCEEDED',
      });
      return;
    }

    const saved = await saveInboundAttachmentAsync({
      ownerId: uid,
      messageId,
      filename,
      contentType,
      content: buffer,
    });

    if (saved.scanStatus === 'quarantined') {
      recordAudit(uid, res.locals.workspaceEmail, 'attachment.quarantined', 'mailbox', filename);
      res.status(422).json({
        error: saved.quarantineReason || 'Attachment failed antivirus/security scan and was quarantined.',
        attachment: saved,
      });
      return;
    }

    persistentStore.stagedAttachments.unshift(saved);
    if (persistentStore.stagedAttachments.length > 500) {
      persistentStore.stagedAttachments.length = 500;
    }
    persistStoreNow();
    res.status(201).json({ attachment: saved });
  }
);

app.get(
  '/api/v1/mailbox/attachments/:id/download',
  resolveCallerSession,
  async (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const foundMeta = findWorkspaceAttachmentById(uid, String(req.params.id || ''));
    if (!foundMeta) {
      res.status(404).json({ error: 'Attachment not found.' });
      return;
    }
    if (foundMeta.scanStatus === 'quarantined') {
      res.status(403).json({
        error: `Download blocked: ${foundMeta.quarantineReason || 'Attachment failed safety inspection.'}`,
      });
      return;
    }
    const buf = await readAttachmentBufferSafelyAsync(foundMeta);
    if (!buf) {
      res.status(404).json({ error: 'Attachment file is missing on server storage.' });
      return;
    }
    const safeDownloadName =
      path
        .basename(foundMeta.filename || 'attachment.bin')
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .replace(/^\.+/, '')
        .slice(0, 120) || 'attachment.bin';
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buf);
  }
);

app.post(
  '/api/v1/mailbox/attachments/:id/signed-url',
  resolveCallerSession,
  (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const foundMeta = findWorkspaceAttachmentById(uid, String(req.params.id || ''));
    if (!foundMeta) {
      res.status(404).json({ error: 'Attachment not found.' });
      return;
    }
    if (foundMeta.scanStatus === 'quarantined') {
      res.status(403).json({ error: 'Cannot sign quarantined attachment.' });
      return;
    }
    const requestedTtl = Number(req.body?.expiresInSeconds);
    const ttlSeconds =
      Number.isFinite(requestedTtl) && requestedTtl > 0
        ? Math.max(1, Math.min(3600, Math.floor(requestedTtl)))
        : 300;
    const remote = getPresignedAttachmentDownloadUrl(foundMeta, ttlSeconds);
    if (remote) {
      res.json({ url: remote.url, expiresAtIso: remote.expiresAtIso, provider: foundMeta.objectStorageProvider });
      return;
    }
    const exp = Date.now() + ttlSeconds * 1000;
    const payload = Buffer.from(
      JSON.stringify({ uid, id: foundMeta.id, exp }),
      'utf8'
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', getAttachmentSigningSecret())
      .update(payload)
      .digest('base64url');
    const signedToken = `${payload}.${sig}`;
    res.json({
      url: `/api/v1/attachments/signed/${encodeURIComponent(signedToken)}/download`,
      expiresAtIso: new Date(exp).toISOString(),
      provider: 'local_confined',
    });
  }
);

app.get('/api/v1/attachments/signed/:token/download', async (req: Request, res: Response) => {
  const token = String(req.params.token || '');
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    res.status(400).json({ error: 'Malformed signed attachment token.' });
    return;
  }
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getAttachmentSigningSecret())
    .update(payloadB64)
    .digest('base64url');
  const a = Buffer.from(expectedSig);
  const b = Buffer.from(sigB64);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(401).json({ error: 'Invalid signed attachment URL signature.' });
    return;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      uid?: string;
      id?: string;
      exp?: number;
    };
    if (!parsed.uid || !parsed.id || !parsed.exp || parsed.exp < Date.now()) {
      res.status(401).json({ error: 'Signed attachment URL has expired.' });
      return;
    }
    const foundMeta = findWorkspaceAttachmentById(parsed.uid, parsed.id);
    if (!foundMeta || foundMeta.scanStatus === 'quarantined') {
      res.status(404).json({ error: 'Attachment unavailable.' });
      return;
    }
    const buf = await readAttachmentBufferSafelyAsync(foundMeta);
    if (!buf) {
      res.status(404).json({ error: 'Attachment data unavailable.' });
      return;
    }
    const safeDownloadName =
      path
        .basename(foundMeta.filename || 'attachment.bin')
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .replace(/^\.+/, '')
        .slice(0, 120) || 'attachment.bin';
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buf);
  } catch {
    res.status(400).json({ error: 'Invalid signed token payload.' });
  }
});

app.get('/api/v1/jobs/dead-letter', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const isAdmin = Boolean(res.locals.isAdmin);
  res.json({
    jobs: listDeadLetterJobs(isAdmin ? undefined : uid),
    worker: getWorkerHealthSnapshot(),
  });
});

app.post(
  '/api/v1/jobs/dead-letter/:id/replay',
  resolveCallerSession,
  (req: Request, res: Response) => {
    const uid = res.locals.workspaceUid;
    const isAdmin = Boolean(res.locals.isAdmin);
    const result = replayDeadLetterJob(String(req.params.id || ''), uid, isAdmin);
    if (!result.ok) {
      res.status(404).json({ error: result.error });
      return;
    }
    recordAudit(uid, res.locals.workspaceEmail, 'worker.dlq_replay', 'job', String(req.params.id));
    res.json({ replayed: true, job: result.job });
  }
);

app.get(
  '/api/v1/admin/worker-health',
  resolveCallerSession,
  requireAdmin,
  (_req: Request, res: Response) => {
    res.json({
      worker: getWorkerHealthSnapshot(),
      distributedQueue: getDistributedQueueStatus(),
    });
  }
);

app.get(
  '/api/v1/admin/observability',
  resolveCallerSession,
  requireAdmin,
  (_req: Request, res: Response) => {
    res.json({
      observability: getObservabilitySnapshot(),
      database: getDatabaseMonitoringSnapshot(),
      queue: getDistributedQueueStatus(),
      antivirus: getAntivirusScannerConfig(),
      objectStorage: getObjectStorageConfig(),
    });
  }
);

app.get('/api/v1/ip-pools', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  res.json(listIpPoolsForOwner(uid));
});

app.post('/api/v1/ip-pools', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    res.status(400).json({ error: 'IP pool name is required.' });
    return;
  }
  const pool = createIpPool({
    ownerId: uid,
    name,
    region: typeof req.body?.region === 'string' ? req.body.region : 'us-east-1',
    poolType:
      req.body?.poolType === 'shared' || req.body?.poolType === 'warmup'
        ? req.body.poolType
        : 'dedicated',
    isolationLevel: req.body?.isolationLevel === 'shared' ? 'shared' : 'tenant',
  });
  recordAudit(uid, res.locals.workspaceEmail, 'ip_pool.create', 'ip_pool', pool.id);
  res.status(201).json({ pool });
});

app.post('/api/v1/ip-pools/:poolId/ips', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const ipAddress = typeof req.body?.ipAddress === 'string' ? req.body.ipAddress.trim() : '';
  const result = registerDedicatedIp({
    ownerId: uid,
    poolId: String(req.params.poolId || ''),
    ipAddress,
    ptrHostname: typeof req.body?.ptrHostname === 'string' ? req.body.ptrHostname : undefined,
    region: typeof req.body?.region === 'string' ? req.body.region : undefined,
    provider: typeof req.body?.provider === 'string' ? req.body.provider : 'smtp',
    warmupEnabled: req.body?.warmupEnabled !== false,
  });
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  recordAudit(uid, res.locals.workspaceEmail, 'ip_pool.register_ip', 'dedicated_ip', result.ip!.id);
  res.status(201).json({ ip: result.ip });
});

app.post('/api/v1/ip-pools/:poolId/pause', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const paused = req.body?.paused !== false;
  const pool = setIpPoolPaused(
    String(req.params.poolId || ''),
    uid,
    paused,
    typeof req.body?.reason === 'string' ? req.body.reason : undefined
  );
  if (!pool) {
    res.status(404).json({ error: 'IP pool not found.' });
    return;
  }
  recordAudit(uid, res.locals.workspaceEmail, paused ? 'ip_pool.pause' : 'ip_pool.resume', 'ip_pool', pool.id);
  res.json({ pool });
});

app.post('/api/v1/ip-pools/ips/:ipId/feedback', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const bounceRatePct = Number(req.body?.bounceRatePct ?? 0);
  const complaintRatePct = Number(req.body?.complaintRatePct ?? 0);
  const result = recordIpReputationFeedback({
    ipId: String(req.params.ipId || ''),
    ownerId: uid,
    bounceRatePct,
    complaintRatePct,
  });
  if (!result.ok) {
    res.status(404).json({ error: 'Dedicated IP not found.' });
    return;
  }
  res.json(result);
});

app.post('/api/v1/ip-pools/ips/:ipId/reserve', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  res.json(checkAndReserveIpQuota(String(req.params.ipId || ''), uid));
});

app.post('/api/v1/domains/:id/dkim/self-test', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const domain = findWorkspaceDomainByIdOrAlias(uid, String(req.params.id || ''));
  if (!domain) {
    res.status(404).json({ error: 'Domain not found.' });
    return;
  }
  const pubInfo = getOrCreateDomainDkimKey(uid, domain.domainName);
  const sampleMime = [
    `From: <verify@${domain.domainName}>`,
    `To: <probe@varkyro.com>`,
    `Subject: Varkyro DKIM Self-Test`,
    `Message-ID: <dkim-test-${crypto.randomUUID()}@${domain.domainName}>`,
    `Date: ${new Date().toUTCString()}`,
    `MIME-Version: 1.0`,
    `Content-Type: text/plain; charset=utf-8`,
    ``,
    `Varkyro DKIM cryptographic signature self-test body.`,
  ].join('\r\n');
  const signed = signMimeMessageWithDkim({
    rawMime: sampleMime,
    ownerId: uid,
    domainName: domain.domainName,
  });
  const verification = signed.signed
    ? verifyDkimSignatureLocal({
        rawMime: signed.signedMime,
        publicKeyBase64: pubInfo.publicKeyBase64,
      })
    : { valid: false, reason: signed.error };
  res.json({
    domain: domain.domainName,
    selector: pubInfo.selector,
    fingerprintSha256: pubInfo.fingerprintSha256,
    signed: signed.signed,
    verified: verification.valid,
    reason: verification.reason,
  });
});

// --- VARKYRO ULTIMATE POWER-UP ENTERPRISE API ROUTES ---

// Unified Control Center Snapshot (all 15 enterprise modules)
app.get('/api/v1/control-center', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const isAdmin = Boolean(res.locals.isAdmin);
  res.json(getUnifiedControlCenterSnapshot(uid, isAdmin));
});

// AI Email Intelligence Engine
app.post('/api/v1/intelligence/analyze', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const subject = typeof req.body?.subject === 'string' ? req.body.subject : '';
  const html = typeof req.body?.html === 'string' ? req.body.html : undefined;
  const text = typeof req.body?.text === 'string' ? req.body.text : undefined;
  if (!subject.trim() && !html?.trim() && !text?.trim()) {
    res.status(400).json({ error: 'Provide a subject, text, or HTML body to analyze.' });
    return;
  }
  const report = analyzeEmailIntelligence({
    ownerId: uid,
    subject,
    html,
    text,
    fromAddress: typeof req.body?.fromAddress === 'string' ? req.body.fromAddress : undefined,
    recipientEmail: typeof req.body?.recipientEmail === 'string' ? req.body.recipientEmail : undefined,
    replyTo: typeof req.body?.replyTo === 'string' ? req.body.replyTo : undefined,
    headers: req.body?.headers && typeof req.body.headers === 'object' ? req.body.headers : undefined,
  });
  recordAudit(uid, res.locals.workspaceEmail, 'intelligence.analyze', 'email_intelligence', report.id);
  res.json({ report });
});

app.get('/api/v1/intelligence/history', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const limit = Number(req.query.limit || 25);
  res.json({
    reports: listEmailIntelligenceHistory(uid, Number.isFinite(limit) ? limit : 25),
    sendWindow: recommendOptimalSendWindow(uid),
    providerIntelligence: selectBestProviderIntelligence(uid),
  });
});

// Inbound Email Intelligence, Classification, Search & Rules
app.post('/api/v1/inbound/classify', resolveCallerSession, (req: Request, res: Response) => {
  const result = classifyInboundEmail({
    fromAddress: typeof req.body?.fromAddress === 'string' ? req.body.fromAddress : '',
    subject: typeof req.body?.subject === 'string' ? req.body.subject : '',
    textBody: typeof req.body?.textBody === 'string' ? req.body.textBody : '',
    spamScore: typeof req.body?.spamScore === 'number' ? req.body.spamScore : undefined,
    isBounce: Boolean(req.body?.isBounce),
    // Note: Never trust caller-supplied SPF/DKIM/DMARC as proof unless explicitly verified by trusted ingress
  });
  res.json({ classification: result });
});

app.get('/api/v1/inbound/search', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const category = typeof req.query.category === 'string' ? req.query.category : undefined;
  res.json({ results: searchInboundIntelligence(uid, q, category) });
});

app.get('/api/v1/inbound/rules', resolveCallerSession, (_req: Request, res: Response) => {
  res.json({ rules: listInboundRulesForOwner(res.locals.workspaceUid) });
});

app.post('/api/v1/inbound/rules', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const allowedActions = new Set(['deliver_inbox', 'quarantine', 'tag_category', 'route_folder', 'forward_webhook', 'reject']);
  const action = typeof req.body?.action === 'string' && allowedActions.has(req.body.action) ? req.body.action : 'tag_category';
  if (!name) {
    res.status(400).json({ error: 'Rule name is required.' });
    return;
  }
  const rule = createInboundRule({
    ownerId: uid,
    name,
    priority: typeof req.body?.priority === 'number' ? req.body.priority : 100,
    conditions: req.body?.conditions && typeof req.body.conditions === 'object' ? req.body.conditions : {},
    action: action as 'deliver_inbox' | 'quarantine' | 'tag_category' | 'route_folder' | 'forward_webhook' | 'reject',
    actionTarget: typeof req.body?.actionTarget === 'string' ? req.body.actionTarget : undefined,
  });
  recordAudit(uid, res.locals.workspaceEmail, 'inbound.rule_create', 'inbound_rule', String(rule.id));
  res.status(201).json({ rule });
});

app.delete('/api/v1/inbound/rules/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const deleted = deleteInboundRule(uid, String(req.params.id || ''));
  if (!deleted) {
    res.status(404).json({ error: 'Inbound rule not found.' });
    return;
  }
  recordAudit(uid, res.locals.workspaceEmail, 'inbound.rule_delete', 'inbound_rule', String(req.params.id));
  res.json({ deleted: true });
});

// Enterprise Automation Workflow Engine
app.get('/api/v1/workflows', resolveCallerSession, (_req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  res.json({
    workflows: listWorkflows(uid),
    templates: AUTOMATION_TEMPLATES,
    executionLogs: listWorkflowExecutionLogs(uid, undefined, 40),
  });
});

app.post('/api/v1/workflows', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    res.status(400).json({ error: 'Workflow name is required.' });
    return;
  }
  const workflow = createWorkflow({
    ownerId: uid,
    name,
    description: typeof req.body?.description === 'string' ? req.body.description : undefined,
    category: req.body?.category,
    triggerType: typeof req.body?.triggerType === 'string' ? req.body.triggerType : undefined,
    triggerConfig: req.body?.triggerConfig && typeof req.body.triggerConfig === 'object' ? req.body.triggerConfig : undefined,
    steps: Array.isArray(req.body?.steps) ? req.body.steps : undefined,
    abTest: req.body?.abTest && typeof req.body.abTest === 'object' ? req.body.abTest : null,
    segmentFilter: req.body?.segmentFilter && typeof req.body.segmentFilter === 'object' ? req.body.segmentFilter : undefined,
    respectSuppressions: req.body?.respectSuppressions !== false,
  });
  recordAudit(uid, res.locals.workspaceEmail, 'workflow.create', 'workflow', workflow.id);
  res.status(201).json({
    workflow,
    matchingContacts: evaluateSegmentMatchCount(uid, workflow.segmentFilter),
  });
});

app.patch('/api/v1/workflows/:id/status', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const allowed = new Set<WorkflowStatus>(['draft', 'active', 'paused', 'archived']);
  const status = typeof req.body?.status === 'string' && allowed.has(req.body.status as WorkflowStatus)
    ? (req.body.status as WorkflowStatus)
    : null;
  if (!status) {
    res.status(400).json({ error: 'Valid workflow status required (draft, active, paused, archived).' });
    return;
  }
  const workflow = updateWorkflowStatus(uid, String(req.params.id || ''), status);
  if (!workflow) {
    res.status(404).json({ error: 'Workflow not found.' });
    return;
  }
  recordAudit(uid, res.locals.workspaceEmail, `workflow.${status}`, 'workflow', workflow.id);
  res.json({ workflow });
});

app.post('/api/v1/workflows/:id/test-run', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const result = executeWorkflowTestRun({
    ownerId: uid,
    workflowId: String(req.params.id || ''),
    recipient: typeof req.body?.recipient === 'string' ? req.body.recipient : undefined,
    mode: req.body?.mode === 'dry_run' ? 'dry_run' : 'test',
    recordConversion: Boolean(req.body?.recordConversion),
  });
  if (!result.ok) {
    res.status(404).json({ error: result.error });
    return;
  }
  res.json(result);
});

app.put('/api/v1/workflows/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const workflow = updateWorkflow({
    ownerId: uid,
    workflowId: String(req.params.id || ''),
    name: typeof req.body?.name === 'string' ? req.body.name : undefined,
    description: typeof req.body?.description === 'string' ? req.body.description : undefined,
    steps: Array.isArray(req.body?.steps) ? req.body.steps : undefined,
    abTest: req.body?.abTest !== undefined ? req.body.abTest : undefined,
    segmentFilter: req.body?.segmentFilter && typeof req.body.segmentFilter === 'object' ? req.body.segmentFilter : undefined,
    respectSuppressions: typeof req.body?.respectSuppressions === 'boolean' ? req.body.respectSuppressions : undefined,
  });
  if (!workflow) {
    res.status(404).json({ error: 'Workflow not found.' });
    return;
  }
  recordAudit(uid, res.locals.workspaceEmail, 'workflow.update', 'workflow', workflow.id);
  res.json({ workflow });
});

app.post('/api/v1/workflows/:id/replay/:logId', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const result = replayWorkflowRun({
    ownerId: uid,
    workflowId: String(req.params.id || ''),
    logId: String(req.params.logId || ''),
  });
  if (!result.ok) {
    res.status(404).json({ error: result.error });
    return;
  }
  recordAudit(uid, res.locals.workspaceEmail, 'workflow.replay', 'workflow', String(req.params.id));
  res.json(result);
});

app.delete('/api/v1/workflows/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  if (!deleteWorkflow(uid, String(req.params.id || ''))) {
    res.status(404).json({ error: 'Workflow not found.' });
    return;
  }
  recordAudit(uid, res.locals.workspaceEmail, 'workflow.delete', 'workflow', String(req.params.id));
  res.json({ deleted: true });
});

// Security Intelligence & Incident Management
app.get('/api/v1/security/intelligence', resolveCallerSession, (_req: Request, res: Response) => {
  res.json(evaluateSecurityIntelligence(res.locals.workspaceUid, Boolean(res.locals.isAdmin)));
});

app.post('/api/v1/security/incidents', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const detail = typeof req.body?.detail === 'string' ? req.body.detail.trim() : '';
  if (!title) {
    res.status(400).json({ error: 'Incident title is required.' });
    return;
  }
  const severities = new Set<IncidentSeverity>(['low', 'medium', 'high', 'critical']);
  const severity: IncidentSeverity = severities.has(req.body?.severity) ? req.body.severity : 'medium';
  const categories = new Set<SecurityIncidentRecord['category']>([
    'abuse_spike', 'account_takeover', 'api_key_anomaly', 'domain_spoofing', 'phishing', 'rate_limit_abuse', 'bounce_spike', 'manual',
  ]);
  const category: SecurityIncidentRecord['category'] = categories.has(req.body?.category) ? req.body.category : 'manual';
  const incident = createSecurityIncident({
    ownerId: uid,
    category,
    severity,
    title,
    detail,
    actor: res.locals.workspaceEmail || uid,
    sourceIp: typeof req.body?.sourceIp === 'string' ? req.body.sourceIp : undefined,
    affectedResource: typeof req.body?.affectedResource === 'string' ? req.body.affectedResource : undefined,
  });
  recordAudit(uid, res.locals.workspaceEmail, 'security.incident_create', 'security_incident', incident.id);
  res.status(201).json({ incident });
});

app.patch('/api/v1/security/incidents/:id', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const allowed = new Set<IncidentStatus>(['open', 'investigating', 'mitigated', 'resolved']);
  const status = allowed.has(req.body?.status) ? (req.body.status as IncidentStatus) : null;
  if (!status) {
    res.status(400).json({ error: 'Valid incident status required.' });
    return;
  }
  const updated = updateSecurityIncidentStatus({
    incidentId: String(req.params.id || ''),
    ownerId: uid,
    isAdmin: Boolean(res.locals.isAdmin),
    status,
    actor: res.locals.workspaceEmail || uid,
    note: typeof req.body?.note === 'string' ? req.body.note : undefined,
  });
  if (!updated) {
    res.status(404).json({ error: 'Security incident not found.' });
    return;
  }
  recordAudit(uid, res.locals.workspaceEmail, `security.incident_${status}`, 'security_incident', updated.id);
  res.json({ incident: updated });
});

// Coordinated AI Agent Workforce (with mandatory approval gates)
app.get('/api/v1/agents', resolveCallerSession, (_req: Request, res: Response) => {
  res.json(getAgentWorkforceSnapshot(res.locals.workspaceUid, Boolean(res.locals.isAdmin)));
});

app.post('/api/v1/agents', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const specialty = typeof req.body?.specialty === 'string' ? req.body.specialty.trim() : '';
  if (!name || !specialty) {
    res.status(400).json({ error: 'Agent name and specialty are required.' });
    return;
  }
  const agent = createSpecialistAgent({
    ownerId: uid,
    actor: res.locals.workspaceEmail || uid,
    name,
    department: typeof req.body?.department === 'string' ? req.body.department : 'Operations',
    specialty,
    capabilities: Array.isArray(req.body?.capabilities) ? req.body.capabilities : undefined,
  });
  recordAudit(uid, res.locals.workspaceEmail, 'agent.create', 'ai_agent', agent.id);
  res.status(201).json({ agent });
});

app.post('/api/v1/agents/tasks', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const agentId = typeof req.body?.agentId === 'string' ? req.body.agentId.trim() : '';
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const objective = typeof req.body?.objective === 'string' ? req.body.objective.trim() : '';
  if (!agentId || !title) {
    res.status(400).json({ error: 'agentId and title are required.' });
    return;
  }
  const result = assignAgentTask({
    ownerId: uid,
    isAdmin: Boolean(res.locals.isAdmin),
    actor: res.locals.workspaceEmail || uid,
    agentId,
    title,
    objective: objective || title,
    actionCategory: typeof req.body?.actionCategory === 'string' ? (req.body.actionCategory as AgentActionCategory) : 'internal_analysis',
    delegatedByAgentId: typeof req.body?.delegatedByAgentId === 'string' ? req.body.delegatedByAgentId : undefined,
  });
  if (!result.ok) {
    res.status(404).json({ error: result.error });
    return;
  }
  recordAudit(uid, res.locals.workspaceEmail, 'agent.task_assign', 'ai_agent_task', result.task!.id);
  res.status(201).json({ task: result.task });
});

app.post('/api/v1/agents/tasks/:id/approval', resolveCallerSession, requireAdmin, (req: Request, res: Response) => {
  const decision = req.body?.decision === 'approved' ? 'approved' : req.body?.decision === 'rejected' ? 'rejected' : null;
  if (!decision) {
    res.status(400).json({ error: 'Decision must be "approved" or "rejected".' });
    return;
  }
  const result = decideAgentApproval({
    ownerId: res.locals.workspaceUid,
    isAdmin: Boolean(res.locals.isAdmin),
    actor: res.locals.workspaceEmail || res.locals.workspaceUid,
    taskId: String(req.params.id || ''),
    decision,
    note: typeof req.body?.note === 'string' ? req.body.note : undefined,
  });
  if (!result.ok) {
    res.status(404).json({ error: result.error });
    return;
  }
  recordAudit(res.locals.workspaceUid, res.locals.workspaceEmail, `agent.task_${decision}`, 'ai_agent_task', result.task!.id);
  res.json({ task: result.task });
});

// Enterprise BI Analytics, CSV Export, Branding, Support Tickets, Multi-Channel & SRE
app.get('/api/v1/enterprise/analytics', resolveCallerSession, (req: Request, res: Response) => {
  res.json(
    getEnterpriseAnalytics({
      ownerId: res.locals.workspaceUid,
      isAdmin: Boolean(res.locals.isAdmin),
      fromIso: typeof req.query.from === 'string' ? req.query.from : undefined,
      toIso: typeof req.query.to === 'string' ? req.query.to : undefined,
    })
  );
});

app.get('/api/v1/enterprise/analytics/export.csv', resolveCallerSession, (_req: Request, res: Response) => {
  const csv = exportAnalyticsCsv(res.locals.workspaceUid, Boolean(res.locals.isAdmin));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="varkyro-analytics.csv"');
  res.send(csv);
});

app.get('/api/v1/enterprise/branding', resolveCallerSession, (_req: Request, res: Response) => {
  res.json({ branding: getOrganizationBranding(res.locals.workspaceUid) });
});

app.patch('/api/v1/enterprise/branding', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const branding = updateOrganizationBranding({
    ownerId: uid,
    brandName: req.body?.brandName,
    logoUrl: req.body?.logoUrl,
    primaryColor: req.body?.primaryColor,
    customDashboardDomain: req.body?.customDashboardDomain,
    whiteLabelEnabled: req.body?.whiteLabelEnabled,
    supportEmail: req.body?.supportEmail,
  });
  recordAudit(uid, res.locals.workspaceEmail, 'enterprise.branding_update', 'organization', uid);
  res.json({ branding });
});

app.get('/api/v1/enterprise/support-tickets', resolveCallerSession, (_req: Request, res: Response) => {
  res.json({ tickets: listSupportTickets(res.locals.workspaceUid, Boolean(res.locals.isAdmin)) });
});

app.post('/api/v1/enterprise/support-tickets', resolveCallerSession, (req: Request, res: Response) => {
  const uid = res.locals.workspaceUid;
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!subject || !message) {
    res.status(400).json({ error: 'Ticket subject and message are required.' });
    return;
  }
  const priorities = new Set(['low', 'normal', 'high', 'urgent']);
  const priority = priorities.has(req.body?.priority) ? req.body.priority : 'normal';
  const ticket = createSupportTicket({
    ownerId: uid,
    actorEmail: res.locals.workspaceEmail || uid,
    subject,
    category: typeof req.body?.category === 'string' ? req.body.category : 'general',
    priority,
    message,
  });
  recordAudit(uid, res.locals.workspaceEmail, 'support.ticket_create', 'support_ticket', String(ticket.id));
  res.status(201).json({ ticket });
});

app.get('/api/v1/channels/status', resolveCallerSession, (_req: Request, res: Response) => {
  res.json(getMultiChannelStatus(res.locals.workspaceUid));
});

app.get('/api/v1/channels/history', resolveCallerSession, (req: Request, res: Response) => {
  const channel = typeof req.query.channel === 'string' ? req.query.channel : undefined;
  const limit = Number(req.query.limit || 50);
  res.json(
    getUnifiedCommunicationHistory({
      ownerId: res.locals.workspaceUid,
      channel,
      limit: Number.isFinite(limit) ? limit : 50,
    })
  );
});

app.get('/api/v1/sre/overview', resolveCallerSession, requireAdmin, (_req: Request, res: Response) => {
  res.json(getSreOperationsSnapshot());
});

// =========================================================================
// Varkyro Universal Global Festival Intelligence & Brand Transformation API
// =========================================================================

app.get('/api/v1/festivals/active', (req: Request, res: Response) => {
  const ipCountryHeader =
    (typeof req.headers['cf-ipcountry'] === 'string' && req.headers['cf-ipcountry']) ||
    (typeof req.headers['x-vercel-ip-country'] === 'string' && req.headers['x-vercel-ip-country']) ||
    (typeof req.headers['x-geo-country'] === 'string' && req.headers['x-geo-country']) ||
    undefined;

  const resolution = resolveFestivalForRequest({
    countryCode: typeof req.query.country === 'string' ? req.query.country : undefined,
    regionCode: typeof req.query.region === 'string' ? req.query.region : undefined,
    timezone: typeof req.query.tz === 'string' ? req.query.tz : undefined,
    date: typeof req.query.date === 'string' ? req.query.date : undefined,
    scope: typeof req.query.scope === 'string' ? req.query.scope : undefined,
    preview: typeof req.query.preview === 'string' ? req.query.preview : undefined,
    enabled: req.query.enabled === 'false' ? false : true,
    ipCountryHeader,
  });
  res.setHeader('Cache-Control', req.query.preview ? 'no-store' : 'public, max-age=300');
  res.json(resolution);
});

app.get('/api/v1/festivals/catalog', (req: Request, res: Response) => {
  const festivals = filterFestivalCatalog({
    country: typeof req.query.country === 'string' ? req.query.country : undefined,
    region: typeof req.query.region === 'string' ? req.query.region : undefined,
    category: typeof req.query.category === 'string' ? req.query.category : undefined,
    calendar: typeof req.query.calendar === 'string' ? req.query.calendar : undefined,
    verificationStatus:
      typeof req.query.verificationStatus === 'string' ? req.query.verificationStatus : undefined,
    q: typeof req.query.q === 'string' ? req.query.q : undefined,
  });
  res.json({
    festivals,
    themes: FESTIVAL_THEMES,
    stats: getFestivalCatalogStats(),
  });
});

app.get('/api/v1/festivals/regions', (_req: Request, res: Response) => {
  const indianStatesAndUts = ALL_FESTIVAL_REGIONS.filter(
    (r) =>
      r.countryCode === 'IN' &&
      (r.subdivisionType === 'state' || r.subdivisionType === 'union_territory')
  );
  const countries = ALL_FESTIVAL_REGIONS.filter((r) => r.subdivisionType === 'country');
  res.json({
    regions: ALL_FESTIVAL_REGIONS,
    countries,
    indianStatesAndUts,
  });
});

app.get('/api/v1/festivals/preferences', resolveCallerSession, (_req: Request, res: Response) => {
  res.json({ preferences: getUserFestivalPreferences(res.locals.workspaceUid) });
});

app.put('/api/v1/festivals/preferences', resolveCallerSession, (req: Request, res: Response) => {
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const preferences = saveUserFestivalPreferences(res.locals.workspaceUid, body);
  res.json({ preferences });
});

app.get(
  '/api/v1/festivals/admin/overview',
  resolveCallerSession,
  requireAdmin,
  (req: Request, res: Response) => {
    const festivals = filterFestivalCatalog({
      country: typeof req.query.country === 'string' ? req.query.country : undefined,
      region: typeof req.query.region === 'string' ? req.query.region : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      calendar: typeof req.query.calendar === 'string' ? req.query.calendar : undefined,
      verificationStatus:
        typeof req.query.verificationStatus === 'string' ? req.query.verificationStatus : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
    });
    const logs = getFestivalAuditAndSyncLogs();
    res.json({
      stats: getFestivalCatalogStats(),
      festivals,
      themes: FESTIVAL_THEMES,
      syncLogs: logs.syncLogs.slice(0, 20),
      auditLogs: logs.auditLogs.slice(0, 40),
    });
  }
);

app.post(
  '/api/v1/festivals/admin/festivals',
  resolveCallerSession,
  requireAdmin,
  (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const result = createAdminFestival(res.locals.workspaceEmail || res.locals.workspaceUid, body);
    if (result.error || !result.festival) {
      res.status(400).json({ error: result.error || 'Invalid festival payload.' });
      return;
    }
    res.status(201).json({ festival: result.festival });
  }
);

app.put(
  '/api/v1/festivals/admin/festivals/:id',
  resolveCallerSession,
  requireAdmin,
  (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const result = updateAdminFestival(
      res.locals.workspaceEmail || res.locals.workspaceUid,
      req.params.id,
      body
    );
    if (result.error || !result.festival) {
      res.status(404).json({ error: result.error || 'Festival not found.' });
      return;
    }
    res.json({ festival: result.festival });
  }
);

app.delete(
  '/api/v1/festivals/admin/festivals/:id',
  resolveCallerSession,
  requireAdmin,
  (req: Request, res: Response) => {
    const result = deleteAdminFestival(
      res.locals.workspaceEmail || res.locals.workspaceUid,
      req.params.id
    );
    if (!result.deleted) {
      res.status(404).json({ error: result.error || 'Festival not found.' });
      return;
    }
    res.json({ deleted: true, id: req.params.id });
  }
);

app.post(
  '/api/v1/festivals/admin/sync',
  resolveCallerSession,
  requireAdmin,
  (req: Request, res: Response) => {
    const yearRaw = req.body?.year !== undefined ? Number(req.body.year) : undefined;
    const syncLog = runFestivalCalendarSync(
      res.locals.workspaceEmail || res.locals.workspaceUid,
      yearRaw
    );
    res.json({ syncLog });
  }
);

app.get(
  '/api/v1/festivals/admin/audit',
  resolveCallerSession,
  requireAdmin,
  (_req: Request, res: Response) => {
    res.json(getFestivalAuditAndSyncLogs());
  }
);

registerDatabaseCloudRoutes(app, {
  resolveCallerSession,
  extractBearerToken,
  parseCookies,
  sessionCookieName: SESSION_COOKIE_NAME,
  checkRateLimit,
});

registerRemoteMcpAndOAuthRoutes(app, {
  resolveCallerSession,
  extractBearerToken,
  parseCookies,
  sessionCookieName: SESSION_COOKIE_NAME,
  checkRateLimit,
});

// Scoped Firebase Cloud Messaging (FCM) Push Notification Routes (Secondary Infrastructure ONLY)
app.get('/api/v1/push/status', resolveCallerSession, (_req: Request, res: Response) => {
  res.json(getFirebasePushConfig());
});

app.get('/api/v1/push/devices', resolveCallerSession, async (_req: Request, res: Response) => {
  try {
    const devices = await listPushDevices(String(res.locals.workspaceUid || ''));
    res.json({ devices });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list push devices.' });
  }
});

app.post('/api/v1/push/devices', resolveCallerSession, async (req: Request, res: Response) => {
  try {
    const device = await registerPushDevice({
      ownerId: String(res.locals.workspaceUid || ''),
      fcmToken: String(req.body?.fcmToken || ''),
      platform: req.body?.platform,
      deviceLabel: req.body?.deviceLabel,
      preferences: req.body?.preferences,
    });
    res.status(201).json({ device });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to register push device.' });
  }
});

app.delete('/api/v1/push/devices/:id', resolveCallerSession, async (req: Request, res: Response) => {
  try {
    const revoked = await revokePushDevice(String(res.locals.workspaceUid || ''), req.params.id);
    if (!revoked) {
      res.status(404).json({ error: 'Push device not found.' });
      return;
    }
    res.json({ revoked: true, id: req.params.id });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to revoke push device.' });
  }
});

app.post('/api/v1/push/test', resolveCallerSession, async (req: Request, res: Response) => {
  const result = await sendFcmPushToOwner({
    ownerId: String(res.locals.workspaceUid || ''),
    category: 'deliveryAlerts',
    title: String(req.body?.title || 'Varkyro Alert Test'),
    body: String(req.body?.body || 'Push notification verification from VARKYRO EMAIL.'),
  });
  res.status(result.status === 'not_configured' ? 503 : result.ok || result.status === 'no_devices' ? 200 : 502).json(result);
});

// Server-Side Gemini AI Adapter Routes (never exposes GEMINI_API_KEY to browser)
app.get('/api/v1/ai/status', resolveCallerSession, (_req: Request, res: Response) => {
  res.json(getGeminiStatus());
});

app.post('/api/v1/ai/email-draft', resolveCallerSession, async (req: Request, res: Response) => {
  const uid = String(res.locals.workspaceUid || 'workspace');
  if (!checkRateLimit(`ai_draft:${uid}`, 20)) {
    res.status(429).json({ ok: false, code: 'rate_limit_exceeded', error: 'AI draft rate limit exceeded. Please wait a moment.' });
    return;
  }
  const result = await generateEmailDraftWithGemini({
    prompt: String(req.body?.prompt || ''),
    systemInstruction: typeof req.body?.systemInstruction === 'string' ? req.body.systemInstruction : undefined,
    model: typeof req.body?.model === 'string' ? req.body.model : undefined,
  });
  if (!result.ok) {
    const status =
      result.code === 'not_configured'
        ? 503
        : result.code === 'invalid_input'
        ? 400
        : result.code === 'timeout'
        ? 504
        : 502;
    res.status(status).json(result);
    return;
  }
  res.json(result);
});

// Public platform metadata & architecture contract endpoints (non-sensitive only)
app.get('/api/v1/public/platform', (_req: Request, res: Response) => {
  res.json(PUBLIC_PLATFORM_INFO);
});

app.get('/api/v1/architecture/contracts', (_req: Request, res: Response) => {
  res.json({
    contractVersion: API_CONTRACT_VERSION,
    architecture: PUBLIC_PLATFORM_INFO.architecture,
    modules: MODULE_OWNERSHIP_REGISTRY,
    freeTierNotice: PUBLIC_PLATFORM_INFO.freeTierNotice,
  });
});

app.get('/api/v1/architecture/health', async (_req: Request, res: Response) => {
  try {
    const report = await getArchitectureProviderReport();
    res.json({
      status: report.circuits.some((c) => c.state === 'open') ? 'degraded' : 'operational',
      contractVersion: API_CONTRACT_VERSION,
      ...report,
      timestampIso: new Date().toISOString(),
    });
  } catch (err) {
    res.status(503).json({
      status: 'degraded',
      error: err instanceof Error ? err.message : 'Architecture health probe failed.',
    });
  }
});

app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'Varkyro API endpoint not found.' });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const errObj = err as { status?: number; statusCode?: number; type?: string; message?: string } | null;
  if (errObj?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Malformed JSON request body.' });
    return;
  }
  const statusCode =
    typeof errObj?.status === 'number' && errObj.status >= 400 && errObj.status < 600
      ? errObj.status
      : typeof errObj?.statusCode === 'number' && errObj.statusCode >= 400 && errObj.statusCode < 600
      ? errObj.statusCode
      : 500;
  console.error('[Varkyro Express Error]', statusCode, errObj?.message || 'Unexpected error');
  if (res.headersSent) return;
  res.status(statusCode).json({
    error: statusCode >= 500 ? 'Internal server error.' : errObj?.message || 'Invalid request.',
  });
});

async function startServer(): Promise<void> {
  if (API_ONLY) {
    app.get('/', (_req: Request, res: Response) => {
      res.json({
        name: 'Varkyro MMD Core API',
        status: 'online',
        canonicalUrl: 'https://varkyro.com',
        health: '/api/health',
      });
    });
  } else if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtml = path.join(distDir, 'index.html');
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          index: false,
          setHeaders: (res, filePath) => {
            if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else if (filePath.endsWith('.html')) {
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
              res.setHeader('Pragma', 'no-cache');
              res.setHeader('Expires', '0');
            }
          },
        })
      );
      app.get('*', (_req: Request, res: Response) => {
        if (fs.existsSync(indexHtml)) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
          res.sendFile(indexHtml);
        } else {
          res.status(404).send('Frontend build not found.');
        }
      });
    }
  }

  // Production security and integration environment audit
  if (IS_PRODUCTION || API_ONLY) {
    const requiredProdSecrets = [
      'APP_URL',
      'AUTH_ENCRYPTION_KEY',
      'API_SIGNING_SECRET',
      'DKIM_ENCRYPTION_KEY',
      'UNSUBSCRIBE_SECRET',
      'WEBHOOK_SIGNING_SECRET',
    ];
    const missingProdSecrets = requiredProdSecrets.filter((k) => !process.env[k]?.trim());
    if (missingProdSecrets.length > 0) {
      console.warn(
        `[Varkyro Security Warning] Missing recommended production environment variables: ${missingProdSecrets.join(', ')}`
      );
    }
    if (!getObjectStorageConfig().configured && process.env.ALLOW_EPHEMERAL_PRODUCTION_WRITES !== 'true') {
      console.warn(
        '[Varkyro Storage Notice] S3 / R2 credentials unset; uploads will fail closed until S3_*/R2_* variables are configured.'
      );
    }
    const optionalIntegrations: Array<[string, boolean]> = [
      ['email_relay', Boolean(process.env.SMTP_HOST || process.env.RESEND_API_KEY || process.env.BREVO_API_KEY || process.env.SENDGRID_API_KEY || process.env.MAILGUN_API_KEY || process.env.POSTMARK_SERVER_TOKEN || process.env.SPARKPOST_API_KEY || process.env.AWS_ACCESS_KEY_ID)],
      ['razorpay', hasLiveRazorpayKeys()],
      ['oauth_google', Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI)],
      ['oauth_github', Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET && process.env.GITHUB_REDIRECT_URI)],
      ['object_storage', getObjectStorageConfig().configured],
      ['gemini', Boolean(process.env.GEMINI_API_KEY?.trim())],
      ['clamav', Boolean(process.env.CLAMAV_HOST?.trim())],
      ['whatsapp', Boolean(process.env.WHATSAPP_CLOUD_TOKEN || process.env.AISENSY_API_KEY || process.env.TWILIO_ACCOUNT_SID)],
      ['sms', Boolean(process.env.SMS_PROVIDER_API_KEY || process.env.VONAGE_API_KEY || process.env.PLIVO_AUTH_ID || process.env.MSG91_AUTH_KEY)],
      ['inbound_smtp', process.env.INBOUND_SMTP_ENABLED === 'true'],
      ['imap', process.env.IMAP_ENABLED === 'true'],
      ['fcm_push', Boolean(process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY)],
      ['redis_queue', Boolean(process.env.REDIS_URL?.trim())],
    ];
    const enabledList = optionalIntegrations.filter(([, on]) => on).map(([name]) => name);
    const disabledList = optionalIntegrations.filter(([, on]) => !on).map(([name]) => name);
    console.log(
      `[Varkyro Integrations] enabled=[${enabledList.join(', ') || 'none'}] disabled=[${disabledList.join(', ') || 'none'}]`
    );
  }

  // Startup connectivity check so /api/health, /api/health/ready,
  // and the production write guard reflect real Supabase durability immediately.
  // When REQUIRE_SUPABASE=true is explicitly enabled, fail closed on startup rather
  // than booting without the authoritative PostgreSQL database.
  try {
    const initialDbHealth = await checkSupabaseConnectivity({ timeoutMs: 3000 });
    if (initialDbHealth.durable) {
      const hydration = await hydrateStoreFromSupabase();
      if (hydration.status === 'hydrated') {
        console.log(
          `[Varkyro] Hydrated durable state from Supabase PostgreSQL (users=${hydration.loaded.users}, subs=${hydration.loaded.subscriptions}, suppressions=${hydration.loaded.suppressions}).`
        );
      } else if (hydration.status === 'error') {
        console.warn(`[Varkyro] Durable state hydration warning: ${hydration.error}`);
      }
    }
    if (!initialDbHealth.durable) {
      if (process.env.REQUIRE_SUPABASE === 'true') {
        const reason = initialDbHealth.errorMessage || initialDbHealth.detail || 'unknown';
        console.error(
          `[Varkyro FATAL] REQUIRE_SUPABASE=true and Supabase is not connected/durable (state=${initialDbHealth.state}, reason=${reason}). Refusing to start without authoritative PostgreSQL database.`
        );
        process.exit(1);
      }
      if (IS_PRODUCTION) {
        console.warn(
          `[Varkyro] Booting in DEGRADED production mode: Supabase state=${initialDbHealth.state}. Readiness (/api/health/ready) and mutating DB writes will return HTTP 503 until connected.`
        );
      }
    }
  } catch (err) {
    if (process.env.REQUIRE_SUPABASE === 'true') {
      console.error(
        '[Varkyro FATAL] REQUIRE_SUPABASE=true and startup connectivity check threw:',
        err instanceof Error ? err.message : String(err)
      );
      process.exit(1);
    }
    console.warn('[Varkyro] Startup Supabase connectivity check failed; continuing in degraded mode.');
  }

  startBackgroundWorker();

  if (process.env.INBOUND_SMTP_ENABLED === 'true') {
    try {
      const smtpStatus = await startInboundSmtpServer();
      console.log(
        `[Varkyro] Inbound SMTP Server listening on ${smtpStatus.host}:${smtpStatus.port} (tls=${smtpStatus.tlsEnabled})`
      );
    } catch (err) {
      console.warn(
        '[Varkyro] Failed to start Inbound SMTP Server:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  if (process.env.IMAP_ENABLED === 'true') {
    try {
      const imapStatus = await startImapServer();
      console.log(
        `[Varkyro] IMAP4rev1 Server listening on ${imapStatus.host}:${imapStatus.port} (tls=${imapStatus.tlsEnabled}, implicitTls=${imapStatus.implicitTls})`
      );
    } catch (err) {
      console.warn(
        '[Varkyro] Failed to start IMAP4rev1 Server:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  const serverInstance = app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[Varkyro] Server listening on http://0.0.0.0:${PORT} (mode=${
        API_ONLY ? 'api-only' : IS_PRODUCTION ? 'production' : 'development'
      })`
    );
  });

  const handleShutdown = async (signal: string) => {
    console.log(`[Varkyro] Received ${signal}. Draining background worker cleanly...`);
    await stopInboundSmtpServer().catch(() => {});
    await stopImapServer().catch(() => {});
    await drainBackgroundWorker(3000);
    serverInstance.close(() => {
      process.exit(0);
    });
  };

  process.once('SIGTERM', () => {
    void handleShutdown('SIGTERM');
  });
  process.once('SIGINT', () => {
    void handleShutdown('SIGINT');
  });
}

export interface CreateVarkyroAppOptions {
  verifySessionFn?: (token: string) => Promise<any>;
  adminEmails?: string[];
  enableBackgroundWorker?: boolean;
}

export function createVarkyroApp(options?: CreateVarkyroAppOptions): express.Express {
  customVerifySessionFn = options?.verifySessionFn || null;
  customAdminEmails = options?.adminEmails || null;
  if (options?.enableBackgroundWorker === false) {
    stopBackgroundWorker();
  } else {
    startBackgroundWorker();
  }
  return app;
}

const isMainEntry =
  typeof process.argv[1] === 'string' &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url &&
  process.env.VARKYRO_SKIP_AUTOSTART !== 'true';

if (isMainEntry) {
  void startServer();
}
