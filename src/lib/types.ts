export type AppView =
  | 'landing'
  | 'first-page'
  | 'login'
  | 'signup'
  | 'account'
  | 'dashboard'
  | 'features'
  | 'integrations'
  | 'trust-scale'
  | 'pricing'
  | 'about'
  | 'founder'
  | 'services'
  | 'privacy'
  | 'terms'
  | 'cookies'
  | 'acceptable-use'
  | 'security'
  | 'trust'
  | 'contact'
  | 'help'
  | 'unsubscribe'
  | 'mcp-consent'
  | 'not-found';

export type DashboardSection =
  | 'overview'
  | 'emails'
  | 'otp'
  | 'templates'
  | 'audience'
  | 'inboxes'
  | 'broadcasts'
  | 'automations'
  | 'metrics'
  | 'domains'
  | 'domain-health'
  | 'mail-infrastructure'
  | 'logs'
  | 'api-keys'
  | 'webhooks'
  | 'settings'
  | 'monitoring'
  | 'control-center'
  | 'admin'
  | 'billing'
  | 'account'
  | 'database'
  | 'storage'
  | 'realtime'
  | 'edge-functions'
  | 'vector-db'
  | 'database-api'
  | 'connectors'
  | 'developer-portal'
  | 'mcp-server'
  | 'backup-restore'
  | 'data-management';

export type AuthProviderType = 'google' | 'github' | 'email';

export interface UserSession {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string | null;
  emailVerified?: boolean;
  workspaceName: string;
  provider: AuthProviderType;
  mode: 'varkyro';
  createdAtIso?: string;
  isAdmin?: boolean;
  totpEnabled?: boolean;
  hasPassword?: boolean;
}

export type DnsRecordStatus = 'Pending' | 'Checking' | 'Verified' | 'Not Started' | 'Failed';

export interface DnsRecordItem {
  id: string;
  category: 'DKIM' | 'SPF' | 'A_RECORD' | 'DMARC' | 'MX';
  type: 'TXT' | 'CNAME' | 'A' | 'MX';
  name: string;
  content: string;
  ttl: string;
  priority?: string;
  status: DnsRecordStatus;
}

export type DomainStatus = 'pending' | 'checking' | 'verified' | 'failed';

export interface DomainRecord {
  id: string;
  ownerId: string;
  domainName: string;
  region: string;
  status: DomainStatus;
  enableSending: boolean;
  enableReceiving: boolean;
  records: DnsRecordItem[];
  createdAtIso: string;
  updatedAtIso: string;
}

export interface DomainDnsCheckResponse {
  domain: string;
  checkedBy?: string;
  verified: boolean;
  records: {
    txtCount: number;
    mxCount: number;
    aCount: number;
  };
  checks: {
    dkim: boolean;
    spf: boolean;
    dmarc: boolean;
    mx: boolean;
    aRecord: boolean;
  };
  dkimPresent: boolean;
  checkedAt: string;
}

export interface ApiKeyRecord {
  id: string;
  ownerId: string;
  name: string;
  prefix: string;
  permission: 'full_access' | 'sending_access';
  domainScope: string;
  rateLimitRpm?: number;
  lastUsedAtIso?: string;
  createdAtIso: string;
}

export interface InboxRecord {
  id: string;
  ownerId: string;
  address: string;
  displayName: string;
  localPart?: string;
  domainName: string;
  aliases?: string[];
  forwardTo?: string[];
  suspended?: boolean;
  storageUsedBytes?: number;
  quotaBytes?: number;
  createdAtIso: string;
}

export type EmailDeliveryStatus =
  | 'Accepted'
  | 'Queued'
  | 'Queued (Sandbox)'
  | 'Processing'
  | 'Sent'
  | 'Delivered'
  | 'Opened'
  | 'Clicked'
  | 'Deferred'
  | 'Bounced'
  | 'Complained'
  | 'Rejected'
  | 'Failed'
  | 'Received';

export interface EmailAttachmentInput {
  filename: string;
  contentType?: string;
  contentBase64: string;
}

