# QueuePulse — Deployment, Vercel Env Vars, Preview & Real-Phone Smoke Runbook

**Last Updated:** 2026-11-28  
**Owner:** MD Hujaifa Azad (PM & Frontend) with Abdullah Md. Galib (Backend/API) & Sheek Md. Jannatul Hassan (Database)

> **PRODUCTION STOP GATE:** Do **NOT** trigger any Production deployment (`queuepulse-prod` DB push or Production web deploy) without explicit written approval from the project owner after all Preview gates and the Real-Phone Smoke Test pass.

---

## 1. Runtime & Hosting Architecture Note

The repository follows Next.js App Router folder boundaries (`app/api/**`, `app/(public)/**`, `app/(staff)/**`, `next.config.mjs`) and currently executes cleanly via **`server.ts`** (Node.js 22 + Express + Vite 8 + React 19 + SSR `/q/:code` renderer on port `3000`, started with `npm run build && npm start` using `--conditions=react-server`).

Choose one of the two supported preview/pilot deployment paths:
- **Path A (Vercel Project — Recommended for SE 331 Capstone Preview):** Connect the GitHub repository to Vercel using Node.js 22 (`server.ts` Express entrypoint or Next.js App Router runtime). Verify the `NODE_OPTIONS=--conditions=react-server` environment variable is set so `server-only` admin modules (`lib/server/admin/*`) load exclusively on the server.
- **Path B (Cloud Run / Node Container Preview):** Run `npm ci && npm run build && NODE_ENV=production PORT=3000 npm start` (matches the AI Studio Preview & Shared App runtime directly).

---

## 2. Vercel Project & Environment Variable Matrix

Create **one Vercel project** (`queuepulse`) linked to the GitHub repository, with **strictly isolated Supabase projects** per environment:

| Environment Variable | Preview (`queuepulse-staging`) | Production (`queuepulse-prod`) | Exposure / Secret Rule |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<STAGING_REF>.supabase.co` | `https://<PROD_REF>.supabase.co` | Public (anon URL) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `<STAGING_ANON_KEY>` | `<PROD_ANON_KEY>` | Public (RLS-restricted anon key) |
| `VITE_SUPABASE_URL` | `https://<STAGING_REF>.supabase.co` | `https://<PROD_REF>.supabase.co` | Public (same as `NEXT_PUBLIC_SUPABASE_URL`) |
| `VITE_SUPABASE_ANON_KEY` | `<STAGING_ANON_KEY>` | `<PROD_ANON_KEY>` | Public (same as `NEXT_PUBLIC_SUPABASE_ANON_KEY`) |
| `SUPABASE_SERVICE_ROLE_KEY` | `<STAGING_SERVICE_ROLE_KEY>` | `<PROD_SERVICE_ROLE_KEY>` | **Server-only Secret** (Mark Sensitive; NEVER prefix with `NEXT_PUBLIC_` or `VITE_`) |
| `APP_URL` | `https://<preview-domain>` | `https://<prod-domain>` | Public base URL for links/callbacks |
| `NODE_OPTIONS` | `--conditions=react-server` | `--conditions=react-server` | Server runtime flag for `server-only` modules |
| `NEXT_PUBLIC_API_MOCK` | **UNSET** (Forbidden) | **UNSET** (Forbidden) | `vite.config.ts` hard-fails production builds if `"true"` |
| `VITE_API_MOCK` | **UNSET** (Forbidden) | **UNSET** (Forbidden) | `vite.config.ts` hard-fails production builds if `"true"` |

> **Never share credentials** between Preview (`queuepulse-staging`) and Production (`queuepulse-prod`). Never commit `.env`, `.env.local`, or service-role keys to Git.

---

## 3. Manual Steps Requiring Credentials (Cannot Be Executed in Sandbox)

Complete Steps 1–5 in order before declaring Preview ready. **STOP before Step 6.**

