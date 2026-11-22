import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COACH_KIND_SOURCE, COACH_MEMORY_KINDS, COACH_PROPOSAL_STATUSES } from "../../src/schema/coach";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const up = read("../../drizzle/0171_coach_memory.sql");
const down = read("../../rollbacks/0171_coach_memory.down.sql");
const policies = (table: string) =>
  [...up.matchAll(new RegExp(`CREATE POLICY (\\w+)\\s+ON public\\.${table} FOR (\\w+)([^;]*);`, "g"))]
    .map((match) => ({ name: match[1], command: match[2], rule: match[3] }));

describe("ADR 0088: coach storage (no database)", () => {
  it.each(["coach_memory", "coach_proposals"])("%s is user-owned, RLS-enabled and closed to anon", (table) => {
    expect(up).toContain(`user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`);
    expect(up).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
    expect(up).toContain(`REVOKE ALL ON public.${table} FROM PUBLIC, anon, authenticated;`);
    expect(up).not.toMatch(new RegExp(`GRANT [^;]*ON public\\.${table} TO (anon|PUBLIC)`));
    for (const policy of policies(table)) {
      expect(policy.rule, policy.name).toMatch(/user_id = auth\.uid\(\)/);
    }
  });

  it("keeps the memory ledger append-only: no update policy and no update grant", () => {
    expect(policies("coach_memory").map((policy) => policy.command).sort()).toEqual(["DELETE", "INSERT", "SELECT"]);
    expect(up).toContain("GRANT SELECT, INSERT, DELETE ON public.coach_memory TO authenticated;");
    expect(up).toContain("CREATE TRIGGER coach_memory_guard");
  });

  it("lets a proposal be decided once through its own guard", () => {
    expect(up).toContain("GRANT SELECT, INSERT, UPDATE, DELETE ON public.coach_proposals TO authenticated;");
    expect(up).toContain("IF OLD.status <> 'pending' THEN");
    expect(up).toContain("CHECK ((status = 'pending') = (decided_at IS NULL))");
    expect(up).toContain("CONSTRAINT coach_proposals_digest_unq UNIQUE (user_id, digest)");
  });

  it("DC-K4 gives every kind one author and reserves permissions for the athlete, matching the TypeScript table", () => {
    for (const kind of COACH_MEMORY_KINDS) expect(up).toContain(`'${kind}'`);
    for (const status of COACH_PROPOSAL_STATUSES) expect(up).toContain(`'${status}'`);
    for (const [source, kinds] of [["athlete", ["statement", "decision"]], ["app", ["observation", "action"]], ["coach", ["hypothesis", "proposal"]]] as const) {
      expect(up).toContain(`(kind IN (${kinds.map((kind) => `'${kind}'`).join(", ")}) AND source = '${source}')`);
      for (const kind of kinds) expect(COACH_KIND_SOURCE[kind]).toBe(source);
    }
    expect(up).toContain("CHECK (topic <> 'authority' OR source = 'athlete')");
  });

  it("ties a correction to the same owner and topic, and clears it, not the row, when the original is erased", () => {
    expect(up).toContain("FOREIGN KEY (user_id, supersedes, topic)");
    expect(up).toContain("REFERENCES public.coach_memory (user_id, id, topic) ON DELETE SET NULL (supersedes)");
  });

  it("is purely additive: it creates only the coach tables and their two guards", () => {
    expect(up).not.toMatch(/ALTER TABLE public\.(?!coach_)/);
    expect(up).not.toMatch(/DROP TABLE|TRUNCATE|DELETE FROM/);
    expect([...up.matchAll(/CREATE TABLE IF NOT EXISTS public\.(\w+)/g)].map((match) => match[1])).toEqual(["coach_memory", "coach_proposals"]);
  });

  it("rolls back only the coach objects and refuses while either table holds rows", () => {
    expect(down).toContain("USING ERRCODE = '55000'");
    expect(down.match(/EXISTS \(SELECT 1 FROM public\.coach_(memory|proposals)\)/g)).toHaveLength(2);
    expect(down.indexOf("RAISE EXCEPTION")).toBeLessThan(down.indexOf("DROP TABLE"));
    expect([...down.matchAll(/DROP (?:TABLE|FUNCTION) IF EXISTS public\.(\w+)/g)].map((match) => match[1]))
      .toEqual(["coach_proposals", "coach_memory", "coach_proposals_guard", "coach_memory_guard"]);
  });
});
