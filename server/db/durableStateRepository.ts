import crypto from 'node:crypto';
import { getSupabaseClient, isValidUuid, resolveProfileIdByExternalUid } from './supabaseClient.ts';
import { hydratePlatformStateFromSupabase } from './platformDurableRepository.ts';
import {
  persistentStore,
  persistStoreNow,
  type ServerApiKeyEntry,
  type ServerAuthUser,
  type ServerBillingPayment,
  type ServerBillingRefund,
  type ServerBillingSubscription,
  type ServerDomainRecord,
  type ServerOtpChallengeRecord,
  type ServerUserSessionRecord,
} from '../store.ts';

export interface DurableWriteResult {
  ok: boolean;
  skipped?: boolean;
  error?: string;
}

export interface DurableHydrationReport {
  ok: boolean;
  status: 'hydrated' | 'skipped_unconfigured' | 'error';
  loaded: {
    users: number;
    sessions: number;
    subscriptions: number;
    payments: number;
    refunds: number;
    suppressions: number;
    apiKeys: number;
    otpChallenges: number;
    consents: number;
  };
  error?: string;
}

/**
 * Returns true when Supabase is configured AND durable persistence is active.
 * Callers use this to fail closed instead of silently ignoring DB write failures.
 */
export function isDurableDbConfigured(): boolean {
  return Boolean(getSupabaseClient());
}

function logDurableError(op: string, err: unknown): string {
  const msg =
    typeof err === 'object' && err !== null && 'message' in err
      ? String((err as { message: unknown }).message)
      : err instanceof Error
      ? err.message
      : String(err);
  console.error(`[DurableDB:${op}] Write failed:`, msg);
  return msg;
}

async function resolveOrEnsureProfileId(
  userOrUid: string | ServerAuthUser
): Promise<{ profileId: string | null; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { profileId: null };
  const externalUid = typeof userOrUid === 'string' ? userOrUid : userOrUid.uid;
  const resolved = await resolveProfileIdByExternalUid(externalUid);
  if (resolved.profileId && isValidUuid(resolved.profileId)) {
    return { profileId: resolved.profileId };
  }
  const userObj =
    typeof userOrUid === 'string' ? persistentStore.authUsers[externalUid] : userOrUid;
  if (!userObj) {
    return { profileId: null, error: resolved.errorMessage || `Profile not found for ${externalUid}` };
  }
  const generatedId = crypto.randomUUID();
  const { data, error } = await client
    .from('profiles')
    .upsert(
      {
        id: generatedId,
        external_uid: userObj.uid,
        email: userObj.email,
        display_name: userObj.displayName,
        workspace_name: userObj.workspaceName,
        auth_provider: userObj.authProvider,
        password_hash: userObj.passwordHash ?? null,
        email_verified: userObj.emailVerified,
        totp_secret_encrypted: userObj.totpSecretEncrypted ?? null,
        totp_enabled: userObj.totpEnabled,
        backup_codes_hashes: userObj.backupCodeHashes || [],
        failed_login_attempts: userObj.failedLoginAttempts || 0,
        locked_until: userObj.lockedUntilIso ?? null,
        deleted_at: userObj.deletedAtIso ?? null,
        welcome_email_sent_at: userObj.welcomeEmailSentAtIso ?? null,
        updated_at: userObj.updatedAtIso,
      },
      { onConflict: 'external_uid' }
    )
    .select('id')
    .maybeSingle();
  if (error) {
    return { profileId: null, error: logDurableError('resolveOrEnsureProfileId', error) };
  }
  const id = data && typeof (data as { id?: unknown }).id === 'string' ? (data as { id: string }).id : generatedId;
  return { profileId: id };
}

const HYDRATION_PAGE_SIZE = 1000;

async function fetchAllRows<T = Record<string, unknown>>(
  buildQuery: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>
): Promise<{ data: T[]; error: unknown }> {
  const rows: T[] = [];
  let offset = 0;
  for (;;) {
    const { data, error } = await buildQuery(offset, offset + HYDRATION_PAGE_SIZE - 1);
    if (error) {
      return { data: rows, error };
    }
    const page = Array.isArray(data) ? (data as T[]) : [];
    rows.push(...page);
    if (page.length < HYDRATION_PAGE_SIZE) {
      break;
    }
    offset += HYDRATION_PAGE_SIZE;
  }
  return { data: rows, error: null };
}

/**
 * Hydrates in-memory/local store from PostgreSQL/Supabase on startup so a redeploy
 * on an ephemeral disk restores users, password hashes, sessions, API keys,
 * subscriptions, payments, refunds, suppressions, OTP challenges, and consents immediately.
 */