### Step 1 — Provision Staging Supabase Project (`queuepulse-staging`) *(DB Owner)*
1. Create `queuepulse-staging` in Supabase Dashboard (region: `ap-southeast-1` Singapore for Bangladesh latency).
2. Follow `database/docs/RELEASE-ROLLOUT.md` §4 Step B from `database/`:
   ```bash
   cd database
   npx supabase login
   npx supabase link --project-ref <STAGING_PROJECT_REF>
   npx supabase db push --dry-run
   npx supabase db push
   ```
3. Run the RLS, table-grant, anon-routine, and Advisor verification queries listed in `database/docs/RELEASE-ROLLOUT.md` §4 Step B.4.
4. Configure **Authentication → URL Configuration**:
   - Site URL: `https://<staging-preview-domain>`
   - Redirect URLs: exact staging preview URL(s) + `/api/auth/callback` (no `*` wildcards).
5. **Do NOT run `database/supabase/seed.sql`** against staging or production.

### Step 2 — Configure Vercel Project & Staging Env Vars *(PM / Frontend Owner)*
1. In Vercel Dashboard → **Add New Project** → import the QueuePulse GitHub repo.
2. Under **Settings → Git**, keep `main` as Production branch and disable automatic Production promotion (or use a `staging` branch / Preview PR workflow) until owner approval is granted.
3. Under **Settings → Environment Variables**, add all **Preview** variables from Section 2 targeting **Preview** only.
4. Under **Settings → Security / Firewall**, configure edge rate limiting on `/api/public/*` (`<= 120 req/min/IP`) and `/q/*` (`<= 60 req/min/IP`) if supported by the active Vercel plan (verify current plan eligibility before enabling).

### Step 3 — Deploy Preview Build *(PM + Backend Owner)*
1. Open a Preview PR (e.g., `chore/preview-pilot-readiness`) or run `vercel` (without `--prod`) using authenticated CLI credentials.
2. Verify CI workflow (`.github/workflows/ci.yml`) is 100% green:
   - `npm ci` -> `npm run typecheck` -> `npm run lint` -> `npm test` -> `npm run build` -> `npm run test:integration` -> `npm run security:scan`.
3. Verify Preview deployment URL responds cleanly:
   ```bash
   curl -i "https://<PREVIEW_URL>/api/health"
   curl -i "https://<PREVIEW_URL>/api/public/token/00000000000000000000000000000000"
   curl -sS -D - -o /dev/null "https://<PREVIEW_URL>/q/00000000000000000000000000000000"
   curl -i "https://<PREVIEW_URL>/api/admin/overview"
   ```
   - Expected:
     - `/api/health` -> `200 OK` `{ "ok": true, "timestamp": "..." }`
     - `/api/public/token/000...` -> `404 NOT_FOUND` + `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`
     - `/q/000...` -> `200 OK` generic not-found HTML + identical security headers
     - `/api/admin/overview` -> `401 UNAUTHENTICATED` (anonymous) and `404 NOT_FOUND` (logged-in non-admin)

### Step 4 — Run Live Integration & Playwright E2E Against Staging/Local *(All 3 Members)*
1. Local Docker Supabase verification (`DB` + `BE`):
   ```bash
   cd database && npx supabase start && npx supabase db reset
   # Export local 127.0.0.1 Supabase keys, then from repo root:
   npm run test:integration
   ```
2. Headless Chromium E2E verification (`FE`):
   ```bash
   npx playwright install chromium
   PLAYWRIGHT_BASE_URL="https://<PREVIEW_URL>" npm run test:e2e
   ```
3. Optional staging public poll benchmark (`BE`):
   ```bash
   LOAD_BASE_URL="https://<PREVIEW_URL>" LOAD_PUBLIC_CODE="<VALID_STAGING_32HEX_CODE>" \
     npx tsx --conditions=react-server tests/api/load-public-poll.ts
   ```

### Step 5 — Real-Phone Smoke Test Checklist (Mandatory Before Production Approval)

