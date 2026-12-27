-- Deep-audit chunk C (2026-12-27): DB / security hardening.
-- PREPARED ONLY -- run manually in Lovable: More -> Database -> Manage ->
-- SQL editor, after a backup and explicit approval. Never auto-applied.
--
-- RUN ORDER (exact):
--   1. Publish the matching frontend first (payment-gate toast, checkout
--      error messages). The frontend works before this SQL.
--   2. Confirm earlier SQL already ran, in this order:
--      phase1..phase4, phase_a, phase_b, soft_delete, holiday_closures,
--      then 20261226170000_checkout_all.sql. This file raises and stops
--      if checkout/soft-delete columns are missing.
--   3. BEFORE running: review already-advanced unverified bKash/Nagad
--      orders (query in section 4). After this SQL they cannot move
--      further until payment is marked verified. Do NOT bulk-verify
--      without matching each amount in the wallet statement.
--   4. Run this whole file once. It is re-runnable (IF EXISTS / OR
--      REPLACE / guarded rename), EXCEPT: do not re-run
--      checkout_all.sql afterwards -- it would drop the create_order
--      wrapper from section 7 and orphan create_order_impl_deep_c.
--   5. Smoke-test: public reservation/contact/review insert, bKash order
--      approve blocked before verification and allowed after, COD order
--      approve allowed unverified, track-order lookup, scheduled order
--      at a closed time rejected, inactive menu item not publicly
--      readable, admin pages still load.
--
-- What it does:
--   1) Public-insert pinning + length checks + rate limits
--      (reservations / contact_submissions / reviews): created_at,
--      status/is_read/is_approved, deleted_at and id are forced
--      server-side; identity + global hourly caps with advisory locks.
--   2) Length/range CHECK constraints (NOT VALID: enforce new rows,
--      never fail on legacy rows; validate later after cleanup).
--   3) Inactive menu items / hidden categories no longer publicly
--      readable; direct orders INSERT policy removed for good.
--   4) Payment gate: bKash/Nagad orders cannot enter
--      approved/preparing/ready_for_pickup/out_for_delivery/delivered
--      (the workflow's confirmed/preparing/ready/delivered steps)
--      unless payment_verified. COD/WhatsApp exempt.
--   5) is_restaurant_open_at(timestamptz) for scheduled-order checks.
--   6) track_order: excludes soft-deleted orders, rate-limited via a
--      private attempts table, safe items payload.
--   7) create_order wrapper: idempotency keys are bound to a payload
--      hash (same key + different payload = error, not a silent
--      duplicate), scheduled time must be within opening hours, and
--      delivery fails closed if delivery_settings row is missing.
--   8) Broad grants revoked and re-granted least-privilege; future
--      tables/functions no longer auto-grant to anon/authenticated.
--      FORCE ROW LEVEL SECURITY is deliberately NOT enabled -- see
--      section 9 for why and the check to run first.
--
-- Known limits (unchanged by this file): identity-based rate limits can
-- be rotated around (no CAPTCHA/IP signal in Postgres); global caps are
-- a flood brake and can briefly block legit submissions during an
-- attack; payment verification is still a human matching the exact
-- amount in the bKash/Nagad statement -- this gate only stops the order
-- moving before that human step is recorded.

-- ---------------------------------------------------------------------------
-- 0) Prerequisites
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.coupons') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'orders'
                      AND column_name = 'payment_verified')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'orders'
                      AND column_name = 'idempotency_key')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'orders'
                      AND column_name = 'deleted_at')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'reviews'
                      AND column_name = 'is_approved')
     OR to_regprocedure('public.create_order(text,text,text,text,text,text,text,text,text,jsonb,text,text,timestamptz,text)') IS NULL
       AND to_regprocedure('public.create_order_impl_deep_c(text,text,text,text,text,text,text,text,text,jsonb,text,text,timestamptz,text)') IS NULL
  THEN
    RAISE EXCEPTION 'deep_c prerequisites missing: run soft_delete + 20261226170000_checkout_all.sql first';
  END IF;
END $$;

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS idempotency_payload_hash text;

