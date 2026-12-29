import fs from "node:fs";
import path from "node:path";
import { loadEnv, type Plugin } from "vite";

/**
 * Social scrapers (Facebook, WhatsApp, X, ...) do not run JavaScript, so the
 * per-route tags rendered by <Seo /> are invisible to them: every shared
 * /menu and /product/:id link previously previewed as the homepage.
 *
 * This build-time plugin clones the built index.html into
 * dist/menu/index.html and dist/product/<id>/index.html with that page's
 * title / description / Open Graph / Twitter tags baked in. The clone still
 * boots the same SPA bundle, so human visitors are unaffected.
 *
 * It must never break a publish: any failure (offline build, Supabase down)
 * is logged and the build continues with the homepage shell.
 */

const SITE_URL = "https://bellyfull.lovable.app";
const DEFAULT_IMAGE = `${SITE_URL}/og-image.jpg`;

function readEnvFile(file: string, into: Record<string, string>) {
  try {
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
      if (match && !into[match[1]]) into[match[1]] = match[2];
    }
  } catch {
    // Optional: other sources below may still provide the values.
  }
}

function supabaseConfig(root: string, mode: string) {
  // Vite does not populate process.env from .env, and the build cwd is not
  // guaranteed to be the project root (the first version of this plugin
  // silently skipped product pages on Lovable for exactly that reason).
  const env: Record<string, string> = { ...loadEnv(mode, root, "VITE_") };
  readEnvFile(path.join(root, ".env"), env);
  readEnvFile(path.resolve(".env"), env);
  let url = process.env.VITE_SUPABASE_URL || env.VITE_SUPABASE_URL || "";
  let anonKey =
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    "";
  if (!url || !anonKey) {
    // Last resort: the public fallbacks already committed in the sitemap
    // script, so product shells still generate if .env is unavailable.
    try {
      const sitemap = fs.readFileSync(
        path.join(root, "scripts", "generate-sitemap.ts"),
        "utf8",
      );
      url = url || sitemap.match(/SUPABASE_URL\s*=[^;]*?"(https:[^"]+)"/s)?.[1] || "";
      anonKey =
        anonKey ||
        sitemap.match(/SUPABASE_ANON_KEY\s*=[^;]*?"(eyJ[^"]+)"/s)?.[1] ||
        "";
    } catch {
      // Fall through with whatever we have; caller logs and skips products.
    }
  }
  return { url, anonKey };
}

type PageMeta = {
  title: string;
  description: string;
  path: string;
  type: string;
  image: string;
  imageAlt: string;
  price?: number;
};

const escapeAttr = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

function setMeta(html: string, attr: "name" | "property", key: string, value: string) {
  const tag = `<meta ${attr}="${key}" content="${escapeAttr(value)}" />`;
  const pattern = new RegExp(`<meta[^>]*${attr}="${key}"[^>]*>`);
  return pattern.test(html)
    ? html.replace(pattern, tag)
    : html.replace("</head>", `    ${tag}\n  </head>`);
}

function removeMeta(html: string, key: string) {
  return html.replace(new RegExp(`\\s*<meta[^>]*property="${key}"[^>]*>`), "");
}

function renderShell(template: string, meta: PageMeta) {
  const url = `${SITE_URL}${meta.path}`;
  let html = template.replace(
    /<title[^>]*>[\s\S]*?<\/title>/,
    `<title>${escapeAttr(meta.title)}</title>`,
  );
  html = html.replace(
    /<link[^>]*rel="canonical"[^>]*>/,
    `<link rel="canonical" href="${url}" />`,
  );
  html = setMeta(html, "name", "description", meta.description);
  html = setMeta(html, "property", "og:title", meta.title);
  html = setMeta(html, "property", "og:description", meta.description);
  html = setMeta(html, "property", "og:type", meta.type);
  html = setMeta(html, "property", "og:url", url);
  html = setMeta(html, "property", "og:image", meta.image);
  html = setMeta(html, "property", "og:image:alt", meta.imageAlt);
  html = setMeta(html, "name", "twitter:title", meta.title);
  html = setMeta(html, "name", "twitter:description", meta.description);
  html = setMeta(html, "name", "twitter:image", meta.image);
  html = setMeta(html, "name", "twitter:image:alt", meta.imageAlt);
  if (meta.image !== DEFAULT_IMAGE) {
    // The shell's 1920x1080 dimensions describe og-image.jpg only; claiming
    // them for a dish photo would mislead scrapers about its size.
    html = removeMeta(html, "og:image:width");
    html = removeMeta(html, "og:image:height");
  }
  if (meta.price && meta.price > 0) {
    html = setMeta(html, "property", "product:price:amount", String(meta.price));
    html = setMeta(html, "property", "product:price:currency", "BDT");
  }
  return html;
}

