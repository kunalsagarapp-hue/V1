import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const STORE_FILE = process.env.VARKYRO_STORE_FILE || path.join(DATA_DIR, 'varkyro-store.json');

export interface ServerStoredAssetItem {
  id: string;
  ownerId: string;
  category: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  checksumSha256: string;
  storagePath: string;
  storageBackend?: 's3' | 'r2' | 'local_confined';
  objectKey?: string;
  etag?: string;
  createdAtIso: string;
}

export interface ServerBackgroundJobItem {
  id: string;
  ownerId: string;
  jobType:
    | 'email_send'
    | 'otp_generate'
    | 'dns_verify'
    | 'webhook_dispatch'
    | 'scheduled_digest'
    | 'auto_email';
  status: 'queued' | 'processing' | 'completed' | 'retrying' | 'failed';
  attempts: number;
  maxAttempts: number;
  lastError?: string;
  idempotencyKey?: string;
  payloadSummary: string;
  payload?: Record<string, unknown>;
  scheduledForIso: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerAuditLogRecord {
  id: string;
  ownerId: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  timestampIso: string;
}

export interface ServerMmdEvent {
  id: string;
  ownerId: string;
  service: string;
  action: string;
  detail: string;
  severity: 'info' | 'success' | 'warning' | 'error';
  actor: string;
  timestampIso: string;
}

export interface ServerPendingBillingOrder {
  orderId: string;
  subscriptionId?: string;
  ownerId: string;
  planSlug: string;
  planName: string;
  paymentMode: 'subscription';
  billingCycle: 'monthly';
  amountMinor: number;
  currency: string;
  createdAtIso: string;
  settled: boolean;
}

export type BillingSubscriptionStatus =
  | 'active'
  | 'trialing'
  | 'past_due'
  | 'canceled'
  | 'created'
  | 'authenticated'
  | 'pending'
  | 'halted'
  | 'cancelled'
  | 'completed'
  | 'expired';

export interface ServerBillingSubscription {
  id: string;
  ownerId: string;
  planSlug: string;
  planName: string;
  billingCycle: 'monthly';
  status: BillingSubscriptionStatus;
  razorpaySubscriptionId?: string;
  razorpayPlanId?: string;
  pendingSubscriptionId?: string;
  pendingPlanSlug?: string;
  pendingPlanId?: string;
  cancelAtCycleEnd?: boolean;
  emailsLimit: number | null;
  emailsUsed: number;
  dailyLimit: number | null;
  sandboxUsedToday: number;
  sandboxUsageDate: string;
  sandboxOnly: boolean;
  domainsLimit: number | null;
  mailboxesLimit?: number | null;
  storageLimitBytes?: number | null;
  currentPeriodStartIso: string;
  currentPeriodEndIso: string;
  updatedAtIso: string;
}

export interface ServerRazorpaySubscriptionEvent {
  id: string;
  ownerId: string;
  subscriptionId: string;
  eventId: string;
  eventType: string;
  previousStatus?: string;
  newStatus: BillingSubscriptionStatus;
  payloadSummary: string;
  createdAtIso: string;
}

export type MailboxFolder = 'inbox' | 'sent' | 'drafts' | 'archive' | 'spam' | 'trash';

export interface ServerAttachmentMeta {
  id: string;
  ownerId: string;
  messageId: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  storageRelPath: string;
  scanStatus: 'clean' | 'quarantined' | 'scan_pending';
  quarantineReason?: string;
  objectStorageProvider?: 's3' | 'r2' | 'local_confined';
  objectStorageKey?: string;
  expiresAtIso?: string;
  deletedAtIso?: string;
  createdAtIso: string;
}

export interface ServerMailboxAuthResults {
  spf: 'pass' | 'fail' | 'softfail' | 'neutral' | 'none';
  dkim: 'pass' | 'fail' | 'none';
  dmarc: 'pass' | 'fail' | 'none';
  rawHeader?: string;
}

export interface ServerMailboxMessageRecord {
  id: string;
  ownerId: string;
  threadId: string;
  mailboxAddress: string;
  folder: MailboxFolder;
  direction: 'inbound' | 'outbound' | 'draft';
  fromAddress: string;
  toAddresses: string[];
  ccAddresses: string[];
  bccAddresses: string[];
  replyTo?: string;
  subject: string;
  textBody: string;
  htmlBodySanitized: string;
  snippet: string;
  messageIdHeader: string;
  inReplyTo?: string;
  references: string[];
  read: boolean;
  starred: boolean;
  labels?: string[];
  scheduledForIso?: string;
  deletedAtIso?: string;
  attachments: ServerAttachmentMeta[];
  spamScore: number;
  spamReasons: string[];
  isBounce: boolean;
  bounceReason?: string;
  authResults: ServerMailboxAuthResults;
  source?: 'inbound_smtp' | 'inbound_webhook' | 'outbound_api' | 'draft';
  imapUid?: number;
  imapFlags?: string[];
  customFolder?: string;
  rawSizeBytes: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerBillingPayment {
  id: string;
  ownerId: string;
  planSlug: string;
  planName: string;
  paymentMode: 'subscription';
  billingCycle: 'monthly';
  razorpayOrderId: string;
  razorpayPaymentId: string;
  amountMinor: number;
  amountFormatted: string;
  currency: string;
  status: 'captured' | 'refunded' | 'failed';
  signatureVerified: boolean;
  createdAtIso: string;
}

export interface ServerBillingInvoice {
  id: string;
  ownerId: string;
  paymentId: string;
  invoiceNumber: string;
  planName: string;
  billingCycle: string;
  amountMinor: number;
  amountFormatted: string;
  currency: string;
  gstNote?: string;
  status: 'paid' | 'refunded' | 'void';
  issuedAtIso: string;
}

export interface ServerBillingRefund {
  id: string;
  ownerId: string;
  paymentId: string;
  razorpayRefundId: string;
  amountMinor: number;
  amountFormatted: string;
  currency: string;
  reason: string;
  status: 'processed' | 'pending' | 'pending_approval' | 'rejected' | 'failed';
  approvedBy?: string;
  canceledRazorpaySubscriptionId?: string;
  processedAtIso?: string;
  createdAtIso: string;
}

export interface ServerBillingProfile {
  ownerId: string;
  billingEmail: string;
  billingAddress: string;
  taxIdGstin: string;
  updatedAtIso: string;
}

export interface ServerApiKeyEntry {
  id: string;
  ownerId: string;
  name: string;
  prefix: string;
  hashSha256: string;
  permission: 'full_access' | 'sending_access';
  domainScope: string;
  lastUsedAtIso?: string;
  createdAtIso: string;
}

export interface ServerContactEntry {
  id: string;
  ownerId: string;
  email: string;
  firstName: string;
  lastName: string;
  subscribed: boolean;
  segments: string[];
  properties: Record<string, string>;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerContactPropertyEntry {
  id: string;
  ownerId: string;
  key: string;
  label: string;
  type: 'string' | 'number' | 'boolean';
  defaultValue: string;
  createdAtIso: string;
}

export interface ServerSegmentEntry {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  createdAtIso: string;
}

export interface ServerTopicEntry {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  visibility: 'public' | 'private';
  defaultOptIn: boolean;
  createdAtIso: string;
}

export interface ServerBroadcastEntry {
  id: string;
  ownerId: string;
  name: string;
  subject: string;
  fromAddress: string;
  segmentId: string;
  audienceLabel: string;
  html?: string;
  text?: string;
  status: 'Draft' | 'Queued' | 'Sending' | 'Paused' | 'Sent' | 'Cancelled';
  recipientCount: number;
  sentCount?: number;
  failedCount?: number;
  skippedCount?: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerSuppressionEntry {
  id: string;
  ownerId: string;
  email: string;
  reason: 'hard_bounce' | 'spam_complaint' | 'manual_unsubscribe';
  createdAtIso: string;
}

export type ServerEmailStatus =
  | 'Queued'
  | 'Processing'
  | 'Accepted'
  | 'Sent'
  | 'Delivered'
  | 'Queued (Sandbox)'
  | 'Deferred'
  | 'Bounced'
  | 'Rejected'
  | 'Failed'
  | 'Opened'
  | 'Received';

export interface ServerEmailRecord {
  id: string;
  ownerId: string;
  direction: 'sending' | 'receiving';
  fromAddress: string;
  toAddress: string;
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  subject: string;
  status: ServerEmailStatus;
  provider: string;
  region: string;
  regionRouted?: string;
  latencyMs: number;
  apiKeyPrefix?: string;
  externalMessageId?: string;
  attachmentCount?: number;
  createdAtIso: string;
  updatedAtIso?: string;
}

export interface ServerOtpChallengeRecord {
  id: string;
  ownerId: string;
  recipient: string;
  channel: 'email' | 'whatsapp' | 'sms' | 'totp';
  purpose: 'login' | 'verification' | 'password_reset' | 'action';
  codeHash: string;
  salt: string;
  status: 'Pending' | 'Verified' | 'Expired' | 'Locked';
  attempts: number;
  maxAttempts: number;
  deliveryStatus: string;
  expiresAtIso: string;
  verifiedAtIso?: string;
  createdAtIso: string;
}

export interface ServerMagicLinkRecord {
  id: string;
  ownerId: string;
  recipient: string;
  purpose: 'login' | 'verification' | 'password_reset' | 'action';
  tokenHash: string;
  redirectPath?: string;
  status: 'Pending' | 'Verified' | 'Expired';
  expiresAtIso: string;
  verifiedAtIso?: string;
  createdAtIso: string;
}

export interface ServerWebhookEventRecord {
  id: string;
  ownerId: string;
  provider: string;
  eventType: string;
  maskedRecipient: string;
  emailId?: string;
  statusCode: number;
  idempotencyKey?: string;
  timestampIso: string;
}

export interface ServerSystemNotificationRecord {
  id: string;
  ownerId: string;
  recipientEmail: string;
  eventType: string;
  subject: string;
  status: 'Sent' | 'Queued (Sandbox)' | 'Failed';
  provider: string;
  dedupKey?: string;
  createdAtIso: string;
}

export interface ServerWhatsappConsentRecord {
  id: string;
  ownerId: string;
  phoneE164: string;
  optedIn: boolean;
  source: string;
  updatedAtIso: string;
}

export interface ServerWhatsappMessageRecord {
  id: string;
  ownerId: string;
  provider:
    | 'meta'
    | 'aisensy'
    | 'twilio_production'
    | 'dialog360'
    | 'gupshup'
    | 'wati'
    | 'interakt'
    | 'twilio_sandbox';
  sandbox: boolean;
  toPhone: string;
  templateName?: string;
  status: 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'not_configured' | 'blocked';
  externalMessageId?: string;
  idempotencyKey?: string;
  errorCode?: string;
  errorMessage?: string;
  attempts: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerWorkspaceSettings {
  ownerId: string;
  workspaceName: string;
  mfaEnforced: boolean;
  unsubscribeTitle: string;
  unsubscribeSubtitle: string;
  unsubscribeShowTopics: boolean;
  customProviderConfig: {
    activeEmailAdapter: 'auto' | 'resend' | 'brevo' | 'smtp';
    smtpHost?: string;
    smtpPort?: number;
    smtpFrom?: string;
  };
  ipAllowlist?: string[];
  retentionDays?: number;
  updatedAtIso: string;
}

export interface ServerDomainRecord {
  id: string;
  externalId?: string;
  databaseId?: string;
  syncStatus?: 'local_only' | 'synced' | 'sync_error';
  lastSyncError?: string;
  ownerId: string;
  domainName: string;
  region: string;
  status: 'pending' | 'checking' | 'verified' | 'failed';
  enableSending: boolean;
  enableReceiving: boolean;
  records: Array<{
    id: string;
    category: 'DKIM' | 'SPF' | 'A_RECORD' | 'DMARC' | 'MX';
    type: 'TXT' | 'CNAME' | 'A' | 'MX';
    name: string;
    content: string;
    ttl: string;
    priority?: string;
    status: 'Pending' | 'Verified' | 'Checking' | 'Failed';
  }>;
  ownershipToken?: string;
  ownershipVerified?: boolean;
  ownershipVerifiedAtIso?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerAuthIdentity {
  provider: 'google' | 'github' | 'email';
  subject: string;
  email: string;
  emailVerified: boolean;
  linkedAtIso: string;
}

export interface ServerAuthUser {
  uid: string;
  email: string;
  displayName: string;
  workspaceName: string;
  authProvider: 'email' | 'google' | 'github';
  picture?: string;
  passwordHash?: string;
  emailVerified: boolean;
  totpSecretEncrypted?: string;
  totpEnabled: boolean;
  backupCodeHashes: string[];
  failedLoginAttempts: number;
  lockedUntilIso?: string;
  identities: ServerAuthIdentity[];
  createdAtIso: string;
  updatedAtIso: string;
  deletedAtIso?: string;
  welcomeEmailSentAtIso?: string;
}

export interface ServerUserSessionRecord {
  id: string;
  ownerId: string;
  tokenHash: string;
  refreshTokenHash?: string;
  previousRefreshTokenHash?: string;
  refreshTokenExpiresAtIso?: string;
  accessExpiresAtIso?: string;
  tokenFamilyId?: string;
  deviceLabel: string;
  ipAddress: string;
  userAgent: string;
  authMethod: string;
  createdAtIso: string;
  lastSeenAtIso: string;
  expiresAtIso: string;
  revokedAtIso?: string;
  revokedReason?: string;
  revokedBy?: string;
}

export interface ServerAuthActionTokenRecord {
  id: string;
  ownerId: string;
  email: string;
  purpose: 'email_verify' | 'password_reset' | 'email_otp_login' | 'pending_2fa';
  tokenHash: string;
  expiresAtIso: string;
  consumedAtIso?: string;
  createdAtIso: string;
  failedAttempts?: number;
  meta?: Record<string, unknown>;
}

export interface ServerHostedMailboxRecord {
  id: string;
  ownerId: string;
  displayName: string;
  localPart: string;
  domainName: string;
  address: string;
  aliases: string[];
  forwardTo: string[];
  suspended: boolean;
  storageUsedBytes: number;
  quotaBytes: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerMmdServiceConfig {
  id: string;
  ownerId: string;
  serviceKey: string;
  enabled: boolean;
  primaryRegion: string;
  rateLimitRpm: number;
  updatedAtIso: string;
}

export interface ServerWorkspacePermission {
  id: string;
  ownerId: string;
  memberName: string;
  memberEmail: string;
  role: 'owner' | 'admin' | 'developer' | 'viewer';
  scopes: string[];
  status: 'active' | 'invited' | 'suspended';
  createdAtIso: string;
}

export interface ServerLegacyAutomation {
  id: string;
  ownerId: string;
  name: string;
  triggerEvent: string;
  actionType: string;
  target: string;
  enabled: boolean;
  executionsCount: number;
  updatedAtIso: string;
}

export interface ServerTemplateVersionSnapshot {
  version: number;
  name: string;
  subject: string;
  bodyPreview: string;
  html: string;
  updatedAtIso: string;
}

export interface ServerTemplateRecord {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  subject: string;
  bodyPreview: string;
  html: string;
  variables: string[];
  category: 'transactional' | 'otp' | 'digest';
  version?: number;
  versionHistory?: ServerTemplateVersionSnapshot[];
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerWebhookRecord {
  id: string;
  ownerId: string;
  url: string;
  events: string[];
  signingPrefix: string;
  signingSecret: string;
  active: boolean;
  lastStatusCode: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerRequestLogRecord {
  id: string;
  ownerId: string;
  method: string;
  endpoint: string;
  statusCode: number;
  ipAddress: string;
  userAgent: string;
  timestampIso: string;
}

export interface ServerOutboxSyncEvent {
  id: string;
  ownerId: string;
  table: string;
  action: 'insert' | 'update' | 'delete';
  documentId: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'synced' | 'failed';
  attempts: number;
  idempotencyKey?: string;
  nextRetryAtIso?: string;
  lastError?: string;
  createdAtIso: string;
  syncedAtIso?: string;
}

export type EmailProviderRouteId =
  | 'smtp'
  | 'resend'
  | 'brevo'
  | 'ses'
  | 'sendgrid'
  | 'mailgun'
  | 'postmark'
  | 'sparkpost';

export type EmailRoutingMode = 'auto' | 'health_aware' | 'cost_aware' | 'manual';

export interface ServerProviderHealthMetric {
  providerId: string;
  category: 'email' | 'whatsapp' | 'sms';
  attempts: number;
  successes: number;
  failures: number;
  ambiguousTimeouts: number;
  quotaExhaustedCount: number;
  consecutiveFailures: number;
  avgLatencyMs: number;
  lastError?: string;
  lastErrorAtIso?: string;
  lastSuccessAtIso?: string;
  circuitOpenUntilIso?: string;
}

export interface ServerEmailRoutingConfig {
  ownerId: string;
  mode: EmailRoutingMode;
  preferredProvider: EmailProviderRouteId;
  secondaryProvider?: EmailProviderRouteId;
  fallbackOrder: EmailProviderRouteId[];
  allowVarkyroMta: boolean;
  providerDailyLimits: Partial<Record<EmailProviderRouteId, number>>;
  updatedAtIso: string;
}

export interface ServerChannelRoutingConfig {
  ownerId: string;
  channel: 'whatsapp' | 'sms';
  preferredProvider: string;
  fallbackOrder: string[];
  allowFallback: boolean;
  updatedAtIso: string;
}

export interface ServerRoutingDecisionLog {
  id: string;
  ownerId: string;
  channel: 'email' | 'whatsapp' | 'sms';
  idempotencyKey?: string;
  mode: string;
  selectedProvider: string;
  attemptedProviders: string[];
  skippedProviders: Array<{ provider: string; reason: string }>;
  outcome: 'sent' | 'deferred' | 'failed' | 'ambiguous_timeout' | 'duplicate_blocked' | 'queued';
  estimatedCostUsd?: number;
  latencyMs: number;
  reason: string;
  createdAtIso: string;
}

export interface ServerDispatchIdempotencyEntry {
  idempotencyKey: string;
  ownerId: string;
  channel: 'email' | 'whatsapp' | 'sms';
  provider: string;
  status:
    | 'in_flight'
    | 'accepted'
    | 'delivered'
    | 'failed_retryable'
    | 'failed_permanent'
    | 'ambiguous_timeout';
  externalMessageId?: string;
  attempts: number;
  lastError?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerSmsConsentRecord {
  id: string;
  ownerId: string;
  phoneE164: string;
  optedIn: boolean;
  source: string;
  countryCode?: string;
  updatedAtIso: string;
}

export interface ServerSmsMessageRecord {
  id: string;
  ownerId: string;
  provider: string;
  toPhone: string;
  bodyPreview: string;
  purpose: 'otp' | 'transactional' | 'notification';
  status: 'queued' | 'sent' | 'delivered' | 'failed' | 'not_configured' | 'blocked';
  externalMessageId?: string;
  idempotencyKey?: string;
  estimatedCostUsd?: number;
  errorCode?: string;
  errorMessage?: string;
  attempts: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerDomainDkimKeyRecord {
  id: string;
  ownerId: string;
  domainName: string;
  selector: string;
  algorithm: 'rsa-sha256';
  keyBits: number;
  publicKeyBase64: string;
  fingerprintSha256: string;
  privateKeyEncrypted: {
    iv: string;
    authTag: string;
    ciphertext: string;
    keyVersion: string;
  };
  createdAtIso: string;
  rotatedAtIso?: string;
}

export interface ServerDomainReputationStats {
  ownerId: string;
  domainName: string;
  sent: number;
  delivered: number;
  bounced: number;
  complaints: number;
  pausedUntilIso?: string;
  pauseReason?: string;
  updatedAtIso: string;
}

export interface ServerWorkerHealthMeta {
  lastHeartbeatIso?: string;
  totalProcessed: number;
  totalRetried: number;
  totalFailed: number;
  totalRecovered: number;
}

export interface PersistedStoreSchema {
  version: number;
  storageCatalog: ServerStoredAssetItem[];
  jobQueue: ServerBackgroundJobItem[];
  completedJobIdempotencyKeys: string[];
  workerHealthMeta: ServerWorkerHealthMeta;
  auditLogStore: ServerAuditLogRecord[];
  mmdTimelineStore: ServerMmdEvent[];
  pendingBillingOrders: Record<string, ServerPendingBillingOrder>;
  workspaceSubscriptions: Record<string, ServerBillingSubscription>;
  billingPaymentsStore: ServerBillingPayment[];
  billingInvoicesStore: ServerBillingInvoice[];
  billingRefundsStore: ServerBillingRefund[];
  billingProfiles: Record<string, ServerBillingProfile>;
  processedRazorpayWebhooks: string[];
  processedProviderWebhooks: string[];
  apiKeys: ServerApiKeyEntry[];
  emailRecords: ServerEmailRecord[];
  domains: ServerDomainRecord[];
  domainDkimKeys: Record<string, ServerDomainDkimKeyRecord>;
  domainReputation: Record<string, ServerDomainReputationStats>;
  domainHealthReports: Array<Record<string, unknown>>;
  templates: ServerTemplateRecord[];
  webhooks: ServerWebhookRecord[];
  webhookEvents: ServerWebhookEventRecord[];
  otpChallenges: ServerOtpChallengeRecord[];
  magicLinks: ServerMagicLinkRecord[];
  systemEmailNotifications: ServerSystemNotificationRecord[];
  whatsappConsents: ServerWhatsappConsentRecord[];
  whatsappMessages: ServerWhatsappMessageRecord[];
  smsConsents: ServerSmsConsentRecord[];
  smsMessages: ServerSmsMessageRecord[];
  requestLogs: ServerRequestLogRecord[];
  contacts: ServerContactEntry[];
  contactProperties: ServerContactPropertyEntry[];
  segments: ServerSegmentEntry[];
  topics: ServerTopicEntry[];
  broadcasts: ServerBroadcastEntry[];
  suppressions: ServerSuppressionEntry[];
  workspaceSettings: Record<string, ServerWorkspaceSettings>;
  emailRoutingConfigs: Record<string, ServerEmailRoutingConfig>;
  channelRoutingConfigs: Record<string, ServerChannelRoutingConfig>;
  providerHealthMetrics: Record<string, ServerProviderHealthMetric>;
  routingDecisions: ServerRoutingDecisionLog[];
  dispatchIdempotencyLedger: Record<string, ServerDispatchIdempotencyEntry>;
  mailboxMessages: ServerMailboxMessageRecord[];
  razorpaySubscriptionEvents: ServerRazorpaySubscriptionEvent[];
  razorpayPlanIds: Record<string, string>;
  outboxQueue: ServerOutboxSyncEvent[];
  // Additive Enterprise Power-Up collections (migration 012 parity)
  automationWorkflows: Array<Record<string, unknown>>;
  automationExecutionLogs: Array<Record<string, unknown>>;
  emailIntelligenceReports: Array<Record<string, unknown>>;
  securityIncidents: Array<Record<string, unknown>>;
  inboundRules: Array<Record<string, unknown>>;
  organizationBranding: Record<string, Record<string, unknown>>;
  supportTickets: Array<Record<string, unknown>>;
  aiAgents: Array<Record<string, unknown>>;
  aiAgentTasks: Array<Record<string, unknown>>;
  aiAgentAuditLogs: Array<Record<string, unknown>>;
  sreSlos: Array<Record<string, unknown>>;
  pushSubscriptions: Array<Record<string, unknown>>;
  // Additive Global Festival Intelligence Engine collections (migration 013 parity)
  customFestivals: Array<Record<string, unknown>>;
  festivalOverrides: Record<string, Record<string, unknown>>;
  userFestivalPreferences: Record<string, Record<string, unknown>>;
  festivalSyncLogs: Array<Record<string, unknown>>;
  festivalAdminAuditLogs: Array<Record<string, unknown>>;
  // Varkyro Native Auth, Multi-Device Sessions & Hosted Mailboxes
  authUsers: Record<string, ServerAuthUser>;
  userSessions: ServerUserSessionRecord[];
  authActionTokens: ServerAuthActionTokenRecord[];
  hostedMailboxes: ServerHostedMailboxRecord[];
  mmdServiceConfigs: Record<string, ServerMmdServiceConfig[]>;
  workspacePermissions: ServerWorkspacePermission[];
  legacyAutomations: ServerLegacyAutomation[];
  stagedAttachments: ServerAttachmentMeta[];
  // Additive Native IMAP4rev1 metadata (per-owner isolated)
  customImapFolders?: Record<string, string[]>;
  nextImapUidByOwner?: Record<string, number>;
  imapUidValidityByOwner?: Record<string, number>;
  // Persistent retry queue for transactional auth/OTP emails with strict expiry
  authMailRetryQueue: ServerAuthMailRetryItem[];
  // Persistent per-provider daily dispatch counter independent of capped emailRecords
  providerDailyUsage: Record<string, number>;
  // Additive VARKYRO Database Cloud, separate Database API keys, Connectors, MCP, Backup/Migration & Deletion (migration 018 parity)
  dbProjects: ServerDatabaseProject[];
  dbTables: ServerDatabaseTable[];
  dbRows: Record<string, Array<Record<string, unknown>>>;
  dbApiKeys: ServerDatabaseApiKeyEntry[];
  dbApiLogs: ServerDatabaseApiLogEntry[];
  storageBuckets: ServerStorageBucket[];
  storageObjects: ServerStorageObject[];
  realtimeChannels: ServerRealtimeChannel[];
  realtimeEvents: ServerRealtimeEvent[];
  edgeFunctions: ServerEdgeFunction[];
  edgeFunctionLogs: ServerEdgeFunctionLog[];
  vectorCollections: ServerVectorCollection[];
  vectorEmbeddings: ServerVectorEmbedding[];
  connectorInstallations: ServerConnectorInstallation[];
  customConnectors: ServerCustomConnector[];
  cloudBackups: ServerCloudBackup[];
  migrationJobs: ServerMigrationJob[];
  accountDeletionJobs: ServerAccountDeletionJob[];
  mcpAuditLogs: ServerMcpAuditLog[];
  serviceUsageRecords: ServerServiceUsageRecord[];
  // Additive Remote MCP OAuth 2.1 PKCE collections (migration 019 parity)
  mcpOAuthClients: ServerMcpOAuthClient[];
  mcpOAuthCodes: ServerMcpOAuthCode[];
  mcpOAuthTokens: ServerMcpOAuthToken[];
}

export interface ServerMcpOAuthClient {
  clientId: string;
  clientName: string;
  redirectUris: string[];
  grantTypes: string[];
  tokenEndpointAuthMethod: 'none' | 'client_secret_post' | 'client_secret_basic';
  clientSecretHash?: string;
  isPublic: boolean;
  createdByOwnerId?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerMcpOAuthCode {
  codeHash: string;
  clientId: string;
  ownerId: string;
  redirectUri: string;
  scopes: string[];
  resource?: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
  expiresAtIso: string;
  consumedAtIso?: string;
  createdAtIso: string;
}

export interface ServerMcpOAuthToken {
  id: string;
  clientId: string;
  ownerId: string;
  accessTokenHash: string;
  refreshTokenHash?: string;
  tokenFamilyId: string;
  scopes: string[];
  resource?: string;
  accessExpiresAtIso: string;
  refreshExpiresAtIso: string;
  revokedAtIso?: string;
  lastUsedAtIso?: string;
  createdAtIso: string;
}

export type DatabaseCloudServiceName =
  | 'database'
  | 'storage'
  | 'realtime'
  | 'edge_functions'
  | 'vector_db'
  | 'mcp';

export type UsageServiceKey =
  | 'email_api'
  | 'database_api'
  | 'database_storage'
  | 'database_compute'
  | 'realtime_connections'
  | 'edge_executions'
  | 'vector_storage'
  | 'backup_storage'
  | 'connector_calls';

export interface ServerDatabaseProject {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  engine: 'postgresql';
  engineVersion: string;
  region: string;
  status: 'provisioning' | 'active' | 'paused' | 'deleted';
  storageUsedBytes: number;
  storageLimitBytes: number;
  computeTier: string;
  connectionHost: string;
  connectionPort: number;
  databaseName: string;
  encryptedConnectionUri?: string;
  readOnlyUsers: string[];
  createdAtIso: string;
  updatedAtIso: string;
  deletedAtIso?: string;
}

export interface ServerDatabaseTableColumn {
  name: string;
  type: 'text' | 'integer' | 'numeric' | 'boolean' | 'jsonb' | 'timestamptz';
  nullable?: boolean;
  primaryKey?: boolean;
}

export interface ServerDatabaseTable {
  id: string;
  projectId: string;
  ownerId: string;
  tableName: string;
  columns: ServerDatabaseTableColumn[];
  rowCount: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export type DatabaseApiScope = 'read' | 'write' | 'admin';

export interface ServerDatabaseApiKeyEntry {
  id: string;
  ownerId: string;
  name: string;
  prefix: string;
  environment: 'live' | 'test';
  hashSha256: string;
  scopes: DatabaseApiScope[];
  projectIds: string[];
  services: DatabaseCloudServiceName[];
  rateLimitRpm: number;
  status: 'active' | 'revoked';
  lastUsedAtIso?: string;
  revokedAtIso?: string;
  createdAtIso: string;
}

export interface ServerDatabaseApiLogEntry {
  id: string;
  ownerId: string;
  apiKeyPrefix: string;
  service: DatabaseCloudServiceName | 'api_keys' | 'backups' | 'connectors';
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  createdAtIso: string;
}

export interface ServerStorageBucket {
  id: string;
  ownerId: string;
  projectId?: string;
  name: string;
  visibility: 'private' | 'public_read';
  maxFileSizeBytes: number;
  allowedMimeTypes: string[];
  totalBytes: number;
  objectCount: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerStorageObject {
  id: string;
  bucketId: string;
  ownerId: string;
  objectPath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  checksumSha256: string;
  storageKey: string;
  metadata: Record<string, unknown>;
  createdAtIso: string;
}

export interface ServerRealtimeChannel {
  id: string;
  ownerId: string;
  projectId?: string;
  name: string;
  visibility: 'private' | 'workspace' | 'public';
  maxConnections: number;
  eventsPublished: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerRealtimeEvent {
  id: string;
  channelId: string;
  channelName: string;
  ownerId: string;
  eventType: string;
  payload: Record<string, unknown>;
  createdAtIso: string;
}

export interface ServerEdgeFunction {
  id: string;
  ownerId: string;
  projectId?: string;
  name: string;
  slug: string;
  runtime: 'node_vm_sandbox' | 'deno_edge';
  version: number;
  status: 'draft' | 'active' | 'disabled';
  codeSource: string;
  encryptedEnv: Record<string, string>;
  envKeyNames: string[];
  timeoutMs: number;
  invocationsCount: number;
  lastInvokedAtIso?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerEdgeFunctionLog {
  id: string;
  functionId: string;
  ownerId: string;
  version: number;
  status: 'ok' | 'error' | 'timeout';
  durationMs: number;
  outputSummary?: string;
  errorMessage?: string;
  createdAtIso: string;
}

export interface ServerVectorCollection {
  id: string;
  ownerId: string;
  projectId?: string;
  name: string;
  dimensions: number;
  metric: 'cosine' | 'dot' | 'euclidean';
  indexType: 'hnsw' | 'ivfflat' | 'flat';
  embeddingCount: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerVectorEmbedding {
  id: string;
  collectionId: string;
  ownerId: string;
  externalId?: string;
  contentText?: string;
  embedding: number[];
  metadata: Record<string, unknown>;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerConnectorInstallation {
  id: string;
  ownerId: string;
  provider: string;
  category: 'ai' | 'developer' | 'productivity';
  status: 'connected' | 'disconnected' | 'error';
  encryptedCredentials?: string;
  credentialHint?: string;
  config: Record<string, unknown>;
  lastTestedAtIso?: string;
  lastTestStatus?: string;
  lastError?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerCustomConnectorEndpoint {
  name: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  description?: string;
  responseMapping?: Record<string, string>;
}

export interface ServerCustomConnector {
  id: string;
  ownerId: string;
  name: string;
  baseUrl: string;
  authType: 'none' | 'api_key' | 'bearer' | 'oauth2_meta' | 'custom_headers';
  encryptedSecret?: string;
  secretHint?: string;
  headers: Record<string, string>;
  endpoints: ServerCustomConnectorEndpoint[];
  scopes: string[];
  enabled: boolean;
  lastTestedAtIso?: string;
  lastTestStatus?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerCloudBackup {
  id: string;
  ownerId: string;
  resourceType: 'database_project' | 'storage_bucket' | 'vector_collection';
  resourceId: string;
  resourceName: string;
  format: 'sql' | 'json' | 'csv';
  mode: 'manual' | 'scheduled';
  sizeBytes: number;
  checksumSha256: string;
  payloadText: string;
  status: 'ready' | 'restored' | 'failed';
  restoreTestedAtIso?: string;
  restoreTestStatus?: string;
  createdAtIso: string;
}

export interface ServerMigrationJob {
  id: string;
  ownerId: string;
  sourceProjectId: string;
  sourceProjectName: string;
  destinationProvider: string;
  destinationHost: string;
  encryptedDestinationCreds?: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  progressPercent: number;
  checksumSha256?: string;
  report: Record<string, unknown>;
  errorMessage?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerAccountDeletionJob {
  id: string;
  ownerId: string;
  userEmail: string;
  status: 'scheduled' | 'cancelled' | 'completed';
  graceHours: number;
  scheduledForIso: string;
  reason?: string;
  billingRecordsRetained: boolean;
  cancelledAtIso?: string;
  completedAtIso?: string;
  summary: Record<string, unknown>;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerMcpAuditLog {
  id: string;
  ownerId: string;
  apiKeyPrefix?: string;
  toolName: string;
  scopeRequired: DatabaseApiScope;
  status: 'ok' | 'denied' | 'error';
  durationMs: number;
  detail?: string;
  createdAtIso: string;
}

export interface ServerServiceUsageRecord {
  id: string;
  ownerId: string;
  service: UsageServiceKey;
  quantity: number;
  unit: 'count' | 'bytes' | 'ms' | 'connections';
  periodKey: string;
  createdAtIso: string;
}

export interface ServerAuthMailRetryItem {
  id: string;
  ownerId: string;
  recipientEmail: string;
  kind: 'email_verify' | 'email_otp' | 'password_reset' | 'welcome' | 'auth_other';
  subject: string;
  text: string;
  html: string;
  attempts: number;
  maxAttempts: number;
  status: 'queued' | 'sent' | 'expired' | 'failed';
  nextAttemptAtIso: string;
  expiresAtIso: string;
  lastError?: string;
  sentAtIso?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

function createInitialStore(): PersistedStoreSchema {
  const nowIso = new Date().toISOString();
  return {
    version: 3,
    storageCatalog: [
      {
        id: 'ast_varkyro_mark',
        ownerId: 'system',
        category: 'logo',
        fileName: 'varkyro-mark.svg',
        mimeType: 'image/svg+xml',
        sizeBytes: 1420,
        checksumSha256: crypto.createHash('sha256').update('varkyro-mark.svg').digest('hex'),
        storagePath: 'static/varkyro-mark.svg',
        createdAtIso: nowIso,
      },
      {
        id: 'ast_og_showcase',
        ownerId: 'system',
        category: 'screenshot',
        fileName: 'og-card.svg',
        mimeType: 'image/svg+xml',
        sizeBytes: 3840,
        checksumSha256: crypto.createHash('sha256').update('og-card.svg').digest('hex'),
        storagePath: 'static/og-card.svg',
        createdAtIso: nowIso,
      },
    ],
    jobQueue: [],
    completedJobIdempotencyKeys: [],
    workerHealthMeta: {
      totalProcessed: 0,
      totalRetried: 0,
      totalFailed: 0,
      totalRecovered: 0,
    },
    auditLogStore: [
      {
        id: 'aud_boot',
        ownerId: 'system',
        actorEmail: 'core@varkyro.com',
        action: 'mmd_core.boot',
        resourceType: 'cluster',
        resourceId: 'ap-northeast-1',
        timestampIso: nowIso,
      },
    ],
    mmdTimelineStore: [
      {
        id: 'mmd_boot_evt',
        ownerId: 'system',
        service: 'monitoring',
        action: 'control_plane.ready',
        detail: 'MMD Core control plane active across 18 orchestrated services',
        severity: 'success',
        actor: 'mmd-core@varkyro.com',
        timestampIso: nowIso,
      },
    ],
    pendingBillingOrders: {},
    workspaceSubscriptions: {},
    billingPaymentsStore: [],
    billingInvoicesStore: [],
    billingRefundsStore: [],
    billingProfiles: {},
    processedRazorpayWebhooks: [],
    processedProviderWebhooks: [],
    apiKeys: [],
    emailRecords: [],
    domains: [],
    domainDkimKeys: {},
    domainReputation: {},
    domainHealthReports: [],
    templates: [],
    webhooks: [],
    webhookEvents: [],
    otpChallenges: [],
    magicLinks: [],
    systemEmailNotifications: [],
    whatsappConsents: [],
    whatsappMessages: [],
    smsConsents: [],
    smsMessages: [],
    requestLogs: [],
    contacts: [],
    contactProperties: [],
    segments: [],
    topics: [],
    broadcasts: [],
    suppressions: [],
    workspaceSettings: {},
    emailRoutingConfigs: {},
    channelRoutingConfigs: {},
    providerHealthMetrics: {},
    routingDecisions: [],
    dispatchIdempotencyLedger: {},
    mailboxMessages: [],
    razorpaySubscriptionEvents: [],
    razorpayPlanIds: {},
    outboxQueue: [],
    automationWorkflows: [],
    automationExecutionLogs: [],
    emailIntelligenceReports: [],
    securityIncidents: [],
    inboundRules: [],
    organizationBranding: {},
    supportTickets: [],
    aiAgents: [],
    aiAgentTasks: [],
    aiAgentAuditLogs: [],
    sreSlos: [],
    pushSubscriptions: [],
    customFestivals: [],
    festivalOverrides: {},
    userFestivalPreferences: {},
    festivalSyncLogs: [],
    festivalAdminAuditLogs: [],
    authUsers: {},
    userSessions: [],
    authActionTokens: [],
    hostedMailboxes: [],
    mmdServiceConfigs: {},
    workspacePermissions: [],
    legacyAutomations: [],
    stagedAttachments: [],
    customImapFolders: {},
    nextImapUidByOwner: {},
    imapUidValidityByOwner: {},
    authMailRetryQueue: [],
    providerDailyUsage: {},
    dbProjects: [],
    dbTables: [],
    dbRows: {},
    dbApiKeys: [],
    dbApiLogs: [],
    storageBuckets: [],
    storageObjects: [],
    realtimeChannels: [],
    realtimeEvents: [],
    edgeFunctions: [],
    edgeFunctionLogs: [],
    vectorCollections: [],
    vectorEmbeddings: [],
    connectorInstallations: [],
    customConnectors: [],
    cloudBackups: [],
    migrationJobs: [],
    accountDeletionJobs: [],
    mcpAuditLogs: [],
    serviceUsageRecords: [],
    mcpOAuthClients: [],
    mcpOAuthCodes: [],
    mcpOAuthTokens: [],
  };
}

let storeLoadError: string | null = null;
let storeLoadRecoveredCorruptBackup: string | null = null;

function loadStoreFromDisk(): PersistedStoreSchema {
  try {
    if (!fs.existsSync(STORE_FILE)) {
      const initial = createInitialStore();
      fs.mkdirSync(path.dirname(STORE_FILE), { recursive: true });
      fs.writeFileSync(STORE_FILE, JSON.stringify(initial, null, 2), 'utf8');
      storeLoadError = null;
      return initial;
    }
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedStoreSchema>;
    const defaults = createInitialStore();
    storeLoadError = null;
    return {
      ...defaults,
      ...parsed,
      storageCatalog: Array.isArray(parsed.storageCatalog) ? parsed.storageCatalog : defaults.storageCatalog,
      jobQueue: Array.isArray(parsed.jobQueue) ? parsed.jobQueue : [],
      completedJobIdempotencyKeys: Array.isArray(parsed.completedJobIdempotencyKeys)
        ? parsed.completedJobIdempotencyKeys
        : [],
      workerHealthMeta: parsed.workerHealthMeta || defaults.workerHealthMeta,
      auditLogStore: Array.isArray(parsed.auditLogStore) ? parsed.auditLogStore : defaults.auditLogStore,
      mmdTimelineStore: Array.isArray(parsed.mmdTimelineStore) ? parsed.mmdTimelineStore : defaults.mmdTimelineStore,
      pendingBillingOrders: parsed.pendingBillingOrders || {},
      workspaceSubscriptions: parsed.workspaceSubscriptions || {},
      billingPaymentsStore: Array.isArray(parsed.billingPaymentsStore) ? parsed.billingPaymentsStore : [],
      billingInvoicesStore: Array.isArray(parsed.billingInvoicesStore) ? parsed.billingInvoicesStore : [],
      billingRefundsStore: Array.isArray(parsed.billingRefundsStore) ? parsed.billingRefundsStore : [],
      billingProfiles: parsed.billingProfiles || {},
      processedRazorpayWebhooks: Array.isArray(parsed.processedRazorpayWebhooks) ? parsed.processedRazorpayWebhooks : [],
      processedProviderWebhooks: Array.isArray(parsed.processedProviderWebhooks) ? parsed.processedProviderWebhooks : [],
      apiKeys: Array.isArray(parsed.apiKeys) ? parsed.apiKeys : [],
      emailRecords: Array.isArray(parsed.emailRecords) ? parsed.emailRecords : [],
      domains: Array.isArray(parsed.domains) ? parsed.domains : [],
      domainDkimKeys: parsed.domainDkimKeys || {},
      domainReputation: parsed.domainReputation || {},
      domainHealthReports: Array.isArray(parsed.domainHealthReports) ? parsed.domainHealthReports : [],
      templates: Array.isArray(parsed.templates) ? parsed.templates : [],
      webhooks: Array.isArray(parsed.webhooks) ? parsed.webhooks : [],
      webhookEvents: Array.isArray(parsed.webhookEvents) ? parsed.webhookEvents : [],
      otpChallenges: Array.isArray(parsed.otpChallenges) ? parsed.otpChallenges : [],
      magicLinks: Array.isArray(parsed.magicLinks) ? parsed.magicLinks : [],
      systemEmailNotifications: Array.isArray(parsed.systemEmailNotifications) ? parsed.systemEmailNotifications : [],
      whatsappConsents: Array.isArray(parsed.whatsappConsents) ? parsed.whatsappConsents : [],
      whatsappMessages: Array.isArray(parsed.whatsappMessages) ? parsed.whatsappMessages : [],
      smsConsents: Array.isArray(parsed.smsConsents) ? parsed.smsConsents : [],
      smsMessages: Array.isArray(parsed.smsMessages) ? parsed.smsMessages : [],
      requestLogs: Array.isArray(parsed.requestLogs) ? parsed.requestLogs : [],
      contacts: Array.isArray(parsed.contacts) ? parsed.contacts : [],
      contactProperties: Array.isArray(parsed.contactProperties) ? parsed.contactProperties : [],
      segments: Array.isArray(parsed.segments) ? parsed.segments : [],
      topics: Array.isArray(parsed.topics) ? parsed.topics : [],
      broadcasts: Array.isArray(parsed.broadcasts) ? parsed.broadcasts : [],
      suppressions: Array.isArray(parsed.suppressions) ? parsed.suppressions : [],
      workspaceSettings: parsed.workspaceSettings || {},
      emailRoutingConfigs: parsed.emailRoutingConfigs || {},
      channelRoutingConfigs: parsed.channelRoutingConfigs || {},
      providerHealthMetrics: parsed.providerHealthMetrics || {},
      routingDecisions: Array.isArray(parsed.routingDecisions) ? parsed.routingDecisions : [],
      dispatchIdempotencyLedger: parsed.dispatchIdempotencyLedger || {},
      mailboxMessages: Array.isArray(parsed.mailboxMessages) ? parsed.mailboxMessages : [],
      razorpaySubscriptionEvents: Array.isArray(parsed.razorpaySubscriptionEvents)
        ? parsed.razorpaySubscriptionEvents
        : [],
      razorpayPlanIds: parsed.razorpayPlanIds || {},
      outboxQueue: Array.isArray(parsed.outboxQueue) ? parsed.outboxQueue : [],
      automationWorkflows: Array.isArray(parsed.automationWorkflows) ? parsed.automationWorkflows : [],
      automationExecutionLogs: Array.isArray(parsed.automationExecutionLogs) ? parsed.automationExecutionLogs : [],
      emailIntelligenceReports: Array.isArray(parsed.emailIntelligenceReports) ? parsed.emailIntelligenceReports : [],
      securityIncidents: Array.isArray(parsed.securityIncidents) ? parsed.securityIncidents : [],
      inboundRules: Array.isArray(parsed.inboundRules) ? parsed.inboundRules : [],
      organizationBranding: parsed.organizationBranding || {},
      supportTickets: Array.isArray(parsed.supportTickets) ? parsed.supportTickets : [],
      aiAgents: Array.isArray(parsed.aiAgents) ? parsed.aiAgents : [],
      aiAgentTasks: Array.isArray(parsed.aiAgentTasks) ? parsed.aiAgentTasks : [],
      aiAgentAuditLogs: Array.isArray(parsed.aiAgentAuditLogs) ? parsed.aiAgentAuditLogs : [],
      sreSlos: Array.isArray(parsed.sreSlos) ? parsed.sreSlos : [],
      pushSubscriptions: Array.isArray(parsed.pushSubscriptions) ? parsed.pushSubscriptions : [],
      customFestivals: Array.isArray(parsed.customFestivals) ? parsed.customFestivals : [],
      festivalOverrides: parsed.festivalOverrides || {},
      userFestivalPreferences: parsed.userFestivalPreferences || {},
      festivalSyncLogs: Array.isArray(parsed.festivalSyncLogs) ? parsed.festivalSyncLogs : [],
      festivalAdminAuditLogs: Array.isArray(parsed.festivalAdminAuditLogs)
        ? parsed.festivalAdminAuditLogs
        : [],
      authUsers: parsed.authUsers || {},
      userSessions: Array.isArray(parsed.userSessions) ? parsed.userSessions : [],
      authActionTokens: Array.isArray(parsed.authActionTokens) ? parsed.authActionTokens : [],
      hostedMailboxes: Array.isArray(parsed.hostedMailboxes) ? parsed.hostedMailboxes : [],
      mmdServiceConfigs: parsed.mmdServiceConfigs || {},
      workspacePermissions: Array.isArray(parsed.workspacePermissions) ? parsed.workspacePermissions : [],
      legacyAutomations: Array.isArray(parsed.legacyAutomations) ? parsed.legacyAutomations : [],
      stagedAttachments: Array.isArray(parsed.stagedAttachments) ? parsed.stagedAttachments : [],
      customImapFolders: parsed.customImapFolders || {},
      nextImapUidByOwner: parsed.nextImapUidByOwner || {},
      imapUidValidityByOwner: parsed.imapUidValidityByOwner || {},
      authMailRetryQueue: Array.isArray(parsed.authMailRetryQueue) ? parsed.authMailRetryQueue : [],
      providerDailyUsage:
        parsed.providerDailyUsage && typeof parsed.providerDailyUsage === 'object'
          ? parsed.providerDailyUsage
          : {},
      dbProjects: Array.isArray(parsed.dbProjects) ? parsed.dbProjects : [],
      dbTables: Array.isArray(parsed.dbTables) ? parsed.dbTables : [],
      dbRows: parsed.dbRows && typeof parsed.dbRows === 'object' ? parsed.dbRows : {},
      dbApiKeys: Array.isArray(parsed.dbApiKeys) ? parsed.dbApiKeys : [],
      dbApiLogs: Array.isArray(parsed.dbApiLogs) ? parsed.dbApiLogs : [],
      storageBuckets: Array.isArray(parsed.storageBuckets) ? parsed.storageBuckets : [],
      storageObjects: Array.isArray(parsed.storageObjects) ? parsed.storageObjects : [],
      realtimeChannels: Array.isArray(parsed.realtimeChannels) ? parsed.realtimeChannels : [],
      realtimeEvents: Array.isArray(parsed.realtimeEvents) ? parsed.realtimeEvents : [],
      edgeFunctions: Array.isArray(parsed.edgeFunctions) ? parsed.edgeFunctions : [],
      edgeFunctionLogs: Array.isArray(parsed.edgeFunctionLogs) ? parsed.edgeFunctionLogs : [],
      vectorCollections: Array.isArray(parsed.vectorCollections) ? parsed.vectorCollections : [],
      vectorEmbeddings: Array.isArray(parsed.vectorEmbeddings) ? parsed.vectorEmbeddings : [],
      connectorInstallations: Array.isArray(parsed.connectorInstallations)
        ? parsed.connectorInstallations
        : [],
      customConnectors: Array.isArray(parsed.customConnectors) ? parsed.customConnectors : [],
      cloudBackups: Array.isArray(parsed.cloudBackups) ? parsed.cloudBackups : [],
      migrationJobs: Array.isArray(parsed.migrationJobs) ? parsed.migrationJobs : [],
      accountDeletionJobs: Array.isArray(parsed.accountDeletionJobs) ? parsed.accountDeletionJobs : [],
      mcpAuditLogs: Array.isArray(parsed.mcpAuditLogs) ? parsed.mcpAuditLogs : [],
      serviceUsageRecords: Array.isArray(parsed.serviceUsageRecords) ? parsed.serviceUsageRecords : [],
      mcpOAuthClients: Array.isArray(parsed.mcpOAuthClients) ? parsed.mcpOAuthClients : [],
      mcpOAuthCodes: Array.isArray(parsed.mcpOAuthCodes) ? parsed.mcpOAuthCodes : [],
      mcpOAuthTokens: Array.isArray(parsed.mcpOAuthTokens) ? parsed.mcpOAuthTokens : [],
    };
  } catch (err) {
    storeLoadError = err instanceof Error ? err.message.slice(0, 160) : 'Failed to parse local store file';
    // Preserve unreadable/corrupt file rather than silently overwriting potentially recoverable data.
    try {
      if (fs.existsSync(STORE_FILE)) {
        const backupPath = `${STORE_FILE}.corrupt.${Date.now()}.bak`;
        fs.copyFileSync(STORE_FILE, backupPath);
        storeLoadRecoveredCorruptBackup = path.basename(backupPath);
      }
    } catch {
      // ignore backup failure
    }
    console.error('[Varkyro Store] Failed to load store from disk:', storeLoadError);
    return createInitialStore();
  }
}

export const persistentStore: PersistedStoreSchema = loadStoreFromDisk();

const IS_RENDER_RUNTIME = Boolean(process.env.RENDER || process.env.RENDER_SERVICE_ID);
let lastPersistSucceeded = false;
let lastPersistedAtIso: string | null = null;
let lastPersistError: string | null = null;
let failedPersistCount = 0;

export interface PersistResult {
  ok: boolean;
  error?: string;
}

function writeStoreFile(): PersistResult {
  try {
    fs.mkdirSync(path.dirname(STORE_FILE), { recursive: true });
    const tmpFile = `${STORE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(persistentStore, null, 2), 'utf8');
    fs.renameSync(tmpFile, STORE_FILE);
    lastPersistSucceeded = true;
    lastPersistedAtIso = new Date().toISOString();
    lastPersistError = null;
    return { ok: true };
  } catch (err) {
    const safeMessage = err instanceof Error ? err.message.slice(0, 160) : 'Filesystem write failed';
    lastPersistSucceeded = false;
    lastPersistError = safeMessage;
    failedPersistCount += 1;
    console.error('[Varkyro Store] Failed to persist state:', lastPersistError);
    return { ok: false, error: safeMessage };
  }
}

let flushScheduled = false;
export function persistStoreSoon(): void {
  if (flushScheduled) return;
  flushScheduled = true;
  setImmediate(() => {
    flushScheduled = false;
    persistStoreNow();
  });
}

export function persistStoreNow(): PersistResult {
  return writeStoreFile();
}

export function reloadStoreFromDisk(): { ok: boolean; error?: string } {
  const reloaded = loadStoreFromDisk();
  Object.assign(persistentStore, reloaded);
  return { ok: !storeLoadError, error: storeLoadError || undefined };
}

export interface StoragePersistenceInfo {
  backend: 'local_disk_file' | 'memory_only';
  durable: false;
  ephemeral: true;
  restartRecoverable: boolean;
  isRenderRuntime: boolean;
  storeFileWritable: boolean;
  lastPersistedAtIso: string | null;
  lastPersistError: string | null;
  failedPersistCount: number;
  loadError: string | null;
  corruptBackupFile: string | null;
  note: string;
}

export function getStoragePersistenceInfo(): StoragePersistenceInfo {
  const fileExistsAndHealthy =
    (lastPersistSucceeded || fs.existsSync(STORE_FILE)) && !lastPersistError;
  const backend: StoragePersistenceInfo['backend'] = fileExistsAndHealthy
    ? 'local_disk_file'
    : 'memory_only';
  const note =
    backend === 'memory_only'
      ? 'Operating in memory only (local store file is not writable). All data will be lost on restart.'
      : IS_RENDER_RUNTIME
      ? 'Operating on ephemeral Render filesystem storage (data/varkyro-store.json). Data is NOT durable across redeploys/restarts until Supabase PostgreSQL is connected.'
      : 'Operating on local JSON file fallback (data/varkyro-store.json). Survives local process restarts, but is NOT durable for multi-instance or ephemeral cloud deployments; connect Supabase PostgreSQL for durable persistence.';
  return {
    backend,
    durable: false,
    ephemeral: true,
    restartRecoverable: backend === 'local_disk_file',
    isRenderRuntime: IS_RENDER_RUNTIME,
    storeFileWritable: !lastPersistError,
    lastPersistedAtIso,
    lastPersistError,
    failedPersistCount,
    loadError: storeLoadError,
    corruptBackupFile: storeLoadRecoveredCorruptBackup,
    note,
  };
}

export function findWorkspaceDomainByIdOrAlias(
  ownerId: string,
  idOrAlias: string
): ServerDomainRecord | undefined {
  const key = (idOrAlias || '').trim();
  if (!key) return undefined;
  return persistentStore.domains.find(
    (d) =>
      d.ownerId === ownerId &&
      (d.id === key || d.externalId === key || d.databaseId === key)
  );
}

export function resetStoreForTest(): void {
  const fresh = createInitialStore();
  Object.assign(persistentStore, fresh);
  lastPersistError = null;
  failedPersistCount = 0;
  storeLoadError = null;
  storeLoadRecoveredCorruptBackup = null;
  persistStoreNow();
}

