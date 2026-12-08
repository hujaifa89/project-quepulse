# QueuePulse Documentation & Project Baseline (`IC-0`)

**Project:** QueuePulse — Smart Live Serial & Wait-Time Predictor SaaS (SE 331 Capstone, Daffodil International University)  
**Team Ownership:**
- **Frontend + PM:** MD Hujaifa Azad (`app/page.tsx`, `app/(public)/**`, `app/(staff)/**`, `components/**`, `features/**`, `design/**`, `src/**`, `tests/frontend/**`, `tests/e2e/**`, root configs, CI, PR/branch governance)
- **Backend / API:** Abdullah Md. Galib (`app/api/**`, `lib/**`, `middleware.ts`, `next.config.mjs`, `postman/**`, `tests/unit/**`, `tests/api/**`)
- **Database:** Sheek Md. Jannatul Hassan (`database/**`, `database/supabase/migrations/**`, `database/types/database.ts`)

---

## 1. Documentation Consistency Audit (`IC-0`)

| Document / Artifact | Current Version / Status | Path in Repository | Consistency Notes |
|---|---|---|---|
| **Database Contract** | `db-v1.1` (P0 + P1) | `database/docs/DB-CONTRACT.md` | Authoritative; matches `0001_core.sql`, `0002_advisor_fixes.sql`, `0003_p1_features.sql`. |
| **Database Rollout Runbook** | `DB-7` | `database/docs/RELEASE-ROLLOUT.md` | Covers staging/prod push, `pg_dump` backups, Auth URLs, and 12-month retention. |
| **ERD** | `db-v1.1` (synced) | `docs/ERD.md` | Header updated in `IC-0` to reflect `0003_p1_features.sql` and admin views. |
| **API Contract** | `api-v1.1` (P0 + P1) | `docs/API-CONTRACT.md` | Authoritative; documents all P0 + P1 endpoints, `404` owner policies, and server-only `/admin`. |
| **Test Results & Release Gates** | Active (`P0` + `P1`, Preview Readiness) | `docs/TEST-RESULTS.md` | Records real observed test runs, `TEST-PLAN.md` release gates, and 3-member `SECURITY.md` checklist. |
| **Deployment & Preview Runbook** | Active (Pilot Readiness) | `docs/DEPLOYMENT-AND-PREVIEW.md` | Vercel project/env matrix (Preview -> staging, Prod -> prod), manual credential steps, real-phone smoke checklist, and Production STOP gate. |
| **Known Limitations** | Active (Pilot Readiness) | `docs/KNOWN-LIMITATIONS.md` | Honest log of sandbox limits, CSP font fallback, rate-limiter scope, read-only org defaults, and MVP boundaries. |
| **Pilot Material (Bangla + Slips)** | Active (Pilot Readiness) | `docs/PILOT-MATERIAL.md` | 1-page Bangla receptionist quick guide, `58 mm` thermal & `A6` QR slip layout specs, and counter standee copy. |
| **Capstone Demo & Report Map** | Active (SE 331 DIU) | `docs/CAPSTONE-DEMO-AND-REPORT-MAP.md` | 6-minute two-device demo choreography + `proposal module -> feature -> code -> test` traceability matrix. |
| **Migrations Location** | Active | `database/supabase/migrations/` | **Note:** Migrations live under `database/supabase/` (not top-level `/supabase/`). Run Supabase CLI commands from `database/`. |
| **Runtime Entry Point** | Vite 8 + React 19 + Express on port `3000` | `server.ts`, `src/App.tsx`, `app/**` | **Note:** `app/api/**` mounts onto Express via `lib/server/expressApp.ts`, and `src/App.tsx` renders `app/page.tsx`, `app/(public)/**`, and `app/(staff)/**` cleanly on port 3000 without overwriting `server.ts` with `create-next-app`. |

---

## 2. Branch & Pull Request Convention

- **Protected Main:** `main` is the single integration branch. Never commit secrets or `.env*` files.
- **Branch Naming:**
  - `feat/<area>-<topic>` (e.g., `feat/fe-public-live-view`, `feat/be-p1-endpoints`, `feat/db-migrations`)
  - `fix/<area>-<topic>` (e.g., `fix/fe-stale-version-refresh`)
  - `docs/<topic>` (e.g., `docs/ic0-baseline`)
- **PR Checklist:** `.github/PULL_REQUEST_TEMPLATE.md` requires folder boundary verification, real test command output (`npm run typecheck && npm run lint && npm test && npm run build`), `docs/TEST-RESULTS.md` updates, and the 7-part engineering report.
- **Code Review Routing:** Configured in `/CODEOWNERS`.

---

## 3. Baseline Dependencies & Compatibility

| Package | Purpose | Compatibility Verified |
|---|---|---|
| `zod` (`^4.6.7`) | Strict runtime & compile-time contract validation | Active (`lib/contracts/*`) |
| `@supabase/supabase-js` (`^2.119.2`) & `@supabase/ssr` (`^0.12.7`) | Staff Auth, RLS-scoped server clients, and Broadcast subscriptions | Active (`lib/supabase/*`) |
| `qrcode.react` (`^4.2.0`) | Printable client-side SVG QR codes on token slips | React 19 compatible |
| `vitest` (`^5.1.2`) | Fast unit & component test runner for `tests/frontend/` | Vite 8 + Node 22 compatible |
| `@playwright/test` (`^1.65.1`) | End-to-end browser tests in `tests/e2e/` | Chromium E2E runner |
| `clsx`, `tailwind-merge`, `class-variance-authority` (`shadcn/ui` primitives) | Accessible, composable UI primitives in `components/ui/*` | Tailwind CSS v4 compatible |
| `server-only` (`^0.0.1`) | Compile-time guard keeping `lib/server/admin/*` out of client bundles | Active (`--conditions=react-server` on server/tests) |

*(Note: `typescript-eslint` was intentionally NOT installed because its published peer dependency `<6.1.0` conflicts with the workspace's `typescript@^7.0.2`; `npm run lint` executes `tsc --noEmit && node scripts/check-hygiene.mjs` instead.)*

---

## 4. Verification Commands

```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run test:integration
npm run build
npm run security:scan
```
