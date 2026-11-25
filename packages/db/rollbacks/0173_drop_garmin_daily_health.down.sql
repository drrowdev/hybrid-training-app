-- Manual rollback for 0173. Schema only: it recreates the empty garmin_daily_health table with the
-- same constraints, RLS and grants as 0172 gave it, and the empty last_health_day column. The rows
-- that 0173 deleted are not restored, and nothing in the application fills them again.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS public.garmin_daily_health (
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  day         date NOT NULL,
  summary     jsonb NOT NULL DEFAULT '{}'::jsonb,
  fetched_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, day),
  CONSTRAINT garmin_daily_health_summary_chk
    CHECK (jsonb_typeof(summary) = 'object' AND pg_column_size(summary) <= 16384)
);

ALTER TABLE public.garmin_daily_health ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS garmin_daily_health_select_self ON public.garmin_daily_health;
CREATE POLICY garmin_daily_health_select_self
  ON public.garmin_daily_health FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS garmin_daily_health_delete_self ON public.garmin_daily_health;
CREATE POLICY garmin_daily_health_delete_self
  ON public.garmin_daily_health FOR DELETE USING (user_id = auth.uid());

REVOKE ALL ON public.garmin_daily_health FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.garmin_daily_health TO authenticated;

ALTER TABLE public.garmin_sync_state ADD COLUMN IF NOT EXISTS last_health_day date;
COMMIT;
