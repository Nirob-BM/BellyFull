/**
 * URL slug from a display name/title (blog posts, categories).
 * ASCII letters/digits only, runs of anything else become one hyphen,
 * no leading/trailing hyphen. A name with no ASCII letters/digits
 * (e.g. Bangla-only) yields "" — callers must handle that.
 */
export function generateSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
