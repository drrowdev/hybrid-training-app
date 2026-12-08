-- Manual rollback for 0177. Run in a maintenance window, after the application stops reading or writing
-- `profiles.swim_profile`. It refuses while any profile holds one, because dropping the column would erase
-- what the athlete told the app of their swimming (pool, strokes, kit, experience, distance); export and
-- clear them deliberately first.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $rollback$
DECLARE
  holds boolean := false;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'swim_profile') THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.profiles WHERE swim_profile IS NOT NULL)' INTO holds;
    IF holds THEN
      RAISE EXCEPTION 'profiles.swim_profile holds data; export and clear it before rolling back 0177.' USING ERRCODE = '55000';
    END IF;
  END IF;
END
$rollback$;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_swim_profile_object;
ALTER TABLE public.profiles DROP COLUMN IF EXISTS swim_profile;
COMMIT;
