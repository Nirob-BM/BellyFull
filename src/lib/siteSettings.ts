import { RESTAURANT_ADDRESS, RESTAURANT_EMAIL, RESTAURANT_PHONE_DISPLAY } from "./siteConfig";

/**
 * Site settings shape + DB mapping (pure, unit-tested).
 * Admin saves snake_case keys (restaurant_name, google_maps_url, ...);
 * the public site reads camelCase. Both spellings are accepted on read so
 * older rows keep working; unknown/extra keys are dropped instead of being
 * spread into the settings object.
 */
export interface SiteSettings {
  general: {
    restaurantName: string;
    tagline: string;
    phone: string;
    email: string;
    address: string;
    googleMapsUrl: string;
    facebookUrl: string;
    instagramUrl: string;
  };
  seo: {
    metaTitle: string;
    metaDescription: string;
    keywords: string;
    socialImage: string;
  };
  design: {
    primaryColor: string;
    heroVideoEnabled: boolean;
    heroTitle: string;
    heroSubtitle: string;
  };
  about: {
    title: string;
    description: string;
    secondaryDescription: string;
    establishedYear: string;
  };
}

export const defaultSiteSettings: SiteSettings = {
  general: {
    restaurantName: "Belly Full",
    tagline: "First authentic multicuisine restaurant & café in Kishoreganj",
    phone: RESTAURANT_PHONE_DISPLAY,
    email: RESTAURANT_EMAIL,
    address: RESTAURANT_ADDRESS,
    googleMapsUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d912.9099878665849!2d90.78452089999999!3d24.4368456!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x375468e04c4a3477%3A0x63e2c10c4e7f88fd!2sBelly%20Full!5e1!3m2!1sen!2sbd",
    facebookUrl: "https://www.facebook.com/profile.php?id=100084966930606",
    instagramUrl: "https://www.instagram.com/bellyfull_2022/",
  },
  seo: {
    metaTitle: "Belly Full - Multicuisine Restaurant & Café",
    metaDescription: "First authentic multicuisine restaurant & café in Kishoreganj",
    keywords: "restaurant, cafe, kishoreganj, bengali food, multicuisine",
    socialImage: "",
  },
  design: {
    primaryColor: "#2C5F2D",
    heroVideoEnabled: false,
    heroTitle: "Welcome to Belly Full",
    heroSubtitle: "Experience authentic multicuisine dining",
  },
  about: {
    title: "A Culinary Journey in the Heart of Kishoreganj",
    description: "Welcome to Belly Full — the first authentic multicuisine restaurant and café in Kishoreganj. Since 2022, we've been on a mission to bring diverse culinary experiences to our beloved city. Our passionate team of chefs crafts each dish with love, blending traditional recipes with modern techniques to create unforgettable dining moments.",
    secondaryDescription: "Whether you're craving the rich flavors of Bengali cuisine, the aromatic spices of Indian dishes, or the comfort of international classics, Belly Full promises a feast for your senses. Join us for breakfast, lunch, or dinner, and let us fill not just your belly, but your heart.",
    establishedYear: "2022",
  },
};

type Raw = Record<string, unknown>;

const asRecord = (value: unknown): Raw =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : {};

/** First non-empty string among the given keys (camelCase and snake_case spellings). */
const pickString = (raw: Raw, keys: string[]): string | undefined => {
  for (const key of keys) {
    const value = raw[key];
    if (typeof value === "string" && value.trim() !== "") return value;
  }
  return undefined;
};

const pickBoolean = (raw: Raw, keys: string[]): boolean | undefined => {
  for (const key of keys) {
    if (typeof raw[key] === "boolean") return raw[key] as boolean;
  }
  return undefined;
};

function mapSection<T extends Record<string, string | boolean>>(
  defaults: T,
  rawValue: unknown,
  aliases: Partial<Record<keyof T, string[]>>,
): T {
  const raw = asRecord(rawValue);
  const merged = { ...defaults };
  for (const key of Object.keys(defaults) as (keyof T)[]) {
    const keys = [key as string, ...(aliases[key] ?? [])];
    const value =
      typeof defaults[key] === "boolean" ? pickBoolean(raw, keys) : pickString(raw, keys);
    if (value !== undefined) merged[key] = value as T[keyof T];
  }
  return merged;
}

/** Merge `site_settings` rows ({key, value}) over the defaults. */
export function mergeSiteSettings(
  rows: { key: string; value: unknown }[] | null | undefined,
  defaults: SiteSettings = defaultSiteSettings,
): SiteSettings {
  const merged: SiteSettings = {
    general: { ...defaults.general },
    seo: { ...defaults.seo },
    design: { ...defaults.design },
    about: { ...defaults.about },
  };
  if (!rows) return merged;
  for (const row of rows) {
    switch (row.key) {
      case "general":
        merged.general = mapSection(defaults.general, row.value, {
          restaurantName: ["restaurant_name"],
          googleMapsUrl: ["google_maps_url"],
          facebookUrl: ["facebook_url", "facebook"],
          instagramUrl: ["instagram_url", "instagram"],
        });
        break;
      case "seo":
        merged.seo = mapSection(defaults.seo, row.value, {
          metaTitle: ["meta_title"],
          metaDescription: ["meta_description"],
          socialImage: ["social_image", "og_image"],
        });
        break;
      case "design":
        merged.design = mapSection(defaults.design, row.value, {
          primaryColor: ["primary_color"],
          heroVideoEnabled: ["hero_video_enabled"],
          heroTitle: ["hero_title"],
          heroSubtitle: ["hero_subtitle"],
        });
        break;
      case "about":
        merged.about = mapSection(defaults.about, row.value, {
          secondaryDescription: ["secondary_description"],
          establishedYear: ["established_year"],
        });
        break;
      default:
        break;
    }
  }
  return merged;
}
