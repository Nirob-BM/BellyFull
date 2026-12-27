import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { slugifyCategory, resolveCategoryParam, filterItemsByCategory } from "../src/lib/menu.ts";
import {
  FALLBACK_OPENING_HOURS,
  buildOpeningHoursSpecification,
  formatRange,
} from "../src/lib/openingHours.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------------------------------------------------------- category deep link
test("resolveCategoryParam accepts exact, cased and slug deep links", () => {
  const names = ["Biryani", "Main Course", "Beverages & Drinks"];
  assert.equal(resolveCategoryParam("Main Course", names), "Main Course");
  assert.equal(resolveCategoryParam("main course", names), "Main Course");
  assert.equal(resolveCategoryParam("main-course", names), "Main Course");
  assert.equal(resolveCategoryParam("beverages-drinks", names), "Beverages & Drinks");
  assert.equal(resolveCategoryParam("biryani", names), "Biryani");
});

test("resolveCategoryParam returns null for unknown/empty (explicit empty state)", () => {
  assert.equal(resolveCategoryParam("Pizza", ["Biryani"]), null);
  assert.equal(resolveCategoryParam("", ["Biryani"]), null);
  assert.equal(resolveCategoryParam(null, ["Biryani"]), null);
  assert.equal(slugifyCategory("  Main  Course! "), "main-course");
});

test("filterItemsByCategory filters only the resolved category", () => {
  const items = [
    { name: "A", category: "Biryani" },
    { name: "B", category: "Main Course" },
    { name: "C", category: "Biryani" },
  ];
  assert.deepEqual(filterItemsByCategory(items, "Biryani").map((i) => i.name), ["A", "C"]);
  assert.equal(filterItemsByCategory(items, "All").length, 3);
  assert.equal(filterItemsByCategory(items, null).length, 3);
  const withUnknown = [...items, { name: "D", category: "Chef Special" }];
  assert.deepEqual(
    filterItemsByCategory(withUnknown, "Other", ["Biryani", "Main Course"]).map((i) => i.name),
    ["D"],
  );
});

// ---------------------------------------------------------- opening hours
test("fallback hours match the footer: 12–10:30, Friday 2–10:30", () => {
  const byDay = new Map(FALLBACK_OPENING_HOURS.map((h) => [h.day_name, h]));
  assert.equal(formatRange(byDay.get("Saturday")!.open_time, byDay.get("Saturday")!.close_time),
    "12:00 PM – 10:30 PM");
  assert.equal(formatRange(byDay.get("Friday")!.open_time, byDay.get("Friday")!.close_time),
    "2:00 PM – 10:30 PM");
  assert.equal(FALLBACK_OPENING_HOURS.length, 7);
});

test("structured-data spec is built from the same rows as the footer", () => {
  const spec = buildOpeningHoursSpecification(FALLBACK_OPENING_HOURS);
  assert.equal(spec.length, 2);
  const regular = spec.find((s) => s.opens === "12:00")!;
  assert.equal(regular.closes, "22:30");
  assert.deepEqual(
    [...regular.dayOfWeek].sort(),
    ["Monday", "Saturday", "Sunday", "Thursday", "Tuesday", "Wednesday"],
  );
  const friday = spec.find((s) => s.opens === "14:00")!;
  assert.deepEqual(friday.dayOfWeek, ["Friday"]);
  assert.equal(friday.closes, "22:30");
});

test("spec builder skips closed days and normalizes AM/PM times", () => {
  const spec = buildOpeningHoursSpecification([
    { day_of_week: 1, day_name: "Monday", open_time: "12:00 PM", close_time: "10:30 PM", is_closed: false },
    { day_of_week: 2, day_name: "Tuesday", open_time: "12:00", close_time: "22:30", is_closed: true },
  ]);
  assert.deepEqual(spec, [
    { "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday"], opens: "12:00", closes: "22:30" },
  ]);
});

test("index.html carries no stale static opening hours", () => {
  const html = read("index.html");
  assert.equal(html.includes('"opens": "11:00"'), false);
  assert.equal(html.includes('"closes": "23:00"'), false);
  assert.ok(read("src/pages/Index.tsx").includes("buildOpeningHoursSpecification(hours)"));
});

