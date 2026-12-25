# Deployment checklist

Production: **Lovable** publishes the frontend from `main`; the backend is
Supabase via Lovable Cloud. Git sync alone does not deploy database or
Edge Function changes.

## Before merging

- [ ] `npm run typecheck`, `npm test` and `npm run build` pass locally
- [ ] CI is green on the pull request
- [ ] New migration files are included, with the exact SQL in the PR body
- [ ] No secrets in the diff (only the public `VITE_SUPABASE_*` pair in `.env`)
- [ ] `.env` still present in the repo — the Lovable build needs it

## Merge and migrate

- [ ] Merge the PR into `main`
- [ ] Back up the database (Lovable → More → Database → Manage → Settings →
      Export project data, or confirm the daily backup)
- [ ] Apply new migration SQL in filename order
      (Lovable → More → Database → Manage → SQL editor)
- [ ] Redeploy changed Edge Functions (`supabase/functions/*`) explicitly

## Publish and verify

- [ ] Wait for Lovable to sync the latest `main`, then Publish
- [ ] Live home page renders (not blank) and menu loads
- [ ] `/69` admin loads and the changed area works
- [ ] Place/verify a test order flow when ordering code changed
- [ ] Installed PWA shows the forced-update banner and updates cleanly;
      a device stuck on an old cache can open `/?sw=off` once, then reopen

## Rollback notes

Revert the merge commit on `main` and publish again for frontend issues.
Database migrations are forward-only: write a compensating migration instead
of editing an applied one.
