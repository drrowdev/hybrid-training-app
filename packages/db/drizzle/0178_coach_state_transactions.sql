-- ADR 0124. Existing roadmaps need no rewrite. The next full write stores the
-- prefix separately; erasing the state erases both parts under the same RLS.
ALTER TABLE public.coach_state ADD COLUMN revision_archive jsonb NOT NULL DEFAULT '[]'
  CHECK (jsonb_typeof(revision_archive) = 'array');
--> statement-breakpoint

-- A client clock (or two edits in one millisecond) must never reuse a version.
CREATE FUNCTION public.coach_stamp_state() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  NEW.updated_at := greatest(clock_timestamp(), OLD.updated_at + interval '1 microsecond');
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER coach_stamp_state BEFORE UPDATE ON public.coach_state
  FOR EACH ROW EXECUTE FUNCTION public.coach_stamp_state();
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.coach_stamp_state() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint

-- The unchanged 0175 function and old direct writers understand unsplit
-- plans only. Fence the actual UPDATE, including a stale writer that waited
-- on the first split. Sharing remains independent. Versioned writers request
-- a new timestamp with NULL; this is a protocol marker, not authorization.
-- PostgreSQL runs coach_fence_legacy before coach_stamp_state by name, so
-- the latter always replaces the marker before the NOT NULL check.
CREATE FUNCTION public.coach_fence_legacy() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.revision_archive <> '[]' AND NEW.updated_at IS NOT NULL THEN
    RAISE EXCEPTION 'Archived Coach history requires a versioned write.' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER coach_fence_legacy BEFORE UPDATE OF intake, roadmap, revision_archive ON public.coach_state
  FOR EACH ROW EXECUTE FUNCTION public.coach_fence_legacy();
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.coach_fence_legacy() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint

CREATE FUNCTION public.coach_replace_plan(
  p_user uuid, p_expected timestamptz, p_intake jsonb, p_roadmap jsonb, p_archive jsonb
) RETURNS timestamptz LANGUAGE sql SET search_path = pg_catalog AS $$
  UPDATE public.coach_state SET intake = coalesce(p_intake, intake), roadmap = p_roadmap, revision_archive = p_archive, updated_at = NULL
    WHERE user_id = p_user AND updated_at = p_expected RETURNING updated_at;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.coach_replace_plan(uuid, timestamptz, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coach_replace_plan(uuid, timestamptz, jsonb, jsonb, jsonb) TO service_role;
--> statement-breakpoint

CREATE FUNCTION public.coach_finish_note(
  p_run uuid, p_user uuid, p_output jsonb, p_cost numeric, p_roadmap jsonb,
  p_archive jsonb, p_expected timestamptz
) RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF public.coach_replace_plan(p_user, p_expected, NULL, p_roadmap, p_archive) IS NULL THEN RETURN false; END IF;
  UPDATE public.coach_runs
    SET status = 'done', output = p_output, cost_usd = p_cost, error = NULL, finished_at = now()
    WHERE id = p_run AND user_id = p_user AND status = 'running';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The coach run is not running.' USING ERRCODE = '55000';
  END IF;
  RETURN true;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.coach_finish_note(uuid, uuid, jsonb, numeric, jsonb, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coach_finish_note(uuid, uuid, jsonb, numeric, jsonb, jsonb, timestamptz) TO service_role;
--> statement-breakpoint

-- Serialize approvals and undo on the same state row. A decision from a
-- different tab can still win while this waits; never apply its losing edit.
CREATE FUNCTION public.coach_keep_change(
  p_user uuid, p_expected timestamptz, p_intake jsonb, p_roadmap jsonb,
  p_archive jsonb, p_proposal uuid, p_undo boolean, p_statement uuid
) RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  PERFORM 1 FROM public.coach_state WHERE user_id = p_user AND updated_at = p_expected FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_undo THEN
    PERFORM 1 FROM public.coach_proposals WHERE user_id = p_user AND id = p_proposal AND status = 'approved' FOR UPDATE;
    IF NOT FOUND OR EXISTS (
      SELECT 1 FROM public.coach_memory WHERE user_id = p_user AND kind = 'observation'
        AND topic = 'coach-undone' AND data->>'proposalId' = p_proposal::text
    ) THEN RETURN false; END IF;
    INSERT INTO public.coach_memory(user_id, kind, topic, source, data)
      VALUES (p_user, 'observation', 'coach-undone', 'app',
        jsonb_build_object('proposalId', p_proposal, 'statementId', p_statement, 'sessionId', NULL));
  ELSE
    UPDATE public.coach_proposals SET status = 'approved', decided_at = now()
      WHERE user_id = p_user AND id = p_proposal AND status = 'pending';
    IF NOT FOUND THEN RETURN false; END IF;
  END IF;
  UPDATE public.coach_state SET intake = p_intake, updated_at = NULL,
    roadmap = coalesce(p_roadmap, roadmap),
    revision_archive = CASE WHEN p_roadmap IS NULL THEN revision_archive ELSE p_archive END
    WHERE user_id = p_user;
  RETURN true;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.coach_keep_change(uuid, timestamptz, jsonb, jsonb, jsonb, uuid, boolean, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coach_keep_change(uuid, timestamptz, jsonb, jsonb, jsonb, uuid, boolean, uuid) TO service_role;
