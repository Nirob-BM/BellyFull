/**
 * Pure checkout helpers (validation, formatting, draft/receipt storage
 * shapes, coupon math, RPC-fallback detection). Kept side-effect free so
 * they are unit-tested in tests/checkout.test.ts. The server
 * (create_order RPC) stays authoritative for prices/discounts.
 */

// ---------------------------------------------------------------- phones
/** Normalize a Bangladeshi mobile to 01XXXXXXXXX, or null if invalid. */
export function normalizeBdPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("880")) digits = digits.slice(2); // 8801... -> 01...
  else if (digits.startsWith("80") && digits.length === 12) digits = digits.slice(1);
  return /^01[3-9]\d{8}$/.test(digits) ? digits : null;
}

export const isValidBdPhone = (raw: string | null | undefined): boolean =>
  normalizeBdPhone(raw) !== null;

// ---------------------------------------------------------------- money
/** ৳400 for whole taka, ৳400.50 when paisa matter; thousands separated. */
export function formatPrice(amount: number): string {
  const n = Number.isFinite(amount) ? amount : 0;
  const rounded = Math.round(n * 100) / 100;
  const text = Number.isInteger(rounded)
    ? rounded.toLocaleString("en-IN")
    : rounded.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `৳${text}`;
}

// ---------------------------------------------------------------- order id
/** Short human order id: first block of the UUID, upper-cased (8 chars). */
export function shortOrderId(orderId: string | null | undefined): string {
  if (!orderId) return "";
  return orderId.replace(/-/g, "").slice(0, 8).toUpperCase();
}

// ------------------------------------------------- RPC fallback detection
/**
 * True when a Supabase RPC error means "this function/overload does not
 * exist yet" — i.e. the checkout migration SQL has not been run. Only
 * then may the client retry the old create_order signature; any other
 * error is a real rejection and must surface.
 */
export function isMissingRpcError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: string; message?: string; details?: string; hint?: string };
  if (e.code === "PGRST202" || e.code === "42883") return true;
  const text = `${e.message ?? ""} ${e.details ?? ""} ${e.hint ?? ""}`.toLowerCase();
  return (
    text.includes("could not find the function") ||
    (text.includes("function") && text.includes("does not exist"))
  );
}

// ------------------------------------------------------------ validation
export interface CheckoutFieldValues {
  fullName: string;
  phone: string;
  email: string;
  deliveryAddress: string;
  deliveryArea: string;
  orderNote: string;
  transactionId: string;
  senderPhone: string;
  scheduledFor: string; // datetime-local value or ""
}

export type CheckoutErrors = Partial<Record<keyof CheckoutFieldValues, string>>;

export function validateScheduledFor(value: string, now = new Date()): string | null {
  if (!value) return null;
  const when = new Date(value);
  if (Number.isNaN(when.getTime())) return "Pick a valid date and time.";
  if (when.getTime() < now.getTime() + 15 * 60_000)
    return "Scheduled time must be at least 15 minutes from now.";
  if (when.getTime() > now.getTime() + 7 * 24 * 60 * 60_000)
    return "You can schedule at most 7 days ahead.";
  return null;
}

export function validateCheckoutFields(
  v: CheckoutFieldValues,
  opts: { deliveryType: "pickup" | "delivery"; paymentMethod: string | null; requirePaymentFields?: boolean },
): CheckoutErrors {
  const errors: CheckoutErrors = {};
  const name = v.fullName.trim();
  if (name.length < 2 || !/[\p{L}]/u.test(name))
    errors.fullName = "Enter your full name (at least 2 characters).";
  else if (name.length > 100) errors.fullName = "Name is too long.";
  if (!isValidBdPhone(v.phone))
    errors.phone = "Enter a valid Bangladeshi mobile number, e.g. 01712345678.";
  if (v.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email.trim()))
    errors.email = "Enter a valid email address, or leave it empty.";
  if (opts.deliveryType === "delivery") {
    const address = v.deliveryAddress.trim();
    if (!address) errors.deliveryAddress = "Enter your delivery address.";
    else if (address.length < 10)
      errors.deliveryAddress =
        "Enter a fuller delivery address (house/road/area), at least 10 characters.";
    else if (address.length > 500) errors.deliveryAddress = "Address is too long.";
    if (!v.deliveryArea.trim()) errors.deliveryArea = "Choose your delivery area.";
  }
  if (v.orderNote.trim().length > 500) errors.orderNote = "Order note is too long (max 500 characters).";
  const sched = validateScheduledFor(v.scheduledFor);
  if (sched) errors.scheduledFor = sched;
  if (opts.requirePaymentFields && (opts.paymentMethod === "bkash" || opts.paymentMethod === "nagad")) {
    if (!v.transactionId.trim()) errors.transactionId = "Enter the Transaction ID from your payment SMS.";
    else if (!/^[A-Za-z0-9][A-Za-z0-9._-]{3,99}$/.test(v.transactionId.trim()))
      errors.transactionId = "That Transaction ID does not look valid. Please check it.";
    if (!isValidBdPhone(v.senderPhone))
      errors.senderPhone = "Enter the mobile number you sent the money from (e.g. 01712345678).";
  }
  return errors;
}

