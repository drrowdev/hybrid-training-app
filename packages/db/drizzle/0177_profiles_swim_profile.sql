-- 0177_profiles_swim_profile.sql
--
-- What the athlete holds true of their swimming, kept with them and not with a plan: the pool they swim in,
-- the strokes they know, the kit they have, how they would call their experience and the distance they swim
-- without stopping. The swimming plans and the coach read it, so that none asks for it again, and the athlete
-- changes it in Settings or by telling the coach.
--
-- Shape (TypeScript-side `SwimProfile` in `apps/web/src/lib/settings/swim-profile.ts`). Each fact is its own
-- and carries the day it was given, so that one that was never given stays unknown and one that is old says so:
--
--   {
--     "version": 1,
--     "pool":              { "numerator": 25, "denominator": 1, "unit": "m", "on": "2026-12-08" },
--     "strokes":           { "value": ["freestyle", "backstroke"], "on": "2026-12-08" },
--     "equipment":         { "value": ["kickboard", "pull_buoy"], "on": "2026-12-08" },
--     "experience":        { "value": "regular", "on": "2026-12-08" },
--     "comfortableMetres": { "value": 400, "on": "2026-12-08" }
--   }
--
-- Storage rules:
--   * Nullable, with no default and no backfill: an athlete who has told nothing has no row of it, and every
--     reader treats a missing fact as unknown. What a plan was set up with stays in the plan, as it was.
--   * Nothing removes it but the athlete (or the account); it is read from outside the engine (Settings, the
--     swimming setup, the coach), so it is a column and not part of a plan's definition.
--
-- RLS: inherits the existing `profiles` self policies through the unchanged `id = auth.uid()` predicate. No
-- policy edits and no new grant.
--
-- Deploy order: app first, database second. The application reads the column when the profile row has it and
-- shows nothing of it when it does not, so this is safe to apply after the release that reads it is live.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS swim_profile jsonb
  CONSTRAINT profiles_swim_profile_object CHECK (swim_profile IS NULL OR (jsonb_typeof(swim_profile) = 'object' AND pg_column_size(swim_profile) <= 4096));
