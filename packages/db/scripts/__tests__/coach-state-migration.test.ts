import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COACH_RUN_KINDS, COACH_RUN_STATUSES } from "../../src/schema/coach";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const up = read("../../drizzle/0175_coach_state.sql");
const down = read("../../rollbacks/0175_coach_state.down.sql");
const policies = (table: string) =>
  [...up.matchAll(new RegExp(`CREATE POLICY (\\w+)\\s+ON public\\.${table} FOR (\\w+)([^;]*);`, "g"))]
    .map((match) => ({ name: match[1], command: match[2], rule: match[3] }));

describe("ADR 0096: the coach's state and runs (no database)", () => {
  it.each(["coach_state", "coach_runs"])("%s is user-owned, RLS-enabled and closed to anon", (table) => {
    expect(up).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table} \\([^;]*user_id\\s+uuid [^,]*REFERENCES auth\\.users\\(id\\) ON DELETE CASCADE`));
    expect(up).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
    expect(up).toContain(`REVOKE ALL ON public.${table} FROM PUBLIC, anon, authenticated;`);
    expect(up).not.toMatch(new RegExp(`GRANT [^;]*ON public\\.${table} TO (anon|PUBLIC)`));
    for (const policy of policies(table)) expect(policy.rule, policy.name).toMatch(/user_id = auth\.uid\(\)/);
  });

  it("is written by the server alone: the athlete can read and erase their own rows and nothing else", () => {
    for (const table of ["coach_state", "coach_runs"]) {
      expect(policies(table).map((policy) => policy.command).sort()).toEqual(["DELETE", "SELECT"]);
      expect(up).toContain(`GRANT SELECT, DELETE ON public.${table} TO authenticated;`);
    }
    expect(up).not.toMatch(/GRANT [^;]*(INSERT|UPDATE)[^;]* TO authenticated/);
  });

  it("limits what a run can hold and says when it is running, done or failed, one note a day", () => {
    for (const kind of COACH_RUN_KINDS) expect(up).toContain(`'${kind}'`);
    for (const status of COACH_RUN_STATUSES) expect(up).toContain(`'${status}'`);
    expect(up).toContain("CHECK ((status = 'running') = (finished_at IS NULL))");
    expect(up).toContain("CHECK ((status = 'done') = (output IS NOT NULL))");
    expect(up).toContain("CHECK (cost_usd >= 0)");
    expect(up).toContain("CHECK (error IS NULL OR length(error) <= 80)");
    expect(up).toContain("ON public.coach_runs (user_id, kind, for_day) WHERE status IN ('running', 'done')");
  });

  it("keeps a finished note and the roadmap it was written with together, and lets only the service role call it", () => {
    expect(up).toContain("CREATE OR REPLACE FUNCTION public.coach_finish_note(");
    expect(up).toContain("SET search_path = pg_catalog, public");
    expect(up).toContain("UPDATE public.coach_state SET roadmap = p_roadmap");
    expect(up).toContain("REVOKE ALL ON FUNCTION public.coach_finish_note(uuid, uuid, jsonb, numeric, jsonb) FROM PUBLIC, anon, authenticated;");
    expect(up).toContain("GRANT EXECUTE ON FUNCTION public.coach_finish_note(uuid, uuid, jsonb, numeric, jsonb) TO service_role;");
    expect(up).not.toMatch(/GRANT EXECUTE[^;]* TO (anon|authenticated|PUBLIC)/);
  });

  it("is journalled as the next migration", () => {
    const journal = JSON.parse(read("../../drizzle/meta/_journal.json")) as { entries: { idx: number; tag: string }[] };
    expect(journal.entries.find((entry) => entry.idx === 175)).toMatchObject({ idx: 175, tag: "0175_coach_state" });
  });

  it("rolls back only while the tables are empty, because dropping them would erase the athlete's intake, roadmap and notes", () => {
    expect(down).toContain("IF EXISTS (SELECT 1 FROM public.coach_state) OR EXISTS (SELECT 1 FROM public.coach_runs) THEN");
    expect(down).toContain("RAISE EXCEPTION");
    expect(down).toContain("DROP FUNCTION IF EXISTS public.coach_finish_note(uuid, uuid, jsonb, numeric, jsonb);");
    expect(down).toContain("DROP TABLE IF EXISTS public.coach_runs;");
    expect(down).toContain("DROP TABLE IF EXISTS public.coach_state;");
    expect(down.indexOf("RAISE EXCEPTION")).toBeLessThan(down.indexOf("DROP TABLE"));
  });
});
