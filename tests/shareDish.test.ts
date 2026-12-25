import { test } from "node:test";
import assert from "node:assert/strict";
import { dishSharePath, dishShareUrl } from "../src/lib/dishShare.ts";

test("dish share path uses /product/:id and encodes id", () => {
  assert.equal(dishSharePath("abc-123"), "/product/abc-123");
  assert.equal(dishSharePath("a b/c"), "/product/a%20b%2Fc");
});

test("dish share url joins origin without double slash", () => {
  assert.equal(dishShareUrl("https://bellyfull.lovable.app/", "x1"), "https://bellyfull.lovable.app/product/x1");
  assert.equal(dishShareUrl("https://bellyfull.lovable.app", "x1"), "https://bellyfull.lovable.app/product/x1");
});
