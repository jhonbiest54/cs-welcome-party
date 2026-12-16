-- Migration 011: Add native JazzCash support alongside EasyPaisa, Bank Transfer, and Cash
-- Safe & idempotent: expands pay_method enum and table check constraints.

do $$
begin
  if not exists (
    select 1
    from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    where t.typname = 'pay_method'
      and e.enumlabel = 'jazzcash'
  ) then
    alter type pay_method add value 'jazzcash';
  end if;
end $$;

-- Allow jazzcash in payment_accounts.method
alter table payment_accounts drop constraint if exists payment_accounts_method_check;
alter table payment_accounts add constraint payment_accounts_method_check
  check (method::text in ('easypaisa', 'jazzcash', 'bank'));

-- Allow jazzcash in registrations.pay_method (same online proof requirements as easypaisa/bank)
alter table registrations drop constraint if exists chk_payment_source;
alter table registrations add constraint chk_payment_source check (
  (pay_method::text in ('easypaisa', 'jazzcash', 'bank')
    and trx_id is not null
    and receipt_path is not null
    and agreed_terms = true)
  or
  (pay_method::text = 'cash'
    and collected_by_staff_id is not null
    and trx_id is null
    and receipt_path is null)
);

-- Allow jazzcash in cr_transfers.transfer_method
alter table cr_transfers drop constraint if exists cr_transfers_transfer_method_check;
alter table cr_transfers add constraint cr_transfers_transfer_method_check
  check (transfer_method in ('cash', 'easypaisa', 'jazzcash', 'bank'));
