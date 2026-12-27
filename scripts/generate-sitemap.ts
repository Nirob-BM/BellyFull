// Runs before `vite dev` and `vite build` (predev/prebuild hooks); writes public/sitemap.xml.

import { writeFileSync } from "fs";
import { resolve } from "path";
import { createClient } from "@supabase/supabase-js";

const BASE_URL = (process.env.VITE_SITE_URL || "https://bellyfull.lovable.app").replace(/\/$/, "");

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;

interface SitemapEntry {
  path: string;
  lastmod?: string;
  changefreq?:
    | "always"
    | "hourly"
    | "daily"
    | "weekly"
    | "monthly"
    | "yearly"
    | "never";
  priority?: string;
}

const today = new Date().toISOString().split("T")[0];

// Private/utility routes are noindex and must never appear in the sitemap:
// /69 (admin), /auth, /checkout, /track-order. Public indexable routes are
// /, /menu, /blog (+posts), /events and /product/:id only. There is no
// per-event detail route, so /events itself is the events entry.
const PRIVATE_PREFIXES = ["/69", "/auth", "/checkout", "/track-order"];

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const staticEntries: SitemapEntry[] = [
  { path: "/", changefreq: "weekly", priority: "1.0", lastmod: today },
  { path: "/menu", changefreq: "weekly", priority: "0.9", lastmod: today },
  { path: "/blog", changefreq: "weekly", priority: "0.7", lastmod: today },
  { path: "/events", changefreq: "weekly", priority: "0.7", lastmod: today },
];

async function getDynamicEntries(): Promise<SitemapEntry[]> {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.warn("[sitemap] VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY not set; static entries only.");
    return [];
  }
  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
  // Each source fails independently: a menu query error must not drop the
  // blog entries (and vice versa), and neither may fail the build.
  const [productEntries, blogEntries] = await Promise.all([
    (async (): Promise<SitemapEntry[]> => {
      try {
        const { data, error } = await supabase
          .from("menu_items")
          .select("id, updated_at")
          .eq("is_active", true);
        if (error) throw error;
        return (data || []).map((row: { id: string; updated_at: string | null }) => ({
          path: `/product/${encodeURIComponent(row.id)}`,
          lastmod: row.updated_at ? row.updated_at.split("T")[0] : today,
          changefreq: "monthly" as const,
          priority: "0.7",
        }));
      } catch (err) {
        console.warn("[sitemap] menu_items fetch failed; products omitted:", err);
        return [];
      }
    })(),
    (async (): Promise<SitemapEntry[]> => {
      try {
        const { data, error } = await supabase
          .from("blog_posts")
          .select("slug, updated_at")
          .eq("is_published", true);
        if (error) throw error;
        return (data || [])
          .filter((row: { slug: string }) => row.slug)
          .map((row: { slug: string; updated_at: string | null }) => ({
            path: `/blog/${encodeURIComponent(row.slug)}`,
            lastmod: row.updated_at ? row.updated_at.split("T")[0] : today,
            changefreq: "monthly" as const,
            priority: "0.6",
          }));
      } catch (err) {
        console.warn("[sitemap] blog_posts fetch failed; posts omitted:", err);
        return [];
      }
    })(),
  ]);
  return [...productEntries, ...blogEntries];
}

function generateSitemap(entries: SitemapEntry[]) {
  const urls = entries.map((e) =>
    [
      `  <url>`,
      `    <loc>${xmlEscape(`${BASE_URL}${e.path}`)}</loc>`,
      e.lastmod ? `    <lastmod>${e.lastmod}</lastmod>` : null,
      e.changefreq ? `    <changefreq>${e.changefreq}</changefreq>` : null,
      e.priority ? `    <priority>${e.priority}</priority>` : null,
      `  </url>`,
    ]
      .filter(Boolean)
      .join("\n"),
  );

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
    ...urls,
    `</urlset>`,
  ].join("\n");
}

(async () => {
  const dynamic = await getDynamicEntries();
  const seen = new Set<string>();
  const entries = [...staticEntries, ...dynamic].filter((e) => {
    if (PRIVATE_PREFIXES.some((prefix) => e.path === prefix || e.path.startsWith(`${prefix}/`))) return false;
    if (seen.has(e.path)) return false;
    seen.add(e.path);
    return true;
  });
  writeFileSync(resolve("public/sitemap.xml"), generateSitemap(entries));
  console.log(`sitemap.xml written (${entries.length} entries)`);
})();