-- ---------------------------------------------------------------------------
-- 1) Public-insert pinning + validation + rate limits.
--    Replaces enforce_public_insert_rate_limit() (phase 1) with a pinning
--    version; triggers are (re)created so this works even if phase 1 was
--    skipped. Admins and direct DB/service-role inserts are not pinned
--    (trusted paths: restores, seeds). PostgREST anon/authenticated
--    inserts always are.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_public_insert_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
  v_identity text;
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
    v_identity := lower(btrim(NEW.email)) || '|' ||
                  regexp_replace(NEW.phone, '\D', '', 'g');
    v_global_cap := 30;
    PERFORM pg_advisory_xact_lock(
      hashtextextended('public_insert:reservations:' || v_identity, 0));
    SELECT count(*) INTO v_count FROM public.reservations
    WHERE (lower(email) = lower(btrim(NEW.email))
           OR regexp_replace(phone, '\D', '', 'g') =
              regexp_replace(NEW.phone, '\D', '', 'g'))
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
    v_identity := lower(btrim(NEW.email));
    v_global_cap := 30;
    PERFORM pg_advisory_xact_lock(
      hashtextextended('public_insert:contact_submissions:' || v_identity, 0));
    SELECT count(*) INTO v_count FROM public.contact_submissions
    WHERE lower(email) = v_identity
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
    v_identity := lower(btrim(NEW.user_name)) || '|' || NEW.menu_item_id::text;
    v_global_cap := 60;
    PERFORM pg_advisory_xact_lock(
      hashtextextended('public_insert:reviews:' || v_identity, 0));
    SELECT count(*) INTO v_count FROM public.reviews
    WHERE lower(btrim(user_name)) = lower(btrim(NEW.user_name))
      AND created_at > now() - interval '1 hour';
    IF v_count >= 5 THEN RAISE EXCEPTION 'rate_limited'; END IF;
  ELSE
    RETURN NEW;
  END IF;

  -- Global flood brake per table (identity rotation still hits this).
  EXECUTE format(
    'SELECT count(*) FROM public.%I WHERE created_at > now() - interval ''1 hour''',
    TG_TABLE_NAME)
  INTO v_count;
  IF v_count >= v_global_cap THEN
    RAISE EXCEPTION 'rate_limited';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS reservations_rate_limit ON public.reservations;
CREATE TRIGGER reservations_rate_limit
  BEFORE INSERT ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_public_insert_rate_limit();

DROP TRIGGER IF EXISTS contact_submissions_rate_limit ON public.contact_submissions;
CREATE TRIGGER contact_submissions_rate_limit
  BEFORE INSERT ON public.contact_submissions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_public_insert_rate_limit();

DROP TRIGGER IF EXISTS reviews_rate_limit ON public.reviews;
CREATE TRIGGER reviews_rate_limit
  BEFORE INSERT ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.enforce_public_insert_rate_limit();

-- Insert policies: length/shape checks as defence in depth (the trigger
-- above pins status/is_read/is_approved/created_at regardless).
DROP POLICY IF EXISTS "Anyone can create reservations" ON public.reservations;
CREATE POLICY "Anyone can create reservations" ON public.reservations
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    length(btrim(name)) BETWEEN 1 AND 100
    AND length(email) <= 254
    AND length(phone) BETWEEN 5 AND 20
    AND guests BETWEEN 1 AND 50
    AND date >= (now() AT TIME ZONE 'Asia/Dhaka')::date - 1
    AND date <= (now() AT TIME ZONE 'Asia/Dhaka')::date + 366
    AND (special_requests IS NULL OR length(special_requests) <= 1000)
  );

DROP POLICY IF EXISTS "Anyone can submit contact form" ON public.contact_submissions;
CREATE POLICY "Anyone can submit contact form" ON public.contact_submissions
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    length(btrim(name)) BETWEEN 1 AND 100
    AND length(email) <= 254
    AND (phone IS NULL OR length(phone) <= 20)
    AND length(btrim(message)) BETWEEN 1 AND 2000
  );

