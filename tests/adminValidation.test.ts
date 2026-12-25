import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isValidBdMobile,
  normalizeBdMobile,
  isValidEmail,
  isValidHttpUrl,
  isValidPhone,
  isNonNegativeAmount,
  escapeIlikeTerm,
  settingsValueReferencesUrl,
} from "../src/lib/adminValidation.ts";

test("bKash/Nagad numbers must be 11 digits starting with 01", () => {
  assert.equal(isValidBdMobile("01308697630"), true);
  assert.equal(isValidBdMobile("01308-697 630"), true);
  assert.equal(isValidBdMobile("1308697630"), false);
  assert.equal(isValidBdMobile("0130869763"), false);
  assert.equal(isValidBdMobile("013086976300"), false);
  assert.equal(isValidBdMobile("+8801308697630"), false);
  assert.equal(isValidBdMobile("01abcdefgh9"), false);
  assert.equal(normalizeBdMobile("01308-697 630"), "01308697630");
});

test("email and URL validation", () => {
  assert.equal(isValidEmail("info@bellyfull.com"), true);
  assert.equal(isValidEmail("info@bellyfull"), false);
  assert.equal(isValidEmail("not an email"), false);
  assert.equal(isValidHttpUrl("https://facebook.com/bellyfull"), true);
  assert.equal(isValidHttpUrl("http://maps.google.com/x"), true);
  assert.equal(isValidHttpUrl("javascript:alert(1)"), false);
  assert.equal(isValidHttpUrl("facebook.com/bellyfull"), false);
});

test("phone and amount validation", () => {
  assert.equal(isValidPhone("01863-339695"), true);
  assert.equal(isValidPhone("+880 1308-697630"), true);
  assert.equal(isValidPhone("123"), false);
  assert.equal(isValidPhone("call me"), false);
  assert.equal(isNonNegativeAmount(0), true);
  assert.equal(isNonNegativeAmount(50), true);
  assert.equal(isNonNegativeAmount(-1), false);
  assert.equal(isNonNegativeAmount(Number.NaN), false);
});

test("ilike search term escaping removes wildcards and or() breakers", () => {
  assert.equal(escapeIlikeTerm("100%_x"), "100  x");
  assert.equal(escapeIlikeTerm("a,b(c)"), "a b c");
  assert.equal(escapeIlikeTerm("  Rahim  "), "Rahim");
});

test("settings JSON reference check finds nested media URLs", () => {
  const url = "https://x.supabase.co/storage/v1/object/public/media/uploads/a.jpg";
  assert.equal(settingsValueReferencesUrl({ hero: { image: url } }, url), true);
  assert.equal(settingsValueReferencesUrl({ hero: { image: "other.jpg" } }, url), false);
  assert.equal(settingsValueReferencesUrl(null, url), false);
  assert.equal(settingsValueReferencesUrl({ a: 1 }, ""), false);
});
