# Architecture

## Overview

BellyFull is a single-restaurant website plus admin panel. The frontend is a
static Vite/React/TypeScript build; all dynamic behaviour goes through
Supabase (hosted via Lovable Cloud): Postgres with Row Level Security, Auth,
Storage and Edge Functions.

```text
Customer / admin browser (PWA)
        |
        v
React app (Vite build, published by Lovable)
        |
        +--> Supabase Postgres (RLS)  -- menu, orders, reservations, reviews…
        +--> Supabase Auth            -- admin sign-in, role checks
        +--> Supabase Storage         -- dish and media images
        +--> Edge Functions           -- get-payment-info, send-notification
```

## Ordering integrity

Prices are never trusted from the browser. Checkout calls the `create_order`
RPC, which recomputes totals from current menu prices and enforces, in the
database: rate limits, restaurant opening hours, COD availability and a
maximum quantity of 20 per item. The UI mirrors these rules (closed banner,
quantity cap) but the database is the source of truth.

Order status workflow:
`pending → approved → preparing → ready_for_pickup / out_for_delivery →
delivered`, or `rejected` with a reason. The allowed values are enforced by a
database check constraint that must stay in sync with the admin UI workflow.

## Security model

- Row Level Security on every table; public reads are limited to published
  content (menu, approved reviews, published posts, active events).
- Public inserts (orders, reservations, reviews, contacts) are rate-limited
  and validated server-side; new reviews start as pending until approved.
- Admin access requires an Auth user with an `admin` row in `user_roles`.
- `get-payment-info` returns only the public bKash/Nagad numbers and COD
  status — never admin emails or settings internals.
- Deletes in the admin panel are soft-deletes (`deleted_at`) with undo,
  once the soft-delete migration has been applied.

## PWA and forced updates

The app is installable (vite-plugin-pwa/Workbox) with an offline fallback.
When a new service worker is waiting, a blocking overlay requires the user
to tap **Update Now** before the app can be used, so customers and staff
never stay on a stale version after a publish. First installs are not
blocked. A `?sw=off` kill-switch unregisters the service worker for support
cases where a device is stuck on an old cache.

## Deployment shape

Lovable publishes the frontend from `main` and hosts the backend
(Lovable Cloud). Git sync does **not** auto-run SQL migrations or redeploy
Edge Functions; both are explicit manual steps — see
[Deployment checklist](deployment.md).
