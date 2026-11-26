-- ============================================================================
-- AWKUM CS Welcome & Farewell Party Registration System
-- Migration 001: Hardened Schema, RLS Lockdown, Indexes, and verify_pass RPC
-- ============================================================================

-- Roles & enums
create type staff_role as enum ('super_admin', 'admin', 'cr', 'gr', 'scanner');
create type program_type as enum ('bscs', 'bsai', 'bsse', 'bscys');
create type reg_status as enum ('pending', 'approved', 'rejected', 'resubmit');
create type pay_method as enum ('easypaisa', 'bank', 'cash');

-- Updated-at trigger helper
create or replace function set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Admin-controlled Gmail allowlist for CR/GR
create table staff_allowlist (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(trim(email))),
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
  email text not null unique check (email = lower(trim(email))),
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

create trigger trg_payment_accounts_updated_at
  before update on payment_accounts
  for each row execute function set_updated_at();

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
  reg_id text not null unique,
  full_name text not null,
  normalized_name text not null,
  phone text not null,
  program program_type not null,
  semester smallint not null check (semester in (1,3,5,7)),
  section char(1) not null check (section in ('A','B','C')),
  email text,
  photo_path text,
  pay_method pay_method not null,
  paid_to_account_id uuid references payment_accounts(id) on delete restrict,
  collected_by_staff_id uuid references staff_profiles(user_id) on delete restrict,
  trx_id text,
  amount integer not null,
  payer_name text,
  payer_ref text,
  paid_at timestamptz not null default now(),
  receipt_path text,
  agreed_terms boolean not null default false,
  duplicate_warning boolean not null default false,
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

create trigger trg_registrations_updated_at
  before update on registrations
  for each row execute function set_updated_at();

-- Duplicate & abuse guards
create unique index uq_reg_trx on registrations (pay_method, lower(trx_id))
  where trx_id is not null and status <> 'rejected';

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
  pass_hash text not null unique,
  card_path text,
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
  scanned_at timestamptz not null default now(),
  synced_at timestamptz not null default now(),
  client_scan_id text unique,
  identifier text not null,
  scan_mode text not null,
  status text not null,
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

-- ============================================================================
-- Hardened Atomic Gate Verification Function (verify_pass)
-- ============================================================================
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

-- ============================================================================
-- Strict RLS & Privilege Lockdown (Zero direct anon / authenticated table access)
-- ============================================================================
alter table staff_allowlist enable row level security;
alter table staff_profiles enable row level security;
alter table payment_accounts enable row level security;
alter table event_settings enable row level security;
alter table registrations enable row level security;
alter table cash_handovers enable row level security;
alter table passes enable row level security;
alter table scan_logs enable row level security;
alter table audit_log enable row level security;

revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke execute on function set_updated_at() from public, anon, authenticated;
revoke execute on function verify_pass(text, text, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function verify_pass(text, text, uuid, text, timestamptz) to service_role;
