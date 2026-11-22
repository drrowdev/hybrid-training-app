-- 0172_garmin_sync.sql
--
-- ADR 0090 — storage for the owner's Garmin Connect data: activity summaries, daily health and
-- where the last sync stopped. Three tables, no functions the app calls. Nothing reads or writes
-- them yet.
--
-- Garmin's Personal API key is never stored here. The sync runs on the server with the service
-- role, which is the only writer: authenticated users can read and erase their own rows but cannot
-- insert or change them, so nothing in a browser session can plant data the coach would trust.
--
-- Summaries only: no GPS tracks, no activity files, no names or notes.
--
-- RLS: a user sees and erases only their own rows; authenticated role only, never anon.

-- ── garmin_activities ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.garmin_activities (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  garmin_activity_id  bigint NOT NULL,
  started_at          timestamptz NOT NULL,
  sport               text NOT NULL,
  duration_s          integer,
  distance_m          real,
  summary             jsonb NOT NULL DEFAULT '{}'::jsonb,
  fetched_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT garmin_activities_sport_chk CHECK (length(sport) BETWEEN 1 AND 64),
  CONSTRAINT garmin_activities_duration_chk CHECK (duration_s IS NULL OR duration_s >= 0),
  CONSTRAINT garmin_activities_distance_chk CHECK (distance_m IS NULL OR distance_m >= 0),
  CONSTRAINT garmin_activities_summary_chk
    CHECK (jsonb_typeof(summary) = 'object' AND pg_column_size(summary) <= 65536),
  -- One row per Garmin activity: a repeated pull updates it instead of adding another.
  CONSTRAINT garmin_activities_owner_activity_unq UNIQUE (user_id, garmin_activity_id)
);

CREATE INDEX IF NOT EXISTS garmin_activities_user_started_idx
  ON public.garmin_activities (user_id, started_at);

ALTER TABLE public.garmin_activities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS garmin_activities_select_self ON public.garmin_activities;
CREATE POLICY garmin_activities_select_self
  ON public.garmin_activities FOR SELECT USING (user_id = auth.uid());

-- Erasure is the athlete's right; there is deliberately no insert or update policy.
DROP POLICY IF EXISTS garmin_activities_delete_self ON public.garmin_activities;
CREATE POLICY garmin_activities_delete_self
  ON public.garmin_activities FOR DELETE USING (user_id = auth.uid());

REVOKE ALL ON public.garmin_activities FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.garmin_activities TO authenticated;

-- ── garmin_daily_health ──────────────────────────────────────────────────────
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

-- ── garmin_sync_state ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.garmin_sync_state (
  user_id           uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  last_activity_at  timestamptz,
  last_health_day   date,
  last_run_at       timestamptz,
  last_status       text,
  CONSTRAINT garmin_sync_state_status_chk CHECK (
    last_status IS NULL OR
    last_status IN ('ok', 'key_missing', 'key_rejected', 'rate_limited', 'unavailable', 'error'))
);

ALTER TABLE public.garmin_sync_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS garmin_sync_state_select_self ON public.garmin_sync_state;
CREATE POLICY garmin_sync_state_select_self
  ON public.garmin_sync_state FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS garmin_sync_state_delete_self ON public.garmin_sync_state;
CREATE POLICY garmin_sync_state_delete_self
  ON public.garmin_sync_state FOR DELETE USING (user_id = auth.uid());

REVOKE ALL ON public.garmin_sync_state FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.garmin_sync_state TO authenticated;
