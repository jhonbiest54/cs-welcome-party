# AWKUM CS Party Registration System — Execution Plan

> **CRITICAL DEVELOPER EXECUTION RULES — READ BEFORE WRITING ANY CODE:**
> 1. **WORK ONE PHASE AT A TIME, STRICTLY IN SEQUENCE (Phase 1 → Phase 2 → ... → Phase 9).**
> 2. **DO NOT jump ahead or build multiple phases in a single pass.** Finish the current phase completely, verify every single item in its **Acceptance Gate**, and stop for verification/confirmation before starting the next phase.
> 3. **MOBILE-FIRST & ALL-DEVICE CUSTOMIZED:** Every page, form, modal, table, card, and scanner view must be engineered mobile-first (`320px` / `360px` baseline) and customized for phones, tablets, laptops, and wide desktops (`100dvh`, safe-area insets, `>= 44px` touch targets, `>= 16px` input font size, zero horizontal overflow).
> 4. **SECURITY & MONEY INTEGRITY FIRST:** Never trust client input, `user_metadata`, or unauthenticated RPC calls.

---

## 0. Project Summary

A fast, lightweight, secure web application for the **Welcome & Farewell Party of the Computer Science Department, AWKUM**.

1. **Online Student Registration (`/register`)**: Students register with full name, mobile number, program, semester, section, portrait photo, payment method (`easypaisa` or `bank`), TRX ID, sender details, and receipt screenshot. **No roll number is collected.**
2. **Unique Registration ID**: Server assigns a cryptographically random ID in the format `AWKUM-CS-2026-xxxx` (e.g., `AWKUM-CS-2026-4821`). Student can copy and download a registration slip image.
3. **CR / GR Cash Portal (`/cr`)**: Dedicated role-based portal for Class Representatives (CR) and Gender Representatives (GR), provisioned strictly via an **Admin Gmail Allowlist**. When a student pays cash to a CR/GR, the CR/GR submits the student's details on `/cr`, sees an immediate confirmation message, and sees **only** their own submitted student count and total cash collected.
4. **Cash Accountability & Handover Ledger (`cash_handovers`)**: Admins record physical cash handovers received from each CR/GR (`Collected` vs `Handed Over` vs `Outstanding Balance`) before batch-approving their cash students.
5. **Public Status, Photo Upload & Pass Download (`/status`)**: Student enters `Reg ID + registered mobile number` to view status (`Pending` / `Approved` / `Rejected` / `Resubmit`). Cash students registered without a photo upload their portrait here before approval. Once approved, students download their 800×1200 cryptographic QR pass.
6. **Admin Panel (`/admin`)**: Verify online payments and CR/GR cash submissions, inspect double-payment warnings, record cash handovers, approve/reject/request resubmission, override individual student fee amounts (with audit reason), reissue QR tokens, manage dynamic fee & payment accounts (`super_admin` + TOTP 2FA), manage staff/allowlists, and export formatted Excel reports + daily automated backups.
7. **Gate Scanner (`/scanner`)**: Lightweight, ultra-fast PWA for gate staff (`scanner` role only). Supports live camera QR scan + manual Reg ID entry, atomic single-entry enforcement, and fast background sync with accurate client-side scan timestamps.

---

## 1. Core Architectural Decisions

| Area | Decision |
|---|---|
| Framework | **Next.js (App Router) + TypeScript** |
| Backend / DB / Auth / Storage / Realtime | **Supabase** (Postgres + strict RLS, Supabase Auth with Email/Password + TOTP 2FA for Admins, Google OAuth allowlist for CR/GR, Private Storage Buckets, Realtime) |
| Rate Limiting | **Upstash Redis (`@upstash/ratelimit`)** — stateless serverless-safe rate limiting + per-CR hourly submission cap |
| Hosting & Cron | **Vercel** (App hosting + Vercel Cron for daily Excel backup & 24h orphaned upload cleanup) |
| Styling & Motion | **Tailwind CSS + Framer Motion (`LazyMotion`)** — deep navy (`#0a0f1c`) + emerald (`#10b981`) aesthetic, adaptive 60 fps animations |
| Validation | **Zod** (single source of truth shared between client and server Route Handlers) |
| Online Payments | **Easypaisa** (11-digit TRX ID) and **Bank Transfer** (6–30 char reference), dynamic accounts editable by `super_admin` |
| Cash Payments | Submitted **only** through authenticated `cr` / `gr` accounts; reconciled via `cash_handovers` ledger |
| Fee | Default **2000 PKR** (server-enforced from `event_settings.fee_amount`, editable by admin, locked per registration at submit time; per-student override allowed with mandatory audit reason) |
| Programs | `bscs` (BSCS Hons), `bsai` (BS AI), `bsse` (BS Software Engineering), `bscys` (BS Cyber Security) |
| Semesters & Sections | Semesters `1, 3` → Sections `A, B, C` · Semesters `5, 7` → Sections `A, B` |
| Pass Rendering | Server-side **`@napi-rs/canvas`** with bundled local fonts (`800×1200` PNG matching `design/Pass_CS-2026-001.png`), batched generation (5–10 per batch) to avoid serverless timeouts, QR Error Correction `H` encoding only a 64-hex `HMAC-SHA256` token |
| Scanner Sync | Online-first atomic RPC (`verify_pass`) + lightweight local `IndexedDB` cache storing **full 64-char `sha256(pass_hash)`** + idempotent queue sync recording true client `scanned_at` timestamp |

