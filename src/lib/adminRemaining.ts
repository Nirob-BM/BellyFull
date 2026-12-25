// Pure helpers for admin item 6 (remaining admin features).
// Everything here is framework-free so it can be unit-tested directly.
import { generateSlug } from "./slug";

export const DHAKA_TZ = "Asia/Dhaka";

/** YYYY-MM-DD calendar day in Asia/Dhaka for an instant. */
export function dhakaDayKey(value: Date | string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: DHAKA_TZ, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(value));
}

/** Add days to a YYYY-MM-DD key (calendar arithmetic, timezone-safe). */
export function addDaysToKey(key: string, days: number): string {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "26 Dec 2026, 3:24 AM" in Asia/Dhaka regardless of the admin's browser TZ. */
export function formatDhakaDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: DHAKA_TZ, day: "numeric", month: "short", year: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true,
  }).format(d);
}

/**
 * Format a date-only value (YYYY-MM-DD, e.g. a reservation/event date) or an
 * ISO timestamp as a Dhaka calendar date. Date-only strings are anchored at
 * Dhaka noon so they never shift to the previous/next day.
 */
export function formatDhakaDate(value: string): string {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00+06:00`)
    : new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: DHAKA_TZ, weekday: "short", day: "numeric", month: "short", year: "numeric",
  }).format(d);
}

/** "18:30" / "18:30:00" -> "6:30 PM"; passes through anything unrecognised. */
export function formatTime12(time: string | null | undefined): string {
  if (!time) return "";
  const m = time.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m) return time;
  const h = Number(m[1]);
  if (h > 23) return time;
  const suffix = h >= 12 ? "PM" : "AM";
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${suffix}`;
}

// --- Reservations tabs -------------------------------------------------------
export type ReservationTab = "today" | "upcoming" | "past";

export function reservationTabFor(dateKey: string, todayKey: string): ReservationTab {
  if (dateKey === todayKey) return "today";
  return dateKey > todayKey ? "upcoming" : "past";
}

// --- Customers sort ----------------------------------------------------------
export type CustomerSort = "spent" | "orders" | "last" | "name";
export interface SortableCustomer {
  name: string; spent: number; last: string; orders: unknown[];
}
export function sortCustomers<T extends SortableCustomer>(list: T[], sort: CustomerSort): T[] {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name);
  return [...list].sort((a, b) => {
    switch (sort) {
      case "spent": return b.spent - a.spent || byName(a, b);
      case "orders": return b.orders.length - a.orders.length || b.spent - a.spent || byName(a, b);
      case "last": return b.last.localeCompare(a.last) || byName(a, b);
      case "name": return byName(a, b);
    }
  });
}

// --- Media filter + pagination ----------------------------------------------
export type MediaTypeFilter = "all" | "image" | "video" | "document" | "other";
export function mediaTypeGroup(type: string): Exclude<MediaTypeFilter, "all"> {
  const t = (type || "").toLowerCase();
  if (t === "image" || t.startsWith("image/")) return "image";
  if (t === "video" || t.startsWith("video/")) return "video";
  if (t === "application" || t === "document" || t.startsWith("application/")) return "document";
  return "other";
}
export function paginate<T>(list: T[], page: number, pageSize: number) {
  const pageCount = Math.max(1, Math.ceil(list.length / pageSize));
  const safePage = Math.min(Math.max(0, page), pageCount - 1);
  return {
    pageItems: list.slice(safePage * pageSize, safePage * pageSize + pageSize),
    pageCount, safePage,
  };
}

// --- Opening hours: copy-to-all + holiday closures ---------------------------
export interface HourLike {
  id: string; open_time: string | null; close_time: string | null; is_closed: boolean | null;
}
export function copyHoursToAll<T extends HourLike>(hours: T[], sourceId: string): T[] {
  const src = hours.find((h) => h.id === sourceId);
  if (!src) return hours;
  return hours.map((h) => ({
    ...h, open_time: src.open_time, close_time: src.close_time, is_closed: src.is_closed,
  }));
}