export async function hydrateStoreFromSupabase(
  clientOverride?: ReturnType<typeof getSupabaseClient>
): Promise<DurableHydrationReport> {
  const client = clientOverride ?? getSupabaseClient();
  const emptyCounts = {
    users: 0,
    sessions: 0,
    subscriptions: 0,
    payments: 0,
    refunds: 0,
    suppressions: 0,
    apiKeys: 0,
    otpChallenges: 0,
    consents: 0,
  };
  if (!client) {
    return { ok: true, status: 'skipped_unconfigured', loaded: emptyCounts };
  }

  try {
    const [
      profilesRes,
      identitiesRes,
      sessionsRes,
      subsRes,
      paymentsRes,
      refundsRes,
      suppRes,
      apiKeysRes,
      otpRes,
      consentsRes,
      domainsRes,
      dnsRes,
      templatesRes,
      webhooksRes,
      emailLogsRes,
      domainHealthRes,
    ] = await Promise.all([
      fetchAllRows((from, to) => client.from('profiles').select('*').order('id', { ascending: true }).range(from, to)),
      fetchAllRows((from, to) => client.from('user_identities').select('*').order('id', { ascending: true }).range(from, to)),
      fetchAllRows((from, to) => client.from('user_sessions').select('*').is('revoked_at', null).order('id', { ascending: true }).range(from, to)),
      fetchAllRows((from, to) => client.from('durable_subscriptions').select('*').order('id', { ascending: true }).range(from, to)),
      fetchAllRows((from, to) => client.from('durable_billing_payments').select('*').order('id', { ascending: true }).range(from, to)),
      fetchAllRows((from, to) => client.from('durable_billing_refunds').select('*').order('id', { ascending: true }).range(from, to)),
      fetchAllRows((from, to) => client.from('durable_suppressions').select('*').order('id', { ascending: true }).range(from, to)),
      fetchAllRows((from, to) => client.from('api_keys_durable').select('*').is('revoked_at', null).order('id', { ascending: true }).range(from, to)),
      fetchAllRows((from, to) => client.from('durable_otp_challenges').select('*').order('id', { ascending: true }).range(from, to)),
      fetchAllRows((from, to) => client.from('durable_consents').select('*').order('id', { ascending: true }).range(from, to)),
      fetchAllRows((from, to) => client.from('domains').select('*').order('id', { ascending: true }).range(from, to)),
      fetchAllRows((from, to) => client.from('dns_records').select('*').order('id', { ascending: true }).range(from, to)),
      fetchAllRows((from, to) => client.from('templates').select('*').order('id', { ascending: true }).range(from, to)),
      fetchAllRows((from, to) => client.from('webhooks').select('*').order('id', { ascending: true }).range(from, to)),
      fetchAllRows((from, to) => client.from('email_logs').select('*').order('created_at', { ascending: false }).range(from, to)),
      fetchAllRows((from, to) => client.from('domain_health_reports').select('*').order('scanned_at', { ascending: false }).range(from, to)),
    ]);

    const errors: string[] = [];
    for (const [name, res] of [
      ['profiles', profilesRes],
      ['user_identities', identitiesRes],
      ['user_sessions', sessionsRes],
      ['durable_subscriptions', subsRes],
      ['durable_billing_payments', paymentsRes],
      ['durable_billing_refunds', refundsRes],
      ['durable_suppressions', suppRes],
      ['api_keys_durable', apiKeysRes],
      ['durable_otp_challenges', otpRes],
      ['durable_consents', consentsRes],
    ] as const) {
      if (res.error) {
        errors.push(`${name}: ${logDurableError(`hydrate:${name}`, res.error)}`);
      }
    }
    for (const [name, res] of [
      ['domains', domainsRes],
      ['dns_records', dnsRes],
      ['templates', templatesRes],
      ['webhooks', webhooksRes],
      ['email_logs', emailLogsRes],
      ['domain_health_reports', domainHealthRes],
    ] as const) {
      if (res.error) {
        const msg = String((res.error as { message?: unknown })?.message || res.error || '');
        if (!/does not exist|schema cache|relation/i.test(msg)) {
          errors.push(`${name}: ${logDurableError(`hydrate:${name}`, res.error)}`);
        }
      }
    }

    const loaded = { ...emptyCounts };
    const profileUidToExternal = new Map<string, string>();
    const identitiesByOwner = new Map<string, ServerAuthUser['identities']>();

    if (!identitiesRes.error && Array.isArray(identitiesRes.data)) {
      for (const row of identitiesRes.data as Array<Record<string, unknown>>) {
        const oid = String(row.owner_id || '');
        if (!oid) continue;
        const arr = identitiesByOwner.get(oid) || [];
        arr.push({
          provider: String(row.provider || 'email') as 'google' | 'github' | 'email',
          subject: String(row.provider_subject || ''),
          email: String(row.provider_email || '').toLowerCase(),
          emailVerified: Boolean(row.email_verified),
          linkedAtIso: String(row.linked_at || new Date().toISOString()),
        });
        identitiesByOwner.set(oid, arr);
      }
    }

    if (!profilesRes.error && Array.isArray(profilesRes.data)) {
      for (const row of profilesRes.data as Array<Record<string, unknown>>) {
        const profileId = String(row.id || '');
        const externalUid = String(row.external_uid || profileId);
        if (!externalUid || !row.email) continue;
        profileUidToExternal.set(profileId, externalUid);
        const existing = persistentStore.authUsers[externalUid];
        persistentStore.authUsers[externalUid] = {
          uid: externalUid,
          email: String(row.email).toLowerCase(),
          displayName: String(row.display_name || existing?.displayName || String(row.email).split('@')[0]),
          workspaceName: String(row.workspace_name || existing?.workspaceName || 'workspace.app'),
          authProvider: String(row.auth_provider || existing?.authProvider || 'email') as
            | 'google'
            | 'github'
            | 'email',
          passwordHash: typeof row.password_hash === 'string' ? row.password_hash : existing?.passwordHash,
          picture: existing?.picture,
          emailVerified: Boolean(row.email_verified ?? existing?.emailVerified ?? false),
          totpSecretEncrypted:
            typeof row.totp_secret_encrypted === 'string'
              ? row.totp_secret_encrypted
              : existing?.totpSecretEncrypted,
          totpEnabled: Boolean(row.totp_enabled ?? existing?.totpEnabled ?? false),
          backupCodeHashes: Array.isArray(row.backup_codes_hashes)
            ? (row.backup_codes_hashes as string[])
            : existing?.backupCodeHashes || [],
          failedLoginAttempts: Number(row.failed_login_attempts ?? existing?.failedLoginAttempts ?? 0),
          lockedUntilIso: typeof row.locked_until === 'string' ? row.locked_until : existing?.lockedUntilIso,
          identities: identitiesByOwner.get(profileId) || existing?.identities || [],
          createdAtIso: String(row.created_at || existing?.createdAtIso || new Date().toISOString()),
          updatedAtIso: String(row.updated_at || existing?.updatedAtIso || new Date().toISOString()),
          deletedAtIso: typeof row.deleted_at === 'string' ? row.deleted_at : existing?.deletedAtIso,
          welcomeEmailSentAtIso:
            typeof row.welcome_email_sent_at === 'string'
              ? row.welcome_email_sent_at
              : existing?.welcomeEmailSentAtIso,
        };
        loaded.users += 1;
      }
    }

    if (!sessionsRes.error && Array.isArray(sessionsRes.data)) {
      const existingHashes = new Set(persistentStore.userSessions.map((s) => s.tokenHash));
      for (const row of sessionsRes.data as Array<Record<string, unknown>>) {
        const tokenHash = String(row.token_hash || '');
        if (!tokenHash || existingHashes.has(tokenHash)) continue;
        const ownerId = profileUidToExternal.get(String(row.owner_id || '')) || String(row.owner_id || '');
        const sess: ServerUserSessionRecord = {
          id: String(row.id || ''),
          ownerId,
          tokenHash,
          refreshTokenHash:
            typeof row.refresh_token_hash === 'string' ? row.refresh_token_hash : undefined,
          previousRefreshTokenHash:
            typeof row.previous_refresh_token_hash === 'string'
              ? row.previous_refresh_token_hash
              : undefined,
          refreshTokenExpiresAtIso:
            typeof row.refresh_token_expires_at === 'string'
              ? row.refresh_token_expires_at
              : undefined,
          accessExpiresAtIso:
            typeof row.access_expires_at === 'string' ? row.access_expires_at : undefined,
          tokenFamilyId:
            typeof row.token_family_id === 'string' ? row.token_family_id : undefined,
          deviceLabel: String(row.device_label || 'Browser session'),
          ipAddress: String(row.ip_address || '0.0.0.0'),
          userAgent: String(row.user_agent || ''),
          authMethod: String(row.auth_method || 'email'),
          createdAtIso: String(row.created_at || new Date().toISOString()),
          lastSeenAtIso: String(row.last_seen_at || new Date().toISOString()),
          expiresAtIso: String(row.expires_at || new Date().toISOString()),
          revokedReason:
            typeof row.revoked_reason === 'string' ? row.revoked_reason : undefined,
          revokedBy: typeof row.revoked_by === 'string' ? row.revoked_by : undefined,
        };
        persistentStore.userSessions.push(sess);
        loaded.sessions += 1;
      }
    }

    if (!subsRes.error && Array.isArray(subsRes.data)) {
      for (const row of subsRes.data as Array<Record<string, unknown>>) {
        const ownerUid = String(row.external_owner_uid || profileUidToExternal.get(String(row.owner_id || '')) || '');
        if (!ownerUid) continue;
        persistentStore.workspaceSubscriptions[ownerUid] = {
          id: String(row.id || `sub_${ownerUid}`),
          ownerId: ownerUid,
          planSlug: String(row.plan_slug || 'free'),
          planName: String(row.plan_name || 'Free'),
          billingCycle: 'monthly',
          status: String(row.status || 'active') as ServerBillingSubscription['status'],
          razorpaySubscriptionId:
            typeof row.razorpay_subscription_id === 'string' ? row.razorpay_subscription_id : undefined,
          razorpayPlanId: typeof row.razorpay_plan_id === 'string' ? row.razorpay_plan_id : undefined,
          emailsLimit: row.emails_limit === null || row.emails_limit === undefined ? null : Number(row.emails_limit),
          emailsUsed: Number(row.emails_used || 0),
          dailyLimit: row.daily_limit === null || row.daily_limit === undefined ? null : Number(row.daily_limit),
          sandboxUsedToday: Number(row.sandbox_used_today || 0),
          sandboxUsageDate: String(row.sandbox_usage_date || new Date().toISOString().slice(0, 10)),
          sandboxOnly: Boolean(row.sandbox_only),
          domainsLimit:
            row.domains_limit === null || row.domains_limit === undefined ? null : Number(row.domains_limit),
          mailboxesLimit:
            row.mailboxes_limit === null || row.mailboxes_limit === undefined ? null : Number(row.mailboxes_limit),
          storageLimitBytes:
            row.storage_limit_bytes === null || row.storage_limit_bytes === undefined
              ? null
              : Number(row.storage_limit_bytes),
          currentPeriodStartIso: String(row.current_period_start || new Date().toISOString()),
          currentPeriodEndIso: String(row.current_period_end || new Date().toISOString()),
          updatedAtIso: String(row.updated_at || new Date().toISOString()),
        };
        loaded.subscriptions += 1;
      }
    }

    if (!paymentsRes.error && Array.isArray(paymentsRes.data)) {
      const seen = new Set(persistentStore.billingPaymentsStore.map((p) => p.id));
      for (const row of paymentsRes.data as Array<Record<string, unknown>>) {
        const id = String(row.id || '');
        if (!id || seen.has(id)) continue;
        persistentStore.billingPaymentsStore.push({
          id,
          ownerId: String(row.external_owner_uid || profileUidToExternal.get(String(row.owner_id || '')) || ''),
          planSlug: String(row.plan_slug || 'free'),
          planName: String(row.plan_name || 'Free'),
          paymentMode: 'subscription',
          billingCycle: 'monthly',
          razorpayOrderId: String(row.razorpay_order_id || ''),
          razorpayPaymentId: String(row.razorpay_payment_id || ''),
          amountMinor: Number(row.amount_minor || 0),
          amountFormatted: String(row.amount_formatted || ''),
          currency: String(row.currency || 'INR'),
          status: String(row.status || 'captured') as 'captured' | 'refunded' | 'failed',
          signatureVerified: Boolean(row.signature_verified),
          createdAtIso: String(row.created_at || new Date().toISOString()),
        });
        loaded.payments += 1;
      }
    }

    if (!refundsRes.error && Array.isArray(refundsRes.data)) {
      const seen = new Set(persistentStore.billingRefundsStore.map((r) => r.id));
      for (const row of refundsRes.data as Array<Record<string, unknown>>) {
        const id = String(row.id || '');
        if (!id || seen.has(id)) continue;
        persistentStore.billingRefundsStore.push({
          id,
          ownerId: String(row.external_owner_uid || profileUidToExternal.get(String(row.owner_id || '')) || ''),
          paymentId: String(row.payment_id || ''),
          razorpayRefundId: String(row.razorpay_refund_id || ''),
          amountMinor: Number(row.amount_minor || 0),
          amountFormatted: String(row.amount_formatted || ''),
          currency: String(row.currency || 'INR'),
          reason: String(row.reason || ''),
          status: String(row.status || 'pending_approval') as ServerBillingRefund['status'],
          approvedBy: typeof row.approved_by === 'string' ? row.approved_by : undefined,
          canceledRazorpaySubscriptionId:
            typeof row.canceled_razorpay_subscription_id === 'string'
              ? row.canceled_razorpay_subscription_id
              : undefined,
          processedAtIso: typeof row.processed_at === 'string' ? row.processed_at : undefined,
          createdAtIso: String(row.created_at || new Date().toISOString()),
        });
        loaded.refunds += 1;
      }
    }

    if (!suppRes.error && Array.isArray(suppRes.data)) {
      const seen = new Set(
        persistentStore.suppressions.map((s) => `${s.ownerId}:${s.email.toLowerCase()}`)
      );
      for (const row of suppRes.data as Array<Record<string, unknown>>) {
        const ownerId = String(row.external_owner_uid || profileUidToExternal.get(String(row.owner_id || '')) || '');
        const email = String(row.email || '').toLowerCase();
        if (!ownerId || !email || seen.has(`${ownerId}:${email}`)) continue;
        persistentStore.suppressions.push({
          id: String(row.id || ''),
          ownerId,
          email,
          reason: String(row.reason || 'manual_unsubscribe') as 'manual_unsubscribe',
          createdAtIso: String(row.created_at || new Date().toISOString()),
        });
        loaded.suppressions += 1;
      }
    }

    if (!apiKeysRes.error && Array.isArray(apiKeysRes.data)) {
      const seen = new Set(persistentStore.apiKeys.map((k) => k.id));
      for (const row of apiKeysRes.data as Array<Record<string, unknown>>) {
        const id = String(row.id || '');
        if (!id || seen.has(id)) continue;
        persistentStore.apiKeys.push({
          id,
          ownerId: String(row.external_owner_uid || profileUidToExternal.get(String(row.owner_id || '')) || ''),
          name: String(row.name || 'API Key'),
          prefix: String(row.prefix || 'vk_'),
          hashSha256: String(row.key_hash || ''),
          permission: String(row.permission || 'sending_access') as 'full_access' | 'sending_access',
          domainScope: typeof row.domain_scope === 'string' ? row.domain_scope : 'All Domains',
          createdAtIso: String(row.created_at || new Date().toISOString()),
        });
        loaded.apiKeys += 1;
      }
    }

    if (!otpRes.error && Array.isArray(otpRes.data)) {
      const seen = new Set(persistentStore.otpChallenges.map((o) => o.id));
      for (const row of otpRes.data as Array<Record<string, unknown>>) {
        const id = String(row.id || '');
        if (!id || seen.has(id)) continue;
        persistentStore.otpChallenges.push({
          id,
          ownerId: String(row.external_owner_uid || profileUidToExternal.get(String(row.owner_id || '')) || ''),
          recipient: String(row.recipient || ''),
          channel: String(row.channel || 'email') as ServerOtpChallengeRecord['channel'],
          purpose: String(row.purpose || 'login') as ServerOtpChallengeRecord['purpose'],
          codeHash: String(row.code_hash || ''),
          salt: String(row.salt || ''),
          status: String(row.status || 'Pending') as ServerOtpChallengeRecord['status'],
          attempts: Number(row.attempts || 0),
          maxAttempts: Number(row.max_attempts || 5),
          deliveryStatus: typeof row.delivery_status === 'string' ? row.delivery_status : 'Unknown',
          expiresAtIso: String(row.expires_at || new Date().toISOString()),
          verifiedAtIso: typeof row.verified_at === 'string' ? row.verified_at : undefined,
          createdAtIso: String(row.created_at || new Date().toISOString()),
        });
        loaded.otpChallenges += 1;
      }
    }

    if (!consentsRes.error && Array.isArray(consentsRes.data)) {
      const seenWa = new Set(
        persistentStore.whatsappConsents.map((c) => `${c.ownerId}:${c.phoneE164}`)
      );
      const seenSms = new Set(
        persistentStore.smsConsents.map((c) => `${c.ownerId}:${c.phoneE164}`)
      );
      for (const row of consentsRes.data as Array<Record<string, unknown>>) {
        const ownerId = String(row.external_owner_uid || profileUidToExternal.get(String(row.owner_id || '')) || '');
        const channel = String(row.channel || '');
        const contactValue = String(row.contact_value || '');
        if (!ownerId || !contactValue) continue;
        const key = `${ownerId}:${contactValue}`;
        if (channel === 'whatsapp' && !seenWa.has(key)) {
          persistentStore.whatsappConsents.push({
            id: String(row.id || ''),
            ownerId,
            phoneE164: contactValue,
            optedIn: Boolean(row.opted_in),
            source: String(row.source || 'supabase'),
            updatedAtIso: String(row.updated_at || new Date().toISOString()),
          });
          seenWa.add(key);
          loaded.consents += 1;
        } else if (channel === 'sms' && !seenSms.has(key)) {
          persistentStore.smsConsents.push({
            id: String(row.id || ''),
            ownerId,
            phoneE164: contactValue,
            optedIn: Boolean(row.opted_in),
            source: String(row.source || 'supabase'),
            countryCode: contactValue.startsWith('+91') ? 'IN' : undefined,
            updatedAtIso: String(row.updated_at || new Date().toISOString()),
          });
          seenSms.add(key);
          loaded.consents += 1;
        }
      }
    }

    if (!domainsRes.error && Array.isArray(domainsRes.data)) {
      const dnsByDomain = new Map<string, ServerDomainRecord['records']>();
      if (!dnsRes.error && Array.isArray(dnsRes.data)) {
        for (const dRow of dnsRes.data as Array<Record<string, unknown>>) {
          const domId = String(dRow.domain_id || '');
          if (!domId) continue;
          const list = dnsByDomain.get(domId) || [];
          list.push({
            id: String(dRow.id || ''),
            category: String(dRow.category || 'TXT') as ServerDomainRecord['records'][number]['category'],
            type: String(dRow.record_type || 'TXT') as ServerDomainRecord['records'][number]['type'],
            name: String(dRow.host_name || ''),
            content: String(dRow.content || ''),
            ttl: String(dRow.ttl || 'Auto'),
            priority: typeof dRow.priority === 'string' ? dRow.priority : undefined,
            status: String(dRow.status || 'Pending') as ServerDomainRecord['records'][number]['status'],
          });
          dnsByDomain.set(domId, list);
        }
      }
      for (const row of domainsRes.data as Array<Record<string, unknown>>) {
        const id = String(row.id || '');
        const ownerId = profileUidToExternal.get(String(row.owner_id || '')) || String(row.owner_id || '');
        const domainName = String(row.domain_name || '').toLowerCase();
        if (!id || !ownerId || !domainName) continue;
        if (persistentStore.domains.some((d) => d.id === id || (d.ownerId === ownerId && d.domainName === domainName))) continue;
        persistentStore.domains.push({
          id,
          databaseId: id,
          syncStatus: 'synced',
          ownerId,
          domainName,
          region: String(row.region || 'ap-northeast-1'),
          status: String(row.status || 'pending') as ServerDomainRecord['status'],
          enableSending: Boolean(row.enable_sending ?? true),
          enableReceiving: Boolean(row.enable_receiving ?? false),
          records: dnsByDomain.get(id) || [],
          createdAtIso: String(row.created_at || new Date().toISOString()),
          updatedAtIso: String(row.updated_at || new Date().toISOString()),
        });
      }
    }

    if (!templatesRes.error && Array.isArray(templatesRes.data)) {
      for (const row of templatesRes.data as Array<Record<string, unknown>>) {
        const id = String(row.id || '');
        const ownerId = profileUidToExternal.get(String(row.owner_id || '')) || String(row.owner_id || '');
        if (!id || !ownerId || persistentStore.templates.some((t) => t.id === id)) continue;
        persistentStore.templates.push({
          id,
          ownerId,
          name: String(row.name || ''),
          slug: String(row.slug || ''),
          subject: String(row.subject || ''),
          bodyPreview: String(row.body_preview || ''),
          html: String(row.body_preview || ''),
          variables: [],
          category: (row.category === 'otp' || row.category === 'digest' ? row.category : 'transactional'),
          createdAtIso: String(row.created_at || new Date().toISOString()),
          updatedAtIso: String(row.updated_at || new Date().toISOString()),
        });
      }
    }

    if (!webhooksRes.error && Array.isArray(webhooksRes.data)) {
      for (const row of webhooksRes.data as Array<Record<string, unknown>>) {
        const id = String(row.id || '');
        const ownerId = profileUidToExternal.get(String(row.owner_id || '')) || String(row.owner_id || '');
        if (!id || !ownerId || persistentStore.webhooks.some((w) => w.id === id)) continue;
        persistentStore.webhooks.push({
          id,
          ownerId,
          url: String(row.url || ''),
          events: Array.isArray(row.events) ? (row.events as string[]) : ['email.delivered'],
          signingPrefix: String(row.signing_prefix || 'whsec_'),
          signingSecret: '',
          active: Boolean(row.active ?? true),
          lastStatusCode: Number(row.last_status_code || 200),
          createdAtIso: String(row.created_at || new Date().toISOString()),
          updatedAtIso: String(row.updated_at || new Date().toISOString()),
        });
      }
    }

    if (!emailLogsRes.error && Array.isArray(emailLogsRes.data)) {
      const seenEmailIds = new Set(persistentStore.emailRecords.map((e) => e.id));
      for (const row of emailLogsRes.data as Array<Record<string, unknown>>) {
        const id = String(row.id || '');
        const ownerId = profileUidToExternal.get(String(row.owner_id || '')) || String(row.owner_id || '');
        if (!id || !ownerId || seenEmailIds.has(id)) continue;
        seenEmailIds.add(id);
        const deliveryStatus = String(row.delivery_status || 'Queued') as
          | 'Delivered'
          | 'Opened'
          | 'Queued'
          | 'Bounced';
        persistentStore.emailRecords.push({
          id,
          ownerId,
          direction: 'sending',
          fromAddress: String(row.from_address || ''),
          toAddress: String(row.to_address || ''),
          subject: String(row.subject || ''),
          status: deliveryStatus,
          provider: 'supabase',
          region: String(row.region || 'us-east-1'),
          latencyMs: Number(row.latency_ms || 0),
          createdAtIso: String(row.created_at || new Date().toISOString()),
        });
      }
    }

    if (!domainHealthRes.error && Array.isArray(domainHealthRes.data)) {
      const seenReportIds = new Set(persistentStore.domainHealthReports.map((r) => r.id));
      for (const row of domainHealthRes.data as Array<Record<string, unknown>>) {
        const id = String(row.id || '');
        const ownerId = String(row.owner_id || '');
        if (!id || !ownerId || seenReportIds.has(id)) continue;
        seenReportIds.add(id);
        persistentStore.domainHealthReports.push({
          id,
          ownerId,
          domainId: typeof row.domain_id === 'string' ? row.domain_id : undefined,
          domain: String(row.domain || ''),
          overallScore: Number(row.overall_score || 0),
          grade: String(row.grade || 'Needs Attention') as
            | 'Optimal'
            | 'Good'
            | 'Needs Attention'
            | 'Critical',
          summary: String(row.summary || ''),
          methodologyNote: 'Hydrated from Supabase domain_health_reports.',
          checks: Array.isArray(row.checks) ? row.checks : [],
          warnings: Array.isArray(row.warnings) ? (row.warnings as string[]) : [],
          recommendations: Array.isArray(row.recommendations) ? (row.recommendations as string[]) : [],
          dnsTimingsMs: Number(row.dns_timings_ms || 0),
          scannedAtIso: String(row.scanned_at || new Date().toISOString()),
        });
      }
    }

    const platformRes = await hydratePlatformStateFromSupabase();
    if (!platformRes.ok && platformRes.errors.length > 0) {
      errors.push(...platformRes.errors);
    }

    persistStoreNow();
    if (errors.length > 0) {
      return {
        ok: false,
        status: 'error',
        loaded,
        error: errors.join('; '),
      };
    }
    return { ok: true, status: 'hydrated', loaded };
  } catch (err) {
    return {
      ok: false,
      status: 'error',
      loaded: emptyCounts,
      error: logDurableError('hydrateStoreFromSupabase', err),
    };
  }
}