export interface EmailLogRecord {
  id: string;
  ownerId: string;
  direction?: 'sending' | 'receiving';
  fromAddress: string;
  toAddress: string;
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  subject: string;
  status: EmailDeliveryStatus;
  provider?: string;
  configured?: boolean;
  message?: string;
  externalMessageId?: string;
  attachmentCount?: number;
  region: string;
  strictResidency?: boolean;
  routing?: {
    requestedRegion: string;
    effectiveRegion: string;
    provider: string;
    fallbackApplied: boolean;
    strictResidency: boolean;
  };
  latencyMs: number;
  apiKeyPrefix?: string;
  createdAtIso: string;
}

export type OtpChannel = 'email' | 'whatsapp' | 'sms' | 'totp';
export type OtpPurpose = 'login' | 'verification' | 'password_reset' | 'action';
export type OtpStatus = 'Pending' | 'Verified' | 'Expired' | 'Locked';

export interface OtpCodeRecord {
  id: string;
  ownerId: string;
  recipient: string;
  channel: OtpChannel;
  purpose?: OtpPurpose;
  code?: string;
  status: OtpStatus;
  deliveryStatus?: string;
  attempts?: number;
  maxAttempts?: number;
  attemptsRemaining?: number;
  expiresAtIso: string;
  verifiedAtIso?: string;
  createdAtIso: string;
}

export type MmdServiceKey =
  | 'email'
  | 'otp'
  | 'domain'
  | 'api'
  | 'analytics'
  | 'automation'
  | 'saas';

export interface MmdConfigRecord {
  id: string;
  ownerId: string;
  serviceKey: MmdServiceKey;
  enabled: boolean;
  region: string;
  rateLimitRpm: number;
  updatedAtIso: string;
}

export type MemberRole = 'owner' | 'admin' | 'developer' | 'viewer';

export interface PermissionRecord {
  id: string;
  ownerId: string;
  memberEmail: string;
  memberName: string;
  role: MemberRole;
  status: 'active' | 'invited';
  createdAtIso: string;
}

export type AutomationTrigger =
  | 'domain.verified'
  | 'email.bounced'
  | 'otp.expired'
  | 'api.threshold';
export type AutomationAction = 'send_email' | 'dispatch_webhook' | 'issue_otp';

