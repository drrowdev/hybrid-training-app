-- Manual rollback for 0174. There is nothing to run: the recovery and health figures it removed
-- from garmin_activities.summary are gone and the application does not fetch or store them again.
-- A deliberate no-op so that every migration has a rollback file.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
COMMIT;