Execute on at least **one budget Android phone (Chrome / Samsung Internet on 4G/3G)** and **one iOS phone (Safari)** against the **Preview URL** (`https://<PREVIEW_URL>`):

| # | Smoke Test Step | Expected Result | Pass / Fail | Device / Notes |
|---|---|---|---|---|
| 1 | Laptop: Staff signs up / signs in, creates a test chamber, opens a queue session, and issues Token `#1` & `#2`. | Token `#1` & `#2` issued cleanly; printable QR slip renders for both `58 mm` and `A6`. | [ ] Pending | |
| 2 | Print or display Token `#2` QR slip; scan QR using phone camera (no app install, no login). | Opens `/q/[code]` directly; displays `Token #2`, `Now Serving` (`—` or `#1`), people ahead, honest wait range (`Estimated wait: ...`), and `Live` badge. | [ ] Pending | |
| 3 | Phone: Toggle `বাংলা` button. | Headings, status labels, Bangla numerals (`#২`), and wait-time range render legibly with no horizontal overflow at `360 px` width. | [ ] Pending | |
| 4 | Laptop: Press **Next** to start serving `#1`, then **Pause**, then **Resume**, then **Next** to call `#2`. | Phone updates within ~1–3 seconds (or <=15 s on polling fallback); Paused banner appears while paused and clears on resume; `#2` switches to "Your turn now!". | [ ] Pending | |
| 5 | Phone: Enable **Sound & Vibrate: On** while `#2` is within near-turn threshold (`<=3` ahead), advance queue. | Alert banner + chime (and vibration on Android) trigger **once** per state change (no repeated buzzing on polls). | [ ] Pending | |
| 6 | Phone: Enable Airplane Mode for 20 seconds, advance queue on laptop, then disable Airplane Mode. | Phone shows offline/reconnecting banner while offline, then reconciles to latest authoritative version automatically on reconnect. | [ ] Pending | |
| 7 | Phone: Open an invalid link `/q/deadbeefdeadbeefdeadbeefdeadbeef` and view page source/network response. | Generic "Queue link not found" UI; zero org/patient/internal IDs leaked; `noindex` meta present. | [ ] Pending | |
| 8 | Laptop: Test **Skip** (confirm dialog), **Undo (<=30s)** (confirm dialog), **Recall** (confirm dialog), **Cancel** (confirm dialog), `/settings` Team Invite, `/reports` tables, and `/admin` non-admin `404`. | Every risky action asks confirmation; `/reports` shows real counts only; non-admin `/admin` renders generic `Page Not Found`. | [ ] Pending | |
| 9 | Laptop: Close session and run `npm run security:scan`. | Session transitions to `closed`; patient phone shows session closed state; `security:scan` reports `0` findings. | [ ] Pending | |

Record observed dates, devices, and pass/fail results in `docs/TEST-RESULTS.md` §5.

---

### Step 6 — Production Deployment (`queuepulse-prod`) — **STOP FOR EXPLICIT OWNER APPROVAL**

> **DO NOT PROCEED** until Steps 1–5 are green, `docs/TEST-RESULTS.md` is signed off by all 3 members, and the project owner explicitly approves Production deployment.

When approved:
1. Provision `queuepulse-prod` on an appropriate paid Supabase plan (verify automated daily backups & no 7-day inactivity pause per `database/docs/RELEASE-ROLLOUT.md` §6).
2. Run pre-migration backup (`pg_dump`) per `database/docs/RELEASE-ROLLOUT.md` §3.
3. Push `0001..0003` migrations from `database/` (`npx supabase db push --dry-run` -> `npx supabase db push`).
4. Set Production-only env vars in Vercel (Section 2) and configure strict Production Auth Redirect URLs (`https://<production-domain>/api/auth/callback` only — zero `localhost` or preview URLs).
5. Promote approved commit to Production and run a read-only production health + security-header check.
