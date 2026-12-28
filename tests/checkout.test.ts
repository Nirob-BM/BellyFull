import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeBdPhone, isValidBdPhone, formatPrice, shortOrderId,
  isMissingRpcError, validateCheckoutFields, validateScheduledFor,
  computeCouponDiscount, sanitizeCheckoutDraft, sanitizeLastOrder,
  trackingStepIndex,
} from "../src/lib/checkout.ts";

test("normalizeBdPhone accepts 01 and +880 forms, rejects junk", () => {
  assert.equal(normalizeBdPhone("01712345678"), "01712345678");
  assert.equal(normalizeBdPhone("+8801712345678"), "01712345678");
  assert.equal(normalizeBdPhone("880 1712-345678"), "01712345678");
  assert.equal(normalizeBdPhone("abcdefghijk"), null);
  assert.equal(normalizeBdPhone("01212345678"), null); // 012 not a mobile prefix
  assert.equal(normalizeBdPhone("0171234567"), null); // too short
  assert.equal(normalizeBdPhone(""), null);
  assert.equal(isValidBdPhone("01912345678"), true);
});

test("formatPrice keeps whole taka clean and shows paisa", () => {
  assert.equal(formatPrice(400), "৳400");
  assert.equal(formatPrice(400.5), "৳400.50");
  assert.equal(formatPrice(1234), "৳1,234");
  assert.equal(formatPrice(Number.NaN), "৳0");
});

test("shortOrderId is first UUID block upper-cased", () => {
  assert.equal(shortOrderId("a1b2c3d4-e5f6-7890-abcd-ef1234567890"), "A1B2C3D4");
  assert.equal(shortOrderId(undefined), "");
});

test("isMissingRpcError only matches missing-function errors", () => {
  assert.equal(isMissingRpcError({ code: "PGRST202", message: "x" }), true);
  assert.equal(isMissingRpcError({ code: "42883", message: "function public.create_order(...) does not exist" }), true);
  assert.equal(isMissingRpcError({ message: "Could not find the function public.track_order" }), true);
  assert.equal(isMissingRpcError({ code: "P0001", message: "rate_limited" }), false);
  assert.equal(isMissingRpcError({ message: "duplicate_transaction" }), false);
  assert.equal(isMissingRpcError(null), false);
});

const base = {
  fullName: "Nirob Bormon", phone: "01712345678", email: "",
  deliveryAddress: "", deliveryArea: "Kishoreganj Sadar", orderNote: "",
  transactionId: "", senderPhone: "", scheduledFor: "",
};

test("validateCheckoutFields flags bad phone inline", () => {
  const errors = validateCheckoutFields({ ...base, phone: "abcdefghijk" },
    { deliveryType: "pickup", paymentMethod: "cod" });
  assert.ok(errors.phone);
  assert.equal(errors.fullName, undefined);
});

test("validateCheckoutFields requires address+area for delivery", () => {
  const errors = validateCheckoutFields(base, { deliveryType: "delivery", paymentMethod: "cod" });
  assert.ok(errors.deliveryAddress);
  assert.equal(errors.deliveryArea, undefined);
});

test("validateCheckoutFields requires txn + valid sender for bKash payment step", () => {
  const errors = validateCheckoutFields(base,
    { deliveryType: "pickup", paymentMethod: "bkash", requirePaymentFields: true });
  assert.ok(errors.transactionId);
  assert.ok(errors.senderPhone);
  const ok = validateCheckoutFields(
    { ...base, transactionId: "ABC123XYZ", senderPhone: "+8801712345678" },
    { deliveryType: "pickup", paymentMethod: "bkash", requirePaymentFields: true });
  assert.deepEqual(ok, {});
});

test("validateScheduledFor enforces 15min..7days window", () => {
  const now = new Date("2026-12-26T10:00:00");
  assert.equal(validateScheduledFor("", now), null);
  assert.ok(validateScheduledFor("2026-12-26T10:05", now));
  assert.equal(validateScheduledFor("2026-12-26T12:00", now), null);
  assert.ok(validateScheduledFor("2027-01-10T12:00", now));
});

