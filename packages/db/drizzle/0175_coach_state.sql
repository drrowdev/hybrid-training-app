-- 0175_coach_state.sql
--
-- ADR 0096 — the coach's working state and its runs, so that the coach runs inside the application and not
-- from files on the owner's machine.
--
--   coach_state   one row per athlete: what they have told the coach (intake), the roadmap it keeps and
--                 carries forward each week, and the one choice to share their training data with the
--                 coach's model provider.
--   coach_runs    one row per time the coach was asked to write a note: whether it is running, done or failed,
--                 the note, and what the call cost. The month's spend is the sum of these, so a cap holds
--                 across restarts.
--
-- Only the server's service role writes either table, and the athlete can read and erase their own rows
-- (as for the Garmin tables, 0172), so that a signed-in user cannot change the roadmap, mark a note done
-- or hide what a call cost.
--
-- coach_finish_note writes a finished note and the roadmap revision it was written with in one
-- transaction, so that a week is never carried forward without its note or noted without being carried forward.
--
-- RLS: SELECT and DELETE on own rows for the authenticated role; no insert or update policy; anon has nothing.

-- ── coach_state ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.coach_state (
  user_id     uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  intake      jsonb NOT NULL DEFAULT '{}'::jsonb,
  roadmap     jsonb,
  shared      boolean NOT NULL DEFAULT false,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT coach_state_intake_chk
    CHECK (jsonb_typeof(intake) = 'object' AND pg_column_size(intake) <= 262144),
  CONSTRAINT coach_state_roadmap_chk
    CHECK (roadmap IS NULL OR (jsonb_typeof(roadmap) = 'object' AND pg_column_size(roadmap) <= 4194304))
);

ALTER TABLE public.coach_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS coach_state_select_self ON public.coach_state;
CREATE POLICY coach_state_select_self
  ON public.coach_state FOR SELECT USING (user_id = auth.uid());

-- Erasure is the athlete's right; there is deliberately no insert or update policy.
DROP POLICY IF EXISTS coach_state_delete_self ON public.coach_state;
CREATE POLICY coach_state_delete_self
  ON public.coach_state FOR DELETE USING (user_id = auth.uid());

REVOKE ALL ON public.coach_state FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.coach_state TO authenticated;

-- ── coach_runs ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.coach_runs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind         text NOT NULL,
  for_day      date NOT NULL,
  status       text NOT NULL DEFAULT 'running',
  output       jsonb,
  cost_usd     numeric(8, 4) NOT NULL DEFAULT 0,
  error        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  CONSTRAINT coach_runs_kind_chk CHECK (kind IN ('week_note')),
  CONSTRAINT coach_runs_status_chk CHECK (status IN ('running', 'done', 'failed')),
  CONSTRAINT coach_runs_cost_chk CHECK (cost_usd >= 0),
  CONSTRAINT coach_runs_output_chk
    CHECK (output IS NULL OR (jsonb_typeof(output) = 'object' AND pg_column_size(output) <= 65536)),
  -- A short code that names the failure, never what was sent or answered.
  CONSTRAINT coach_runs_error_chk CHECK (error IS NULL OR length(error) <= 80),
  CONSTRAINT coach_runs_finished_chk CHECK ((status = 'running') = (finished_at IS NULL)),
  CONSTRAINT coach_runs_output_status_chk CHECK ((status = 'done') = (output IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS coach_runs_user_created_idx
  ON public.coach_runs (user_id, created_at DESC);

-- One note a day that is running or done: a repeated request finds the same run. A failed run does not block another.
CREATE UNIQUE INDEX IF NOT EXISTS coach_runs_user_kind_day_unq
  ON public.coach_runs (user_id, kind, for_day) WHERE status IN ('running', 'done');

ALTER TABLE public.coach_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS coach_runs_select_self ON public.coach_runs;
CREATE POLICY coach_runs_select_self
  ON public.coach_runs FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS coach_runs_delete_self ON public.coach_runs;
CREATE POLICY coach_runs_delete_self
  ON public.coach_runs FOR DELETE USING (user_id = auth.uid());

REVOKE ALL ON public.coach_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.coach_runs TO authenticated;

-- ── coach_finish_note ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.coach_finish_note(
  p_run uuid, p_user uuid, p_output jsonb, p_cost numeric, p_roadmap jsonb
) RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  finished integer;
BEGIN
  UPDATE public.coach_runs
     SET status = 'done', output = p_output, cost_usd = p_cost, error = NULL, finished_at = now()
   WHERE id = p_run AND user_id = p_user AND status = 'running';
  GET DIAGNOSTICS finished = ROW_COUNT;
  IF finished <> 1 THEN
    RAISE EXCEPTION 'The coach run is not running.' USING ERRCODE = '55000';
  END IF;

  UPDATE public.coach_state SET roadmap = p_roadmap, updated_at = now() WHERE user_id = p_user;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The coach has no state to keep.' USING ERRCODE = '55000';
  END IF;
END
$$;

REVOKE ALL ON FUNCTION public.coach_finish_note(uuid, uuid, jsonb, numeric, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coach_finish_note(uuid, uuid, jsonb, numeric, jsonb) TO service_role;
