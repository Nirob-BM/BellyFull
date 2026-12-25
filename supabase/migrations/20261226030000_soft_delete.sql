-- Item 5: soft-delete for orders / reservations / contact_submissions / reviews.
-- Run manually in Lovable: More -> Database -> Manage -> SQL editor.
-- Safe to re-run (IF NOT EXISTS / CREATE OR REPLACE / DROP POLICY IF EXISTS).
-- Until this runs, the admin UI falls back to hard delete with a warning toast
-- and lists keep working without the deleted_at filter.

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.contact_submissions ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.reviews ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE INDEX IF NOT EXISTS orders_active_created_idx
  ON public.orders (created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS reservations_active_date_idx
  ON public.reservations (date) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS contact_submissions_active_created_idx
  ON public.contact_submissions (created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS reviews_active_created_idx
  ON public.reviews (created_at DESC) WHERE deleted_at IS NULL;

-- Public must never see a soft-deleted review (admins keep full access via
-- their existing manage policy, which is what makes restore possible).
DROP POLICY IF EXISTS "Approved reviews are viewable by everyone" ON public.reviews;
CREATE POLICY "Approved reviews are viewable by everyone"
  ON public.reviews FOR SELECT
  USING (is_approved = true AND deleted_at IS NULL);

-- Dashboard aggregates exclude soft-deleted rows everywhere.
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
    'total_orders', (SELECT count(*) FROM public.orders WHERE deleted_at IS NULL),
    'pending_orders', (SELECT count(*) FROM public.orders WHERE order_status = 'pending' AND deleted_at IS NULL),
    'total_reservations', (SELECT count(*) FROM public.reservations WHERE deleted_at IS NULL),
    'active_menu_items', (SELECT count(*) FROM public.menu_items WHERE is_active = true),
    'unread_messages', (SELECT count(*) FROM public.contact_submissions WHERE is_read = false AND deleted_at IS NULL),
    'published_posts', (SELECT count(*) FROM public.blog_posts WHERE is_published = true),
    'active_events', (SELECT count(*) FROM public.events WHERE is_active = true),
    'revenue_today', COALESCE((SELECT sum(total_amount) FROM public.orders
      WHERE order_status <> 'rejected' AND deleted_at IS NULL
        AND (created_at AT TIME ZONE 'Asia/Dhaka')::date = v_today), 0),
    'revenue_7d', COALESCE((SELECT sum(total_amount) FROM public.orders
      WHERE order_status <> 'rejected' AND deleted_at IS NULL
        AND (created_at AT TIME ZONE 'Asia/Dhaka')::date > v_today - 7
        AND (created_at AT TIME ZONE 'Asia/Dhaka')::date <= v_today), 0),
    'revenue_30d', COALESCE((SELECT sum(total_amount) FROM public.orders
      WHERE order_status <> 'rejected' AND deleted_at IS NULL
        AND (created_at AT TIME ZONE 'Asia/Dhaka')::date > v_today - 30
        AND (created_at AT TIME ZONE 'Asia/Dhaka')::date <= v_today), 0),
    'daily', COALESCE((SELECT jsonb_agg(row_to_json(d) ORDER BY d.day) FROM (
        SELECT to_char(day, 'YYYY-MM-DD') AS day,
          COALESCE((SELECT sum(o.total_amount) FROM public.orders o
            WHERE o.order_status <> 'rejected' AND o.deleted_at IS NULL
              AND (o.created_at AT TIME ZONE 'Asia/Dhaka')::date = day), 0) AS sales,
          (SELECT count(*) FROM public.reservations r
            WHERE r.date = day AND r.deleted_at IS NULL) AS reservations
        FROM generate_series(v_today - 6, v_today, interval '1 day') AS day
      ) d), '[]'::jsonb),
    'status_counts', COALESCE((SELECT jsonb_object_agg(order_status, c) FROM (
        SELECT order_status, count(*) AS c FROM public.orders
        WHERE deleted_at IS NULL GROUP BY order_status
      ) s), '{}'::jsonb),
    'best_dishes', COALESCE((SELECT jsonb_agg(row_to_json(b)) FROM (
        SELECT item->>'name' AS name,
               sum(COALESCE((item->>'quantity')::numeric, 0)) AS quantity
        FROM public.orders o,
             LATERAL jsonb_array_elements(
               CASE WHEN jsonb_typeof(o.product_details) = 'array'
                    THEN o.product_details ELSE '[]'::jsonb END) AS item
        WHERE o.order_status <> 'rejected' AND o.deleted_at IS NULL
          AND item->>'name' IS NOT NULL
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
        FROM public.reservations WHERE deleted_at IS NULL
        ORDER BY created_at DESC LIMIT 5
      ) r), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_dashboard_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_admin_dashboard_stats() TO authenticated;
