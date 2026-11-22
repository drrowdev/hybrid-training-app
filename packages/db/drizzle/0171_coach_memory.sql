-- 0171_coach_memory.sql
--
-- ADR 0088 — storage for the AI coach's memory and reviewed proposals. Two tables, no
-- functions the app calls. Nothing reads or writes them yet.
--
-- coach_memory is an append-only ledger of what the athlete said, what the app recorded and what
-- the coach proposed. Who may write which kind is enforced here, so a coach guess can never be
-- stored as something the athlete said, and nothing outside the athlete can create a grant.
--
-- coach_proposals records each proposal once by digest, so an approval is bound to exactly one
-- proposal and a retry finds the same row.
--
-- RLS: a user sees and touches only their own rows; authenticated role only, never anon.

-- ── coach_memory ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.coach_memory (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind         text NOT NULL,
  topic        text NOT NULL,
  source       text NOT NULL,
  recorded_at  timestamptz NOT NULL DEFAULT now(),
  valid_from   date,
  valid_until  date,
  standing     boolean NOT NULL DEFAULT false,
  supersedes   uuid,
  data         jsonb NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT coach_memory_kind_chk
    CHECK (kind IN ('statement', 'observation', 'hypothesis', 'proposal', 'decision', 'action')),
  CONSTRAINT coach_memory_source_chk CHECK (source IN ('athlete', 'app', 'coach')),
  -- Each kind has exactly one legitimate author.
  CONSTRAINT coach_memory_kind_source_chk CHECK (
    (kind IN ('statement', 'decision') AND source = 'athlete') OR
    (kind IN ('observation', 'action') AND source = 'app') OR
    (kind IN ('hypothesis', 'proposal') AND source = 'coach')),
  -- Permissions are the athlete's alone to give.
  CONSTRAINT coach_memory_authority_chk CHECK (topic <> 'authority' OR source = 'athlete'),
  CONSTRAINT coach_memory_topic_chk CHECK (length(topic) BETWEEN 1 AND 80),
  CONSTRAINT coach_memory_window_chk
    CHECK (valid_from IS NULL OR valid_until IS NULL OR valid_until >= valid_from),
  CONSTRAINT coach_memory_standing_chk CHECK (NOT (standing AND valid_until IS NOT NULL)),
  CONSTRAINT coach_memory_data_chk
    CHECK (jsonb_typeof(data) = 'object' AND pg_column_size(data) <= 16384),
  -- A correction replaces an earlier entry of the same owner and topic.
  CONSTRAINT coach_memory_owner_id_topic_unq UNIQUE (user_id, id, topic),
  CONSTRAINT coach_memory_supersedes_fk FOREIGN KEY (user_id, supersedes, topic)
    REFERENCES public.coach_memory (user_id, id, topic) ON DELETE SET NULL (supersedes)
);

CREATE INDEX IF NOT EXISTS coach_memory_user_topic_idx
  ON public.coach_memory (user_id, topic, recorded_at);

-- Entries are never edited. The only change allowed is the correction pointer being cleared when
-- the entry it points at is erased, which the foreign key above performs as an update.
CREATE OR REPLACE FUNCTION public.coach_memory_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.supersedes IS NOT NULL
     OR (to_jsonb(NEW) - 'supersedes') IS DISTINCT FROM (to_jsonb(OLD) - 'supersedes') THEN
    RAISE EXCEPTION 'Coach memory entries cannot be edited.' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS coach_memory_guard ON public.coach_memory;
CREATE TRIGGER coach_memory_guard
  BEFORE UPDATE ON public.coach_memory
  FOR EACH ROW EXECUTE FUNCTION public.coach_memory_guard();

ALTER TABLE public.coach_memory ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS coach_memory_select_self ON public.coach_memory;
CREATE POLICY coach_memory_select_self
  ON public.coach_memory FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS coach_memory_insert_self ON public.coach_memory;
CREATE POLICY coach_memory_insert_self
  ON public.coach_memory FOR INSERT WITH CHECK (user_id = auth.uid());

-- Erasure is the athlete's right; there is deliberately no update policy.
DROP POLICY IF EXISTS coach_memory_delete_self ON public.coach_memory;
CREATE POLICY coach_memory_delete_self
  ON public.coach_memory FOR DELETE USING (user_id = auth.uid());

REVOKE ALL ON public.coach_memory FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.coach_memory TO authenticated;

-- ── coach_proposals ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.coach_proposals (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  digest      text NOT NULL,
  basis       text NOT NULL,
  status      text NOT NULL DEFAULT 'pending',
  items       jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  decided_at  timestamptz,
  CONSTRAINT coach_proposals_digest_chk CHECK (digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT coach_proposals_basis_chk CHECK (length(basis) BETWEEN 1 AND 128),
  CONSTRAINT coach_proposals_status_chk
    CHECK (status IN ('pending', 'approved', 'rejected', 'stale', 'superseded')),
  CONSTRAINT coach_proposals_decided_chk CHECK ((status = 'pending') = (decided_at IS NULL)),
  CONSTRAINT coach_proposals_items_chk
    CHECK (jsonb_typeof(items) = 'array' AND pg_column_size(items) <= 65536),
  -- One row per proposal: a retry of the same approval finds it.
  CONSTRAINT coach_proposals_digest_unq UNIQUE (user_id, digest)
);

CREATE INDEX IF NOT EXISTS coach_proposals_user_created_idx
  ON public.coach_proposals (user_id, created_at);

-- A proposal is decided once. Its content never changes, and a decided one is final.
CREATE OR REPLACE FUNCTION public.coach_proposals_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'A decided proposal cannot change.' USING ERRCODE = '55000';
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'decided_at') IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'decided_at') THEN
    RAISE EXCEPTION 'A proposal''s content cannot change.' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS coach_proposals_guard ON public.coach_proposals;
CREATE TRIGGER coach_proposals_guard
  BEFORE UPDATE ON public.coach_proposals
  FOR EACH ROW EXECUTE FUNCTION public.coach_proposals_guard();

ALTER TABLE public.coach_proposals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS coach_proposals_select_self ON public.coach_proposals;
CREATE POLICY coach_proposals_select_self
  ON public.coach_proposals FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS coach_proposals_insert_self ON public.coach_proposals;
CREATE POLICY coach_proposals_insert_self
  ON public.coach_proposals FOR INSERT WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS coach_proposals_update_self ON public.coach_proposals;
CREATE POLICY coach_proposals_update_self
  ON public.coach_proposals FOR UPDATE
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS coach_proposals_delete_self ON public.coach_proposals;
CREATE POLICY coach_proposals_delete_self
  ON public.coach_proposals FOR DELETE USING (user_id = auth.uid());

REVOKE ALL ON public.coach_proposals FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.coach_proposals TO authenticated;
