# QueuePulse — Known Limitations & Pilot Caveats

**Last Updated:** 2026-11-28  
**Audience:** Project team (MD Hujaifa Azad, Abdullah Md. Galib, Sheek Md. Jannatul Hassan), SE 331 examiners, and pilot chamber owners/staff.

This document lists every verified technical, operational, and product-scope limitation before preview and pilot rollout. No item here is hidden or deferred silently.

---

## 1. Environment & Verification Limits (Sandbox vs. Staging/Pilot)

| Limitation | Impact | Required Action Before Pilot |
|---|---|---|
| **No Docker / Supabase CLI in build sandbox** | Live PostgreSQL integration tests (`DB-2`, `DB-3`, `DB-5`, `DB-6` live subtests and `tests/api/live-supabase.test.ts`) were skipped (`5` live subtests total) while static SQL/RPC/API contract tests ran and passed (`25` passed). | Database & Backend owners must execute `supabase start && supabase db reset` locally and run `npm run test:integration` against local/staging Supabase before preview sign-off. |
| **No Chromium binary in build sandbox** | All `8` Playwright E2E specs in `tests/e2e/smoke.spec.ts` are written and listed cleanly (`npx playwright test --list`), and corresponding flows are verified in `jsdom` + `axe-core` (`34` Vitest tests), but live Chromium execution has not run inside this container. | Run `npx playwright install chromium && npm run test:e2e` on a workstation or CI runner against Preview. |
| **Real-phone smoke test, Lighthouse mobile audit, & field usability not yet executed** | Real-world 3G/4G radio latency, low-end Android rendering, thermal printer output, and Dhaka chamber usability have not been physically measured yet. | Execute the Real-Phone Smoke Test Checklist (`docs/DEPLOYMENT-AND-PREVIEW.md` §5) on Preview before any clinic pilot. |

---

## 2. Observed Technical Limitations (Verified in Code & Local Runtime)

1. **Public Page CSP (`font-src 'self' data:`) Blocks External Google Fonts on `/q/[code]`:**
   - Live HTTP check on `GET /q/00000000000000000000000000000000` confirmed `Content-Security-Policy` sets `style-src 'self' 'unsafe-inline'` and `font-src 'self' data:`, while `index.html` loads `Hind Siliguri` / `Inter` / `JetBrains Mono` from `https://fonts.googleapis.com` and `https://fonts.gstatic.com`.
   - **Behavior today:** Strict CSP protects `/q/*` from external asset exfiltration, so mobile browsers fall back gracefully to the OS system Bangla/sans fonts (e.g., Noto Sans Bengali on Android).
   - **Fix option (Backend/API owner):** Either self-host `Hind Siliguri` woff2 files under `public/fonts/` (recommended for low-bandwidth BD phones + zero third-party requests) or add `https://fonts.googleapis.com` / `https://fonts.gstatic.com` to `lib/server/securityHeaders.ts`.

2. **`GET /api/health` Returns `500 INTERNAL` If Supabase Public Env Vars Are Missing:**
   - Observed in live local HTTP smoke test when `.env` lacked `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
   - **Mitigation:** Ensure staging/prod Supabase env vars are configured in Preview/Production before pointing uptime monitors at `/api/health`. Backend owner can optionally exempt `/api/health` from strict env bootstrap validation if liveness checks without DB config are desired.

3. **In-Process Rate Limiter Is Single-Instance Only:**
   - `lib/server/rateLimit.ts` enforces sliding-window limits in Node.js process memory. Under multi-instance serverless or autoscaled deployments, per-instance memory does not share counters across pods.
   - **Mitigation:** Configure edge/WAF rate limiting on `/api/public/*` (`<= 120 req/min/IP`) and `/q/*` (`<= 60 req/min/IP`) in Vercel Firewall / Cloudflare before public pilot traffic (verify plan eligibility first).

4. **Organization Defaults Are Read-Only After Onboarding (`/settings`):**
   - `SettingsScreen` (`S10`) displays the active chamber's `timezone`, `default_service_minutes`, and `near_turn_threshold` read-only because `PATCH /api/orgs/:id` is not yet part of `api-v1.1`.
   - Similarly, `/settings` displays team members invited during the current browser session because `GET /api/orgs/:id/members` is not yet exposed.

5. **Staff Invite Requires Target User's Auth UUID (`POST /api/orgs/:id/members`):**
   - Owners add receptionists by pasting the receptionist's Supabase Auth User UUID (displayed with a one-click Copy button on the receptionist's `/settings` page after they sign up). Email-based invite links are not implemented in P1.

6. **Runtime Packaging Note (`Vite 8 + Express` vs. Native Next.js Build):**
   - Per `docs/README.md` §1, the workspace runs on `server.ts` (Express + Vite 8 + React 19 + SSR `/q/:code` renderer) while maintaining Next.js App Router file conventions (`app/api/**`, `app/(public)/**`, `app/(staff)/**`, `next.config.mjs`).
   - Deploying to Vercel requires either deploying the Node/Express entrypoint (`server.ts` / Cloud Run / Render / Fly.io) or completing a thin Next.js adapter wrapper before running `next build`. See `docs/DEPLOYMENT-AND-PREVIEW.md` §1 for exact instructions.

---

## 3. Product & Domain Limitations (By Design for MVP / P1)

1. **One Active Queue Session per Organization:**
   - Enforced at the database layer (`unique` partial index on `queue_sessions` where `status in ('open','paused')`). Multi-doctor or multi-counter parallel queues within one organization are deferred to P2.

2. **Wait-Time Estimator Cold Start (`N < 3` Completed Valid Services):**
   - Until at least 3 valid, non-interrupted service durations (`30 s` to `90 min`) are recorded in the session, the estimator uses the organization's `default_service_minutes` and widens the range to `±30%` ("rough estimate").
   - Estimates are intentionally displayed as ranges rounded to 5 minutes (e.g., `Estimated wait: 25–40 minutes`) and never promise an exact clock time.

3. **Undo Window Limited to `<= 30 Seconds` and Immediately Prior `complete`/`skip`:**
   - `undo_last_action` rejects undo attempts older than 30 seconds or when another mutation occurred afterward, preserving audit integrity and preventing patient serial confusion.

4. **Public Token Links Expire 12 Hours After Session Close:**
   - After 12 hours post-close, `/q/[code]` returns the generic not-found view (no existence oracle). Patients cannot view historical visits through old QR slips.

5. **In-Page Alerts Only (No Background Push / SMS / WhatsApp):**
   - Near-turn alerts (banner + opt-in sound/vibration) require the patient's browser tab to remain open. Web Push, SMS, WhatsApp notifications, waiting-room TV boards, and custom clinic branding are P2 scope.

6. **Audio/Vibration Restrictions on Mobile Browsers:**
   - iOS Safari and Android Chrome block autoplay audio and `navigator.vibrate` without an explicit user gesture; therefore Sound & Vibrate defaults to **Off** and must be toggled **On** by the patient. iOS Safari does not support the Web Vibration API (`navigator.vibrate`), so iOS users receive the visual banner + Web Audio chime only.

7. **Supabase Plan Requirement for Real Clinics:**
   - Supabase Free tier pauses projects after 7 days of inactivity and lacks automated daily backups and PITR. **Production clinic pilots must NOT run on an unmonitored Free-tier project.**
