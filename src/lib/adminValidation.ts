/** Shared validation helpers for admin settings/forms (Phase B data-loss prevention). */

/** Strip spaces/dashes people commonly type into BD mobile numbers. */
export const normalizeBdMobile = (value: string): string => value.replace(/[\s-]/g, "");

/** bKash/Nagad send-money numbers: exactly 11 digits starting with 01. */
export const isValidBdMobile = (value: string): boolean =>
  /^01\d{9}$/.test(normalizeBdMobile(value.trim()));

export const isValidEmail = (value: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());

/** Only http(s) links may be saved for maps/social fields (blocks javascript: etc.). */
export const isValidHttpUrl = (value: string): boolean => {
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

/** General contact phone: digits with optional +, spaces, dashes, parentheses; 6–15 digits. */
export const isValidPhone = (value: string): boolean => {
  const trimmed = value.trim();
  if (!/^[+\d][\d\s()-]*$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 6 && digits.length <= 15;
};

export const isNonNegativeAmount = (value: number): boolean =>
  Number.isFinite(value) && value >= 0;

/**
 * Escape a user search term for a PostgREST `ilike` pattern inside `.or(...)`.
 * %, _ and \ are LIKE wildcards; commas/parentheses would break the or() grammar.
 */
export const escapeIlikeTerm = (value: string): string =>
  value.replace(/[%_\\,()]/g, " ").trim();

/** True when a stored settings JSON value references the given media URL anywhere. */
export const settingsValueReferencesUrl = (value: unknown, url: string): boolean => {
  if (!url) return false;
  try {
    return JSON.stringify(value ?? null).includes(url);
  } catch {
    return false;
  }
};
