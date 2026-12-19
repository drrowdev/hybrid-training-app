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
  DROP TRIGGER coach_fence_legacy ON public.coach_state;
  UPDATE public.coach_state
    SET roadmap = jsonb_set(roadmap, '{roadmap,revisions}', revision_archive || (roadmap #> '{roadmap,revisions}'))
    WHERE revision_archive <> '[]';
  ALTER TABLE public.coach_state DROP COLUMN revision_archive;
END
$$;
DROP TRIGGER coach_stamp_state ON public.coach_state;
DROP FUNCTION public.coach_stamp_state();
DROP FUNCTION public.coach_fence_legacy();
DROP FUNCTION public.coach_keep_change(uuid, timestamptz, jsonb, jsonb, jsonb, uuid, boolean, uuid);
DROP FUNCTION public.coach_finish_note(uuid, uuid, jsonb, numeric, jsonb, jsonb, timestamptz);
DROP FUNCTION public.coach_replace_plan(uuid, timestamptz, jsonb, jsonb, jsonb);