DROP POLICY IF EXISTS "Anyone can create valid pending reviews" ON public.reviews;
DROP POLICY IF EXISTS "Anyone can create pending reviews" ON public.reviews;
DROP POLICY IF EXISTS "Anyone can create reviews" ON public.reviews;
CREATE POLICY "Anyone can create valid pending reviews" ON public.reviews
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    is_approved = false
    AND rating BETWEEN 1 AND 5
    AND length(btrim(user_name)) BETWEEN 1 AND 100
    AND (comment IS NULL OR length(comment) <= 1000)
    AND EXISTS (SELECT 1 FROM public.menu_items m
                WHERE m.id = menu_item_id AND m.is_active = true)
  );

-- Rate-limit lookups stay indexed as tables grow.
CREATE INDEX IF NOT EXISTS reservations_email_created_idx
  ON public.reservations (lower(email), created_at DESC);
CREATE INDEX IF NOT EXISTS contact_submissions_email_created_idx
  ON public.contact_submissions (lower(email), created_at DESC);
CREATE INDEX IF NOT EXISTS reviews_user_name_created_idx
  ON public.reviews (lower(btrim(user_name)), created_at DESC);
CREATE INDEX IF NOT EXISTS orders_phone_normalized_idx
  ON public.orders (public.normalize_bd_phone(user_phone), created_at DESC);

-- ---------------------------------------------------------------------------
-- 2) Length/range constraints. NOT VALID: new/updated rows are checked,
--    existing legacy rows never make this migration fail. After cleaning
--    any violating rows, run e.g.:
--      ALTER TABLE public.reservations VALIDATE CONSTRAINT reservations_lengths;
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT * FROM (VALUES
      ('reservations', 'reservations_lengths',
       'length(name) <= 100 AND length(email) <= 254 AND length(phone) <= 20
        AND guests BETWEEN 1 AND 50
        AND (special_requests IS NULL OR length(special_requests) <= 1000)'),
      ('contact_submissions', 'contact_submissions_lengths',
       'length(name) <= 100 AND length(email) <= 254
        AND (phone IS NULL OR length(phone) <= 20)
        AND length(message) <= 2000'),
      ('menu_items', 'menu_items_price_nonnegative', 'price >= 0'),
      ('orders', 'orders_amounts_nonnegative',
       'total_amount >= 0 AND COALESCE(discount_amount, 0) >= 0'),
      ('coupons', 'coupons_percent_max_100',
       'discount_type <> ''percent'' OR discount_value <= 100')
    ) AS v(tbl, con, expr)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                   WHERE conname = c.con
                     AND conrelid = ('public.' || c.tbl)::regclass) THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (%s) NOT VALID',
                     c.tbl, c.con, c.expr);
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 3) Public read: active menu items / visible categories only (admins keep
--    full access via their manage policies + the OR below). Orders are
--    created only through create_order -- no direct INSERT policy.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Menu items are viewable by everyone" ON public.menu_items;
CREATE POLICY "Active menu items are viewable by everyone" ON public.menu_items
  FOR SELECT TO anon, authenticated
  USING (is_active = true OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Categories are viewable by everyone" ON public.categories;
CREATE POLICY "Visible categories are viewable by everyone" ON public.categories
  FOR SELECT TO anon, authenticated
  USING (is_visible = true OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Anyone can create orders" ON public.orders;

-- ---------------------------------------------------------------------------
-- 4) Payment gate.
--    Review BEFORE running (read-only):
--      SELECT id, created_at, order_status, total_amount, transaction_id
--      FROM public.orders
--      WHERE payment_method IN ('bkash','nagad')
--        AND payment_verified = false
--        AND order_status IN ('approved','preparing','ready_for_pickup',
--                             'out_for_delivery','delivered')
--        AND deleted_at IS NULL;
--    Each such order must be verified (exact amount in the wallet
--    statement) before it can move again. No auto-backfill here.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_payment_verified_gate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Keep payment_verified_at honest on toggle.
  IF TG_OP = 'UPDATE' THEN
    IF COALESCE(NEW.payment_verified, false)
       AND NOT COALESCE(OLD.payment_verified, false)
       AND NEW.payment_verified_at IS NULL THEN
      NEW.payment_verified_at := now();
    ELSIF NOT COALESCE(NEW.payment_verified, false) THEN
      NEW.payment_verified_at := NULL;
    END IF;
  END IF;

  -- Trusted direct-DB path (restores/seeds) is not gated; every
  -- PostgREST caller (anon/authenticated, incl. admins) is.
  IF auth.role() IS NULL OR auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF NEW.payment_method IN ('bkash', 'nagad')
     AND NEW.order_status IN ('approved', 'preparing', 'ready_for_pickup',
                              'out_for_delivery', 'delivered')
     AND NOT COALESCE(NEW.payment_verified, false) THEN
    RAISE EXCEPTION 'payment_not_verified';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS orders_payment_gate_insert ON public.orders;
CREATE TRIGGER orders_payment_gate_insert
  BEFORE INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.enforce_payment_verified_gate();

DROP TRIGGER IF EXISTS orders_payment_gate_update ON public.orders;
CREATE TRIGGER orders_payment_gate_update
  BEFORE UPDATE OF order_status, payment_verified, payment_method ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.enforce_payment_verified_gate();

-- ---------------------------------------------------------------------------
-- 5) Opening-hours check at an arbitrary instant (scheduled orders).
--    Same rules as is_restaurant_open() incl. holidays + past-midnight
--    windows; is_restaurant_open() now delegates to it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_restaurant_open_at(_at timestamptz)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_local timestamp := _at AT TIME ZONE 'Asia/Dhaka';
  v_dow integer := EXTRACT(DOW FROM v_local)::integer; -- 0 = Sunday
  v_minutes integer := EXTRACT(HOUR FROM v_local)::integer * 60
                       + EXTRACT(MINUTE FROM v_local)::integer;
  v_row record;
  v_open integer;
  v_close integer;
  v_holidays jsonb;
  v_day_key text := to_char(v_local, 'YYYY-MM-DD');
  v_prev_key text := to_char(v_local - interval '1 day', 'YYYY-MM-DD');
