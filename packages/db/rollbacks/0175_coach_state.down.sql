-- Manual rollback for 0175. Run in a maintenance window, after the application stops reading or writing
-- the coach's state and runs. It refuses while either table holds rows, because dropping them would erase
-- the athlete's intake, the roadmap the coach keeps and every note it has written; export and clear them
-- deliberately first.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $rollback$
BEGIN
  IF EXISTS (SELECT 1 FROM public.coach_state) OR EXISTS (SELECT 1 FROM public.coach_runs) THEN
    RAISE EXCEPTION 'coach_state or coach_runs holds rows; export and clear them before rolling back 0175.';
  END IF;
END
$rollback$;

DROP FUNCTION IF EXISTS public.coach_finish_note(uuid, uuid, jsonb, numeric, jsonb);
DROP TABLE IF EXISTS public.coach_runs;
DROP TABLE IF EXISTS public.coach_state;
COMMIT;
