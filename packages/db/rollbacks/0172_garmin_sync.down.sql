-- Manual rollback for 0172. Run in a maintenance window, after the sync is switched off. It refuses
-- while any Garmin table holds rows, because dropping them would erase the athlete's imported
-- history; export and clear them deliberately first (a later sync can fetch them again).
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $rollback$
BEGIN
  IF to_regclass('public.garmin_activities') IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.garmin_activities) THEN
    RAISE EXCEPTION 'Rollback refused: garmin_activities holds rows. Export and clear them first.'
      USING ERRCODE = '55000';
  END IF;
  IF to_regclass('public.garmin_daily_health') IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.garmin_daily_health) THEN
    RAISE EXCEPTION 'Rollback refused: garmin_daily_health holds rows. Export and clear them first.'
      USING ERRCODE = '55000';
  END IF;
  IF to_regclass('public.garmin_sync_state') IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.garmin_sync_state) THEN
    RAISE EXCEPTION 'Rollback refused: garmin_sync_state holds rows. Export and clear them first.'
      USING ERRCODE = '55000';
  END IF;
END
$rollback$;
DROP TABLE IF EXISTS public.garmin_sync_state;
DROP TABLE IF EXISTS public.garmin_daily_health;
DROP TABLE IF EXISTS public.garmin_activities;
COMMIT;
