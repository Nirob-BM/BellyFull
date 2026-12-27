/**
 * Opening-hours single source of truth for the public site.
 *
 * Live rows come from the `opening_hours` table (admin-editable) and are
 * shared through useOpeningStatus; the footer, Location section, ordering
 * gate and the Restaurant structured data all read that same query.
 * FALLBACK_OPENING_HOURS is only used when the table returns nothing
 * (offline / RLS / empty), so every surface still agrees instead of the
 * footer going blank while structured data claims different hours.
 *
 * Canonical hours (owner-confirmed, matches the live footer):
 *   Saturday–Thursday 12:00 PM – 10:30 PM, Friday 2:00 PM – 10:30 PM.
 */

export interface OpeningHourRow {
  day_of_week: number; // 0 = Sunday … 6 = Saturday
  day_name: string;
  open_time: string | null;
  close_time: string | null;
  is_closed: boolean | null;
}

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export const FALLBACK_OPENING_HOURS: OpeningHourRow[] = DAY_NAMES.map(
  (day_name, day_of_week) => ({
    day_of_week,
    day_name,
    open_time: day_of_week === 5 ? "14:00" : "12:00",
    close_time: "22:30",
    is_closed: false,
  }),
);

/** Parse "11:00", "11:00:00", "11:00 AM", "11 PM" into minutes from midnight. */
export const parseTimeToMinutes = (value: string | null): number | null => {
  if (!value) return null;
  const match = value
    .trim()
    .toLowerCase()
    .match(/^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(am|pm)?$/);
  if (!match) return null;
  let hours = parseInt(match[1], 10);
  const minutes = match[2] ? parseInt(match[2], 10) : 0;
  const suffix = match[3];
  if (suffix === "pm" && hours < 12) hours += 12;
  if (suffix === "am" && hours === 12) hours = 0;
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
};

export const formatMinutes = (minutes: number): string => {
  const normalized = ((minutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalized / 60);
  const m = normalized % 60;
  const suffix = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${m.toString().padStart(2, "0")} ${suffix}`;
};

export const formatRange = (open: string | null, close: string | null): string => {
  const o = parseTimeToMinutes(open);
  const c = parseTimeToMinutes(close);
  if (o === null || c === null) return "Closed";
  return `${formatMinutes(o)} – ${formatMinutes(c)}`;
};

const toSchemaTime = (value: string | null): string | null => {
  const minutes = parseTimeToMinutes(value);
  if (minutes === null) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`;
};

export interface OpeningHoursSpecification {
  "@type": "OpeningHoursSpecification";
  dayOfWeek: string[];
  opens: string;
  closes: string;
}

/**
 * Build schema.org openingHoursSpecification from the same rows the
 * footer renders, grouping days that share open/close times.
 */
export function buildOpeningHoursSpecification(
  rows: OpeningHourRow[],
): OpeningHoursSpecification[] {
  const groups = new Map<string, OpeningHoursSpecification>();
  const sorted = [...rows].sort((a, b) => a.day_of_week - b.day_of_week);
  for (const row of sorted) {
    if (row.is_closed) continue;
    const opens = toSchemaTime(row.open_time);
    const closes = toSchemaTime(row.close_time);
    const day = DAY_NAMES[row.day_of_week];
    if (!opens || !closes || !day) continue;
    const key = `${opens}-${closes}`;
    const existing = groups.get(key);
    if (existing) existing.dayOfWeek.push(day);
    else
      groups.set(key, {
        "@type": "OpeningHoursSpecification",
        dayOfWeek: [day],
        opens,
        closes,
      });
  }
  return [...groups.values()];
}
