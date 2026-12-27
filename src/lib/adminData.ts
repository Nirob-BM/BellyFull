// Pure, defensive parsers/validators for admin data (deep-audit chunk C).
// DB JSON columns (orders.product_details, site_settings.value) are
// untrusted shape-wise: a hand-edited or legacy row must never crash the
// admin panel or blank out settings. Everything here is unit-tested.
import { generateSlug } from "./slug";
import { uniqueSlug } from "./adminRemaining";

// --- orders.product_details --------------------------------------------------

export interface ParsedOrderItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
  image_url: string | null;
}

const finiteNumber = (value: unknown): number | null => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
};

/**
 * Coerce unknown product_details JSON into safe order items.
 * Non-arrays -> []; entries that are not objects or have no usable
 * name are dropped; price/quantity fall back to 0 / 1 instead of NaN.
 */
export function parseOrderItems(value: unknown): ParsedOrderItem[] {
  if (!Array.isArray(value)) return [];
  const items: ParsedOrderItem[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    const name = typeof row.name === "string" ? row.name.trim() : "";
    if (!name) continue;
    const price = finiteNumber(row.price);
    const quantity = finiteNumber(row.quantity);
    items.push({
      id: typeof row.id === "string" ? row.id : "",
      name,
      price: price !== null && price >= 0 ? price : 0,
      quantity: quantity !== null && quantity > 0 ? quantity : 1,
      image_url: typeof row.image_url === "string" ? row.image_url : null,
    });
  }
  return items;
}

// --- site_settings.value -----------------------------------------------------

type Raw = Record<string, unknown>;

const asRecord = (value: unknown): Raw =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : {};

/** String field: only a real string counts; anything else -> fallback. */
const str = (raw: Raw, keys: string[], fallback: string): string => {
  for (const key of keys) {
    if (typeof raw[key] === "string") return raw[key] as string;
  }
  return fallback;
};

const bool = (raw: Raw, key: string, fallback: boolean): boolean =>
  typeof raw[key] === "boolean" ? (raw[key] as boolean) : fallback;

/** Non-negative finite number field (numeric strings from old rows accepted). */
const amount = (raw: Raw, key: string, fallback: number): number => {
  const n = finiteNumber(raw[key]);
  return n !== null && n >= 0 ? n : fallback;
};

export interface GeneralSettingsShape {
  restaurant_name: string;
  tagline: string;
  phone: string;
  email: string;
  address: string;
  google_maps_url: string;
  facebook_url: string;
  instagram_url: string;
  twitter_url: string;
}

export function parseGeneralSettings(
  value: unknown,
  defaults: GeneralSettingsShape,
): GeneralSettingsShape {
  const raw = asRecord(value);
  return {
    restaurant_name:
      str(raw, ["restaurant_name", "restaurantName"], "").trim() || defaults.restaurant_name,
    tagline: str(raw, ["tagline"], defaults.tagline),
    phone: str(raw, ["phone"], defaults.phone),
    email: str(raw, ["email"], defaults.email),
    address: str(raw, ["address"], defaults.address),
    google_maps_url: str(raw, ["google_maps_url", "googleMapsUrl"], defaults.google_maps_url),
    facebook_url: str(raw, ["facebook_url", "facebookUrl"], defaults.facebook_url),
    instagram_url: str(raw, ["instagram_url", "instagramUrl"], defaults.instagram_url),
    twitter_url: str(raw, ["twitter_url", "twitterUrl"], defaults.twitter_url),
  };
}

export interface PaymentSettingsShape {
  bkash_number: string;
  nagad_number: string;
  cod_enabled: boolean;
  // Preserved across admin saves: get_public_payment_info() reads these,
  // so dropping unknown keys here would silently reset them to "personal".
  bkash_type?: string;
  nagad_type?: string;
}

export function parsePaymentSettings(
  value: unknown,
  defaults: PaymentSettingsShape,
): PaymentSettingsShape {
  const raw = asRecord(value);
  const parsed: PaymentSettingsShape = {
    bkash_number: str(raw, ["bkash_number"], defaults.bkash_number),
    nagad_number: str(raw, ["nagad_number"], defaults.nagad_number),
    cod_enabled: bool(raw, "cod_enabled", defaults.cod_enabled),
  };
  if (raw.bkash_type === "personal" || raw.bkash_type === "merchant") {
    parsed.bkash_type = raw.bkash_type;
  }
  if (raw.nagad_type === "personal" || raw.nagad_type === "merchant") {
    parsed.nagad_type = raw.nagad_type;
  }
  return parsed;
}