---

## 2. Tech Stack & Environment Variables

```text
next, react, typescript, tailwindcss, framer-motion
@supabase/supabase-js, @supabase/ssr
@upstash/ratelimit, @upstash/redis
@napi-rs/canvas, qrcode, jsqr
zod, react-hook-form, @hookform/resolvers
idb              # Lightweight IndexedDB cache for scanner resilience
exceljs          # Server-side formatted Excel export & daily backups
@marsidev/react-turnstile
```

`.env.local` (never commit):

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=        # Server Route Handlers ONLY
PASS_SECRET=                      # 32+ random hex bytes, server ONLY
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=
NEXT_PUBLIC_TURNSTILE_SITE_KEY=
TURNSTILE_SECRET_KEY=
CRON_SECRET=                      # Protects Vercel Cron endpoints
```

---

## 3. Database Schema & Hardened SQL (Supabase / Postgres)

Run in `supabase/migrations/001_init.sql`:

```sql
-- Roles & enums
create type staff_role as enum ('super_admin', 'admin', 'cr', 'gr', 'scanner');
create type program_type as enum ('bscs', 'bsai', 'bsse', 'bscys');
create type reg_status as enum ('pending', 'approved', 'rejected', 'resubmit');
create type pay_method as enum ('easypaisa', 'bank', 'cash');

-- Admin-controlled Gmail allowlist for CR/GR
create table staff_allowlist (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,                     -- always stored lowercase & trimmed
  full_name text not null,
  role staff_role not null check (role in ('cr', 'gr')),
  assigned_program program_type not null,
  assigned_semester smallint not null check (assigned_semester in (1,3,5,7)),
  assigned_section char(1) not null check (assigned_section in ('A','B','C')),
  active boolean not null default true,
  added_by uuid references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint chk_allowlist_scope check (
    (assigned_semester in (1,3) and assigned_section in ('A','B','C')) or
    (assigned_semester in (5,7) and assigned_section in ('A','B'))
  )
);

