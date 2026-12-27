import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseOrderItems,
  parseGeneralSettings,
  parsePaymentSettings,
  parseDeliverySettings,
  slugForCategory,
  validateCouponForm,
} from "../src/lib/adminData.ts";

test("parseOrderItems: malformed product_details never crashes", () => {
  assert.deepEqual(parseOrderItems(null), []);
  assert.deepEqual(parseOrderItems("junk"), []);
  assert.deepEqual(parseOrderItems({ name: "x" }), []);
  assert.deepEqual(parseOrderItems([null, 42, "x", [], {}]), []);
  assert.deepEqual(
    parseOrderItems([
      { id: "a", name: " Biryani ", price: "350", quantity: 2, image_url: "u" },
      { name: "Burger", price: Number.NaN, quantity: 0 },
      { name: "", price: 10, quantity: 1 },
      { name: "Fries", price: -5, quantity: "3" },
    ]),
    [
      { id: "a", name: "Biryani", price: 350, quantity: 2, image_url: "u" },
      { id: "", name: "Burger", price: 0, quantity: 1, image_url: null },
      { id: "", name: "Fries", price: 0, quantity: 3, image_url: null },
    ],
  );
});

const generalDefaults = {
  restaurant_name: "Belly Full", tagline: "", phone: "", email: "",
  address: "", google_maps_url: "", facebook_url: "", instagram_url: "",
  twitter_url: "",
};

test("settings parse: junk JSON falls back field-by-field", () => {
  assert.deepEqual(parseGeneralSettings("junk", generalDefaults), generalDefaults);
  assert.deepEqual(parseGeneralSettings([1, 2], generalDefaults), generalDefaults);
  const parsed = parseGeneralSettings(
    { restaurantName: "Old Name", phone: 12345, tagline: "Tasty", evil: "x" },
    generalDefaults,
  );
  assert.equal(parsed.restaurant_name, "Old Name");
  assert.equal(parsed.phone, ""); // wrong type dropped, no .trim() crash later
  assert.equal(parsed.tagline, "Tasty");
  assert.equal("evil" in parsed, false);
});

test("settings parse: payment keeps bkash_type, drops wrong types", () => {
  const defaults = { bkash_number: "", nagad_number: "", cod_enabled: false };
  assert.deepEqual(
    parsePaymentSettings(
      { bkash_number: "01308697630", cod_enabled: "yes", bkash_type: "merchant", nagad_type: "bogus" },
      defaults,
    ),
    { bkash_number: "01308697630", nagad_number: "", cod_enabled: false, bkash_type: "merchant" },
  );
});

test("settings parse: delivery numbers/areas sanitised", () => {
  const defaults = {
    enabled: true, delivery_charge: 50, min_order_amount: 200,
    delivery_areas: ["Kishoreganj Sadar"],
  };
  assert.deepEqual(
    parseDeliverySettings(
      { enabled: "no", delivery_charge: -10, min_order_amount: "300", delivery_areas: [" A ", 5, ""] },
      defaults,
    ),
    { enabled: true, delivery_charge: 50, min_order_amount: 300, delivery_areas: [" A "] },
  );
  assert.deepEqual(parseDeliverySettings(null, defaults), defaults);
});

test("slugForCategory: Bangla fallback + uniqueness", () => {
  assert.equal(slugForCategory("ঈদ স্পেশাল", [], "abc123"), "category-abc123");
  assert.equal(slugForCategory("Fast Food", ["fast-food"], "x"), "fast-food-2");
  assert.equal(slugForCategory("Fast Food", [], "x"), "fast-food");
});

const couponBase = {
  code: "welcome10", discountType: "percent", discountValue: "10",
  minSubtotal: "300", maxDiscount: "100", expiresAt: "", usageLimit: "50",
};

test("validateCouponForm: valid payload normalised", () => {
  const result = validateCouponForm(couponBase);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.deepEqual(result.payload, {
      code: "WELCOME10", discount_type: "percent", discount_value: 10,
      min_subtotal: 300, max_discount: 100, expires_at: null, usage_limit: 50,
    });
  }
});

test("validateCouponForm: NaN/negative/fractional fields rejected", () => {
  for (const patch of [
    { discountValue: "abc" },
    { discountValue: "" },
    { discountValue: "101" },
    { minSubtotal: "-1" },
    { minSubtotal: "abc" },
    { maxDiscount: "abc" },
    { maxDiscount: "0" },
    { maxDiscount: "-5" },
    { usageLimit: "abc" },
    { usageLimit: "0" },
    { usageLimit: "2.5" },
    { expiresAt: "not-a-date" },
    { discountType: "bogus" },
  ]) {
    const result = validateCouponForm({ ...couponBase, ...patch });
    assert.equal(result.ok, false, JSON.stringify(patch));
  }
  // Empty optionals are fine.
  const ok = validateCouponForm({
    ...couponBase, minSubtotal: "", maxDiscount: "", usageLimit: "",
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.payload.min_subtotal, 0);
    assert.equal(ok.payload.max_discount, null);
    assert.equal(ok.payload.usage_limit, null);
  }
});
