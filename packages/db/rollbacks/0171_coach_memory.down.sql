-- Manual rollback for 0171. Run in a maintenance window, after the app stops reading or writing
-- the coach tables. It refuses while either table holds rows, because dropping them would erase
-- an athlete's memory and decisions; export and clear them deliberately first.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $rollback$
BEGIN
  IF to_regclass('public.coach_memory') IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.coach_memory) THEN
    RAISE EXCEPTION 'Rollback refused: coach_memory holds rows. Export and clear them first.'
      USING ERRCODE = '55000';
  END IF;
  IF to_regclass('public.coach_proposals') IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.coach_proposals) THEN
    RAISE EXCEPTION 'Rollback refused: coach_proposals holds rows. Export and clear them first.'
      USING ERRCODE = '55000';
  END IF;
END
$rollback$;
DROP TABLE IF EXISTS public.coach_proposals;
DROP TABLE IF EXISTS public.coach_memory;
DROP FUNCTION IF EXISTS public.coach_proposals_guard();
DROP FUNCTION IF EXISTS public.coach_memory_guard();
COMMIT;
