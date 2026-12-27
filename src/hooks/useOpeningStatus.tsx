import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  parseHolidayClosures, holidayOn, dhakaDayKey, addDaysToKey,
  type HolidayClosure,
} from "@/lib/adminRemaining";
import {
  FALLBACK_OPENING_HOURS,
  parseTimeToMinutes,
  formatMinutes,
  formatRange,
  type OpeningHourRow,
} from "@/lib/openingHours";
import { publicQueryKeys, useRealtimeInvalidation } from "@/hooks/usePublicData";

export type { OpeningHourRow };
export { parseTimeToMinutes, formatMinutes, formatRange };

const TIME_ZONE = "Asia/Dhaka";

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** Current day index (0=Sunday) and minutes-of-day in the restaurant's timezone. */
const getLocalNow = (now: Date) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const day = weekdayMap[get("weekday")] ?? now.getDay();
  const hour = parseInt(get("hour"), 10) % 24;
  const minute = parseInt(get("minute"), 10);
  return { day, minutes: hour * 60 + minute };
};

export interface OpeningStatus {
  hours: OpeningHourRow[];
  isLoading: boolean;
  /** True while the restaurant is currently serving. */
  isOpen: boolean;
  /** Today's display string, e.g. "11:00 AM – 11:00 PM" or "Closed". */
  todayLabel: string;
  todayIndex: number;
  /** Human text like "Opens Saturday at 11:00 AM" — null while open or unknown. */
  nextOpeningLabel: string | null;
  /** "Closing at 11:00 PM" while open. */
  closingLabel: string | null;
}

const NO_HOURS: OpeningHourRow[] = [];
const NO_HOLIDAYS: HolidayClosure[] = [];

interface OpeningStatusData {
  hours: OpeningHourRow[];
  holidays: HolidayClosure[];
}

/**
 * One shared query + one realtime channel for every consumer
 * (header, banner, cart, menu, location, footer, checkout…).
 * Previously each instance fetched opening_hours + site_settings and
 * opened its own "opening-hours-status" channel.
 */
const fetchOpeningStatus = async (): Promise<OpeningStatusData> => {
  const [hoursResult, holidayResult] = await Promise.all([
    supabase
      .from("opening_hours")
      .select("day_of_week, day_name, open_time, close_time, is_closed")
      .order("day_of_week"),
    // Holiday closures live in site_settings (public-read after the
    // item-6 SQL adds the key to the allowlist; before that this simply
    // returns nothing for visitors and weekly hours apply as before).
    supabase
      .from("site_settings")
      .select("value")
      .eq("key", "holiday_closures")
      .maybeSingle(),
  ]);
  if (hoursResult.error) {
    console.error("Error fetching opening hours:", hoursResult.error);
  }
  const rows = (hoursResult.data as OpeningHourRow[] | null) ?? [];
  return {
    // Empty/error: canonical fallback so footer, Location, ordering
    // gate and structured data still agree on the same hours.
    hours: rows.length > 0 ? rows : FALLBACK_OPENING_HOURS,
    holidays: parseHolidayClosures(holidayResult.data?.value),
  };
};

export const useOpeningStatus = (): OpeningStatus => {
  useRealtimeInvalidation(
    "opening-hours-status",
    ["opening_hours", "site_settings"],
    [publicQueryKeys.openingStatus, publicQueryKeys.siteSettings],
  );
  const { data, isLoading } = useQuery({
    queryKey: publicQueryKeys.openingStatus,
    queryFn: fetchOpeningStatus,
  });
  const hours = data?.hours ?? NO_HOURS;
  const holidays = data?.holidays ?? NO_HOLIDAYS;
  const [now, setNow] = useState(() => new Date());

  // Re-evaluate every 30 seconds so the status flips without a reload.
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    const onVisible = () => setNow(new Date());
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return useMemo(() => {
    const { day: todayIndex, minutes } = getLocalNow(now);
    const todayKey = dhakaDayKey(now);
    const todayHoliday = holidayOn(todayKey, holidays);
    const yesterdayHoliday = holidayOn(addDaysToKey(todayKey, -1), holidays);
    const byDay = new Map<number, OpeningHourRow>();
    hours.forEach((h) => byDay.set(h.day_of_week, h));

    const windowFor = (dayIndex: number) => {
      const row = byDay.get(dayIndex);
      if (!row || row.is_closed) return null;
      const open = parseTimeToMinutes(row.open_time);
      const close = parseTimeToMinutes(row.close_time);
      if (open === null || close === null) return null;
      // Support windows that run past midnight (e.g. 6 PM – 2 AM).
      return { open, close: close <= open ? close + 1440 : close };
    };

    const today = windowFor(todayIndex);
    const yesterday = windowFor((todayIndex + 6) % 7);

    let isOpen = false;
    let closesAt: number | null = null;
    if (!todayHoliday && today && minutes >= today.open && minutes < today.close) {
      isOpen = true;
      closesAt = today.close;
    } else if (!yesterdayHoliday && yesterday && yesterday.close > 1440 && minutes < yesterday.close - 1440) {
      // Still inside last night's late window.
      isOpen = true;
      closesAt = yesterday.close - 1440;
    }

    let nextOpeningLabel: string | null = null;
    if (!isOpen && hours.length > 0) {
      for (let offset = 0; offset < 14; offset++) {
        const dayIndex = (todayIndex + offset) % 7;
        if (holidayOn(addDaysToKey(todayKey, offset), holidays)) continue;
        const w = windowFor(dayIndex);
        if (!w) continue;
        if (offset === 0 && minutes >= w.open) continue;
        const label =
          offset === 0
            ? "today"
            : offset === 1
              ? "tomorrow"
              : `on ${byDay.get(dayIndex)?.day_name || DAY_NAMES[dayIndex]}`;
        nextOpeningLabel = `Opens ${label} at ${formatMinutes(w.open)}`;
        break;
      }
    }

    const todayRow = byDay.get(todayIndex);
    const todayLabel = todayHoliday
      ? `Closed today${todayHoliday.label ? ` (${todayHoliday.label})` : " (holiday)"}`
      : !todayRow || todayRow.is_closed
        ? "Closed today"
        : formatRange(todayRow.open_time, todayRow.close_time);

    return {
      hours,
      isLoading,
      isOpen,
      todayLabel,
      todayIndex,
      nextOpeningLabel,
      closingLabel: isOpen && closesAt !== null ? `Closes at ${formatMinutes(closesAt)}` : null,
    };
  }, [hours, holidays, isLoading, now]);
};
