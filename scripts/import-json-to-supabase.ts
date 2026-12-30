import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import type { PersistedStoreSchema } from '../server/store.ts';

/**
 * One-time, non-destructive import script: migrates existing data/varkyro-store.json
 * into Supabase/PostgreSQL (requires migrations 001..015 applied).
 * Never deletes or modifies the local JSON file.
 *
 * Usage:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npx tsx scripts/import-json-to-supabase.ts [path/to/store.json]
 */
async function main() {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceKey) {
    console.error('Error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.');
    process.exit(1);
  }

  const storePath = path.resolve(
    process.argv[2] || process.env.VARKYRO_STORE_FILE || path.join('data', 'varkyro-store.json')
  );
  if (!fs.existsSync(storePath)) {
    console.error(`Error: JSON store file not found at ${storePath}`);
    process.exit(1);
  }

  const raw = fs.readFileSync(storePath, 'utf8');
  const data = JSON.parse(raw) as Partial<PersistedStoreSchema>;
  const client = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const stats = {
    profiles: 0,
    identities: 0,
    sessions: 0,
    apiKeys: 0,
    subscriptions: 0,
    payments: 0,
    refunds: 0,
    otps: 0,
    consents: 0,
    suppressions: 0,
    errors: 0,
  };

  const uidToUuid = new Map<string, string>();
  const ensureUuid = async (externalUid: string): Promise<string | null> => {
    if (uidToUuid.has(externalUid)) return uidToUuid.get(externalUid)!;
    const { data: row } = await client
      .from('profiles')
      .select('id')
      .eq('external_uid', externalUid)
      .maybeSingle();
    if (row?.id) {
      uidToUuid.set(externalUid, String(row.id));
      return String(row.id);
    }
    return null;
  };

  // 1. Auth Users -> profiles & user_identities
  for (const user of Object.values(data.authUsers || {})) {
    const profileId = crypto.randomUUID();
    const { data: upserted, error } = await client
      .from('profiles')
      .upsert(
        {
          id: (await ensureUuid(user.uid)) || profileId,
          external_uid: user.uid,
          email: user.email,
          display_name: user.displayName,
          workspace_name: user.workspaceName,
          auth_provider: user.authProvider,
          password_hash: user.passwordHash ?? null,
          email_verified: user.emailVerified,
          totp_secret_encrypted: user.totpSecretEncrypted ?? null,
          totp_enabled: user.totpEnabled,
          backup_codes_hashes: user.backupCodeHashes || [],
          failed_login_attempts: user.failedLoginAttempts || 0,
          locked_until: user.lockedUntilIso ?? null,
          deleted_at: user.deletedAtIso ?? null,
          welcome_email_sent_at: user.welcomeEmailSentAtIso ?? null,
        },
        { onConflict: 'external_uid' }
      )
      .select('id')
      .single();
    if (error || !upserted) {
      console.error('Failed profile:', user.uid, error?.message);
      stats.errors += 1;
      continue;
    }
    const uuid = String(upserted.id);
    uidToUuid.set(user.uid, uuid);
    stats.profiles += 1;

    for (const id of user.identities || []) {
      const { error: idErr } = await client.from('user_identities').upsert(
        {
          owner_id: uuid,
          provider: id.provider,
          provider_subject: id.subject,
          provider_email: id.email,
          email_verified: id.emailVerified,
          linked_at: id.linkedAtIso,
        },
        { onConflict: 'provider,provider_subject' }
      );
      if (idErr) stats.errors += 1;
      else stats.identities += 1;
    }
  }

  // 2. Active Sessions
  for (const sess of data.userSessions || []) {
    if (sess.revokedAtIso) continue;
    const ownerUuid = await ensureUuid(sess.ownerId);
    if (!ownerUuid) continue;
    const { error } = await client.from('user_sessions').upsert(
      {
        owner_id: ownerUuid,
        token_hash: sess.tokenHash,
        device_label: sess.deviceLabel,
        ip_address: sess.ipAddress,
        user_agent: sess.userAgent,
        auth_method: sess.authMethod,
        created_at: sess.createdAtIso,
        last_seen_at: sess.lastSeenAtIso,
        expires_at: sess.expiresAtIso,
      },
      { onConflict: 'token_hash' }
    );
    if (error) stats.errors += 1;
    else stats.sessions += 1;
  }

  // 3. API Keys (hashed only)
  for (const key of data.apiKeys || []) {
    const ownerUuid = await ensureUuid(key.ownerId);
    if (!ownerUuid) continue;
    const { error } = await client.from('api_keys_durable').upsert(
      {
        id: key.id,
        owner_id: ownerUuid,
        external_owner_uid: key.ownerId,
        name: key.name,
        prefix: key.prefix,
        key_hash: key.hashSha256,
        permission: key.permission,
        domain_scope: key.domainScope || 'All Domains',
        created_at: key.createdAtIso,
      },
      { onConflict: 'id' }
    );
    if (error) stats.errors += 1;
    else stats.apiKeys += 1;
  }

  // 4. Subscriptions
  for (const [ownerUid, sub] of Object.entries(data.workspaceSubscriptions || {})) {
    const ownerUuid = await ensureUuid(ownerUid);
    if (!ownerUuid) continue;
    const { error } = await client.from('durable_subscriptions').upsert(
      {
        owner_id: ownerUuid,
        external_owner_uid: ownerUid,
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
    if (error) stats.errors += 1;
    else stats.subscriptions += 1;
  }

  // 5. Payments & Refunds
  for (const p of data.billingPaymentsStore || []) {
    const ownerUuid = await ensureUuid(p.ownerId);
    if (!ownerUuid) continue;
    const { error } = await client.from('durable_billing_payments').upsert(
      {
        id: p.id,
        owner_id: ownerUuid,
        external_owner_uid: p.ownerId,
        plan_slug: p.planSlug,
        plan_name: p.planName,
        razorpay_order_id: p.razorpayOrderId,
        razorpay_payment_id: p.razorpayPaymentId,
        amount_minor: p.amountMinor,
        amount_formatted: p.amountFormatted,
        currency: p.currency,
        status: p.status,
        signature_verified: p.signatureVerified,
        created_at: p.createdAtIso,
      },
      { onConflict: 'id' }
    );
    if (error) stats.errors += 1;
    else stats.payments += 1;
  }

  for (const r of data.billingRefundsStore || []) {
    const ownerUuid = await ensureUuid(r.ownerId);
    if (!ownerUuid) continue;
    const { error } = await client.from('durable_billing_refunds').upsert(
      {
        id: r.id,
        owner_id: ownerUuid,
        external_owner_uid: r.ownerId,
        payment_id: r.paymentId,
        razorpay_refund_id: r.razorpayRefundId,
        amount_minor: r.amountMinor,
        amount_formatted: r.amountFormatted,
        currency: r.currency,
        reason: r.reason,
        status: r.status,
        approved_by: r.approvedBy ?? null,
        processed_at: r.processedAtIso ?? null,
        created_at: r.createdAtIso,
      },
      { onConflict: 'id' }
    );
    if (error) stats.errors += 1;
    else stats.refunds += 1;
  }

  // 6. OTPs, Consents, Suppressions
  for (const o of data.otpChallenges || []) {
    const ownerUuid = await ensureUuid(o.ownerId);
    const { error } = await client.from('durable_otp_challenges').upsert(
      {
        id: o.id,
        owner_id: ownerUuid,
        external_owner_uid: o.ownerId,
        recipient: o.recipient,
        channel: o.channel,
        purpose: o.purpose,
        code_hash: o.codeHash,
        salt: o.salt,
        status: o.status,
        attempts: o.attempts,
        max_attempts: o.maxAttempts,
        delivery_status: o.deliveryStatus ?? null,
        expires_at: o.expiresAtIso,
        verified_at: o.verifiedAtIso ?? null,
        created_at: o.createdAtIso,
      },
      { onConflict: 'id' }
    );
    if (error) stats.errors += 1;
    else stats.otps += 1;
  }

  for (const c of data.whatsappConsents || []) {
    const ownerUuid = await ensureUuid(c.ownerId);
    if (!ownerUuid) continue;
    const { error } = await client.from('durable_consents').upsert(
      {
        id: c.id,
        owner_id: ownerUuid,
        external_owner_uid: c.ownerId,
        channel: 'whatsapp',
        contact_value: c.phoneE164,
        opted_in: c.optedIn,
        source: c.source,
        updated_at: c.updatedAtIso,
      },
      { onConflict: 'external_owner_uid,channel,contact_value' }
    );
    if (error) stats.errors += 1;
    else stats.consents += 1;
  }

  for (const c of data.smsConsents || []) {
    const ownerUuid = await ensureUuid(c.ownerId);
    if (!ownerUuid) continue;
    const { error } = await client.from('durable_consents').upsert(
      {
        id: c.id,
        owner_id: ownerUuid,
        external_owner_uid: c.ownerId,
        channel: 'sms',
        contact_value: c.phoneE164,
        opted_in: c.optedIn,
        source: c.source,
        updated_at: c.updatedAtIso,
      },
      { onConflict: 'external_owner_uid,channel,contact_value' }
    );
    if (error) stats.errors += 1;
    else stats.consents += 1;
  }

  for (const s of data.suppressions || []) {
    const ownerUuid = await ensureUuid(s.ownerId);
    if (!ownerUuid) continue;
    const { error } = await client.from('durable_suppressions').upsert(
      {
        id: s.id,
        owner_id: ownerUuid,
        external_owner_uid: s.ownerId,
        email: s.email.toLowerCase(),
        reason: s.reason,
        source: 'json_import',
        created_at: s.createdAtIso,
      },
      { onConflict: 'external_owner_uid,email' }
    );
    if (error) stats.errors += 1;
    else stats.suppressions += 1;
  }

  console.log('Import complete:', JSON.stringify(stats, null, 2));
  if (stats.errors > 0) process.exit(1);
}

void main();
