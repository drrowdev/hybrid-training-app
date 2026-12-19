-- Run as one transaction. If a history no longer fits 0175, abort before
-- changing anything. Never discard revisions to make a downgrade fit.
DO $$
BEGIN
  LOCK TABLE public.coach_state IN ACCESS EXCLUSIVE MODE;
  IF EXISTS (SELECT 1 FROM public.coach_state WHERE revision_archive <> '[]' AND
    (jsonb_typeof(roadmap #> '{roadmap,revisions}') IS DISTINCT FROM 'array' OR
     pg_column_size(jsonb_set(roadmap, '{roadmap,revisions}', revision_archive || (roadmap #> '{roadmap,revisions}'))) > 4194304))
  THEN RAISE EXCEPTION 'Cannot restore 0175 without losing Coach history. Keep 0178 and export the full state first.';
  END IF;
  UPDATE public.coach_state
    SET roadmap = jsonb_set(roadmap, '{roadmap,revisions}', revision_archive || (roadmap #> '{roadmap,revisions}'))
    WHERE revision_archive <> '[]';
  ALTER TABLE public.coach_state DROP COLUMN revision_archive;
END
$$;
DROP TRIGGER coach_stamp_state ON public.coach_state;
DROP FUNCTION public.coach_stamp_state();
DROP FUNCTION public.coach_keep_change(uuid, timestamptz, jsonb, jsonb, jsonb, uuid, boolean, uuid);
DROP FUNCTION public.coach_finish_note(uuid, uuid, jsonb, numeric, jsonb, jsonb, timestamptz);
CREATE FUNCTION public.coach_finish_note(
  p_run uuid, p_user uuid, p_output jsonb, p_cost numeric, p_roadmap jsonb
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  UPDATE public.coach_runs
    SET status = 'done', output = p_output, cost_usd = p_cost, error = NULL, finished_at = now()
    WHERE id = p_run AND user_id = p_user AND status = 'running';
  IF NOT FOUND THEN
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