export interface DeliverySettingsShape {
  enabled: boolean;
  delivery_charge: number;
  min_order_amount: number;
  delivery_areas: string[];
}

export function parseDeliverySettings(
  value: unknown,
  defaults: DeliverySettingsShape,
): DeliverySettingsShape {
  const raw = asRecord(value);
  const areas = Array.isArray(raw.delivery_areas)
    ? raw.delivery_areas.filter(
        (a): a is string => typeof a === "string" && a.trim() !== "",
      )
    : [];
  return {
    enabled: bool(raw, "enabled", defaults.enabled),
    delivery_charge: amount(raw, "delivery_charge", defaults.delivery_charge),
    min_order_amount: amount(raw, "min_order_amount", defaults.min_order_amount),
    delivery_areas: areas.length > 0 ? areas : [...defaults.delivery_areas],
  };
}

// --- category slug -----------------------------------------------------------

/**
 * Slug for a category name. Bangla-only names have no ASCII slug, so fall
 * back to `category-<suffix>`; the result is made unique against existing
 * slugs (excluding the category being edited, whose slug may be kept).
 */
export function slugForCategory(
  name: string,
  existingSlugs: Iterable<string>,
  fallbackSuffix: string,
): string {
  const base = generateSlug(name) || `category-${fallbackSuffix}`;
  return uniqueSlug(base, existingSlugs);
}

// --- coupon form -------------------------------------------------------------

export interface CouponFormValues {
  code: string;
  discountType: string;
  discountValue: string;
  minSubtotal: string;
  maxDiscount: string;
  expiresAt: string;
  usageLimit: string;
}

export interface CouponInsertPayload {
  code: string;
  discount_type: "percent" | "fixed";
  discount_value: number;
  min_subtotal: number;
  max_discount: number | null;
  expires_at: string | null;
  usage_limit: number | null;
}

export type CouponValidation =
  | { ok: true; payload: CouponInsertPayload }
  | { ok: false; title: string; description: string };

const invalid = (title: string, description: string): CouponValidation => ({
  ok: false,
  title,
  description,
});

/** Validate every coupon field; NaN/Infinity/negatives never reach the DB. */
export function validateCouponForm(form: CouponFormValues): CouponValidation {
  const code = form.code.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{2,63}$/.test(code)) {
    return invalid("Invalid code", "Use 3-64 letters, numbers, - or _.");
  }
  if (form.discountType !== "percent" && form.discountType !== "fixed") {
    return invalid("Invalid discount type", "Choose percent or fixed amount.");
  }
  const value = Number(form.discountValue);
  if (
    form.discountValue.trim() === "" ||
    !Number.isFinite(value) ||
    value <= 0 ||
    (form.discountType === "percent" && value > 100)
  ) {
    return invalid(
      "Invalid discount",
      "Percent must be 1-100; fixed amount must be above 0.",
    );
  }
  const minSubtotal = form.minSubtotal.trim() === "" ? 0 : Number(form.minSubtotal);
  if (!Number.isFinite(minSubtotal) || minSubtotal < 0) {
    return invalid("Invalid minimum subtotal", "Minimum subtotal must be 0 or more.");
  }
  let maxDiscount: number | null = null;
  if (form.maxDiscount.trim() !== "") {
    maxDiscount = Number(form.maxDiscount);
    if (!Number.isFinite(maxDiscount) || maxDiscount <= 0) {
      return invalid("Invalid max discount", "Max discount cap must be above 0, or left empty.");
    }
  }
  let usageLimit: number | null = null;
  if (form.usageLimit.trim() !== "") {
    const parsed = Number(form.usageLimit);
    if (!Number.isFinite(parsed) || parsed < 1 || !Number.isInteger(parsed)) {
      return invalid("Invalid usage limit", "Usage limit must be a whole number of 1 or more, or left empty.");
    }
    usageLimit = parsed;
  }
  let expiresAt: string | null = null;
  if (form.expiresAt.trim() !== "") {
    const when = new Date(form.expiresAt);
    if (Number.isNaN(when.getTime())) {
      return invalid("Invalid expiry", "Choose a valid expiry date and time, or leave it empty.");
    }
    expiresAt = when.toISOString();
  }
  return {
    ok: true,
    payload: {
      code,
      discount_type: form.discountType,
      discount_value: value,
      min_subtotal: minSubtotal,
      max_discount: maxDiscount,
      expires_at: expiresAt,
      usage_limit: usageLimit,
    },
  };
}
