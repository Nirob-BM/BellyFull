import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Guards the forced-update wiring: with registerType "autoUpdate" the
// generated SW calls skipWaiting()+clientsClaim(), the new worker never
// enters "waiting", and PWAUpdatePrompt's blocking banner can never show.
// These assertions fail if that regresses.
const viteConfig = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
const registerSW = readFileSync(new URL("../src/pwa/registerSW.ts", import.meta.url), "utf8");

test("SW waits for the user: prompt mode, no auto skipWaiting/clientsClaim", () => {
  assert.ok(viteConfig.includes('registerType: "prompt"'));
  assert.ok(!viteConfig.includes('registerType: "autoUpdate"'));
  assert.ok(viteConfig.includes("skipWaiting: false"));
  assert.ok(viteConfig.includes("clientsClaim: false"));
});

test("waiting event blocks, update click activates + reloads, first install free", () => {
  assert.ok(registerSW.includes('wb.addEventListener("waiting", showPrompt)'));
  assert.ok(registerSW.includes("wb.messageSkipWaiting()"));
  assert.ok(registerSW.includes("window.location.reload()"));
  assert.ok(registerSW.includes("shouldBlockForUpdate(!!navigator.serviceWorker.controller)"));
});

test("sitemap/robots/manifest are never answered with the SPA shell", () => {
  assert.ok(viteConfig.includes("navigateFallbackDenylist"));
  for (const file of ["sitemap", "robots", "manifest", "llms"]) {
    assert.ok(viteConfig.includes(file), file);
  }
  assert.ok(viteConfig.includes('handler: "NetworkOnly"'));
});

test("precache excludes admin/export chunks; heavy deps are named lazy chunks", () => {
  assert.ok(viteConfig.includes("globIgnores"));
  for (const chunk of ["Dashboard", "Orders", "jspdf", "html2canvas"]) {
    assert.ok(viteConfig.includes(chunk), chunk);
  }
  // Manual-chunking lazy-only deps makes them eager (modulepreload);
  // they must stay natural dynamic-import chunks.
  assert.ok(!viteConfig.includes('return "vendor-pdf"'));
  assert.ok(!viteConfig.includes('return "vendor-charts"'));
});

test("jspdf/recharts are dynamic", () => {
  const exportOrders = readFileSync(
    new URL("../src/lib/exportOrders.ts", import.meta.url), "utf8",
  );
  assert.ok(exportOrders.includes("import('jspdf')"));
  assert.ok(!exportOrders.includes("from 'jspdf'"));
  const dashboard = readFileSync(
    new URL("../src/pages/admin/Dashboard.tsx", import.meta.url), "utf8",
  );
  assert.ok(!dashboard.includes('from "recharts"'));
  assert.ok(dashboard.includes('import("./DashboardCharts")'));
  // React Query stays: chunk A uses it as the shared public-data cache.
});
