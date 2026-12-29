# Email-code MFA (admin) — local, OFF by default

Implemented locally 2026-12-29, NOT pushed/published. User chose email code
over authenticator/WhatsApp.

## How it works
Password sign-in → if `VITE_EMAIL_MFA_ENABLED=true`, `/auth` shows a code
step: "Send code" (`signInWithOtp`, shouldCreateUser:false) → 6-digit code
by email → `verifyOtp(type:'email')` → sessionStorage marker (per user,
12h) → `/69`. `Admin.tsx` redirects unverified sessions back to `/auth`
and does not load badges/render. Sign-out clears the marker. Password
recovery is gated the same way.

## No-lockout rollout (must follow)
1. Flag stays OFF in production until step 2 is proven — login unchanged.
2. In Lovable/Supabase Auth email template, ensure the OTP/magic-link
   template contains `{{ .Token }}` (default may send only a link).
   Send a test code to the admin email (nirob.bm.official@gmail.com) and confirm a 6-digit code arrives.
   Built-in email is rate-limited (few/hour, team addresses); custom SMTP
   may be needed for reliability.
3. Only then build/publish with `VITE_EMAIL_MFA_ENABLED=true`, keep a
   second signed-in admin session open, and test full login + recovery.
4. Rollback = republish without the flag (no DB change to undo).

## Honest limits
- UI gate only: a stolen password can still call the REST API directly
  (session is aal1; email OTP is not a Supabase MFA factor). Real
  enforcement would need TOTP aal2 RLS or a server-side check.
- Email account compromise defeats it. Authenticator TOTP remains stronger.
- Marker is sessionStorage: new browser/tab session needs a new code.
