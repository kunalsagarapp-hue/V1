import crypto from 'node:crypto';
import {
  persistentStore,
  persistStoreNow,
  type BillingSubscriptionStatus,
  type ServerBillingInvoice,
  type ServerBillingPayment,
  type ServerBillingSubscription,
  type ServerRazorpaySubscriptionEvent,
} from '../store.ts';

export interface RazorpayPlanSpec {
  slug: string;
  name: string;
  monthlyPriceMinor: number | null;
  currency: string;
  emailsLimit: number | null;
  dailyLimit: number | null;
  sandboxOnly: boolean;
  domainsLimit: number | null;
  mailboxesLimit?: number | null;
  storageLimitBytes?: number | null;
  gstNote?: string;
}

const VALID_TRANSITIONS: Record<BillingSubscriptionStatus, Set<BillingSubscriptionStatus>> = {
  created: new Set(['created', 'authenticated', 'active', 'pending', 'halted', 'cancelled', 'canceled', 'expired']),
  authenticated: new Set(['authenticated', 'active', 'pending', 'halted', 'cancelled', 'canceled', 'completed', 'expired']),
  active: new Set(['active', 'pending', 'halted', 'past_due', 'cancelled', 'canceled', 'completed', 'expired']),
  pending: new Set(['pending', 'active', 'halted', 'past_due', 'cancelled', 'canceled', 'expired']),
  past_due: new Set(['past_due', 'active', 'pending', 'halted', 'cancelled', 'canceled', 'expired']),
  halted: new Set(['halted', 'active', 'pending', 'cancelled', 'canceled', 'expired']),
  trialing: new Set(['trialing', 'active', 'pending', 'halted', 'cancelled', 'canceled', 'expired']),
  cancelled: new Set(['cancelled', 'canceled', 'created', 'active']),
  canceled: new Set(['canceled', 'cancelled', 'created', 'active']),
  completed: new Set(['completed', 'created', 'active']),
  expired: new Set(['expired', 'created', 'active']),
};

export function hasLiveRazorpayCredentials(): boolean {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || '';
  return Boolean(keyId && keySecret);
}

function getAuthHeader(): string {
  return `Basic ${Buffer.from(
    `${process.env.RAZORPAY_KEY_ID?.trim()}:${process.env.RAZORPAY_KEY_SECRET?.trim()}`
  ).toString('base64')}`;
}

