-- 0174_strip_garmin_recovery_from_activities.sql
--
-- Removes the recovery and health figures that Garmin put inside each activity's summary: body
-- battery change, respiration rate, estimated sweat loss and metabolic estimate. The owner decided
-- the app should not hold this data (see 0173): he reads his own recovery from the watch, and the
-- coach never uses it. The sync no longer stores these keys for new activities; this clears the
-- rows stored before that.
--
-- What goes: every key of garmin_activities.summary whose name contains battery, stamina,
-- respiration, recovery, resting, hrv, sleep, readiness, water, hydration or bmr (any case).
-- What stays: everything else, including trainingStressScore, the training load and the
-- training effects, and the athlete's own effort ratings.
--
-- Deploy order: nothing reads these keys, so the migration can run at any time after the release
-- that stopped storing them is live.
--
-- The removed values are not restored by the rollback, and the sync no longer fetches them.
--
-- RLS: unchanged. The migration role is not subject to it, and no policy or grant is touched.

UPDATE public.garmin_activities
SET summary = COALESCE(
  (
    SELECT jsonb_object_agg(entry.key, entry.value)
    FROM jsonb_each(public.garmin_activities.summary) AS entry
    WHERE entry.key !~* '(battery|stamina|respiration|recovery|resting|hrv|sleep|readiness|water|hydration|bmr)'
  ),
  '{}'::jsonb
)
WHERE EXISTS (
  SELECT 1
  FROM jsonb_object_keys(public.garmin_activities.summary) AS found(key)
  WHERE found.key ~* '(battery|stamina|respiration|recovery|resting|hrv|sleep|readiness|water|hydration|bmr)'
);
