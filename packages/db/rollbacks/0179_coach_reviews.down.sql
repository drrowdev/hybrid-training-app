-- Stop dispatch and drain queued/running reviews before retiring checkpoints.
DO $$
BEGIN
  IF EXISTS (SELECT FROM public.coach_reviews WHERE status <> 'failed') THEN
    RAISE EXCEPTION 'Finish or expire outstanding Coach reviews before rollback';
  END IF;
END $$;
DROP TABLE public.coach_reviews;
