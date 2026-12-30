import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  FileText,
  Info,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { VarkyroMark } from '../Logo';
import { SpotlightCard } from '../Components/SpotlightCard';
import {
  cancelRazorpaySubscription,
  createRazorpayOrder,
  fetchBillingPlans,
  fetchBillingSummary,
  fetchRazorpaySubscriptionEvents,
  requestRazorpayRefund,
  updateBillingProfile,
  verifyRazorpayPayment,
  type RazorpaySubscriptionEventRecord,
} from '../lib/apiClient';
import { mmdOrchestrator } from '../lib/mmdEngine';
import type {
  BillingCycle,
  BillingInvoiceRecord,
  BillingSummarySnapshot,
  PricingPlanRecord,
  RazorpayCheckoutOrder,
  UserSession,
} from '../lib/types';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      close?: () => void;
      on?: (event: string, cb: (resp: Record<string, any>) => void) => void;
    };
  }
}

interface PricingPageProps {
  mode: 'landing' | 'workspace';
  session?: UserSession | null;
  onSelectPlanUnauthenticated?: (planSlug: string, cycle: BillingCycle) => void;
  onContactEnterprise?: () => void;
  onReturnToBilling?: () => void;
}

function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function downloadInvoiceReceipt(
  invoice: BillingInvoiceRecord,
  workspaceName: string,
  billingEmail?: string,
  taxIdGstin?: string
) {
  const lines = [
    '====================================================',
    'VARKYRO — TRANSACTIONAL INFRASTRUCTURE INVOICE',
    '====================================================',
    `Invoice Number : ${invoice.invoiceNumber}`,
    `Workspace      : ${workspaceName}`,
    billingEmail ? `Billing Email  : ${billingEmail}` : null,
    taxIdGstin ? `Tax ID / GSTIN : ${taxIdGstin}` : null,
    `Plan           : ${invoice.planName}`,
    `Billing Cycle  : ${invoice.billingCycle}`,
    `Amount         : ${invoice.amountFormatted} (${invoice.currency})`,
    invoice.gstNote ? `Tax Note       : ${invoice.gstNote}` : null,
    `Status         : ${invoice.status.toUpperCase()}`,
    `Issued At      : ${new Date(invoice.issuedAtIso).toUTCString()}`,
    'Verified By    : Varkyro MMD Billing & Razorpay HMAC',
    '====================================================',
  ]
    .filter(Boolean)
    .join('\n');

  const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${invoice.invoiceNumber}.txt`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export const PricingPage: React.FC<PricingPageProps> = ({
  mode,
  session,
  onSelectPlanUnauthenticated,
  onContactEnterprise,
  onReturnToBilling,
}) => {
  const isLanding = mode === 'landing';

  const [plans, setPlans] = useState<PricingPlanRecord[]>([]);
  const [catalogSource, setCatalogSource] = useState<string>('');
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [plansError, setPlansError] = useState('');

  const [summary, setSummary] = useState<BillingSummarySnapshot | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);

  const [billingEmailInput, setBillingEmailInput] = useState('');
  const [billingAddressInput, setBillingAddressInput] = useState('');
  const [taxIdInput, setTaxIdInput] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savedProfileFlash, setSavedProfileFlash] = useState(false);

  const [pendingOrder, setPendingOrder] = useState<RazorpayCheckoutOrder | null>(null);
  const [busyPlanSlug, setBusyPlanSlug] = useState<string | null>(null);
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const [refundingId, setRefundingId] = useState<string | null>(null);
  const [cancellingSub, setCancellingSub] = useState(false);
  const [subEvents, setSubEvents] = useState<RazorpaySubscriptionEventRecord[]>([]);
  const [paymentOutcome, setPaymentOutcome] = useState<{
    status: 'failed' | 'pending' | 'cancelled';
    message: string;
    plan?: PricingPlanRecord;
  } | null>(null);
  const [verifiedSuccess, setVerifiedSuccess] = useState<{
    planName: string;
    amountFormatted: string;
    paymentId: string;
    subscriptionStatus: string;
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const isVerifyingRef = useRef(false);
  const processedPaymentIdsRef = useRef<Set<string>>(new Set());
  const rzpInstanceRef = useRef<{ open: () => void; close?: () => void } | null>(null);
  const lastAttemptedPlanRef = useRef<PricingPlanRecord | null>(null);
  const redirectCheckedRef = useRef(false);

  const loadCatalog = useCallback(async () => {
    setLoadingPlans(true);
    setPlansError('');
    try {
      const data = await fetchBillingPlans();
      setPlans(data.plans);
      setCatalogSource(data.source);
    } catch (err) {
      setPlansError(err instanceof Error ? err.message : 'Unable to load pricing catalog.');
    } finally {
      setLoadingPlans(false);
    }
  }, []);

  const loadSummary = useCallback(async () => {
    if (!session?.uid) return;
    setLoadingSummary(true);
    try {
      const [data, events] = await Promise.all([
        fetchBillingSummary(session.uid),
        fetchRazorpaySubscriptionEvents(),
      ]);
      setSummary(data);
      setSubEvents(events);
      setBillingEmailInput(data.billingProfile?.billingEmail || session.email || '');
      setBillingAddressInput(data.billingProfile?.billingAddress || '');
      setTaxIdInput(data.billingProfile?.taxIdGstin || '');
    } catch {
      // Keep UI resilient
    } finally {
      setLoadingSummary(false);
    }
  }, [session?.uid, session?.email]);

  const handleCancelSubscription = async () => {
    setCancellingSub(true);
    setStatusMessage(null);
    try {
      const res = await cancelRazorpaySubscription(true);
      setSummary(res.summary);
      const events = await fetchRazorpaySubscriptionEvents();
      setSubEvents(events);
      setStatusMessage({
        type: 'success',
        text: `Subscription scheduled for cancellation at period end (${res.mode} mode).`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to cancel subscription.',
      });
    } finally {
      setCancellingSub(false);
    }
  };

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    if (!isLanding && session?.uid) {
      void loadSummary();
    }
  }, [isLanding, session?.uid, loadSummary]);

  const handleCompleteVerification = useCallback(
    async (orderId: string, paymentId: string, signature: string) => {
      if (!session?.uid) return;
      if (!orderId || !paymentId || !signature) {
        setPaymentOutcome({
          status: 'failed',
          message: 'Payment callback was incomplete or missing signature. No plan was activated.',
          plan: lastAttemptedPlanRef.current || undefined,
        });
        setStatusMessage({
          type: 'error',
          text: 'Payment callback was missing verification parameters. Please retry checkout.',
        });
        return;
      }
      const dedupKey = `${orderId}:${paymentId}`;
      if (isVerifyingRef.current || processedPaymentIdsRef.current.has(dedupKey)) {
        return;
      }
      isVerifyingRef.current = true;
      setVerifyingPayment(true);
      setStatusMessage(null);
      setPaymentOutcome(null);
      try {
        const result = await verifyRazorpayPayment(session.uid, {
          orderId,
          paymentId,
          signature,
        });
        if (!result.verified) {
          throw new Error('Server payment verification was not confirmed.');
        }
        processedPaymentIdsRef.current.add(dedupKey);
        try {
          rzpInstanceRef.current?.close?.();
        } catch {
          // checkout popup already closed
        }
        rzpInstanceRef.current = null;
        setPendingOrder(null);
        setBusyPlanSlug(null);
        setSummary(result.summary);
        const events = await fetchRazorpaySubscriptionEvents();
        setSubEvents(events);
        setVerifiedSuccess({
          planName: result.summary.subscription.planName,
          amountFormatted: result.payment.amountFormatted,
          paymentId: result.payment.razorpayPaymentId || paymentId,
          subscriptionStatus: result.summary.subscription.status || 'active',
        });
        setStatusMessage({
          type: 'success',
          text: `Payment verified (${result.payment.amountFormatted}). ${result.summary.subscription.planName} plan is now active.`,
        });
        void mmdOrchestrator.reportEvent(session.uid, {
          service: 'admin',
          action: 'billing.payment_verified',
          detail: `${result.payment.planName} · ${result.payment.amountFormatted}`,
          severity: 'success',
          actor: session.email,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Payment verification failed.';
        setBusyPlanSlug(null);
        setPaymentOutcome({
          status: /pending/i.test(msg) ? 'pending' : 'failed',
          message: msg,
          plan: lastAttemptedPlanRef.current || undefined,
        });
        setStatusMessage({
          type: 'error',
          text: msg,
        });
      } finally {
        isVerifyingRef.current = false;
        setVerifyingPayment(false);
      }
    },
    [session?.uid, session?.email]
  );

  // Same-tab Razorpay redirect callback handling (never activates without backend HMAC verification)
  useEffect(() => {
    if (redirectCheckedRef.current || !session?.uid || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const rzpOrderId = params.get('razorpay_order_id') || '';
    const rzpPaymentId = params.get('razorpay_payment_id') || '';
    const rzpSignature = params.get('razorpay_signature') || '';
    const redirectStatus = (params.get('payment_status') || '').toLowerCase();

    if (rzpOrderId && rzpPaymentId && rzpSignature) {
      redirectCheckedRef.current = true;
      window.history.replaceState({}, '', window.location.pathname);
      void handleCompleteVerification(rzpOrderId, rzpPaymentId, rzpSignature);
    } else if (redirectStatus === 'cancelled' || redirectStatus === 'failed' || redirectStatus === 'pending') {
      redirectCheckedRef.current = true;
      window.history.replaceState({}, '', window.location.pathname);
      const text =
        redirectStatus === 'pending'
          ? 'Payment is still pending confirmation from Razorpay. Your plan will activate once verified.'
          : redirectStatus === 'cancelled'
          ? 'Payment checkout was cancelled before completion. No charge was activated.'
          : 'Payment failed during gateway checkout. Please retry safely.';
      setPaymentOutcome({
        status: redirectStatus,
        message: text,
        plan: lastAttemptedPlanRef.current || undefined,
      });
      setStatusMessage({ type: 'error', text });
    }
  }, [session?.uid, handleCompleteVerification]);

  const handleStartCheckout = async (plan: PricingPlanRecord) => {
    if (plan.isEnterprise) {
      if (onContactEnterprise) {
        onContactEnterprise();
      } else {
        setStatusMessage({
          type: 'success',
          text: 'Enterprise sales inquiry logged. Reach hello@varkyro.com for custom volume & dedicated SLA provisioning.',
        });
      }
      return;
    }

    if (!session) {
      onSelectPlanUnauthenticated?.(plan.slug, 'monthly');
      return;
    }

    lastAttemptedPlanRef.current = plan;
    setBusyPlanSlug(plan.slug);
    setStatusMessage(null);
    setPaymentOutcome(null);
    setVerifiedSuccess(null);

    try {
      const order = await createRazorpayOrder(session.uid, {
        planSlug: plan.slug,
        billingCycle: 'monthly',
        paymentMode: 'subscription',
      });

      if (order.mode === 'live' && order.keyId) {
        const scriptReady = await loadRazorpayCheckoutScript();
        if (scriptReady && window.Razorpay) {
          let handledTerminalEvent = false;
          const rzp = new window.Razorpay({
            key: order.keyId,
            amount: order.amountMinor,
            currency: order.currency,
            name: 'Varkyro',
            description: `${order.planName} · Monthly`,
            order_id: order.orderId,
            prefill: {
              name: session.displayName,
              email: billingEmailInput || session.email,
            },
            theme: { color: '#09090B' },
            modal: {
              ondismiss: () => {
                if (handledTerminalEvent) return;
                rzpInstanceRef.current = null;
                setBusyPlanSlug(null);
                setVerifyingPayment(false);
                const msg = 'Checkout closed before payment completion. No charge was activated.';
                setPaymentOutcome({ status: 'cancelled', message: msg, plan });
                setStatusMessage({ type: 'error', text: msg });
              },
            },
            handler: (resp: Record<string, string>) => {
              handledTerminalEvent = true;
              void handleCompleteVerification(
                resp.razorpay_order_id || order.orderId,
                resp.razorpay_payment_id || '',
                resp.razorpay_signature || ''
              );
            },
          });
          rzpInstanceRef.current = rzp;
          rzp.on?.('payment.failed', (resp: Record<string, any>) => {
            handledTerminalEvent = true;
            setBusyPlanSlug(null);
            setVerifyingPayment(false);
            const reason =
              resp?.error?.description ||
              resp?.error?.reason ||
              'Payment could not be completed. Please try again.';
            setPaymentOutcome({ status: 'failed', message: String(reason), plan });
            setStatusMessage({ type: 'error', text: String(reason) });
          });
          rzp.open();
          return;
        }
      }

      setBusyPlanSlug(null);
      setPendingOrder(order);
    } catch (err) {
      setBusyPlanSlug(null);
      const msg = err instanceof Error ? err.message : 'Unable to initiate Razorpay checkout.';
      setPaymentOutcome({ status: 'failed', message: msg, plan });
      setStatusMessage({ type: 'error', text: msg });
    }
  };

  const handleRefundPayment = async (paymentId: string) => {
    if (!session?.uid) return;
    setRefundingId(paymentId);
    setStatusMessage(null);
    try {
      const res = await requestRazorpayRefund(
        session.uid,
        paymentId,
        'Workspace self-service refund'
      );
      setSummary(res.summary);
      if (res.requiresAdminApproval || res.refund.status === 'pending_approval') {
        setStatusMessage({
          type: 'success',
          text: 'Refund requested, awaiting approval',
        });
      } else {
        setStatusMessage({
          type: 'success',
          text: `Refund ${res.refund.razorpayRefundId} processed (${res.refund.amountFormatted}).`,
        });
      }
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Refund request failed.',
      });
    } finally {
      setRefundingId(null);
    }
  };

  const handleSaveBillingProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const updated = await updateBillingProfile({
        billingEmail: billingEmailInput,
        billingAddress: billingAddressInput,
        taxIdGstin: taxIdInput,
      });
      setSummary((prev) => (prev ? { ...prev, billingProfile: updated } : prev));
      setSavedProfileFlash(true);
      window.setTimeout(() => setSavedProfileFlash(false), 1800);
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save billing profile.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const renderSuccessModal = () => {
    if (!verifiedSuccess) return null;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
        <div className="w-full max-w-md rounded-2xl bg-[#0C0C0F] text-white border border-emerald-500/30 shadow-2xl p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-lg font-semibold text-white">Payment Successful!</h3>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Your subscription has been activated successfully.
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#08080A] p-4 space-y-2 text-xs text-left">
            <div className="flex items-center justify-between">
              <span className="text-zinc-400">Active Plan</span>
              <span className="font-semibold text-white">{verifiedSuccess.planName}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-400">Verified Amount</span>
              <span className="font-mono text-white">{verifiedSuccess.amountFormatted}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-400">Payment ID</span>
              <span className="font-mono text-zinc-300">{verifiedSuccess.paymentId}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-400">Status</span>
              <span className="font-mono uppercase text-emerald-400">
                {verifiedSuccess.subscriptionStatus}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setVerifiedSuccess(null);
              void loadSummary();
              onReturnToBilling?.();
            }}
            className="w-full h-10 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors cursor-pointer"
          >
            DONE
          </button>
        </div>
      </div>
    );
  };

  const renderCheckoutModal = () => {
    if (!pendingOrder) return null;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
        <div className="w-full max-w-md rounded-2xl bg-[#0C0C0F] text-white border border-white/15 shadow-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between bg-[#08080A]">
            <div className="flex items-center gap-2.5">
              <VarkyroMark size={22} variant="dark" withTile />
              <div>
                <h3 className="text-sm font-semibold text-white">Razorpay Verified Checkout</h3>
                <p className="text-[11px] text-zinc-400 font-mono">{pendingOrder.orderId}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setPendingOrder(null);
                setPaymentOutcome({
                  status: 'cancelled',
                  message: 'Checkout was closed before payment confirmation. No subscription change was applied.',
                  plan: lastAttemptedPlanRef.current || undefined,
                });
              }}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
              aria-label="Close checkout"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 space-y-5">
            <div className="rounded-xl border border-white/10 bg-[#08080A] p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Plan</span>
                <span className="font-semibold text-white">{pendingOrder.planName}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Billing Cycle</span>
                <span className="font-mono text-zinc-200">Monthly (INR)</span>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-white/10">
                <span className="text-zinc-300 font-medium">Server-verified amount</span>
                <span className="text-lg font-semibold text-white tabular-nums">
                  {pendingOrder.amountFormatted}
                </span>
              </div>
            </div>

            <div className="flex items-start gap-2.5 text-[11px] text-zinc-400 leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-white shrink-0 mt-0.5" />
              <span>
                {pendingOrder.mode === 'sandbox'
                  ? 'Sandbox HMAC verification active until live Razorpay keys are configured in the server environment. GST extra where applicable.'
                  : 'Razorpay HMAC-SHA256 signature verification enforced on server. GST extra where applicable.'}
              </span>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setPendingOrder(null);
                  setPaymentOutcome({
                    status: 'cancelled',
                    message: 'Checkout was cancelled before payment verification. You can safely retry anytime.',
                    plan: lastAttemptedPlanRef.current || undefined,
                  });
                }}
                className="flex-1 h-10 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={verifyingPayment}
                onClick={() =>
                  void handleCompleteVerification(
                    pendingOrder.orderId,
                    pendingOrder.previewPaymentId || '',
                    pendingOrder.previewSignature || ''
                  )
                }
                className="flex-1 h-10 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{verifyingPayment ? 'Verifying...' : 'Confirm & Activate'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const activePlans = plans.filter((p) => p.active !== false && p.deprecated !== true);
  const isEnterpriseTier = (plan: PricingPlanRecord) => plan.tierGroup === 'enterprise';

  const standardPlans = activePlans.filter((p) => !isEnterpriseTier(p));
  const enterprisePlans = activePlans.filter(isEnterpriseTier);

  const renderEnterpriseCard = (
    plan: PricingPlanRecord,
    opts?: { isWorkspace?: boolean; isCurrent?: boolean; busy?: boolean }
  ) => {
    const flagship = Boolean(plan.isFlagship || plan.slug === 'enterprise-ultimate');
    const isCurrent = Boolean(opts?.isCurrent);
    const busy = Boolean(opts?.busy);
    const audienceLabel = plan.audience || (flagship ? 'Large Organizations' : 'Growing Businesses');
    const badgeLabel = plan.badge || (flagship ? 'Most Popular Enterprise' : undefined);

    return (
      <div
        key={plan.slug}
        className={`relative rounded-2xl p-6 sm:p-8 flex flex-col justify-between h-full transition-colors ${
          flagship
            ? 'border border-amber-300/45 bg-gradient-to-b from-[#17120A] via-[#0E0E11] to-[#08080A] shadow-[0_24px_80px_-32px_rgba(251,191,36,0.32)]'
            : 'border border-slate-500/30 bg-[#0A0C10]'
        } ${isCurrent ? 'ring-1 ring-white/50' : ''}`}
      >
        <div>
          {/* Top header row: audience + flagship badge */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <span
              className={`text-[11px] font-semibold uppercase tracking-[0.12em] ${
                flagship ? 'text-amber-300' : 'text-slate-400'
              }`}
            >
              {audienceLabel}
            </span>
            {isCurrent ? (
              <span className="text-[11px] font-mono text-emerald-300 border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 rounded-md">
                Active Plan
              </span>
            ) : badgeLabel ? (
              <span className="text-[11px] font-semibold tracking-wide text-zinc-950 bg-amber-300 px-3 py-1 rounded-md">
                {badgeLabel}
              </span>
            ) : (
              <span className="text-[11px] font-medium text-slate-300 border border-slate-600/60 px-2.5 py-0.5 rounded-md">
                Fair Usage Policy
              </span>
            )}
          </div>

          {/* Plan title & description */}
          <h3 className="font-serif text-2xl sm:text-3xl tracking-[-0.02em] text-white">
            {plan.name}
          </h3>
          {flagship && (
            <p className="mt-1 text-xs font-medium text-amber-200/90">
              Recommended for Large Organizations
            </p>
          )}
          <p className="mt-2 text-sm text-zinc-400 leading-relaxed max-w-xl">
            {plan.description}
          </p>

          {/* Price block */}
          <div
            className={`mt-6 pb-6 border-b ${
              flagship ? 'border-amber-300/20' : 'border-white/10'
            }`}
          >
            <div className="flex items-baseline gap-2">
              <span className="text-4xl font-semibold text-white tracking-tight tabular-nums">
                {plan.monthlyDisplay}
              </span>
              <span className="text-sm text-zinc-400">/ month</span>
            </div>
            <p
              className={`text-xs font-mono mt-2 ${
                flagship ? 'text-amber-200/90' : 'text-slate-300'
              }`}
            >
              {plan.emailsLabel}
            </p>
            <p className="text-[11px] text-zinc-500 mt-1">
              {plan.policyNote ? `${plan.policyNote} · ` : ''}
              {plan.gstNote}
            </p>
          </div>

          {/* Features */}
          <div className="mt-6">
            {plan.includesFrom && (
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-amber-300 mb-4">
                {plan.includesFrom}
              </p>
            )}
            {!plan.includesFrom && (
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-400 mb-4">
                Included features
              </p>
            )}
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5 text-xs text-zinc-200">
              {plan.features.map((feat) => (
                <li key={feat} className="flex items-start gap-2">
                  <Check
                    className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                      flagship ? 'text-amber-300' : 'text-slate-300'
                    }`}
                  />
                  <span className="leading-snug">{feat}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* CTA */}
        <div
          className={`mt-8 pt-6 border-t ${
            flagship ? 'border-amber-300/20' : 'border-white/10'
          }`}
        >
          <button
            type="button"
            disabled={busy || isCurrent}
            onClick={() => void handleStartCheckout(plan)}
            className={`w-full h-11 rounded-xl text-xs sm:text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55 ${
              isCurrent
                ? 'border border-white/15 bg-[#101014] text-zinc-400 cursor-default'
                : flagship
                ? 'bg-amber-300 text-zinc-950 hover:bg-amber-200'
                : 'bg-white text-zinc-950 hover:bg-slate-200'
            }`}
          >
            {opts?.isWorkspace && <CreditCard className="w-4 h-4" />}
            <span>
              {busy
                ? 'Preparing Order...'
                : isCurrent
                ? 'Current Plan'
                : `Choose ${plan.name}`}
            </span>
            {!isCurrent && !busy && <ArrowRight className="w-4 h-4" />}
          </button>
          {flagship && (
            <p className="mt-2.5 text-center text-[11px] text-zinc-500">
              VARKYRO&apos;s flagship plan · Direct engineering escalation &amp; dedicated onboarding
            </p>
          )}
        </div>
      </div>
    );
  };

  if (isLanding) {
    return (
      <section
        id="pricing"
        className="section-defer py-24 px-4 sm:px-6 border-t border-white/10 bg-black"
      >
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <h2 className="font-serif text-[clamp(2.25rem,4.5vw,3.5rem)] leading-[1.08] tracking-[-0.02em] text-white text-balance">
              Transparent INR pricing built to scale
            </h2>
            <p className="mt-4 text-base text-zinc-400">
              Start in sandbox for free and upgrade cleanly across predictable monthly plans. GST extra where applicable.
            </p>
          </div>

          {statusMessage && (
            <div
              className={`mb-6 rounded-xl border px-4 py-3 text-center text-xs ${
                statusMessage.type === 'success'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-red-500/30 bg-red-500/10 text-red-300'
              }`}
            >
              {statusMessage.text}
            </div>
          )}

          {plansError && (
            <div className="mb-8 rounded-xl border border-white/15 bg-[#0A0A0D] p-4 text-center text-xs text-zinc-300">
              {plansError}
            </div>
          )}

          {loadingPlans ? (
            <div className="space-y-8">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-[340px] rounded-2xl border border-white/10 bg-[#08080A] animate-pulse"
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-14">
              {/* Standard Monthly Tiers */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {standardPlans.map((plan) => (
                  <SpotlightCard
                    key={plan.slug}
                    translucent
                    isActive={Boolean(plan.isPopular)}
                    className="p-5 flex flex-col justify-between h-full"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <h3 className="text-base font-semibold text-white">{plan.name}</h3>
                        {plan.isPopular && (
                          <span className="text-[11px] font-mono text-white border border-white/25 px-2 py-0.5 rounded-md">
                            Popular
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-zinc-400 min-h-[40px] leading-relaxed">
                        {plan.description}
                      </p>

                      <div className="mt-4 pb-4 border-b border-white/10">
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-3xl font-semibold text-white tracking-tight tabular-nums">
                            {plan.monthlyDisplay}
                          </span>
                          <span className="text-xs text-zinc-500">/mo</span>
                        </div>
                        <p className="text-[11px] font-mono text-zinc-300 mt-1.5 tabular-nums">
                          {plan.emailsLabel}
                        </p>
                        <p className="text-[11px] text-zinc-500 mt-0.5">
                          {plan.gstNote}
                        </p>
                      </div>

                      <ul className="mt-4 space-y-2 text-xs text-zinc-300">
                        {plan.features.map((feat) => (
                          <li key={feat} className="flex items-start gap-2">
                            <Check className="w-3.5 h-3.5 text-white shrink-0 mt-0.5" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-6 pt-4 border-t border-white/8">
                      <button
                        type="button"
                        onClick={() => void handleStartCheckout(plan)}
                        className={`w-full h-10 rounded-xl text-xs font-semibold transition-colors inline-flex items-center justify-center gap-2 cursor-pointer ${
                          plan.isPopular
                            ? 'bg-white text-zinc-950 hover:bg-zinc-200'
                            : 'bg-[#121216] text-white border border-white/15 hover:border-white/40 hover:bg-[#191920]'
                        }`}
                      >
                        <span>
                          {plan.slug === 'free'
                            ? 'Start Free Sandbox'
                            : `Choose ${plan.name}`}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </SpotlightCard>
                ))}
              </div>

              {/* Dedicated Enterprise Plans */}
              {enterprisePlans.length > 0 && (
                <div className="space-y-8 pt-6 border-t border-white/10">
                  <div className="text-center max-w-2xl mx-auto space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-amber-300">
                      Enterprise Plans
                    </p>
                    <h3 className="font-serif text-3xl sm:text-4xl tracking-[-0.02em] text-white">
                      Built for Growing Businesses &amp; Large Organizations
                    </h3>
                    <p className="text-sm text-zinc-400">
                      Compare available high-volume enterprise options.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
                    {enterprisePlans.map((plan) => renderEnterpriseCard(plan))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="mt-10 rounded-xl border border-white/10 bg-[#070709] p-4 text-center space-y-1 text-xs text-zinc-400">
            <p>
              All active plans (Free–Enterprise, up to ₹11,999/mo) focus on transactional email APIs, domain authentication, and reliable delivery controls.
            </p>
            <p className="text-[11px] text-zinc-500">
              SMS/OTP delivery is billed separately based on actual provider cost + platform margin.{' '}
              {catalogSource ? `(${catalogSource})` : ''}
            </p>
          </div>
        </div>
        {renderCheckoutModal()}
        {renderSuccessModal()}
      </section>
    );
  }

  // Embedded SaaS Workspace Billing Console
  const activeSub = summary?.subscription;
  const usagePct =
    activeSub && activeSub.emailsLimit
      ? Math.min(100, Math.round((activeSub.emailsUsed / activeSub.emailsLimit) * 100))
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Billing &amp; Usage Quotas
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            INR launch subscription tiers, Razorpay settlement status, GST invoice details, and refunds.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            void loadCatalog();
            void loadSummary();
          }}
          disabled={loadingSummary}
          className="px-3 py-2 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingSummary ? 'animate-spin' : ''}`} />
          <span>Sync</span>
        </button>
      </div>

      {statusMessage && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
            statusMessage.type === 'success'
              ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-300'
              : 'border-red-500/25 bg-red-500/15 text-red-300'
          }`}
        >
          <span className="inline-flex items-center gap-2 font-medium">
            {statusMessage.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
            <span>{statusMessage.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {paymentOutcome && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            {paymentOutcome.status === 'pending' ? (
              <Clock className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            )}
            <div>
              <p className="font-semibold text-amber-200 capitalize">
                Payment {paymentOutcome.status}
              </p>
              <p className="text-zinc-300 mt-0.5">{paymentOutcome.message}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {paymentOutcome.plan && (
              <button
                type="button"
                onClick={() => void handleStartCheckout(paymentOutcome.plan!)}
                className="px-3 py-1.5 rounded-lg bg-white text-zinc-950 font-semibold hover:bg-zinc-200 cursor-pointer"
              >
                Retry {paymentOutcome.plan.name}
              </button>
            )}
            <button
              type="button"
              onClick={() => setPaymentOutcome(null)}
              className="p-1.5 rounded-md border border-white/15 text-zinc-300 hover:text-white cursor-pointer"
              aria-label="Dismiss payment status"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Active Plan & Quotas */}
      <div className="rounded-xl border border-white/10 bg-[#08080A] p-5 grid grid-cols-1 md:grid-cols-4 gap-5 items-center">
        <div>
          <p className="text-[11px] font-mono text-zinc-500 uppercase">Current Plan</p>
          <p className="text-xl font-semibold text-white mt-1">
            {activeSub?.planName || 'Free'}
          </p>
          <p className="text-xs text-zinc-400 capitalize mt-0.5">
            {activeSub?.sandboxOnly ? 'Sandbox only' : 'Production monthly'} ·{' '}
            {activeSub?.status || 'active'}
          </p>
        </div>

        <div>
          <p className="text-[11px] font-mono text-zinc-500 uppercase">Monthly Emails</p>
          <p className="text-lg font-semibold text-white mt-1 tabular-nums">
            {activeSub?.emailsUsed ?? 0}{' '}
            <span className="text-xs font-normal text-zinc-500">
              / {activeSub?.emailsLimit ? activeSub.emailsLimit.toLocaleString() : 'Unlimited'}
            </span>
          </p>
          <div className="mt-1.5 h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div className="h-full bg-white" style={{ width: `${usagePct}%` }} />
          </div>
        </div>

        <div>
          <p className="text-[11px] font-mono text-zinc-500 uppercase">Domains / Mailboxes</p>
          <p className="text-sm font-semibold text-white mt-1 tabular-nums">
            {activeSub?.domainsLimit ?? 'Unlimited'} domains ·{' '}
            {activeSub?.mailboxesLimit ?? 'Unlimited'} inboxes
          </p>
          <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
            {activeSub?.storageLimitBytes
              ? `${Math.round(activeSub.storageLimitBytes / (1024 * 1024))} MB attachment quota`
              : activeSub?.dailyLimit
              ? `${activeSub.sandboxUsedToday ?? 0} / ${activeSub.dailyLimit} today`
              : 'Unlimited attachment quota'}
          </p>
        </div>

        <div className="md:text-right">
          <p className="text-[11px] font-mono text-zinc-500 uppercase">Payment Gateway</p>
          <p className="text-xs font-medium text-zinc-200 mt-1 inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-white" />
            <span>
              {summary?.razorpayMode === 'live'
                ? 'Razorpay Live'
                : 'Razorpay Sandbox (Setup keys in .env)'}
            </span>
          </p>
          {activeSub?.currentPeriodEndIso && (
            <p className="text-[11px] text-zinc-500 mt-0.5 tabular-nums">
              Period ends {new Date(activeSub.currentPeriodEndIso).toLocaleDateString()}
            </p>
          )}
        </div>
      </div>

      {/* Pricing Scope Notice */}
      <div className="rounded-xl border border-white/10 bg-[#0C0C0F] px-4 py-3 flex items-start gap-2.5 text-xs text-zinc-400">
        <Info className="w-4 h-4 text-zinc-300 shrink-0 mt-0.5" />
        <div>
          <span className="font-medium text-white">Billing Policy:</span>{' '}
          GST extra where applicable. Active plans (Free–Enterprise, up to ₹11,999/mo) focus on transactional email APIs. Existing grandfathered subscriptions on retired tiers remain unaffected. SMS/OTP is billed separately based on actual provider cost plus platform margin.
        </div>
      </div>

      {/* Standard & Enterprise INR Plans */}
      {loadingPlans ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-72 rounded-xl border border-white/10 bg-[#08080A] animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {standardPlans.map((plan) => {
              const isCurrent = activeSub?.planSlug === plan.slug;
              const busy = busyPlanSlug === plan.slug;

              return (
                <div
                  key={plan.slug}
                  className={`rounded-xl border p-5 flex flex-col justify-between bg-[#08080A] ${
                    isCurrent || plan.isPopular ? 'border-white/35' : 'border-white/10'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-semibold text-white">{plan.name}</h3>
                      {isCurrent ? (
                        <span className="text-[11px] font-mono text-emerald-300 border border-emerald-500/25 bg-emerald-500/15 px-2 py-0.5 rounded">
                          Active
                        </span>
                      ) : plan.isPopular ? (
                        <span className="text-[11px] font-mono text-zinc-200 border border-white/20 bg-white/10 px-2 py-0.5 rounded">
                          Recommended
                        </span>
                      ) : null}
                    </div>

                    <p className="text-xs text-zinc-400 mt-1.5 min-h-[32px]">{plan.description}</p>

                    <div className="mt-4 pb-4 border-b border-white/10">
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-2xl font-semibold text-white tabular-nums">
                          {plan.monthlyDisplay}
                        </span>
                        <span className="text-xs text-zinc-500">/mo</span>
                      </div>
                      <p className="text-[11px] font-mono text-zinc-300 mt-1 tabular-nums">
                        {plan.emailsLabel}
                      </p>
                      <p className="text-[11px] text-zinc-500 mt-0.5">{plan.gstNote}</p>
                    </div>

                    <ul className="mt-4 space-y-2 text-xs text-zinc-300">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-center gap-2">
                          <Check className="w-3.5 h-3.5 text-white shrink-0" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-5 pt-4 border-t border-white/10">
                    <button
                      type="button"
                      disabled={busy || isCurrent}
                      onClick={() => void handleStartCheckout(plan)}
                      className={`w-full h-9 rounded-lg text-xs font-medium transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                        isCurrent
                          ? 'border border-white/15 text-zinc-400 bg-[#0D0D10] cursor-default'
                          : 'bg-white text-zinc-950 hover:bg-zinc-200'
                      }`}
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>
                        {busy
                          ? 'Preparing Order...'
                          : isCurrent
                          ? 'Current Plan'
                          : `Select ${plan.name}`}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {enterprisePlans.length > 0 && (
            <div className="space-y-4 pt-2">
              <div className="flex flex-wrap items-end justify-between gap-2 border-b border-white/10 pb-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-300">
                    Enterprise Plans
                  </p>
                  <h2 className="text-lg font-semibold text-white mt-0.5">
                    High-Volume Enterprise Plans
                  </h2>
                </div>
                <p className="text-xs text-zinc-400">
                  Dedicated capacity options
                </p>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
                {enterprisePlans.map((plan) =>
                  renderEnterpriseCard(plan, {
                    isWorkspace: true,
                    isCurrent: activeSub?.planSlug === plan.slug,
                    busy: busyPlanSlug === plan.slug,
                  })
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Billing Profile & Tax ID (GSTIN) */}
      <form
        onSubmit={handleSaveBillingProfile}
        className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-zinc-200" />
            <div>
              <h2 className="text-sm font-semibold text-white">
                Billing Information &amp; Tax ID (GSTIN)
              </h2>
              <p className="text-xs text-zinc-400">
                Applied to generated invoices and Razorpay receipts.
              </p>
            </div>
          </div>
          <button
            type="submit"
            disabled={savingProfile}
            className="px-3.5 py-1.5 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer disabled:opacity-60"
          >
            {savedProfileFlash ? 'Saved' : savingProfile ? 'Saving...' : 'Save Billing Info'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1">Billing Email</label>
            <input
              type="email"
              value={billingEmailInput}
              onChange={(e) => setBillingEmailInput(e.target.value)}
              placeholder="finance@company.in"
              className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1">GSTIN / Tax ID</label>
            <input
              type="text"
              value={taxIdInput}
              onChange={(e) => setTaxIdInput(e.target.value)}
              placeholder="27AABCU9603R1ZM"
              className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-mono uppercase text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1">Billing Address</label>
            <input
              type="text"
              value={billingAddressInput}
              onChange={(e) => setBillingAddressInput(e.target.value)}
              placeholder="Registered business address"
              className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
            />
          </div>
        </div>
      </form>

      {/* Payment History & Invoices */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/10 bg-[#0C0C0F] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Payment History</h2>
            <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
              {summary?.payments.length ?? 0} transactions
            </span>
          </div>

          {(summary?.payments || []).length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-500">
              No transactions yet. Select a paid tier above to test or activate Razorpay billing.
            </div>
          ) : (
            <div className="divide-y divide-white/10">
              {summary?.payments.map((pay) => (
                <div key={pay.id} className="px-5 py-3.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-white">
                      {pay.planName} ·{' '}
                      <span className="font-mono text-zinc-300">{pay.amountFormatted}</span>
                    </p>
                    <p className="text-[11px] font-mono text-zinc-400 truncate">
                      {pay.razorpayPaymentId} · {pay.status}
                    </p>
                  </div>

                  {pay.status === 'captured' && pay.amountMinor > 0 ? (
                    <button
                      type="button"
                      disabled={refundingId === pay.id}
                      onClick={() => void handleRefundPayment(pay.id)}
                      className="px-2.5 py-1 rounded-md border border-white/15 bg-[#0D0D10] text-[11px] font-medium text-zinc-200 hover:bg-white/10 hover:text-white inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{refundingId === pay.id ? 'Refunding...' : 'Refund'}</span>
                    </button>
                  ) : (
                    <span className="text-[11px] font-mono text-zinc-400 capitalize shrink-0">
                      {pay.status}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/10 bg-[#0C0C0F] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-zinc-200" />
              <h2 className="text-sm font-semibold text-white">Invoices &amp; Receipts</h2>
            </div>
            <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
              {summary?.invoices.length ?? 0} invoices
            </span>
          </div>

          {(summary?.invoices || []).length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-500">
              Invoices are generated automatically once a payment signature is verified on the server.
            </div>
          ) : (
            <div className="divide-y divide-white/10">
              {summary?.invoices.map((inv) => (
                <div key={inv.id} className="px-5 py-3.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-mono font-medium text-white">{inv.invoiceNumber}</p>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {inv.planName} · {inv.amountFormatted} ·{' '}
                      <span className="uppercase">{inv.status}</span>
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      downloadInvoiceReceipt(
                        inv,
                        session?.workspaceName || 'Varkyro Workspace',
                        summary?.billingProfile?.billingEmail,
                        summary?.billingProfile?.taxIdGstin
                      )
                    }
                    className="px-2.5 py-1 rounded-md border border-white/15 bg-[#0D0D10] text-[11px] font-medium text-zinc-200 hover:bg-white/10 hover:text-white inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>Receipt</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Razorpay Subscription Lifecycle Panel */}
      <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/10 bg-[#0C0C0F] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Recurring Subscription Lifecycle</h2>
            <p className="text-[11px] text-zinc-400">
              Server-verified Razorpay Subscriptions API state machine (
              {summary?.razorpayMode === 'live' ? 'Live' : 'Sandbox'}).
            </p>
          </div>
          {activeSub?.razorpaySubscriptionId &&
            activeSub.status !== 'cancelled' &&
            activeSub.status !== 'canceled' && (
              <button
                type="button"
                disabled={cancellingSub}
                onClick={() => void handleCancelSubscription()}
                className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
              >
                {cancellingSub ? 'Scheduling...' : 'Cancel at Period End'}
              </button>
            )}
        </div>
        {subEvents.length === 0 ? (
          <div className="p-6 text-center text-xs text-zinc-500">
            No subscription lifecycle events recorded yet. Events populate from verified Razorpay webhooks.
          </div>
        ) : (
          <div className="divide-y divide-white/10">
            {subEvents.slice(0, 10).map((evt) => (
              <div
                key={evt.id}
                className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-mono text-white">{evt.eventType}</span>
                  <span className="ml-2 text-zinc-400">{evt.payloadSummary}</span>
                </div>
                <span className="text-[11px] text-zinc-500">
                  {new Date(evt.createdAtIso).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {renderCheckoutModal()}
      {renderSuccessModal()}
    </div>
  );
};

export default PricingPage;