// ---------------------------------------------------------------- coupon
export interface CouponQuote {
  code: string;
  discount: number;
}

/** Mirror of the server coupon math, for display only. */
export function computeCouponDiscount(
  subtotal: number,
  coupon: { discount_type: string; discount_value: number; max_discount?: number | null; min_subtotal?: number | null },
): number {
  if (coupon.min_subtotal != null && subtotal < coupon.min_subtotal) return 0;
  let discount =
    coupon.discount_type === "percent"
      ? (subtotal * Math.min(Math.max(coupon.discount_value, 0), 100)) / 100
      : Math.max(coupon.discount_value, 0);
  if (coupon.max_discount != null && coupon.max_discount > 0)
    discount = Math.min(discount, coupon.max_discount);
  discount = Math.min(discount, subtotal);
  return Math.round(discount * 100) / 100;
}

// ------------------------------------------------------- draft & receipt
export const CHECKOUT_DRAFT_KEY = "bellyfull_checkout_draft_v1";
export const LAST_ORDER_KEY = "bellyfull_last_order_v1";

/** Draft persisted across refresh. Never contains transaction/sender data. */
export interface CheckoutDraft {
  fullName: string;
  phone: string;
  email: string;
  deliveryAddress: string;
  deliveryArea: string;
  orderNote: string;
  deliveryType: "pickup" | "delivery";
}

export function sanitizeCheckoutDraft(raw: unknown): CheckoutDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  const str = (k: string, max: number) =>
    typeof d[k] === "string" ? (d[k] as string).slice(0, max) : "";
  return {
    fullName: str("fullName", 100),
    phone: str("phone", 20),
    email: str("email", 254),
    deliveryAddress: str("deliveryAddress", 500),
    deliveryArea: str("deliveryArea", 100),
    orderNote: str("orderNote", 500),
    deliveryType: d.deliveryType === "delivery" ? "delivery" : "pickup",
  };
}

export interface LastOrderReceipt {
  orderId?: string;
  items: { id: string; name: string; price: number; quantity: number }[];
  subtotal: number;
  deliveryCharge: number;
  discount: number;
  couponCode?: string;
  total: number;
  deliveryType: "pickup" | "delivery";
  address: string;
  area: string;
  customerName: string;
  phone: string;
  paymentMethod: "bkash" | "nagad" | "cod" | "whatsapp";
  orderNote?: string;
  scheduledFor?: string;
  placedAt: string;
}

export function sanitizeLastOrder(raw: unknown): LastOrderReceipt | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.items) || o.items.length === 0) return null;
  const items = o.items.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const i = entry as Record<string, unknown>;
    const name = typeof i.name === "string" ? i.name.slice(0, 200) : "";
    const price = Number(i.price);
    const quantity = Math.floor(Number(i.quantity));
    if (!name || !Number.isFinite(price) || price < 0 || !Number.isFinite(quantity) || quantity < 1)
      return [];
    return [{ id: typeof i.id === "string" ? i.id : name, name, price, quantity: Math.min(quantity, 20) }];
  });
  if (items.length === 0) return null;
  const num = (k: string) => {
    const n = Number(o[k]);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };
  const str = (k: string, max = 500) =>
    typeof o[k] === "string" ? (o[k] as string).slice(0, max) : "";
  const pm = o.paymentMethod;
  return {
    orderId: str("orderId", 64) || undefined,
    items,
    subtotal: num("subtotal"),
    deliveryCharge: num("deliveryCharge"),
    discount: num("discount"),
    couponCode: str("couponCode", 64) || undefined,
    total: num("total"),
    deliveryType: o.deliveryType === "delivery" ? "delivery" : "pickup",
    address: str("address"),
    area: str("area", 100),
    customerName: str("customerName", 100),
    phone: str("phone", 20),
    paymentMethod: pm === "bkash" || pm === "nagad" || pm === "whatsapp" ? pm : "cod",
    orderNote: str("orderNote") || undefined,
    scheduledFor: str("scheduledFor", 64) || undefined,
    placedAt: str("placedAt", 64) || new Date(0).toISOString(),
  };
}

// ------------------------------------------------------------- tracking
export const TRACKING_STEPS = [
  { key: "pending", label: "Order received" },
  { key: "approved", label: "Confirmed" },
  { key: "preparing", label: "Preparing" },
  { key: "ready_or_out", label: "Ready / On the way" },
  { key: "delivered", label: "Delivered" },
] as const;

/** Index into TRACKING_STEPS for a status, or -1 for rejected/unknown. */
export function trackingStepIndex(status: string | null | undefined): number {
  switch (status) {
    case "pending": return 0;
    case "approved": return 1;
    case "preparing": return 2;
    case "ready_for_pickup":
    case "out_for_delivery": return 3;
    case "delivered": return 4;
    default: return -1;
  }
}
