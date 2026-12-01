-- Manual, unused-only rollback. Run in a maintenance window: locks prevent
-- new UUID/slug references appearing between the check and catalog deletion.
-- Check all public tables, including JSON prescriptions and historical snapshots,
-- not just movement_id FKs (some references cascade or have no FK).
-- Refusal means repair forward; never remove history to make this down succeed.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '300s';
DO $$
DECLARE
  slugs text[] := ARRAY[
      'bar-muscle-up',
      'lu-raise',
      'ghd-half-moon-rotation',
      'reverse-curl-db'
  ];
  ids uuid[];
  pattern text;
  entry record;
  referenced boolean;
BEGIN
  FOR entry IN
    SELECT c.relname
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
    ORDER BY c.relname
  LOOP
    EXECUTE format('LOCK TABLE public.%I IN SHARE ROW EXCLUSIVE MODE', entry.relname);
  END LOOP;

  SELECT coalesce(array_agg(id), '{}') INTO ids FROM public.movements
  WHERE user_id IS NULL AND slug = ANY (slugs);
  IF cardinality(ids) = 0 THEN RETURN; END IF;

  SELECT '(^|[^a-z0-9-])(' || string_agg(v, '|') || ')([^a-z0-9-]|$)' INTO pattern
  FROM (
    SELECT unnest(slugs) AS v
    UNION ALL
    SELECT unnest(ids)::text
  ) tokens;

  FOR entry IN
    SELECT c.relname
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
      AND c.relname <> 'movement_instructions'
    ORDER BY c.relname
  LOOP
    EXECUTE format(
      'SELECT EXISTS (SELECT 1 FROM public.%I t WHERE
        ($1 <> ''movements'' OR NOT ((to_jsonb(t)->>''id'') = ANY ($3)))
        AND to_jsonb(t)::text ~ $2)',
      entry.relname
    ) INTO referenced USING entry.relname, pattern, ids::text[];
    IF referenced THEN
      RAISE EXCEPTION USING ERRCODE = '55000',
        MESSAGE = 'Refusing 0176 rollback: a movement added by this migration is referenced. Repair forward.';
    END IF;
  END LOOP;

  DELETE FROM public.movement_instructions WHERE movement_id = ANY (ids);
  DELETE FROM public.movements WHERE id = ANY (ids) AND user_id IS NULL;
END $$;
COMMIT;
