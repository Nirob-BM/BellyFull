import { useCallback, useEffect, useState } from "react";
import { useNavigate, Outlet, Link, useLocation } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  LayoutDashboard,
  UtensilsCrossed,
  CalendarDays,
  MessageSquare,
  Clock,
  Settings,
  Image,
  FileText,
  Calendar,
  LogOut,
  Menu,
  X,
  ChefHat,
  Home,
  Package,
  Folder,
  Search,
  Users,
  Bell,
  Star,
  Tag,
  MoreHorizontal,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { useOpeningStatus } from "@/hooks/useOpeningStatus";
import { ScrollArea } from "@/components/ui/scroll-area";
import { supabase } from "@/integrations/supabase/client";
import { runActiveQuery, withDeletedFilter } from "@/lib/softDelete";
import Seo from "@/components/Seo";
import { emailMfaEnabled, isEmailMfaVerified, emailMfaGate } from "@/lib/emailMfa";

type NavItem = {
  path: string;
  icon: typeof LayoutDashboard;
  label: string;
  exact?: boolean;
  badgeKey?: "orders" | "reservations" | "contacts";
};

const navItems: NavItem[] = [
  { path: "/69", icon: LayoutDashboard, label: "Dashboard", exact: true },
  { path: "/69/orders", icon: Package, label: "Orders", badgeKey: "orders" },
  { path: "/69/customers", icon: Users, label: "Customers" },
  { path: "/69/coupons", icon: Tag, label: "Coupons" },
  { path: "/69/reservations", icon: CalendarDays, label: "Reservations", badgeKey: "reservations" },
  { path: "/69/contacts", icon: MessageSquare, label: "Contact Submissions", badgeKey: "contacts" },
  { path: "/69/menu", icon: UtensilsCrossed, label: "Menu Manager" },
  { path: "/69/categories", icon: Folder, label: "Categories" },
  { path: "/69/blog", icon: FileText, label: "Blog Posts" },
  { path: "/69/events", icon: Calendar, label: "Events" },
  { path: "/69/media", icon: Image, label: "Media Library" },
  { path: "/69/reviews", icon: Star, label: "Reviews" },
  { path: "/69/hours", icon: Clock, label: "Opening Hours" },
  { path: "/69/settings", icon: Settings, label: "Site Settings" },
  { path: "/69/seo", icon: Search, label: "SEO Health" },
];

const navGroups = [
  { label: "Sales", paths: ["/69", "/69/orders", "/69/customers", "/69/coupons", "/69/reservations", "/69/contacts"] },
  { label: "Menu", paths: ["/69/menu", "/69/categories"] },
  { label: "Content", paths: ["/69/blog", "/69/events", "/69/media", "/69/reviews"] },
  { label: "Setup", paths: ["/69/hours", "/69/settings", "/69/seo"] },
];

type Badges = { orders: number; reservations: number; contacts: number };

