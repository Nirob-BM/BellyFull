-- Item 6: holiday closures.
-- Stored as site_settings key 'holiday_closures' -> {"dates":[{"date":"2026-12-31","label":"..."}]}
-- (no new table). This SQL (run manually in Lovable: More -> Database ->
-- Manage -> SQL editor) does two things:
--   1) lets visitors read that one settings key (public-read allowlist),
--      so the site can show "Closed today (holiday)";
--   2) makes the server-side is_restaurant_open() check honour holidays,
--      so orders are blocked on a holiday even if the UI is bypassed.
-- Safe to re-run. Until it runs, admin can still save holidays, but
-- visitors won't see them and checkout won't enforce them.

DROP POLICY IF EXISTS "Public settings are viewable by everyone" ON public.site_settings;
CREATE POLICY "Public settings are viewable by everyone"
ON public.site_settings
FOR SELECT
TO anon, authenticated
USING (key IN ('general', 'design', 'seo', 'delivery_settings', 'holiday_closures'));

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
  v_holidays jsonb;
  v_today_key text := to_char(v_now, 'YYYY-MM-DD');
  v_yesterday_key text := to_char(v_now - interval '1 day', 'YYYY-MM-DD');
BEGIN
  SELECT value -> 'dates' INTO v_holidays
  FROM public.site_settings WHERE key = 'holiday_closures' LIMIT 1;

  -- Today's window (skipped entirely on a holiday)
  IF v_holidays IS NULL OR NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(v_holidays) = 'array' THEN v_holidays ELSE '[]'::jsonb END
    ) AS d WHERE d ->> 'date' = v_today_key
  ) THEN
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
  END IF;

  -- Yesterday's window running past midnight (not if yesterday was a holiday)
  IF v_holidays IS NULL OR NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(v_holidays) = 'array' THEN v_holidays ELSE '[]'::jsonb END
    ) AS d WHERE d ->> 'date' = v_yesterday_key
  ) THEN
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
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.is_restaurant_open() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_restaurant_open() TO anon, authenticated;
