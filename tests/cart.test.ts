import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeCart, clampCartQuantity, MAX_ITEM_QUANTITY } from "../src/lib/cart.ts";

test("sanitizeCart drops corrupt rows", () => {
  const cart = sanitizeCart([
    { id: "a", name: "Burger", price: 200, quantity: 2 },
    { id: "", name: "No id", price: 100, quantity: 1 },
    { id: "b", name: "Bad price", price: "x", quantity: 1 },
    { id: "c", name: "Negative qty", price: 100, quantity: -3 },
    null,
    "junk",
  ]);
  assert.equal(cart.length, 1);
  assert.equal(cart[0].id, "a");
});

test("sanitizeCart merges duplicates and caps quantity", () => {
  const cart = sanitizeCart([
    { id: "a", name: "Burger", price: 200, quantity: 15 },
    { id: "a", name: "Burger", price: 200, quantity: 15 },
  ]);
  assert.equal(cart.length, 1);
  assert.equal(cart[0].quantity, MAX_ITEM_QUANTITY);
});

test("sanitizeCart rejects non-array input", () => {
  assert.deepEqual(sanitizeCart(null), []);
  assert.deepEqual(sanitizeCart({}), []);
  assert.deepEqual(sanitizeCart("[]"), []);
});

test("clampCartQuantity bounds values", () => {
  assert.equal(clampCartQuantity(0), 1);
  assert.equal(clampCartQuantity(1000), MAX_ITEM_QUANTITY);
  assert.equal(clampCartQuantity(3.9), 3);
});
