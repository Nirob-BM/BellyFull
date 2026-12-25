DROP POLICY IF EXISTS "Categories are viewable by everyone" ON public.categories;
CREATE POLICY "Visible categories and admins are viewable"
  ON public.categories
  FOR SELECT
  TO anon, authenticated
  USING (is_visible = true OR public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Menu items are viewable by everyone" ON public.menu_items;
CREATE POLICY "Active menu items and admins are viewable"
  ON public.menu_items
  FOR SELECT
  TO anon, authenticated
  USING (is_active = true OR public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE OR REPLACE FUNCTION public.set_submission_created_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  NEW.created_at := now();
  RETURN NEW;
END;
$function$;

CREATE TRIGGER set_reservations_created_at
  BEFORE INSERT ON public.reservations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_submission_created_at();

CREATE TRIGGER set_contact_submissions_created_at
  BEFORE INSERT ON public.contact_submissions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_submission_created_at();