-- Phase 2 medium fixes (audit problems 6, 7, 10, 14)
-- 6) Transaction ID normalized (trim + upper) before duplicate check/store
-- 7) create_order validation: email/address/area/sender-phone length+format,
--    cart max 50 rows, quantity max 20/item, duplicate items merged
-- 10) Admin dashboard stats RPC (server-side aggregates, no 1000-row cap)
-- 14) Media bucket size/MIME limits
-- Requires Phase 1 migration first. NOT applied automatically:
-- run manually in Supabase after backup + approval.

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
  IF _sender_phone IS NOT NULL AND btrim(_sender_phone) <> '' AND (
       length(regexp_replace(_sender_phone, '\D', '', 'g')) < 5
       OR length(regexp_replace(_sender_phone, '\D', '', 'g')) > 20) THEN
    RAISE EXCEPTION 'invalid_sender_phone';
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
    -- Normalize so 'ABC123', ' abc123 ' and 'abc123' are the same payment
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
    delivery_type, delivery_address, delivery_area
  ) VALUES (
    btrim(_user_name), btrim(_user_phone), NULLIF(btrim(COALESCE(_user_email,'')),''), v_product_details, v_total,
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
-- 10) Dashboard stats: aggregates computed in Postgres so totals stay
--     correct beyond 1,000 orders. Admin-only.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_dashboard_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Dhaka')::date;
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT jsonb_build_object(
    'total_orders', (SELECT count(*) FROM public.orders),
    'pending_orders', (SELECT count(*) FROM public.orders WHERE order_status = 'pending'),
    'total_reservations', (SELECT count(*) FROM public.reservations),
    'active_menu_items', (SELECT count(*) FROM public.menu_items WHERE is_active = true),
    'unread_messages', (SELECT count(*) FROM public.contact_submissions WHERE is_read = false),
    'published_posts', (SELECT count(*) FROM public.blog_posts WHERE is_published = true),
    'active_events', (SELECT count(*) FROM public.events WHERE is_active = true),
    'revenue_today', COALESCE((SELECT sum(total_amount) FROM public.orders
      WHERE order_status <> 'rejected'
        AND (created_at AT TIME ZONE 'Asia/Dhaka')::date = v_today), 0),
    'revenue_7d', COALESCE((SELECT sum(total_amount) FROM public.orders
      WHERE order_status <> 'rejected'
        AND (created_at AT TIME ZONE 'Asia/Dhaka')::date > v_today - 7
        AND (created_at AT TIME ZONE 'Asia/Dhaka')::date <= v_today), 0),
    'revenue_30d', COALESCE((SELECT sum(total_amount) FROM public.orders
      WHERE order_status <> 'rejected'
        AND (created_at AT TIME ZONE 'Asia/Dhaka')::date > v_today - 30
        AND (created_at AT TIME ZONE 'Asia/Dhaka')::date <= v_today), 0),
    'daily', COALESCE((SELECT jsonb_agg(row_to_json(d) ORDER BY d.day) FROM (
        SELECT to_char(day, 'YYYY-MM-DD') AS day,
          COALESCE((SELECT sum(o.total_amount) FROM public.orders o
            WHERE o.order_status <> 'rejected'
              AND (o.created_at AT TIME ZONE 'Asia/Dhaka')::date = day), 0) AS sales,
          (SELECT count(*) FROM public.reservations r WHERE r.date = day) AS reservations
        FROM generate_series(v_today - 6, v_today, interval '1 day') AS day
      ) d), '[]'::jsonb),
    'status_counts', COALESCE((SELECT jsonb_object_agg(order_status, c) FROM (
        SELECT order_status, count(*) AS c FROM public.orders GROUP BY order_status
      ) s), '{}'::jsonb),
    'best_dishes', COALESCE((SELECT jsonb_agg(row_to_json(b)) FROM (
        SELECT item->>'name' AS name,
               sum(COALESCE((item->>'quantity')::numeric, 0)) AS quantity
        FROM public.orders o,
             LATERAL jsonb_array_elements(
               CASE WHEN jsonb_typeof(o.product_details) = 'array'
                    THEN o.product_details ELSE '[]'::jsonb END) AS item
        WHERE o.order_status <> 'rejected' AND item->>'name' IS NOT NULL
        GROUP BY item->>'name'
        ORDER BY quantity DESC
        LIMIT 5
      ) b), '[]'::jsonb),
    'categories', COALESCE((SELECT jsonb_agg(row_to_json(c)) FROM (
        SELECT category AS name, count(*) AS count FROM public.menu_items
        WHERE is_active = true GROUP BY category
      ) c), '[]'::jsonb),
    'recent_reservations', COALESCE((SELECT jsonb_agg(row_to_json(r)) FROM (
        SELECT id, name, date, time, guests, status, created_at
        FROM public.reservations ORDER BY created_at DESC LIMIT 5
      ) r), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_dashboard_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_admin_dashboard_stats() TO authenticated;

-- ---------------------------------------------------------------------------
-- 14) Media bucket: cap file size (50 MB, for video) and allowed MIME types
--     at the storage layer too, not only in the admin UI.
-- ---------------------------------------------------------------------------
UPDATE storage.buckets
SET file_size_limit = 52428800,
    allowed_mime_types = ARRAY[
      'image/jpeg','image/png','image/webp','image/gif','image/avif','image/svg+xml',
      'video/mp4','video/webm','video/quicktime',
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ]
WHERE id = 'media';
