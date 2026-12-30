import { persistentStore, type ServerBillingSubscription } from '../store.ts';
import { reserveQuotaAtomicInSupabase } from '../db/durableStateRepository.ts';

const PLATFORM_SANDBOX_SENDERS = new Set([
  'sandbox@varkyro.app',
  'onboarding@varkyro.app',
  'noreply@varkyro.app',
]);

export function extractBareEmail(rawAddress: string): string {
  const angleMatch = rawAddress.match(/<([^>]+)>/);
  return (angleMatch ? angleMatch[1] : rawAddress).trim().toLowerCase();
}

export function extractEmailDomain(rawAddress: string): string {
  const bare = extractBareEmail(rawAddress);
  const atIdx = bare.lastIndexOf('@');
  return atIdx === -1 ? '' : bare.slice(atIdx + 1).trim().toLowerCase();
}

export function isFromAddressAuthorized(
  ownerId: string,
  fromAddress: string,
  sub: ServerBillingSubscription
): { allowed: boolean; reason?: string } {
  const bare = extractBareEmail(fromAddress);
  const domain = extractEmailDomain(fromAddress);
  if (!bare || !domain || !domain.includes('.')) {
    return { allowed: false, reason: 'Invalid sender "from" email address.' };
  }
  if (PLATFORM_SANDBOX_SENDERS.has(bare) && sub.sandboxOnly) {
    return { allowed: true };
  }
  const matchedVerified = persistentStore.domains.some((d) => {
    if (d.ownerId !== ownerId || d.status !== 'verified' || d.enableSending === false) {
      return false;
    }
    const ownedDomain = d.domainName.toLowerCase();
    return domain === ownedDomain || domain.endsWith(`.${ownedDomain}`);
  });
  if (matchedVerified) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: `Sender domain "${domain}" is not verified in your workspace. Verify the domain before sending from it, or use sandbox@varkyro.app on the Free Sandbox plan.`,
  };
}

export function findSuppressedRecipient(
  ownerId: string,
  recipients: string[]
): { email: string; reason: string } | null {
  const normalized = recipients
    .map((r) => extractBareEmail(r))
    .filter((r) => Boolean(r && r.includes('@')));
  for (const addr of normalized) {
    const match = persistentStore.suppressions.find(
      (s) => s.ownerId === ownerId && s.email.toLowerCase() === addr
    );
    if (match) {
      return { email: addr, reason: match.reason };
    }
  }
  return null;
}

export interface SendPolicyCheckResult {
  allowed: boolean;
  statusCode: number;
  error?: string;
  dbChecked?: boolean;
}

export async function enforceSendPolicyAndReserveQuota(params: {
  ownerId: string;
  fromAddress: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  sub: ServerBillingSubscription;
  skipFromCheck?: boolean;
  incrementCount?: number;
}): Promise<SendPolicyCheckResult> {
  const { ownerId, fromAddress, to, cc = [], bcc = [], sub } = params;
  const inc = Math.max(1, params.incrementCount ?? 1);

  if (!params.skipFromCheck) {
    const fromCheck = isFromAddressAuthorized(ownerId, fromAddress, sub);
    if (!fromCheck.allowed) {
      return { allowed: false, statusCode: 403, error: fromCheck.reason };
    }
  }

  const suppressed = findSuppressedRecipient(ownerId, [...to, ...cc, ...bcc]);
  if (suppressed) {
    return {
      allowed: false,
      statusCode: 422,
      error: `Recipient "${suppressed.email}" is suppressed (${suppressed.reason}). Remove suppression before sending.`,
    };
  }

  const todayKey = new Date().toISOString().slice(0, 10);
  if (sub.sandboxUsageDate !== todayKey) {
    sub.sandboxUsageDate = todayKey;
    sub.sandboxUsedToday = 0;
  }

  if (sub.emailsLimit !== null && sub.emailsUsed + inc > sub.emailsLimit) {
    return {
      allowed: false,
      statusCode: 429,
      error: `Monthly email quota reached (${sub.emailsUsed.toLocaleString()} / ${sub.emailsLimit.toLocaleString()}) on ${sub.planName} plan. Upgrade to continue sending.`,
    };
  }

  if (sub.dailyLimit !== null && sub.sandboxUsedToday + inc > sub.dailyLimit) {
    return {
      allowed: false,
      statusCode: 429,
      error: `Daily Free Sandbox limit reached (${sub.sandboxUsedToday} / ${sub.dailyLimit} today). Upgrade to Starter or above for production capacity.`,
    };
  }

  // Authoritative atomic quota reservation when durable DB (Supabase) is configured
  const dbReserve = await reserveQuotaAtomicInSupabase(ownerId, inc);
  if (dbReserve.checked && !dbReserve.allowed) {
    const isQuotaErr =
      dbReserve.reason === 'monthly_quota_exceeded' || dbReserve.reason === 'daily_quota_exceeded';
    return {
      allowed: false,
      statusCode: isQuotaErr ? 429 : 503,
      dbChecked: true,
      error:
        dbReserve.reason === 'monthly_quota_exceeded'
          ? `Monthly email quota reached on ${sub.planName} plan. Upgrade to continue sending.`
          : dbReserve.reason === 'daily_quota_exceeded'
          ? `Daily Free Sandbox limit reached. Upgrade to Starter or above for production capacity.`
          : `Unable to reserve email quota in durable database (${dbReserve.error || dbReserve.reason}). Send aborted.`,
    };
  }

  return { allowed: true, statusCode: 200, dbChecked: dbReserve.checked };
}
