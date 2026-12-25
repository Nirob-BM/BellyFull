import { test } from "node:test";
import assert from "node:assert/strict";
import { nextPhase, phaseOnWaiting, shouldBlockForUpdate } from "../src/pwa/updateState.ts";

test("never blocks first install (no controller)", () => {
  assert.equal(shouldBlockForUpdate(false), false);
  assert.equal(shouldBlockForUpdate(true), true);
});

test("waiting worker blocks as available", () => {
  assert.equal(phaseOnWaiting(null, 1_000_000), "available");
  assert.equal(nextPhase("idle", "waiting"), "available");
});

test("recent failed attempt shows failed, not a reload loop", () => {
  assert.equal(phaseOnWaiting(1_000_000, 1_030_000), "failed");
  assert.equal(phaseOnWaiting(1_000_000, 1_120_000), "available");
});

test("click updates, failure retryable, no dismiss path", () => {
  assert.equal(nextPhase("available", "update-click"), "updating");
  assert.equal(nextPhase("updating", "update-failed"), "failed");
  assert.equal(nextPhase("failed", "retry-click"), "updating");
  assert.equal(nextPhase("available", "waiting"), "available");
});
