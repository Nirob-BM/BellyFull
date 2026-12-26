import { test } from "node:test";
import assert from "node:assert/strict";
import { isCashAvailable, cashLabel, cashShortLabel, paymentLabel } from "../src/lib/paymentLabel.ts";

test("cash shows for pickup and delivery when admin enables COD", () => {
  assert.equal(isCashAvailable(true, "pickup"), true);
  assert.equal(isCashAvailable(true, "delivery"), true);
});
test("cash hidden for both when admin disables COD", () => {
  assert.equal(isCashAvailable(false, "pickup"), false);
  assert.equal(isCashAvailable(false, "delivery"), false);
});
test("labels", () => {
  assert.equal(cashLabel("pickup"), "Cash on Pickup");
  assert.equal(cashShortLabel("pickup"), "Cash");
  assert.equal(paymentLabel("cod", "pickup"), "Cash on Pickup");
  assert.equal(cashLabel("delivery"), "Cash on Delivery");
  assert.equal(cashShortLabel("delivery"), "COD");
});
