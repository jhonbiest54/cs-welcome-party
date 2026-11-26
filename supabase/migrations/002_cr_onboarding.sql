-- ============================================================================
-- Migration 002: CR/GR Email/Password Onboarding, Waitlist, & Fee Gate
-- ============================================================================

create type cr_onboarding_status as enum (
  'pending_approval',
  'fee_required',
  'fee_submitted',
  'active',
  'rejected'
);

alter table event_settings
  add column if not exists admin_contact_phone text not null default '03341043109';

alter table staff_profiles
  add column if not exists phone text,
  add column if not exists photo_path text,
  add column if not exists onboarding_status cr_onboarding_status not null default 'active',
  add column if not exists own_registration_id uuid references registrations(id) on delete restrict,
  add column if not exists reject_reason text;

create unique index if not exists uq_staff_profiles_phone
  on staff_profiles (phone)
  where phone is not null and onboarding_status <> 'rejected';

alter table staff_profiles
  drop constraint if exists chk_staff_cr_scope;

alter table staff_profiles
  add constraint chk_staff_cr_scope check (
    role not in ('cr', 'gr')
    or (
      assigned_program is not null
      and (
        (assigned_semester in (1,3) and assigned_section in ('A','B','C')) or
        (assigned_semester in (5,7) and assigned_section in ('A','B'))
      )
    )
  );