const Admin = () => {
  const { user, isAdmin, isLoading, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const opening = useOpeningStatus();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [badges, setBadges] = useState<Badges>({ orders: 0, reservations: 0, contacts: 0 });
  const [globalSearch, setGlobalSearch] = useState("");

  useEffect(() => {
    if (isLoading) return;
    if (!user) {
      navigate(`/auth?next=${encodeURIComponent(location.pathname)}`);
      return;
    }
    if (!isAdmin) {
      navigate("/");
      return;
    }
    if (emailMfaGate(emailMfaEnabled(), isEmailMfaVerified(user.id)) === "challenge") {
      navigate(`/auth?next=${encodeURIComponent(location.pathname)}`);
    }
  }, [user, isAdmin, isLoading, navigate, location.pathname]);

  // Close sidebar on route change (mobile)
  useEffect(() => {
    setIsSidebarOpen(false);
  }, [location.key]);

  useEffect(() => {
    if (!isSidebarOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsSidebarOpen(false);
    };
    document.addEventListener("keydown", onKey);
    const media = window.matchMedia("(min-width: 1024px)");
    const onResize = () => {
      if (media.matches) setIsSidebarOpen(false);
    };
    media.addEventListener("change", onResize);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
      media.removeEventListener("change", onResize);
    };
  }, [isSidebarOpen]);

  // Real pending counts for the sidebar / bottom-nav badges.
  const loadBadges = useCallback(async () => {
    const countActive = (table: "orders" | "reservations" | "contact_submissions", col: string, val: string | boolean) =>
      runActiveQuery((apply) => {
        const q = supabase.from(table).select("id", { count: "exact", head: true }).eq(col, val as never);
        return apply ? withDeletedFilter(q, "active") : q;
      });
    const [orders, reservations, contacts] = await Promise.all([
      countActive("orders", "order_status", "pending"),
      countActive("reservations", "status", "pending"),
      countActive("contact_submissions", "is_read", false),
    ]);
    setBadges((prev) => ({
      orders: orders.error ? prev.orders : orders.count || 0,
      reservations: reservations.error ? prev.reservations : reservations.count || 0,
      contacts: contacts.error ? prev.contacts : contacts.count || 0,
    }));
  }, []);

  useEffect(() => {
    if (!user || !isAdmin || emailMfaGate(emailMfaEnabled(), isEmailMfaVerified(user.id)) === "challenge") return;
    void loadBadges();
    const timer = window.setInterval(() => void loadBadges(), 60000);
    const channel = supabase
      .channel("admin-nav-badges")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, () => void loadBadges())
      .on("postgres_changes", { event: "*", schema: "public", table: "reservations" }, () => void loadBadges())
      .on("postgres_changes", { event: "*", schema: "public", table: "contact_submissions" }, () => void loadBadges())
      .subscribe();
    return () => {
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [user, isAdmin, loadBadges]);

  const handleSignOut = async () => {
    const { error } = await signOut();
    if (error) {
      toast({
        title: "Sign out failed",
        description: error.message || "You are still signed in. Please try again.",
        variant: "destructive",
      });
      return;
    }
    toast({
      title: "Signed out",
      description: "You have been logged out successfully.",
    });
    navigate("/");
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <motion.div
          className="flex flex-col items-center gap-4"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
        >
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
          <p className="text-muted-foreground text-sm">Loading dashboard...</p>
        </motion.div>
      </div>
    );
  }

  if (!user || !isAdmin || emailMfaGate(emailMfaEnabled(), isEmailMfaVerified(user.id)) === "challenge") {
    return null;
  }

  const isActiveRoute = (path: string, exact?: boolean) => {
    if (exact) return location.pathname === path;
    return location.pathname.startsWith(path);
  };

  const currentItem =
    navItems.find((item) => isActiveRoute(item.path, item.exact)) ?? navItems[0];
  const adminName =
    (typeof user.user_metadata?.full_name === "string" && user.user_metadata.full_name) ||
    (typeof user.user_metadata?.name === "string" && user.user_metadata.name) ||
    user.email?.split("@")[0] ||
    "Admin";
  const initials = adminName
    .split(/\s+/)
    .slice(0, 2)
    .map((part: string) => part.charAt(0).toUpperCase())
    .join("");

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const term = globalSearch.trim();
    navigate(term ? `/69/orders?q=${encodeURIComponent(term)}` : "/69/orders");
  };

  const searchForm = (className: string) => (
    <form onSubmit={submitSearch} role="search" className={className}>
      <label className="sr-only" htmlFor={className.includes("sm:hidden") ? "admin-search-mobile" : "admin-search"}>
        Search orders by name, phone or transaction ID
      </label>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden />
        <input
          id={className.includes("sm:hidden") ? "admin-search-mobile" : "admin-search"}
          type="search"
          value={globalSearch}
          onChange={(e) => setGlobalSearch(e.target.value)}
          placeholder="Search orders, customers…"
          className="h-11 w-full rounded-full border border-border bg-card pl-10 pr-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>
    </form>
  );

  const bottomNav = [
    { path: "/69", icon: LayoutDashboard, label: "Dashboard", exact: true, badge: 0 },
    { path: "/69/orders", icon: Package, label: "Orders", exact: false, badge: badges.orders },
    { path: "/69/menu", icon: UtensilsCrossed, label: "Menu", exact: false, badge: 0 },
  ];

  return (
    <div className="admin-shell min-h-screen bg-background">
      <Seo
        title="Admin Dashboard — Belly Full"
        description="Belly Full admin dashboard — manage menu, orders, reservations, blog and site settings."
        path="/69"
        ogTitle="Belly Full Admin"
        ogDescription="Internal admin dashboard for Belly Full restaurant."
        noindex
      />

      {/* Sidebar / mobile drawer */}
      <aside
        aria-label="Admin navigation"
        className={`fixed top-0 left-0 h-full w-[280px] lg:w-64 bg-[#1a2e1f] text-[#f5efe0] z-50 flex flex-col transform transition-transform duration-300 ease-out lg:translate-x-0 ${isSidebarOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="p-5 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 shrink-0 rounded-xl bg-[#d4a843]/15 flex items-center justify-center">
              <ChefHat className="h-6 w-6 text-[#d4a843]" />
            </div>
            <div className="min-w-0">
              <p className="font-display font-bold text-lg leading-tight text-[#d4a843]">Belly Full</p>
              <p className="text-[10px] uppercase tracking-[0.18em] text-[#f5efe0]/60">
                Multicuisine Restaurant
              </p>
            </div>
          </div>
          <button
            onClick={() => setIsSidebarOpen(false)}
            className="lg:hidden h-11 w-11 shrink-0 inline-flex items-center justify-center rounded-lg hover:bg-white/10"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <ScrollArea className="flex-1 min-h-0">
          <nav className="p-3 space-y-1">
            {navGroups.map((group) => (
              <section key={group.label}>
                <h2 className="px-3 pt-4 pb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#f5efe0]/50">
                  {group.label}
                </h2>
                {group.paths.map((path) => {
                  const item = navItems.find((entry) => entry.path === path)!;
                  const isActive = isActiveRoute(item.path, item.exact);
                  const badge = item.badgeKey ? badges[item.badgeKey] : 0;
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      aria-current={isActive ? "page" : undefined}
                      className={`flex min-h-11 items-center gap-3 px-3 py-2.5 rounded-lg transition-colors ${
                        isActive
                          ? "bg-[#d4a843] text-[#1a2e1f] font-semibold shadow-md"
                          : "text-[#f5efe0]/85 hover:bg-white/10 hover:text-white"
                      }`}
                    >
                      <item.icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
                      <span className="flex-1 text-sm">{item.label}</span>
                      {badge > 0 && (
                        <span
                          className="inline-flex min-w-6 items-center justify-center rounded-full bg-red-600 px-1.5 py-0.5 text-[11px] font-bold text-white"
                          aria-label={`${badge} pending`}
                        >
                          {badge}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </section>
            ))}
          </nav>
        </ScrollArea>

        <div className="shrink-0 p-3 border-t border-white/10 space-y-1">
          <Link
            to="/"
            className="flex min-h-11 items-center gap-3 px-3 py-2.5 rounded-lg text-[#f5efe0]/85 hover:bg-white/10 hover:text-white transition-colors"
          >
            <Home className="h-[18px] w-[18px]" aria-hidden />
            <span className="text-sm font-medium">Back to Website</span>
          </Link>
          <button
            onClick={handleSignOut}
            className="w-full flex min-h-11 items-center gap-3 px-3 py-2.5 rounded-lg text-[#f5efe0]/85 hover:bg-white/10 hover:text-white transition-colors"
          >
            <LogOut className="h-[18px] w-[18px]" aria-hidden />
            <span className="text-sm font-medium">Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Overlay */}
      <AnimatePresence>
        {isSidebarOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 bg-foreground/60 backdrop-blur-sm z-40 lg:hidden"
            onClick={() => setIsSidebarOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* Main column */}
      <div className="lg:ml-64 min-h-screen flex flex-col min-w-0">
        <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-md">
          <div className="flex items-center gap-2 sm:gap-3 px-3 sm:px-4 lg:px-6 py-2.5">
            <button
              onClick={() => setIsSidebarOpen(true)}
              className="lg:hidden h-11 w-11 shrink-0 inline-flex items-center justify-center rounded-lg border border-border bg-card hover:bg-muted"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0 shrink-0">
              <p className="font-display text-lg sm:text-xl font-bold leading-tight truncate">
                {currentItem.label}
              </p>
              <p className="hidden sm:block text-xs text-muted-foreground">Belly Full Admin</p>
            </div>
            {searchForm("hidden sm:block flex-1 max-w-md mx-auto")}
            <div className="flex-1 sm:hidden" />
            {!opening.isLoading && (
              <span
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 sm:px-3 py-1.5 text-xs font-semibold ${
                  opening.isOpen
                    ? "bg-success/15 text-success"
                    : "bg-destructive/10 text-destructive"
                }`}
                title={opening.todayLabel}
              >
                <span
                  className={`h-2 w-2 rounded-full ${opening.isOpen ? "bg-success" : "bg-destructive"}`}
                  aria-hidden
                />
                {opening.isOpen ? "Open Now" : "Closed"}
                <span className="hidden md:inline font-medium">
                  {opening.isOpen && opening.closingLabel
                    ? `· ${opening.closingLabel.replace("Closes at", "Closes")}`
                    : opening.nextOpeningLabel
                      ? `· ${opening.nextOpeningLabel}`
                      : ""}
                </span>
              </span>
            )}
            <Link
              to="/69/orders?status=pending"
              className="relative h-11 w-11 shrink-0 inline-flex items-center justify-center rounded-full border border-border bg-card hover:bg-muted"
              aria-label={
                badges.orders > 0
                  ? `Pending orders: ${badges.orders}. View pending orders`
                  : "No pending orders. View orders"
              }
              title="Pending orders"
            >
              <Bell className="h-5 w-5" aria-hidden />
              {badges.orders > 0 && (
                <span className="absolute -top-0.5 -right-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                  {badges.orders}
                </span>
              )}
            </Link>
            <div className="flex shrink-0 items-center gap-2">
              <span
                className="h-10 w-10 inline-flex items-center justify-center rounded-full bg-[#1a2e1f] text-sm font-bold text-[#d4a843]"
                aria-hidden
              >
                {initials || "A"}
              </span>
              <span className="hidden xl:block leading-tight">
                <span className="block max-w-36 truncate text-sm font-semibold">{adminName}</span>
                <span className="block text-xs text-muted-foreground">Admin</span>
              </span>
            </div>
            <button
              onClick={handleSignOut}
              className="hidden md:inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-border bg-card px-3 text-sm font-medium hover:bg-muted"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" aria-hidden />
              <span className="hidden lg:inline">Sign Out</span>
            </button>
          </div>
          {searchForm("sm:hidden px-3 pb-2.5")}
        </header>

        <main className="flex-1 min-w-0">
          <div className="p-4 lg:p-6 pb-24 lg:pb-6">
            <Outlet />
          </div>
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav
        aria-label="Admin quick navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-border bg-card/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-4">
          {bottomNav.map((item) => {
            const isActive = isActiveRoute(item.path, item.exact);
            return (
              <Link
                key={item.path}
                to={item.path}
                aria-current={isActive ? "page" : undefined}
                className="flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium"
              >
                <span
                  className={`relative inline-flex items-center justify-center rounded-full px-4 py-1 ${
                    isActive ? "bg-[#d4a843] text-[#1a2e1f]" : "text-muted-foreground"
                  }`}
                >
                  <item.icon className="h-5 w-5" aria-hidden />
                  {item.badge > 0 && (
                    <span className="absolute -top-1 right-1 inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                      {item.badge}
                    </span>
                  )}
                </span>
                <span className={isActive ? "text-foreground" : "text-muted-foreground"}>
                  {item.label}
                  {item.badge > 0 ? <span className="sr-only">, {item.badge} pending</span> : null}
                </span>
              </Link>
            );
          })}
          <button
            onClick={() => setIsSidebarOpen(true)}
            className="flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-muted-foreground"
            aria-label="More admin pages"
          >
            <span className="inline-flex items-center justify-center rounded-full px-4 py-1">
              <MoreHorizontal className="h-5 w-5" aria-hidden />
            </span>
            More
          </button>
        </div>
      </nav>
    </div>
  );
};

export default Admin;