export async function syncAuthUserToSupabase(user: ServerAuthUser): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const resolved = await resolveProfileIdByExternalUid(user.uid);
    const payload: Record<string, unknown> = {
      external_uid: user.uid,
      email: user.email,
      display_name: user.displayName,
      workspace_name: user.workspaceName,
      auth_provider: user.authProvider,
      password_hash: user.passwordHash ?? null,
      email_verified: user.emailVerified,
      totp_secret_encrypted: user.totpSecretEncrypted ?? null,
      totp_enabled: user.totpEnabled,
      backup_codes_hashes: user.backupCodeHashes,
      failed_login_attempts: user.failedLoginAttempts || 0,
      locked_until: user.lockedUntilIso ?? null,
      deleted_at: user.deletedAtIso ?? null,
      welcome_email_sent_at: user.welcomeEmailSentAtIso ?? null,
      updated_at: user.updatedAtIso,
    };
    if (resolved.profileId) payload.id = resolved.profileId;
    const { data, error } = await client
      .from('profiles')
      .upsert(payload, { onConflict: 'external_uid' })
      .select('id')
      .maybeSingle();
    if (error) {
      return { ok: false, error: logDurableError('syncAuthUserToSupabase', error) };
    }
    const profileId =
      resolved.profileId ||
      (data && typeof (data as { id?: unknown }).id === 'string' ? (data as { id: string }).id : null);
    if (profileId) {
      for (const ident of user.identities || []) {
        const idRes = await syncUserIdentityToSupabase(user.uid, ident, profileId);
        if (!idRes.ok) {
          return idRes;
        }
      }
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logDurableError('syncAuthUserToSupabase', err) };
  }
}

