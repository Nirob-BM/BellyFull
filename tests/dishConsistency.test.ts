import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDishConsistency } from "../src/lib/dishConsistency.ts";

test("pizza is not veg and lists pictured ingredients/allergens", () => {
  const d = applyDishConsistency({ name: "Pizza 🍕", is_veg: true, description: "Born To Eat", ingredients: [], allergens: [] });
  assert.equal(d.is_veg, false);
  assert.ok(d.ingredients?.includes("Mushroom"));
  assert.ok(d.allergens?.includes("Gluten"));
});
test("cappuccino declares brownie allergens", () => {
  const d = applyDishConsistency({ name: "Cappuccino", ingredients: ["Coffee"], allergens: ["Dairy"] });
  assert.ok(d.ingredients?.includes("Chocolate brownie"));
  assert.ok(d.allergens?.includes("Egg"));
});
