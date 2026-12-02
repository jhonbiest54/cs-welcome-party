-- ============================================================================
-- Migration 006: CR Application Switch, Own Fee Tracking, Announcements & Audits
-- Note: Application layer already degrades gracefully if run before this SQL,
-- and running this adds native indexed columns & RLS-protected tables.
-- ============================================================================

alter table public.event_settings
  add column if not exists cr_applications_open boolean not null default false;

alter table public.staff_profiles
  add column if not exists own_fee_remind_until bigint;

alter table public.cr_transfers
  add column if not exists is_own_fee boolean not null default false;

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  message text not null,
  priority text not null default 'normal' check (priority in ('normal', 'urgent')),
  created_by uuid references public.staff_profiles(user_id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.announcements enable row level security;

create table if not exists public.announcement_acks (
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  staff_id uuid not null references public.staff_profiles(user_id) on delete cascade,
  acknowledged_at timestamptz not null default now(),
  primary key (announcement_id, staff_id)
);

alter table public.announcement_acks enable row level security;
