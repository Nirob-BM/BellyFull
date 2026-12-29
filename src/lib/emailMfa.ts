// Email-code second step for admin login (UI gate).
// OFF by default: enable only after the Auth email template is proven to
// contain {{ .Token }} and a code arrives, otherwise admin could lock out.
// Set VITE_EMAIL_MFA_ENABLED=true at build time to turn it on.
// NOTE: this is a UI gate only; direct REST access with a stolen password
// is not blocked (no aal2). See docs/email-mfa.md.
export const EMAIL_MFA_TTL_MS = 12 * 60 * 60 * 1000;
const KEY = "bf-email-mfa-verified";

export function emailMfaEnabled(env: Record<string, unknown> = {}): boolean {
  const v = env.VITE_EMAIL_MFA_ENABLED ??
    (typeof import.meta !== "undefined" ? (import.meta as any).env?.VITE_EMAIL_MFA_ENABLED : undefined);
  return v === "true" || v === true;
}
export function normalizeCode(code: string): string { return code.replace(/\D/g, "").slice(0, 8); }
export function isValidCode(code: string): boolean { return /^\d{8}$/.test(normalizeCode(code)); }

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
function store(): Store | null { try { return sessionStorage; } catch { return null; } }

export function markEmailMfaVerified(userId: string, now = Date.now(), s: Store | null = store()) {
  s?.setItem(KEY, JSON.stringify({ userId, exp: now + EMAIL_MFA_TTL_MS }));
}
export function isEmailMfaVerified(userId: string | undefined, now = Date.now(), s: Store | null = store()): boolean {
  if (!userId || !s) return false;
  try {
    const raw = s.getItem(KEY); if (!raw) return false;
    const v = JSON.parse(raw);
    return v.userId === userId && typeof v.exp === "number" && v.exp > now;
  } catch { return false; }
}
export function clearEmailMfa(s: Store | null = store()) { s?.removeItem(KEY); }
/** Gate decision: disabled or verified => allow; enabled+unverified => challenge. */
export function emailMfaGate(enabled: boolean, verified: boolean): "allow" | "challenge" {
  return enabled && !verified ? "challenge" : "allow";
}
