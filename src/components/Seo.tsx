import type { ReactNode } from "react";
import { Helmet } from "react-helmet-async";
import { buildSeoMeta, SEO_SITE_NAME, type SeoInput } from "@/lib/seo";

/**
 * Single per-route meta/OG/Twitter block. Every route renders this (plus
 * optional extra children such as JSON-LD or preloads) instead of hand-
 * writing Helmet tags, so title/description/canonical/og/twitter can
 * never drift apart or duplicate the static shell tags.
 */
const Seo = ({ children, ...input }: SeoInput & { children?: ReactNode }) => {
  const meta = buildSeoMeta(input);
  return (
    <Helmet>
      <title>{meta.title}</title>
      <meta name="description" content={meta.description} />
      {meta.robots && <meta name="robots" content={meta.robots} />}
      {meta.canonical && <link rel="canonical" href={meta.canonical} />}
      <meta property="og:type" content={meta.ogType} />
      <meta property="og:site_name" content={SEO_SITE_NAME} />
      <meta property="og:locale" content="en_BD" />
      <meta property="og:title" content={meta.ogTitle} />
      <meta property="og:description" content={meta.ogDescription} />
      {meta.ogUrl && <meta property="og:url" content={meta.ogUrl} />}
      <meta property="og:image" content={meta.ogImage} /> <meta property="og:image:alt" content={meta.ogTitle} />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={meta.twitterTitle} />
      <meta name="twitter:description" content={meta.twitterDescription} />
      <meta name="twitter:image" content={meta.twitterImage} /> <meta name="twitter:image:alt" content={meta.twitterTitle} />
      {children}
    </Helmet>
  );
};

export default Seo;
