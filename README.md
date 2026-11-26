# AWKUM CS Welcome & Farewell Party 2026 — Registration & Gate Pass System

Full-stack registration, CR/GR cash reconciliation, cryptographic QR pass rendering, and offline-capable gate scanner for the **Department of Computer Science, Abdul Wali Khan University Mardan (AWKUM)**.

---

## Architecture & Portals

### Public Student Pages
- **`/`** — Event landing page (hero, fee badge, 4-step guide, gallery lightbox, FAQ, sticky mobile CTA).
- **`/register`** — 4-step online registration wizard (Details → Portrait Photo → Easypaisa/Bank Receipt → Review & Terms) with `localStorage` draft autosave and client image compression.
- **`/register/success`** — Copyable Registration ID (`AWKUM-CS-2026-xxxx`) and downloadable registration slip.
- **`/status`** — Pass lookup (Reg ID + registered mobile), `"Forgot Reg ID?"` recovery, missing portrait upload (for cash students), resubmit flow, and 3D-tilt PNG pass download.

### Hidden Staff & CR/GR Portals (Direct Links Only — `noindex, nofollow`)
- **`/cr/apply`** — CR/GR onboarding application (enters waiting list `pending_approval`).
- **`/cr/login`** — CR/GR email/password sign-in.
- **`/cr/status`** — CR/GR waiting list & post-approval party fee payment portal.
- **`/cr`** — Scoped CR/GR Cash Desk (only their own class/section, student count & total cash collected).
- **`/login` → `/auth/mfa`** — Admin (`aal2` TOTP 2FA mandatory) and Gate Scanner sign-in.
- **`/admin`** — Admin console: dashboard KPIs, registration queue (`/admin/registrations`), side-by-side signed photo/receipt review (`/admin/registrations/[id]`), CR/GR cash handover ledger (`/admin/cash`), live gate check-ins (`/admin/scans`), staff & CR/GR onboarding (`/admin/staff`, `super_admin` only), settings (`/admin/settings`), and 9-sheet `.xlsx` export (`/api/admin/export`).
- **`/scanner`** — Portrait-first PWA gate scanner (`BarcodeDetector` + `jsQR`, IndexedDB offline manifest cache, automatic sync).

---

## Environment Variables (`.env.local` / Vercel)

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=

PASS_SECRET=                # 64-hex random secret for HMAC-SHA256 QR tokens
CRON_SECRET=                # Bearer secret for /api/cron/* endpoints

# Optional Cloudflare Turnstile keys
NEXT_PUBLIC_TURNSTILE_SITE_KEY=
TURNSTILE_SECRET_KEY=
```

---

## Local Development & Verification

```bash
npm install
npm run dev
```

Automated verification checks:
- `npm run typecheck`
- `npm run lint`
- `npm run build`
- `npm run verify:phase1` (RLS, private buckets, Upstash Redis)
- `node scripts/verify-phase8-security.mjs` (bundle secret scan, RLS, headers, auth gates)

---

## Production Deployment (Vercel)

1. Push repository to GitHub and import into **Vercel**.
2. Add all environment variables from `.env.local` in **Vercel → Project Settings → Environment Variables**.
3. `vercel.json` automatically schedules daily cron jobs:
   - `GET /api/cron/backup` (`0 21 * * *` UTC / 2:00 AM PKT) — saves a 9-sheet `.xlsx` backup to the private `backups` bucket (retains latest 14).
   - `GET /api/cron/cleanup-uploads` (`30 21 * * *` UTC) — deletes unreferenced uploads older than 24 hours.
4. Set `CRON_SECRET` in Vercel so scheduled cron invocations are authenticated.

---

## Event-Day Runbook

1. **Pre-Event (Night Before)**
   - Confirm all pending registrations and CR/GR cash handovers are reconciled on `/admin/cash` and `/admin/registrations`.
   - Download a fresh full workbook from `/admin` (**Download Excel Report**) as an offline backup.
   - In `/admin/settings`, verify `Event Date`, `Venue`, and `Doors Open Time` are set, and regenerate any stale passes from the `/admin` banner.
   - Create dedicated `scanner` accounts in `/admin/staff` (`super_admin`) and toggle **Gate Scanner Enabled = ON** in `/admin/settings`.
2. **At the Gate (15 Minutes Before Doors Open)**
   - Gate operators sign into `/scanner` on mobile phones and verify the manifest badge shows `<N> cached` in IndexedDB.
   - Use **GATE CHECK-IN** mode (green `VALID`, red `DUPLICATE`, amber `INVALID`).
   - If Wi-Fi drops, `/scanner` verifies against the local `sha256(pass_hash)` IndexedDB manifest and auto-syncs once connectivity returns.
3. **Monitoring**
   - Admins monitor live arrivals at `/admin/scans` and overall counts on `/admin`.