export async function syncUserIdentityToSupabase(
  ownerUid: string,
  identity: ServerAuthUser['identities'][number],
  knownProfileId?: string
): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const profileId = knownProfileId || (await resolveOrEnsureProfileId(ownerUid)).profileId;
    if (!profileId) {
      return { ok: false, error: logDurableError('syncUserIdentityToSupabase', `No profile UUID for ${ownerUid}`) };
    }
    const { error } = await client.from('user_identities').upsert(
      {
        owner_id: profileId,
        provider: identity.provider,
        provider_subject: identity.subject,
        provider_email: identity.email.toLowerCase(),
        email_verified: identity.emailVerified,
        linked_at: identity.linkedAtIso,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'provider,provider_subject' }
    );
    if (error) return { ok: false, error: logDurableError('syncUserIdentityToSupabase', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logDurableError('syncUserIdentityToSupabase', err) };
  }
}

export async function deleteUserIdentitiesInSupabase(ownerUid: string): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const resolved = await resolveProfileIdByExternalUid(ownerUid);
    if (!resolved.profileId) return { ok: true, skipped: true };
    const { error } = await client.from('user_identities').delete().eq('owner_id', resolved.profileId);
    if (error) return { ok: false, error: logDurableError('deleteUserIdentitiesInSupabase', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logDurableError('deleteUserIdentitiesInSupabase', err) };
  }
}

