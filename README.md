# BellyFull

Single-restaurant website for **Belly Full**, a multicuisine restaurant & café
in Kishoreganj, Bangladesh. Customers browse the menu, order food for pickup
or home delivery (Cash on Delivery, bKash, Nagad, or WhatsApp), book a table,
and leave reviews. Staff manage everything from a built-in admin panel.

> Note: this is a single-restaurant site. It is not a multi-restaurant
> marketplace and has no rider/customer accounts.

## Tech stack

- **Frontend:** Vite + React 18 + TypeScript (strict) + Tailwind CSS + shadcn/ui
- **Backend:** Supabase — Postgres (with Row Level Security), Auth, Storage,
  and Edge Functions
- **Ordering:** server-side `create_order` RPC computes prices from the menu,
  so customers cannot tamper with totals. Rate limits, opening-hours and
  COD-enabled checks are enforced in the database, not only in the browser.
- **PWA:** installable, with offline fallback page

## Pages

| Route | What |
| --- | --- |
| `/` | Home — hero, popular items, categories, about, testimonials, FAQ |
| `/menu` | Full menu with categories |
| `/product/:id` | Dish details + reviews |
| `/checkout` | Cart checkout (COD / bKash / Nagad / WhatsApp) |
| `/auth` | Admin sign-in |
| `/69` | Admin panel (dashboard, orders, menu, categories, reservations, customers, contacts, opening hours, blog, events, media, settings, SEO) |

## Getting started

Requirements: Node.js 22+ and npm (the project's package manager —
`package-lock.json` is the only lockfile).

```bash
npm ci --ignore-scripts --legacy-peer-deps
cp .env.example .env   # fill in your Supabase project values
npm run dev
```

> `--legacy-peer-deps` is currently needed because a few packages have
> outdated peer-dependency ranges. `--ignore-scripts` skips install hooks.

### Environment variables

Frontend (`.env`, never commit the real file):

```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-anon-key
```

Supabase Edge Function secrets (set in the Supabase dashboard, not in code):

- `RESEND_API_KEY` — for order/reservation notification emails
- `EMAIL_FROM` — sender on a domain verified in Resend,
  e.g. `Belly Full <orders@your-domain.com>`. Without it, email sending is
  disabled (the Resend test sender does not deliver to customers).
- `ALLOWED_ORIGIN` — optional; restricts Edge Function CORS to the site
  origin, e.g. `https://bellyfull.lovable.app`

## Database setup

SQL migrations live in `supabase/migrations/` and are applied in filename
order in the Supabase SQL editor (or with the Supabase CLI). Always back up
the database before applying a new migration, and confirm opening hours are
set in the admin panel — orders are rejected while the restaurant is closed.

Edge Functions live in `supabase/functions/`:

- `get-payment-info` — returns the public bKash/Nagad numbers + COD status
- `send-notification` — admin-only order/reservation emails via Resend

### Creating an admin

1. Create a user in Supabase Auth (Authentication → Users).
2. Insert a row into `public.user_roles` with that user's id and role `admin`.
3. Sign in at `/auth`, then open the admin panel at `/69`.

Payment numbers, delivery charge, minimum order and opening hours are managed
in the admin panel (Settings / Opening Hours), not in code.

## Scripts

```bash
npm run dev        # sitemap generation + Vite dev server
npm run build      # typecheck (tsc -b) + production build
npm run typecheck  # TypeScript only
npm test           # smoke tests (node:test via tsx)
npm run lint       # ESLint
npm run preview    # preview the production build
```

CI (`.github/workflows/ci.yml`) runs install, typecheck, tests and build on
every push and pull request.

## Deployment

The frontend is a static Vite build (`dist/`), deployable to Vercel, Netlify,
Cloudflare Pages or similar. Set the `VITE_SUPABASE_*` environment variables
in the hosting platform before deploying — the build does not read a
committed `.env`. Database migrations and Edge Functions are deployed
separately through Supabase.

## Project structure

```
src/
  components/   UI sections + shadcn/ui primitives (components/ui)
  contexts/     Cart state (validated, capped, price-refreshed at checkout)
  hooks/        Opening-hours status, toasts, etc.
  integrations/ Supabase client + generated types
  lib/          Pure helpers (cart sanitization, image URLs, …)
  pages/        Routes, including pages/admin/*
supabase/
  migrations/   Database schema, RLS policies, RPCs
  functions/    Edge Functions (payment info, email notifications)
scripts/        Sitemap generation (runs before dev/build)
tests/          Smoke tests
```
