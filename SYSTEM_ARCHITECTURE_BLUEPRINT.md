# AWKUM CS Welcome & Farewell Party 2026 — System Architecture Blueprint

> **Generated:** 2026-12-09 (Read-Only Architectural Extraction)  
> **Project:** `awkum-cs-party` (`v0.1.0`) — Department of Computer Science, Abdul Wali Khan University Mardan (AWKUM)

---

## 1. HIGH-LEVEL TECH STACK & REPOSITORY MAP

### 1.1 Stack, Runtime & Key Dependencies (`package.json`, `next.config.ts`, `vercel.json`)
| Layer | Technology / Version | Purpose |
| :--- | :--- | :--- |
| **Framework & Runtime** | **Next.js** `^15.3.1` (App Router, `next/headers`, `server-only`), **React** `^19.1.0`, **TypeScript** `^5.8.3` | Full-stack SSR/RSC web application and API route handlers (`dynamic = "force-dynamic"` on live portal pages; `staleTimes.dynamic = 0` in `next.config.ts`) |
| **Styling & Motion** | **Tailwind CSS** `^4.1.4` (`@tailwindcss/postcss`), **Framer Motion** `^12.9.2`, **Lucide React** `^0.503.0` | Warm ivory/orange UI system, responsive mobile/desktop drawers, animations, and iconography |
| **Database & Storage** | **Supabase** (`@supabase/supabase-js` `^2.49.4`, `@supabase/ssr` `^0.6.1`) — PostgreSQL + Storage (`photos`, `receipts`, `cards`, `backups` private buckets) + Realtime | Primary relational persistence, signed object storage, and live admin event subscriptions |
| **Authentication & Bot Protection** | **Supabase Auth** (`@supabase/ssr` cookies), **Cloudflare Turnstile** (`@marsidev/react-turnstile` `^1.6.3`) | Staff session management (`CR`, `GR`, `ADMIN`, `SUPER_ADMIN`, `SCANNER`) and public status/recovery bot verification |
| **Rate Limiting & Caching** | **Upstash Redis** (`@upstash/redis` `^1.34.9`, `@upstash/ratelimit` `^2.0.5`) | Distributed IP/user rate limiting for login, registration, status lookups, uploads, and AI fallback |
| **Validation** | **Zod** `^3.24.3` | Strict request payload, environment, and AI JSON schema validation |
| **Pass Rendering & QR** | **`@napi-rs/canvas`** `^1.2.1` (`serverExternalPackages`), **`qrcode`** `^1.5.4`, **`jsqr`** `^1.4.0` | Server-side high-DPI PNG pass card generation + client-side camera QR decoding |
| **Exports & Archiving** | **`exceljs`** `^4.4.0`, **`jszip`** `^3.10.2` | Styled multi-sheet Excel exports, daily automated backups, and batch pass ZIP downloads |
| **AI & Receipt OCR** | Multi-provider HTTP router (`GEMINI_API_KEYS`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`) + deterministic offline fallback | Bilingual/English AI assistant, Admin message drafter, and payment receipt vision OCR |
| **Deployment & Crons** | **Vercel** (`vercel.json`) + Supabase `pg_cron` (`005_keepalive_cron.sql`) | Scheduled keepalive, daily Excel backups, orphaned upload cleanup, and payment delay reminders |

### 1.2 Complete Directory Tree
```text
.
├── assets/                                   # Static design/brand source assets
├── design/                                   # Design docs/references
├── issues/                                   # Tracked issue notes
├── new design/                               # Design iteration assets
├── public/                                   # Static web assets (brand logos, WhatsApp group avatar fallback, manifest icons)
├── scripts/                                  # Verification scripts (e.g., verify-phase1.mjs, verify-ai-security.mjs)
├── supabase/
│   └── migrations/                           # Ordered PostgreSQL DDL, constraints, RPCs, crons & RLS lockdowns (000..008)
├── tests/                                    # Node test runner suites (e.g., tests/ai/*.test.ts)
├── src/
│   ├── middleware.ts                         # Global request interceptor, Supabase cookie refresh & RBAC routing guard
│   ├── types/
│   │   └── database.ts                       # TypeScript types & Supabase Database table definitions
│   ├── app/                                  # Next.js App Router pages & API route handlers
│   │   ├── page.tsx                          # Public Landing Page (/)
│   │   ├── portal/page.tsx                   # Unlisted portal directory (/portal)
│   │   ├── register/                         # Disabled self-registration notice (/register) & slip generator (/register/success)
│   │   ├── status/page.tsx                   # Public Student Status, Resubmission, Pass Preview & Feedback (/status)
│   │   ├── login/page.tsx                    # Unified Staff Login (/login)
│   │   ├── unauthorized/page.tsx             # Access-denied diagnostic page (/unauthorized)
│   │   ├── auth/                             # OAuth callback (/auth/callback) & MFA redirect (/auth/mfa)
│   │   ├── cr/                               # CR/GR Desk (/cr), Waitlist/Own Fee (/cr/status), Apply (/cr/apply), Login (/cr/login)
│   │   ├── scanner/                          # Gate Scanner PWA (/scanner) + manifest.webmanifest
│   │   ├── admin/                            # Admin & Super Admin layout + 10 operational modules
│   │   └── api/                              # 51 REST API route handlers across 7 domains
│   ├── components/
│   │   ├── admin/                            # AdminShell, CashHandoverClient, RegistrationsManager, StaffManagerClient, etc.
│   │   ├── ai/                               # AiCopilotDrawer (3D Bot), AiDraftAssistant, ReceiptSlipCheckCard, AdminReceiptReadout
│   │   ├── auth/                             # LoginPortal, LogoutButton, MfaChallenge
│   │   ├── cr/                               # CrCashDesk, CrOwnFeeForm, CrApplyForm, CrLoginCard, CrAiIntroPopup
│   │   ├── illustrations/                    # HowItWorksIllustrations SVGs
│   │   ├── landing/                          # LandingPage, LandingNavbar, PassSpecimenCard, GalleryLightbox, FaqAccordion
│   │   ├── motion/                           # MotionProvider (Framer Motion wrapper)
│   │   ├── notifications/                    # NotificationBell, RichAnnouncementBody
│   │   ├── register/                         # RegistrationWizard (unused), RegistrationSuccessView
│   │   ├── scanner/                          # GateScannerClient, ScannerOnboardingGuide
│   │   ├── status/                           # StatusPortal, ApprovedPassPreview
│   │   └── ui/                               # Reusable Button, Card, Input, Modal, Select, Stepper, Toast, CameraCaptureModal
│   └── lib/
│       ├── env.ts                            # Zod-validated public, server, and optional Redis environment readers
│       ├── admin/                            # Admin auth, activity-log, ai-chat-archive, Excel exports, CR handover sync
│       ├── ai/                               # Context builder, guardrails, prompts, multi-provider router, offline fallback, rate-limit
│       ├── auth/                             # Staff session checker & page guard (checkStaffSession, requireStaffPage)
│       ├── client/                           # Client Canvas image compressor, browser notifications, safe ID helper
│       ├── cr/                               # CR own-fee state resolver, stats, portal-data mapper
│       ├── format/                           # Author formatting, HTML entity decoder, transfer note tag parser
│       ├── notifications/                    # Announcements/DMs feed service, cooldowns, overdue payment reminders, student portal
│       ├── pass/                             # HMAC pass hash + Canvas pass card PNG renderer (renderer.ts)
│       ├── redis/                            # Upstash Redis client & rate-limiter policies (ratelimit.ts)
│       ├── scanner/                          # Scanner API guard & IndexedDB offline queue/manifest store
│       ├── security/                         # Cron Bearer timing-safe check, staff credential vault, Turnstile verifier
│       ├── settings/                         # Runtime feature toggles backed by audit_log/event_settings
│       ├── status/                           # Public Reg ID + phone lookup & signed pass/photo payload builder
│       ├── supabase/                         # admin.ts (service_role), server.ts (SSR cookies), client.ts (browser)
│       └── validation/                       # Registration normalization, staff duplicate detection, upload magic-byte validation
├── .env.example                              # Template of required/optional environment variables
├── next.config.ts                            # CSP, HSTS, X-Frame-Options, serverExternalPackages, dynamic staleTimes
└── vercel.json                               # 4 Vercel Cron schedules
```

### 1.3 Required Environment Variables (`.env.example`, `src/lib/env.ts`)
| Variable Name | Scope | Purpose |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public / Client & Server | Supabase project base URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public / Client & Server | Supabase anonymous key used with `@supabase/ssr` cookie auth |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server Only** | Privileged Supabase service-role key (bypasses RLS; powers `createSupabaseAdminClient()`) |
| `PASS_SECRET` | **Server Only** (`>= 32` chars) | Cryptographic HMAC secret used to sign/verify pass hashes (`pass_hash`) |
| `CRON_SECRET` | **Server Only** (`>= 16` chars, optional in dev) | Bearer secret verified with `crypto.timingSafeEqual` by `/api/cron/*` endpoints |
| `UPSTASH_REDIS_REST_URL` | **Server Only** | Upstash Redis REST endpoint for distributed rate limiting |
| `UPSTASH_REDIS_REST_TOKEN` | **Server Only** | Upstash Redis authentication token |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Public / Client | Cloudflare Turnstile widget site key for `/status` and `/recover` |
| `TURNSTILE_SECRET_KEY` | **Server Only** | Cloudflare Turnstile server-side verification secret |
| `GEMINI_API_KEYS` | **Server Only** | Comma-separated Google Gemini API keys for round-robin rotation & cooldown fallback |
| `OPENROUTER_API_KEY` | **Server Only** | OpenRouter API key (text & vision fallback) |
| `GROQ_API_KEY` | **Server Only** | Groq API key (primary fast text provider in `/api/ai/chat`) |
| `AI_GEMINI_MODEL`, `AI_GEMINI_VISION_MODEL`, `AI_OPENROUTER_MODEL`, `AI_OPENROUTER_VISION_MODEL`, `AI_GROQ_MODEL`, `AI_GROQ_VISION_MODEL` | **Server Only** (Optional) | Model ID overrides for AI text and vision pipelines |

---

## 2. USER ROLES, AUTHENTICATION & ACCESS CONTROL MATRIX

### 2.1 Roles & Authentication Mechanisms
| Role / Actor | Auth Mechanism | Session / Token Verification | Scope & Restrictions |
| :--- | :--- | :--- | :--- |
| **`STUDENT` / Public** | Unauthenticated | Protected via **Upstash IP Rate Limiter** + **Cloudflare Turnstile** + exact `reg_id` + normalized `phone` (or `phone` + `normalized_name`) lookup | Can view landing page, check `/status`, recover Reg ID, upload missing photo / resubmit flagged receipt, view pass *only* when `cr_passes_enabled = true`, and submit feedback. Self-registration (`/register`, `/api/register`) is disabled (`403`). |
| **`CR` & `GR`** | Supabase Auth Email + Password (`sb-*` HTTP-only SSR cookies) | `supabase.auth.getUser()` verified server-side + `staff_profiles` lookup via `service_role`. Enforced by `src/middleware.ts` & `requireStaffPage(["cr","gr"])` | Strictly scoped to `user_id` and assigned `(program, semester, section)`. Must pass onboarding (`pending_approval` → `fee_required` → `fee_submitted` → `active`). Cannot edit existing student records (`PATCH /api/cr/register` removed; editing is Admin-only). |
| **`ADMIN`** | Supabase Auth Email + Password (`sb-*` cookies) | `requireAdminApi()` / `requireStaffPage(["admin","super_admin"])` verifying `staff_profiles.active === true` and `role` | Full queue verification, batch/single approvals, rejections, resubmission requests, **student record editing** (`edit_student` with auto pass sync), QR reissue, CR cash/online transfer approvals, pass ZIP export & physical pass handover tracking, announcements, direct messages, and campaigns. |
| **`SUPER_ADMIN`** | Supabase Auth Email + Password (`sb-*` cookies) | `requireAdminApi({ superAdminOnly: true })` | Inherits all `ADMIN` powers plus: fee overrides (`override_fee`), event settings & payment account management, `cr_passes_enabled` unlock, staff/allowlist creation, password reset/reveal, staff deletion, stale card batch regeneration, AI chat archive & nudges toggle, and activity log export. |
| **`SCANNER`** | Supabase Auth Email + Password (`sb-*` cookies) | `requireScannerApi(ip)` checks IP rate limit, `checkStaffSession(["scanner","admin","super_admin"])`, and `event_settings.scanner_enabled === true` | Accesses `/scanner`, downloads SHA-256 offline manifest (`/api/scanner/manifest`), performs online check-ins/inspections (`/api/scan`), and syncs offline IndexedDB scans (`/api/scan/sync`). |
| **Cron Runner** | Static Bearer Token | `isAuthorizedCronRequest()` checks `Authorization: Bearer <CRON_SECRET>` using `crypto.timingSafeEqual` | Executes `/api/cron/keepalive`, `/api/cron/backup`, `/api/cron/cleanup-uploads`, and `/api/cron/payment-reminders`. |

> [!NOTE]
> **MFA / AAL2 Implementation Status:** `checkStaffSession` accepts `requireAdminAal2?: boolean` and `/api/admin/ai-logs` passes `requireAdminAal2: true`, however `checkStaffSession()` currently hardcodes `currentAal = null`, `src/middleware.ts` redirects `/auth/mfa*` to `/admin`, and `src/app/auth/mfa/page.tsx` redirects to `/admin`. Admin/Super Admin auth currently operates at single-factor email/password + active `staff_profiles` verification.

### 2.2 Role-to-Feature Permission Matrix
| Capability / Surface | Public / Student | CR / GR | Admin | Super Admin | Scanner |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Landing Page, Status Lookup, Feedback | ✅ | ✅ | ✅ | ✅ | ✅ |
| Register Class Students (`POST /api/cr/register`) | ❌ (`403`) | ✅ (Own class) | ❌ | ❌ | ❌ |
| Edit Student Details (`edit_student`) | ❌ | ❌ | ✅ | ✅ | ❌ |
| Submit Cash/Online Settlements & Own Fee | ❌ | ✅ (Own desk) | ❌ | ❌ | ❌ |
| Approve / Reject / Resubmit Student & CR Transfers | ❌ | ❌ | ✅ | ✅ | ❌ |
| Override Student Fee Amount (`override_fee`) | ❌ | ❌ | ❌ | ✅ | ❌ |
| Download Passes ZIP & Track Physical Handover | ❌ | Own approved PNG (when unlocked) | ✅ | ✅ | ❌ |
| Send CR/GR Announcements, Campaigns & Direct Messages | ❌ | Read / Ack | ✅ | ✅ | ❌ |
| Manage Event Settings, Payment Accounts & Staff | ❌ | ❌ | ❌ | ✅ | ❌ |
| View AI Chat Archive & Toggle Bot Nudges | ❌ | ❌ | ❌ | ✅ | ❌ |
| View Super Admin Activity Log & Export | ❌ | ❌ | ❌ | ✅ | ❌ |
| Use AI Copilot (`chat`, `receipt-scan`) | ❌ | ✅ (Scoped) | ✅ | ✅ | ❌ |
| Gate Scanner (`CHECKIN` / `INSPECT` / Offline Sync) | ❌ | ❌ | ✅ | ✅ | ✅ |

---

## 3. DATABASE SCHEMA, DATA MODELS & STATE LIFECYCLES

### 3.1 RLS & Privilege Model
Row Level Security (`ENABLE ROW LEVEL SECURITY`) is enabled on **all 12 tables** with **zero permissive policies** (`deny-by-default`). `001_init.sql` revokes all privileges on all tables and sequences from `public`, `anon`, and `authenticated`. All server reads/writes execute exclusively through `createSupabaseAdminClient()` using `SUPABASE_SERVICE_ROLE_KEY`, and `verify_pass(...)` (`SECURITY DEFINER`) is granted exclusively to `service_role`.

### 3.2 Core Tables & Relationships (`supabase/migrations/001..008`, `src/types/database.ts`)
1. **`staff_allowlist`**: `id` (uuid PK), `email` (unique lowercase), `full_name`, `role` (`'cr'|'gr'`), `assigned_program`, `assigned_semester` (`1|3|5|7`), `assigned_section` (`'A'|'B'|'C'`), `active`, `added_by` (FK → `auth.users`), `created_at`. Enforces `chk_allowlist_scope` (semesters 5/7 disallow section C) and unique active CR/GR per class section.
2. **`staff_profiles`**: `user_id` (uuid PK/FK → `auth.users`), `email` (unique), `full_name`, `role` (`staff_role`), `assigned_program`, `assigned_semester`, `assigned_section`, `active`, `phone`, `photo_path`, `onboarding_status` (`cr_onboarding_status`), `own_registration_id` (FK → `registrations.id`), `reject_reason`, `own_fee_remind_until` (`bigint`, added in `006`), `created_at`. Enforces unique phone and unique CR/GR class scope for non-rejected accounts (`007_strict_duplicate_guard.sql`).
3. **`payment_accounts`**: `id` (uuid PK), `method` (`'easypaisa'|'bank'`), `label`, `account_title`, `account_number`, `bank_name`, `iban`, `instructions`, `active`, `sort_order`, `updated_by` (FK → `staff_profiles`), `updated_at`.
4. **`event_settings`**: Singleton (`id = 1`), `event_title`, `department_name`, `event_date`, `venue`, `doors_open_time`, `fee_amount` (default `2000`), `card_version`, `registration_open`, `cash_submissions_open`, `registration_deadline`, `max_seats`, `scanner_enabled`, `strict_qr_only`, `id_prefix` (`'AWKUM-CS-2026'`), `admin_contact_phone`, `cr_passes_enabled` (`004`), `cr_applications_open` (`006`).
5. **`registrations`**: `id` (uuid PK), `serial_no` (unique seq), `reg_id` (unique text), `full_name`, `normalized_name`, `phone`, `cnic` (`003`), `program`, `semester`, `section`, `email`, `photo_path`, `pay_method` (`'easypaisa'|'bank'|'cash'`), `paid_to_account_id` (FK → `payment_accounts`), `collected_by_staff_id` (FK → `staff_profiles`), `trx_id`, `amount`, `payer_name`, `payer_ref`, `paid_at`, `receipt_path`, `agreed_terms`, `duplicate_warning`, `ip_hash`, `status` (`'pending'|'approved'|'rejected'|'resubmit'`), `reject_reason`, `verified_by` (FK → `staff_profiles`), `verified_at`, `created_at`, `updated_at`.
   - Enforces `chk_payment_source` (`easypaisa`/`bank` require `trx_id` + `receipt_path`; `cash` requires `collected_by_staff_id` and null `trx_id`/`receipt_path`), `uq_reg_trx` (unique active `(pay_method, lower(trx_id))`), and `uq_reg_active_phone` (unique active `phone`).
6. **`cash_handovers`**: `id` (uuid PK), `cr_gr_staff_id` (FK → `staff_profiles`), `amount` (`> 0`), `received_by` (FK → `staff_profiles`), `notes`, `handed_over_at`.
7. **`cr_transfers`**: `id` (uuid PK), `cr_staff_id` (FK → `staff_profiles`), `amount` (`> 0`), `transfer_method` (`'cash'|'easypaisa'|'bank'`), `trx_id`, `receipt_path`, `notes`, `status` (`'pending'|'approved'|'rejected'`), `admin_receipt_path`, `admin_notes`, `reviewed_by` (FK → `staff_profiles`), `reviewed_at`, `is_own_fee` (`006`), `created_at`.
8. **`passes`**: `registration_id` (uuid PK/FK → `registrations.id` cascade), `pass_hash` (unique), `card_path`, `card_version`, `checked_in`, `checked_in_at`, `scanned_by` (FK → `staff_profiles`), `issued_at`, `revoked`.
9. **`scan_logs`**: `id` (bigint identity PK), `scanned_at`, `synced_at`, `client_scan_id` (unique), `identifier`, `scan_mode`, `status`, `registration_id` (FK → `registrations`), `staff_id` (FK → `staff_profiles`), `details`.
10. **`audit_log`**: `id` (bigint identity PK), `at`, `staff_id` (FK → `staff_profiles`), `action` (text), `target_id` (uuid), `meta` (jsonb). Includes `uq_audit_payment_delay_once` (`008`). Used for operational auditing **and** event-sourced state (announcements, direct messages + seen receipts, pass ZIP/handover tracking, student campaigns, feedback, AI chat archive, and runtime feature toggles).
11. **`announcements` & `announcement_acks`**: Relational tables added in `006` (while active announcement/ack flows also persist via `audit_log` actions `CR_ANNOUNCEMENT`, `CR_ANNOUNCEMENT_ACK`, `CR_ANNOUNCEMENT_SEEN`, `CR_ANNOUNCEMENT_DELETED`, `CR_ANNOUNCEMENT_PINNED`, `CR_NOTIFICATION_PIN`).

### 3.3 Core State Lifecycles
- **Student Registration & Verification:**
  - Created via CR/GR Desk (`status = 'pending'`).
  - Admin can **Approve** (`status = 'approved'`, generates HMAC `pass_hash` + Canvas PNG card in `cards` bucket; requires CR transfer credit if `pay_method === 'cash'`), **Request Resubmit** (`status = 'resubmit'`, allowing student to update receipt/TRX on `/status` back to `'pending'`), **Reject** (`status = 'rejected'`, sets `passes.revoked = true`), or **Edit Student** (`edit_student`, updates record and re-renders pass PNG with `rotateSalt: false` so `pass_hash` stays intact).
- **Cash vs. Online / EasyPaisa Ledger & Settlement Math:**
  - **Admin Overview (`/admin`):**
    - `Online / EasyPaisa Total` = `studentOnlineCollected` (non-rejected `registrations` where `pay_method != 'cash'`) + `crOnlineSettled` (approved `cr_transfers` where `transfer_method != 'cash'`).
    - `CR & GR Cash Intake` = sum of non-rejected `registrations` where `pay_method === 'cash'`.
    - `Physical Cash Handed Over` = `max(0, totalCrSettled - crOnlineSettled)`.
    - `Pending Settlement Due` = `max(0, crCashCollectedTotal - totalCrSettled)`.
  - **Per-CR/GR Desk (`/cr`, `/admin/cash`):**
    - `collected` = non-rejected `cash` registrations under `collected_by_staff_id`.
    - `handedOver` = sum of approved `cr_transfers` (`settledCash` vs `settledOnline`).
    - `availableCredit` = `max(0, handedOver - approvedRegistrationsTotal)`.
    - `outstanding` (Balance Due) = `max(0, collected - handedOver)` (CR UI also deducts pending `cr_transfers` to compute `remainingBalance` available to submit).
    - Approving a `cr_transfers` row inserts into `cash_handovers` and auto-approves tagged pending students up to `availableCredit`.
- **Passes, Lock Toggle, Gate Scans & Physical Handover:**
  - **Lock/Unlock:** `event_settings.cr_passes_enabled` (`false` by default) suppresses pass previews/downloads on `/status` and `/cr` while allowing status tracking.
  - **QR & Gate Scan:** `verify_pass(...)` checks `pass_hash` (or `reg_id`/CNIC unless `strict_qr_only`), checks `registrations.status = 'approved'` and `passes.revoked = false`, prevents duplicate check-in (`CHECKIN` sets `checked_in = true`, `checked_in_at`), and logs every scan in `scan_logs` (idempotent on `client_scan_id` for offline sync).
  - **Physical Handover Tracking:** `PASSES_ZIP_DOWNLOADED`, `CR_PASSES_HANDED_OVER`, and `CR_PASSES_HANDOVER_UNDONE` in `audit_log` track per-CR ZIP downloads, exact handover timestamp/Admin/count, and `needsExtraPasses` (`approvedPassCount > handedOverCount`).
- **Messaging, Notifications, Campaigns, Feedback & AI Archives:**
  - **Direct Messages:** Stored as `CR_DIRECT_MESSAGE` in `audit_log` with sequential `messageNumber`. When viewed by the recipient CR/GR, `CR_DIRECT_MESSAGE_SEEN` is recorded (`Seen` + PKT timestamp shown in Admin ledger; `Seen` badge suppressed on CR/GR notification cards).
  - **AI Chat Archive:** Every CR/GR AI turn (`POST /api/ai/chat`) is permanently persisted via `recordCrGrChatTurn` in `audit_log` for Super Admin review (`/admin/ai-logs`).

---

## 4. COMPLETE API & SERVER ENDPOINT INVENTORY (51 Routes)

### 4.1 Auth & Staff Onboarding
| Method & Path | Auth / Guard | Request | Response & Side Effects |
| :--- | :--- | :--- | :--- |
| `POST /api/auth/login` | Public + Redis `"login"` | `{ email, password }` | Signs in via Supabase SSR; validates `staff_profiles` & active/onboarding state; returns `{ ok, role, next }` |
| `POST /api/auth/logout` | Any session | Headers (`accept`, `referer`) | `auth.signOut({ scope: "local" })`, clears `sb-*` cookies, JSON or 303 redirect |
| `POST /api/cr/apply` | Public + Redis `"register"` + `crApplicationsOpen` | `FormData`: `fullName, email, password, phone, role, program, semester, section` | Duplicate check (`staff_profiles`/`allowlist`), creates Auth user + `pending_approval` profile, logs `CR_APPLICATION_SUBMITTED`, signs in to `/cr/status` |
| `POST /api/cr/change-password` | Staff (`cr`, `gr`, `scanner`) | `{ currentPassword, newPassword, confirmPassword }` | Verifies current password, updates Auth password + clears `must_change_password`, snapshots credential |
| `POST /api/cr/onboarding-seen` | Staff (`cr`, `gr`, `scanner`) | None | Sets `user_metadata.onboarding_seen = true` |
| `POST /api/admin/staff` | `requireAdminApi()` (`super_admin` for all except `cr_onboarding`) | `action`: `add_allowlist`, `toggle_allowlist`, `cr_onboarding`, `create_staff`, `toggle_staff_active`, `reset_password`, `delete_staff` | Manages allowlist, CR onboarding decisions, core staff accounts, password resets, and cascading staff deletion + `audit_log` |
| `POST /api/recover` | Public + Redis `"recover"` + Turnstile | `{ phone, fullName, turnstileToken? }` | Returns `{ ok, regId, status }` on exact normalized match |

### 4.2 Registrations & Status
| Method & Path | Auth / Guard | Request | Response & Side Effects |
| :--- | :--- | :--- | :--- |
| `POST /api/register` | Disabled | — | Always returns `403` (public self-registration disabled) |
| `POST /api/upload-url` | Staff (`cr`, `gr`, `admin`, `super_admin`) + Redis `"uploadUrl"` | `FormData`: `purpose ("photo"|"receipt")`, `file` | Magic-byte & size validation (3MB/5MB); uploads to Supabase `photos`/`receipts` bucket |
| `GET /api/payment-info` | Public (`force-dynamic`) | None | Returns event title, fee, deadline, remaining seats, active `payment_accounts` |
| `POST /api/status` | Public + Redis `"status"` + Turnstile | `{ regId, phone, turnstileToken? }` | Returns `buildStatusPayload` (suppresses pass card/QR when `cr_passes_enabled = false`) |
| `POST /api/status/photo` | Public + Redis `"uploadUrl"` + Turnstile | `FormData`: `regId, phone, turnstileToken, file` | Uploads portrait to `photos` bucket and updates `registrations.photo_path` |
| `POST /api/status/resubmit` | Public + Redis `"status"` + Turnstile | `FormData`: `regId, phone, turnstileToken, photo?, trxId?, payerName?, payerRef?, receipt?` | Uploads replacement files (when `status === 'resubmit'`), resets registration to `pending` |
| `GET /api/student-portal` | Public (`force-dynamic`) | None | Returns active registration `campaign` and public student `announcements` |
| `POST /api/cr/register` | Active `cr` / `gr` + Redis `"crRegister"` | `{ fullName, phone, cnic, email?, payMethod, paidToAccountId?, trxId?, payerName?, payerRef?, receiptPath? }` | Inserts `pending` student registration, checks duplicates, logs `CR_STUDENT_REGISTERED`, triggers instant payment notice |
| `POST /api/admin/approve` | `requireAdminApi()` | `{ id }` | Checks CR settlement credit (`assertCrPaymentSettledForApproval`), generates pass, syncs handover, logs `APPROVE_REGISTRATION` |
| `POST /api/admin/approve-batch` | `requireAdminApi()` | `{ ids: string[] }` (1–10) | Batch approves eligible registrations, returns `{ succeeded, skippedMissingPhoto, failed }` |
| `POST /api/admin/registration-action` | `requireAdminApi()` (`super_admin` for `override_fee`) | `action`: `reject`, `resubmit`, `override_fee`, `reissue_qr`, `edit_student` | Updates status/fee/details; `edit_student` re-syncs pass PNG (`rotateSalt: false`) & calls `revalidatePath` across Admin/CR/Status |

### 4.3 Financial Ledger, Cash & Settlements
| Method & Path | Auth / Guard | Request | Response & Side Effects |
| :--- | :--- | :--- | :--- |
| `GET /api/cr/refresh` | `cr` / `gr` (`force-dynamic`) | None | Runs overdue payment reminder check; returns fresh stats, `ownFeeStatus`, `entries`, `transfers` (`no-store`) |
| `POST /api/cr/own-fee` | `cr` / `gr` + Redis `"crRegister"` | `{ action: "remind_later" \| "prepare_own_registration" }` | Snoozes own-fee modal (+18h) or idempotently links/creates CR's own pending registration |
| `POST /api/cr/pay-fee` | `cr` / `gr` (`fee_required`) + Redis `"register"` | `{ payMethod, paidToAccountId, trxId, payerName, payerRef, receiptPath }` | Verifies receipt in storage, creates own registration, sets `onboarding_status = "fee_submitted"` |
| `POST`, `PATCH /api/cr/transfers` | `cr` / `gr` + Redis `"crRegister"` | `POST`: `{ amount, transferMethod, trxId?, receiptPath?, notes?, selectedRegistrationIds?, isOwnFee?, receiptIssueFlag? }`; `PATCH`: `{ transferId, receiptPath }` | `POST` creates pending `cr_transfers` row + audit log; `PATCH` attaches one-time cash slip |
| `POST /api/admin/cr-transfers` | `requireAdminApi()` | `{ transferId, decision ("approve"|"reject"), adminNotes?, adminReceiptPath? }` | Approving inserts `cash_handovers`, auto-approves tagged pending students up to available credit, logs `CR_OWN_FEE_VERIFIED` / `CR_TRANSFER_APPROVED`, revalidates paths |
| `POST /api/admin/passes-handover` | `requireAdminApi()` | `{ crStaffId, handedOver, notes? }` | Computes authoritative approved pass count; logs `CR_PASSES_HANDED_OVER` / `CR_PASSES_HANDOVER_UNDONE` |

### 4.4 Passes & Gate Scanner
| Method & Path | Auth / Guard | Request | Response & Side Effects |
| :--- | :--- | :--- | :--- |
| `POST /api/cr/passes` | `cr` / `gr` + `cr_passes_enabled` | `{ registrationId }` | Issues missing pass if needed; returns 300s signed download URL from `cards` bucket |
| `GET /api/admin/passes/zip` | `requireAdminApi()` | `?crId=` or `?registrationId=` | Single PNG (`image/png`) or `JSZip` archive (`application/zip`); logs `PASSES_ZIP_DOWNLOADED` on ZIP exports |
| `POST /api/admin/regenerate-cards` | `super_admin` | None | Regenerates up to 10 stale passes (`card_version < event_settings.card_version`) with `rotateSalt: false` |
| `POST /api/scan` | `requireScannerApi(ip)` | `{ passHash?, regId?, mode ("CHECKIN"|"INSPECT"), clientScanId?, scannedAt? }` | Calls Postgres RPC `verify_pass`; returns verdict + 300s signed portrait URL |
| `POST /api/scan/sync` | `requireScannerApi(ip)` | `{ scans: [...] }` (1–50) | Batch replays offline scans through `verify_pass` |
| `GET /api/scanner/manifest` | `requireScannerApi(ip)` | None | Returns `{ items }` of approved non-revoked passes with `sha256(pass_hash)` for offline scanning |

### 4.5 Notifications, Messaging, Campaigns & Feedback
| Method & Path | Auth / Guard | Request | Response & Side Effects |
| :--- | :--- | :--- | :--- |
| `GET`, `POST /api/notifications` | Staff (`cr`, `gr`, `admin`, `super_admin`) | `POST` `action`: `mark_all_read`, `seen_announcement`, `ack_announcement`, `toggle_pin`, `seen_direct_messages` | Fetches role-scoped inbox feed; records seen/ack/pin events in `audit_log` or `user_metadata` |
| `GET /api/notifications/wa-preview` | Staff | `?url=https://chat.whatsapp.com/...&mode=meta\|avatar` | Fetches WhatsApp group preview title or avatar image with local fallback |
| `POST /api/admin/cr-direct-message` | `requireAdminApi()` | `{ crStaffId, title?, message, priority }` | Sends numbered private DM (`CR_DIRECT_MESSAGE` in `audit_log`) |
| `GET`, `POST`, `DELETE`, `PATCH /api/admin/announcements` | `requireAdminApi()` | `POST`: `{ title, message, priority }`; `DELETE`: `{ id }`; `PATCH`: `{ id, pinned }` | Manages CR/GR announcements in `audit_log` and revalidates `/admin/announcements` & `/cr` |
| `POST /api/admin/notify-due-crs` | `requireAdminApi()` | `{ mode: "all_due" }` or `{ mode: "single", crStaffId }` | Enforces 6h cooldown; sends targeted `CR_DUE_PAYMENT_REMINDER` for own fee and/or remaining balance due |
| `GET`, `POST`, `DELETE /api/admin/student-campaign` | `requireAdminApi()` | `POST`: campaign or student announcement; `DELETE`: `{ id }` | Updates `/status` campaign banner & student announcements |
| `GET`, `PATCH /api/admin/student-feedback` | `requireAdminApi()` | `PATCH`: `{ id, status ("open"|"reviewed"|"resolved") }` | Lists/updates student feedback items |
| `POST /api/student-feedback` | Public + Redis `"status"` | `{ fullName, regId?, category, message }` | Submits sanitized student feedback (16 KB body limit) |

### 4.6 AI Assistant, Drafts, Vision OCR & AI Logs
| Method & Path | Auth / Guard | Request | Response & Side Effects |
| :--- | :--- | :--- | :--- |
| `POST /api/ai/chat` | Staff + `enforceAiRateLimit("chat")` | `{ message, history?, language? }` | Guardrails + scoped `<PORTAL_SNAPSHOT>` + multi-provider AI (`groq` → `gemini` → `openrouter` → offline fallback); archives CR/GR turns |
| `GET /api/ai/chat-meta` | Staff (`force-dynamic`) | None | Returns `{ nudgesEnabled, firstName, mood, nudgeQuotes }` computed from live context |
| `POST /api/ai/draft` | `admin` / `super_admin` + `enforceAiRateLimit("draft")` | `{ target, language, notes, priority?, recipientContext? }` | Generates structured JSON announcement or CR/GR direct message draft |
| `POST /api/ai/receipt-scan` | Staff + `enforceAiRateLimit("receiptScan")` | `{ mode, transferId?, imageBase64?, mimeType?, expectedAmount?, claimedTrxId?, transferMethod? }` | Extracts receipt amount, TRX ID, date, sender, blur/crop warnings via Vision AI (`gemini` → `openrouter`) |
| `GET`, `PATCH /api/admin/ai-logs` | `super_admin` | `PATCH`: `{ nudgesEnabled }` | Reads permanent CR/GR AI chat archive or toggles floating bot nudges |

### 4.7 Admin Config, Export & Cron/Health
| Method & Path | Auth / Guard | Request | Response & Side Effects |
| :--- | :--- | :--- | :--- |
| `POST /api/admin/settings` | `super_admin` | `action`: `update_event`, `toggle_cr_passes`, `upsert_payment_account`, `toggle_payment_account` | Updates `event_settings` (bumps `card_version` on date/venue/doors change) & `payment_accounts` |
| `GET /api/admin/export` | `requireAdminApi()` | None | Streams multi-sheet `.xlsx` registration/finance workbook; logs `EXPORT_EXCEL` |
| `GET /api/admin/activity/export` | `super_admin` | None | Streams up to 2,000 `audit_log` rows as `.xlsx` |
| `GET /api/cron/backup` | `isAuthorizedCronRequest` | Bearer `CRON_SECRET` | Uploads daily `.xlsx` backup to `backups` bucket; retains latest 14 |
| `GET /api/cron/cleanup-uploads` | `isAuthorizedCronRequest` | Bearer `CRON_SECRET` | Deletes unreferenced files > 24h old in `photos` and `receipts` buckets |
| `GET /api/cron/keepalive` | `isAuthorizedCronRequest` | Bearer `CRON_SECRET` | Pings `event_settings` and storage buckets |
| `GET /api/cron/payment-reminders` | `isAuthorizedCronRequest` | Bearer `CRON_SECRET` | Sends one-time overdue (>2h) pending verification apology notices |
| `GET /api/health/phase1` | `super_admin` | None | Checks Redis `PING`, Supabase schema, 4 private buckets, and Auth settings |

---

## 5. FRONTEND PAGES, COMPONENTS & USER WORKFLOWS

### 5.1 Route Map & Key Components
- **Public Routes:**
  - `/`: `LandingPage` (`LandingNavbar`, live event settings, `PassSpecimenCard`, `GalleryLightbox`, `HowItWorksIllustrations`, `FaqAccordion`).
  - `/register`: `RegisterDisabledPage` directing students to their class CR/GR and `/status`.
  - `/register/success`: `RegistrationSuccessView` (800×1000 Canvas PNG slip download from `sessionStorage`).
  - `/status`: `StatusPortal` (Reg ID + phone tracking, Reg ID recovery, `resubmit` form with client compression, `ApprovedPassPreview` gated by `cr_passes_enabled`, campaign banner, announcements, and student feedback form).
  - `/portal`, `/login`, `/unauthorized`: Unlisted entry directory, `LoginPortal`, and diagnostic access-denied screen.
- **CR / GR Routes:**
  - `/cr/login` & `/cr/apply`: `CrLoginCard` & `CrApplyForm` (gated by `crApplicationsOpen`).
  - `/cr/status`: Onboarding waitlist stages (`pending_approval`, `fee_required` + `CrOwnFeeForm`, `fee_submitted`, `rejected`).
  - `/cr`: `CrCashDesk` (Students tab, Transfer/Settlement tab with batch student selection & `ReceiptSlipCheckCard`, Own Fee modal, Passes tab, `NotificationBell`, `CrAiIntroPopup`, and `AiCopilotDrawer`).
- **Admin & Super Admin Routes (`AdminShell` with Realtime subscriptions):**
  - `/admin`: Financial Summary (Cash vs. Online/EasyPaisa split), KPIs, `StaleCardsBanner`, quick actions.
  - `/admin/registrations` & `/admin/registrations/[id]`: `RegistrationsManager` (filters, batch approve, CR credit verification) & `RegistrationDetailClient` (`EditStudentModal`, fee override, reject/resubmit, QR reissue).
  - `/admin/cash` & `/admin/cash/[crId]`: `CashHandoverClient` (3 tabs: `CR & GR Cards` with smart `Notify` button + rich DM modal, `Payment Requests` with `AdminReceiptReadout` + camera return receipt, `Passes` tab with All/Section ZIP downloads & physical handover checklist) & `CrDetailAdminClient`.
  - `/admin/scans`: `AdminScansClient` (live Realtime `scan_logs` + per-scanner stats).
  - `/admin/staff`: `StaffManagerClient` (allowlist, onboarding approvals, core staff, password vault reveal/reset).
  - `/admin/announcements`: `AnnouncementsHubClient` (`CR & GR Notices` with `AiDraftAssistant`, `Student Campaign & Notices`, `Student Feedback`).
  - `/admin/ai-logs`, `/admin/activity`, `/admin/settings`: `AiChatArchiveClient` (`super_admin`), `ActivityLogClient` (`super_admin`), `SettingsManagerClient`.
- **Gate Scanner Route:**
  - `/scanner`: `GateScannerClient` (`jsQR` live camera scan, `CHECKIN`/`INSPECT`, manual Reg ID/CNIC fallback, IndexedDB offline manifest & sync queue in `src/lib/scanner/idb.ts`).

### 5.2 3D AI Assistant, Multi-API Router & Receipt OCR
- **3D Interactive Bot (`AiCopilotDrawer.tsx`, `globals.css`):**
  - Draggable circular orange 3D orb (`cb-bot-3d`) with pointer/touch drag clamping and a resizable desktop drawer.
  - **15-Second Sleep Timer (`SNOOZE_IDLE_MS = 15_000`):** Enters snooze (`zzz…` + closed `.cb-sleepy` eyes) after 15s of inactivity while closed; resets on pointer/touch/scroll/key activity and stays awake inside the open drawer.
  - **Pointer Gaze & Blink:** Random blink every `2.2–5.4s`; while closed, `.cb-pupil` tracks pointer/touch coordinates up to `2.6px` (eye tracking is disabled inside the open chat header avatar).
  - **Weather & Time Mood Adaptation:** Reads `Asia/Karachi` / local time + Open-Meteo weather (cached 20 min in `sessionStorage` `awkum_bot_ambient_v1`) to render `.cb-env-sunny | rainy | chilly | night | mild` ambient glow + data-driven mood (`happy`, `friendly`, `concerned` from `/api/ai/chat-meta`).
  - **Clickable Nudges & Guardrails:** Displays rotating (`5.5s`) data-specific nudges when Super Admin `nudgesEnabled = true` (hidden on Admin screens where intended / controlled by toggle; clicking opens and sends prompt). Includes client/server `detectAiGuardrailViolation` with a 5-minute 3-strike lockout.
- **Live Context Grounding & Multi-API Router (`context.ts`, `router.ts`, `prompts.ts`):**
  - Strictly scopes `<PORTAL_SNAPSHOT>` by role (omitting CNICs/phones). CR/GR snapshots carry live `ownFeeStatus`, `ownFeeAmountPkr`, `onlineCollectedPkr`, `cashCollectedPkr`, `settledCashPkr`, `settledOnlinePkr`, `remainingDuePkr`, `dashboardActions`, active `paymentAccounts`, announcements, and DMs.
  - Text routing (`/api/ai/chat`): `groq` → `gemini` → `openrouter` (`6000ms` timeout) → deterministic `buildOfflineFallbackReply`.
  - Vision OCR routing (`/api/ai/receipt-scan`): `gemini` → `openrouter` (`8500ms` timeout). Extracts `amountPkr`, `trxId`, `dateText`, `senderOrBank`, `blurryWarning`, `croppedWarning`, `qualityOk`, and deterministic `amountMatch`/`trxMatch`; flags issues as advisory `[Slip Issue: ...]` tags on CR transfers.

### 5.3 Image Compression & Batch ZIP Pipelines
- **Client Image Compression (`src/lib/client/compress-image.ts`):** Uses `createImageBitmap` + Canvas (`image/webp` with `image/jpeg` fallback), optional `centerFace` crop (native `FaceDetector` or 64×64 skin-tone centroid fallback), and adaptive multi-pass quality stepping (`[quality, 0.68, 0.58]`) targeting `maxBytes` (default `550 KB` at `1400px`–`1440px` for sharp receipt OCR).
- **Passes ZIP Export (`src/app/api/admin/passes/zip/route.ts`):** Streams single PNGs or `JSZip` (`DEFLATE` level 6) archives for all approved non-revoked passes or a specific CR (`?crId=`), auto-generating missing cards in chunks of 5 and logging `PASSES_ZIP_DOWNLOADED`.

---

## 6. CURRENT LIMITATIONS, TECHNICAL DEBT & EXTENSION HOOKS FOR PARTY EXPENSES

### 6.1 Current Limitations & Technical Debt
1. **MFA / AAL2 Stubbed Out:** `StaffAuthErrorCode` and `/api/admin/ai-logs` reference `requireAdminAal2`, but `checkStaffSession` hardcodes `currentAal = null` and `/auth/mfa` redirects to `/admin`.
2. **Untyped Schema Drift in `src/types/database.ts`:** Migrations `006`–`008` added `staff_profiles.own_fee_remind_until`, `cr_transfers.is_own_fee`, `announcements`, and `announcement_acks`, which are not yet reflected in `src/types/database.ts` (code reads them via `auth` metadata / `audit_log` or untyped helpers).
3. **Event-Sourced `audit_log` Overloading:** Announcements, direct messages, seen receipts, campaigns, student feedback, AI chat archives, and pass handover states are stored as JSON metadata in `audit_log` rather than dedicated normalized tables, requiring `.limit(500..800)` scans on page loads.
4. **Legacy/Unused Artifacts:** `src/components/register/RegistrationWizard.tsx` remains in the tree though public self-registration is disabled (`403`), and `announcements`/`announcement_acks` SQL tables exist alongside the `audit_log`-backed announcement service.

### 6.2 Clean Extension Hooks for a Party Expenses & Vendor Budget Module
A **Party Expenses & Vendor Budget Module** (venue, catering, decor, printing, sound/lighting, cash-in-hand vs. online outflow, vendor receipts, and net surplus/deficit) can plug in cleanly without touching existing registration, pass, or CR settlement invariants:

1. **Database Layer (`supabase/migrations/009_party_expenses.sql`):**
   - Add a dedicated `party_expenses` table (`id` uuid PK, `title`, `category` enum/check: `'venue'|'catering'|'decor'|'printing'|'sound_lighting'|'transport'|'misc'`, `vendor_name`, `amount` integer `> 0`, `pay_source` `'cash'|'online'`, `payment_account_id` nullable FK → `payment_accounts(id)`, `receipt_path` nullable text stored in existing private `receipts` bucket under `expenses/<uuid>.<ext>`, `status` `'planned'|'paid'|'reimbursed'`, `notes`, `incurred_at`, `recorded_by` FK → `staff_profiles(user_id)`, `created_at`).
   - Enable RLS with zero public policies (matching all 12 existing tables) and log mutations (`CREATE_EXPENSE`, `UPDATE_EXPENSE`, `DELETE_EXPENSE`) in `audit_log`.
2. **Financial Ledger & Net Balance Hooks (`src/app/admin/page.tsx` & `src/app/admin/cash/page.tsx`):**
   - Existing **Income** totals are cleanly isolated and reusable:
     - **Online / EasyPaisa Inflow** = `onlineCollectedTotal` (`studentOnlineCollected + crOnlineSettled`).
     - **Physical Cash Inflow** = `physicalCashHandedOver` (cash actually received by Admin from CRs/GRs, distinct from uncollected `cashOutstanding`).
   - Plug **Outflows** directly alongside those two buckets without altering `registrations` or `cr_transfers`:
     - `cashExpensesTotal` = sum of paid `party_expenses` where `pay_source = 'cash'`.
     - `onlineExpensesTotal` = sum of paid `party_expenses` where `pay_source = 'online'`.
     - **Net Cash in Hand** = `physicalCashHandedOver - cashExpensesTotal`.
     - **Net Online Balance** = `onlineCollectedTotal - onlineExpensesTotal`.
     - **Net Event Surplus / Deficit** = `(onlineCollectedTotal + physicalCashHandedOver) - (cashExpensesTotal + onlineExpensesTotal)`.
3. **Upload, Admin UI & Excel Export Hooks:**
   - **Receipt Uploads:** `POST /api/upload-url` already authorizes `["admin", "super_admin"]` for `purpose: "receipt"` with magic-byte validation (`receipts` bucket) — add `"expense"` or reuse `"receipt"` + exclude `party_expenses.receipt_path` in `/api/cron/cleanup-uploads` so expense slips are never pruned.
   - **Admin Navigation & UI:** Add an `Expenses` route (`/admin/expenses` + nav item in `src/components/admin/AdminShell.tsx`) or a 4th tab inside `CashHandoverClient.tsx` (`/admin/cash`), plus a Net Balance summary card on `/admin` (`src/app/admin/page.tsx`).
   - **Excel & Backup Exports:** `src/lib/admin/export-workbook.ts` (shared by `/api/admin/export` and `/api/cron/backup`) can append a `"Party Expenses & Net P&L"` worksheet automatically so daily automated backups in the `backups` bucket include vendor expenses.
   - **AI Copilot Grounding:** Extend `AdminAiContextSnapshot` in `src/lib/ai/types.ts` and `buildAdminContext` in `src/lib/ai/context.ts` with `expensesSummary` (`totalExpensesPkr`, `cashExpensesPkr`, `onlineExpensesPkr`, `netSurplusPkr`) so Admin AI can answer budget and remaining cash-in-hand questions from live data.
