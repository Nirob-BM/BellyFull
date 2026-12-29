import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { VitePWA } from "vite-plugin-pwa";
import { imagetools } from "vite-imagetools";import { ogPrerender } from "./scripts/og-prerender";


// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [
    react(),
    imagetools(), ogPrerender(),
    mode === "development" && componentTagger(),

    VitePWA({
      // "prompt", not "autoUpdate": autoUpdate injects skipWaiting() +
      // clientsClaim() into the SW, so a new worker activates instantly and
      // the "waiting" event PWAUpdatePrompt blocks on never fires (the
      // forced-update overlay was dead). With prompt mode the new worker
      // waits; registerSW.ts shows the blocking banner and only the user's
      // Update tap calls messageSkipWaiting() + reload. First install has
      // no controller, so new visitors are never blocked.
      registerType: "prompt",
      injectRegister: null,
      filename: "sw.js",
      devOptions: { enabled: false },
      // Only tiny shell assets are precached by name. The 512px maskable
      // icon (~206 KB) and og-image (~138 KB) are fetched by the browser /
      // scrapers when needed; precaching them taxed every visitor.
      includeAssets: ["favicon.ico", "offline.html"],
      manifest: false,
      workbox: {
        skipWaiting: false,
        clientsClaim: false,
        navigateFallback: "/index.html",
        // Real files must never be answered with the SPA shell: a crawler
        // or browser asking for sitemap/robots/manifest gets the file.
        navigateFallbackDenylist: [
          /^\/~oauth/,
          /^\/(sitemap\.xml|robots\.txt|manifest\.webmanifest|llms\.txt|sw\.js|offline\.html)$/,
        ],
        cleanupOutdatedCaches: true,
        // Precache the public shell + customer routes only. Admin pages,
        // the PDF/chart vendor chunks and other staff-only code are NOT
        // downloaded by every visitor; they runtime-cache (below) on the
        // rare device that actually opens /69.
        globPatterns: ["**/*.{js,css,html}"],
        globIgnores: [
          "**/assets/{Admin,Auth,Dashboard,DashboardCharts,MenuManager,Categories,Reservations,Orders,Customers,Contacts,OpeningHours,BlogPosts,Events,Media,Settings,SeoHealth,Reviews,Coupons,ConfirmDialog,MenuThumb,adminValidation}-*.js",
          "**/assets/{jspdf*,autotable*,html2canvas*,purify*,canvg*,fflate*,index.es-*}.js",
          // Secondary public routes are runtime-cached on first visit
          // (app-code-cache below) instead of taxing every first visitor's
          // precache. Home + MenuPage stay precached as the core shell.
          "**/assets/{Checkout,TrackOrder,ProductDetails,Blog,BlogPost,EventsPage,NotFound}-*.js",
        ],
        runtimeCaching: [
          {
            // Crawler/control files: always fresh from the network.
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin &&
              /^\/(sitemap\.xml|robots\.txt|manifest\.webmanifest|llms\.txt|sw\.js)$/.test(url.pathname),
            handler: "NetworkOnly",
          },
          {
            // Supabase Storage dish/blog photos (incl. transformed
            // render variants): CacheFirst so repeat visits and offline
            // don't re-download multi-MB originals. Must precede the
            // NetworkOnly rule below — first match wins.
            urlPattern: ({ url, request }) =>
              url.hostname.endsWith(".supabase.co") &&
              url.pathname.includes("/storage/v1/") &&
              request.destination === "image",
            handler: "CacheFirst",
            options: {
              cacheName: "supabase-image-cache",
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Supabase API/auth/realtime-adjacent HTTP: never serve stale
            // orders, settings or auth responses from a cache.
            urlPattern: ({ url }) => url.hostname.endsWith(".supabase.co"),
            handler: "NetworkOnly",
          },
          {
            // Hashed build assets are immutable per filename, so
            // CacheFirst is safe and makes lazy admin/export chunks work
            // offline after first use. A new deploy = new hashes = fresh
            // network fetch; old hashes still resolve for old tabs.
            urlPattern: ({ request, sameOrigin }) =>
              sameOrigin && ["script", "style", "worker"].includes(request.destination),
            handler: "CacheFirst",
            options: {
              cacheName: "app-code-cache",
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Same-origin images/fonts are content-stable.
            urlPattern: ({ request, sameOrigin }) =>
              sameOrigin && ["image", "font"].includes(request.destination),
            handler: "CacheFirst",
            options: {
              cacheName: "asset-cache",
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Google Fonts stylesheet revalidates; font files are immutable.
            urlPattern: ({ url }) => url.origin === "https://fonts.googleapis.com",
            handler: "StaleWhileRevalidate",
            options: { cacheName: "google-fonts-stylesheets" },
          },
          {
            urlPattern: ({ url }) => url.origin === "https://fonts.gstatic.com",
            handler: "CacheFirst",
            options: {
              cacheName: "google-fonts-webfonts",
              expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (!id.includes("node_modules")) return;
          // recharts/jspdf are deliberately NOT manualChunks: forcing
          // lazy-only deps into a named manual chunk hoists their shared
          // deps and makes Rollup modulepreload them from index.html
          // (measured: 821 KB vendor-pdf + 409 KB vendor-charts eager).
          // Dynamic import (DashboardCharts / exportOrdersToPDF) already
          // splits them into on-demand chunks kept out of the precache
          // via globIgnores above.
          if (id.includes("@supabase")) return "vendor-supabase";
          // date-fns (admin export only) and zod (Auth only) are NOT
          // manual chunks: forcing lazy-only deps into named chunks
          // hoists them into the eager precache for every visitor.
          if (id.includes("react-router")) return "vendor-router";
          if (id.includes("react-dom") || /[\\/]react[\\/]/.test(id)) return "vendor-react";
          // framer-motion / @radix-ui / lucide-react are deliberately NOT
          // forced into single vendor chunks: that made every visitor
          // download admin-only dialogs/icons up front. Rollup now splits
          // them by route usage (shared home code vs lazy admin code).
        },
      },
    },
  },
}));
