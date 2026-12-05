-- ============================================================================
-- Migration 008: Idempotent Guard for 2-Hour Pending Payment Delay Reminders
-- ============================================================================

create unique index if not exists uq_audit_payment_delay_once
  on audit_log (action, target_id)
  where action = 'PAYMENT_VERIFICATION_DELAY_REMINDER' and target_id is not null;
