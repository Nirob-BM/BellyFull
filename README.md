# BellyFull

**Live site:** [bellyfull.lovable.app](https://bellyfull.lovable.app)

Single-restaurant website and admin system for **Belly Full**, a multicuisine
restaurant & café in Kishoreganj, Bangladesh. Customers browse the menu, order
food for pickup or home delivery, book a table, read the blog, see events and
leave reviews. Staff manage the whole operation from a built-in admin panel.

> This is a single-restaurant site. It is not a multi-restaurant marketplace
> and has no rider or customer accounts.

## Features

### Customer site

- Menu with categories, dish details, photos and customer reviews
- Cart and checkout — Cash on Delivery, bKash, Nagad or WhatsApp ordering
- Server-side price calculation, so order totals cannot be tampered with
- Opening-hours aware ordering (orders are blocked while closed)
- Table reservations and contact form
- Blog (`/blog`) and events (`/events`) pages managed from the admin panel
- Google review call-to-action
- Installable PWA with offline fallback and a **forced-update banner**: when a
  new version is published, open apps must update before they can be used

### Admin panel (`/69`)

- Dashboard with today's tasks, revenue comparisons, charts, recent orders,
  best sellers and live pending-count badges
- Orders: status workflow (pending → approved → preparing → ready for pickup /
  out for delivery → delivered / rejected), payment screenshot viewing,
  server-side search, filters and CSV export
- Menu, categories, media library, blog posts, events and review moderation
- Reservations, customers and contact submissions
- Opening hours and site settings (payment numbers, delivery, COD toggle)
- Soft-delete with undo and a Deleted view for orders, reservations,
  contacts and reviews
- Mobile-friendly layout with bottom navigation on phones

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | Vite, React 18, TypeScript (strict), Tailwind CSS, shadcn/ui |
| Routing / data | React Router, TanStack Query, Supabase JS client |
| Backend | Supabase via **Lovable Cloud** — Postgres with Row Level Security, Auth, Storage, Edge Functions |
| PWA | vite-plugin-pwa (Workbox), forced-update overlay |
| Hosting | Lovable (published from this repository's `main` branch) |
| CI | GitHub Actions — typecheck, tests and build on push / pull request |

Ordering is enforced in the database, not only in the browser: the
`create_order` RPC computes prices from the menu, and rate limits,
opening-hours and COD-enabled checks run server-side.

## Pages

| Route | What |
| --- | --- |
| `/` | Home — hero, popular items, categories, about, testimonials, FAQ |
| `/menu` | Full menu with categories |
| `/product/:id` | Dish details and reviews |
| `/checkout` | Cart checkout (COD / bKash / Nagad / WhatsApp) |
| `/blog`, `/blog/:slug` | Published blog posts |
| `/events` | Upcoming and past events |
| `/auth` | Admin sign-in |
| `/69` | Admin panel (see [Admin guide](docs/admin-guide.md)) |

## Getting started

Requirements: Node.js 22+ and npm.

```bash
npm ci --ignore-scripts --legacy-peer-deps
cp .env.example .env   # fill in your Supabase project values
npm run dev
```

> `--legacy-peer-deps` is currently needed because a few packages have
> outdated peer-dependency ranges. `--ignore-scripts` skips install hooks.

### Environment variables

Frontend (`.env` — variable names only; never commit real secrets):

```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-anon-key
```

These two values are public/publishable by design. The production Lovable
build reads them from the committed `.env`, so **do not delete `.env` from
this repository** or the published site will render blank.

Edge Function secrets are set in the backend dashboard, never in code:

- `RESEND_API_KEY` — order/reservation notification emails
- `EMAIL_FROM` — sender on a verified domain; without it email is disabled
- `ALLOWED_ORIGIN` — optional CORS restriction for Edge Functions

## Scripts

```bash
npm run dev        # sitemap generation + Vite dev server
npm run build      # typecheck (tsc -b) + production build
npm run typecheck  # TypeScript only
npm test           # unit tests (node:test via tsx)
npm run lint       # ESLint
npm run preview    # preview the production build
```

## Database and Edge Functions

- SQL migrations live in `supabase/migrations/` and are applied in filename
  order. **Git sync does not auto-run migrations** — apply new SQL manually in
  the Lovable SQL editor (More → Database → Manage → SQL editor) after taking
  a backup. See [Deployment checklist](docs/deployment.md).
- Edge Functions live in `supabase/functions/` (`get-payment-info`,
  `send-notification`) and likewise need an explicit redeploy after changes.
- Creating an admin: create the user in Auth, insert a `public.user_roles`
  row with role `admin`, then sign in at `/auth` and open `/69`.

Payment numbers, delivery charge, minimum order and opening hours are managed
in the admin panel (Settings / Opening Hours), not in code.

## Deployment

Production is published through **Lovable**, which syncs two-way with this
repository's `main` branch:

1. Merge the pull request into `main` (CI must pass).
2. Apply any new migration SQL in the Lovable SQL editor.
3. Publish in Lovable and verify the live site and `/69` admin.
4. Installed PWAs will show the forced-update banner for the new version.

Full steps: [Deployment checklist](docs/deployment.md).

## Project structure

```text
src/
  components/    UI sections + shadcn/ui primitives (components/ui)
  contexts/      Cart state (validated, capped at 20/item, price-checked)
  hooks/         Opening-hours status, toasts, etc.
  integrations/  Supabase client + generated types
  lib/           Pure helpers (cart sanitization, image URLs, …)
  pages/         Routes, including pages/admin/*
  pwa/           Service-worker registration + forced-update logic
supabase/
  migrations/    Database schema, RLS policies, RPCs
  functions/     Edge Functions (payment info, email notifications)
scripts/         Sitemap generation (runs before dev/build)
tests/           Unit tests
docs/            Architecture, admin guide, deployment checklist
```

## Documentation

- [Architecture](docs/architecture.md) — how the pieces fit together
- [Admin guide](docs/admin-guide.md) — running the restaurant from `/69`
- [Deployment checklist](docs/deployment.md) — merge → migrate → publish → verify

## Contributing

Work on a branch, keep changes scoped, and open a pull request into `main`.
Before requesting review: `npm run typecheck`, `npm test` and
`npm run build` must pass. Database changes need a new migration file plus
the exact SQL to run in the PR description. Never commit secrets; the only
committed env values are the public `VITE_SUPABASE_*` pair described above.

## Status and license

Private project for Belly Full restaurant; no open-source license is granted.
All rights reserved by the owner.
