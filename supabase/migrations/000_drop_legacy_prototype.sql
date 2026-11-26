-- Cleanup for empty legacy prototype table/RPC found on this Supabase project
-- Verified 0 rows in legacy `passes` before dropping.
drop function if exists public.verify_and_checkin(text, text, text) cascade;
drop table if exists public.passes cascade;
