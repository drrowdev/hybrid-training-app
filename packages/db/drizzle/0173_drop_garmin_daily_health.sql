-- 0173_drop_garmin_daily_health.sql
--
-- Removes the Garmin daily health store: sleep, overnight HRV, resting heart rate and stress as
-- numbers, one row per day (ADR 0090). The owner decided the app should not hold this data at all:
-- he reads his own recovery from the watch, and the coach no longer uses it to change a plan
-- (DC-P4 had already dropped HRV, resting heart rate and sleep from the engine).
--
-- What goes:
--   public.garmin_daily_health            the table, with its rows, policies and grants
--   public.garmin_sync_state.last_health_day   where the health pull had stopped
--
-- What stays: garmin_activities (the training itself) and the rest of garmin_sync_state.
--
-- Deploy ORDER MATTERS: ship the application release that no longer pulls, stores, reads or exports
-- daily health FIRST. Running this against an older build makes the sync, the export and the coach's
-- reader fail on a missing table.
--
-- The deleted rows are not restored by the rollback (schema only). A later sync does not fetch
-- health again: the sync no longer asks Garmin for it.
--
-- RLS: nothing is added. DROP TABLE takes the table's policies and grants with it.

DROP TABLE IF EXISTS public.garmin_daily_health;

ALTER TABLE public.garmin_sync_state DROP COLUMN IF EXISTS last_health_day;
