-- Admin soft-delete RPC (2026-12-28).
-- Live bug: admin Orders delete returned "Failed to delete order" three
-- times for a COD test order, while reject (order_status UPDATE) worked.
-- The direct deleted_at UPDATE path depends on table RLS/grants/triggers
-- and the UI hid the real error, so the exact blocker was invisible.
-- This SECURITY DEFINER RPC checks the admin role server-side and stamps
-- or clears deleted_at itself, removing that whole class of failure.
-- Run manually in Lovable: More -> Database -> Manage -> SQL editor.
-- Safe to re-run. Frontend falls back to the direct update until this runs.

-- Make sure the column exists even if the soft-delete SQL was skipped.
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.contact_submissions ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.reviews ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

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
  IF _table NOT IN ('orders', 'reservations', 'contact_submissions', 'reviews') THEN
    RAISE EXCEPTION 'invalid_table';
  END IF;
  EXECUTE format(
    'UPDATE public.%I SET deleted_at = CASE WHEN $1 THEN now() ELSE NULL END WHERE id = $2',
    _table
  ) USING _deleted, _id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_deleted_at(text, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_deleted_at(text, uuid, boolean) TO authenticated;

-- Belt and braces: explicit admin UPDATE/DELETE policies with WITH CHECK
-- on orders (the original policy had USING only), so the direct-update
-- fallback path also works for admins.
DROP POLICY IF EXISTS "Admins can update orders" ON public.orders;
CREATE POLICY "Admins can update orders" ON public.orders
  FOR UPDATE
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can delete orders" ON public.orders;
CREATE POLICY "Admins can delete orders" ON public.orders
  FOR DELETE
  USING (public.has_role(auth.uid(), 'admin'));

GRANT UPDATE, DELETE ON public.orders TO authenticated;
