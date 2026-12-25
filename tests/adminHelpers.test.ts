import { test } from "node:test";
import assert from "node:assert/strict";
import { nextOrderStatus, isTerminalOrderStatus, ORDER_STATUSES } from "../src/lib/orderWorkflow.ts";
import { generateSlug } from "../src/lib/slug.ts";
import { mergeSiteSettings, defaultSiteSettings } from "../src/lib/siteSettings.ts";
import { clampCartQuantity, MAX_ITEM_QUANTITY } from "../src/lib/cart.ts";
import { sanitizeImageUrl, firstUsableImageUrl, resolveImageUrl } from "../src/lib/imageUrl.ts";

test("order workflow: delivery path pending -> delivered", () => {
  assert.equal(nextOrderStatus("pending", "delivery"), "approved");
  assert.equal(nextOrderStatus("approved", "delivery"), "preparing");
  assert.equal(nextOrderStatus("preparing", "delivery"), "out_for_delivery");
  assert.equal(nextOrderStatus("out_for_delivery", "delivery"), "delivered");
});

test("order workflow: pickup path goes through ready_for_pickup", () => {
  assert.equal(nextOrderStatus("preparing", "pickup"), "ready_for_pickup");
  assert.equal(nextOrderStatus("ready_for_pickup", "pickup"), "delivered");
  // Unknown/missing delivery type is treated as delivery, never pickup.
  assert.equal(nextOrderStatus("preparing", null), "out_for_delivery");
  assert.equal(nextOrderStatus("preparing", undefined), "out_for_delivery");
  assert.equal(nextOrderStatus("preparing", ""), "out_for_delivery");
});

test("order workflow: terminal states have no next step", () => {
  assert.equal(nextOrderStatus("delivered", "delivery"), null);
  assert.equal(nextOrderStatus("rejected", "pickup"), null);
  assert.equal(isTerminalOrderStatus("delivered"), true);
  assert.equal(isTerminalOrderStatus("rejected"), true);
  assert.equal(isTerminalOrderStatus("pending"), false);
  assert.deepEqual([...ORDER_STATUSES], [
    "pending", "approved", "preparing", "out_for_delivery",
    "ready_for_pickup", "delivered", "rejected",
  ]);
});

test("settings mapping: snake_case DB keys map to camelCase", () => {
  const merged = mergeSiteSettings([
    { key: "general", value: {
      restaurant_name: "Belly Full BD",
      google_maps_url: "https://maps.example/x",
      facebook_url: "https://facebook.com/bellyfull",
      instagram_url: "https://instagram.com/bellyfull",
      phone: "01308697630",
    } },
    { key: "seo", value: { meta_title: "T", meta_description: "D", og_image: "https://x/og.jpg" } },
    { key: "design", value: { primary_color: "#123456", hero_video_enabled: true, hero_title: "Hi" } },
    { key: "about", value: { secondary_description: "S", established_year: "2020" } },
  ]);
  assert.equal(merged.general.restaurantName, "Belly Full BD");
  assert.equal(merged.general.googleMapsUrl, "https://maps.example/x");
  assert.equal(merged.general.facebookUrl, "https://facebook.com/bellyfull");
  assert.equal(merged.general.instagramUrl, "https://instagram.com/bellyfull");
  assert.equal(merged.general.phone, "01308697630");
  assert.equal(merged.seo.metaTitle, "T");
  assert.equal(merged.seo.metaDescription, "D");
  assert.equal(merged.seo.socialImage, "https://x/og.jpg");
  assert.equal(merged.design.primaryColor, "#123456");
  assert.equal(merged.design.heroVideoEnabled, true);
  assert.equal(merged.design.heroTitle, "Hi");
  assert.equal(merged.about.secondaryDescription, "S");
  assert.equal(merged.about.establishedYear, "2020");
});

