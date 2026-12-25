import { test } from "node:test";
import assert from "node:assert/strict";
import { pctChange, formatPctChange } from "../src/lib/dashboardStats.ts";

test("pctChange compares against the previous period", () => {
  assert.equal(pctChange(112, 100), 12);
  assert.equal(pctChange(90, 100), -10);
  assert.equal(pctChange(0, 100), -100);
});

test("pctChange has no baseline when previous is missing or zero", () => {
  assert.equal(pctChange(500, 0), null);
  assert.equal(pctChange(500, null), null);
  assert.equal(pctChange(500, undefined), null);
});

test("formatPctChange renders arrows or an em dash", () => {
  assert.equal(formatPctChange(112, 100), "↑ 12%");
  assert.equal(formatPctChange(96, 100), "↓ 4%");
  assert.equal(formatPctChange(100, 100), "0%");
  assert.equal(formatPctChange(500, 0), "—");
});