export interface AutomationRuleRecord {
  id: string;
  ownerId: string;
  name: string;
  triggerEvent: AutomationTrigger;
  actionType: AutomationAction;
  target: string;
  enabled: boolean;
  executionsCount: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface WebhookEndpointRecord {
  id: string;
  ownerId: string;
  url: string;
  events: string[];
  signingPrefix: string;
  active: boolean;
  lastStatusCode: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export type TemplateCategory = 'transactional' | 'otp' | 'digest';

export interface EmailTemplateVersionEntry {
  version: number;
  name: string;
  subject: string;
  bodyPreview: string;
  html?: string;
  updatedAtIso: string;
}

export interface EmailTemplateRecord {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  subject: string;
  bodyPreview: string;
  html?: string;
  variables?: string[];
  version?: number;
  versionHistory?: EmailTemplateVersionEntry[];
  category: TemplateCategory;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface AudienceContactRecord {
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

export interface AudiencePropertyRecord {
  id: string;
  ownerId: string;
  key: string;
  label: string;
  type: 'string' | 'number' | 'boolean';
  defaultValue: string;
  createdAtIso: string;
}

export interface AudienceSegmentRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  createdAtIso: string;
}

export interface AudienceTopicRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  visibility: 'public' | 'private';
  defaultOptIn: boolean;
  createdAtIso: string;
}

export interface BroadcastRecord {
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

export interface SuppressionRecord {
  id: string;
  ownerId: string;
  email: string;
  reason: 'hard_bounce' | 'spam_complaint' | 'manual_unsubscribe';
  createdAtIso: string;
}

export interface AudienceSnapshot {
  contacts: AudienceContactRecord[];
  properties: AudiencePropertyRecord[];
  segments: AudienceSegmentRecord[];
  topics: AudienceTopicRecord[];
  suppressions: SuppressionRecord[];
  broadcasts: BroadcastRecord[];
}

export type IntegrationCategory = 'email' | 'messaging' | 'infrastructure' | 'developer';

export interface IntegrationStatusRecord {
  key: string;
  name: string;
  category: IntegrationCategory | (string & {});
  description: string;
  status: 'Configured' | 'Not Connected' | 'Setup Required';
  configured: boolean;
  detail: string;
  envRequired: string[];
}

export interface WorkspaceSettingsRecord {
  ownerId: string;
  workspaceName: string;
  mfaEnforced: boolean;
  unsubscribeTitle: string;
  unsubscribeSubtitle: string;
  unsubscribeShowTopics: boolean;
  customProviderConfig: {
    activeEmailAdapter: 'auto' | 'resend' | 'brevo' | 'smtp' | 'sandbox';
  };
  updatedAtIso: string;
}

export interface AnalyticsSummarySnapshot {
  ownerId: string;
  totalSent: number;
  hasData: boolean;
  deliverabilityRate: number | null;
  bounceRate: number;
  complaintRate: number;
  openRate: number | null;
  clickRate: number;
  medianLatencyMs: number;
  retentionDays: number;
  generatedAt: string;
}

export type StorageAssetCategory =
  | 'logo'
  | 'screenshot'
  | 'attachment'
  | 'user_upload'
  | 'static_asset';

export interface StorageAssetRecord {
  id: string;
  ownerId: string;
  category: StorageAssetCategory;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  checksumSha256: string;
  storagePath: string;
  createdAtIso: string;
}

export type BackgroundJobType =
  | 'email_send'
  | 'otp_generate'
  | 'dns_verify'
  | 'webhook_dispatch'
  | 'scheduled_digest';

export type BackgroundJobStatus =
  | 'queued'
  | 'processing'
  | 'completed'
  | 'retrying'
  | 'failed';

export interface BackgroundJobRecord {
  id: string;
  ownerId: string;
  jobType: BackgroundJobType;
  status: BackgroundJobStatus;
  attempts: number;
  maxAttempts: number;
  lastError?: string;
  payloadSummary: string;
  scheduledForIso: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServiceHealthItem {
  name: string;
  status: 'operational' | 'degraded' | 'down';
  latencyMs: number;
  uptimePercent: number;
  region: string;
}

export interface MonitoringSnapshot {
  status: 'operational' | 'degraded';
  uptimeSeconds: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  errorRatePercent: number;
  requestsLastWindow: number;
  queueDepth: {
    queued: number;
    retrying: number;
    failed: number;
    completed: number;
  };
  memoryMb: number;
  services: ServiceHealthItem[];
  recentErrors: Array<{
    id: string;
    route: string;
    statusCode: number;
    message: string;
    timestampIso: string;
  }>;
  timestampIso: string;
}

export interface AuditLogEntry {
  id: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  timestampIso: string;
}

export interface AdminOverviewSnapshot {
  totalWorkersOnline: number;
  totalStorageBytes: number;
  queueCompletedCount: number;
  queueFailedCount: number;
  auditLogs: AuditLogEntry[];
}

export type MmdOrchestratedServiceKey =
  | 'authentication'
  | 'users'
  | 'email'
  | 'otp'
  | 'domain'
  | 'domain-health'
  | 'dns'
  | 'api'
  | 'analytics'
  | 'automation'
  | 'notifications'
  | 'webhooks'
  | 'security'
  | 'devtools'
  | 'admin'
  | 'monitoring'
  | 'audit'
  | 'backup';

export interface MmdServiceReport {
  key: MmdOrchestratedServiceKey;
  name: string;
  category: 'Core' | 'Security' | 'Delivery' | 'Operations';
  status: 'operational' | 'degraded' | 'paused';
  latencyMs: number;
  uptimePercent: number;
  eventsHandled: number;
  summaryMetric: string;
  targetSection: DashboardSection;
  configKey?: MmdServiceKey;
  lastHeartbeatIso: string;
}

export interface MmdActivityEvent {
  id: string;
  service: MmdOrchestratedServiceKey;
  action: string;
  detail: string;
  severity: 'info' | 'success' | 'warning' | 'error';
  actor: string;
  timestampIso: string;
}

export interface MmdControlPlaneSnapshot {
  engine: string;
  architecture: 'central-control-plane';
  platformStatus: 'operational' | 'degraded';
  serverHealth: {
    uptimeSeconds: number;
    memoryMb: number;
    p50LatencyMs: number;
    p95LatencyMs: number;
    errorRatePercent: number;
    requestsLastWindow: number;
  };
  queueStatus: {
    queued: number;
    retrying: number;
    failed: number;
    completed: number;
  };
  services: MmdServiceReport[];
  recentErrors: Array<{
    id: string;
    route: string;
    statusCode: number;
    message: string;
    timestampIso: string;
  }>;
  timeline: MmdActivityEvent[];
  timestampIso: string;
}

export type BillingCycle = 'monthly';
export type PaymentMode = 'subscription';

export interface PricingPlanRecord {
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

export interface BillingSubscriptionRecord {
  id: string;
  ownerId: string;
  planSlug: string;
  planName: string;
  billingCycle: BillingCycle;
  status:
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
  razorpaySubscriptionId?: string;
  razorpayPlanId?: string;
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

export interface BillingPaymentRecord {
  id: string;
  ownerId: string;
  planSlug: string;
  planName: string;
  paymentMode: PaymentMode;
  billingCycle: BillingCycle;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  amountMinor: number;
  amountFormatted: string;
  currency: string;
  status: 'captured' | 'refunded' | 'failed';
  signatureVerified: boolean;
  createdAtIso: string;
}

export interface BillingInvoiceRecord {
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

export interface BillingRefundRecord {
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
  ownerEmail?: string;
  planName?: string;
  razorpayPaymentId?: string;
  createdAtIso: string;
}

export interface BillingProfileRecord {
  ownerId: string;
  billingEmail: string;
  billingAddress: string;
  taxIdGstin: string;
  updatedAtIso: string;
}

export interface RazorpayCheckoutOrder {
  mode: 'live' | 'sandbox';
  keyId?: string;
  orderId: string;
  subscriptionId?: string;
  planSlug: string;
  planName: string;
  paymentMode: PaymentMode;
  billingCycle: BillingCycle;
  amountMinor: number;
  amountFormatted: string;
  currency: string;
  previewPaymentId?: string;
  previewSignature?: string;
}

export interface BillingSummarySnapshot {
  subscription: BillingSubscriptionRecord;
  billingProfile: BillingProfileRecord;
  payments: BillingPaymentRecord[];
  invoices: BillingInvoiceRecord[];
  refunds: BillingRefundRecord[];
  razorpayMode: 'live' | 'sandbox';
}

export type DomainHealthCategory = 'SPF' | 'DKIM' | 'DMARC' | 'MX' | 'EDGE' | 'TLS';

export interface DomainHealthCheckItem {
  category: DomainHealthCategory;
  label: string;
  status: 'pass' | 'warning' | 'fail' | 'info';
  weight: number;
  earned: number;
  detectedValue: string;
  expectedValue: string;
  recommendation: string;
}

export interface DomainHealthReport {
  id: string;
  ownerId: string;
  domainId?: string;
  domain: string;
  overallScore: number;
  grade: 'Optimal' | 'Good' | 'Needs Attention' | 'Critical';
  summary: string;
  methodologyNote: string;
  checks: DomainHealthCheckItem[];
  warnings: string[];
  recommendations: string[];
  dnsTimingsMs: number;
  scannedAtIso: string;
}

export interface WebhookEventRecord {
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

export interface RegionMetadataItem {
  id: string;
  label: string;
  city: string;
  countryCode: string;
  residencyZone: 'US' | 'EU' | 'APAC' | 'LATAM';
  endpointHint: string;
}

export interface WhatsappProviderStatusRecord {
  id: 'meta' | 'aisensy' | 'twilio_sandbox';
  name: string;
  configured: boolean;
  active: boolean;
  sandboxOnly: boolean;
  statusLabel: string;
  envRequired: string[];
  freeTierNote: string;
  planWarning?: string;
  webhookPath: string;
}

export interface MetaOnboardingChecklistRecord {
  id: string;
  label: string;
  configured: boolean;
  envHint?: string;
  description: string;
}

export interface WhatsappStatusSnapshot {
  configured: boolean;
  statusLabel: string;
  consentsCount: number;
  envRequired: string[];
  activeProvider?: 'meta' | 'aisensy' | 'twilio_sandbox';
  providers?: WhatsappProviderStatusRecord[];
  metaChecklist?: MetaOnboardingChecklistRecord[];
}

export interface WhatsappConsentRecord {
  id: string;
  ownerId: string;
  phone: string;
  optedIn: boolean;
  source: string;
  updatedAtIso: string;
}

export interface WhatsappMessageRecord {
  id: string;
  ownerId: string;
  provider: 'meta' | 'aisensy' | 'twilio_sandbox';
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

export interface SystemNotificationRecord {
  id: string;
  ownerId: string;
  eventType: string;
  recipient: string;
  subject: string;
  status: string;
  provider: string;
  createdAtIso: string;
}

