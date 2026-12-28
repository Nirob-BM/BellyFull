-- Full-check backend hardening (2026-12-28, slice A).
-- Items: 1/3/5/12-20/36/39/41/45-46 backend parts of
-- FULL-CHECK-2026-12-28.md (CAPTCHA, admin MFA, product-page UI and
-- admin-UI 0-row handling are deliberately NOT in this file).
--
-- RUN ORDER (exact):
--   1. Publish the matching frontend first (soft-delete row-count,
--      sessionStorage idempotency, edge-function CORS/rate-limit code).
--      The new frontend works before this SQL.
--   2. Confirm earlier SQL already ran, in order: phase1..phase4,
--      phase_a, phase_b, soft_delete, holiday_closures,
--      20261226170000_checkout_all.sql, 20261227180000_deep_c_security.sql,
--      20261228190000_admin_soft_delete_rpc.sql,
--      20261228210000_remove_screenshot_ratelimit_honeypot.sql.
--      This file raises and stops if create_order_impl_deep_c / coupons /
--      soft-delete columns are missing.
--   3. Run this whole file once in Lovable: More -> Database -> Manage ->
--      SQL editor, after a backup. It is re-runnable (IF EXISTS /
--      OR REPLACE / guarded one-time coupon backfill). The final
--      NOTIFY pgrst reloads the PostgREST schema cache so the new RPC
--      signatures are visible immediately (no stale-cache fallback).
--   4. Redeploy both edge functions (get-payment-info,
--      send-notification) and set ALLOWED_ORIGIN if the site origin is
--      not https://bellyfull.lovable.app.
--   5. Smoke-test: COD + bKash order, duplicate submit returns same
--      order, admin delete/restore, reject a coupon order and check
--      used_count drops, verify payment then change txn (verification
--      must reset), delivery order, coupon validate, track order.
--
-- What it does:
--   1) has_role: self-only oracle fix (anon/authenticated can no longer
--      probe other users' roles; service_role/direct SQL unaffected).
--   2) admin_set_deleted_at: state guard (re-delete/restore-active are
--      0-row no-ops returning false), NULL-arg rejection, deleted_by
--      audit stamp; admin policies recreated TO authenticated.
--   3) create_order impl: NULL payment/delivery validation, clean cart
--      cast errors, delivery/payment settings shape validation
--      fail-closed, txn-ID uniqueness only among active orders,
--      coupon_consumed bookkeeping. The impl's old 5/hr all-statuses
--      phone cap is removed (the wrapper cap below replaces it and
--      excludes rejected/soft-deleted orders, so an admin delete or a
--      rejection no longer locks a real customer out).
--   4) create_order wrapper: idempotent replay is checked BEFORE rate
--      limits and refuses soft-deleted/rejected orders
--      ('order_no_longer_active' instead of fake duplicate success);
--      phone + global caps are advisory-lock serialized (race-safe).
--   5) validate_coupon: throttled (per-code + global, hashed attempts
--      table) and one generic invalid message (no oracle).
--   6) Coupon usage is returned when an order is rejected, soft- or
--      hard-deleted, and re-consumed if it becomes active again.
--      One-time backfill returns usage burned by already
--      rejected/deleted coupon orders.
--   7) Payment gate: payment_verified resets when txn/sender/total/
--      discount/method changes; payment_verified_at/by are stamped
--      server-side (who + when) and cannot be set directly.
--   8) site_settings shape guard for delivery/payment settings;
--      get_public_payment_info casts fail-closed.
--   9) Public-insert + track_order rate limits: advisory locks now
--      match the count predicates (race-safe), soft-deleted rows no
--      longer count against legit users.
--  10) Grants/default-privileges tightening, NOT VALID constraint
--      validation attempt (skips with a NOTICE if legacy rows violate),
--      NOTIFY pgrst schema reload.
--
-- Known limits (unchanged): no CAPTCHA/IP signal in Postgres, so
-- identity rotation still hits only the global caps; authenticated is
-- still the admin's DB role (no separate admin role exists), so table
-- write grants for authenticated remain, narrowed by RLS + triggers.

-- ---------------------------------------------------------------------------
-- 0) Prerequisites + new columns
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.coupons') IS NULL
     OR to_regprocedure('public.create_order_impl_deep_c(text,text,text,text,text,text,text,text,text,jsonb,text,text,timestamptz,text)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'orders'
                      AND column_name = 'deleted_at')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'orders'
                      AND column_name = 'payment_verified')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'orders'
                      AND column_name = 'idempotency_payload_hash')
  THEN
    RAISE EXCEPTION 'fullcheck_backend prerequisites missing: run checkout_all + deep_c + admin_soft_delete_rpc + ratelimit SQL first';
  END IF;
END $$;

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_verified_by uuid;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS deleted_by uuid;
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS deleted_by uuid;
ALTER TABLE public.contact_submissions ADD COLUMN IF NOT EXISTS deleted_by uuid;
ALTER TABLE public.reviews ADD COLUMN IF NOT EXISTS deleted_by uuid;

-- Coupon consumption bookkeeping + one-time return of usage burned by
-- orders that are already rejected/soft-deleted (item 14). Guarded by
-- column existence so re-running this file never double-returns.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'orders'
                   AND column_name = 'coupon_consumed') THEN
    ALTER TABLE public.orders
      ADD COLUMN coupon_consumed boolean NOT NULL DEFAULT false;
    UPDATE public.orders
    SET coupon_consumed = true
    WHERE coupon_code IS NOT NULL
      AND deleted_at IS NULL
      AND order_status <> 'rejected';
    UPDATE public.coupons c
    SET used_count = GREATEST(c.used_count - burned.cnt, 0)
    FROM (
      SELECT upper(coupon_code) AS code, count(*) AS cnt
      FROM public.orders
      WHERE coupon_code IS NOT NULL
        AND (deleted_at IS NOT NULL OR order_status = 'rejected')
      GROUP BY upper(coupon_code)
    ) burned
    WHERE upper(c.code) = burned.code;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1) has_role oracle fix (item 39): PostgREST callers may only ask about