BEGIN
  IF _at IS NULL THEN
    RETURN false;
  END IF;

  SELECT value -> 'dates' INTO v_holidays
  FROM public.site_settings WHERE key = 'holiday_closures' LIMIT 1;

  IF v_holidays IS NULL OR NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(v_holidays) = 'array' THEN v_holidays ELSE '[]'::jsonb END
    ) AS d WHERE d ->> 'date' = v_day_key
  ) THEN
    SELECT open_time, close_time, is_closed INTO v_row
    FROM public.opening_hours WHERE day_of_week = v_dow;
    IF FOUND AND COALESCE(v_row.is_closed, false) = false THEN
      v_open := public.parse_time_to_minutes(v_row.open_time);
      v_close := public.parse_time_to_minutes(v_row.close_time);
      IF v_open IS NOT NULL AND v_close IS NOT NULL THEN
        IF v_close <= v_open THEN
          v_close := v_close + 1440;
        END IF;
        IF v_minutes >= v_open AND v_minutes < v_close THEN
          RETURN true;
        END IF;
      END IF;
    END IF;
  END IF;

  IF v_holidays IS NULL OR NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(v_holidays) = 'array' THEN v_holidays ELSE '[]'::jsonb END
    ) AS d WHERE d ->> 'date' = v_prev_key
  ) THEN
    SELECT open_time, close_time, is_closed INTO v_row
    FROM public.opening_hours WHERE day_of_week = (v_dow + 6) % 7;
    IF FOUND AND COALESCE(v_row.is_closed, false) = false THEN
      v_open := public.parse_time_to_minutes(v_row.open_time);
      v_close := public.parse_time_to_minutes(v_row.close_time);
      IF v_open IS NOT NULL AND v_close IS NOT NULL AND v_close <= v_open THEN
        IF v_minutes < v_close THEN
          RETURN true;
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_restaurant_open()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$ SELECT public.is_restaurant_open_at(now()) $$;

