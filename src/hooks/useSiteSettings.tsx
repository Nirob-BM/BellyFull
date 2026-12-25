import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { formatRange } from "@/hooks/useOpeningStatus";
import {
  defaultSiteSettings,
  mergeSiteSettings,
  type SiteSettings,
} from "@/lib/siteSettings";

export type { SiteSettings };

export const useSiteSettings = () => {
  const [settings, setSettings] = useState<SiteSettings>(defaultSiteSettings);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const { data, error } = await supabase
          .from("site_settings")
          .select("key, value");

        if (error) throw error;

        if (data && data.length > 0) {
          setSettings(mergeSiteSettings(data));
        }
      } catch (error) {
        console.error("Error fetching site settings:", error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchSettings();
  }, []);

  return { settings, isLoading };
};

export interface OpeningHoursData {
  day_name: string;
  day_of_week: number;
  open_time: string | null;
  close_time: string | null;
  is_closed: boolean | null;
}

export const useOpeningHours = () => {
  const [hours, setHours] = useState<OpeningHoursData[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const fetchHours = async () => {
      try {
        const { data, error } = await supabase
          .from("opening_hours")
          .select("*")
          .order("day_of_week");

        if (error) throw error;
        setHours(data || []);
      } catch (error) {
        console.error("Error fetching opening hours:", error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchHours();
  }, []);

  // Format hours for display
  const formattedHours = hours.map((h) => ({
    day: h.day_name,
    hours: h.is_closed
      ? "Closed"
      : formatRange(h.open_time, h.close_time),
    isClosed: h.is_closed,
  }));

  return { hours: formattedHours, isLoading };
};