export async function syncUserSessionToSupabase(
  session: ServerUserSessionRecord
): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { profileId, error: pErr } = await resolveOrEnsureProfileId(session.ownerId);
    if (!profileId) {
      return { ok: false, error: pErr || logDurableError('syncUserSessionToSupabase', `No profile UUID for ${session.ownerId}`) };
    }
    const payload: Record<string, unknown> = {
      owner_id: profileId,
      token_hash: session.tokenHash,
      device_label: session.deviceLabel,
      ip_address: session.ipAddress,
      user_agent: session.userAgent,
      auth_method: session.authMethod,
      created_at: session.createdAtIso,
      last_seen_at: session.lastSeenAtIso,
      expires_at: session.expiresAtIso,
      revoked_at: session.revokedAtIso ?? null,
    };
    const { error } = await client.from('user_sessions').upsert(payload, { onConflict: 'token_hash' });
    if (error) return { ok: false, error: logDurableError('syncUserSessionToSupabase', error) };
    // Best-effort update of migration-017 rotation columns (safe before 017 is applied)
    if (
      session.refreshTokenHash ||
      session.previousRefreshTokenHash ||
      session.accessExpiresAtIso ||
      session.tokenFamilyId ||
      session.revokedReason
    ) {
      const ext: Record<string, unknown> = {};
      if (session.refreshTokenHash) ext.refresh_token_hash = session.refreshTokenHash;
      if (session.previousRefreshTokenHash)
        ext.previous_refresh_token_hash = session.previousRefreshTokenHash;
      if (session.refreshTokenExpiresAtIso)
        ext.refresh_token_expires_at = session.refreshTokenExpiresAtIso;
      if (session.accessExpiresAtIso) ext.access_expires_at = session.accessExpiresAtIso;
      if (session.tokenFamilyId) ext.token_family_id = session.tokenFamilyId;
      if (session.revokedReason) ext.revoked_reason = session.revokedReason;
      if (session.revokedBy) ext.revoked_by = session.revokedBy;
      const extRes = await client
        .from('user_sessions')
        .update(ext)
        .eq('token_hash', session.tokenHash);
      if (extRes.error && !String(extRes.error.message || '').includes('column')) {
        logDurableError('syncUserSessionToSupabase:rotation', extRes.error);
      }
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logDurableError('syncUserSessionToSupabase', err) };
  }
}

