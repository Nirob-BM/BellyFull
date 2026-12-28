/**
 * Pure helpers for the public frontend (unit-tested in
 * tests/publicSliceB.test.ts). No env/DOM access here so tests can import
 * this module directly.
 */

/** Normalize a Bangladeshi phone value to a tel: href without double +88. */
export function telHref(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^0-9]/g, "");
  if (digits.length < 7) return null;
  if (digits.startsWith("880")) return `tel:+${digits}`;
  if (digits.startsWith("0")) return `tel:+88${digits}`;
  if (digits.startsWith("88")) return `tel:+${digits}`;
  return `tel:+${digits}`;
}

/** Only http(s) URLs may be rendered as external links / iframe sources. */
export function safeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

/** Valid-looking email for a mailto: href, otherwise null (render as text). */
export function mailtoHref(email: string | null | undefined): string | null {
  if (!email) return null;
  const trimmed = email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? `mailto:${trimmed}` : null;
}

/**
 * A maps *link* (not the embed iframe URL): embed URLs 404/blank when
 * opened as a page, so derive a search link from the address instead.
 */
export function googleMapsLink(
  mapsUrl: string | null | undefined,
  address: string,
): string {
  const safe = safeHttpUrl(mapsUrl);
  if (safe && !/\/maps\/embed/i.test(safe)) return safe;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

/** Embed URL is only trusted when it is an https Google Maps embed. */
export function googleMapsEmbedUrl(
  mapsUrl: string | null | undefined,
): string | null {
  const safe = safeHttpUrl(mapsUrl);
  if (!safe) return null;
  try {
    const { hostname, pathname } = new URL(safe);
    const isGoogle =
      hostname === "www.google.com" || hostname.endsWith(".google.com") ||
      hostname === "maps.google.com";
    return isGoogle && /\/maps\/embed/i.test(pathname) ? safe : null;
  } catch {
    return null;
  }
}

/**
 * Responsive srcSet for Supabase Storage public images via the render
 * (image-transform) endpoint. Returns undefined for non-Supabase URLs.
 * Callers must keep the original URL as `src` and drop the srcSet on
 * error (BlurImage does), so a project without transforms enabled still
 * shows the original photo instead of a broken image.
 */
export function supabaseImageSrcSet(
  url: string | null | undefined,
  widths: number[] = [320, 480, 720, 960],
): string | undefined {
  if (!url) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (!parsed.hostname.endsWith(".supabase.co")) return undefined;
  const objectMarker = "/storage/v1/object/public/";
  const renderMarker = "/storage/v1/render/image/public/";
  let renderPath: string;
  if (parsed.pathname.includes(objectMarker)) {
    renderPath = parsed.pathname.replace(objectMarker, renderMarker);
  } else if (parsed.pathname.includes(renderMarker)) {
    renderPath = parsed.pathname;
  } else {
    return undefined;
  }
  return widths
    .map((width) => {
      const params = new URLSearchParams({
        width: String(width),
        quality: "75",
        resize: "cover",
      });
      return `${parsed.origin}${renderPath}?${params.toString()} ${width}w`;
    })
    .join(", ");
}

/** Timestamp for "newest" sorting; NaN-safe (missing/invalid = oldest). */
export function createdAtTime(item: {
  created_at?: string | null;
}): number {
  const time = item.created_at ? Date.parse(item.created_at) : NaN;
  return Number.isFinite(time) ? time : 0;
}

/** Asia/Dhaka calendar date (YYYY-MM-DD) for a given instant. */
export function dhakaDateString(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Asia/Dhaka wall-clock time (HH:MM, 24h) for a given instant. */
export function dhakaTimeString(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
}

export interface ReservationInput {
  name: string;
  phone: string;
  email: string;
  date: string;
  time: string;
  guests: string;
  special_requests?: string;
}

/**
 * Reservation validation shared by the form (no zod needed on the home
 * page). Returns the first error message, or null when valid. Dates and
 * times are judged in Asia/Dhaka — the restaurant's timezone — not the
 * visitor's, and "10+" guests must be captured as an exact count by the
 * caller (see Reservation.tsx) instead of being silently stored as 10.
 */
export function validateReservation(
  input: ReservationInput,
  now: Date = new Date(),
): string | null {
  const name = input.name.trim();
  if (name.length < 2) return "Name must be at least 2 characters";
  if (name.length > 100) return "Name is too long";

  const phoneDigits = input.phone.replace(/[^0-9]/g, "");
  const phoneOk =
    /^01[3-9]\d{8}$/.test(phoneDigits) ||
    /^8801[3-9]\d{8}$/.test(phoneDigits);
  if (!phoneOk) {
    return "Please enter a valid Bangladeshi mobile number (e.g. 01712345678)";
  }

  const email = input.email.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) {
    return "Please enter a valid email";
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return "Please select a date";
  const today = dhakaDateString(now);
  if (input.date < today) return "Please choose a date that is not in the past";
  const maxDate = dhakaDateString(new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000));
  if (input.date > maxDate) return "Reservations can be made up to 60 days ahead";

  if (!/^\d{2}:\d{2}$/.test(input.time)) return "Please select a time";
  if (input.date === today && input.time <= dhakaTimeString(now)) {
    return "Please choose a time later today, or pick another date";
  }

  const guests = Number(input.guests);
  if (!Number.isInteger(guests) || guests < 1 || guests > 50) {
    return "Please select the number of guests (1-50)";
  }

  if ((input.special_requests ?? "").length > 500) {
    return "Special requests must be less than 500 characters";
  }
  return null;
}
