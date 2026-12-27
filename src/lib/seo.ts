// Per-route SEO values (pure, unit-tested in tests/seo.test.ts).
// The static shell in index.html carries the homepage tags with
// data-rh="true" so react-helmet-async replaces them per route instead of
// duplicating them. Scrapers that do not run JS still see the homepage
// shell for every route — that is an SPA limit, not fixable client-side.

export const SEO_SITE_URL = "https://bellyfull.lovable.app";
export const SEO_DEFAULT_IMAGE = `${SEO_SITE_URL}/og-image.jpg`;
export const SEO_SITE_NAME = "Belly Full";

export interface SeoInput {
  title: string;
  description: string;
  /** Route path, e.g. "/menu" or "/blog/my-post". Omit for no canonical. */
  path?: string;
  /** Absolute image URL; defaults to the site og-image. */
  image?: string | null;
  type?: "website" | "article" | "product";
  /** Private/utility routes (/69, /auth, /checkout, /track-order). */
  noindex?: boolean;
  /** Explicit robots value, overrides noindex (e.g. "noindex,follow" for 404). */
  robots?: string;
  /** Override the og:title when it should differ from the <title>. */
  ogTitle?: string;
  ogDescription?: string;
}

export interface SeoMeta {
  title: string;
  description: string;
  canonical: string | null;
  robots: string | null;
  ogTitle: string;
  ogDescription: string;
  ogUrl: string | null;
  ogType: string;
  ogImage: string;
  twitterTitle: string;
  twitterDescription: string;
  twitterImage: string;
}

export function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${SEO_SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

export function buildSeoMeta(input: SeoInput): SeoMeta {
  const canonical = input.path ? absoluteUrl(input.path) : null;
  const ogTitle = input.ogTitle || input.title;
  const ogDescription = input.ogDescription || input.description;
  const ogImage = input.image ? absoluteUrl(input.image) : SEO_DEFAULT_IMAGE;
  return {
    title: input.title,
    description: input.description,
    canonical,
    robots: input.robots || (input.noindex ? "noindex,nofollow" : null),
    ogTitle,
    ogDescription,
    ogUrl: canonical,
    ogType: input.type || "website",
    ogImage,
    twitterTitle: ogTitle,
    twitterDescription: ogDescription,
    twitterImage: ogImage,
  };
}
