-- ADR 0096. One outstanding review, with a new delivery id for each stage.
CREATE TABLE public.coach_reviews (
  user_id uuid PRIMARY KEY REFERENCES public.coach_state(user_id) ON DELETE CASCADE,
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  status text NOT NULL CHECK (status IN ('queued', 'running', 'paused', 'failed')),
  checkpoint jsonb,
  outcome jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT coach_reviews_checkpoint_chk CHECK (
    (status = 'failed' AND checkpoint IS NULL) OR
    (status <> 'failed' AND checkpoint IS NOT NULL AND jsonb_typeof(checkpoint) = 'object')
  )
);
ALTER TABLE public.coach_reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY coach_reviews_select_self ON public.coach_reviews
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
REVOKE ALL ON public.coach_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT (user_id, id, status, outcome, updated_at) ON public.coach_reviews TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.coach_reviews TO service_role;
