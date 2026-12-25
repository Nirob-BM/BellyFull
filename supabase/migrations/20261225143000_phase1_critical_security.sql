-- Phase 1 critical security fixes (audit problems 1, 3, 4)
-- 1) Rate limiting on public order/reservation/review/contact inserts
-- 3) Server-side COD-enabled + restaurant-open enforcement in create_order
-- 4) Revoke anon UPDATE/DELETE grants + future-table auto full grants
-- NOT applied automatically: run manually in Supabase after backup + approval.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Parse "11:00", "11:00:00", "11:00 AM", "11 PM" into minutes from midnight.
-- Mirrors parseTimeToMinutes() in src/hooks/useOpeningStatus.tsx.
CREATE OR REPLACE FUNCTION public.parse_time_to_minutes(_value text)
RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  m text[];
  v_hours integer;
  v_minutes integer;
BEGIN
  IF _value IS NULL THEN
    RETURN NULL;
  END IF;
  m := regexp_match(lower(btrim(_value)), '^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(am|pm)?$');
  IF m IS NULL THEN
    RETURN NULL;
  END IF;
  v_hours := m[1]::integer;
  v_minutes := COALESCE(m[2]::integer, 0);
  IF m[3] = 'pm' AND v_hours < 12 THEN
    v_hours := v_hours + 12;
  END IF;
  IF m[3] = 'am' AND v_hours = 12 THEN
    v_hours := 0;
  END IF;
  IF v_hours > 23 OR v_minutes > 59 THEN
    RETURN NULL;
  END IF;
  RETURN v_hours * 60 + v_minutes;
END;
$$;

-- True while the restaurant is serving, in Asia/Dhaka time.
-- Mirrors useOpeningStatus: supports windows past midnight (6 PM - 2 AM),
-- and a day with no row / is_closed / unparseable times counts as closed.
CREATE OR REPLACE FUNCTION public.is_restaurant_open()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamp := now() AT TIME ZONE 'Asia/Dhaka';
  v_today integer := EXTRACT(DOW FROM v_now)::integer; -- 0 = Sunday
  v_minutes integer := EXTRACT(HOUR FROM v_now)::integer * 60
                       + EXTRACT(MINUTE FROM v_now)::integer;
  v_row record;
  v_open integer;
  v_close integer;
BEGIN
  -- Today's window
  SELECT open_time, close_time, is_closed INTO v_row
  FROM public.opening_hours WHERE day_of_week = v_today;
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

  -- Yesterday's window running past midnight
  SELECT open_time, close_time, is_closed INTO v_row
  FROM public.opening_hours WHERE day_of_week = (v_today + 6) % 7;
  IF FOUND AND COALESCE(v_row.is_closed, false) = false THEN
    v_open := public.parse_time_to_minutes(v_row.open_time);
    v_close := public.parse_time_to_minutes(v_row.close_time);
    IF v_open IS NOT NULL AND v_close IS NOT NULL AND v_close <= v_open THEN
      IF v_minutes < v_close THEN
        RETURN true;
      END IF;
    END IF;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.parse_time_to_minutes(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_restaurant_open() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_restaurant_open() TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3) get_public_payment_info: also return cod_enabled so the checkout can
--    hide COD when the admin turned it off (previously never returned,
--    so the frontend default of true always won).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_payment_info()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'bkash_number', COALESCE(value->>'bkash_number', ''),
    'nagad_number', COALESCE(value->>'nagad_number', ''),
    'bkash_type',   COALESCE(value->>'bkash_type',   'personal'),
    'nagad_type',   COALESCE(value->>'nagad_type',   'personal'),
    'cod_enabled',  COALESCE((value->>'cod_enabled')::boolean, false)
  )
  FROM public.site_settings
  WHERE key = 'payment_settings'
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION public.get_public_payment_info() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_payment_info() TO anon, authenticated;

-- WhatsApp orders get their own payment_method instead of being saved as
-- 'cod' (otherwise disabling COD would also break WhatsApp ordering).
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_payment_method_check
  CHECK (payment_method IN ('bkash','nagad','cod','whatsapp'));

-- ---------------------------------------------------------------------------
-- 1 + 3) create_order: rate limit (5 orders/hour/phone), restaurant-open
--        check, COD-enabled check. Rest unchanged from previous version.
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
  _cart_items jsonb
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
  v_total numeric;
  v_txn text;
  v_order_id uuid;
  v_product_details jsonb := '[]'::jsonb;
  v_qty int;
  v_menu record;
  v_phone_digits text;
  v_recent_orders integer;
  v_cod_enabled boolean;
