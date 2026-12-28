-- Remove payment screenshot feature + honeypot/rate-limit (no CAPTCHA).
-- Publish frontend first, then run. Old frontend still works (defaults).
ALTER TABLE public.orders DROP COLUMN IF EXISTS screenshot_url;
DROP FUNCTION IF EXISTS public.create_order(text,text,text,text,text,text,text,text,text,jsonb,text,text,timestamptz,text);
CREATE OR REPLACE FUNCTION public.create_order(
  _user_name text,
  _user_phone text,
  _user_email text,
  _payment_method text,
  _transaction_id text,
  _sender_phone text,
  _delivery_type text,
  _delivery_address text,
  _delivery_area text,
  _cart_items jsonb,
  _idempotency_key text DEFAULT NULL,
  _order_note text DEFAULT NULL,
  _scheduled_for timestamptz DEFAULT NULL,
  _coupon_code text DEFAULT NULL,
  _honeypot text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key text := NULLIF(btrim(COALESCE(_idempotency_key, '')), '');
  v_hash text;
  v_existing public.orders;
  v_result jsonb;
  v_phone text := public.normalize_bd_phone(_user_phone);
  v_recent integer;
BEGIN
  IF COALESCE(btrim(_honeypot), '') <> '' THEN
    RAISE EXCEPTION 'rate_limited';
  END IF;
  -- Rate limits (no CAPTCHA): 3 orders/10min/phone, 60/hour global.
  -- Advisory lock serializes same-phone attempts (race-safe count).
  IF v_phone IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('create_order_phone:' || v_phone, 0));
    SELECT count(*) INTO v_recent FROM public.orders
    WHERE public.normalize_bd_phone(user_phone) = v_phone
      AND created_at > now() - interval '10 minutes'
      AND deleted_at IS NULL AND order_status <> 'rejected';
    IF v_recent >= 3 THEN RAISE EXCEPTION 'rate_limited'; END IF;
  END IF;
  SELECT count(*) INTO v_recent FROM public.orders
  WHERE created_at > now() - interval '1 hour' AND deleted_at IS NULL;
  IF v_recent >= 60 THEN RAISE EXCEPTION 'rate_limited'; END IF;
  IF v_key IS NOT NULL THEN
    IF length(v_key) > 100 THEN
      RAISE EXCEPTION 'invalid_idempotency_key';
    END IF;
    -- Serialize same-key attempts so the hash check + insert are atomic.
    PERFORM pg_advisory_xact_lock(
      hashtextextended('create_order:' || v_key, 0));
    v_hash := public.create_order_payload_hash(
      _user_name, _user_phone, _user_email, _payment_method,
      _transaction_id, _sender_phone, _delivery_type, _delivery_address,
      _delivery_area, _cart_items, _order_note, _scheduled_for,
      _coupon_code);
    SELECT * INTO v_existing FROM public.orders
    WHERE idempotency_key = v_key;
    IF FOUND THEN
      IF v_existing.idempotency_payload_hash IS NOT NULL
         AND v_existing.idempotency_payload_hash <> v_hash THEN
        RAISE EXCEPTION 'idempotency_payload_mismatch';
      END IF;
      RETURN jsonb_build_object(
        'order_id', v_existing.id,
        'total_amount', v_existing.total_amount,
        'discount_amount', COALESCE(v_existing.discount_amount, 0),
        'duplicate', true
      );
    END IF;
  END IF;

  IF _scheduled_for IS NOT NULL
     AND _scheduled_for >= now() + interval '15 minutes'
     AND _scheduled_for <= now() + interval '7 days'
     AND NOT public.is_restaurant_open_at(_scheduled_for) THEN
    RAISE EXCEPTION 'restaurant_closed_at_scheduled_time';
  END IF;

  IF _delivery_type = 'delivery' AND NOT EXISTS (
    SELECT 1 FROM public.site_settings WHERE key = 'delivery_settings'
  ) THEN
    RAISE EXCEPTION 'delivery_settings_missing';
  END IF;

  v_result := public.create_order_impl_deep_c(
    _user_name, _user_phone, _user_email, _payment_method,
    _transaction_id, _sender_phone, _delivery_type, _delivery_address,
    _delivery_area, _cart_items, _idempotency_key, _order_note,
    _scheduled_for, _coupon_code);

  IF v_key IS NOT NULL THEN
    IF COALESCE((v_result ->> 'duplicate')::boolean, false) THEN
      -- Impl found a winner we somehow missed: still enforce the hash.
      SELECT * INTO v_existing FROM public.orders
      WHERE idempotency_key = v_key;
      IF FOUND
         AND v_existing.idempotency_payload_hash IS NOT NULL
         AND v_existing.idempotency_payload_hash <> v_hash THEN
        RAISE EXCEPTION 'idempotency_payload_mismatch';
      END IF;
    ELSE
      UPDATE public.orders
      SET idempotency_payload_hash = v_hash
      WHERE id = (v_result ->> 'order_id')::uuid
        AND idempotency_payload_hash IS NULL;
    END IF;
  END IF;

  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.create_order(text,text,text,text,text,text,text,text,text,jsonb,text,text,timestamptz,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_order(text,text,text,text,text,text,text,text,text,jsonb,text,text,timestamptz,text,text) TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
