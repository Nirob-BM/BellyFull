import { useEffect } from "react";
import { useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/**
 * Shared public data layer.
 *
 * Before this, every homepage section fetched on its own: opening hours
 * were requested by 5+ useOpeningStatus instances (each also opening a
 * realtime channel with the same name), site_settings by 3 components,
 * categories twice, menu_items three times — ~20 duplicate requests.
 *
 * Now each dataset has ONE React Query key, so concurrent mounts share
 * the in-flight request and later mounts reuse the cache (staleTime is
 * set on the QueryClient in App.tsx). Realtime stays live through a
 * single ref-counted channel per topic that invalidates the keys.
 */

export const publicQueryKeys = {
  openingStatus: ["opening-status"] as const,
  siteSettings: ["site-settings"] as const,
  visibleCategories: ["categories", "visible"] as const,
  activeMenuItems: ["menu-items", "active"] as const,
  publishedBlogPosts: ["blog-posts", "published"] as const,
};

// ---------------------------------------------------------- realtime
interface ChannelEntry {
  refs: number;
  channel: ReturnType<typeof supabase.channel>;
}
const channels = new Map<string, ChannelEntry>();

/**
 * Subscribe (once, ref-counted) to postgres changes on `tables` and
 * invalidate `queryKeys`. Every caller with the same channel name must
 * pass the same tables/keys — they share the single channel.
 */
export function useRealtimeInvalidation(
  channelName: string,
  tables: string[],
  queryKeys: readonly QueryKey[],
) {
  const queryClient = useQueryClient();
  // Callers pass literals; join into stable deps.
  const tablesKey = tables.join(",");
  const keysKey = JSON.stringify(queryKeys);

  useEffect(() => {
    const existing = channels.get(channelName);
    if (existing) {
      existing.refs += 1;
    } else {
      let channel = supabase.channel(channelName);
      for (const table of tablesKey.split(",")) {
        channel = channel.on(
          "postgres_changes",
          { event: "*", schema: "public", table },
          () => {
            for (const queryKey of JSON.parse(keysKey) as QueryKey[]) {
              void queryClient.invalidateQueries({ queryKey });
            }
          },
        );
      }
      channel.subscribe();
      channels.set(channelName, { refs: 1, channel });
    }
    return () => {
      const entry = channels.get(channelName);
      if (!entry) return;
      entry.refs -= 1;
      if (entry.refs <= 0) {
        channels.delete(channelName);
        void supabase.removeChannel(entry.channel);
      }
    };
  }, [channelName, tablesKey, keysKey, queryClient]);
}

const useMenuRealtime = () =>
  useRealtimeInvalidation(
    "public-menu-live",
    ["menu_items", "categories"],
    [publicQueryKeys.activeMenuItems, publicQueryKeys.visibleCategories],
  );

// ---------------------------------------------------------- queries
/** Visible categories in display order. Shared by showcase + menu page. */
export function useVisibleCategories<T>() {
  useMenuRealtime();
  return useQuery({
    queryKey: publicQueryKeys.visibleCategories,
    queryFn: async (): Promise<T[]> => {
      const { data, error } = await supabase
        .from("categories")
        .select("*")
        .eq("is_visible", true)
        .order("sort_order", { ascending: true });
      if (error) throw error;
      return (data ?? []) as T[];
    },
  });
}

/**
 * All active menu items in display order. Category counts, popular
 * dishes, the featured grid and the full menu page all derive from
 * this one cached result instead of fetching menu_items separately.
 */
export function useActiveMenuItems<T>() {
  useMenuRealtime();
  return useQuery({
    queryKey: publicQueryKeys.activeMenuItems,
    queryFn: async (): Promise<T[]> => {
      const { data, error } = await supabase
        .from("menu_items")
        .select("*")
        .eq("is_active", true)
        .order("sort_order", { ascending: true });
      if (error) throw error;
      return (data ?? []) as T[];
    },
  });
}

export interface PublishedBlogPost {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  content: string | null;
  featured_image: string | null;
  published_at: string | null;
  created_at: string;
}

/**
 * Published blog posts, newest first. The /blog page and the homepage
 * teasers read this same query, so they can never show different posts.
 */
export function usePublishedBlogPosts() {
  return useQuery({
    queryKey: publicQueryKeys.publishedBlogPosts,
    queryFn: async (): Promise<PublishedBlogPost[]> => {
      const { data, error } = await supabase
        .from("blog_posts")
        .select("id,title,slug,excerpt,content,featured_image,published_at,created_at")
        .eq("is_published", true)
        .order("published_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as PublishedBlogPost[];
    },
  });
}