export function timingSafeHexEquals(expectedHex: string, providedHex: string): boolean {
  try {
    const clean = providedHex.trim().toLowerCase();
    if (!/^[a-f0-9]+$/.test(clean)) return false;
    const a = Buffer.from(expectedHex, 'hex');
    const b = Buffer.from(clean, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function verifyRazorpaySubscriptionSignature(input: {
  paymentId: string;
  subscriptionId: string;
  signature: string;
  secret: string;
}): boolean {
  if (!input.paymentId || !input.subscriptionId || !input.signature || !input.secret) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', input.secret)
    .update(`${input.paymentId}|${input.subscriptionId}`)
    .digest('hex');
  return timingSafeHexEquals(expected, input.signature);
}

export async function ensureRazorpayPlanId(
  plan: RazorpayPlanSpec
): Promise<{ planId: string; mode: 'live' | 'sandbox' }> {
  const envKey = `RAZORPAY_PLAN_${plan.slug.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`;
  const envPlanId = process.env[envKey]?.trim();
  if (envPlanId) {
    return { planId: envPlanId, mode: hasLiveRazorpayCredentials() ? 'live' : 'sandbox' };
  }

  const cached = persistentStore.razorpayPlanIds[plan.slug];
  if (cached && (!hasLiveRazorpayCredentials() || cached.startsWith('plan_'))) {
    return { planId: cached, mode: hasLiveRazorpayCredentials() ? 'live' : 'sandbox' };
  }

  if (!hasLiveRazorpayCredentials()) {
    const sandboxPlanId = `plan_sandbox_${plan.slug}`;
    persistentStore.razorpayPlanIds[plan.slug] = sandboxPlanId;
    persistStoreNow();
    return { planId: sandboxPlanId, mode: 'sandbox' };
  }

  const res = await fetch('https://api.razorpay.com/v1/plans', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: getAuthHeader(),
    },
    body: JSON.stringify({
      period: 'monthly',
      interval: 1,
      item: {
        name: `Varkyro ${plan.name} Plan`,
        amount: plan.monthlyPriceMinor,
        currency: plan.currency,
        description: `Monthly email infrastructure subscription for ${plan.name}`,
      },
      notes: { planSlug: plan.slug },
    }),
  });
  if (!res.ok) {
    throw new Error(`Razorpay Plans API rejected plan creation (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as { id?: string };
  if (!data.id || typeof data.id !== 'string') {
    throw new Error('Razorpay Plans API did not return a valid plan ID.');
  }
  persistentStore.razorpayPlanIds[plan.slug] = data.id;
  persistStoreNow();
  return { planId: data.id, mode: 'live' };
}

export async function createRazorpaySubscriptionRemote(input: {
  ownerId: string;
  plan: RazorpayPlanSpec;
  totalCount?: number;
  customerEmail?: string;
}): Promise<{
  subscriptionId: string;
  planId: string;
  shortUrl?: string;
  status: BillingSubscriptionStatus;
  mode: 'live' | 'sandbox';
}> {
  const { planId, mode } = await ensureRazorpayPlanId(input.plan);
  if (mode === 'sandbox') {
    return {
      subscriptionId: `sub_sandbox_${crypto.randomUUID().slice(0, 12)}`,
      planId,
      status: 'created',
      mode: 'sandbox',
    };
  }

  const res = await fetch('https://api.razorpay.com/v1/subscriptions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: getAuthHeader(),
    },
    body: JSON.stringify({
      plan_id: planId,
      total_count: Math.min(Math.max(input.totalCount || 120, 1), 120),
      quantity: 1,
      customer_notify: 1,
      notes: {
        ownerId: input.ownerId,
        planSlug: input.plan.slug,
        ...(input.customerEmail ? { customerEmail: input.customerEmail } : {}),
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Razorpay Subscriptions API rejected creation (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as { id?: string; short_url?: string; status?: string };
  if (!data.id || typeof data.id !== 'string') {
    throw new Error('Razorpay Subscriptions API did not return a valid subscription ID.');
  }
  return {
    subscriptionId: data.id,
    planId,
    shortUrl: data.short_url,
    status: (data.status as BillingSubscriptionStatus) || 'created',
    mode: 'live',
  };
}

export async function cancelRazorpaySubscriptionRemote(input: {
  subscriptionId: string;
  cancelAtCycleEnd: boolean;
}): Promise<{ cancelled: boolean; mode: 'live' | 'sandbox' }> {
  if (!hasLiveRazorpayCredentials() || input.subscriptionId.startsWith('sub_sandbox_')) {
    return { cancelled: true, mode: 'sandbox' };
  }
  const res = await fetch(
    `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(input.subscriptionId)}/cancel`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: getAuthHeader(),
      },
      body: JSON.stringify({ cancel_at_cycle_end: input.cancelAtCycleEnd ? 1 : 0 }),
    }
  );
  if (!res.ok) {
    throw new Error(`Razorpay Subscription cancel rejected (HTTP ${res.status}).`);
  }
  return { cancelled: true, mode: 'live' };
}

function recordSubEvent(input: {
  ownerId: string;
  subscriptionId: string;
  eventId: string;
  eventType: string;
  previousStatus?: string;
  newStatus: BillingSubscriptionStatus;
  payloadSummary: string;
}): ServerRazorpaySubscriptionEvent {
  const evt: ServerRazorpaySubscriptionEvent = {
    id: `subevt_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: input.ownerId,
    subscriptionId: input.subscriptionId,
    eventId: input.eventId,
    eventType: input.eventType,
    previousStatus: input.previousStatus,
    newStatus: input.newStatus,
    payloadSummary: input.payloadSummary,
    createdAtIso: new Date().toISOString(),
  };
  persistentStore.razorpaySubscriptionEvents.unshift(evt);
  if (persistentStore.razorpaySubscriptionEvents.length > 500) {
    persistentStore.razorpaySubscriptionEvents.pop();
  }
  return evt;
}

export function applySubscriptionWebhookEvent(input: {
  eventId: string;
  eventType: string;
  body: Record<string, any>;
  plans: RazorpayPlanSpec[];
  formatAmount: (minor: number, currency: string) => string;
}): {
  handled: boolean;
  ownerId?: string;
  subscriptionId?: string;
  newStatus?: BillingSubscriptionStatus;
  rejectedReason?: string;
} {
  const subEntity = input.body?.payload?.subscription?.entity;
  const payEntity = input.body?.payload?.payment?.entity;
  const refEntity = input.body?.payload?.refund?.entity;

  const eventMap: Record<string, BillingSubscriptionStatus> = {
    'subscription.authenticated': 'authenticated',
    'subscription.activated': 'active',
    'subscription.charged': 'active',
    'subscription.pending': 'pending',
    'subscription.halted': 'halted',
    'subscription.cancelled': 'cancelled',
    'subscription.completed': 'completed',
    'subscription.expired': 'expired',
  };

  if (eventMap[input.eventType] && subEntity?.id) {
    const subscriptionId = String(subEntity.id);
    const targetStatus = eventMap[input.eventType];

    // Resolve owner by existing/pending subscriptionId or signed notes.ownerId
    let ownerId: string | undefined;
    let currentSub: ServerBillingSubscription | undefined;
    for (const [uid, sub] of Object.entries(persistentStore.workspaceSubscriptions)) {
      if (sub.razorpaySubscriptionId === subscriptionId || sub.pendingSubscriptionId === subscriptionId) {
        ownerId = uid;
        currentSub = sub;
        break;
      }
    }
    if (!ownerId && typeof subEntity.notes?.ownerId === 'string') {
      const noteOwnerId: string = subEntity.notes.ownerId;
      ownerId = noteOwnerId;
      currentSub = persistentStore.workspaceSubscriptions[noteOwnerId];
    }
    if (!ownerId || !currentSub) {
      return { handled: false, subscriptionId, rejectedReason: 'Workspace subscription not found' };
    }

    const previousStatus = currentSub.status;
    if (!VALID_TRANSITIONS[previousStatus]?.has(targetStatus)) {
      return {
        handled: false,
        ownerId,
        subscriptionId,
        rejectedReason: `Disallowed transition ${previousStatus} -> ${targetStatus}`,
      };
    }

    const serverPendingSlug =
      currentSub.pendingSubscriptionId === subscriptionId ? currentSub.pendingPlanSlug : undefined;
    const planSlug =
      serverPendingSlug ||
      (typeof subEntity.notes?.planSlug === 'string'
        ? subEntity.notes.planSlug.toLowerCase()
        : currentSub.planSlug);
    const plan = input.plans.find((p) => p.slug === planSlug);

    currentSub.status = targetStatus;
    currentSub.razorpaySubscriptionId = subscriptionId;
    if (typeof subEntity.plan_id === 'string') {
      currentSub.razorpayPlanId = subEntity.plan_id;
    } else if (currentSub.pendingSubscriptionId === subscriptionId && currentSub.pendingPlanId) {
      currentSub.razorpayPlanId = currentSub.pendingPlanId;
    }
    if (typeof subEntity.current_start === 'number') {
      currentSub.currentPeriodStartIso = new Date(subEntity.current_start * 1000).toISOString();
    }
    if (typeof subEntity.current_end === 'number') {
      currentSub.currentPeriodEndIso = new Date(subEntity.current_end * 1000).toISOString();
    }
    if ((targetStatus === 'active' || targetStatus === 'authenticated') && plan) {
      currentSub.planSlug = plan.slug;
      currentSub.planName = plan.name;
      currentSub.emailsLimit = plan.emailsLimit;
      currentSub.dailyLimit = plan.dailyLimit;
      currentSub.sandboxOnly = plan.sandboxOnly;
      currentSub.domainsLimit = plan.domainsLimit;
      currentSub.mailboxesLimit = plan.mailboxesLimit ?? null;
      currentSub.storageLimitBytes = plan.storageLimitBytes ?? null;
      if (currentSub.pendingSubscriptionId === subscriptionId) {
        currentSub.pendingSubscriptionId = undefined;
        currentSub.pendingPlanSlug = undefined;
        currentSub.pendingPlanId = undefined;
      }
    }
    if (targetStatus === 'cancelled') {
      currentSub.cancelAtCycleEnd = false;
    }
    currentSub.updatedAtIso = new Date().toISOString();

    // If subscription.charged carries a payment entity, record payment + invoice idempotently
    if (input.eventType === 'subscription.charged' && subEntity?.id) {
      const rzpPayId = String(payEntity?.id || `rzp_ch_${crypto.randomUUID().slice(0, 10)}`);
      if (!persistentStore.billingPaymentsStore.some((p) => p.razorpayPaymentId === rzpPayId)) {
        const amountMinor = typeof payEntity?.amount === 'number' ? payEntity.amount : (plan?.monthlyPriceMinor || 0);
        const currency = typeof payEntity?.currency === 'string' ? payEntity.currency.toUpperCase() : (plan?.currency || 'INR');
        const amountFormatted = input.formatAmount(amountMinor, currency);
        const nowIso = new Date().toISOString();
        const payment: ServerBillingPayment = {
          id: `payrec_${crypto.randomUUID().slice(0, 10)}`,
          ownerId,
          planSlug: currentSub.planSlug,
          planName: currentSub.planName,
          paymentMode: 'subscription',
          billingCycle: 'monthly',
          razorpayOrderId: typeof payEntity?.order_id === 'string' ? payEntity.order_id : subscriptionId,
          razorpayPaymentId: rzpPayId,
          amountMinor,
          amountFormatted,
          currency,
          status: 'captured',
          signatureVerified: true,
          createdAtIso: nowIso,
        };
        persistentStore.billingPaymentsStore.unshift(payment);
        const invoice: ServerBillingInvoice = {
          id: `invrec_${crypto.randomUUID().slice(0, 10)}`,
          ownerId,
          paymentId: payment.id,
          invoiceNumber: `INV-${new Date().getFullYear()}-${String(
            persistentStore.billingInvoicesStore.length + 1001
          )}`,
          planName: `${currentSub.planName} (monthly)`,
          billingCycle: 'monthly',
          amountMinor,
          amountFormatted,
          currency,
          gstNote: plan?.gstNote,
          status: 'paid',
          issuedAtIso: nowIso,
        };
        persistentStore.billingInvoicesStore.unshift(invoice);

        // Send quota_reset auto email and reset usage for the new billing cycle
        currentSub.emailsUsed = 0;
        const billingProfile = persistentStore.billingProfiles[ownerId];
        const authUser = persistentStore.authUsers[ownerId];
        const targetEmail = billingProfile?.billingEmail || authUser?.email;
        if (targetEmail) {
          void import('./autoEmailEngine.ts').then((mod) => {
            void mod.triggerSystemAutoEmail({
              ownerId,
              recipientEmail: targetEmail,
              eventType: 'quota_reset',
              dedupKey: `quota_reset:${ownerId}:${currentSub.currentPeriodStartIso.slice(0, 10)}`,
              metadata: { planName: currentSub.planName },
            }).catch(() => {});
          });
        }
      }
    }

    recordSubEvent({
      ownerId,
      subscriptionId,
      eventId: input.eventId,
      eventType: input.eventType,
      previousStatus,
      newStatus: targetStatus,
      payloadSummary: `${previousStatus} → ${targetStatus} (${currentSub.planName})`,
    });
    persistStoreNow();
    return { handled: true, ownerId, subscriptionId, newStatus: targetStatus };
  }

  if (input.eventType === 'payment.failed' && payEntity?.id) {
    const ownerId =
      typeof payEntity.notes?.ownerId === 'string' ? payEntity.notes.ownerId : undefined;
    const targetSub = ownerId ? persistentStore.workspaceSubscriptions[ownerId] : undefined;
    if (ownerId && targetSub) {
      recordSubEvent({
        ownerId,
        subscriptionId: targetSub.razorpaySubscriptionId || String(payEntity.order_id || payEntity.id),
        eventId: input.eventId,
        eventType: input.eventType,
        previousStatus: targetSub.status,
        newStatus: targetSub.status,
        payloadSummary: `Payment failed (${payEntity.error_description || payEntity.id})`,
      });
      persistStoreNow();
      return { handled: true, ownerId, newStatus: targetSub.status };
    }
  }

  if (input.eventType === 'refund.processed' && refEntity?.payment_id) {
    const payRec = persistentStore.billingPaymentsStore.find(
      (p) => p.razorpayPaymentId === String(refEntity.payment_id)
    );
    if (payRec) {
      const wasAlreadyRefunded = payRec.status === 'refunded';
      payRec.status = 'refunded';
      const inv = persistentStore.billingInvoicesStore.find((i) => i.paymentId === payRec.id);
      if (inv) inv.status = 'refunded';
      const refundRec = persistentStore.billingRefundsStore.find(
        (r) => r.paymentId === payRec.id && r.status !== 'processed'
      );
      if (refundRec) {
        refundRec.status = 'processed';
        refundRec.processedAtIso = new Date().toISOString();
        if (typeof refEntity.id === 'string' && refEntity.id) {
          refundRec.razorpayRefundId = refEntity.id;
        }
      }
      const previousStatus = persistentStore.workspaceSubscriptions[payRec.ownerId]?.status;
      if (!wasAlreadyRefunded) {
        downgradeSubscriptionToFree(payRec.ownerId);
      }
      const targetSub = persistentStore.workspaceSubscriptions[payRec.ownerId];
      recordSubEvent({
        ownerId: payRec.ownerId,
        subscriptionId: targetSub?.razorpaySubscriptionId || payRec.razorpayOrderId,
        eventId: input.eventId,
        eventType: input.eventType,
        previousStatus,
        newStatus: targetSub?.status || 'canceled',
        payloadSummary: `Refund processed for ${payRec.razorpayPaymentId}; downgraded to Free plan`,
      });
      persistStoreNow();
      return { handled: true, ownerId: payRec.ownerId, newStatus: targetSub?.status };
    }
  }

  return { handled: false };
}

export function downgradeSubscriptionToFree(ownerId: string): { canceledRazorpaySubscriptionId?: string } {
  const now = new Date();
  const nextMonth = new Date(now.getTime() + 30 * 86400 * 1000);
  const existing = persistentStore.workspaceSubscriptions[ownerId];
  const canceledRazorpaySubscriptionId = existing?.razorpaySubscriptionId;
  persistentStore.workspaceSubscriptions[ownerId] = {
    id: existing?.id || `sub_${crypto.randomUUID().slice(0, 12)}`,
    ownerId,
    planSlug: 'free',
    planName: 'Free',
    billingCycle: 'monthly',
    status: 'canceled',
    emailsLimit: 1000,
    emailsUsed: existing?.emailsUsed || 0,
    dailyLimit: 50,
    sandboxUsedToday: existing?.sandboxUsedToday || 0,
    sandboxUsageDate: now.toISOString().slice(0, 10),
    sandboxOnly: true,
    domainsLimit: 1,
    mailboxesLimit: 2,
    storageLimitBytes: 50 * 1024 * 1024,
    currentPeriodStartIso: existing?.currentPeriodStartIso || now.toISOString(),
    currentPeriodEndIso: nextMonth.toISOString(),
    updatedAtIso: now.toISOString(),
  };
  return { canceledRazorpaySubscriptionId };
}