test("settings mapping: camelCase rows, blanks and junk cannot blank defaults", () => {
  const merged = mergeSiteSettings([
    { key: "general", value: { restaurantName: "Camel Name", facebook: "https://fb.example" } },
    { key: "seo", value: { metaTitle: "   " } },
    { key: "design", value: { heroVideoEnabled: "yes", primaryColor: 42 } },
    { key: "unknown_key", value: { restaurant_name: "Nope" } },
    { key: "about", value: null },
  ]);
  assert.equal(merged.general.restaurantName, "Camel Name");
  assert.equal(merged.general.facebookUrl, "https://fb.example");
  assert.equal(merged.seo.metaTitle, defaultSiteSettings.seo.metaTitle);
  assert.equal(merged.design.heroVideoEnabled, defaultSiteSettings.design.heroVideoEnabled);
  assert.equal(merged.design.primaryColor, defaultSiteSettings.design.primaryColor);
  assert.equal(merged.about.title, defaultSiteSettings.about.title);
  assert.deepEqual(mergeSiteSettings(null), defaultSiteSettings);
  assert.deepEqual(mergeSiteSettings([]), defaultSiteSettings);
});

test("slug generation", () => {
  assert.equal(generateSlug("Mutton Biryani"), "mutton-biryani");
  assert.equal(generateSlug("  Pizza 🍕 Special!  "), "pizza-special");
  assert.equal(generateSlug("Fish & Chips"), "fish-chips");
  assert.equal(generateSlug("Already--Dashed  Name"), "already-dashed-name");
  assert.equal(generateSlug("Item 42"), "item-42");
  // Bangla-only names have no ASCII slug — callers must handle "".
  assert.equal(generateSlug("বিরিয়ানি"), "");
  assert.equal(generateSlug(""), "");
});

test("quantity cap logic", () => {
  assert.equal(MAX_ITEM_QUANTITY, 20);
  assert.equal(clampCartQuantity(1), 1);
  assert.equal(clampCartQuantity(20), 20);
  assert.equal(clampCartQuantity(21), 20);
  assert.equal(clampCartQuantity(1000), 20);
  assert.equal(clampCartQuantity(0), 1);
  assert.equal(clampCartQuantity(-5), 1);
  assert.equal(clampCartQuantity(3.9), 3);
  assert.equal(clampCartQuantity(Number.NaN), 1);
  // Increment/decrement steps used by the order dialog stay in bounds.
  assert.equal(clampCartQuantity(20 + 1), 20);
  assert.equal(clampCartQuantity(1 - 1), 1);
});

test("image URL sanitizing: legacy /src paths and bad schemes are missing", () => {
  assert.equal(sanitizeImageUrl("/src/assets/dish-biryani.jpg"), null);
  assert.equal(sanitizeImageUrl("javascript:alert(1)"), null);
  assert.equal(sanitizeImageUrl("data:text/html;base64,PHNjcmlwdD4="), null);
  assert.equal(sanitizeImageUrl(""), null);
  assert.equal(sanitizeImageUrl("   "), null);
  assert.equal(sanitizeImageUrl(null), null);
  assert.equal(sanitizeImageUrl(undefined), null);
});

test("image URL sanitizing: real URLs pass through", () => {
  const supabase = "https://abc.supabase.co/storage/v1/object/public/media/menu-items/x.jpg";
  assert.equal(sanitizeImageUrl(supabase), supabase);
  assert.equal(sanitizeImageUrl("  https://example.com/a.jpg "), "https://example.com/a.jpg");
  assert.equal(sanitizeImageUrl("/assets/dish-biryani-abc.jpg"), "/assets/dish-biryani-abc.jpg");
  assert.equal(sanitizeImageUrl("/placeholder.svg"), "/placeholder.svg");
  assert.equal(sanitizeImageUrl("data:image/png;base64,iVBOR"), "data:image/png;base64,iVBOR");
});

test("first usable image falls through legacy primary to gallery", () => {
  assert.equal(
    firstUsableImageUrl(["/src/assets/old.jpg", "https://example.com/new.jpg"]),
    "https://example.com/new.jpg",
  );
  assert.equal(firstUsableImageUrl(["/src/assets/old.jpg", null, ""]), null);
  assert.equal(firstUsableImageUrl(null), null);
  assert.equal(resolveImageUrl("/src/assets/old.jpg", "/fallback.jpg"), "/fallback.jpg");
  assert.equal(resolveImageUrl("https://example.com/a.jpg", "/fallback.jpg"), "https://example.com/a.jpg");
});