BEGIN
  -- Basic validation
  IF _user_name IS NULL OR length(btrim(_user_name)) < 1 OR length(_user_name) > 100 THEN
    RAISE EXCEPTION 'invalid_name';
  END IF;
  IF _user_phone IS NULL OR length(_user_phone) < 5 OR length(_user_phone) > 20 THEN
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

  -- Restaurant must be open (server-side; frontend check alone is bypassable)
  IF NOT public.is_restaurant_open() THEN
    RAISE EXCEPTION 'restaurant_closed';
  END IF;

  -- COD must be enabled in admin settings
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

  -- Rate limit: max 5 orders per hour per phone number (digits only,
  -- so +8801... and 01... count as the same customer where possible)
  v_phone_digits := regexp_replace(_user_phone, '\D', '', 'g');
  SELECT count(*) INTO v_recent_orders
  FROM public.orders
  WHERE regexp_replace(user_phone, '\D', '', 'g') = v_phone_digits
    AND created_at > now() - interval '1 hour';
  IF v_recent_orders >= 5 THEN
    RAISE EXCEPTION 'rate_limited';
  END IF;

  -- Compute subtotal from authoritative menu_items prices
  FOR v_item IN
    SELECT (elem->>'id')::uuid AS id,
           COALESCE((elem->>'quantity')::int, 0) AS quantity
    FROM jsonb_array_elements(_cart_items) AS elem
  LOOP
    v_qty := v_item.quantity;
    IF v_qty IS NULL OR v_qty < 1 OR v_qty > 1000 THEN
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

  -- Delivery charge & min order from settings
  IF _delivery_type = 'delivery' THEN
    SELECT COALESCE((value->>'delivery_charge')::numeric, 0),
           COALESCE((value->>'min_order_amount')::numeric, 0)
      INTO v_delivery_charge, v_min_order
    FROM public.site_settings
    WHERE key = 'delivery_settings'
    LIMIT 1;

    IF v_subtotal < v_min_order THEN
      RAISE EXCEPTION 'below_min_order';
    END IF;

    IF _delivery_address IS NULL OR length(btrim(_delivery_address)) < 1 THEN
      RAISE EXCEPTION 'address_required';
    END IF;
  END IF;

  v_total := v_subtotal + COALESCE(v_delivery_charge, 0);

  -- Transaction ID handling
  IF _payment_method = 'cod' THEN
    v_txn := 'COD-' || gen_random_uuid()::text;
  ELSIF _payment_method = 'whatsapp' THEN
    v_txn := 'WA-' || gen_random_uuid()::text;
  ELSE
    IF _transaction_id IS NULL OR length(btrim(_transaction_id)) < 1 THEN
      RAISE EXCEPTION 'transaction_id_required';
    END IF;
    v_txn := _transaction_id;
  END IF;

  INSERT INTO public.orders (
    user_name, user_phone, user_email, product_details, total_amount,
    payment_method, transaction_id, sender_phone, order_status,
    delivery_type, delivery_address, delivery_area
  ) VALUES (
    _user_name, _user_phone, NULLIF(_user_email,''), v_product_details, v_total,
    _payment_method, v_txn, NULLIF(_sender_phone,''), 'pending',
    _delivery_type,
    CASE WHEN _delivery_type = 'delivery' THEN _delivery_address ELSE NULL END,
    CASE WHEN _delivery_type = 'delivery' THEN _delivery_area    ELSE NULL END
  )
  RETURNING id INTO v_order_id;

  RETURN jsonb_build_object('order_id', v_order_id, 'total_amount', v_total);
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'duplicate_transaction';
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_order(
  text, text, text, text, text, text, text, text, text, jsonb
) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1) Rate limits for reservation / review / contact public inserts.
--    Admins (authenticated with admin role) are not limited.
--    NOTE: identity is phone/email/name based, so a determined attacker
--    rotating identities can still flood; this stops casual/script floods
--    from one identity. Captcha (Turnstile) can be added later.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_public_insert_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  IF auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'reservations' THEN
    SELECT count(*) INTO v_count FROM public.reservations
    WHERE (lower(email) = lower(NEW.email)
           OR regexp_replace(phone, '\D', '', 'g') = regexp_replace(NEW.phone, '\D', '', 'g'))
      AND created_at > now() - interval '1 hour';
    IF v_count >= 3 THEN
      RAISE EXCEPTION 'rate_limited';
    END IF;
  ELSIF TG_TABLE_NAME = 'contact_submissions' THEN
    SELECT count(*) INTO v_count FROM public.contact_submissions
    WHERE lower(email) = lower(NEW.email)
      AND created_at > now() - interval '1 hour';
    IF v_count >= 3 THEN
      RAISE EXCEPTION 'rate_limited';
    END IF;
  ELSIF TG_TABLE_NAME = 'reviews' THEN
    SELECT count(*) INTO v_count FROM public.reviews
    WHERE lower(btrim(user_name)) = lower(btrim(NEW.user_name))
      AND created_at > now() - interval '1 hour';
    IF v_count >= 5 THEN
      RAISE EXCEPTION 'rate_limited';
    END IF;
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

-- ---------------------------------------------------------------------------
-- 4) Anon grants: public visitors only need SELECT + INSERT (RLS policies
--    decide which rows). UPDATE/DELETE for anon is removed, and future
--    tables no longer auto-grant full CRUD to anon.
--    Authenticated grants are unchanged (admin panel depends on them,
--    RLS restricts rows to admins where required).
-- ---------------------------------------------------------------------------
REVOKE UPDATE, DELETE ON ALL TABLES IN SCHEMA public FROM anon;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT ON TABLES TO anon;