export async function revokeUserSessionInSupabase(tokenHash: string, revokedAtIso: string): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client
      .from('user_sessions')
      .update({ revoked_at: revokedAtIso })
      .eq('token_hash', tokenHash);
    if (error) return { ok: false, error: logDurableError('revokeUserSessionInSupabase', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logDurableError('revokeUserSessionInSupabase', err) };
  }
}

export async function revokeAllUserSessionsInSupabase(
  ownerUid: string,
  exceptTokenHash?: string
): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const resolved = await resolveProfileIdByExternalUid(ownerUid);
    if (!resolved.profileId) return { ok: true, skipped: true };
    const nowIso = new Date().toISOString();
    let query = client
      .from('user_sessions')
      .update({ revoked_at: nowIso })
      .eq('owner_id', resolved.profileId)
      .is('revoked_at', null);
    if (exceptTokenHash) {
      query = query.neq('token_hash', exceptTokenHash);
    }
    const { error } = await query;
    if (error) return { ok: false, error: logDurableError('revokeAllUserSessionsInSupabase', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logDurableError('revokeAllUserSessionsInSupabase', err) };
  }
}

export async function syncApiKeyDurableToSupabase(key: ServerApiKeyEntry): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { profileId, error: pErr } = await resolveOrEnsureProfileId(key.ownerId);
    if (!profileId) {
      return { ok: false, error: pErr || logDurableError('syncApiKeyDurableToSupabase', `No profile UUID for ${key.ownerId}`) };
    }
    const { error } = await client.from('api_keys_durable').upsert(
      {
        id: key.id,
        owner_id: profileId,
        external_owner_uid: key.ownerId,
        name: key.name,
        prefix: key.prefix,
        key_hash: key.hashSha256,
        permission: key.permission,
        domain_scope: key.domainScope || 'All Domains',
        revoked_at: null,
        created_at: key.createdAtIso,
      },
      { onConflict: 'id' }
    );
    if (error) return { ok: false, error: logDurableError('syncApiKeyDurableToSupabase', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logDurableError('syncApiKeyDurableToSupabase', err) };
  }
}

