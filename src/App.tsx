import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { useEffect } from "react";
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
const Blog = lazy(() => import("./pages/Blog"));
const BlogPost = lazy(() => import("./pages/BlogPost"));
const EventsPage = lazy(() => import("./pages/EventsPage"));
const TrackOrder = lazy(() => import("./pages/TrackOrder"));
const NotFound = lazy(() => import("./pages/NotFound"));

const queryClient = new QueryClient();

const PageLoader = () => (
  <div className="min-h-screen flex items-center justify-center">
    <Loader2 className="h-8 w-8 animate-spin text-primary" />
  </div>
);

const ScrollToHash = () => {
  const location = useLocation();
  useEffect(() => {
    if (!location.hash) return;
    const id = decodeURIComponent(location.hash.slice(1));
    let cancelled = false;
    const timers: number[] = [];
    // Instant (not smooth): a smooth scroll started before lazy sections /
    // images mount lands short of the target ("form-er ektu age theme jay").
    // Re-scroll a few times as layout settles, then stop; any real user
    // scroll/touch/key cancels the correction so we never fight the user.
    const cancel = () => { cancelled = true; };
    const scrollNow = () => {
      if (cancelled) return;
      document.getElementById(id)?.scrollIntoView({ block: "start", behavior: "instant" });
    };
    // Retry until the lazy section mounts (up to ~6s), re-scrolling at
    // 0.4/1/2/3.5s after first hit to absorb image/font/layout shifts.
    let foundAt = 0;
    const started = Date.now();
    const tick = () => {
      if (cancelled) return;
      const el = document.getElementById(id);
      if (el) {
        if (!foundAt) {
          foundAt = Date.now();
          [400, 1000, 2000, 3500].forEach((ms) => timers.push(window.setTimeout(scrollNow, ms)));
          // Images finishing after mount also shift the target.
          window.addEventListener("load", scrollNow, { once: true });
        }
        scrollNow();
        return;
      }
      if (Date.now() - started < 6000) timers.push(window.setTimeout(tick, 150));
    };
    timers.push(window.setTimeout(tick, 50));
    const opts = { passive: true } as const;
    window.addEventListener("wheel", cancel, opts);
    window.addEventListener("touchmove", cancel, opts);
    window.addEventListener("keydown", cancel);
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      window.removeEventListener("wheel", cancel);
      window.removeEventListener("touchmove", cancel);
      window.removeEventListener("keydown", cancel);
      window.removeEventListener("load", scrollNow);
    };
  }, [location.pathname, location.hash, location.key]);
  return null;
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <CartProvider>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <BrowserRouter>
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
                </Route>
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </TooltipProvider>
      </CartProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
