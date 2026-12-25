/**
 * Sanitizes an image URL stored in the database.
 *
 * Legacy seeded rows store Vite source paths (e.g. "/src/assets/dish-biryani.jpg")
 * which don't resolve at runtime — the public menu masked this with bundled
 * fallback photos while the admin showed broken thumbnails. Treat those as
 * missing so callers can fall back (public: bundled photo; admin: branded
 * placeholder that signals the photo needs re-uploading).
 *
 * Also rejects dangerous/non-image schemes (javascript:, data:text/html, ...)
 * that could be pasted into the admin "paste URL" field. Allowed: http(s),
 * root-relative paths (except /src/), protocol-relative, data:image/* and
 * blob: (local previews). Bare relative paths are kept as-is; the img
 * onError fallback covers ones that don't resolve.
 */
export function sanitizeImageUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/src/") || trimmed === "/src") return null;
  if (/^data:image\//i.test(trimmed)) return trimmed;
  if (/^blob:/i.test(trimmed)) return trimmed;
  // Any other explicit scheme must be http/https.
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(trimmed);
  if (scheme && !/^https?$/i.test(scheme[1])) return null;
  return trimmed;
}

/** First usable image URL from candidates (e.g. image_url, then gallery). */
export function firstUsableImageUrl(
  candidates: (string | null | undefined)[] | null | undefined,
): string | null {
  if (!candidates) return null;
  for (const candidate of candidates) {
    const usable = sanitizeImageUrl(candidate);
    if (usable) return usable;
  }
  return null;
}

/** Resolve to a usable src, preferring the DB url, otherwise the fallback. */
export function resolveImageUrl(
  url: string | null | undefined,
  fallback: string
): string {
  return sanitizeImageUrl(url) ?? fallback;
}