-- ---------------------------------------------------------------------------
-- 6) track_order: soft-deleted orders are invisible; lookups are
--    rate-limited (per phone 20/hr, per order-id 20/hr, global 300/hr)
--    via a private attempts table holding only hashes. Generic
--    {found:false} for not-found AND rate-limited, so neither ids nor
--    the limit can be probed apart.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.track_order_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  phone_hash text NOT NULL,
  order_key_hash text NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.track_order_attempts ENABLE ROW LEVEL SECURITY;
-- No policies: only the SECURITY DEFINER function below touches it.
CREATE INDEX IF NOT EXISTS track_order_attempts_phone_idx
  ON public.track_order_attempts (phone_hash, attempted_at DESC);
CREATE INDEX IF NOT EXISTS track_order_attempts_order_idx
  ON public.track_order_attempts (order_key_hash, attempted_at DESC);
CREATE INDEX IF NOT EXISTS track_order_attempts_time_idx
  ON public.track_order_attempts (attempted_at);

CREATE INDEX IF NOT EXISTS orders_track_lookup_idx
  ON public.orders (public.normalize_bd_phone(user_phone),
                    left(replace(id::text, '-', ''), 8))
  WHERE deleted_at IS NULL;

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

  -- Opportunistic prune (indexed; keeps the table ~1 day of attempts).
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

-- ---------------------------------------------------------------------------
-- 7) create_order wrapper: payload-bound idempotency + scheduled-open +
--    delivery-settings fail-closed. The checkout_all implementation is
--    renamed (once) to create_order_impl_deep_c and called through;
--    its pricing/coupon/rate-limit logic is untouched.
--    Notes: a replay with the same key and same payload returns the
--    original order (even if now closed); same key, different payload
--    raises idempotency_payload_mismatch. Orders created before this
--    SQL have no hash, so their replays stay unverified (legacy).
--    Scheduled orders must fall inside opening hours/holidays at the
--    scheduled instant. Delivery requires a delivery_settings row --
--    previously a missing row silently meant free delivery.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order_payload_hash(
  _user_name text, _user_phone text, _user_email text,
  _payment_method text, _transaction_id text, _sender_phone text,
  _delivery_type text, _delivery_address text, _delivery_area text,
  _cart_items jsonb, _order_note text, _scheduled_for timestamptz,
  _coupon_code text
)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT md5(jsonb_build_object(
    'name', btrim(COALESCE(_user_name, '')),
    'phone', COALESCE(public.normalize_bd_phone(_user_phone),
                      regexp_replace(COALESCE(_user_phone, ''), '\D', '', 'g')),
    'email', lower(btrim(COALESCE(_user_email, ''))),
    'payment', _payment_method,
    -- COD/WhatsApp txn ids are server-generated per attempt; only
    -- customer-supplied bKash/Nagad txn ids bind the payload.
    'txn', CASE WHEN _payment_method IN ('bkash', 'nagad')
                THEN upper(btrim(COALESCE(_transaction_id, ''))) ELSE '' END,
    'sender', COALESCE(public.normalize_bd_phone(_sender_phone), ''),
    'delivery_type', _delivery_type,
    'address', CASE WHEN _delivery_type = 'delivery'
                    THEN btrim(COALESCE(_delivery_address, '')) ELSE '' END,
    'area', CASE WHEN _delivery_type = 'delivery'
                 THEN lower(btrim(COALESCE(_delivery_area, ''))) ELSE '' END,
    'cart', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', id, 'quantity', qty) ORDER BY id)
      FROM (
        SELECT lower(elem ->> 'id') AS id,
               sum(CASE WHEN elem ->> 'quantity' ~ '^-?[0-9]+(\.[0-9]+)?$'
                        THEN (elem ->> 'quantity')::numeric ELSE 0 END) AS qty
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(_cart_items) = 'array'
               THEN _cart_items ELSE '[]'::jsonb END) AS elem
        GROUP BY elem ->> 'id'
      ) grouped
    ), '[]'::jsonb),
    'note', btrim(COALESCE(_order_note, '')),
    -- Epoch, not timestamptz::text: text form depends on the session
    -- TimeZone setting and would false-mismatch identical retries.
    'scheduled_for', COALESCE(extract(epoch FROM _scheduled_for)::text, ''),
    'coupon', upper(btrim(COALESCE(_coupon_code, '')))
  )::text)
