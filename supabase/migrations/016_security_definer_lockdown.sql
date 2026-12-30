-- =============================================================================
-- Migration 016: Lock down SECURITY DEFINER functions, enforce search_path,
--                and record canceled Razorpay subscription ID on refunds.
-- Strictly additive & non-destructive. Zero DROP TABLE / TRUNCATE / DELETE.
-- Apply after 015_varkyro_durable_source_of_truth.sql.
-- =============================================================================

-- 1. Preserve canceled Razorpay subscription reference on refund audit rows
ALTER TABLE public.durable_billing_refunds
  ADD COLUMN IF NOT EXISTS canceled_razorpay_subscription_id TEXT;

-- 2. Harden varkyro_reserve_email_quota search_path
ALTER FUNCTION public.varkyro_reserve_email_quota(UUID, INTEGER)
  SET search_path = public, pg_temp;

-- 3. Harden varkyro_increment_provider_daily_usage search_path
ALTER FUNCTION public.varkyro_increment_provider_daily_usage(TEXT, DATE, INTEGER)
  SET search_path = public, pg_temp;

-- 4. Harden claim_next_job search_path (from migration 011)
ALTER FUNCTION public.claim_next_job(TEXT, INTEGER)
  SET search_path = public, pg_temp;

-- 5. Update varkyro_process_refund_atomic with fixed search_path and
--    preservation of canceled Razorpay subscription ID before downgrading
CREATE OR REPLACE FUNCTION public.varkyro_process_refund_atomic(
  p_payment_id TEXT,
  p_refund_id TEXT,
  p_razorpay_refund_id TEXT,
  p_approved_by TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pay public.durable_billing_payments%ROWTYPE;
  v_sub_rzp_id TEXT;
BEGIN
  SELECT * INTO v_pay
  FROM public.durable_billing_payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'payment_not_found');
  END IF;

  IF v_pay.status = 'refunded' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_refunded');
  END IF;

  SELECT razorpay_subscription_id INTO v_sub_rzp_id
  FROM public.durable_subscriptions
  WHERE owner_id = v_pay.owner_id
  FOR UPDATE;

  UPDATE public.durable_billing_payments
  SET status = 'refunded'
  WHERE id = p_payment_id;

  UPDATE public.durable_billing_refunds
  SET status = 'processed',
      razorpay_refund_id = p_razorpay_refund_id,
      approved_by = p_approved_by,
      canceled_razorpay_subscription_id = COALESCE(canceled_razorpay_subscription_id, v_sub_rzp_id),
      processed_at = now()
  WHERE id = p_refund_id;

  UPDATE public.durable_subscriptions
  SET plan_slug = 'free',
      plan_name = 'Free',
      status = 'canceled',
      razorpay_subscription_id = NULL,
      razorpay_plan_id = NULL,
      emails_limit = 1000,
      daily_limit = 50,
      sandbox_only = true,
      domains_limit = 1,
      mailboxes_limit = 2,
      storage_limit_bytes = 52428800,
      updated_at = now()
  WHERE owner_id = v_pay.owner_id;

  RETURN jsonb_build_object(
    'ok', true,
    'owner_id', v_pay.owner_id,
    'payment_id', p_payment_id,
    'canceled_razorpay_subscription_id', v_sub_rzp_id
  );
END;
$$;

-- 6. Restrict EXECUTE on all SECURITY DEFINER functions strictly to service_role
REVOKE EXECUTE ON FUNCTION public.varkyro_reserve_email_quota(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.varkyro_reserve_email_quota(UUID, INTEGER) TO service_role;

REVOKE EXECUTE ON FUNCTION public.varkyro_process_refund_atomic(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.varkyro_process_refund_atomic(TEXT, TEXT, TEXT, TEXT) TO service_role;

REVOKE EXECUTE ON FUNCTION public.varkyro_increment_provider_daily_usage(TEXT, DATE, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.varkyro_increment_provider_daily_usage(TEXT, DATE, INTEGER) TO service_role;

REVOKE EXECUTE ON FUNCTION public.claim_next_job(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_next_job(TEXT, INTEGER) TO service_role;
