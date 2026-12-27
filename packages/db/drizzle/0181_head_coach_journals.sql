-- ADR 0126. Shadow planning cannot change the training calendar or legacy roadmap.
CREATE TABLE public.head_coach_journals (
  user_id uuid PRIMARY KEY REFERENCES public.coach_state(user_id) ON DELETE CASCADE,
  version uuid NOT NULL DEFAULT gen_random_uuid(),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object')
);

ALTER TABLE public.head_coach_journals ENABLE ROW LEVEL SECURITY;
CREATE POLICY head_coach_journals_select_self ON public.head_coach_journals
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
REVOKE ALL ON public.head_coach_journals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.head_coach_journals TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.head_coach_journals TO service_role;