// ---------------------------------------------------------- single sources
test("review count/rating come from one constant, not hardcoded copies", () => {
  for (const file of ["src/components/Hero.tsx", "src/components/Testimonials.tsx"]) {
    const src = read(file);
    assert.ok(src.includes("GOOGLE_REVIEW_COUNT"), file);
    assert.ok(src.includes("GOOGLE_RATING"), file);
    assert.equal(/\b222\b/.test(src), false, file);
    assert.equal(src.includes("4.0"), false, file);
  }
  assert.ok(read("src/lib/siteConfig.ts").includes("GOOGLE_REVIEW_COUNT = 222"));
});

test("homepage sections share one cached query per dataset", () => {
  assert.ok(read("src/components/CategoryShowcase.tsx").includes("useVisibleCategories"));
  assert.ok(read("src/components/CategoryShowcase.tsx").includes("useActiveMenuItems"));
  assert.ok(read("src/components/PopularItems.tsx").includes("useActiveMenuItems"));
  assert.ok(read("src/components/Menu.tsx").includes("useActiveMenuItems"));
  assert.ok(read("src/pages/MenuPage.tsx").includes("useActiveMenuItems"));
  for (const file of [
    "src/components/CategoryShowcase.tsx",
    "src/components/PopularItems.tsx",
    "src/components/Menu.tsx",
    "src/pages/MenuPage.tsx",
  ]) {
    assert.equal(read(file).includes('from("menu_items")'), false, file);
    assert.equal(read(file).includes(".channel("), false, file);
  }
});

test("blog home teasers and /blog read the same published-posts query", () => {
  assert.ok(read("src/components/BlogTeasers.tsx").includes("usePublishedBlogPosts"));
  assert.ok(read("src/pages/Blog.tsx").includes("usePublishedBlogPosts"));
  assert.ok(read("src/pages/Index.tsx").includes("<BlogTeasers />"));
});

test("opening status is one shared query + one realtime channel", () => {
  const hook = read("src/hooks/useOpeningStatus.tsx");
  assert.ok(hook.includes("publicQueryKeys.openingStatus"));
  assert.ok(hook.includes("useRealtimeInvalidation"));
  assert.equal(hook.includes("supabase.channel("), false);
  // Footer hours derive from the same query, no second fetch.
  const settings = read("src/hooks/useSiteSettings.tsx");
  assert.ok(settings.includes("useOpeningStatus()"));
  assert.equal(settings.includes('from("opening_hours")'), false);
});

// ---------------------------------------------------------- gold contrast
const hslToLuminance = (h: number, s: number, l: number) => {
  const sat = s / 100;
  const light = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(light, 1 - light);
  const f = (n: number) => light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(f(0)) + 0.7152 * lin(f(8)) + 0.0722 * lin(f(4));
};
const contrast = (a: [number, number, number], b: [number, number, number]) => {
  const [hi, lo] = [hslToLuminance(...a), hslToLuminance(...b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const token = (css: string, name: string, occurrence = 0): [number, number, number] => {
  const matches = [...css.matchAll(new RegExp(`--${name}:\\s*([\\d.]+) ([\\d.]+)% ([\\d.]+)%`, "g"))];
  const m = matches[occurrence];
  assert.ok(m, `--${name} #${occurrence}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
};

test("gold text tokens meet 4.5:1 on their backgrounds (light + dark)", () => {
  const css = read("src/index.css");
  const cream = token(css, "background");
  const card = token(css, "card");
  // Light mode gold text on cream/white
  assert.ok(contrast(token(css, "gold-text"), cream) >= 4.5);
  assert.ok(contrast(token(css, "gold-text"), card) >= 4.5);
  assert.ok(contrast(token(css, "gold-text-strong"), cream) >= 4.5);
  // Dark mode gold text (second declaration) on dark background
  const darkBg = token(css, "background", 1);
  assert.ok(contrast(token(css, "gold-text", 1), darkBg) >= 4.5);
  assert.ok(contrast(token(css, "gold-text-strong", 1), darkBg) >= 4.5);
  // Bright brand gold stays a fill / on-teal colour (5.5:1 on primary),
  // never body text on cream (~1.7:1) — gradient must not use it.
  assert.equal(css.includes("via-brand-gold-dark"), false);
});
