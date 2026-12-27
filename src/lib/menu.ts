/**
 * Pure menu helpers. Data fetching lives in src/hooks/usePublicData.ts
 * (shared React Query cache) so homepage sections never refetch the
 * same categories/menu_items rows independently.
 */

/** "Main Course" -> "main-course"; tolerant of punctuation/spacing. */
export function slugifyCategory(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Resolve a ?category= deep-link value to a real category name.
 * Accepts the exact name, any casing, or the slug form, so links
 * shared as /menu?category=main-course and /menu?category=Main%20Course
 * both filter. Returns null for unknown categories (caller shows an
 * explicit empty state instead of silently showing the whole menu).
 */
export function resolveCategoryParam(
  param: string | null | undefined,
  categoryNames: string[],
): string | null {
  if (!param || !param.trim()) return null;
  const wanted = param.trim().toLowerCase();
  const wantedSlug = slugifyCategory(param);
  for (const name of categoryNames) {
    if (name.toLowerCase() === wanted) return name;
  }
  for (const name of categoryNames) {
    if (slugifyCategory(name) === wantedSlug && wantedSlug) return name;
  }
  return null;
}

/**
 * Items belonging to a resolved category ("All"/null = everything).
 * "Other" is the pseudo-category for items whose category is not in
 * the visible categories list, so it matches by exclusion.
 */
export function filterItemsByCategory<T extends { category: string }>(
  items: T[],
  category: string | null,
  knownCategoryNames: string[] = [],
): T[] {
  if (!category || category === "All") return items;
  if (category === "Other") {
    const known = new Set(knownCategoryNames);
    return items.filter((item) => !known.has(item.category));
  }
  return items.filter((item) => item.category === category);
}
