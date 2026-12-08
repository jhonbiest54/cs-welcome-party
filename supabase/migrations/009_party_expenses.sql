-- AWKUM CS Party Portal — Party Expenses & Vendor Budget Module
-- Tracks event outflows separately from CR/GR cash ledgers and student registrations.

create table if not exists public.party_expenses (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null check (
    category in (
      'hall_booking',
      'hall_extra_charges',
      'band_music',
      'singer_artist',
      'hosting_anchor',
      'food_catering',
      'decor_stage',
      'sound_lighting',
      'printing_passes',
      'photography_media',
      'transport_logistics',
      'custom'
    )
  ),
  custom_category_label text,
  vendor_name text,
  amount integer not null check (amount > 0),
  pay_source text not null check (pay_source in ('cash', 'online')),
  payment_account_id uuid references public.payment_accounts(id) on delete set null,
  receipt_path text,
  status text not null default 'paid' check (status in ('planned', 'paid', 'reimbursed')),
  notes text,
  incurred_at timestamptz not null default now(),
  recorded_by uuid not null references public.staff_profiles(user_id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_custom_category_label check (
    category <> 'custom' or (custom_category_label is not null and length(trim(custom_category_label)) > 0)
  )
);

create index if not exists idx_party_expenses_category_status
  on public.party_expenses (category, status);

create index if not exists idx_party_expenses_source_status
  on public.party_expenses (pay_source, status);

create index if not exists idx_party_expenses_incurred_at
  on public.party_expenses (incurred_at desc);

drop trigger if exists trg_party_expenses_updated_at on public.party_expenses;
create trigger trg_party_expenses_updated_at
  before update on public.party_expenses
  for each row
  execute function public.set_updated_at();

alter table public.party_expenses enable row level security;

revoke all on public.party_expenses from public, anon, authenticated;
