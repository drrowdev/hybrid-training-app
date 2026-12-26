-- Manual, unused-only rollback. Only 0180's own unreviewed instruction rows
-- identify inserts. A later reseed changes source; leave those rows in place.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '300s';
DO $$
DECLARE
  ids uuid[];
  slugs text[];
  pattern text;
  entry record;
  referenced boolean;
BEGIN
  -- As in 0176, protect both UUID references and slug-only snapshots.
  FOR entry IN
    SELECT relname FROM pg_catalog.pg_class
    WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p')
    ORDER BY relname
  LOOP
    EXECUTE format('LOCK TABLE public.%I IN SHARE ROW EXCLUSIVE MODE', entry.relname);
  END LOOP;

  SELECT array_agg(m.id), array_agg(m.slug) INTO ids, slugs
  FROM public.movements m JOIN public.movement_instructions i ON i.movement_id = m.id
  WHERE m.user_id IS NULL AND i.source = 'seed-0180-new' AND NOT i.reviewed
    AND m.slug IN ('bodyweight-squat', 'split-squat', 'lateral-step-down', 'push-up-knees',
                   'glute-bridge', 'hip-hike', 'side-lying-hip-adduction', 'reverse-clamshell',
                   'bent-knee-calf-raise', 'a-march', 'band-swim-pull');

  IF ids IS NOT NULL THEN
    pattern := '(^|[^a-z0-9-])(' || array_to_string(slugs || ids::text[], '|') || ')([^a-z0-9-]|$)';
    FOR entry IN
      SELECT relname FROM pg_catalog.pg_class
      WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p')
        AND relname <> 'movement_instructions'
      ORDER BY relname
    LOOP
      -- A private movement can share a slug. Its own name is not a reference,
      -- but its metadata may still point to a shared template.
      EXECUTE format(
        'SELECT EXISTS (SELECT 1 FROM public.%I t WHERE
          ($1 <> ''movements'' OR NOT ((to_jsonb(t)->>''id'') = ANY ($3)))
          AND (CASE WHEN $1 = ''movements'' THEN to_jsonb(t) - ''slug'' ELSE to_jsonb(t) END)::text ~ $2)',
        entry.relname
      ) INTO referenced USING entry.relname, pattern, ids::text[];
      IF referenced THEN
        RAISE EXCEPTION USING ERRCODE = '55000',
          MESSAGE = 'Refusing 0180 rollback: a new movement is referenced. Repair forward.';
      END IF;
    END LOOP;
    DELETE FROM public.movements WHERE user_id IS NULL AND id = ANY (ids);
  END IF;

  DELETE FROM public.movement_instructions i USING public.movements m
  WHERE i.movement_id = m.id AND m.user_id IS NULL
    AND i.source = 'seed-0180-howto' AND NOT i.reviewed;
END $$;
COMMIT;
