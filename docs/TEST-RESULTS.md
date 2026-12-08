# QueuePulse Release Gate, Security Checklist & Test Results (`P0` + `P1`, Preview & Pilot Readiness)

**Date:** 2026-11-28  
**Team Sign-Off Owners:**
- **Frontend + PM:** MD Hujaifa Azad (`app/(public|staff|dev)/**`, `components/**`, `features/**`, `design/**`, `tests/frontend/**`, `tests/e2e/**`, root configs, CI, docs)
- **Backend / API:** Abdullah Md. Galib (`app/api/**`, `lib/**`, `middleware.ts`, `next.config.mjs`, `tests/unit/**`, `tests/api/**`)
- **Database:** Sheek Md. Jannatul Hassan (`database/**`, `database/supabase/migrations/**`, `database/tests/db/**`)

> **PRODUCTION GATE STATUS:** **NOT APPROVED YET** — Local automated gates pass (`100%` of sandbox-executable checks). Preview deployment to staging Supabase, live DB integration tests, headless Chromium E2E, and Real-Phone Smoke Testing remain pending credentials/hardware, and **explicit project owner approval is required before any Production deployment**.

---

## 1. Automated Verification Runs (Real Observed Command Outputs)

| Command | Scope | Pass | Fail | Skip | Observed Result / Notes |
|---|---|---:|---:|---:|---|
| `npm run typecheck` | TypeScript strict check (`tsc --noEmit`) | Pass | 0 | 0 | `0` compiler errors |
| `npm run lint` | `tsc --noEmit && node scripts/check-hygiene.mjs` | Pass | 0 | 0 | `QueuePulse hygiene check passed (0 boundary violations).` |
| `npm run test:unit` | `BE-1`/`BE-7` contracts, `server-only` isolation, `UNIT-02` DB error mapper, `UNIT-01` wait-time estimator + EN/BN dictionaries | 21 | 0 | 0 | Pure deterministic run (`3192 ms`) |
| `npm run test:frontend` (`vitest run`) | `IC-0` routing (`/settings`), `FE-2` `axe-core` WCAG 2A/2AA, `S1`–`S10`, `UNIT-06` `useQueueLive` + 50-run latency benchmark (`p50: 6.51 ms`, `p95: 9.66 ms`), P1 features (`Recall`, `Cancel`, `Undo <=30s`, `/settings`, `/reports`, `/admin`) | 34 | 0 | 0 | `9` test files passed (`9/9`), `0` `axe-core` violations |
| `npm run test:api` | P0/P1 staff & public routes, idempotency, 20 parallel calls, stale version, paused/closed, broadcast, cross-tenant `SEC-01/02`, failure/attack suite, Postman P0 collection | 10 | 0 | 1 | `7442 ms`; `1` live Supabase subtest skipped (no local Supabase/Docker in sandbox) |
| `node --test database/tests/db/*.test.mjs` | `db-v1.1` schema, `SECURITY DEFINER`, `0001..0003` migration safety, `DB-2`/`DB-3`/`DB-5`/`DB-6`/`DB-7` static invariants | 15 | 0 | 4 | `1719 ms`; `4` live Postgres subtests skipped (no Docker/Supabase CLI in sandbox) |
| `npx tsx --conditions=react-server tests/api/load-public-poll.ts` | Public polling burst benchmark (`100` concurrent viewers × `5` rounds = `500` requests) | 500/500 | 0 | 0 | `p50: 190.63 ms`, `p95: 326.20 ms`, `max: 368.88 ms`, `366.2 req/s` (*Caveat: local Express + in-memory anon stub; does not measure real Supabase/Vercel network latency*) |
| `npm run build` (`vite build`) | Production bundle compilation + mock-mode production build guard (`vite.config.ts`) | Pass | 0 | 0 | Clean bundle in `dist/` |
| `npm run security:scan` | Built artifact secret & service-role key scan (`lib/server/scan-secrets.mjs`) | Pass | 0 | 0 | `scannedFiles: 33`, `findings: []` |
| `npx playwright test --list` | E2E spec registration (`tests/e2e/smoke.spec.ts`) | 8 listed | 0 | — | All `8` specs (`E2E-01`..`E2E-08`) registered cleanly; Chromium binary not installed in sandbox |
| Live HTTP header & endpoint smoke (`curl` on `127.0.0.1:3000`) | `/q/0000...`, `/api/public/token/0000...`, `/api/health`, `/api/admin/overview` | Partial | 0 | — | `/q/0000...` returned `200 OK` with `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, strict `CSP`. `/api/*` returned `500 INTERNAL` (safe redacted envelope) because sandbox `.env` omits Supabase keys (see Section 6). |

---

## 2. `TEST-PLAN.md` Release Gate Matrix (3-Member Readiness)

| Gate ID | Release Gate | Owner | Status | Evidence / Next Action |
|---|---|---|---|---|
| **RG-01** | TypeScript strict + client/DB hygiene boundary (`0` violations) | FE+PM | **Locally Verified** | `npm run lint` passed (`0` violations) |
| **RG-02** | Wait-time estimator (`UNIT-01`) + DB error mapper (`UNIT-02`) + contracts | BE | **Locally Verified** | `npm run test:unit`: `21/21` pass |
| **RG-03** | Frontend flows (`S1`–`S10`), P1 dialogs, realtime reducer (`UNIT-06`), `axe-core` WCAG 2A/2AA | FE | **Locally Verified** | `npm run test:frontend`: `34/34` pass (`9` files, `0` axe violations) |
| **RG-04** | API concurrency (20 parallel calls), idempotency replay, stale version, cross-tenant `SEC-01/02`, failure/attack suite | BE | **Locally Verified** | `npm run test:api`: `10` pass, `1` live DB subtest skipped |
| **RG-05** | DB migration ordering (`0001..0003`), RLS, `SECURITY DEFINER` empty `search_path`, rollback notes (`DB-7`) | DB | **Locally Verified (Static)** | `database/tests/db/*.test.mjs`: `15` pass, `4` live DB subtests pending Docker/staging |
| **RG-06** | Production bundle build + zero-mock guard + secret leak scan (`SEC-05`) | FE+BE | **Locally Verified** | `npm run build` + `npm run security:scan` (`33` files, `0` findings) |
| **RG-07** | Live Supabase staging migration push + live DB/API integration tests + Supabase Advisors | DB+BE | **Not Verified (Needs Staging Creds)** | Run `database/docs/RELEASE-ROLLOUT.md` §4 Step B & C |
| **RG-08** | Headless Chromium Playwright E2E (`E2E-01`..`E2E-08`) against Preview | FE | **Not Verified (Needs Chromium + Preview)** | `npx playwright install chromium && PLAYWRIGHT_BASE_URL=... npm run test:e2e` |
| **RG-09** | Real-Phone Smoke Test (Android Chrome/Samsung Internet + iOS Safari) + Lighthouse mobile check | All 3 | **Not Verified (Needs Preview + Phone)** | Execute `docs/DEPLOYMENT-AND-PREVIEW.md` §5 |
| **RG-10** | Explicit Project Owner Approval before Production Deployment | PM / Owner | **Pending Approval** | **STOP gate active** |

---

## 3. `SECURITY.md` 3-Member Checklist

| # | Security Control | Responsible | Status | Evidence |
|---|---|---|---|---|
| **SEC-01** | Row-Level Security (RLS) enabled on every `public.*` table; cross-tenant access returns `404` | DB + BE | **Locally Verified (Static + API Sim)** | `0001_core.sql` checked by `migration-smoke.test.mjs`, `rls-isolation.test.mjs`, `staff-routes.test.ts`; live Postgres verification pending staging |
| **SEC-02** | Staff queue mutations call `SECURITY DEFINER` RPCs (`search_path=''`) with **user's JWT** (no service role for queue ops) | BE + DB | **Locally Verified** | `migration-smoke.test.mjs`, `staff-routes.test.ts`, `p1-features.test.ts`, `scripts/check-hygiene.mjs` |
| **SEC-03** | `anon` role has zero table privileges and can call **only** `get_public_token_status(code)` returning the exact 16-key projection whitelist | DB + BE + FE | **Locally Verified** | `migration-smoke.test.mjs`, `contracts.test.ts`, `public-routes.test.ts`, `s9-public-token.test.tsx` (PII strip test) |
| **SEC-04** | Zero existence oracle: invalid/expired `/q/[code]` (>12h), non-member orgs, receptionist owner-routes, and non-admin `/admin` all return generic `404` | BE + FE + DB | **Locally Verified** | `public-routes.test.ts`, `p1-features.test.ts`, `s9-public-token.test.tsx`, `p1-features.test.tsx` |
| **SEC-05** | `SUPABASE_SERVICE_ROLE_KEY` isolated to `lib/server/admin/*` (`import 'server-only'`); zero leaks in built `dist/` | BE + FE | **Locally Verified** | `p1-contracts.test.ts`, `scripts/check-hygiene.mjs`, `npm run security:scan` (`0` findings across `33` files) |
| **SEC-06** | Public headers enforced on `/q/*` and `/api/public/*`: `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `CSP` | BE | **Locally Verified (Live HTTP)** | Verified directly via `curl` on `127.0.0.1:3000/q/000...` and `/api/public/token/000...` |
| **SEC-07** | Edge/WAF rate limiting configured on `/api/public/*` and `/q/*` in Preview/Production | BE + PM | **Manual Step Pending** | In-process `lib/server/rateLimit.ts` verified; distributed Vercel/Cloudflare WAF rule pending preview setup (`docs/DEPLOYMENT-AND-PREVIEW.md` §3 Step 2) |
| **SEC-08** | Production mock-mode disabled (`NEXT_PUBLIC_API_MOCK` / `VITE_API_MOCK` blocked in `vite build`) | FE | **Locally Verified** | Enforced by `block-api-mock-in-production-build` plugin in `vite.config.ts` |
| **SEC-09** | Staging and Production Supabase projects strictly separated; Auth Redirect URL allow-list locked down (no wildcards/localhost in prod) | DB + PM | **Manual Step Pending** | Checklist documented in `database/docs/RELEASE-ROLLOUT.md` §5 & `docs/DEPLOYMENT-AND-PREVIEW.md` §2–3 |
| **SEC-10** | Never commit `.env*`, backups, or secrets; manual `pg_dump` backup taken before any prod push | All 3 | **Locally Verified / Process Active** | `.gitignore` + `npm run security:scan` + `database/docs/RELEASE-ROLLOUT.md` §3 |

---

## 4. Playwright E2E Spec Inventory (`tests/e2e/smoke.spec.ts`)

| Spec ID | Scope | Status in This Environment |
|---|---|---|
| **E2E-01** | Landing page QR code lookup validation (32-hex format), protected route redirects to `/sign-in`. | Implemented & Listed (`s1-s6-flows.test.tsx` passing in jsdom) |
| **E2E-02** | Staff sign-up, chamber onboarding, dashboard empty state, Start Queue dialog. | Implemented & Listed (`s1-s6-flows.test.tsx` passing in jsdom) |
| **Dev Gallery** | `/dev/components` responsive layout at 360px/1440px and `>=48px` touch targets. | Implemented & Listed (`components-axe.test.tsx` passing in jsdom) |
| **E2E-03 & E2E-04** | `/queue/[sessionId]` token issuance with `58 mm`/`A6` QR slip, `>=64px` NEXT double-click guard, Skip dialog, 360px/1440px fit. | Implemented & Listed (`s7-s8-queue.test.tsx` passing in jsdom) |
| **E2E-05** | Two browser contexts syncing Staff NEXT -> Patient `/q/[code]` live and under polling-only fallback. | Implemented & Listed (`use-queue-live.test.tsx` passing in jsdom) |
| **E2E-06** | P1 flows: Pause/Resume, Skip + Undo (`<=30s`), Recall to tail, Cancel confirm, `/settings` Team Invite (`S10`), `/reports` real tables, `/admin` zero-oracle 404. | Implemented & Listed (`p1-features.test.tsx` passing in jsdom) |
| **E2E-07** | Invalid/unknown `/q/[code]` generic not-found UI with `noindex` meta at 360px mobile viewport. | Implemented & Listed (`s9-public-token.test.tsx` passing in jsdom) |
| **E2E-08** | Offline/online transitions and page refresh state recovery. | Implemented & Listed (`use-queue-live.test.tsx` passing in jsdom) |

---

## 5. Real-Phone Smoke Test & Field Usability Log (To Be Filled on Preview)

| Date | Environment URL | Device & Browser | Result | Notes / Defects |
|---|---|---|---|---|
| *(Pending Preview Deploy)* | `https://<PREVIEW_URL>` | Budget Android (Chrome / Samsung Internet) | Pending | Run `docs/DEPLOYMENT-AND-PREVIEW.md` §5 checklist |
| *(Pending Preview Deploy)* | `https://<PREVIEW_URL>` | iOS (Safari) | Pending | Run `docs/DEPLOYMENT-AND-PREVIEW.md` §5 checklist |

---

## 6. Open Findings & Defect Log (`S1` Critical / `S2` Major / `S3` Minor)

- **Open `S1` Critical:** `0`
- **Open `S2` Major:** `0`
- **Open `S3` Minor / Operational Findings (Observed During Release Gate Audit):**
  1. **CSP External Font Policy on `/q/[code]` (`lib/server/securityHeaders.ts`):** Live HTTP check confirmed `font-src 'self' data:` and `style-src 'self' 'unsafe-inline'` block external Google Fonts (`Hind Siliguri`) on `/q/[code]` (browser safely falls back to system Bangla font). Backend owner should decide between self-hosting woff2 fonts or allow-listing `fonts.googleapis.com` / `fonts.gstatic.com`.
  2. **`GET /api/health` Requires Supabase Public Env Vars:** Live HTTP check returned `500 INTERNAL` when `.env` lacked `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Preview/Prod env vars must be populated before health monitoring, or Backend owner can exempt `/api/health` from Supabase env bootstrap.
  3. **Org Defaults Read-Only After Onboarding (`/settings`):** `PATCH /api/orgs/:id` and `GET /api/orgs/:id/members` are not yet in `api-v1.1`; `/settings` renders active parameters read-only with an explicit notice (zero fake save buttons).