-- Active staff profiles linked to auth.users (NEVER delete rows; deactivate via active = false)
create table staff_profiles (
  user_id uuid primary key references auth.users(id) on delete restrict,
  email text not null unique,
  full_name text not null,
  role staff_role not null,
  assigned_program program_type,
  assigned_semester smallint,
  assigned_section char(1),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Payment accounts for online payments (editable by super_admin with 2FA)
create table payment_accounts (
  id uuid primary key default gen_random_uuid(),
  method pay_method not null check (method in ('easypaisa', 'bank')),
  label text not null,
  account_title text not null,
  account_number text not null,
  bank_name text,
  iban text,
  instructions text,
  active boolean not null default true,
  sort_order integer not null default 0,
  updated_by uuid references staff_profiles(user_id) on delete restrict,
  updated_at timestamptz not null default now()
);

insert into payment_accounts (method, label, account_title, account_number, bank_name, sort_order) values
  ('easypaisa', 'Easypaisa', 'Zaid Ali', '03068345586', null, 1),
  ('bank',      'UBL Bank',  'Zaid Ali', '347451666',   'UBL Bank', 2);

-- Single-row event configuration
create table event_settings (
  id integer primary key default 1 check (id = 1),
  event_title text not null default 'Welcome & Farewell Party',
  department_name text not null default 'DEPARTMENT OF COMPUTER SCIENCE',
  event_date timestamptz,
  venue text,
  doors_open_time text,
  fee_amount integer not null default 2000,
  card_version integer not null default 1,
  registration_open boolean not null default true,
  cash_submissions_open boolean not null default true,
  registration_deadline timestamptz,
  max_seats integer,
  scanner_enabled boolean not null default false,
  strict_qr_only boolean not null default false,
  id_prefix text not null default 'AWKUM-CS-2026'
);
insert into event_settings default values;

create sequence registration_serial_seq start 1;

-- Registrations (both online student submissions and CR/GR cash submissions)
create table registrations (
  id uuid primary key default gen_random_uuid(),
  serial_no integer not null unique default nextval('registration_serial_seq'),
  reg_id text not null unique,                    -- e.g. AWKUM-CS-2026-4821
  full_name text not null,
  normalized_name text not null,                  -- lowercase trimmed single-space name for duplicate detection
  phone text not null,
  program program_type not null,
  semester smallint not null check (semester in (1,3,5,7)),
  section char(1) not null check (section in ('A','B','C')),
  email text,
  photo_path text,                                -- required before approval (uploaded online or via /status for cash)
  pay_method pay_method not null,
  paid_to_account_id uuid references payment_accounts(id) on delete restrict,
  collected_by_staff_id uuid references staff_profiles(user_id) on delete restrict,
  trx_id text,                                    -- required for easypaisa/bank; null for cash
  amount integer not null,                        -- fee snapshot at submission; editable by admin with audit reason
  payer_name text,                                -- required for online
  payer_ref text,                                 -- last 4 digits, required for online
  paid_at timestamptz not null default now(),
  receipt_path text,                              -- required for online; null for cash
  agreed_terms boolean not null default false,    -- must be true for online registrations
  duplicate_warning boolean not null default false, -- flagged if same normalized_name + class exists across online/cash
  ip_hash text,
  status reg_status not null default 'pending',
  reject_reason text,
  verified_by uuid references staff_profiles(user_id) on delete restrict,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_section_by_semester check (
    (semester in (1,3) and section in ('A','B','C')) or
    (semester in (5,7) and section in ('A','B'))
  ),
  constraint chk_payment_source check (
    (pay_method in ('easypaisa', 'bank')
      and trx_id is not null
      and receipt_path is not null
      and photo_path is not null
      and agreed_terms = true
      and collected_by_staff_id is null)
    or
    (pay_method = 'cash'
      and collected_by_staff_id is not null
      and trx_id is null
      and receipt_path is null)
  )
);

-- Duplicate & abuse guards
-- Skip rejected rows on TRX ID so a rejected student can resubmit their legitimate transaction
create unique index uq_reg_trx on registrations (pay_method, lower(trx_id))
  where trx_id is not null and status <> 'rejected';

-- Partial unique phone index: blocks duplicate active/pending registrations without locking out rejected typos
create unique index uq_reg_active_phone on registrations (phone)
  where status in ('pending', 'approved', 'resubmit');

create index idx_reg_status on registrations (status);
create index idx_reg_collected_by on registrations (collected_by_staff_id) where collected_by_staff_id is not null;
create index idx_reg_dup_check on registrations (normalized_name, program, semester, section) where status <> 'rejected';

-- Cash handover ledger: proves CR/GR physically handed collected cash to an admin
create table cash_handovers (
  id uuid primary key default gen_random_uuid(),
  cr_gr_staff_id uuid not null references staff_profiles(user_id) on delete restrict,
  amount integer not null check (amount > 0),
  received_by uuid not null references staff_profiles(user_id) on delete restrict,
  notes text,
  handed_over_at timestamptz not null default now()
);
create index idx_cash_handovers_staff on cash_handovers (cr_gr_staff_id);

-- Issued passes
create table passes (
  registration_id uuid primary key references registrations(id) on delete cascade,
  pass_hash text not null unique,                 -- 64-hex HMAC-SHA256 token
  card_path text,                                 -- cached PNG in private 'cards' bucket
  card_version integer not null default 1,
  checked_in boolean not null default false,
  checked_in_at timestamptz,
  scanned_by uuid references staff_profiles(user_id) on delete restrict,
  issued_at timestamptz not null default now(),
  revoked boolean not null default false
);
create index idx_passes_checked_in on passes (checked_in);

-- Immutable gate scan log
create table scan_logs (
  id bigint generated always as identity primary key,
  scanned_at timestamptz not null default now(),  -- true scan time (from device if offline-synced)
  synced_at timestamptz not null default now(),   -- server receipt time
  client_scan_id text unique,                     -- idempotency key for fast offline/retry sync
  identifier text not null,
  scan_mode text not null,                        -- CHECKIN | INSPECT
  status text not null,                           -- VALID | DUPLICATE | INVALID | NOT_ALLOWED | INSPECT_RESULT
  registration_id uuid references registrations(id) on delete restrict,
  staff_id uuid references staff_profiles(user_id) on delete restrict,
  details text
);

-- Admin audit log
create table audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  staff_id uuid references staff_profiles(user_id) on delete restrict,
  action text not null,
  target_id uuid,
  meta jsonb
);
```

### Hardened Atomic Gate Verification Function (`verify_pass`)

> **SECURITY CRITICAL:** Because `verify_pass` is `SECURITY DEFINER`, set `search_path = public` and **revoke `EXECUTE` from `public`, `anon`, and `authenticated`** so no client using the public anon key can ever call it directly via Supabase RPC.

```sql
create or replace function verify_pass(
  p_hash text,
  p_mode text,
  p_staff uuid,
  p_client_scan_id text default null,
  p_scanned_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_scan_time timestamptz := coalesce(least(p_scanned_at, now()), now());
begin
  -- Idempotency check for retried / synced scans
  if p_client_scan_id is not null then
    perform 1 from scan_logs where client_scan_id = p_client_scan_id;
    if found then
      return jsonb_build_object('result', 'ALREADY_SYNCED');
    end if;
  end if;

  select reg.id, reg.reg_id, reg.full_name, reg.program, reg.semester, reg.section,
         reg.photo_path, reg.status, p.checked_in, p.checked_in_at, p.revoked
    into r
    from passes p
    join registrations reg on reg.id = p.registration_id
   where p.pass_hash = p_hash
   for update of p;

  if not found then
    insert into scan_logs(scanned_at, client_scan_id, identifier, scan_mode, status, staff_id, details)
      values (v_scan_time, p_client_scan_id, left(p_hash, 8), p_mode, 'INVALID', p_staff, 'Unknown token');
    return jsonb_build_object('result', 'INVALID');
  end if;

  if r.revoked or r.status <> 'approved' or r.photo_path is null then
    insert into scan_logs(scanned_at, client_scan_id, identifier, scan_mode, status, registration_id, staff_id, details)
      values (v_scan_time, p_client_scan_id, left(p_hash, 8), p_mode, 'NOT_ALLOWED', r.id, p_staff, 'Revoked, unapproved, or missing photo');
    return jsonb_build_object('result', 'NOT_ALLOWED');
  end if;

  if p_mode = 'INSPECT' then
    insert into scan_logs(scanned_at, client_scan_id, identifier, scan_mode, status, registration_id, staff_id)
      values (v_scan_time, p_client_scan_id, left(p_hash, 8), p_mode, 'INSPECT_RESULT', r.id, p_staff);
    return jsonb_build_object(
      'result', 'INSPECT', 'inside', r.checked_in, 'at', r.checked_in_at,
      'name', r.full_name, 'reg_id', r.reg_id, 'program', r.program,
      'semester', r.semester, 'section', r.section, 'photo_path', r.photo_path
    );
  end if;

  if r.checked_in then
    insert into scan_logs(scanned_at, client_scan_id, identifier, scan_mode, status, registration_id, staff_id, details)
      values (v_scan_time, p_client_scan_id, left(p_hash, 8), p_mode, 'DUPLICATE', r.id, p_staff, 'Already checked in');
    return jsonb_build_object(
      'result', 'DUPLICATE', 'at', r.checked_in_at,
      'name', r.full_name, 'reg_id', r.reg_id, 'photo_path', r.photo_path
    );
  end if;

  update passes
     set checked_in = true, checked_in_at = v_scan_time, scanned_by = p_staff
   where pass_hash = p_hash;

  insert into scan_logs(scanned_at, client_scan_id, identifier, scan_mode, status, registration_id, staff_id)
    values (v_scan_time, p_client_scan_id, left(p_hash, 8), p_mode, 'VALID', r.id, p_staff);

  return jsonb_build_object(
    'result', 'VALID',
    'name', r.full_name, 'reg_id', r.reg_id, 'program', r.program,
    'semester', r.semester, 'section', r.section, 'photo_path', r.photo_path
  );
exception
  when unique_violation then
    return jsonb_build_object('result', 'ALREADY_SYNCED');
end $$;

-- Lock down execute privileges so ONLY service_role can call verify_pass
revoke execute on function verify_pass(text, text, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function verify_pass(text, text, uuid, text, timestamptz) to service_role;
```

---

## 4. Role Model, Authentication & Security Rules

1. **Row Level Security (RLS)**: Enable RLS on **every table**. Public (`anon`) has **zero** direct table access. All public and scanner operations execute inside Next.js Route Handlers using `SUPABASE_SERVICE_ROLE_KEY`.
2. **Database-Verified Authorization (Never Trust `user_metadata`)**:
   - Users can modify their own `auth.users.user_metadata`. Therefore, **never** read `role` or `active` from JWT `user_metadata`.
   - Every protected page/API must query `staff_profiles` in Postgres for the authenticated `user.id` and verify `active === true` and `role` on **every request**.
3. **Authentication & 2FA Policy**:
   - **`admin` & `super_admin`**: Email + strong password **plus mandatory TOTP 2FA** (Authenticator App via Supabase MFA `aal2` check in middleware and admin API routes).
   - **`cr` & `gr`**: Google OAuth sign-in restricted strictly to pre-approved Gmail addresses in `staff_allowlist` (`active = true`). On `/auth/callback`, verify `email_verified === true` and match lowercase Gmail in `staff_allowlist`; otherwise sign out immediately.
   - **`scanner`**: Dedicated Email + password accounts created by `super_admin`.
4. **Private Storage Buckets (`photos`, `receipts`, `cards`, `backups`)**:
   - Never public. Serve files only via server-generated signed URLs with expiry `<= 5 minutes`.
   - Validate uploads by **magic bytes** (JPG/PNG/WebP only), enforce size caps (`3 MB` photo, `5 MB` receipt), and rename to random UUIDs.
   - Run a daily Vercel Cron job (`GET /api/cron/cleanup-uploads`) to delete unreferenced storage objects older than 24 hours.
5. **Upstash Redis Rate Limiting**:
   - Apply stateless rate limits on `/api/register`, `/api/status`, `/api/recover`, `/api/scan`, `/api/cr/register` (including a **per-CR cap of 30 submissions/hour**), and login routes.

| Role | Provisioning | Allowed Routes & Capabilities | Strictly Blocked From |
|---|---|---|---|
| **Public Student** | Unauthenticated | `/`, `/register`, `/register/success`, `/status` (Reg ID + mobile required; can upload missing photo for cash entries or resubmit flagged fields) | Any table reads, other students' data, `/cr`, `/admin`, `/scanner` |
| **`cr` / `gr`** | **Admin Gmail Allowlist** + Google OAuth | `/cr` ONLY: submit cash student details for their assigned class/section, see immediate confirmation feedback, view **only their own count of students & total cash collected** | Full student lists, other CR/GR numbers, approving passes, `/admin`, `/scanner`, payment settings |
| **`scanner`** | Created by `super_admin` | `/scanner` ONLY: camera QR scan + manual Reg ID entry (`CHECKIN` / `INSPECT`) when `scanner_enabled = true` | `/admin`, `/cr`, student phone/TRX/receipt data, exports |
| **`admin`** | Email/Password + **TOTP 2FA** | `/admin/*`: verify online & CR/GR cash registrations, record cash handovers, approve/reject/resubmit, override single student fee (with reason), reissue QR, view scans, export Excel | Editing `payment_accounts`, managing staff/allowlists |
| **`super_admin`** | Seeded + **TOTP 2FA** | Everything in `admin` + `/admin/staff` (manage Gmail allowlist & staff accounts, deactivate via `active = false`) + `/admin/settings/payments` | — |

---

## 5. Photo Enforcement, Double-Payment Guard & Cash Handovers

1. **Mandatory Photo Before Pass Approval**:
   - Online students upload their portrait during `/register`.
   - CR/GR cash intake keeps photo optional at the cash desk so collection stays fast, **but the server blocks approving any registration (`POST /api/admin/approve`) where `photo_path IS NULL`**.
   - On `/status`, if a cash student's registration has `photo_path IS NULL`, show a prominent **"Upload Your Portrait Photo to Complete Approval"** card allowing them to upload their photo (validated by magic bytes, `<= 3 MB`).
2. **Double-Payment Warning & Generic CR Duplicate Feedback**:
   - On submission (`POST /api/register` and `POST /api/cr/register`), check if another non-rejected registration exists with the same `(normalized_name, program, semester, section)`. If found, mark `duplicate_warning = true` on both records and show a red warning badge in `/admin/registrations` so the admin never accidentally approves both an online and cash payment for the same student.
   - If a mobile number is already active/pending when a CR submits a cash entry, return a **generic** error (*"Unable to register student — please ask the student to check `/status` or contact admin"*) so CRs cannot probe whether a phone number is registered.
3. **Cash Handover Ledger (`cash_handovers`)**:
   - In `/admin/cash` (or tab in `/admin/registrations`), admins see a live per-CR/GR reconciliation table:
     - **Total Collected** (`SUM(amount)` of their non-rejected cash entries)
     - **Total Handed Over** (`SUM(amount)` in `cash_handovers`)
     - **Outstanding Cash** (`Collected - Handed Over`)
   - Admin records a cash handover (`Record Cash Received` modal → inserts into `cash_handovers` + writes `audit_log`), then **batch-approves** that CR/GR's photo-complete cash students.

---

## 6. Pass Card, Fast Scanner Sync & Excel Export

### Pass Card (`design/Pass_CS-2026-001.png`, 800×1200 PNG)
- **Server-Side Rendering**: Render via **`@napi-rs/canvas`** with bundled local fonts (`Outfit` / `Plus Jakarta Sans` + `JetBrains Mono`) stored in `assets/fonts/` so layout never shifts across devices or serverless cold starts.
- **Batched Bulk Approval**: When approving multiple students, generate cards in batches of **5–10** per request with a client progress bar so Vercel serverless timeouts are never exceeded.
- **Visual Spec**: Deep navy gradient (`#0a0f1c`), subtle dotted grid, emerald frame & glow (`#10b981`), top lanyard slot pill, `DEPARTMENT OF COMPUTER SCIENCE` pill, bold `WELCOME & FAREWELL PASS`, subtitle (`<venue> · Doors Open <time>` or `Venue & date to be announced`), circular portrait with emerald ring + check badge, uppercase student name, monospace pill `<reg_id> · <PROGRAM> - Semester <n>`, white QR container (`level: 'H'`, dark navy `#0f172a` modules) encoding **only** the 64-hex `pass_hash`, perforated ticket-stub divider, red warning pill `SINGLE-ENTRY CRYPTOGRAPHIC PASS — DO NOT SHARE`, and footer `PAYMENT CONFIRMED · SIG: <first10>...<last8>`.
- **Token**: `HMAC_SHA256(PASS_SECRET, "<REG_ID>:<NAME_UPPER>:<16-hex-random-salt>")`. Reissue rotates salt and invalidates old QR immediately.

### Fast, Light Gate Scanner (`/scanner`)
- **Scanning Engine**: Native `BarcodeDetector` primary, `jsQR` fallback on centered 240×240 crop, 1.3 s debounce, Web Audio tones + vibration, full-screen verdict overlays (**Green** `VALID`, **Red** `DUPLICATE`, **Amber** `INVALID / NOT ALLOWED`).
- **Offline Manifest & True Timestamp Sync**:
  - `GET /api/scanner/manifest` returns **full 64-char `sha256(pass_hash)`** + `{ reg_id, name, program, semester, checked_in }` for approved, photo-complete passes into `IndexedDB`.
  - Each scan records `client_scan_id` (UUID) and the device's true `scanned_at` ISO timestamp.
  - When offline or slow (`> 1.5s`), verify locally against the full `sha256(pass_hash)` in `IndexedDB` and queue to `POST /api/scan/sync`, which passes `p_scanned_at` to `verify_pass` and returns `ALREADY_SYNCED` idempotently on retries.

### Excel Export & Automated Backups (`GET /api/admin/export`)
Generated server-side with `exceljs` (`Asia/Karachi` timezone, text formatting on Mobile/TRX/Reg ID, formula-injection sanitization `=`, `+`, `-`, `@` prefixed with `'`):
1. **`Summary`**: Totals (Registered, Approved, Pending, Rejected, Resubmit, Checked In), Financial totals (Expected vs Confirmed vs Pending split by `Easypaisa`, `Bank`, and `Cash`), and Program × Semester × Section matrix.
2. **`CR_GR Cash Summary`**: One row per CR/GR: `Name` · `Role` · `Gmail` · `Assigned Class/Section` · `Students Submitted` · `Approved` · `Pending` · `Total Cash Collected (PKR)` · `Cash Handed Over (PKR)` · `Outstanding Cash (PKR)`.
3. **`All Registrations`**: Full list including `Payment Method`, `Collected By / Paid To Account`, `Amount`, `TRX ID`, `Duplicate Flag`, `Status`, `Verified By`, and `Checked In`.
4. **`Payments Reconciliation`**: Online payments sorted by `Paid At` (`Method`, `TRX ID`, `Amount`, `Paid At`, `Sender Name`, `Last 4`, `Paid To Account`, `Student`, `Reg ID`, `Status`).
5. **`Approved`**, **`Pending`**, **`Rejected & Resubmit`**: Filtered copies of sheet 3.
6. **`By Class`**: Sorted Program → Semester → Section → Full Name with a blank Signature column.
7. **`Check-ins`**: Complete scan audit log with true `Scanned At` and `Synced At` timestamps.
- **Daily Automated Backup**: Vercel Cron (`GET /api/cron/backup`) writes the full `.xlsx` workbook daily to the private `backups` bucket (retaining the latest 14 backups) and triggers after registration closes.

---

## 7. Visual Design, Imagery & All-Device Customization

### Imagery & Visual Assets
- **Palette**: Deep navy (`#0a0f1c` → `#0b1220`), emerald accent (`#10b981`), crisp white headings, slate-400 muted text (`#94a3b8`), monospace (`JetBrains Mono`) for Reg IDs and hashes.
- **Image Slots** (optimized via `next/image` with AVIF/WebP, blur placeholders, `priority` only on hero LCP, `>= 4.5:1` text contrast overlay):
  - **Landing Hero** (`2400×1350` landscape / mobile portrait crop): AWKUM campus/event hero with dark navy gradient & subtle emerald glow.
  - **About Section** (`1600×1066`): 2 CS department / student celebration images.
  - **Gallery Grid** (`1600px` long edge): 6 campus & past-event photos with touch-swipeable mobile lightbox.
  - **How It Works & Empty States**: Clean custom emerald/navy SVG illustrations.
  - **PWA & OG Assets**: `192×192`, `512×512`, maskable `512×512`, Apple touch icon, and `1200×630` Open Graph card.

### Device-by-Device Customization Matrix
- **Global Rules**: Mobile-first (`320px` minimum width, zero horizontal scroll), fluid type (`clamp()`), `100dvh` full-screen layouts, `env(safe-area-inset-*)` padding, `>= 44×44px` touch targets, `>= 16px` input font size (prevents iOS auto-zoom), and `prefers-reduced-motion` / `saveData` adaptive animations.

| Area | Mobile (`320px – 767px`) | Tablet (`768px – 1023px`) | Laptop / Desktop (`1024px – 2560px`) |
|---|---|---|---|
| **Landing (`/`)** | Single-column flow, sticky bottom `"Register Now"` CTA bar, swipeable gallery | 2-column feature & FAQ grids | Split hero with live countdown/venue card, 3-column masonry gallery, `1200px` max container |
| **Registration (`/register`)** | Full-width 4-step wizard, compact top progress bar, sticky bottom `Back / Next` thumb bar | Centered `640px` wizard card with inline summary drawer | 2-column layout: 4-step form on left + sticky live summary card (selected account, fee, progress) on right |
| **CR/GR Portal (`/cr`)** | 2 side-by-side compact KPI tiles (`Students` / `Cash`), single-column fast cash entry form, sticky submit button | Centered `600px` single-card cash terminal | Centered `680px` distraction-free cash terminal with large confirmation feedback banner |
| **Status (`/status`)** | Full-width lookup form, 2:3 scaled card preview, full-width `"Download Pass"` & `"Upload Photo"` buttons | Stacked card + status timeline | 2-column split: status & photo uploader on left + interactive 3D-tilt pass preview on right |
| **Admin (`/admin`)** | Bottom tab bar (`Dashboard`, `Queue`, `Cash`, `Scans`, `More`), stacked mobile registration cards, tabbed detail view (`Info` / `Photo` / `Receipt`) | Collapsible icon sidebar, compact data tables | Full left sidebar (`1440px` max container), filterable data tables, side-by-side zoomable Photo + Receipt comparison pane |
| **Scanner (`/scanner`)** | Portrait-locked `100dvh` camera viewfinder, thumb-zone mode switch & manual Reg ID drawer, full-screen color verdict overlay, Screen Wake Lock | Centered `480px` portrait viewfinder frame | Centered camera panel on left + live recent-scans feed on right (for laptop check-in desks) |

---

## 8. Step-by-Step Execution Phases (Execute ONE Phase at a Time)

> **STOP RULE:** Complete **only one phase per turn/step**. Verify every bullet in the phase's **Acceptance Gate** before moving to the next phase.

### Phase 1 — Foundation, Hardened Database, Upstash & Auth
- [ ] Initialize Next.js (App Router, TypeScript, Tailwind CSS, ESLint) and configure Supabase clients (`browser`, `server`, `service_role`) + Upstash Redis rate-limiter helper.
- [ ] Apply `supabase/migrations/001_init.sql` (all tables, `cash_handovers`, partial unique indexes, `ON DELETE RESTRICT` foreign keys, `verify_pass` with `set search_path = public` and `REVOKE EXECUTE` from `public, anon, authenticated`).
- [ ] Create private Supabase Storage buckets: `photos`, `receipts`, `cards`, `backups`.
- [ ] Configure Supabase Auth:
  - Email/Password + mandatory **TOTP 2FA (`aal2`)** enforcement in middleware/API for `admin` and `super_admin`.
  - Google OAuth `/auth/callback` verifying `email_verified === true` against `staff_allowlist` (`active = true`) for `cr` and `gr` accounts.
  - Database lookup of `staff_profiles` (`role`, `active`) on every protected request (never `user_metadata`).
- [ ] Configure global security headers (CSP, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS).
- **Phase 1 Acceptance Gate**: Migrations apply cleanly; `anon` cannot read any table or call `verify_pass`; admin login enforces TOTP 2FA; allowlisted Gmail enters `/cr` while non-allowlisted Gmail is rejected; deactivating `active = false` in DB revokes access on the very next request.

### Phase 2 — Design System, Visual Assets & All-Device Landing Page (`/`)
- [ ] Create dark navy + emerald design tokens, fluid typography (`clamp()`), `LazyMotion` setup, and mobile-first UI primitives (`Button`, `Input`, `Select`, `Stepper`, `Card`, `Toast`, `Modal`, `Skeleton`).
- [ ] Set up `assets/fonts/` (bundled fonts for UI and `@napi-rs/canvas`) and optimized landing imagery/SVGs (`next/image`, AVIF/WebP, `prefers-reduced-motion` support).
- [ ] Build `/` landing page customized for mobile (`320px+`), tablet, and desktop: hero (gracefully displaying *"Date & venue to be announced"* when `event_date`/`venue` are null), fee badge (`2000 PKR`), 4-step how-it-works, payment info teaser, gallery with swipeable lightbox, FAQ, and sticky mobile `"Register Now"` bar.
- **Phase 2 Acceptance Gate**: Lighthouse Performance >= 90, Accessibility >= 95, zero horizontal scroll at `320px` and `360px`, smooth 60 fps animations.

### Phase 3 — Student Online Registration (`/register` & `/register/success`)
- [ ] Build responsive 4-step registration wizard (**Details → Photo → Payment → Review**) with mobile sticky thumb-bar and desktop 2-column live summary sidebar.
- [ ] Implement `localStorage` text-draft autosave, dependent section dropdown (`1,3 → A,B,C`; `5,7 → A,B`), live active `payment_accounts` from `GET /api/payment-info` with tap-to-copy, Easypaisa 11-digit TRX validation (`#` stripped), client image compression, and mandatory `agreed_terms` checkbox.
- [ ] Build `POST /api/upload-url` (magic-byte MIME check, size limits, UUID filenames) and `POST /api/register` (Turnstile verification, Upstash rate limit, server-enforced `fee_amount` with 409 mismatch alert, collision-safe `AWKUM-CS-2026-xxxx` ID, `duplicate_warning` check).
- [ ] Build `/register/success` with copyable Reg ID and downloadable registration slip image.
- **Phase 3 Acceptance Gate**: End-to-end registration works on `360px` mobile; rejected students can reuse their TRX ID; active duplicate phone/TRX is blocked cleanly; files land in private buckets.

### Phase 4 — CR / GR Cash Portal (`/cr`)
- [ ] Build strict role-guarded `/cr` layout (no admin navigation, no student roster table, no settings).
- [ ] Display **only** the CR/GR's assigned class/section badge and two KPI tiles: **Students Submitted** and **Total Cash Collected (PKR)**.
- [ ] Build fast single-screen **Cash Student Entry Form** (Student Full Name, Mobile Number, locked Program/Semester/Section, optional student portrait upload, current fee display).
- [ ] Implement `POST /api/cr/register`: verifies active `cr`/`gr` row in `staff_profiles`, enforces Upstash per-CR rate limit (`30/hr`), checks `cash_submissions_open`, sets `pay_method = 'cash'`, `collected_by_staff_id = user.id`, checks `duplicate_warning`, returns generic error on duplicate phone, and shows immediate confirmation feedback (`"Submitted! Reg ID AWKUM-CS-2026-xxxx recorded"`).
- **Phase 4 Acceptance Gate**: CR/GR submits a cash student in `< 20s` on mobile, sees immediate confirmation + updated counters, and cannot view any other student data or access `/admin` or `/scanner`.

### Phase 5 — Public Status, Missing Photo Upload & Pass Download (`/status`)
- [ ] Build `/status` requiring **Reg ID + registered mobile number** (Turnstile + Upstash rate limit + generic error responses).
- [ ] Support **Missing Photo Upload** for cash registrations (`photo_path IS NULL`) and **Resubmit Flow** for `resubmit` status (allowing correction of flagged photo/TRX/receipt).
- [ ] Display `Pending`, `Rejected` (with reason), or `Approved` (with responsive 3D-tilt pass preview and short-lived signed download URL).
- [ ] Build heavily rate-limited `"Forgot Reg ID?"` recovery (mobile + exact full name match).
- **Phase 5 Acceptance Gate**: Wrong mobile number leaks zero data; cash student uploads portrait on `/status`; approved student downloads valid PNG pass.

### Phase 6 — Admin Panel, Cash Handovers, Pass Renderer & Excel Export (`/admin`)
- [ ] Build responsive `/admin` shell (bottom nav + stacked cards on mobile; full sidebar + side-by-side comparison tables on desktop) protected by TOTP 2FA (`aal2`).
- [ ] Build `/admin` dashboard: live KPIs (Online vs CR/GR Cash collected vs handed over vs outstanding, Pending queue, Approved, Checked-in).
- [ ] Build `/admin/registrations` & `/admin/registrations/[id]`: filter by status, method (`easypaisa`, `bank`, `cash`), CR/GR, or `duplicate_warning`; zoomable photo + receipt viewer; **Approve / Reject / Request Resubmit**; **Override Fee Amount** (mandatory reason + `audit_log`); **Reissue QR**.
- [ ] Enforce **Mandatory Photo Before Approval** (`photo_path IS NOT NULL`).
- [ ] Implement server-side **`@napi-rs/canvas`** 800×1200 pass renderer (`design/Pass_CS-2026-001.png` spec) with batched bulk approval (`5–10` cards per batch) + stale-card regeneration when venue/date changes.
- [ ] Build `/admin/cash` handover ledger (`cash_handovers` recording + `Collected` vs `Handed Over` vs `Outstanding` per CR/GR).
- [ ] Build `/admin/staff` (`super_admin` only): manage CR/GR Gmail allowlist (`staff_allowlist`), create scanner/admin accounts, and soft-deactivate staff (`active = false`, never delete).
- [ ] Build `/admin/settings` & `/admin/settings/payments` (`super_admin` only for accounts): edit fee, date/venue, toggles, and payment accounts (all logged in `audit_log`).
- [ ] Build `GET /api/admin/export` (9-sheet Excel workbook including **`CR_GR Cash Summary`** with handover balances & **`Payments Reconciliation`**) + Vercel Cron jobs (`/api/cron/backup` daily `.xlsx` backup + `/api/cron/cleanup-uploads` 24h orphan cleanup).
- **Phase 6 Acceptance Gate**: Admin cannot approve a cash student without a photo; recording a cash handover updates CR/GR balances; bulk approval generates scannable passes without timeout; Excel export and cron backups work cleanly.

### Phase 7 — Lightweight Fast-Sync Gate Scanner (`/scanner`)
- [ ] Build `/scanner` PWA (`manifest.json`, service worker, `scanner` role guard, `scanner_enabled` gate, portrait `100dvh` mobile layout + desktop desk view, Screen Wake Lock).
- [ ] Implement `BarcodeDetector` + `jsQR` scanner + manual Reg ID entry (hidden when `strict_qr_only` is on) calling `POST /api/scan`.
- [ ] Implement lightweight `IndexedDB` manifest cache (`GET /api/scanner/manifest` with **full 64-char `sha256(pass_hash)`**) + automatic `POST /api/scan/sync` passing true device `scanned_at` timestamp and handling `ALREADY_SYNCED` idempotently.
- [ ] Build `/admin/scans` live check-in feed via Supabase Realtime.
- **Phase 7 Acceptance Gate**: Valid QR checks in once (`VALID` < 200 ms), second scan shows `DUPLICATE`, simultaneous dual-phone scans allow only one entry, and offline scans sync with true scan timestamps once online.

### Phase 8 — Cross-Device QA, Security Audit & Event Launch
- [ ] Execute full device matrix QA: `360×640` Android, `390×844` iPhone Safari, `768×1024` tablet, `1440×900` & `1920×1080` desktop, plus slow 3G and offline scanner tests.
- [ ] Verify all security invariants: `verify_pass` execute permissions, TOTP 2FA on admins, Upstash rate limits, signed URL expiries, zero secrets in client bundle.
- [ ] Deploy to Vercel, configure production env vars & Cron jobs, seed `super_admin` with 2FA, add CR/GR Gmail allowlists, and write `README.md` event-day runbook.
- **Phase 8 Acceptance Gate**: Every checklist item passes on real mobile and desktop devices; system is production-ready for event day.