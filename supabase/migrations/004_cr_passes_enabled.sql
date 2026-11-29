-- Phase 2: Global CR Pass Release switch
alter table public.event_settings
  add column if not exists cr_passes_enabled boolean not null default false;