--    themselves (every policy/RPC in this schema does exactly that);
--    admins may ask about anyone; service_role / direct SQL (auth.role()
--    IS NULL) is trusted and unchanged.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF _user_id IS NULL OR _role IS NULL THEN
    RETURN false;
  END IF;
  IF auth.role() IS NOT NULL AND auth.role() <> 'service_role'
     AND _user_id IS DISTINCT FROM auth.uid()
     AND NOT EXISTS (SELECT 1 FROM public.user_roles
                     WHERE user_id = auth.uid() AND role = 'admin') THEN
    RETURN false;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.user_roles
                 WHERE user_id = _user_id AND role = _role);
END;
$$;
REVOKE ALL ON FUNCTION public.has_role(uuid, app_role) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, app_role) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2) Soft-delete RPC: state guard + deleted_by audit + NULL rejection
--    (items 12/36). Re-deleting keeps the original deleted_at; restoring
--    an active row returns false instead of fake success.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_deleted_at(
  _table text,
  _id uuid,
  _deleted boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rows integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF _table IS NULL
     OR _table NOT IN ('orders', 'reservations', 'contact_submissions', 'reviews') THEN
    RAISE EXCEPTION 'invalid_table';
  END IF;
  IF _id IS NULL OR _deleted IS NULL THEN
    RAISE EXCEPTION 'invalid_argument';
  END IF;
  EXECUTE format(
    'UPDATE public.%I
     SET deleted_at = CASE WHEN $1 THEN now() ELSE NULL END,
         deleted_by = CASE WHEN $1 THEN $3 ELSE NULL END
     WHERE id = $2
       AND (($1 AND deleted_at IS NULL)
            OR (NOT $1 AND deleted_at IS NOT NULL))',
    _table
  ) USING _deleted, _id, auth.uid();
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_deleted_at(text, uuid, boolean)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_deleted_at(text, uuid, boolean)
  TO authenticated;

-- Admin policies for the four soft-delete tables: explicit
-- TO authenticated + WITH CHECK (the fallback direct-update path).
DROP POLICY IF EXISTS "Admins can update orders" ON public.orders;
CREATE POLICY "Admins can update orders" ON public.orders
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Admins can delete orders" ON public.orders;
CREATE POLICY "Admins can delete orders" ON public.orders
  FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can update reservations" ON public.reservations;
CREATE POLICY "Admins can update reservations" ON public.reservations
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Admins can delete reservations" ON public.reservations;
CREATE POLICY "Admins can delete reservations" ON public.reservations
  FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can manage contact submissions"
  ON public.contact_submissions;
CREATE POLICY "Admins can manage contact submissions"
  ON public.contact_submissions
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can manage reviews" ON public.reviews;
CREATE POLICY "Admins can manage reviews" ON public.reviews
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Approved reviews are viewable by everyone"
  ON public.reviews;
CREATE POLICY "Approved reviews are viewable by everyone" ON public.reviews
  FOR SELECT TO anon, authenticated
  USING (is_approved = true AND deleted_at IS NULL);

-- ---------------------------------------------------------------------------
-- 3) Transaction-ID uniqueness only among ACTIVE orders (item 15): a
--    rejected/soft-deleted order (e.g. a squatter's fake) no longer
--    blocks the real payer forever. Drop every unique constraint on
--    transaction_id, then add the partial unique index.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.orders'::regclass AND contype = 'u'
      AND pg_get_constraintdef(oid) ILIKE '%transaction_id%'
  LOOP
    EXECUTE format('ALTER TABLE public.orders DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
DROP INDEX IF EXISTS public.orders_transaction_id_unique;
-- Guarded: legacy active rows differing only by case/whitespace would
-- collide under upper(btrim(...)); skip with a NOTICE (the impl check
-- in section 4 still blocks new duplicates) instead of failing the
-- whole migration. Clean duplicates, then re-run this file.
DO $$
BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS orders_txn_active_unique
    ON public.orders (upper(btrim(transaction_id)))
    WHERE deleted_at IS NULL
      AND order_status <> 'rejected'
      AND payment_method IN ('bkash', 'nagad');
EXCEPTION WHEN unique_violation THEN
  RAISE NOTICE 'orders_txn_active_unique skipped: duplicate active transaction_ids exist';
END $$;

-- ---------------------------------------------------------------------------
-- 4) create_order implementation: NULL validation, clean cart errors,
--    settings shape fail-closed, active-only txn check (items 20/41).
--    Pricing/coupon/open-hours logic otherwise unchanged from
--    checkout_all. The old 5/hr all-statuses phone cap is gone; the
--    wrapper (section 5) owns rate limiting.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order_impl_deep_c(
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
  v_elem jsonb;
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
  v_settings jsonb;
  v_areas jsonb;
  v_coupon public.coupons;
  v_coupon_id uuid;
  v_key text := NULLIF(btrim(COALESCE(_idempotency_key, '')), '');
  v_note text := NULLIF(btrim(COALESCE(_order_note, '')), '');
BEGIN
  -- Idempotent replay (wrapper normally handles this first): a dead
  -- order is never returned as duplicate success.
  IF v_key IS NOT NULL THEN
    IF length(v_key) > 100 THEN
      RAISE EXCEPTION 'invalid_idempotency_key';
    END IF;
    SELECT * INTO v_existing FROM public.orders WHERE idempotency_key = v_key;
    IF FOUND THEN
      IF v_existing.deleted_at IS NOT NULL
         OR v_existing.order_status = 'rejected' THEN
        RAISE EXCEPTION 'order_no_longer_active';
      END IF;
      RETURN jsonb_build_object(
        'order_id', v_existing.id,
        'total_amount', v_existing.total_amount,
        'discount_amount', COALESCE(v_existing.discount_amount, 0),
        'duplicate', true
      );
    END IF;
  END IF;

  -- Basic validation. NULL payment/delivery must not skip the NOT IN
  -- checks (NULL NOT IN (...) is NULL, not true).
  IF _user_name IS NULL OR length(btrim(_user_name)) < 1 OR length(_user_name) > 100 THEN
    RAISE EXCEPTION 'invalid_name';
  END IF;
  v_phone := public.normalize_bd_phone(_user_phone);
  IF v_phone IS NULL THEN
    RAISE EXCEPTION 'invalid_phone';
  END IF;
  IF _payment_method IS NULL
     OR _payment_method NOT IN ('bkash', 'nagad', 'cod', 'whatsapp') THEN
    RAISE EXCEPTION 'invalid_payment_method';
  END IF;
  IF _delivery_type IS NULL OR _delivery_type NOT IN ('pickup', 'delivery') THEN
    RAISE EXCEPTION 'invalid_delivery_type';
  END IF;
  IF _cart_items IS NULL OR jsonb_typeof(_cart_items) <> 'array'
     OR jsonb_array_length(_cart_items) = 0 THEN
    RAISE EXCEPTION 'empty_cart';
  END IF;
  IF jsonb_array_length(_cart_items) > 50 THEN
    RAISE EXCEPTION 'cart_too_large';
  END IF;
  -- Validate every cart element before any uuid/int cast so malformed
  -- input gets a clean error instead of a raw Postgres cast failure.
  FOR v_elem IN SELECT value FROM jsonb_array_elements(_cart_items) LOOP
    IF jsonb_typeof(v_elem) <> 'object'
       OR COALESCE(v_elem ->> 'id', '') !~
          '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       OR COALESCE(v_elem ->> 'quantity', '') !~ '^[0-9]{1,3}$' THEN
      RAISE EXCEPTION 'invalid_cart_item';
    END IF;
  END LOOP;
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

  IF _payment_method IN ('bkash', 'nagad') THEN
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

  IF _scheduled_for IS NULL AND NOT public.is_restaurant_open() THEN
    RAISE EXCEPTION 'restaurant_closed';
  END IF;

  -- COD gate, fail-closed: only a real JSON boolean true enables COD.
  -- A malformed/missing settings row means COD is off, never a cast error.
  IF _payment_method = 'cod' THEN
    SELECT value INTO v_settings FROM public.site_settings
    WHERE key = 'payment_settings' LIMIT 1;
    IF v_settings IS NULL OR jsonb_typeof(v_settings) <> 'object'
       OR COALESCE(v_settings -> 'cod_enabled', 'false'::jsonb) <> 'true'::jsonb THEN
      RAISE EXCEPTION 'cod_disabled';
    END IF;
  END IF;

  -- Authoritative subtotal from menu_items prices.
  FOR v_item IN
    SELECT (elem ->> 'id')::uuid AS id,
           sum((elem ->> 'quantity')::int)::int AS quantity
    FROM jsonb_array_elements(_cart_items) AS elem
    GROUP BY (elem ->> 'id')::uuid
  LOOP
    v_qty := v_item.quantity;
    IF v_qty IS NULL OR v_qty < 1 OR v_qty > 20 THEN
      RAISE EXCEPTION 'invalid_quantity';
    END IF;
    SELECT id, name, price, image_url, is_active INTO v_menu
    FROM public.menu_items WHERE id = v_item.id;
    IF NOT FOUND OR v_menu.is_active IS DISTINCT FROM TRUE
       OR v_menu.price IS NULL OR v_menu.price < 0 THEN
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

  -- Delivery settings, fail-closed on any malformed shape (item 20):
  -- missing row, non-object, enabled=false, non-numeric/negative charge
  -- or min, empty/non-string areas all stop delivery instead of
  -- silently meaning free delivery to anywhere. Numeric strings from
  -- legacy rows are accepted; a missing 'enabled' key is treated as
  -- enabled for legacy rows (false must be explicit).
  IF _delivery_type = 'delivery' THEN
    SELECT value INTO v_settings FROM public.site_settings
    WHERE key = 'delivery_settings' LIMIT 1;
    IF v_settings IS NULL THEN
      RAISE EXCEPTION 'delivery_settings_missing';
    END IF;
    -- CASE guards keep jsonb_array_* from ever seeing a non-array
    -- (Postgres does not guarantee OR short-circuit evaluation).
    IF jsonb_typeof(v_settings) <> 'object'
       OR (v_settings ? 'enabled'
           AND jsonb_typeof(v_settings -> 'enabled') <> 'boolean')
       OR COALESCE(v_settings ->> 'delivery_charge', '') !~ '^[0-9]+(\.[0-9]{1,2})?$'
       OR COALESCE(v_settings ->> 'min_order_amount', '') !~ '^[0-9]+(\.[0-9]{1,2})?$'
       OR CASE WHEN jsonb_typeof(COALESCE(v_settings -> 'delivery_areas',
                                          'null'::jsonb)) = 'array'
               THEN jsonb_array_length(v_settings -> 'delivery_areas') = 0
                    OR jsonb_array_length(v_settings -> 'delivery_areas') > 50
                    OR EXISTS (
                      SELECT 1
                      FROM jsonb_array_elements(
                             v_settings -> 'delivery_areas') a
                      WHERE jsonb_typeof(a) <> 'string'
                         OR length(btrim(a #>> '{}')) = 0
                         OR length(a #>> '{}') > 100)
               ELSE true END THEN
      RAISE EXCEPTION 'delivery_settings_invalid';
    END IF;
    IF COALESCE(v_settings -> 'enabled', 'true'::jsonb) = 'false'::jsonb THEN
      RAISE EXCEPTION 'delivery_disabled';
    END IF;
    v_delivery_charge := (v_settings ->> 'delivery_charge')::numeric;
    v_min_order := (v_settings ->> 'min_order_amount')::numeric;
    v_areas := v_settings -> 'delivery_areas';
    IF v_delivery_charge > 10000 OR v_min_order > 100000 THEN
      RAISE EXCEPTION 'delivery_settings_invalid';
    END IF;
    IF v_subtotal < v_min_order THEN
      RAISE EXCEPTION 'below_min_order';
    END IF;
    IF _delivery_address IS NULL OR length(btrim(_delivery_address)) < 1 THEN
      RAISE EXCEPTION 'address_required';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(v_areas) AS a
      WHERE lower(btrim(a)) = lower(btrim(COALESCE(_delivery_area, '')))
    ) THEN
      RAISE EXCEPTION 'invalid_area';
    END IF;
  END IF;

  -- Coupon: locked row, re-validated, consumed exactly once per order.
  IF _coupon_code IS NOT NULL AND btrim(_coupon_code) <> '' THEN
    IF length(btrim(_coupon_code)) > 64 THEN
      RAISE EXCEPTION 'invalid_coupon';
    END IF;
    SELECT * INTO v_coupon FROM public.coupons
    WHERE upper(code) = upper(btrim(_coupon_code))
    FOR UPDATE;
    IF NOT FOUND OR NOT v_coupon.is_active
       OR (v_coupon.starts_at IS NOT NULL AND now() < v_coupon.starts_at)
       OR (v_coupon.expires_at IS NOT NULL AND now() > v_coupon.expires_at)
       OR (v_coupon.usage_limit IS NOT NULL
           AND v_coupon.used_count >= v_coupon.usage_limit)
       OR v_subtotal < v_coupon.min_subtotal THEN
      RAISE EXCEPTION 'invalid_coupon';
    END IF;
    v_discount := round(public.coupon_discount(v_coupon, v_subtotal), 2);
    v_coupon_id := v_coupon.id;
  END IF;

  v_total := v_subtotal - v_discount + COALESCE(v_delivery_charge, 0);
  IF v_total < 0 THEN
    RAISE EXCEPTION 'invalid_total';
  END IF;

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
    -- Serialize same-txn attempts; uniqueness counts active orders only.
    PERFORM pg_advisory_xact_lock(
      hashtextextended('create_order_txn:' || v_txn, 0));
    IF EXISTS (SELECT 1 FROM public.orders
               WHERE upper(btrim(transaction_id)) = v_txn
                 AND deleted_at IS NULL
                 AND order_status <> 'rejected'
                 AND payment_method IN ('bkash', 'nagad')) THEN
      RAISE EXCEPTION 'duplicate_transaction';
    END IF;
  END IF;

  INSERT INTO public.orders (
    user_name, user_phone, user_email, product_details, total_amount,
    payment_method, transaction_id, sender_phone, order_status,
    delivery_type, delivery_address, delivery_area,
    idempotency_key, order_note, scheduled_for, coupon_code,
    discount_amount, coupon_consumed
  ) VALUES (
    btrim(_user_name), v_phone,
    NULLIF(btrim(COALESCE(_user_email, '')), ''), v_product_details, v_total,
    _payment_method, v_txn, v_sender, 'pending',
    _delivery_type,
    CASE WHEN _delivery_type = 'delivery' THEN _delivery_address ELSE NULL END,
    CASE WHEN _delivery_type = 'delivery' THEN _delivery_area ELSE NULL END,
    v_key, v_note, _scheduled_for,
    CASE WHEN v_coupon_id IS NOT NULL THEN upper(v_coupon.code) ELSE NULL END,
    v_discount, v_coupon_id IS NOT NULL
  )
  RETURNING id INTO v_order_id;

  IF v_coupon_id IS NOT NULL THEN
    UPDATE public.coupons SET used_count = used_count + 1
    WHERE id = v_coupon_id;
  END IF;

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'total_amount', v_total,
    'discount_amount', v_discount,
    'duplicate', false
  );
EXCEPTION
  WHEN unique_violation THEN
    -- Racing retry with the same idempotency key: return the winner
    -- (unless it is already dead). Anything else is a txn collision.
    IF v_key IS NOT NULL THEN
      SELECT * INTO v_existing FROM public.orders
      WHERE idempotency_key = v_key;
      IF FOUND THEN
        IF v_existing.deleted_at IS NOT NULL
           OR v_existing.order_status = 'rejected' THEN
          RAISE EXCEPTION 'order_no_longer_active';
        END IF;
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
REVOKE ALL ON FUNCTION public.create_order_impl_deep_c(
  text, text, text, text, text, text, text, text, text, jsonb,
  text, text, timestamptz, text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5) create_order wrapper: replay before rate limits, dead-order replay
--    refused, race-safe caps (items 1/3/16). Caps unchanged from the
--    ratelimit migration: 3 orders/10min/phone, 60/hour global, counting
--    only active (non-rejected, non-deleted) orders. Honeypot unchanged.
--    Lock order is always key -> global -> phone, so no deadlock cycle.
-- ---------------------------------------------------------------------------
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

  -- Idempotent replay first: a lost-response retry must return the
  -- original order even if the phone/global caps have since filled.
  IF v_key IS NOT NULL THEN
    IF length(v_key) > 100 THEN
      RAISE EXCEPTION 'invalid_idempotency_key';
    END IF;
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
      IF v_existing.deleted_at IS NOT NULL
         OR v_existing.order_status = 'rejected' THEN
        RAISE EXCEPTION 'order_no_longer_active';
      END IF;
      RETURN jsonb_build_object(
        'order_id', v_existing.id,
        'total_amount', v_existing.total_amount,
        'discount_amount', COALESCE(v_existing.discount_amount, 0),
        'duplicate', true
      );
    END IF;
  END IF;

  -- Rate limits (no CAPTCHA): global lock serializes order creation so
  -- both counts are exact under parallel requests. Throughput is far
  -- above a single restaurant's order rate.
  PERFORM pg_advisory_xact_lock(hashtextextended('create_order_global', 0));
  SELECT count(*) INTO v_recent FROM public.orders
  WHERE created_at > now() - interval '1 hour'
    AND deleted_at IS NULL AND order_status <> 'rejected';
  IF v_recent >= 60 THEN
    RAISE EXCEPTION 'rate_limited';
  END IF;
  IF v_phone IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(
      hashtextextended('create_order_phone:' || v_phone, 0));
    SELECT count(*) INTO v_recent FROM public.orders
    WHERE public.normalize_bd_phone(user_phone) = v_phone
      AND created_at > now() - interval '10 minutes'
      AND deleted_at IS NULL AND order_status <> 'rejected';
    IF v_recent >= 3 THEN
      RAISE EXCEPTION 'rate_limited';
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
    _delivery_area, _cart_items, v_key, _order_note,
    _scheduled_for, _coupon_code);

  IF v_key IS NOT NULL THEN
    IF COALESCE((v_result ->> 'duplicate')::boolean, false) THEN
      SELECT * INTO v_existing FROM public.orders
      WHERE idempotency_key = v_key;
      IF FOUND THEN
        IF v_existing.idempotency_payload_hash IS NOT NULL
           AND v_existing.idempotency_payload_hash <> v_hash THEN
          RAISE EXCEPTION 'idempotency_payload_mismatch';
        END IF;
        IF v_existing.deleted_at IS NOT NULL
           OR v_existing.order_status = 'rejected' THEN
          RAISE EXCEPTION 'order_no_longer_active';
        END IF;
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
REVOKE ALL ON FUNCTION public.create_order(
  text, text, text, text, text, text, text, text, text, jsonb,
  text, text, timestamptz, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_order(
  text, text, text, text, text, text, text, text, text, jsonb,
  text, text, timestamptz, text, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6) validate_coupon: throttled + generic message (item 14). Attempts
--    are stored only as code hashes. Caps: 30/hour per code, 300/hour
--    global; a throttled or invalid code gets the identical response,
--    so neither existence nor the limit can be probed apart.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.coupon_validate_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code_hash text NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.coupon_validate_attempts ENABLE ROW LEVEL SECURITY;
-- No policies: only the SECURITY DEFINER function below touches it.
CREATE INDEX IF NOT EXISTS coupon_validate_attempts_code_idx
  ON public.coupon_validate_attempts (code_hash, attempted_at DESC);
CREATE INDEX IF NOT EXISTS coupon_validate_attempts_time_idx
  ON public.coupon_validate_attempts (attempted_at);
REVOKE ALL ON TABLE public.coupon_validate_attempts
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.validate_coupon(
  _code text, _subtotal numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_coupon public.coupons;
  v_code text := upper(btrim(COALESCE(_code, '')));
  v_hash text := md5('coupon:' || v_code);
  v_count integer;
  v_invalid jsonb := jsonb_build_object(
    'valid', false, 'message', 'This coupon code is not valid.');
BEGIN
  PERFORM pg_advisory_xact_lock(
    hashtextextended('validate_coupon_global', 0));
  PERFORM pg_advisory_xact_lock(
    hashtextextended('validate_coupon:' || v_hash, 0));
  DELETE FROM public.coupon_validate_attempts
  WHERE attempted_at < now() - interval '1 day';
  SELECT count(*) INTO v_count FROM public.coupon_validate_attempts
  WHERE code_hash = v_hash AND attempted_at > now() - interval '1 hour';
  IF v_count >= 30 THEN
    RETURN v_invalid;
  END IF;
  SELECT count(*) INTO v_count FROM public.coupon_validate_attempts
  WHERE attempted_at > now() - interval '1 hour';
  IF v_count >= 300 THEN
    RETURN v_invalid;
  END IF;
  INSERT INTO public.coupon_validate_attempts (code_hash) VALUES (v_hash);

  IF v_code = '' OR length(v_code) > 64
     OR _subtotal IS NULL OR _subtotal < 0 OR _subtotal > 1000000 THEN
    RETURN v_invalid;
  END IF;
  SELECT * INTO v_coupon FROM public.coupons WHERE upper(code) = v_code;
  IF NOT FOUND OR NOT v_coupon.is_active
     OR (v_coupon.starts_at IS NOT NULL AND now() < v_coupon.starts_at)
     OR (v_coupon.expires_at IS NOT NULL AND now() > v_coupon.expires_at)
     OR (v_coupon.usage_limit IS NOT NULL
         AND v_coupon.used_count >= v_coupon.usage_limit)
     OR _subtotal < v_coupon.min_subtotal THEN
    RETURN v_invalid;
  END IF;
  RETURN jsonb_build_object(
    'valid', true,
    'code', upper(v_coupon.code),
    'discount', round(public.coupon_discount(v_coupon, _subtotal), 2)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.validate_coupon(text, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_coupon(text, numeric)
  TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7) Coupon usage return/re-consume (item 14): rejecting, soft-deleting
--    or hard-deleting an order returns its coupon use exactly once
--    (coupon_consumed flag); restoring/un-rejecting re-consumes it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_coupon_consumption()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_active boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF COALESCE(OLD.coupon_consumed, false) AND OLD.coupon_code IS NOT NULL THEN
      UPDATE public.coupons
      SET used_count = GREATEST(used_count - 1, 0)
      WHERE upper(code) = upper(OLD.coupon_code);
    END IF;
    RETURN OLD;
  END IF;

  v_is_active := NEW.deleted_at IS NULL AND NEW.order_status <> 'rejected';
  -- Return the old consumption if the order went inactive or its
  -- coupon code was changed by an admin edit.
  IF COALESCE(OLD.coupon_consumed, false) AND OLD.coupon_code IS NOT NULL
     AND (NOT v_is_active
          OR upper(COALESCE(NEW.coupon_code, '')) <> upper(OLD.coupon_code)) THEN
    UPDATE public.coupons
    SET used_count = GREATEST(used_count - 1, 0)
    WHERE upper(code) = upper(OLD.coupon_code);
    NEW.coupon_consumed := false;
  END IF;
  -- Consume when an active order carries a coupon it has not consumed
  -- (restore/un-reject, or admin added/changed the code).
  IF v_is_active AND NEW.coupon_code IS NOT NULL
     AND NOT COALESCE(NEW.coupon_consumed, false) THEN
    UPDATE public.coupons SET used_count = used_count + 1
    WHERE upper(code) = upper(NEW.coupon_code);
    IF FOUND THEN
      NEW.coupon_consumed := true;
    END IF;
  END IF;
  IF NOT v_is_active THEN
    NEW.coupon_consumed := false;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_coupon_consumption()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS orders_coupon_consumption_update ON public.orders;
CREATE TRIGGER orders_coupon_consumption_update
  BEFORE UPDATE OF order_status, deleted_at, coupon_code ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.sync_coupon_consumption();
DROP TRIGGER IF EXISTS orders_coupon_consumption_delete ON public.orders;
CREATE TRIGGER orders_coupon_consumption_delete
  BEFORE DELETE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.sync_coupon_consumption();

-- ---------------------------------------------------------------------------
-- 8) Payment gate + verification audit (item 17): verification resets
--    when anything it attests to changes (txn, sender, total, discount,
--    method); verified_at/by are stamped server-side and direct edits
--    to them are reverted. An advanced bKash/Nagad order whose
--    verification resets must first move back to a pre-approval status.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_payment_verified_gate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_advanced boolean := NEW.order_status IN (
    'approved', 'preparing', 'ready_for_pickup',
    'out_for_delivery', 'delivered');
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Orders are born unverified on every PostgREST path.
    IF auth.role() IS NOT NULL AND auth.role() <> 'service_role' THEN
      NEW.payment_verified := false;
      NEW.payment_verified_at := NULL;
      NEW.payment_verified_by := NULL;
    END IF;
  ELSE
    IF NEW.transaction_id IS DISTINCT FROM OLD.transaction_id
       OR NEW.sender_phone IS DISTINCT FROM OLD.sender_phone
       OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
       OR COALESCE(NEW.discount_amount, 0)
          IS DISTINCT FROM COALESCE(OLD.discount_amount, 0)
       OR NEW.payment_method IS DISTINCT FROM OLD.payment_method THEN
      -- What was verified no longer matches the order: reset, even if
      -- the same UPDATE also tries to set payment_verified = true.
      NEW.payment_verified := false;
      NEW.payment_verified_at := NULL;
      NEW.payment_verified_by := NULL;
    ELSIF COALESCE(NEW.payment_verified, false)
          AND NOT COALESCE(OLD.payment_verified, false) THEN
      NEW.payment_verified_at := now();
      NEW.payment_verified_by := auth.uid();
    ELSIF NOT COALESCE(NEW.payment_verified, false) THEN
      NEW.payment_verified_at := NULL;
      NEW.payment_verified_by := NULL;
    ELSE
      -- Still verified, nothing attested changed: at/by are immutable.
      NEW.payment_verified_at := OLD.payment_verified_at;
      NEW.payment_verified_by := OLD.payment_verified_by;
    END IF;
  END IF;

  -- Trusted direct-DB path (restores/seeds) is not gated; every
  -- PostgREST caller (anon/authenticated, incl. admins) is. The gate
  -- only fires when status/method/verification is in play, so e.g.
  -- soft-deleting a legacy advanced unverified order still works.
  IF auth.role() IS NULL OR auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT'
     OR NEW.order_status IS DISTINCT FROM OLD.order_status
     OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
     OR COALESCE(NEW.payment_verified, false)
        IS DISTINCT FROM COALESCE(OLD.payment_verified, false) THEN
    IF NEW.payment_method IN ('bkash', 'nagad') AND v_advanced
       AND NOT COALESCE(NEW.payment_verified, false) THEN
      RAISE EXCEPTION 'payment_not_verified';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_payment_verified_gate()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS orders_payment_gate_insert ON public.orders;
CREATE TRIGGER orders_payment_gate_insert
  BEFORE INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.enforce_payment_verified_gate();
DROP TRIGGER IF EXISTS orders_payment_gate_update ON public.orders;
CREATE TRIGGER orders_payment_gate_update
  BEFORE UPDATE OF order_status, payment_verified, payment_verified_at,
    payment_verified_by, payment_method, transaction_id, sender_phone,
    total_amount, discount_amount ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.enforce_payment_verified_gate();

-- ---------------------------------------------------------------------------
-- 9) site_settings shape guard (item 20): delivery/payment settings can
--    no longer be saved in a shape that checkout would misread. Only
--    these two keys are constrained; other keys are untouched. Legacy
--    numeric strings and a missing 'enabled'/'cod_enabled' key stay
--    saveable (checkout treats them fail-closed/legacy as documented).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_site_settings_shape()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.key = 'delivery_settings' THEN
    -- Shape first (CASE guards: no cast/array call on malformed JSON),
    -- numeric bounds second, once the regexes above have passed.
    IF jsonb_typeof(NEW.value) <> 'object'
       OR (NEW.value ? 'enabled'
           AND jsonb_typeof(NEW.value -> 'enabled') <> 'boolean')
       OR COALESCE(NEW.value ->> 'delivery_charge', '')
          !~ '^[0-9]+(\.[0-9]{1,2})?$'
       OR COALESCE(NEW.value ->> 'min_order_amount', '')
          !~ '^[0-9]+(\.[0-9]{1,2})?$'
       OR CASE WHEN jsonb_typeof(COALESCE(NEW.value -> 'delivery_areas',
                                          'null'::jsonb)) = 'array'
               THEN jsonb_array_length(NEW.value -> 'delivery_areas') = 0
                    OR jsonb_array_length(NEW.value -> 'delivery_areas') > 50
                    OR EXISTS (
                      SELECT 1
                      FROM jsonb_array_elements(
                             NEW.value -> 'delivery_areas') a
                      WHERE jsonb_typeof(a) <> 'string'
                         OR length(btrim(a #>> '{}')) = 0
                         OR length(a #>> '{}') > 100)
               ELSE true END THEN
      RAISE EXCEPTION 'delivery_settings_invalid';
    END IF;
    IF (NEW.value ->> 'delivery_charge')::numeric > 10000
       OR (NEW.value ->> 'min_order_amount')::numeric > 100000 THEN
      RAISE EXCEPTION 'delivery_settings_invalid';
    END IF;
  ELSIF NEW.key = 'payment_settings' THEN
    IF jsonb_typeof(NEW.value) <> 'object'
       OR (NEW.value ? 'cod_enabled'
           AND jsonb_typeof(NEW.value -> 'cod_enabled') <> 'boolean')
       OR (NEW.value ? 'bkash_number'
           AND (jsonb_typeof(NEW.value -> 'bkash_number') <> 'string'
                OR length(NEW.value ->> 'bkash_number') > 20))
       OR (NEW.value ? 'nagad_number'
           AND (jsonb_typeof(NEW.value -> 'nagad_number') <> 'string'
                OR length(NEW.value ->> 'nagad_number') > 20))
       OR (NEW.value ? 'bkash_type'
           AND COALESCE(NEW.value ->> 'bkash_type', '')
               NOT IN ('personal', 'merchant'))
       OR (NEW.value ? 'nagad_type'
           AND COALESCE(NEW.value ->> 'nagad_type', '')
               NOT IN ('personal', 'merchant')) THEN
      RAISE EXCEPTION 'payment_settings_invalid';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.validate_site_settings_shape()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS site_settings_shape_guard ON public.site_settings;
CREATE TRIGGER site_settings_shape_guard
  BEFORE INSERT OR UPDATE OF value ON public.site_settings
  FOR EACH ROW EXECUTE FUNCTION public.validate_site_settings_shape();

-- get_public_payment_info: fail-closed casts (item 20) — a malformed
-- cod_enabled can no longer throw or read as enabled, and only the
-- safe fields ever leave.
CREATE OR REPLACE FUNCTION public.get_public_payment_info()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'bkash_number', CASE WHEN jsonb_typeof(value -> 'bkash_number') = 'string'
                         THEN value ->> 'bkash_number' ELSE '' END,
    'nagad_number', CASE WHEN jsonb_typeof(value -> 'nagad_number') = 'string'
                         THEN value ->> 'nagad_number' ELSE '' END,
    'bkash_type', CASE WHEN value ->> 'bkash_type' = 'merchant'
                       THEN 'merchant' ELSE 'personal' END,
    'nagad_type', CASE WHEN value ->> 'nagad_type' = 'merchant'
                       THEN 'merchant' ELSE 'personal' END,
    'cod_enabled', COALESCE(value -> 'cod_enabled', 'false'::jsonb)
                   = 'true'::jsonb
  )
  FROM public.site_settings
  WHERE key = 'payment_settings' AND jsonb_typeof(value) = 'object'
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.get_public_payment_info() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_payment_info()
  TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 10) Public-insert rate limits (item 16): advisory locks now match the
--     count predicates exactly (reservations lock email AND phone,
--     reviews lock name; each table also takes a global lock before the
--     global count), and soft-deleted rows no longer count. Pinning and
--     validation unchanged from deep_c.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_public_insert_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
  v_global_cap integer;
BEGIN
  IF auth.role() IS NULL OR auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'reservations' THEN
    IF length(btrim(COALESCE(NEW.name, ''))) NOT BETWEEN 1 AND 100
       OR length(COALESCE(NEW.email, '')) > 254
       OR btrim(COALESCE(NEW.email, '')) !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'
       OR length(regexp_replace(COALESCE(NEW.phone, ''), '\D', '', 'g')) NOT BETWEEN 5 AND 20
       OR NEW.guests IS NULL OR NEW.guests NOT BETWEEN 1 AND 50
       OR NEW.date IS NULL
       OR NEW.date < (now() AT TIME ZONE 'Asia/Dhaka')::date - 1
       OR NEW.date > (now() AT TIME ZONE 'Asia/Dhaka')::date + 366
       OR COALESCE(NEW.time, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
       OR length(COALESCE(NEW.special_requests, '')) > 1000 THEN
      RAISE EXCEPTION 'invalid_reservation';
    END IF;
    NEW.id := gen_random_uuid();
    NEW.created_at := now();
    NEW.updated_at := now();
    NEW.status := 'pending';
    NEW.deleted_at := NULL;
    NEW.deleted_by := NULL;
    v_global_cap := 30;
    -- Fixed lock order (email, then phone, then global) for every
    -- caller: parallel requests sharing either identity serialize.
    PERFORM pg_advisory_xact_lock(hashtextextended(
      'public_insert:reservations:email:' || lower(btrim(NEW.email)), 0));
    PERFORM pg_advisory_xact_lock(hashtextextended(
      'public_insert:reservations:phone:'
      || regexp_replace(NEW.phone, '\D', '', 'g'), 0));
    SELECT count(*) INTO v_count FROM public.reservations
    WHERE (lower(email) = lower(btrim(NEW.email))
           OR regexp_replace(phone, '\D', '', 'g') =
              regexp_replace(NEW.phone, '\D', '', 'g'))
      AND deleted_at IS NULL
      AND created_at > now() - interval '1 hour';
    IF v_count >= 3 THEN RAISE EXCEPTION 'rate_limited'; END IF;

  ELSIF TG_TABLE_NAME = 'contact_submissions' THEN
    IF length(btrim(COALESCE(NEW.name, ''))) NOT BETWEEN 1 AND 100
       OR length(COALESCE(NEW.email, '')) > 254
       OR btrim(COALESCE(NEW.email, '')) !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'
       OR (NEW.phone IS NOT NULL AND length(NEW.phone) > 20)
       OR length(btrim(COALESCE(NEW.message, ''))) NOT BETWEEN 1 AND 2000 THEN
      RAISE EXCEPTION 'invalid_contact_submission';
    END IF;
    NEW.id := gen_random_uuid();
    NEW.created_at := now();
    NEW.is_read := false;
    NEW.deleted_at := NULL;
    NEW.deleted_by := NULL;
    v_global_cap := 30;
    PERFORM pg_advisory_xact_lock(hashtextextended(
      'public_insert:contact_submissions:email:'
      || lower(btrim(NEW.email)), 0));
    SELECT count(*) INTO v_count FROM public.contact_submissions
    WHERE lower(email) = lower(btrim(NEW.email))
      AND deleted_at IS NULL
      AND created_at > now() - interval '1 hour';
    IF v_count >= 3 THEN RAISE EXCEPTION 'rate_limited'; END IF;

  ELSIF TG_TABLE_NAME = 'reviews' THEN
    IF length(btrim(COALESCE(NEW.user_name, ''))) NOT BETWEEN 1 AND 100
       OR NEW.rating IS NULL OR NEW.rating NOT BETWEEN 1 AND 5
       OR length(COALESCE(NEW.comment, '')) > 1000
       OR NOT EXISTS (SELECT 1 FROM public.menu_items m
                      WHERE m.id = NEW.menu_item_id AND m.is_active = true) THEN
      RAISE EXCEPTION 'invalid_review';
    END IF;
    NEW.id := gen_random_uuid();
    NEW.created_at := now();
    NEW.is_approved := false;
    NEW.deleted_at := NULL;
    NEW.deleted_by := NULL;
    v_global_cap := 60;
    PERFORM pg_advisory_xact_lock(hashtextextended(
      'public_insert:reviews:name:' || lower(btrim(NEW.user_name)), 0));
    SELECT count(*) INTO v_count FROM public.reviews
    WHERE lower(btrim(user_name)) = lower(btrim(NEW.user_name))
      AND deleted_at IS NULL
      AND created_at > now() - interval '1 hour';
    IF v_count >= 5 THEN RAISE EXCEPTION 'rate_limited'; END IF;
  ELSE
    RETURN NEW;
  END IF;

  -- Global flood brake per table, serialized so the count is exact.
  PERFORM pg_advisory_xact_lock(
    hashtextextended('public_insert:global:' || TG_TABLE_NAME, 0));
  EXECUTE format(
    'SELECT count(*) FROM public.%I
     WHERE deleted_at IS NULL AND created_at > now() - interval ''1 hour''',
    TG_TABLE_NAME)
  INTO v_count;
  IF v_count >= v_global_cap THEN
    RAISE EXCEPTION 'rate_limited';
  END IF;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_public_insert_rate_limit()
  FROM PUBLIC, anon, authenticated;

-- track_order: same function as deep_c, plus order-id and global
-- advisory locks (fixed order phone -> order -> global) so all three
-- caps are race-safe (item 16).
CREATE OR REPLACE FUNCTION public.track_order(_order_id text, _phone text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id text := lower(regexp_replace(COALESCE(_order_id, ''), '[^0-9a-fA-F]', '', 'g'));
  v_phone text := public.normalize_bd_phone(_phone);
  v_order public.orders;
  v_matches integer;
  v_phone_hash text;
  v_order_hash text;
  v_count integer;
BEGIN
  IF v_phone IS NULL OR length(v_id) NOT IN (8, 32) THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  v_phone_hash := md5('track:' || v_phone);
  v_order_hash := md5('track:' || v_id);
  PERFORM pg_advisory_xact_lock(
    hashtextextended('track_order:' || v_phone_hash, 0));
  PERFORM pg_advisory_xact_lock(
    hashtextextended('track_order_id:' || v_order_hash, 0));
  PERFORM pg_advisory_xact_lock(
    hashtextextended('track_order_global', 0));

  DELETE FROM public.track_order_attempts
  WHERE attempted_at < now() - interval '1 day';

  SELECT count(*) INTO v_count FROM public.track_order_attempts
  WHERE phone_hash = v_phone_hash
    AND attempted_at > now() - interval '1 hour';
  IF v_count >= 20 THEN
    RETURN jsonb_build_object('found', false);
  END IF;
  SELECT count(*) INTO v_count FROM public.track_order_attempts
  WHERE order_key_hash = v_order_hash
    AND attempted_at > now() - interval '1 hour';
  IF v_count >= 20 THEN
    RETURN jsonb_build_object('found', false);
  END IF;
  SELECT count(*) INTO v_count FROM public.track_order_attempts
  WHERE attempted_at > now() - interval '1 hour';
  IF v_count >= 300 THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  INSERT INTO public.track_order_attempts (phone_hash, order_key_hash)
  VALUES (v_phone_hash, v_order_hash);

  SELECT count(*) INTO v_matches
  FROM public.orders o
  WHERE o.deleted_at IS NULL
    AND public.normalize_bd_phone(o.user_phone) = v_phone
    AND CASE WHEN length(v_id) = 32
          THEN replace(o.id::text, '-', '') = v_id
          ELSE left(replace(o.id::text, '-', ''), 8) = v_id
        END;
  IF v_matches <> 1 THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT o.* INTO v_order
  FROM public.orders o
  WHERE o.deleted_at IS NULL
    AND public.normalize_bd_phone(o.user_phone) = v_phone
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
    'items', CASE WHEN jsonb_typeof(v_order.product_details) = 'array'
                  THEN v_order.product_details ELSE '[]'::jsonb END
  );
END;
$$;
REVOKE ALL ON FUNCTION public.track_order(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.track_order(text, text)
  TO anon, authenticated;
REVOKE ALL ON TABLE public.track_order_attempts
  FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 11) Grants tightening (item 19): internal helpers are not RPCs.
--     authenticated keeps admin-table writes (it IS the admin's role;
--     RLS + triggers narrow rows/columns of behaviour), but TRUNCATE /
--     REFERENCES / TRIGGER (which bypass RLS) stay revoked everywhere,
--     and default privileges no longer auto-grant future objects.
-- ---------------------------------------------------------------------------
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public
  FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.create_order_payload_hash(
  text, text, text, text, text, text, text, text, text, jsonb,
  text, timestamptz, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.normalize_bd_phone(text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.coupon_discount(public.coupons, numeric)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.parse_time_to_minutes(text)
  FROM PUBLIC, anon, authenticated;

-- Default privileges are per-creator-role; cover the roles Lovable /
-- Supabase SQL editors run as, ignoring roles we cannot alter.
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['postgres', 'supabase_admin'] LOOP
    BEGIN
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public
           REVOKE ALL ON TABLES FROM anon, authenticated', r);
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public
           REVOKE ALL ON SEQUENCES FROM anon, authenticated', r);
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public
           REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated', r);
    EXCEPTION WHEN insufficient_privilege OR undefined_object THEN
      RAISE NOTICE 'default privileges for role % skipped (not permitted)', r;
    END;
  END LOOP;
END $$;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 12) NOT VALID constraints (item 13/39): validate each if legacy rows
--     allow it; a violating legacy row leaves the constraint NOT VALID
--     (new/updated rows still checked) with a NOTICE instead of failing
--     the whole migration. Clean the named rows, then re-run this file.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT con.conname, cls.relname AS tbl
    FROM pg_constraint con
    JOIN pg_class cls ON cls.oid = con.conrelid
    WHERE con.contype = 'c' AND NOT con.convalidated
      AND con.connamespace = 'public'::regnamespace
  LOOP
    BEGIN
      EXECUTE format('ALTER TABLE public.%I VALIDATE CONSTRAINT %I',
                     c.tbl, c.conname);
    EXCEPTION WHEN check_violation THEN
      RAISE NOTICE 'constraint % on % left NOT VALID: legacy rows violate it',
        c.conname, c.tbl;
    END;
  END LOOP;
END $$;

-- Reload the PostgREST schema cache so new/changed RPCs are visible
-- immediately; without this a stale cache can 404 the soft-delete RPC
-- and push the frontend into its fallback path (item 12).
NOTIFY pgrst, 'reload schema';