export interface HolidayClosure { date: string; label: string; }
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Parse the site_settings `holiday_closures` JSON value defensively. */
export function parseHolidayClosures(value: unknown): HolidayClosure[] {
  const raw = (value as { dates?: unknown })?.dates;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: HolidayClosure[] = [];
  for (const entry of raw) {
    const date = (entry as HolidayClosure)?.date;
    if (typeof date !== "string" || !DATE_KEY_RE.test(date) || seen.has(date)) continue;
    seen.add(date);
    const label = (entry as HolidayClosure)?.label;
    out.push({ date, label: typeof label === "string" ? label.trim().slice(0, 80) : "" });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export function holidayOn(dateKey: string, holidays: HolidayClosure[]): HolidayClosure | null {
  return holidays.find((h) => h.date === dateKey) || null;
}

export function addHoliday(
  holidays: HolidayClosure[], date: string, label: string,
): { list: HolidayClosure[]; error: string | null } {
  if (!DATE_KEY_RE.test(date)) return { list: holidays, error: "Choose a valid date." };
  if (holidays.some((h) => h.date === date)) {
    return { list: holidays, error: "That date is already a holiday closure." };
  }
  const list = [...holidays, { date, label: label.trim().slice(0, 80) }]
    .sort((a, b) => a.date.localeCompare(b.date));
  return { list, error: null };
}

// --- Blog slug ---------------------------------------------------------------
/**
 * Slug for a post title. Bangla-only titles produce no ASCII slug, so fall
 * back to `post-<date>` (suffix supplied by caller for testability).
 */
export function slugForTitle(title: string, fallbackSuffix: string): string {
  return generateSlug(title) || `post-${fallbackSuffix}`;
}

/** Make a slug unique against existing slugs by appending -2, -3, ... */
export function uniqueSlug(base: string, existing: Iterable<string>): string {
  const taken = new Set(existing);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

// --- Menu duplicate ----------------------------------------------------------
export interface DuplicatableMenuItem {
  name: string; description: string | null; price: number; category: string;
  image_url: string | null; images: string[] | null;
  is_popular: boolean | null; is_spicy: boolean | null; is_veg: boolean | null;
  ingredients: string[] | null; allergens: string[] | null;
  spice_level: number | null; prep_time_minutes: number | null;
}
/** Insert payload for a duplicated dish: unique "(copy)" name, starts inactive. */
export function duplicateMenuItemPayload(
  item: DuplicatableMenuItem, existingNames: Iterable<string>, sortOrder: number,
) {
  const taken = new Set([...existingNames].map((n) => n.toLowerCase()));
  let name = `${item.name} (copy)`;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${item.name} (copy ${n})`;
  return {
    name,
    description: item.description,
    price: item.price,
    category: item.category,
    image_url: item.image_url,
    images: item.images,
    is_popular: item.is_popular,
    is_spicy: item.is_spicy,
    is_veg: item.is_veg,
    // Inactive until the admin reviews it, so a duplicate never goes live by accident.
    is_active: false,
    ingredients: item.ingredients,
    allergens: item.allergens,
    spice_level: item.spice_level ?? undefined,
    prep_time_minutes: item.prep_time_minutes ?? undefined,
    sort_order: sortOrder,
  };
}

// --- Print invoice -----------------------------------------------------------
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export interface InvoiceOrder {
  id: string; user_name: string; user_phone: string; user_email: string | null;
  product_details: { name: string; price: number; quantity: number }[];
  total_amount: number; payment_method: string; transaction_id: string;
  order_status: string; delivery_type: string;
  delivery_address: string | null; delivery_area: string | null; created_at: string;
}

/** Standalone printable invoice document (opened in a new window + print). */
export function buildInvoiceHtml(order: InvoiceOrder, restaurantName = "BellyFull"): string {
  const items = Array.isArray(order.product_details) ? order.product_details : [];
  const rows = items.map((i) => {
    const qty = Number(i.quantity) || 0;
    const price = Number(i.price) || 0;
    return `<tr><td>${escapeHtml(i.name)}</td><td class="n">${qty}</td>` +
      `<td class="n">৳${price}</td><td class="n">৳${qty * price}</td></tr>`;
  }).join("");
  const subtotal = items.reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.quantity) || 0), 0);
  const delivery = Math.max(0, Number(order.total_amount) - subtotal);
  return `<!doctype html><html><head><meta charset="utf-8">` +
    `<title>Invoice ${escapeHtml(order.id.slice(0, 8))}</title>` +
    `<style>body{font-family:system-ui,sans-serif;margin:32px;color:#111}` +
    `h1{margin:0 0 4px}table{width:100%;border-collapse:collapse;margin:16px 0}` +
    `th,td{border-bottom:1px solid #ddd;padding:8px;text-align:left}.n{text-align:right}` +
    `.total{font-size:18px;font-weight:700}.muted{color:#555}</style></head><body>` +
    `<h1>${escapeHtml(restaurantName)}</h1>` +
    `<p class="muted">Invoice · Order ${escapeHtml(order.id)}<br>${escapeHtml(formatDhakaDateTime(order.created_at))} (Asia/Dhaka)</p>` +
    `<p><strong>${escapeHtml(order.user_name)}</strong> · ${escapeHtml(order.user_phone)}` +
    `${order.user_email ? ` · ${escapeHtml(order.user_email)}` : ""}<br>` +
    `${escapeHtml(order.delivery_type)}${order.delivery_address ? `: ${escapeHtml(order.delivery_address)}` : ""}` +
    `${order.delivery_area ? `, ${escapeHtml(order.delivery_area)}` : ""}</p>` +
    `<table><thead><tr><th>Item</th><th class="n">Qty</th><th class="n">Price</th><th class="n">Amount</th></tr></thead>` +
    `<tbody>${rows}</tbody></table>` +
    `<p class="n">Subtotal: ৳${subtotal}${delivery ? `<br>Delivery/other: ৳${delivery}` : ""}</p>` +
    `<p class="n total">Total: ৳${escapeHtml(order.total_amount)}</p>` +
    `<p class="muted">Payment: ${escapeHtml(order.payment_method)} · TXN: ${escapeHtml(order.transaction_id)} · Status: ${escapeHtml(order.order_status.replace(/_/g, " "))}</p>` +
    `</body></html>`;
}
