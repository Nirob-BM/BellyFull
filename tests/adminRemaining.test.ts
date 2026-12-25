import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dhakaDayKey, addDaysToKey, formatDhakaDate, formatTime12,
  reservationTabFor, sortCustomers, mediaTypeGroup, paginate,
  copyHoursToAll, parseHolidayClosures, holidayOn, addHoliday,
  slugForTitle, uniqueSlug, duplicateMenuItemPayload, buildInvoiceHtml, escapeHtml,
} from "../src/lib/adminRemaining.ts";

test("dhaka day key crosses midnight in Dhaka, not UTC", () => {
  // 2026-12-25 19:30 UTC = 2026-12-26 01:30 Dhaka
  assert.equal(dhakaDayKey("2026-12-25T19:30:00Z"), "2026-12-26");
  assert.equal(addDaysToKey("2026-12-31", 1), "2027-01-01");
});

test("date-only values never shift a day", () => {
  assert.match(formatDhakaDate("2026-12-26"), /26 Dec 2026/);
  assert.equal(formatTime12("18:30:00"), "6:30 PM");
  assert.equal(formatTime12("00:05"), "12:05 AM");
  assert.equal(formatTime12("bad"), "bad");
});

test("reservation tabs by Dhaka today", () => {
  assert.equal(reservationTabFor("2026-12-26", "2026-12-26"), "today");
  assert.equal(reservationTabFor("2026-12-27", "2026-12-26"), "upcoming");
  assert.equal(reservationTabFor("2026-12-25", "2026-12-26"), "past");
});

test("customer sorts: spent/orders/last/name", () => {
  const list = [
    { name: "Bina", spent: 500, last: "2026-12-20", orders: [1] },
    { name: "Arif", spent: 900, last: "2026-12-25", orders: [1, 2] },
    { name: "Chad", spent: 900, last: "2026-12-26", orders: [1, 2, 3] },
  ];
  assert.deepEqual(sortCustomers(list, "spent").map((c) => c.name), ["Arif", "Chad", "Bina"]);
  assert.deepEqual(sortCustomers(list, "orders").map((c) => c.name), ["Chad", "Arif", "Bina"]);
  assert.deepEqual(sortCustomers(list, "last").map((c) => c.name), ["Chad", "Arif", "Bina"]);
  assert.deepEqual(sortCustomers(list, "name").map((c) => c.name), ["Arif", "Bina", "Chad"]);
});

test("media type groups + pagination clamp", () => {
  assert.equal(mediaTypeGroup("image"), "image");
  assert.equal(mediaTypeGroup("video/mp4"), "video");
  assert.equal(mediaTypeGroup("application"), "document");
  assert.equal(mediaTypeGroup("weird"), "other");
  const p = paginate([1, 2, 3, 4, 5], 9, 2);
  assert.deepEqual(p.pageItems, [5]);
  assert.equal(p.safePage, 2);
});

test("copy hours to all days keeps ids", () => {
  const hours = [
    { id: "a", open_time: "12:00", close_time: "22:30", is_closed: false },
    { id: "b", open_time: "10:00", close_time: "20:00", is_closed: true },
  ];
  const out = copyHoursToAll(hours, "a");
  assert.deepEqual(out.map((h) => h.id), ["a", "b"]);
  assert.equal(out[1].open_time, "12:00");
  assert.equal(out[1].is_closed, false);
});

test("holiday closures parse/dedupe/add", () => {
  const parsed = parseHolidayClosures({ dates: [
    { date: "2026-12-31", label: "Year end" },
    { date: "2026-12-31", label: "dup" },
    { date: "not-a-date", label: "x" },
    { date: "2026-12-26" },
  ]});
  assert.deepEqual(parsed.map((h) => h.date), ["2026-12-26", "2026-12-31"]);
  assert.equal(holidayOn("2026-12-31", parsed)?.label, "Year end");
  assert.equal(addHoliday(parsed, "2026-12-31", "again").error !== null, true);
  assert.equal(addHoliday(parsed, "2027-01-01", "New year").list.length, 3);
  assert.deepEqual(parseHolidayClosures(null), []);
  assert.deepEqual(parseHolidayClosures({ dates: "junk" }), []);
});

test("blog slug: Bangla fallback + uniqueness", () => {
  assert.equal(slugForTitle("ঈদ স্পেশাল মেনু", "20261226"), "post-20261226");
  assert.equal(slugForTitle("Eid Special!", "20261226"), "eid-special");
  assert.equal(uniqueSlug("eid-special", ["eid-special", "eid-special-2"]), "eid-special-3");
  assert.equal(uniqueSlug("free", ["taken"]), "free");
});

test("menu duplicate payload: unique copy name, inactive", () => {
  const item = {
    name: "Pizza", description: null, price: 500, category: "Fast Food",
    image_url: null, images: null, is_popular: true, is_spicy: false, is_veg: false,
    ingredients: null, allergens: null, spice_level: 1, prep_time_minutes: 20,
  };
  const p = duplicateMenuItemPayload(item, ["Pizza", "Pizza (copy)"], 12);
  assert.equal(p.name, "Pizza (copy 2)");
  assert.equal(p.is_active, false);
  assert.equal(p.sort_order, 12);
});

test("invoice html escapes user input and totals", () => {
  const html = buildInvoiceHtml({
    id: "abcdef123456", user_name: "<script>alert(1)</script>", user_phone: "01",
    user_email: null, product_details: [{ name: "Pizza & Coke", price: 500, quantity: 2 }],
    total_amount: 1050, payment_method: "bkash", transaction_id: "TX1",
    order_status: "approved", delivery_type: "delivery",
    delivery_address: "Road <5>", delivery_area: null, created_at: "2026-12-26T00:00:00Z",
  });
  assert.ok(!html.includes("<script>alert"));
  assert.ok(html.includes("Pizza &amp; Coke"));
  assert.ok(html.includes("Delivery/other: ৳50"));
  assert.ok(html.includes("Total: ৳1050"));
  assert.equal(escapeHtml(`a"b'c`), "a&quot;b&#39;c");
});
