-- Disable Head Coach first. Never discard an athlete's journal on rollback.
DO $$
BEGIN
  LOCK TABLE public.head_coach_journals IN ACCESS EXCLUSIVE MODE;
  IF EXISTS (SELECT FROM public.head_coach_journals) THEN
    RAISE EXCEPTION 'Preserve and clear Head Coach journals before rollback';
  END IF;
  DROP TABLE public.head_coach_journals;
END $$;
