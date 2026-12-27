import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { absoluteUrl, buildSeoMeta, SEO_DEFAULT_IMAGE } from "../src/lib/seo.ts";

test("public route gets canonical + matching OG/Twitter", () => {
  const meta = buildSeoMeta({ title: "Menu — Belly Full", description: "Dishes", path: "/menu" });
  assert.equal(meta.canonical, "https://bellyfull.lovable.app/menu");
  assert.equal(meta.ogUrl, meta.canonical);
  assert.equal(meta.ogTitle, "Menu — Belly Full");
  assert.equal(meta.twitterTitle, meta.ogTitle);
  assert.equal(meta.ogImage, SEO_DEFAULT_IMAGE);
  assert.equal(meta.robots, null);
});

test("private routes are noindex (admin, auth, checkout, track-order)", () => {
  for (const path of ["/69", "/auth", "/checkout", "/track-order"]) {
    const meta = buildSeoMeta({ title: "x", description: "y", path, noindex: true });
    assert.equal(meta.robots, "noindex,nofollow", path);
  }
  const notFound = buildSeoMeta({
    title: "x", description: "y", path: "/404", robots: "noindex,follow",
  });
  assert.equal(notFound.robots, "noindex,follow");
});

test("og overrides and relative images resolve absolutely", () => {
  const meta = buildSeoMeta({
    title: "Post — Belly Full Blog",
    description: "d",
    path: "/blog/hello",
    ogTitle: "Post",
    image: "/og-image.jpg",
    type: "article",
  });
  assert.equal(meta.ogTitle, "Post");
  assert.equal(meta.ogType, "article");
  assert.equal(meta.ogImage, "https://bellyfull.lovable.app/og-image.jpg");
  assert.equal(absoluteUrl("https://cdn.example.com/a.jpg"), "https://cdn.example.com/a.jpg");
});

test("robots.txt disallows private routes for every agent", () => {
  const robots = readFileSync(new URL("../public/robots.txt", import.meta.url), "utf8");
  const blocks = robots.split(/\n\n+/).filter((b) => b.startsWith("User-agent:"));
  assert.ok(blocks.length >= 5);
  for (const block of blocks) {
    for (const path of ["/69", "/auth", "/checkout", "/track-order"]) {
      assert.ok(block.includes(`Disallow: ${path}`), `${block.split("\n")[0]} missing ${path}`);
    }
  }
  assert.ok(robots.includes("Sitemap: https://bellyfull.lovable.app/sitemap.xml"));
});

test("sitemap generator keeps blog/events, never private routes", () => {
  const gen = readFileSync(new URL("../scripts/generate-sitemap.ts", import.meta.url), "utf8");
  assert.ok(gen.includes('{ path: "/blog"'));
  assert.ok(gen.includes('{ path: "/events"'));
  assert.ok(gen.includes('"/track-order"')); // in PRIVATE_PREFIXES
  assert.ok(!gen.includes('{ path: "/track-order"'));
  assert.ok(!gen.includes('{ path: "/69"'));
});

test("index.html shell: no false card claim, no unverified geo, local og image", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.ok(!/credit card|debit card/i.test(html));
  assert.ok(!html.includes('"geo"'));
  assert.ok(!html.includes("gpt-engineer-file-uploads"));
  assert.ok(html.includes("https://bellyfull.lovable.app/og-image.jpg"));
  // Shell tags Helmet replaces per route must be marked, else duplicates.
  assert.ok(html.includes('<title data-rh="true">'));
  assert.ok(html.includes('rel="canonical" href="https://bellyfull.lovable.app/" data-rh="true"'));
});
