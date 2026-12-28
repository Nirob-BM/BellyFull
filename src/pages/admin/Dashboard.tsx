import { lazy, Suspense, useEffect, useState } from "react";
import MenuThumb from "@/components/admin/MenuThumb";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { runActiveQuery, withDeletedFilter } from "@/lib/softDelete";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Search, Globe, FileCode, ExternalLink, ShoppingBag, CalendarDays, Mail,
  ArrowRight, Banknote, BarChart3, ShoppingCart, UtensilsCrossed, RefreshCw,
} from "lucide-react";
import { formatPctChange } from "@/lib/dashboardStats";
// Charts (recharts) load lazily as their own chunk; see DashboardCharts.tsx.
const SalesChart = lazy(() =>
  import("./DashboardCharts").then((m) => ({ default: m.SalesChart })),
);
const StatusChart = lazy(() =>
  import("./DashboardCharts").then((m) => ({ default: m.StatusChart })),
);

type Sale = {
  id: string;
  created_at: string;
  order_status: string;
  total_amount: number;
  product_details: unknown;
};
type Booking = {
  id: string;
  name: string;
  date: string;
  time: string;
  guests: number;
  status: string;
  created_at: string;
};
type RecentOrder = {
  id: string; created_at: string; order_status: string;
  total_amount: number; user_name: string | null; product_details: unknown;
};
type Stats = {
  totalOrders: number; pendingOrders: number; totalReservations: number;
  menu: number; messages: number; events: number; posts: number;
  revenue: [number, number, number];
  daily: { day: string; sales: number; reservations: number }[];
  statusCounts: Record<string, number>;
  best: { name: string; quantity: number; category?: string; price?: number; image_url?: string | null }[];
  todayReservations: number;
  nextReservation: { name: string; date: string; time: string; guests: number } | null;
  pendingReservations: number;
  recentOrders: RecentOrder[];
  prevRevenue: (number | null)[];
  menuTotal: number;
  menuInactive: number;
  categories: { name: string; count: number }[];
  recentReservations: Booking[];
};
const statuses = [
  "pending",
  "approved",
  "preparing",
  "out_for_delivery",
  "ready_for_pickup",
  "delivered",
  "rejected",
];
const colors = [1, 2, 3, 4, 5].map((n) => `hsl(var(--chart-${n}))`);
const statusColors: Record<string, string> = {
  pending: "hsl(var(--warning))",
  approved: "hsl(var(--info))",
  preparing: "hsl(var(--chart-2))",
  out_for_delivery: "hsl(var(--chart-4))",
  ready_for_pickup: "hsl(var(--chart-5))",
  delivered: "hsl(var(--success))",
  rejected: "hsl(var(--destructive))",
};
const dayKey = (value: Date | string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
const money = (n: number) => `৳${n.toLocaleString("en-BD", { maximumFractionDigits: 2 })}`;

const Dashboard = () => {
  const [data, setData] = useState<Stats | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let alive = true;
    let running = false;
    let queued = false;
    const load = async () => {
      if (running) {
        queued = true;
        return;
      }
      running = true;
      try {
        // Supplemental real data the aggregate RPC does not return:
        // recent orders, today's reservations, previous-period revenue,
        // menu totals and best-seller details. Failures degrade to
        // empty / "—" instead of failing the whole dashboard.
        const todayKey = dayKey(new Date());
        const calDay = (offset: number) => {
          const d = new Date(`${todayKey}T00:00:00Z`);
          d.setUTCDate(d.getUTCDate() - offset);
          return d.toISOString().slice(0, 10);
        };
        const extras = await (async () => {
          const fallback = {
            todayReservations: 0,
            nextReservation: null as Stats["nextReservation"],
            pendingReservations: 0,
            recentOrders: [] as RecentOrder[],
            prevRevenue: [null, null, null] as (number | null)[],
            menuTotal: 0,
            menuInactive: 0,
            dishInfo: new Map<string, { category: string; price: number; image_url: string | null }>(),
          };
          try {
            const [recent, todayRes, pendingRes, menuTotal, menuInactive] = await Promise.all([
              runActiveQuery((apply) => {
                const q = supabase.from("orders")
                  .select("id,created_at,order_status,total_amount,user_name,product_details")
                  .order("created_at", { ascending: false });
                return (apply ? withDeletedFilter(q, "active") : q).limit(5);
              }),
              runActiveQuery((apply) => {
                // From today onwards (not just today) so the "next"
                // reservation can be tomorrow's; past times today are
                // filtered out below against Dhaka now.
                const q = supabase.from("reservations").select("name,date,time,guests,status")
                  .gte("date", todayKey).order("date", { ascending: true })
                  .order("time", { ascending: true });
                return (apply ? withDeletedFilter(q, "active") : q).limit(200);
              }),
              runActiveQuery((apply) => {
                const q = supabase.from("reservations").select("id", { count: "exact", head: true })
                  .eq("status", "pending");
                return apply ? withDeletedFilter(q, "active") : q;
              }),
              supabase.from("menu_items").select("id", { count: "exact", head: true }),
              supabase.from("menu_items").select("id", { count: "exact", head: true })
                .or("is_active.eq.false,is_active.is.null"),
            ]);
            if (!recent.error) fallback.recentOrders = (recent.data || []) as RecentOrder[];
            if (!todayRes.error && todayRes.data) {
              const active = todayRes.data.filter((r) => r.status !== "cancelled");
              fallback.todayReservations = active.filter((r) => r.date === todayKey).length;
              const dhakaNow = new Intl.DateTimeFormat("en-GB", {
                timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", hour12: false,
              }).format(new Date());
              const next = active.find((r) =>
                r.date > todayKey || String(r.time).slice(0, 5) >= dhakaNow);
              if (next) fallback.nextReservation = {
                name: next.name, date: next.date, time: next.time, guests: next.guests,
              };
            }
            if (!pendingRes.error) fallback.pendingReservations = pendingRes.count || 0;
            if (!menuTotal.error) fallback.menuTotal = menuTotal.count || 0;
            if (!menuInactive.error) fallback.menuInactive = menuInactive.count || 0;
            // Previous periods: yesterday / prior 7 days / prior 30 days.
            const since = `${calDay(60)}T00:00:00+06:00`;
            const past: { created_at: string; total_amount: number; order_status: string }[] = [];
            let pastOk = true;
            // Bounded: at most 5,000 rows for the 60-day comparison. Beyond
            // that, prevRevenue stays null ("—") instead of downloading
            // every order or showing a wrong partial sum.
            for (let start = 0; start < 5000; start += 1000) {
              const r = await runActiveQuery((apply) => {
                const q = supabase.from("orders")
                  .select("created_at,total_amount,order_status")
                  .gte("created_at", since).order("id");
                return (apply ? withDeletedFilter(q, "active") : q).range(start, start + 999);
              });
              if (r.error) { pastOk = false; break; }
              past.push(...r.data);
              if (r.data.length < 1000) break;
              if (start + 1000 >= 5000) pastOk = false;
            }
            if (pastOk) {
              const sumBetween = (fromOffset: number, toOffset: number) =>
                past.filter((o) => {
                  if (o.order_status === "rejected") return false;
                  const k = dayKey(o.created_at);
                  return k >= calDay(fromOffset) && k <= calDay(toOffset);
                }).reduce((sum, o) => sum + Number(o.total_amount), 0);
              fallback.prevRevenue = [sumBetween(1, 1), sumBetween(13, 7), sumBetween(59, 30)];
            }
            for (let start = 0; start < 2000; start += 1000) {
              const r = await supabase.from("menu_items")
                .select("name,category,price,image_url").order("id").range(start, start + 999);
              if (r.error) break;
              r.data.forEach((m) => fallback.dishInfo.set(m.name, m));
              if (r.data.length < 1000) break;
            }
          } catch { /* keep fallback */ }
          return fallback;
        })();
        const enrichBest = (list: { name: string; quantity: number }[]) =>
          list.map((b) => ({ ...b, ...(extras.dishInfo.get(b.name) || {}) }));
        const extraFields = {
          todayReservations: extras.todayReservations,
          nextReservation: extras.nextReservation,
          pendingReservations: extras.pendingReservations,
          recentOrders: extras.recentOrders,
          prevRevenue: extras.prevRevenue,
          menuTotal: extras.menuTotal,
          menuInactive: extras.menuInactive,
        };
        // Preferred: server-side aggregates (correct beyond 1,000 orders).
        const rpc = await (supabase as unknown as {
          rpc: (name: string) => Promise<{ data: unknown; error: unknown }>;
        }).rpc("get_admin_dashboard_stats");
        if (!rpc.error && rpc.data && typeof rpc.data === "object") {
          const r = rpc.data as Record<string, unknown>;
          if (alive) {
            setData({
              totalOrders: Number(r.total_orders) || 0,
              pendingOrders: Number(r.pending_orders) || 0,
              totalReservations: Number(r.total_reservations) || 0,
              menu: Number(r.active_menu_items) || 0,
              messages: Number(r.unread_messages) || 0,
              events: Number(r.active_events) || 0,
              posts: Number(r.published_posts) || 0,
              revenue: [Number(r.revenue_today) || 0, Number(r.revenue_7d) || 0, Number(r.revenue_30d) || 0],
              daily: (Array.isArray(r.daily) ? r.daily : []).map((d) => { const row = d as Record<string, unknown>; return {
                day: String(row.day).slice(5), sales: Number(row.sales) || 0,
                reservations: Number(row.reservations) || 0,
              }; }),
              statusCounts: (r.status_counts as Record<string, number>) || {},
              best: enrichBest((Array.isArray(r.best_dishes) ? r.best_dishes : []).map((b) => { const row = b as Record<string, unknown>; return {
                name: String(row.name), quantity: Number(row.quantity) || 0,
              }; })),
              ...extraFields,
              categories: (Array.isArray(r.categories) ? r.categories : []).map((c) => { const row = c as Record<string, unknown>; return {
                name: String(row.name), count: Number(row.count) || 0,
              }; }),
              recentReservations: Array.isArray(r.recent_reservations) ? (r.recent_reservations as Booking[]) : [],
            });
            setError(false);
          }
          return;
        }
        // Fallback (migration not applied yet): explicit pagination avoids
        // Supabase's default 1,000-row truncation, so totals stay correct.
        const orders: Sale[] = [];
        const bookings: Booking[] = [];
        // Bounded fallback (RPC missing): cap the download at 10,000
        // orders / 5,000 reservations. Past the cap, show the error state
        // instead of silently wrong totals; the fix is running the
        // dashboard-stats SQL so aggregates come from the server.
        for (let start = 0; ; start += 1000) {
          if (start >= 10000) throw new Error("dashboard_fallback_cap");
          const result = await runActiveQuery((apply) => {
            const q = supabase
              .from("orders")
              .select("id,created_at,order_status,total_amount,product_details")
              .order("id");
            return (apply ? withDeletedFilter(q, "active") : q).range(start, start + 999);
          });
          if (result.error) throw result.error;
          orders.push(...result.data);
          if (result.data.length < 1000) break;
        }
        for (let start = 0; ; start += 1000) {
          if (start >= 5000) throw new Error("dashboard_fallback_cap");
          const result = await runActiveQuery((apply) => {
            const q = supabase
              .from("reservations")
              .select("id,name,date,time,guests,status,created_at")
              .order("id");
            return (apply ? withDeletedFilter(q, "active") : q).range(start, start + 999);
          });
          if (result.error) throw result.error;
          bookings.push(...result.data);
          if (result.data.length < 1000) break;
        }
        const results = await Promise.all([
          supabase.from("menu_items").select("id", { count: "exact", head: true }).eq("is_active", true),
          runActiveQuery((apply) => {
            const q = supabase
              .from("contact_submissions")
              .select("id", { count: "exact", head: true })
              .eq("is_read", false);
            return apply ? withDeletedFilter(q, "active") : q;
          }),
          supabase.from("events").select("id", { count: "exact", head: true }).eq("is_active", true),
          supabase.from("blog_posts").select("id", { count: "exact", head: true }).eq("is_published", true),
        ]);
        for (const result of results) if (result.error) throw result.error;
        const categoryCounts = new Map<string, number>();
        for (let start = 0; start < 2000; start += 1000) {
          const result = await supabase
            .from("menu_items")
            .select("id,category")
            .eq("is_active", true)
            .order("id")
            .range(start, start + 999);
          if (result.error) throw result.error;
          result.data.forEach((item) =>
            categoryCounts.set(item.category, (categoryCounts.get(item.category) || 0) + 1),
          );
          if (result.data.length < 1000) break;
        }
        if (alive) {
          const today = dayKey(new Date());
          const calendar = (offset: number) => {
            const date = new Date(`${today}T00:00:00Z`);
            date.setUTCDate(date.getUTCDate() - offset);
            return date.toISOString().slice(0, 10);
          };
          const days = Array.from({ length: 7 }, (_, i) => calendar(6 - i));
          const eligible = orders.filter((o) => o.order_status !== "rejected" && dayKey(o.created_at) <= today);
          const revenueFor = (length: number) =>
            eligible.filter((o) => dayKey(o.created_at) >= calendar(length - 1))
              .reduce((sum, o) => sum + Number(o.total_amount), 0);
          const dishes = new Map<string, { name: string; quantity: number }>();
          eligible.forEach((order) => {
            if (!Array.isArray(order.product_details)) return;
            order.product_details.forEach((item) => {
              if (!item || typeof item !== "object" || typeof item.name !== "string") return;
              const quantity = Number(item.quantity);
              if (!Number.isFinite(quantity) || quantity <= 0) return;
              const key = String(item.id || item.name);
              const previous = dishes.get(key);
              dishes.set(key, { name: item.name, quantity: (previous?.quantity || 0) + quantity });
            });
          });
          setData({
            totalOrders: orders.length,
            pendingOrders: orders.filter((o) => o.order_status === "pending").length,
            totalReservations: bookings.length,
            menu: results[0].count || 0,
            messages: results[1].count || 0,
            events: results[2].count || 0,
            posts: results[3].count || 0,
            revenue: [revenueFor(1), revenueFor(7), revenueFor(30)],
            daily: days.map((day) => ({
              day: day.slice(5),
              sales: eligible.filter((o) => dayKey(o.created_at) === day)
                .reduce((sum, o) => sum + Number(o.total_amount), 0),
              reservations: bookings.filter((bk) => bk.date === day).length,
            })),
            statusCounts: Object.fromEntries(statuses.map((st) => [st, orders.filter((o) => o.order_status === st).length])),
            best: enrichBest([...dishes.values()].sort((x, y) => y.quantity - x.quantity).slice(0, 5)),
            ...extraFields,
            categories: [...categoryCounts].map(([name, count]) => ({ name, count })),
            recentReservations: [...bookings].sort((x, y) => y.created_at.localeCompare(x.created_at)).slice(0, 5),
          });
          setError(false);
        }
      } catch {
        if (alive) setError(true);
      } finally {
        running = false;
        if (alive) setLoading(false);
        if (queued && alive) {
          queued = false;
          void load();
        }
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 60000);
    const channel = supabase
      .channel("dashboard-refresh")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, () => void load())
      .on("postgres_changes", { event: "*", schema: "public", table: "reservations" }, () => void load())
      .subscribe();
    return () => {
      alive = false;
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [retry]);

  if (error)
    return (
      <Card role="alert">
        <CardHeader>
          <CardTitle>Unable to load dashboard</CardTitle>
          <CardDescription>Numbers could not be refreshed. Please try again.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            onClick={() => {
              setError(false);
              setLoading(true);
              setRetry((n) => n + 1);
            }}
          >
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  if (loading || !data)
    return (
      <p role="status" className="text-muted-foreground">
        Loading dashboard…
      </p>
    );
  const daily = data.daily;
  const statusData = statuses.map((status) => ({
    name: status.replace(/_/g, " "),
    value: data.statusCounts[status] || 0,
  }));
  const statusTotal = statusData.reduce((sum, s) => sum + s.value, 0);
  const hasDaily = daily.some((d) => d.sales > 0 || d.reservations > 0);
  const best = data.best;
  const statusBadge: Record<string, string> = {
    pending: "bg-warning/15 text-warning",
    approved: "bg-success/15 text-success",
    preparing: "bg-info/15 text-info",
    out_for_delivery: "bg-info/15 text-info",
    ready_for_pickup: "bg-info/15 text-info",
    delivered: "bg-success/15 text-success",
    rejected: "bg-destructive/15 text-destructive",
  };
  const initialsOf = (name: string | null) =>
    (name || "?").split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("") || "?";
  const itemsSummary = (details: unknown) => {
    if (!Array.isArray(details)) return "—";
    const parts = details
      .filter((i) => i && typeof i === "object" && typeof (i as { name?: unknown }).name === "string")
      .map((i) => {
        const item = i as { name: string; quantity?: unknown };
        const qty = Number(item.quantity);
        return `${Number.isFinite(qty) && qty > 0 ? qty : 1} × ${item.name}`;
      });
    return parts.length ? parts.join(", ") : "—";
  };
  const orderTime = (iso: string) =>
    new Intl.DateTimeFormat("en-BD", {
      timeZone: "Asia/Dhaka", day: "numeric", month: "short",
      hour: "numeric", minute: "2-digit",
    }).format(new Date(iso));
  const tasks = [
    {
      icon: ShoppingBag, iconClass: "bg-warning/15 text-warning",
      count: data.pendingOrders,
      label: data.pendingOrders === 1 ? "Pending Order" : "Pending Orders",
      hint: data.pendingOrders > 0 ? "New orders need your attention" : "No pending orders. Nice work!",
      cta: "View Orders", to: "/69/orders?status=pending", primary: data.pendingOrders > 0,
    },
    {
      icon: CalendarDays, iconClass: "bg-success/15 text-success",
      count: data.todayReservations,
      label: data.todayReservations === 1 ? "Reservation Today" : "Reservations Today",
      hint: data.nextReservation
        ? `Next: ${data.nextReservation.name} · ${data.nextReservation.guests} guests · ${data.nextReservation.date} ${String(data.nextReservation.time).slice(0, 5)} (Dhaka)`
        : data.pendingReservations > 0
          ? `${data.pendingReservations} pending confirmation`
          : "No upcoming reservations",
      cta: "View Reservations", to: "/69/reservations", primary: false,
    },
    {
      icon: Mail, iconClass: "bg-info/15 text-info",
      count: data.messages,
      label: data.messages === 1 ? "Unread Message" : "Unread Messages",
      hint: data.messages > 0 ? "Customers are waiting for a reply" : "All caught up. Nice work!",
      cta: "View Messages", to: "/69/contacts", primary: false,
    },
  ];
  const revenueCards = [
    { label: "Revenue Today", value: data.revenue[0], prev: data.prevRevenue[0], vs: "vs yesterday", icon: Banknote },
    { label: "Revenue (7 Days)", value: data.revenue[1], prev: data.prevRevenue[1], vs: "vs previous 7 days", icon: BarChart3 },
    { label: "Revenue (30 Days)", value: data.revenue[2], prev: data.prevRevenue[2], vs: "vs previous 30 days", icon: BarChart3 },
  ];
  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">Dashboard</h1>
          <p className="text-muted-foreground text-sm sm:text-base">
            Welcome back, here&apos;s what&apos;s happening at Belly Full today.
          </p>
        </div>
        <Button variant="outline" className="min-h-11" onClick={() => setRetry((n) => n + 1)}>
          <RefreshCw className="h-4 w-4 mr-2" aria-hidden /> Refresh
        </Button>
      </div>

      <section aria-labelledby="today-tasks">
        <h2 id="today-tasks" className="font-display text-lg font-bold border-b-2 border-secondary inline-block pb-1 mb-3">
          Today&apos;s Tasks
        </h2>
        <div className="grid gap-3 md:grid-cols-3">
          {tasks.map((task) => (
            <Link
              key={task.label}
              to={task.to}
              className="group rounded-xl border border-border bg-card p-4 shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex items-start gap-3">
                <span className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${task.iconClass}`}>
                  <task.icon className="h-5 w-5" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-base">
                    <strong className="text-2xl font-bold">{task.count}</strong>{" "}
                    <span className="font-semibold">{task.label}</span>
                  </span>
                  <span className="block truncate text-sm text-muted-foreground" title={task.hint}>
                    {task.hint}
                  </span>
                </span>
              </div>
              <span className="mt-3 flex justify-end">
                <span
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold ${
                    task.primary
                      ? "bg-secondary text-secondary-foreground"
                      : "border border-border bg-background group-hover:bg-muted"
                  }`}
                >
                  {task.cta} <ArrowRight className="h-4 w-4" aria-hidden />
                </span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        {revenueCards.map((card) => {
          const pct = formatPctChange(card.value, card.prev);
          const down = pct.startsWith("↓");
          return (
            <Card key={card.label} className="col-span-1">
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm text-muted-foreground">{card.label}</p>
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-success/10 text-success">
                    <card.icon className="h-4 w-4" aria-hidden />
                  </span>
                </div>
                <p className="mt-1 text-xl sm:text-2xl font-bold">{money(card.value)}</p>
                <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span
                    className={`rounded px-1.5 py-0.5 font-semibold ${
                      pct === "—"
                        ? "bg-muted text-muted-foreground"
                        : down
                          ? "bg-destructive/10 text-destructive"
                          : "bg-success/15 text-success"
                    }`}
                  >
                    {pct}
                  </span>
                  {card.vs}
                </p>
              </CardContent>
            </Card>
          );
        })}
        <Card>
          <CardContent className="p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm text-muted-foreground">Total Orders</p>
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-success/10 text-success">
                <ShoppingCart className="h-4 w-4" aria-hidden />
              </span>
            </div>
            <p className="mt-1 text-xl sm:text-2xl font-bold">{data.totalOrders}</p>
            <p className="mt-1.5 text-xs text-muted-foreground">
              {data.pendingOrders} pending · {data.totalReservations} reservations total
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm text-muted-foreground">Active Menu Items</p>
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-success/10 text-success">
                <UtensilsCrossed className="h-4 w-4" aria-hidden />
              </span>
            </div>
            <p className="mt-1 text-xl sm:text-2xl font-bold">
              {data.menu}
              {data.menuTotal > 0 && (
                <span className="ml-2 rounded bg-muted px-1.5 py-0.5 align-middle text-xs font-medium text-muted-foreground">
                  of {data.menuTotal} total
                </span>
              )}
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground">
              {data.menuInactive} inactive · {data.posts} posts · {data.events} events
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="min-w-0 xl:col-span-2">
          <CardHeader>
            <CardTitle className="text-lg">Daily Sales (7 days)</CardTitle>
            <CardDescription>Revenue in Bangladeshi Taka (৳) · excluding rejected</CardDescription>
          </CardHeader>
          <CardContent>
            {hasDaily ? (
              <div className="h-48 sm:h-64">
                <Suspense fallback={<div className="h-full animate-pulse rounded bg-muted" aria-hidden />}>
                  <SalesChart daily={daily} />
                </Suspense>
              </div>
            ) : (
              <div className="flex h-48 sm:h-64 flex-col items-center justify-center gap-2 text-center">
                <BarChart3 className="h-8 w-8 text-muted-foreground" aria-hidden />
                <p className="font-medium">No sales in the last 7 days yet</p>
                <p className="text-sm text-muted-foreground">New orders will appear here automatically.</p>
              </div>
            )}
          </CardContent>
        </Card>
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-lg">Order Status</CardTitle>
            <CardDescription>All orders, by current status</CardDescription>
          </CardHeader>
          <CardContent>
            {statusTotal > 0 ? (
              <>
                <div className="relative h-44 sm:h-52">
                  <Suspense fallback={<div className="h-full animate-pulse rounded-full bg-muted" aria-hidden />}>
                    <StatusChart
                      statusData={statusData}
                      cellColors={statusData.map(
                        (_, i) => statusColors[statuses[i]] || colors[i % colors.length],
                      )}
                    />
                  </Suspense>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-2xl font-bold">{statusTotal}</span>
                    <span className="text-xs text-muted-foreground">Total Orders</span>
                  </div>
                </div>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {statusData.filter((s) => s.value > 0).map((s) => {
                    const i = statuses.indexOf(s.name.replace(/ /g, "_"));
                    return (
                      <li key={s.name} className="flex items-center gap-2 capitalize">
                        <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: statusColors[statuses[i]] }} aria-hidden />
                        <span className="flex-1">{s.name}</span>
                        <strong>{s.value}</strong>
                        <span className="text-muted-foreground">· {Math.round((s.value / statusTotal) * 100)}%</span>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <div className="flex h-44 sm:h-52 flex-col items-center justify-center gap-2 text-center">
                <ShoppingBag className="h-8 w-8 text-muted-foreground" aria-hidden />
                <p className="font-medium">No orders yet</p>
                <p className="text-sm text-muted-foreground">Order statuses will show here.</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="min-w-0 xl:col-span-2">
          <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
            <div>
              <CardTitle className="text-lg">Recent Orders</CardTitle>
              <CardDescription>Latest orders</CardDescription>
            </div>
            <Button asChild variant="link" className="min-h-11 shrink-0 px-1">
              <Link to="/69/orders">View All Orders <ArrowRight className="ml-1 h-4 w-4" aria-hidden /></Link>
            </Button>
          </CardHeader>
          <CardContent>
            {data.recentOrders.length === 0 ? (
              <p className="py-8 text-center text-muted-foreground">No orders yet.</p>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th scope="col" className="py-2 pr-3 font-medium">Order</th>
                        <th scope="col" className="py-2 pr-3 font-medium">Customer</th>
                        <th scope="col" className="py-2 pr-3 font-medium">Items</th>
                        <th scope="col" className="py-2 pr-3 text-right font-medium">Total</th>
                        <th scope="col" className="py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recentOrders.map((order) => (
                        <tr key={order.id} className="border-b last:border-0">
                          <td className="py-3 pr-3 whitespace-nowrap">
                            <span className="font-semibold">#{order.id.slice(0, 8)}</span>
                            <span className="block text-xs text-muted-foreground">{orderTime(order.created_at)}</span>
                          </td>
                          <td className="py-3 pr-3">
                            <span className="flex items-center gap-2">
                              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold" aria-hidden>
                                {initialsOf(order.user_name)}
                              </span>
                              {order.user_name || "—"}
                            </span>
                          </td>
                          <td className="max-w-56 truncate py-3 pr-3" title={itemsSummary(order.product_details)}>
                            {itemsSummary(order.product_details)}
                          </td>
                          <td className="py-3 pr-3 text-right font-semibold whitespace-nowrap">{money(Number(order.total_amount))}</td>
                          <td className="py-3">
                            <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${statusBadge[order.order_status] || "bg-muted"}`}>
                              {order.order_status.replace(/_/g, " ")}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="space-y-3 md:hidden">
                  {data.recentOrders.map((order) => (
                    <li key={order.id} className="rounded-xl border border-border p-3">
                      <div className="flex items-start justify-between gap-2">
                        <span>
                          <span className="font-semibold">#{order.id.slice(0, 8)}</span>
                          <span className="block text-xs text-muted-foreground">{orderTime(order.created_at)}</span>
                        </span>
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${statusBadge[order.order_status] || "bg-muted"}`}>
                          {order.order_status.replace(/_/g, " ")}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center gap-2 text-sm">
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold" aria-hidden>
                          {initialsOf(order.user_name)}
                        </span>
                        <span className="min-w-0">
                          <span className="block font-medium">{order.user_name || "—"}</span>
                          <span className="block truncate text-xs text-muted-foreground">{itemsSummary(order.product_details)}</span>
                        </span>
                        <strong className="ml-auto whitespace-nowrap">{money(Number(order.total_amount))}</strong>
                      </div>
                      <Button asChild variant="outline" className="mt-3 min-h-11 w-full">
                        <Link to="/69/orders">View in Orders</Link>
                      </Button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
            <div>
              <CardTitle className="text-lg">Best Sellers</CardTitle>
              <CardDescription>Most ordered dishes</CardDescription>
            </div>
            <Button asChild variant="link" className="min-h-11 shrink-0 px-1">
              <Link to="/69/menu">View Menu <ArrowRight className="ml-1 h-4 w-4" aria-hidden /></Link>
            </Button>
          </CardHeader>
          <CardContent>
            {best.length ? (
              <ol className="divide-y">
                {best.map((dish, i) => (
                  <li key={`${dish.name}-${i}`} className="flex items-center gap-3 py-2.5">
                    <MenuThumb urls={[dish.image_url]} name={dish.name} className="h-11 w-11" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{dish.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {dish.category ? `${dish.category} · ` : ""}{dish.quantity} sold
                      </span>
                    </span>
                    {typeof dish.price === "number" && (
                      <strong className="whitespace-nowrap">{money(dish.price)}</strong>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="py-8 text-center text-muted-foreground">No sales yet.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Menu by category</CardTitle>
          </CardHeader>
          <CardContent>
            {data.categories.length ? (
              <ul className="space-y-2">
                {data.categories.map((c) => (
                  <li key={c.name} className="flex justify-between gap-3">
                    <span>{c.name}</span>
                    <strong>{c.count}</strong>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">No active menu items yet.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Recent reservations</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.recentReservations.length ? (
              data.recentReservations.map((b) => (
                <div key={b.id} className="flex flex-wrap justify-between gap-2 border-b pb-2">
                  <span>{b.name} · {b.guests} guests</span>
                  <span className="text-sm text-muted-foreground">
                    {b.date} {String(b.time).slice(0, 5)} · {b.status}
                  </span>
                </div>
              ))
            ) : (
              <p className="text-muted-foreground">No reservations yet.</p>
            )}
            <Button asChild variant="outline" className="min-h-11">
              <Link to="/69/reservations">Manage reservations</Link>
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* SEO & Indexing Tools */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg flex items-center gap-2">
            <Search className="h-5 w-5" />
            SEO & Indexing
          </CardTitle>
          <CardDescription>
            Monitor and submit your sitemap to search engines.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid sm:grid-cols-3 gap-3">
            <Button asChild variant="outline" className="h-auto py-3 justify-start">
              <Link to="/69/seo">
                <FileCode className="h-4 w-4 mr-2 shrink-0" />
                <span className="flex-1 text-left">
                  <span className="block font-medium">SEO Health Check</span>
                  <span className="block text-xs text-muted-foreground">Sitemap & robots.txt status</span>
                </span>
              </Link>
            </Button>
            <Button asChild variant="outline" className="h-auto py-3 justify-start">
              <a
                href="https://search.google.com/search-console/sitemaps?resource_id=https%3A%2F%2Fbellyfull.lovable.app%2F"
                target="_blank"
                rel="noopener noreferrer"
              >
                <Globe className="h-4 w-4 mr-2 shrink-0" />
                <span className="flex-1 text-left">
                  <span className="block font-medium">Google Search Console</span>
                  <span className="block text-xs text-muted-foreground">Submit sitemap</span>
                </span>
                <ExternalLink className="h-3 w-3 ml-2 shrink-0 opacity-60" />
              </a>
            </Button>
            <Button asChild variant="outline" className="h-auto py-3 justify-start">
              <a
                href="https://www.bing.com/webmasters/sitemaps?siteUrl=https://bellyfull.lovable.app"
                target="_blank"
                rel="noopener noreferrer"
              >
                <Globe className="h-4 w-4 mr-2 shrink-0" />
                <span className="flex-1 text-left">
                  <span className="block font-medium">Bing Webmaster Tools</span>
                  <span className="block text-xs text-muted-foreground">Submit sitemap</span>
                </span>
                <ExternalLink className="h-3 w-3 ml-2 shrink-0 opacity-60" />
              </a>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
export default Dashboard;
