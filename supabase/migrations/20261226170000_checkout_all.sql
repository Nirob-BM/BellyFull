-- Checkout A-F (2026-12-26): order tracking lookup, idempotency,
-- BD phone validation, order note, scheduled orders, coupons,
-- bKash/Nagad sender-phone requirement + admin payment-verified flag.
--
-- ORDER OF OPERATIONS: publish the matching frontend FIRST, then run
-- this SQL. The new frontend works before this SQL (it falls back to
-- the old create_order signature; coupons/tracking stay inactive).
-- After this SQL, the OLD frontend also still works: create_order's
-- new parameters all have defaults. One exception: bKash/Nagad orders
-- from an old cached frontend without a sender phone will be rejected
-- with 'sender_phone_required' -- another reason to publish first.
-- Run manually in the Lovable SQL editor after backup + approval.

-- ---------------------------------------------------------------------------
-- 1) New order columns (all nullable / defaulted: old rows unaffected)
-- ---------------------------------------------------------------------------
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS idempotency_key text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS order_note text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS scheduled_for timestamptz;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS coupon_code text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS discount_amount numeric NOT NULL DEFAULT 0;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_verified boolean NOT NULL DEFAULT false;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_verified_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS orders_idempotency_key_unique
  ON public.orders (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2) Coupons (admin-managed; customers only reach them via RPCs below)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  discount_type text NOT NULL CHECK (discount_type IN ('percent', 'fixed')),
  discount_value numeric NOT NULL CHECK (discount_value > 0),
  min_subtotal numeric NOT NULL DEFAULT 0 CHECK (min_subtotal >= 0),
  max_discount numeric CHECK (max_discount IS NULL OR max_discount > 0),
  is_active boolean NOT NULL DEFAULT true,
  starts_at timestamptz,
  expires_at timestamptz,
  usage_limit integer CHECK (usage_limit IS NULL OR usage_limit > 0),
  used_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS coupons_code_upper_unique
  ON public.coupons (upper(code));

ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can manage coupons" ON public.coupons;
CREATE POLICY "Admins can manage coupons" ON public.coupons
  FOR ALL USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
-- No anon/authenticated policies: coupon codes cannot be listed or
-- probed directly; validate_coupon/create_order are the only doors.

-- Example (run separately, edit values first -- NOT created automatically):
-- INSERT INTO public.coupons (code, discount_type, discount_value, min_subtotal, max_discount, expires_at, usage_limit)
-- VALUES ('WELCOME10', 'percent', 10, 300, 100, now() + interval '30 days', 100);

-- ---------------------------------------------------------------------------
-- 3) BD phone normalizer: 01XXXXXXXXX or null
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_bd_phone(_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN d ~ '^01[3-9][0-9]{8}$' THEN d
    WHEN d ~ '^8801[3-9][0-9]{8}$' THEN '0' || substr(d, 4)
    ELSE NULL
  END
  FROM (SELECT regexp_replace(COALESCE(_phone, ''), '\D', '', 'g') AS d) s;
$$;
REVOKE ALL ON FUNCTION public.normalize_bd_phone(text) FROM PUBLIC;

-- Coupon discount math shared by validate_coupon + create_order.
CREATE OR REPLACE FUNCTION public.coupon_discount(_coupon public.coupons, _subtotal numeric)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT LEAST(
    _subtotal,
    CASE
      WHEN _coupon.max_discount IS NOT NULL THEN LEAST(raw, _coupon.max_discount)
      ELSE raw
    END
  )
  FROM (
    SELECT CASE
      WHEN _coupon.discount_type = 'percent'
        THEN _subtotal * LEAST(GREATEST(_coupon.discount_value, 0), 100) / 100
      ELSE GREATEST(_coupon.discount_value, 0)
    END AS raw
  ) s;
$$;
REVOKE ALL ON FUNCTION public.coupon_discount(public.coupons, numeric) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 4) validate_coupon: quote only, never consumes usage
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_coupon(_code text, _subtotal numeric)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_coupon public.coupons;
  v_coupon_id uuid;