async function fetchProducts(root: string, mode: string): Promise<PageMeta[]> {
  const { url, anonKey } = supabaseConfig(root, mode);
  if (!url || !anonKey) throw new Error("Supabase env vars not found");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const query =
      "select=id,name,description,category,image_url,price,is_active,deleted_at&is_active=eq.true&limit=1000";
    const res = await fetch(`${url}/rest/v1/menu_items?${query}`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`menu_items fetch failed: ${res.status}`);
    const rows = (await res.json()) as Array<Record<string, unknown>>;
    return rows
      .filter(
        (row) =>
          !row.deleted_at &&
          typeof row.id === "string" &&
          /^[0-9a-f-]{36}$/i.test(row.id) &&
          typeof row.name === "string" &&
          row.name.trim(),
      )
      .map((row) => {
        const name = String(row.name).trim();
        const rawDescription =
          typeof row.description === "string" ? row.description.trim() : "";
        const category = typeof row.category === "string" ? row.category : "";
        const description =
          rawDescription.length >= 50
            ? rawDescription.slice(0, 155)
            : `${name}${category ? ` (${category})` : ""} at Belly Full Restaurant, Kishoreganj. Order online for takeaway or home delivery.`;
        const rawImage = typeof row.image_url === "string" ? row.image_url.trim() : "";
        const image = rawImage.startsWith("https://")
          ? rawImage
          : rawImage.startsWith("/")
            ? `${SITE_URL}${rawImage}`
            : DEFAULT_IMAGE;
        return {
          title: `${name} — Belly Full Restaurant, Kishoreganj`,
          description,
          path: `/product/${row.id}`,
          type: "product",
          image,
          imageAlt: name,
          price: typeof row.price === "number" ? row.price : undefined,
        };
      });
  } finally {
    clearTimeout(timer);
  }
}

export function ogPrerender(): Plugin {
  let outDir = "dist";
  let root = process.cwd();
  let mode = "production";
  return {
    name: "og-prerender",
    apply: "build",
    enforce: "post",
    configResolved(config) {
      outDir = path.isAbsolute(config.build.outDir)
        ? config.build.outDir
        : path.join(config.root, config.build.outDir);
      root = config.root;
      mode = config.mode;
    },
    async closeBundle() {
      try {
        const template = fs.readFileSync(path.join(outDir, "index.html"), "utf8");
        const pages: PageMeta[] = [
          {
            title: "Menu — Belly Full Restaurant, Kishoreganj",
            description:
              "Explore the full Belly Full menu in Kishoreganj — biryani, Chinese, Thai, pizza, burgers, set menus and more. Order online for takeaway or home delivery.",
            path: "/menu",
            type: "website",
            image: DEFAULT_IMAGE,
            imageAlt: "Belly Full Restaurant, Kishoreganj",
          },
        ];
        try {
          pages.push(...(await fetchProducts(root, mode)));
        } catch (error) {
          console.warn("[og-prerender] product pages skipped:", error);
        }
        for (const page of pages) {
          const dir = path.join(outDir, page.path);
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(path.join(dir, "index.html"), renderShell(template, page));
        }
        console.log(`[og-prerender] wrote ${pages.length} OG shells (menu + products)`);
      } catch (error) {
        console.warn("[og-prerender] skipped:", error);
      }
    },
  };
}