export async function revokeApiKeyDurableInSupabase(keyId: string, ownerUid: string): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client
      .from('api_keys_durable')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', keyId)
      .eq('external_owner_uid', ownerUid);
    if (error) return { ok: false, error: logDurableError('revokeApiKeyDurableInSupabase', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logDurableError('revokeApiKeyDurableInSupabase', err) };
  }
}

export async function revokeAllApiKeysDurableInSupabase(ownerUid: string): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client
      .from('api_keys_durable')
      .update({ revoked_at: new Date().toISOString() })
      .eq('external_owner_uid', ownerUid)
      .is('revoked_at', null);
    if (error) return { ok: false, error: logDurableError('revokeAllApiKeysDurableInSupabase', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logDurableError('revokeAllApiKeysDurableInSupabase', err) };
  }
}

export async function syncSubscriptionToSupabase(sub: ServerBillingSubscription): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { profileId, error: pErr } = await resolveOrEnsureProfileId(sub.ownerId);
    if (!profileId) {
      return { ok: false, error: pErr || logDurableError('syncSubscriptionToSupabase', `No profile UUID for ${sub.ownerId}`) };
    }
    const { error } = await client.from('durable_subscriptions').upsert(
      {
        owner_id: profileId,
        external_owner_uid: sub.ownerId,
        id: sub.id,
        plan_slug: sub.planSlug,
        plan_name: sub.planName,
        billing_cycle: sub.billingCycle,
        status: sub.status,
        razorpay_subscription_id: sub.razorpaySubscriptionId ?? null,
        razorpay_plan_id: sub.razorpayPlanId ?? null,
        emails_limit: sub.emailsLimit,
        emails_used: sub.emailsUsed,
        daily_limit: sub.dailyLimit,
        sandbox_used_today: sub.sandboxUsedToday,
        sandbox_usage_date: sub.sandboxUsageDate,
        sandbox_only: sub.sandboxOnly,
        domains_limit: sub.domainsLimit,
        mailboxes_limit: sub.mailboxesLimit ?? null,
        storage_limit_bytes: sub.storageLimitBytes ?? null,
        current_period_start: sub.currentPeriodStartIso,
        current_period_end: sub.currentPeriodEndIso,
        updated_at: sub.updatedAtIso,
      },
      { onConflict: 'owner_id' }
    );
    if (error) return { ok: false, error: logDurableError('syncSubscriptionToSupabase', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logDurableError('syncSubscriptionToSupabase', err) };
  }
}

export async function syncBillingPaymentToSupabase(payment: ServerBillingPayment): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { profileId, error: pErr } = await resolveOrEnsureProfileId(payment.ownerId);
    if (!profileId) {
      return { ok: false, error: pErr || logDurableError('syncBillingPaymentToSupabase', `No profile UUID for ${payment.ownerId}`) };
    }
    const { error } = await client.from('durable_billing_payments').upsert(
      {
        id: payment.id,
        owner_id: profileId,
        external_owner_uid: payment.ownerId,
        plan_slug: payment.planSlug,
        plan_name: payment.planName,
        razorpay_order_id: payment.razorpayOrderId,
        razorpay_payment_id: payment.razorpayPaymentId,
        amount_minor: payment.amountMinor,
        amount_formatted: payment.amountFormatted,
        currency: payment.currency,
        status: payment.status,
        signature_verified: payment.signatureVerified,
        created_at: payment.createdAtIso,
      },
      { onConflict: 'id' }
    );
    if (error) return { ok: false, error: logDurableError('syncBillingPaymentToSupabase', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logDurableError('syncBillingPaymentToSupabase', err) };
  }
}

export async function syncBillingRefundToSupabase(refund: ServerBillingRefund): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { profileId, error: pErr } = await resolveOrEnsureProfileId(refund.ownerId);
    if (!profileId) {
      return { ok: false, error: pErr || logDurableError('syncBillingRefundToSupabase', `No profile UUID for ${refund.ownerId}`) };
    }
    const { error } = await client.from('durable_billing_refunds').upsert(
      {
        id: refund.id,
        owner_id: profileId,
        external_owner_uid: refund.ownerId,
        payment_id: refund.paymentId,
        razorpay_refund_id: refund.razorpayRefundId,
        amount_minor: refund.amountMinor,
        amount_formatted: refund.amountFormatted,
        currency: refund.currency,
        reason: refund.reason,
        status: refund.status,
        approved_by: refund.approvedBy ?? null,
        canceled_razorpay_subscription_id: refund.canceledRazorpaySubscriptionId ?? null,
        processed_at: refund.processedAtIso ?? null,
        created_at: refund.createdAtIso,
      },
      { onConflict: 'id' }
    );
    if (error) return { ok: false, error: logDurableError('syncBillingRefundToSupabase', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logDurableError('syncBillingRefundToSupabase', err) };
  }
}

