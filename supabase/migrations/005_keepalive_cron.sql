-- ============================================================================
-- Migration 005: Internal Supabase pg_cron keep-alive schedule
-- Runs a lightweight read query every 2 days at 03:00 UTC to keep activity warm.
-- Note: Also pair with external Vercel Cron (/api/cron/keepalive) so HTTP/API
-- traffic stays active on free-tier Supabase projects.
-- ============================================================================

create extension if not exists pg_cron with schema pg_catalog;

do $$
begin
  if exists (
    select 1 from cron.job where jobname = 'awkum-supabase-keepalive'
  ) then
    perform cron.unschedule('awkum-supabase-keepalive');
  end if;
end $$;

select cron.schedule(
  'awkum-supabase-keepalive',
  '0 3 */2 * *',
  $$SELECT id FROM public.event_settings WHERE id = 1;$$
);