$$;

DO $$
BEGIN
  IF to_regprocedure('public.create_order_impl_deep_c(text,text,text,text,text,text,text,text,text,jsonb,text,text,timestamptz,text)') IS NULL THEN
    ALTER FUNCTION public.create_order(
      text, text, text, text, text, text, text, text, text, jsonb,
      text, text, timestamptz, text)
      RENAME TO create_order_impl_deep_c;
  END IF;
END $$;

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
  _coupon_code text DEFAULT NULL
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
BEGIN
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

-- ---------------------------------------------------------------------------
-- 8) Least-privilege grants. RLS stays the row barrier; grants stop being
--    a second, wider door. service_role is untouched.
-- ---------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;

GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- anon: public reads + public form inserts only.
GRANT SELECT ON public.menu_items, public.categories, public.opening_hours,
  public.site_settings, public.blog_posts, public.events, public.reviews
  TO anon;
GRANT INSERT ON public.reservations, public.contact_submissions,
  public.reviews TO anon;

-- authenticated: reads for admin/public pages (RLS narrows rows);
-- writes only on admin-managed tables. No direct orders INSERT
-- (create_order RPC only), no user_roles writes, no attempts table.
GRANT SELECT ON public.user_roles, public.profiles, public.menu_items,
  public.reservations, public.contact_submissions, public.site_settings,
  public.opening_hours, public.blog_posts, public.events,
  public.media_library, public.orders, public.reviews, public.categories,
  public.coupons TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.menu_items, public.reservations,
  public.contact_submissions, public.site_settings, public.opening_hours,
  public.blog_posts, public.events, public.media_library, public.reviews,
  public.categories, public.coupons TO authenticated;
GRANT UPDATE, DELETE ON public.orders TO authenticated;
GRANT INSERT, UPDATE ON public.profiles TO authenticated;
GRANT INSERT ON public.reservations, public.contact_submissions,
  public.reviews TO authenticated;

-- Functions: only the public RPC surface + has_role (policies call it).
GRANT EXECUTE ON FUNCTION public.has_role(uuid, app_role) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_restaurant_open() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_restaurant_open_at(timestamptz) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_payment_info() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validate_coupon(text, numeric) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.track_order(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order(
  text, text, text, text, text, text, text, text, text, jsonb,
  text, text, timestamptz, text) TO anon, authenticated;

-- Optional admin RPCs (grant only if those migrations ran).
DO $$
BEGIN
  IF to_regprocedure('public.get_admin_dashboard_stats()') IS NOT NULL THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_admin_dashboard_stats() TO authenticated';
  END IF;
  IF to_regprocedure('public.rename_category(uuid,text,text,text,text,boolean)') IS NOT NULL THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.rename_category(uuid, text, text, text, text, boolean) TO authenticated';
  END IF;
END $$;

-- Future objects created by the role running this file no longer
-- auto-grant to anon/authenticated/PUBLIC. New tables/RPCs must grant
-- explicitly in their own migration.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 9) FORCE ROW LEVEL SECURITY: intentionally NOT enabled.
--    SECURITY DEFINER functions (create_order, track_order,
--    get_admin_dashboard_stats, has_role, triggers) run as their owner.
--    With FORCE RLS the owner is also subject to policies unless it has
--    BYPASSRLS -- if it does not, checkout/tracking/dashboard break
--    (orders has no public INSERT/SELECT policy for them to pass).
--    Check first (read-only):
--      SELECT rolname, rolbypassrls, rolsuper FROM pg_roles
--      WHERE rolname IN ('postgres', 'service_role', 'authenticator');
--      SELECT proname, pg_get_userbyid(proowner) AS owner
--      FROM pg_proc WHERE pronamespace = 'public'::regnamespace;
--    Only if every definer-function owner has rolbypassrls = true,
--    test in staging, then enable per table, e.g.:
--      -- ALTER TABLE public.orders FORCE ROW LEVEL SECURITY;
--    Until verified, plain RLS + the grants above are the safe state.
-- ---------------------------------------------------------------------------
