import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { formatRange, useOpeningStatus } from "@/hooks/useOpeningStatus";
import { publicQueryKeys } from "@/hooks/usePublicData";
import {
  defaultSiteSettings,
  mergeSiteSettings,
  type SiteSettings,
} from "@/lib/siteSettings";

export type { SiteSettings };

/**
 * Shared site_settings query — About, Location and Footer previously
 * each fetched the whole table on mount.
 */
export const useSiteSettings = () => {
  const { data, isLoading } = useQuery({
    queryKey: publicQueryKeys.siteSettings,
    queryFn: async (): Promise<SiteSettings> => {
      const { data, error } = await supabase
        .from("site_settings")
        .select("key, value");
      if (error) {
        console.error("Error fetching site settings:", error);
        return defaultSiteSettings;
      }
      return data && data.length > 0
        ? mergeSiteSettings(data)
        : defaultSiteSettings;
    },
  });
  return { settings: data ?? defaultSiteSettings, isLoading };
};

export interface OpeningHoursData {
  day_name: string;
  day_of_week: number;
  open_time: string | null;
  close_time: string | null;
  is_closed: boolean | null;
}

/**
 * Footer hours derive from the same shared opening-status query as
 * the ordering gate / Location / structured data — no second
 * opening_hours fetch, and the fallback hours apply here too.
 */
export const useOpeningHours = () => {
  const { hours, isLoading } = useOpeningStatus();
  const formattedHours = hours.map((h) => ({
    day: h.day_name,
    hours: h.is_closed ? "Closed" : formatRange(h.open_time, h.close_time),
    isClosed: h.is_closed,
  }));
  return { hours: formattedHours, isLoading };
};
