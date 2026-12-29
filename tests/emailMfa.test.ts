import { test } from "node:test";
import assert from "node:assert/strict";
import { emailMfaEnabled, normalizeCode, isValidCode, markEmailMfaVerified, isEmailMfaVerified, clearEmailMfa, emailMfaGate, EMAIL_MFA_TTL_MS } from "../src/lib/emailMfa.ts";

function fakeStore() { const m = new Map<string,string>(); return { getItem:(k:string)=>m.get(k)??null, setItem:(k:string,v:string)=>{m.set(k,v)}, removeItem:(k:string)=>{m.delete(k)} }; }

test("off by default (no lockout)", () => {
  assert.equal(emailMfaEnabled({}), false);
  assert.equal(emailMfaGate(false, false), "allow");
});
test("enabled only on explicit true", () => {
  assert.equal(emailMfaEnabled({ VITE_EMAIL_MFA_ENABLED: "true" }), true);
  assert.equal(emailMfaEnabled({ VITE_EMAIL_MFA_ENABLED: "1" }), false);
  assert.equal(emailMfaGate(true, false), "challenge");
  assert.equal(emailMfaGate(true, true), "allow");
});
test("code validation", () => {
  assert.equal(normalizeCode("12 34-5678"), "12345678");
  assert.equal(isValidCode("12345678"), true);
  assert.equal(isValidCode("123456"), false);
  assert.equal(isValidCode("1234567"), false);
  assert.equal(isValidCode("abcdef"), false);
});
test("verified marker per-user and expires", () => {
  const s = fakeStore(); const now = 1_000_000;
  markEmailMfaVerified("u1", now, s);
  assert.equal(isEmailMfaVerified("u1", now + 1000, s), true);
  assert.equal(isEmailMfaVerified("u2", now + 1000, s), false);
  assert.equal(isEmailMfaVerified("u1", now + EMAIL_MFA_TTL_MS + 1, s), false);
  clearEmailMfa(s);
  assert.equal(isEmailMfaVerified("u1", now, s), false);
});
test("corrupt marker fails to challenge, not crash", () => {
  const s = fakeStore(); s.setItem("bf-email-mfa-verified", "not-json");
  assert.equal(isEmailMfaVerified("u1", Date.now(), s), false);
});