BEGIN
  SELECT * INTO v_coupon FROM public.coupons
  WHERE upper(code) = upper(btrim(COALESCE(_code, '')));
  IF NOT FOUND OR NOT v_coupon.is_active THEN
    RETURN jsonb_build_object('valid', false, 'message', 'This coupon code is not valid.');
  END IF;
  IF v_coupon.starts_at IS NOT NULL AND now() < v_coupon.starts_at THEN
    RETURN jsonb_build_object('valid', false, 'message', 'This coupon is not active yet.');
  END IF;
  IF v_coupon.expires_at IS NOT NULL AND now() > v_coupon.expires_at THEN
    RETURN jsonb_build_object('valid', false, 'message', 'This coupon has expired.');
  END IF;
  IF v_coupon.usage_limit IS NOT NULL AND v_coupon.used_count >= v_coupon.usage_limit THEN
    RETURN jsonb_build_object('valid', false, 'message', 'This coupon has reached its usage limit.');
  END IF;
  IF COALESCE(_subtotal, 0) < v_coupon.min_subtotal THEN
    RETURN jsonb_build_object('valid', false,
      'message', 'This coupon needs a minimum order of ৳' || v_coupon.min_subtotal || '.');
  END IF;
  RETURN jsonb_build_object(
    'valid', true,
    'code', upper(v_coupon.code),
    'discount', round(public.coupon_discount(v_coupon, COALESCE(_subtotal, 0)), 2)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.validate_coupon(text, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_coupon(text, numeric) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5) track_order: order id (full UUID or 8-char short id) + phone, both
--    required. Generic not-found so ids/phones cannot be probed apart.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.track_order(_order_id text, _phone text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id text := lower(regexp_replace(COALESCE(_order_id, ''), '[^0-9a-fA-F]', '', 'g'));
  v_phone text := public.normalize_bd_phone(_phone);
  v_order public.orders;
  v_matches integer;
BEGIN
  IF v_phone IS NULL OR length(v_id) NOT IN (8, 32) THEN
    RETURN jsonb_build_object('found', false);
  END IF;
  SELECT count(*) INTO v_matches
  FROM public.orders o
  WHERE public.normalize_bd_phone(o.user_phone) = v_phone
    AND CASE WHEN length(v_id) = 32
          THEN replace(o.id::text, '-', '') = v_id
          ELSE left(replace(o.id::text, '-', ''), 8) = v_id
        END;
  IF v_matches <> 1 THEN
    RETURN jsonb_build_object('found', false);
  END IF;
  SELECT o.* INTO v_order
  FROM public.orders o
  WHERE public.normalize_bd_phone(o.user_phone) = v_phone
    AND CASE WHEN length(v_id) = 32
          THEN replace(o.id::text, '-', '') = v_id
          ELSE left(replace(o.id::text, '-', ''), 8) = v_id
        END;
  RETURN jsonb_build_object(
    'found', true,
    'order_id', v_order.id,
    'order_status', v_order.order_status,
    'created_at', v_order.created_at,
    'scheduled_for', v_order.scheduled_for,
    'total_amount', v_order.total_amount,
    'discount_amount', COALESCE(v_order.discount_amount, 0),
    'payment_method', v_order.payment_method,
    'delivery_type', v_order.delivery_type,
    'items', v_order.product_details
  );
END;
$$;
REVOKE ALL ON FUNCTION public.track_order(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.track_order(text, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6) create_order v2. Old 10-arg calls keep working (defaults), so this
--    replaces -- not overloads -- the previous function. An overload
--    would make PostgREST named-argument calls ambiguous.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.create_order(
  text, text, text, text, text, text, text, text, text, jsonb
);

CREATE FUNCTION public.create_order(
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
  _coupon_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item record;
  v_subtotal numeric := 0;
  v_delivery_charge numeric := 0;
  v_min_order numeric := 0;
  v_discount numeric := 0;
  v_total numeric;
  v_txn text;
  v_order_id uuid;
  v_existing public.orders;
  v_product_details jsonb := '[]'::jsonb;
  v_qty int;
  v_menu record;
  v_phone text;
  v_sender text;
  v_recent_orders integer;
  v_cod_enabled boolean;
  v_areas jsonb;
  v_coupon public.coupons;
  v_coupon_id uuid;
  v_note text := NULLIF(btrim(COALESCE(_order_note, '')), '');
BEGIN
  -- Idempotent replay: same key returns the original order, even if the
  -- restaurant has since closed or the retry races the first request.
  IF _idempotency_key IS NOT NULL AND btrim(_idempotency_key) <> '' THEN
    IF length(_idempotency_key) > 100 THEN
      RAISE EXCEPTION 'invalid_idempotency_key';
    END IF;
    SELECT * INTO v_existing FROM public.orders
    WHERE idempotency_key = _idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'order_id', v_existing.id,
        'total_amount', v_existing.total_amount,
        'discount_amount', COALESCE(v_existing.discount_amount, 0),
        'duplicate', true
      );
    END IF;
  END IF;

  -- Basic validation (BD mobile enforced + normalized)
  IF _user_name IS NULL OR length(btrim(_user_name)) < 1 OR length(_user_name) > 100 THEN
    RAISE EXCEPTION 'invalid_name';
  END IF;
  v_phone := public.normalize_bd_phone(_user_phone);
  IF v_phone IS NULL THEN
    RAISE EXCEPTION 'invalid_phone';
  END IF;
  IF _payment_method NOT IN ('bkash','nagad','cod','whatsapp') THEN
    RAISE EXCEPTION 'invalid_payment_method';
  END IF;
  IF _delivery_type NOT IN ('pickup','delivery') THEN
    RAISE EXCEPTION 'invalid_delivery_type';
  END IF;
  IF _cart_items IS NULL OR jsonb_typeof(_cart_items) <> 'array' OR jsonb_array_length(_cart_items) = 0 THEN
    RAISE EXCEPTION 'empty_cart';
  END IF;
  IF jsonb_array_length(_cart_items) > 50 THEN
    RAISE EXCEPTION 'cart_too_large';
  END IF;
  IF _user_email IS NOT NULL AND btrim(_user_email) <> '' AND (
       length(_user_email) > 254
       OR btrim(_user_email) !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$') THEN
    RAISE EXCEPTION 'invalid_email';
  END IF;
  IF _delivery_address IS NOT NULL AND length(_delivery_address) > 500 THEN
    RAISE EXCEPTION 'invalid_address';
  END IF;
  IF _delivery_area IS NOT NULL AND length(_delivery_area) > 100 THEN
    RAISE EXCEPTION 'invalid_area';
  END IF;
  IF v_note IS NOT NULL AND length(v_note) > 500 THEN
    RAISE EXCEPTION 'invalid_order_note';
  END IF;
  IF _scheduled_for IS NOT NULL AND (
       _scheduled_for < now() + interval '15 minutes'
       OR _scheduled_for > now() + interval '7 days') THEN
    RAISE EXCEPTION 'invalid_schedule';
  END IF;

  -- bKash/Nagad: sender phone required + valid, so admin can match the
  -- exact-amount payment in the wallet statement.
  IF _payment_method IN ('bkash','nagad') THEN
    v_sender := public.normalize_bd_phone(_sender_phone);
    IF v_sender IS NULL THEN
      RAISE EXCEPTION 'sender_phone_required';
    END IF;
  ELSIF _sender_phone IS NOT NULL AND btrim(_sender_phone) <> '' THEN
    v_sender := public.normalize_bd_phone(_sender_phone);
    IF v_sender IS NULL THEN
      RAISE EXCEPTION 'invalid_sender_phone';
    END IF;
  END IF;

  -- Restaurant must be open, unless this is a future scheduled order.
  IF _scheduled_for IS NULL AND NOT public.is_restaurant_open() THEN
    RAISE EXCEPTION 'restaurant_closed';
  END IF;

  IF _payment_method = 'cod' THEN
    SELECT COALESCE((value->>'cod_enabled')::boolean, false)
      INTO v_cod_enabled
    FROM public.site_settings
    WHERE key = 'payment_settings'
    LIMIT 1;
    IF COALESCE(v_cod_enabled, false) = false THEN
      RAISE EXCEPTION 'cod_disabled';
    END IF;
  END IF;

  -- Rate limit: max 5 orders per hour per normalized phone
  SELECT count(*) INTO v_recent_orders
  FROM public.orders
  WHERE public.normalize_bd_phone(user_phone) = v_phone
    AND created_at > now() - interval '1 hour';
  IF v_recent_orders >= 5 THEN
    RAISE EXCEPTION 'rate_limited';
  END IF;

  -- Authoritative subtotal from menu_items prices
  FOR v_item IN
    SELECT (elem->>'id')::uuid AS id,
           sum(COALESCE((elem->>'quantity')::int, 0))::int AS quantity
    FROM jsonb_array_elements(_cart_items) AS elem
    GROUP BY (elem->>'id')::uuid
  LOOP
    v_qty := v_item.quantity;
    IF v_qty IS NULL OR v_qty < 1 OR v_qty > 20 THEN
      RAISE EXCEPTION 'invalid_quantity';
    END IF;
    SELECT id, name, price, image_url, is_active
      INTO v_menu
    FROM public.menu_items
    WHERE id = v_item.id;
    IF NOT FOUND OR v_menu.is_active IS DISTINCT FROM TRUE THEN
      RAISE EXCEPTION 'item_unavailable';
    END IF;
    v_subtotal := v_subtotal + (v_menu.price * v_qty);
    v_product_details := v_product_details || jsonb_build_object(
      'id', v_menu.id,
      'name', v_menu.name,
      'price', v_menu.price,
      'quantity', v_qty,
      'image_url', v_menu.image_url
    );
  END LOOP;

  -- Delivery charge, min order (pre-discount subtotal) and area allow-list
  IF _delivery_type = 'delivery' THEN
    SELECT COALESCE((value->>'delivery_charge')::numeric, 0),
           COALESCE((value->>'min_order_amount')::numeric, 0),
           value->'delivery_areas'
      INTO v_delivery_charge, v_min_order, v_areas
    FROM public.site_settings
    WHERE key = 'delivery_settings'
    LIMIT 1;

    IF v_subtotal < v_min_order THEN
      RAISE EXCEPTION 'below_min_order';
    END IF;
    IF _delivery_address IS NULL OR length(btrim(_delivery_address)) < 1 THEN
      RAISE EXCEPTION 'address_required';
    END IF;
    IF v_areas IS NOT NULL AND jsonb_typeof(v_areas) = 'array'
       AND jsonb_array_length(v_areas) > 0
       AND NOT EXISTS (
         SELECT 1 FROM jsonb_array_elements_text(v_areas) AS a
         WHERE lower(btrim(a)) = lower(btrim(COALESCE(_delivery_area, '')))
       ) THEN
      RAISE EXCEPTION 'invalid_area';
    END IF;
  END IF;

  -- Coupon: locked row, re-validated, consumed exactly once per order
  IF _coupon_code IS NOT NULL AND btrim(_coupon_code) <> '' THEN
    SELECT * INTO v_coupon FROM public.coupons
    WHERE upper(code) = upper(btrim(_coupon_code))
    FOR UPDATE;
    IF NOT FOUND OR NOT v_coupon.is_active
       OR (v_coupon.starts_at IS NOT NULL AND now() < v_coupon.starts_at)
       OR (v_coupon.expires_at IS NOT NULL AND now() > v_coupon.expires_at)
       OR (v_coupon.usage_limit IS NOT NULL AND v_coupon.used_count >= v_coupon.usage_limit)
       OR v_subtotal < v_coupon.min_subtotal THEN
      RAISE EXCEPTION 'invalid_coupon';
    END IF;
    v_discount := round(public.coupon_discount(v_coupon, v_subtotal), 2);
    v_coupon_id := v_coupon.id;
  END IF;

  v_total := v_subtotal - v_discount + COALESCE(v_delivery_charge, 0);

  IF _payment_method = 'cod' THEN
    v_txn := 'COD-' || gen_random_uuid()::text;
  ELSIF _payment_method = 'whatsapp' THEN
    v_txn := 'WA-' || gen_random_uuid()::text;
  ELSE
    IF _transaction_id IS NULL OR length(btrim(_transaction_id)) < 1 THEN
      RAISE EXCEPTION 'transaction_id_required';
    END IF;
    v_txn := upper(btrim(_transaction_id));
    IF v_txn !~ '^[A-Z0-9][A-Z0-9._-]{3,99}$' THEN
      RAISE EXCEPTION 'invalid_transaction_id';
    END IF;
    IF EXISTS (SELECT 1 FROM public.orders
               WHERE upper(btrim(transaction_id)) = v_txn) THEN
      RAISE EXCEPTION 'duplicate_transaction';
    END IF;
  END IF;

  INSERT INTO public.orders (
    user_name, user_phone, user_email, product_details, total_amount,
    payment_method, transaction_id, sender_phone, order_status,
    delivery_type, delivery_address, delivery_area,
    idempotency_key, order_note, scheduled_for, coupon_code, discount_amount
  ) VALUES (
    btrim(_user_name), v_phone, NULLIF(btrim(COALESCE(_user_email,'')),''), v_product_details, v_total,
    _payment_method, v_txn, v_sender, 'pending',
    _delivery_type,
    CASE WHEN _delivery_type = 'delivery' THEN _delivery_address ELSE NULL END,
    CASE WHEN _delivery_type = 'delivery' THEN _delivery_area    ELSE NULL END,
    NULLIF(btrim(COALESCE(_idempotency_key,'')),''), v_note, _scheduled_for,
    CASE WHEN v_coupon_id IS NOT NULL THEN upper(v_coupon.code) ELSE NULL END,
    v_discount
  )
  RETURNING id INTO v_order_id;

  IF v_coupon_id IS NOT NULL THEN
    UPDATE public.coupons SET used_count = used_count + 1 WHERE id = v_coupon_id;
  END IF;

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'total_amount', v_total,
    'discount_amount', v_discount,
    'duplicate', false
  );
EXCEPTION
  WHEN unique_violation THEN
    -- Racing retry with the same idempotency key: return the winner.
    IF _idempotency_key IS NOT NULL AND btrim(_idempotency_key) <> '' THEN
      SELECT * INTO v_existing FROM public.orders
      WHERE idempotency_key = _idempotency_key;
      IF FOUND THEN
        RETURN jsonb_build_object(
          'order_id', v_existing.id,
          'total_amount', v_existing.total_amount,
          'discount_amount', COALESCE(v_existing.discount_amount, 0),
          'duplicate', true
        );
      END IF;
    END IF;
    RAISE EXCEPTION 'duplicate_transaction';
END;
$$;

REVOKE ALL ON FUNCTION public.create_order(
  text, text, text, text, text, text, text, text, text, jsonb,
  text, text, timestamptz, text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_order(
  text, text, text, text, text, text, text, text, text, jsonb,
  text, text, timestamptz, text
) TO anon, authenticated;