export async function syncOtpChallengeToSupabase(challenge: ServerOtpChallengeRecord): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const resolved = await resolveProfileIdByExternalUid(challenge.ownerId);
    const { error } = await client.from('durable_otp_challenges').upsert(
      {
        id: challenge.id,
        owner_id: resolved.profileId ?? null,
        external_owner_uid: challenge.ownerId,
        recipient: challenge.recipient,
        channel: challenge.channel,
        purpose: challenge.purpose,
        code_hash: challenge.codeHash,
        salt: challenge.salt,
        status: challenge.status,
        attempts: challenge.attempts,
        max_attempts: challenge.maxAttempts,
        delivery_status: challenge.deliveryStatus ?? null,
        expires_at: challenge.expiresAtIso,
        verified_at: challenge.verifiedAtIso ?? null,
        created_at: challenge.createdAtIso,
      },
      { onConflict: 'id' }
    );
    if (error) return { ok: false, error: logDurableError('syncOtpChallengeToSupabase', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logDurableError('syncOtpChallengeToSupabase', err) };
  }
}

export async function syncConsentToSupabase(entry: {
  id: string;
  ownerId: string;
  channel: 'whatsapp' | 'sms' | 'email';
  contactValue: string;
  optedIn: boolean;
  source?: string;
  updatedAtIso: string;
}): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const resolved = await resolveProfileIdByExternalUid(entry.ownerId);
    const { error } = await client.from('durable_consents').upsert(
      {
        id: entry.id,
        owner_id: resolved.profileId ?? null,
        external_owner_uid: entry.ownerId,
        channel: entry.channel,
        contact_value: entry.contactValue,
        opted_in: entry.optedIn,
        source: entry.source || 'dashboard',
        updated_at: entry.updatedAtIso,
      },
      { onConflict: 'external_owner_uid,channel,contact_value' }
    );
    if (error) return { ok: false, error: logDurableError('syncConsentToSupabase', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logDurableError('syncConsentToSupabase', err) };
  }
}

export async function syncSuppressionToSupabase(entry: {
  id: string;
  ownerId: string;
  email: string;
  reason: string;
  source?: string;
}): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const resolved = await resolveProfileIdByExternalUid(entry.ownerId);
    const { error } = await client.from('durable_suppressions').upsert(
      {
        id: entry.id,
        owner_id: resolved.profileId ?? null,
        external_owner_uid: entry.ownerId,
        email: entry.email.toLowerCase(),
        reason: entry.reason,
        source: entry.source || 'api',
      },
      { onConflict: 'external_owner_uid,email' }
    );
    if (error) return { ok: false, error: logDurableError('syncSuppressionToSupabase', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logDurableError('syncSuppressionToSupabase', err) };
  }
}

export async function deleteSuppressionInSupabase(ownerUid: string, email: string): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client
      .from('durable_suppressions')
      .delete()
      .eq('external_owner_uid', ownerUid)
      .eq('email', email.toLowerCase());
    if (error) return { ok: false, error: logDurableError('deleteSuppressionInSupabase', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logDurableError('deleteSuppressionInSupabase', err) };
  }
}

export async function reserveQuotaAtomicInSupabase(
  ownerUid: string,
  increment = 1
): Promise<{ checked: boolean; allowed: boolean; reason?: string; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { checked: false, allowed: true };
  try {
    const { profileId, error: pErr } = await resolveOrEnsureProfileId(ownerUid);
    if (!profileId) {
      return {
        checked: true,
        allowed: false,
        reason: 'profile_unavailable',
        error: pErr || logDurableError('reserveQuotaAtomicInSupabase', `Profile UUID missing for ${ownerUid}`),
      };
    }
    const { data, error } = await client.rpc('varkyro_reserve_email_quota', {
      p_owner_id: profileId,
      p_increment: increment,
    });
    if (error || !data) {
      const msg = logDurableError('reserveQuotaAtomicInSupabase', error || 'Empty RPC response');
      return { checked: true, allowed: false, reason: 'quota_rpc_error', error: msg };
    }
    const res = data as { allowed?: boolean; reason?: string };
    return { checked: true, allowed: Boolean(res.allowed), reason: res.reason };
  } catch (err) {
    const msg = logDurableError('reserveQuotaAtomicInSupabase', err);
    return { checked: true, allowed: false, reason: 'quota_rpc_error', error: msg };
  }
}

export async function processRefundAtomicInSupabase(params: {
  paymentId: string;
  refundId: string;
  razorpayRefundId: string;
  approvedBy: string;
}): Promise<{ checked: boolean; ok: boolean; error?: string; canceledRazorpaySubscriptionId?: string }> {
  const client = getSupabaseClient();
  if (!client) return { checked: false, ok: true };
  try {
    const { data, error } = await client.rpc('varkyro_process_refund_atomic', {
      p_payment_id: params.paymentId,
      p_refund_id: params.refundId,
      p_razorpay_refund_id: params.razorpayRefundId,
      p_approved_by: params.approvedBy,
    });
    if (error || !data) {
      const msg = logDurableError('processRefundAtomicInSupabase', error || 'Empty RPC response');
      return { checked: true, ok: false, error: msg };
    }
    const res = data as { ok?: boolean; error?: string; canceled_razorpay_subscription_id?: string | null };
    return {
      checked: true,
      ok: Boolean(res.ok),
      error: res.error,
      canceledRazorpaySubscriptionId:
        typeof res.canceled_razorpay_subscription_id === 'string'
          ? res.canceled_razorpay_subscription_id
          : undefined,
    };
  } catch (err) {
    const msg = logDurableError('processRefundAtomicInSupabase', err);
    return { checked: true, ok: false, error: msg };
  }
}
