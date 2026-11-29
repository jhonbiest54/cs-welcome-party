-- Migration 003: CR-only intake, CNIC field, photo-optional passes, and CR-to-Admin transfers

alter table registrations
  add column if not exists cnic text;

-- Allow online (easypaisa/bank) entries to be entered by CRs without a student photo
alter table registrations drop constraint if exists chk_payment_source;
alter table registrations add constraint chk_payment_source check (
  (pay_method in ('easypaisa', 'bank')
    and trx_id is not null
    and receipt_path is not null
    and agreed_terms = true)
  or
  (pay_method = 'cash'
    and collected_by_staff_id is not null
    and trx_id is null
    and receipt_path is null)
);

-- Disable public self-registration in favor of CR/GR intake
update event_settings set registration_open = false where id = 1;

-- End-of-day CR -> Admin settlement transfers (cash or online) with admin return receipt
create table if not exists cr_transfers (
  id uuid primary key default gen_random_uuid(),
  cr_staff_id uuid not null references staff_profiles(user_id) on delete restrict,
  amount integer not null check (amount > 0),
  transfer_method text not null check (transfer_method in ('cash', 'easypaisa', 'bank')),
  trx_id text,
  receipt_path text,
  notes text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_receipt_path text,
  admin_notes text,
  reviewed_by uuid references staff_profiles(user_id) on delete restrict,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table cr_transfers enable row level security;

create index if not exists idx_cr_transfers_staff on cr_transfers (cr_staff_id, created_at desc);
create index if not exists idx_cr_transfers_status on cr_transfers (status, created_at desc);

-- Update verify_pass so passes no longer require photo_path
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

  if r.revoked or r.status <> 'approved' then
    insert into scan_logs(scanned_at, client_scan_id, identifier, scan_mode, status, registration_id, staff_id, details)
      values (v_scan_time, p_client_scan_id, left(p_hash, 8), p_mode, 'NOT_ALLOWED', r.id, p_staff, 'Revoked or unapproved');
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

revoke execute on function verify_pass(text, text, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function verify_pass(text, text, uuid, text, timestamptz) to service_role;
