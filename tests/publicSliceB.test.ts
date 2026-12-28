import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  createdAtTime,
  googleMapsEmbedUrl,
  googleMapsLink,
  mailtoHref,
  safeHttpUrl,
  supabaseImageSrcSet,
  telHref,
  validateReservation,
} from "../src/lib/publicFrontend.ts";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("telHref never double-prefixes +88", () => {
  assert.equal(telHref("01863-339695"), "tel:+8801863339695");
  assert.equal(telHref("+8801863339695"), "tel:+8801863339695");
  assert.equal(telHref("8801863339695"), "tel:+8801863339695");
  assert.equal(telHref(""), null);
  assert.equal(telHref("123"), null);
});

test("settings URLs are sanitized before rendering", () => {
  assert.equal(safeHttpUrl("javascript:alert(1)"), null);
  assert.equal(safeHttpUrl("data:text/html,x"), null);
  assert.equal(safeHttpUrl("https://facebook.com/bellyfull"), "https://facebook.com/bellyfull");
  assert.equal(mailtoHref("a@b.com"), "mailto:a@b.com");
  assert.equal(mailtoHref("not-an-email"), null);
  // Embed URL must not be used as a page link; address search instead.
  const embed = "https://www.google.com/maps/embed?pb=abc";
  assert.equal(googleMapsEmbedUrl(embed), embed);
  assert.ok(googleMapsLink(embed, "Rothkhola, Kishoreganj").includes("/maps/search/"));
  assert.equal(googleMapsEmbedUrl("https://evil.example/maps/embed"), null);
});

test("supabaseImageSrcSet builds render variants, ignores other hosts", () => {
  const url =
    "https://abc.supabase.co/storage/v1/object/public/menu/dish.jpg";
  const srcSet = supabaseImageSrcSet(url, [320, 640]);
  assert.ok(srcSet?.includes("/storage/v1/render/image/public/menu/dish.jpg?"));
  assert.ok(srcSet?.includes("width=320"));
  assert.ok(srcSet?.includes("640w"));
  assert.equal(supabaseImageSrcSet("https://example.com/dish.jpg"), undefined);
  assert.equal(supabaseImageSrcSet(null), undefined);
});

test("newest sort timestamp is NaN-safe", () => {
  assert.equal(createdAtTime({ created_at: "2026-12-28T00:00:00Z" }) > 0, true);
  assert.equal(createdAtTime({ created_at: null }), 0);
  assert.equal(createdAtTime({}), 0);
  assert.equal(createdAtTime({ created_at: "not-a-date" }), 0);
});

test("reservation validation: BD phone, Dhaka past time, exact guests", () => {
  const now = new Date("2026-12-28T10:00:00+06:00"); // 10:00 in Dhaka
  const base = {
    name: "Test User",
    phone: "01712345678",
    email: "test@example.com",
    date: "2026-12-29",
    time: "19:00",
    guests: "4",
  };
  assert.equal(validateReservation(base, now), null);
  assert.ok(validateReservation({ ...base, phone: "12345" }, now));
  assert.ok(validateReservation({ ...base, phone: "017123" }, now));
  assert.equal(validateReservation({ ...base, phone: "+8801712345678" }, now), null);
  assert.ok(validateReservation({ ...base, date: "2026-12-27" }, now));
  assert.ok(validateReservation({ ...base, date: "2026-12-28", time: "09:00" }, now));
  assert.equal(validateReservation({ ...base, date: "2026-12-28", time: "11:00" }, now), null);
  assert.ok(validateReservation({ ...base, guests: "10+" }, now));
  assert.ok(validateReservation({ ...base, guests: "0" }, now));
});

test("product page filters is_active and renders ingredients/allergens", () => {
  const src = read("src/pages/ProductDetails.tsx");
  assert.ok(src.includes(".eq('is_active', true)"));
  assert.ok(src.includes("item.ingredients"));
  assert.ok(src.includes("item.allergens"));
  assert.ok(src.includes("ErrorRetry"));
  assert.ok(src.includes("noindex"));
});

test("menu surfaces show error+retry, not empty state, on load failure", () => {
  for (const file of [
    "src/components/Menu.tsx",
    "src/pages/MenuPage.tsx",
    "src/components/PopularItems.tsx",
    "src/components/CategoryShowcase.tsx",
  ]) {
    const src = read(file);
    assert.ok(src.includes("isError"), file);
    assert.ok(src.includes("ErrorRetry"), file);
  }
});

test("no third-party QR service; local QR matrix embedded", () => {
  const src = read("src/components/AppDownloadModal.tsx");
  assert.equal(src.includes("api.qrserver.com/v1"), false);
  assert.ok(src.includes("QR_MATRIX"));
  assert.ok(src.includes("LocalQrCode"));
});

test("SW caches supabase storage images before NetworkOnly API rule", () => {
  const vite = read("vite.config.ts");
  const imageRule = vite.indexOf("supabase-image-cache");
  const apiRule = vite.indexOf('handler: "NetworkOnly"', imageRule);
  assert.ok(imageRule > 0 && apiRule > imageRule);
  assert.equal(vite.includes('return "vendor-validation"'), false);
  assert.equal(vite.includes('return "vendor-date"'), false);
});

test("robots lets crawlers see noindex; llms has no dead /product/ link", () => {
  const robots = read("public/robots.txt");
  assert.equal(robots.includes("Disallow:"), false);
  assert.ok(robots.includes("Sitemap: https://bellyfull.lovable.app/sitemap.xml"));
  const llms = read("public/llms.txt");
  assert.equal(llms.includes("](/product/)"), false);
  const sitemap = read("public/sitemap.xml");
  assert.equal(sitemap.includes("<lastmod>"), false);
  const gen = read("scripts/generate-sitemap.ts");
  assert.equal(gen.includes("lastmod: today"), false);
});
