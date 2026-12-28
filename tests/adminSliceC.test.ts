import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  validateImageUpload, sniffMediaKind, isSvgUpload,
} from "../src/pages/admin/uploadGuard.ts";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const file = (bytes: number[], name: string, type: string) =>
  new File([new Uint8Array(bytes)], name, { type });

test("upload guard: real raster passes, renamed script/SVG rejected", async () => {
  const png = file([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2], "dish.png", "image/png");
  assert.deepEqual(await validateImageUpload(png, 5_000_000), { ext: "png" });
  // HTML renamed to .png with a lying MIME type: magic bytes catch it.
  const fake = file([...Buffer.from("<script>alert(1)")], "dish.png", "image/png");
  assert.match((await validateImageUpload(fake, 5_000_000) as { error: string }).error, /not a real/);
  const svg = file([...Buffer.from("<svg onload=alert(1)>")], "icon.svg", "image/svg+xml");
  assert.equal(isSvgUpload(svg), true);
  assert.match((await validateImageUpload(svg, 5_000_000) as { error: string }).error, /SVG is not allowed/);
  // Extension is sniffed, not taken from the name.
  const jpgNamedPng = file([0xff, 0xd8, 0xff, 0xe0, 1], "x.png", "image/png");
  assert.deepEqual(await validateImageUpload(jpgNamedPng, 5_000_000), { ext: "jpg" });
});

test("media sniff: pdf/docx-zip/webm recognised, junk is not", async () => {
  assert.equal(await sniffMediaKind(file([...Buffer.from("%PDF-1.7")], "a.pdf", "application/pdf")), "application/pdf");
  assert.equal(await sniffMediaKind(file([0x50, 0x4b, 0x03, 0x04, 9], "a.docx", "x")), "application/zip");
  assert.equal(await sniffMediaKind(file([0x1a, 0x45, 0xdf, 0xa3, 9], "a.webm", "x")), "video/webm");
  assert.equal(await sniffMediaKind(file([...Buffer.from("hello world!")], "a.mp4", "video/mp4")), null);
});

test("auth: password min 10 everywhere, trim, cooldown, safe next", () => {
  const auth = src("src/pages/Auth.tsx");
  assert.match(auth, /ADMIN_PASSWORD_MIN = 10/);
  assert.doesNotMatch(auth, /min\(6|at least 8|min 8/);
  assert.match(auth, /trim\(\)\.toLowerCase\(\)/);
  assert.match(auth, /setResetCooldown\(60\)/);
  assert.match(auth, /\/\^\\\/69/); // next restricted to admin area
});

test("orders export: trimmed, BOM, confirm, deleted view, PDF revenue", () => {
  const orders = src("src/pages/admin/Orders.tsx");
  assert.match(orders, /\\uFEFF/); // CSV BOM for Bangla in Excel
  assert.doesNotMatch(orders, /exportOrdersToJSON/);
  assert.match(orders, /pendingExport/); // confirm before download
  assert.match(orders, /showDeleted \? "deleted" : "active"/);
  assert.match(orders, /status !== "pending" && r\.status !== "rejected"/);
  assert.match(orders, /total_bdt: Number\(o\.total_amount\)/); // numeric, not ৳-prefixed
});

test("admin mutations check affected rows (no 0-row fake success)", () => {
  for (const page of ["Orders", "Reservations", "Coupons", "MenuManager", "Categories",
    "BlogPosts", "Contacts", "Events", "Reviews", "Media", "Settings", "OpeningHours"]) {
    const body = src(`src/pages/admin/${page}.tsx`);
    assert.match(body, /\.select\('(id|key)'\)|\.select\("(id|key)"\)/, page);
    assert.match(body, /length === 0|written === 0|length !== hours/, page);
  }
});

test("coupon edit preserves used_count; category reorder sequential", () => {
  const coupons = src("src/pages/admin/Coupons.tsx");
  assert.match(coupons, /startEdit/);
  assert.match(coupons, /\.update\(result\.payload\)/); // payload has no used_count/is_active
  const categories = src("src/pages/admin/Categories.tsx");
  assert.match(categories, /for \(let index = 0; index < ordered\.length/);
  assert.doesNotMatch(categories, /Promise\.all\(\s*ordered\.map/);
});

test("dashboard next reservation is future-only incl. tomorrow", () => {
  const dash = src("src/pages/admin/Dashboard.tsx");
  assert.match(dash, /\.gte\("date", todayKey\)/);
  assert.match(dash, /r\.date > todayKey \|\| String\(r\.time\)/);
});

test("CI: permissions, concurrency, lint, audit", () => {
  const ci = src(".github/workflows/ci.yml");
  assert.match(ci, /permissions:\s*\n\s*contents: read/);
  assert.match(ci, /concurrency:/);
  assert.match(ci, /npm run lint/);
  assert.match(ci, /npm audit --omit=dev --audit-level=high/);
});
