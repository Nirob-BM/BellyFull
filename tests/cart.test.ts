import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeCart, clampCartQuantity, removeCartItem, updateCartQuantity, MAX_ITEM_QUANTITY } from "../src/lib/cart.ts";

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

test("drawer quantity/remove ops: update, clamp, remove at zero, explicit remove", () => {
  const items = [
    { id: "a", name: "Burger", price: 200, quantity: 1 },
    { id: "b", name: "Fries", price: 100, quantity: 2 },
  ];
  assert.equal(updateCartQuantity(items, "a", 3)[0].quantity, 3);
  assert.equal(updateCartQuantity(items, "a", 99)[0].quantity, MAX_ITEM_QUANTITY);
  assert.deepEqual(updateCartQuantity(items, "a", 0).map((i) => i.id), ["b"]);
  assert.deepEqual(removeCartItem(items, "b").map((i) => i.id), ["a"]);
  assert.equal(removeCartItem(items, "missing").length, 2);
  // Original array untouched (React state immutability)
  assert.equal(items[0].quantity, 1);
});
