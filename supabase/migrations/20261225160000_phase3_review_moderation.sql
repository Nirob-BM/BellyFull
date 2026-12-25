-- Phase 3 (22): review moderation. Existing reviews stay visible.
ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS is_approved boolean NOT NULL DEFAULT true;
-- New reviews start pending:
ALTER TABLE public.reviews ALTER COLUMN is_approved SET DEFAULT false;
-- Public can only read approved; admins keep full access via existing policy.
DROP POLICY IF EXISTS "Reviews are viewable by everyone" ON public.reviews;
CREATE POLICY "Approved reviews are viewable by everyone"
  ON public.reviews FOR SELECT USING (is_approved = true);
-- Anyone may submit, but cannot self-approve:
DROP POLICY IF EXISTS "Anyone can create reviews" ON public.reviews;
CREATE POLICY "Anyone can create pending reviews"
  ON public.reviews FOR INSERT WITH CHECK (is_approved = false);
