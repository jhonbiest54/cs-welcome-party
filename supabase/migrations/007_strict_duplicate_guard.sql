-- ============================================================================
-- Migration 007: Strict Duplicate Prevention with Zaid Ali (CR) Exception
-- ============================================================================

-- Replace phone unique index so Zaid Ali's CR exception can reuse his contact number if needed
drop index if exists uq_staff_profiles_phone;
create unique index if not exists uq_staff_profiles_phone
  on staff_profiles (phone)
  where phone is not null
    and onboarding_status <> 'rejected'
    and not (role = 'cr' and lower(trim(regexp_replace(full_name, '\s+', ' ', 'g'))) = 'zaid ali');

-- Strictly 1 CR per class section (Program + Semester + Section), except Zaid Ali (CR)
create unique index if not exists uq_staff_profiles_cr_class_scope
  on staff_profiles (assigned_program, assigned_semester, assigned_section)
  where role = 'cr'
    and onboarding_status <> 'rejected'
    and not (lower(trim(regexp_replace(full_name, '\s+', ' ', 'g'))) = 'zaid ali');

-- Strictly 1 GR per class section (Program + Semester + Section)
create unique index if not exists uq_staff_profiles_gr_class_scope
  on staff_profiles (assigned_program, assigned_semester, assigned_section)
  where role = 'gr'
    and onboarding_status <> 'rejected';

-- Strictly 1 active/pending CR or GR account per person name + role, except Zaid Ali (CR)
create unique index if not exists uq_staff_profiles_cr_gr_person
  on staff_profiles (role, lower(trim(regexp_replace(full_name, '\s+', ' ', 'g'))))
  where role in ('cr', 'gr')
    and onboarding_status <> 'rejected'
    and not (role = 'cr' and lower(trim(regexp_replace(full_name, '\s+', ' ', 'g'))) = 'zaid ali');

-- Allowlist mirrors for single CR / GR per class section (except Zaid Ali CR)
create unique index if not exists uq_staff_allowlist_cr_class_scope
  on staff_allowlist (assigned_program, assigned_semester, assigned_section)
  where role = 'cr'
    and active = true
    and not (lower(trim(regexp_replace(full_name, '\s+', ' ', 'g'))) = 'zaid ali');

create unique index if not exists uq_staff_allowlist_gr_class_scope
  on staff_allowlist (assigned_program, assigned_semester, assigned_section)
  where role = 'gr'
    and active = true;
