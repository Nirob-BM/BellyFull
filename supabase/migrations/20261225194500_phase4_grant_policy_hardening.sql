-- Phase 4: close grant/policy gaps behind Lovable security warnings.
-- RLS SELECT policies were already admin/own/approved-only; warnings came
-- from anon SELECT grants. Real gaps: anon/authenticated TRUNCATE (bypasses
-- RLS), and a duplicate reviews INSERT policy without is_approved=false
-- (permissive policies OR together, allowing self-approved reviews).
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE SELECT ON public.orders, public.reservations, public.profiles FROM anon;
DROP POLICY IF EXISTS "Anyone can create pending reviews" ON public.reviews;
DROP POLICY IF EXISTS "Anyone can create valid reviews" ON public.reviews;
CREATE POLICY "Anyone can create valid pending reviews" ON public.reviews
FOR INSERT TO anon, authenticated
WITH CHECK (
  is_approved = false
  AND rating BETWEEN 1 AND 5
  AND length(btrim(user_name)) BETWEEN 1 AND 100
  AND (comment IS NULL OR length(comment) <= 1000)
  AND EXISTS (SELECT 1 FROM public.menu_items m WHERE m.id = menu_item_id)
);
