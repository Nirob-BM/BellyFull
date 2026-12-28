import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Source-level guards for the slice-A backend migration + edge code.
// (No live DB in tests: SQL behaviour itself stays unverified-live.)
const sql = readFileSync(
  "supabase/migrations/20261228220000_fullcheck_backend_hardening.sql",
  "utf8",
);

test("migration reloads PostgREST schema cache", () => {
  assert.match(sql, /NOTIFY pgrst, 'reload schema';/);
});

test("idempotent replay refuses dead orders before rate limits", () => {
  const replay = sql.indexOf("order_no_longer_active");
  const rateLimit = sql.indexOf("create_order_global");
  assert.ok(replay > 0 && rateLimit > replay);
});

test("create_order NULL validation and clean cart errors", () => {
  assert.match(sql, /_payment_method IS NULL/);
  assert.match(sql, /_delivery_type IS NULL/);
  assert.match(sql, /invalid_cart_item/);
});

test("txn uniqueness is active-orders only", () => {
  assert.match(sql, /orders_txn_active_unique/);
  assert.match(sql, /order_status <> 'rejected'/);
});

test("coupon throttle, generic message and usage return", () => {
  assert.match(sql, /coupon_validate_attempts/);
  assert.match(sql, /sync_coupon_consumption/);
  assert.match(sql, /coupon_consumed/);
});

test("payment verification reset + who/when audit", () => {
  assert.match(sql, /payment_verified_by := auth\.uid\(\)/);
  assert.match(sql, /NEW\.transaction_id IS DISTINCT FROM OLD\.transaction_id/);
});

test("delivery settings fail closed", () => {
  assert.match(sql, /delivery_settings_invalid/);
  assert.match(sql, /delivery_disabled/);
  assert.match(sql, /validate_site_settings_shape/);
});

test("soft-delete RPC state guard + deleted_by", () => {
  assert.match(sql, /deleted_by = CASE WHEN \$1 THEN \$3 ELSE NULL END/);
  assert.match(sql, /NOT \$1 AND deleted_at IS NOT NULL/);
});

test("edge functions: CORS allowlist, no wildcard default, rate limit", () => {
  for (const fn of ["get-payment-info", "send-notification"]) {
    const src = readFileSync(`supabase/functions/${fn}/index.ts`, "utf8");
    assert.match(src, /ALLOWED_ORIGINS/);
    assert.doesNotMatch(src, /\|\| "\*"/);
    assert.match(src, /429/);
  }
  const notify = readFileSync(
    "supabase/functions/send-notification/index.ts",
    "utf8",
  );
  assert.match(notify, /\.is\("deleted_at", null\)/);
  assert.match(notify, /Idempotency-Key/);
});

test("checkout persists idempotency key in sessionStorage", () => {
  const checkout = readFileSync("src/pages/Checkout.tsx", "utf8");
  assert.match(checkout, /sessionStorage\.getItem\(IDEMPOTENCY_STORAGE_KEY\)/);
  assert.match(checkout, /sessionStorage\.setItem\(/);
  assert.match(checkout, /clearStoredIdempotencyKey\(\)/);
  assert.match(checkout, /order_no_longer_active/);
});
