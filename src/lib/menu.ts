import { supabase } from "@/integrations/supabase/client";

// Shared menu fetch helpers (Phase 3 dedupe). Components with different
// column/filter needs keep their own queries.
export async function fetchPopularMenuItems(limit = 12) {
  return supabase
    .from("menu_items")
    .select("id, name, description, price, category, image_url, is_popular, is_spicy, is_veg")
    .eq("is_active", true)
    .eq("is_popular", true)
    .order("sort_order", { ascending: true })
    .limit(limit);
}

export async function fetchActiveMenuCategories() {
  return supabase.from("menu_items").select("category").eq("is_active", true);
}