test("computeCouponDiscount percent/fixed/cap/min", () => {
  assert.equal(computeCouponDiscount(1000, { discount_type: "percent", discount_value: 10 }), 100);
  assert.equal(computeCouponDiscount(1000, { discount_type: "percent", discount_value: 50, max_discount: 200 }), 200);
  assert.equal(computeCouponDiscount(1000, { discount_type: "fixed", discount_value: 150 }), 150);
  assert.equal(computeCouponDiscount(100, { discount_type: "fixed", discount_value: 150 }), 100);
  assert.equal(computeCouponDiscount(100, { discount_type: "fixed", discount_value: 50, min_subtotal: 500 }), 0);
});

test("sanitizeCheckoutDraft drops transaction data and junk", () => {
  const draft = sanitizeCheckoutDraft({
    fullName: "A", phone: "01712345678", transactionId: "SECRET", senderPhone: "017",
    deliveryType: "delivery",
  });
  assert.equal(draft?.deliveryType, "delivery");
  assert.equal(JSON.stringify(draft).includes("SECRET"), false);
  assert.equal(sanitizeCheckoutDraft("junk"), null);
});

test("sanitizeLastOrder validates receipt shape", () => {
  const receipt = sanitizeLastOrder({
    orderId: "abc", items: [{ id: "1", name: "Burger", price: 200, quantity: 2 }],
    subtotal: 400, deliveryCharge: 50, discount: 0, total: 450,
    deliveryType: "delivery", address: "x", area: "y", customerName: "A",
    phone: "01712345678", paymentMethod: "cod", placedAt: "2026-12-26T00:00:00Z",
  });
  assert.equal(receipt?.total, 450);
  assert.equal(sanitizeLastOrder({ items: [] }), null);
  assert.equal(sanitizeLastOrder(null), null);
});

test("trackingStepIndex maps workflow statuses", () => {
  assert.equal(trackingStepIndex("pending"), 0);
  assert.equal(trackingStepIndex("ready_for_pickup"), 3);
  assert.equal(trackingStepIndex("out_for_delivery"), 3);
  assert.equal(trackingStepIndex("delivered"), 4);
  assert.equal(trackingStepIndex("rejected"), -1);
});

test("WhatsApp checkout requires name, valid phone and delivery address", () => {
  const errors = validateCheckoutFields(
    { ...base, fullName: "  ", phone: "12345", deliveryAddress: "" },
    { deliveryType: "delivery", paymentMethod: "whatsapp" },
  );
  assert.ok(errors.fullName);
  assert.ok(errors.phone);
  assert.ok(errors.deliveryAddress);
});

test("WhatsApp pickup needs no address; short/junk delivery address is rejected", () => {
  const pickup = validateCheckoutFields(base,
    { deliveryType: "pickup", paymentMethod: "whatsapp" });
  assert.deepEqual(pickup, {});
  const short = validateCheckoutFields(
    { ...base, deliveryAddress: "x" },
    { deliveryType: "delivery", paymentMethod: "whatsapp" },
  );
  assert.ok(short.deliveryAddress);
  const ok = validateCheckoutFields(
    { ...base, deliveryAddress: "House 12, Rothkhola Road" },
    { deliveryType: "delivery", paymentMethod: "whatsapp" },
  );
  assert.deepEqual(ok, {});
  const junkName = validateCheckoutFields(
    { ...base, fullName: "12345" },
    { deliveryType: "pickup", paymentMethod: "whatsapp" },
  );
  assert.ok(junkName.fullName);
});

import { readFileSync } from "node:fs";
test("honeypot + no payment screenshot", () => {
  const checkout = readFileSync("src/pages/Checkout.tsx", "utf8");
  assert.match(checkout, /company_website/);
  assert.match(checkout, /_honeypot/);
  const orders = readFileSync("src/pages/admin/Orders.tsx", "utf8");
  assert.doesNotMatch(orders, /screenshot/i);
});
