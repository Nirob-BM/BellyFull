-- Phase B: atomic category rename.
-- menu_items.category stores the category NAME (not an id), so renaming a
-- category without moving its items orphans them. This RPC updates the
-- category row and every matching menu item in one transaction.
-- Run this in Lovable: More -> Database -> Manage -> SQL editor.
-- Until it is run, the admin UI falls back to a sequential update with rollback.

CREATE OR REPLACE FUNCTION public.rename_category(
  _category_id uuid,
  _new_name text,
  _new_slug text,
  _description text,
  _icon_url text,
  _is_visible boolean
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_name text;
  v_moved integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF _new_name IS NULL OR btrim(_new_name) = '' THEN
    RAISE EXCEPTION 'category name is required';
  END IF;

  SELECT name INTO v_old_name
  FROM public.categories
  WHERE id = _category_id
  FOR UPDATE;

  IF v_old_name IS NULL THEN
    RAISE EXCEPTION 'category not found';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.categories
    WHERE id <> _category_id AND lower(name) = lower(btrim(_new_name))
  ) THEN
    RAISE EXCEPTION 'a category with this name already exists';
  END IF;

  UPDATE public.categories
  SET name = btrim(_new_name),
      slug = _new_slug,
      description = _description,
      icon_url = _icon_url,
      is_visible = _is_visible
  WHERE id = _category_id;

  IF v_old_name <> btrim(_new_name) THEN
    UPDATE public.menu_items
    SET category = btrim(_new_name)
    WHERE category = v_old_name;
    GET DIAGNOSTICS v_moved = ROW_COUNT;
  END IF;

  RETURN v_moved;
END;
$$;

REVOKE ALL ON FUNCTION public.rename_category(uuid, text, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rename_category(uuid, text, text, text, text, boolean) TO authenticated;
