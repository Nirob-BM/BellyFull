import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { useEffect, useRef } from "react";
import { MotionConfig } from "framer-motion";
import { AuthProvider } from "@/hooks/useAuth";
import { CartProvider } from "@/contexts/CartContext";
import { Loader2 } from "lucide-react";
import Index from "./pages/Index";
import CartSheet from "./components/CartSheet";
import PWAUpdatePrompt from "./components/PWAUpdatePrompt";
import InstallBanner from "./components/InstallBanner";

// Lazy-loaded routes — keeps initial bundle small
const Auth = lazy(() => import("./pages/Auth"));
const Checkout = lazy(() => import("./pages/Checkout"));
const MenuPage = lazy(() => import("./pages/MenuPage"));
const ProductDetails = lazy(() => import("./pages/ProductDetails"));
const Admin = lazy(() => import("./pages/Admin"));
const Dashboard = lazy(() => import("./pages/admin/Dashboard"));
const MenuManager = lazy(() => import("./pages/admin/MenuManager"));
const Categories = lazy(() => import("./pages/admin/Categories"));
const Reservations = lazy(() => import("./pages/admin/Reservations"));
const Orders = lazy(() => import("./pages/admin/Orders"));
const Customers = lazy(() => import("./pages/admin/Customers"));
const Contacts = lazy(() => import("./pages/admin/Contacts"));
const OpeningHours = lazy(() => import("./pages/admin/OpeningHours"));
const BlogPosts = lazy(() => import("./pages/admin/BlogPosts"));
const Events = lazy(() => import("./pages/admin/Events"));
const Media = lazy(() => import("./pages/admin/Media"));
const Settings = lazy(() => import("./pages/admin/Settings"));
const SeoHealth = lazy(() => import("./pages/admin/SeoHealth"));
const Reviews = lazy(() => import("./pages/admin/Reviews"));
const Coupons = lazy(() => import("./pages/admin/Coupons"));
const Blog = lazy(() => import("./pages/Blog"));
const BlogPost = lazy(() => import("./pages/BlogPost"));
const EventsPage = lazy(() => import("./pages/EventsPage"));
const TrackOrder = lazy(() => import("./pages/TrackOrder"));
const NotFound = lazy(() => import("./pages/NotFound"));

// Shared public-data cache: concurrent sections dedupe to one request
// and remounts within a minute reuse it (realtime invalidates sooner).
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 60_000, gcTime: 5 * 60_000, retry: 1 },
  },
});

const PageLoader = () => (
  <div
    className="min-h-screen flex items-center justify-center"
    role="status"
    aria-label="Loading page"
  >
    <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
    <span className="sr-only">Loading page…</span>
  </div>
);

/**
 * Checkout draft/receipt contain PII (name/phone/address/order id) but are
 * written by Checkout.tsx without a timestamp (other slice). Bound their
 * retention here: stamp first-seen, delete after the retention window.
 */
const PII_RETENTION: { key: string; maxAgeMs: number }[] = [
  { key: "bellyfull_checkout_draft_v1", maxAgeMs: 7 * 24 * 60 * 60 * 1000 },
  { key: "bellyfull_last_order_v1", maxAgeMs: 30 * 24 * 60 * 60 * 1000 },
];
const purgeExpiredLocalPii = () => {
  try {
    for (const { key, maxAgeMs } of PII_RETENTION) {
      const stampKey = `${key}_seen_at`;
      if (!window.localStorage.getItem(key)) {
        window.localStorage.removeItem(stampKey);
        continue;
      }
      const seenAt = Number(window.localStorage.getItem(stampKey));
      if (!Number.isFinite(seenAt) || seenAt <= 0) {
        window.localStorage.setItem(stampKey, String(Date.now()));
      } else if (Date.now() - seenAt > maxAgeMs) {
        window.localStorage.removeItem(key);
        window.localStorage.removeItem(stampKey);
      }
    }
  } catch {
    /* storage unavailable */
  }
};

/** Skip link for every public route (home previously had its own). */
const SkipLink = () => (
  <a
    href="#main-content"
    onClick={(e) => {
      const main = document.querySelector("main");
      if (main) {
        e.preventDefault();
        if (!main.id) main.id = "main-content";
        main.tabIndex = -1;
        main.focus({ preventScroll: true });
        main.scrollIntoView();
      }
    }}
    className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:bg-primary focus:text-primary-foreground focus:px-4 focus:py-2 focus:rounded-md focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-secondary"
  >
    Skip to main content
  </a>
);

/**
 * Scroll + focus restoration on route change: new pages start at the top
 * (hash links keep ScrollToHash behaviour) and keyboard/AT focus moves to
 * the new page's <main> instead of staying on the old page's link.
 */
const RouteEffects = () => {
  const location = useLocation();
  const firstRender = useRef(true);
  useEffect(() => {
    purgeExpiredLocalPii();
  }, []);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (location.pathname.startsWith("/69")) return;
    if (!location.hash) window.scrollTo({ top: 0, behavior: "instant" });
    const t = window.setTimeout(() => {
      const main = document.querySelector("main");
      if (main && !main.contains(document.activeElement)) {
        if (!main.id) main.id = "main-content";
        main.tabIndex = -1;
        main.focus({ preventScroll: true });
      }
    }, 60);
    return () => window.clearTimeout(t);
  }, [location.pathname, location.hash]);
  return null;
};

const ScrollToHash = () => {
  const location = useLocation();
  useEffect(() => {
    if (!location.hash) return;
    const id = location.hash.slice(1);
    let tries = 0;
    const tick = () => {
      const el = document.getElementById(id);
      if (el) el.scrollIntoView({ block: "start" });
      else if (++tries < 20) setTimeout(tick, 150);
    };
    setTimeout(tick, 50);
  }, [location.pathname, location.hash]);
  return null;
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <CartProvider>
        <MotionConfig reducedMotion="user">
        <TooltipProvider>
          <Toaster />
          <BrowserRouter>
            <SkipLink />
            <RouteEffects />
            <ScrollToHash />
            <CartSheet />
            <PWAUpdatePrompt />
            <InstallBanner />
            <Suspense fallback={<PageLoader />}>
              <Routes>
                <Route path="/" element={<Index />} />
                <Route path="/reservations" element={<Navigate to="/#reservation" replace />} />
                <Route path="/track-order" element={<TrackOrder />} />
                <Route path="/menu" element={<MenuPage />} />
                <Route path="/product/:id" element={<ProductDetails />} />
                <Route path="/auth" element={<Auth />} />
                <Route path="/checkout" element={<Checkout />} />
                <Route path="/blog" element={<Blog />} />
                <Route path="/blog/:slug" element={<BlogPost />} />
                <Route path="/events" element={<EventsPage />} />
                <Route path="/69" element={<Admin />}>
                  <Route index element={<Dashboard />} />
                  <Route path="categories" element={<Categories />} />
                  <Route path="menu" element={<MenuManager />} />
                  <Route path="reservations" element={<Reservations />} />
                  <Route path="orders" element={<Orders />} />
                  <Route path="customers" element={<Customers />} />
                  <Route path="contacts" element={<Contacts />} />
                  <Route path="hours" element={<OpeningHours />} />
                  <Route path="blog" element={<BlogPosts />} />
                  <Route path="events" element={<Events />} />
                  <Route path="media" element={<Media />} />
                  <Route path="settings" element={<Settings />} />
                  <Route path="seo" element={<SeoHealth />} />
                  <Route path="reviews" element={<Reviews />} />
                  <Route path="coupons" element={<Coupons />} />
                </Route>
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </TooltipProvider>
        </MotionConfig>
      </CartProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
