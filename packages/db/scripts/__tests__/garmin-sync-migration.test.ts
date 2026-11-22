import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GARMIN_SYNC_STATUSES } from "../../src/schema/garmin";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const up = read("../../drizzle/0172_garmin_sync.sql");
const down = read("../../rollbacks/0172_garmin_sync.down.sql");
const TABLES = ["garmin_activities", "garmin_daily_health", "garmin_sync_state"];
const policies = (table: string) =>
  [...up.matchAll(new RegExp(`CREATE POLICY (\\w+)\\s+ON public\\.${table} FOR (\\w+)([^;]*);`, "g"))]
    .map((match) => ({ name: match[1], command: match[2], rule: match[3] }));

describe("ADR 0090: Garmin storage (no database)", () => {
  it.each(TABLES)("%s is user-owned, RLS-enabled and closed to anon", (table) => {
    expect(up).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table} \\([^;]*user_id\\s+uuid (NOT NULL REFERENCES auth\\.users\\(id\\) ON DELETE CASCADE|PRIMARY KEY REFERENCES auth\\.users\\(id\\) ON DELETE CASCADE)`));
    expect(up).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
    expect(up).toContain(`REVOKE ALL ON public.${table} FROM PUBLIC, anon, authenticated;`);
    expect(up).not.toMatch(new RegExp(`GRANT [^;]*ON public\\.${table} TO (anon|PUBLIC)`));
    for (const policy of policies(table)) expect(policy.rule, policy.name).toMatch(/user_id = auth\.uid\(\)/);
  });

  it.each(TABLES)("%s lets the athlete read and erase their rows and nothing else", (table) => {
    expect(policies(table).map((policy) => policy.command).sort()).toEqual(["DELETE", "SELECT"]);
    expect(up).toContain(`GRANT SELECT, DELETE ON public.${table} TO authenticated;`);
    expect(up).not.toMatch(new RegExp(`GRANT [^;]*(INSERT|UPDATE)[^;]*ON public\\.${table}`));
  });

  it("keeps one row per Garmin activity and per day, and bounds what a summary may hold", () => {
    expect(up).toContain("CONSTRAINT garmin_activities_owner_activity_unq UNIQUE (user_id, garmin_activity_id)");
    expect(up).toContain("PRIMARY KEY (user_id, day)");
    expect(up).toContain("pg_column_size(summary) <= 65536");
    expect(up).toContain("pg_column_size(summary) <= 16384");
    expect(up.match(/jsonb_typeof\(summary\) = 'object'/g)).toHaveLength(2);
  });

  it("allows only the sync statuses the TypeScript table names", () => {
    for (const status of GARMIN_SYNC_STATUSES) expect(up).toContain(`'${status}'`);
    expect(up.match(/last_status IN \(([^)]*)\)/)?.[1]?.split(",").map((value) => value.trim().replaceAll("'", ""))).toEqual([...GARMIN_SYNC_STATUSES]);
  });

  it("stores no secret, track, file or free text", () => {
    expect(up).not.toMatch(/\b(api_key|token|secret|password|gps|polyline|fit_file|notes|name)\b\s+(text|bytea|jsonb)/i);
  });

  it("is purely additive: it creates only the three tables and no function", () => {
    expect(up).not.toMatch(/ALTER TABLE public\.(?!garmin_)/);
    expect(up).not.toMatch(/DROP TABLE|TRUNCATE|DELETE FROM|CREATE (OR REPLACE )?FUNCTION|CREATE TRIGGER/);
    expect([...up.matchAll(/CREATE TABLE IF NOT EXISTS public\.(\w+)/g)].map((match) => match[1])).toEqual(TABLES);
  });

  it("rolls back only the Garmin tables and refuses while any holds rows", () => {
    expect(down).toContain("USING ERRCODE = '55000'");
    expect(down.match(/EXISTS \(SELECT 1 FROM public\.garmin_\w+\)/g)).toHaveLength(3);
    expect(down.indexOf("RAISE EXCEPTION")).toBeLessThan(down.indexOf("DROP TABLE"));
    expect([...down.matchAll(/DROP TABLE IF EXISTS public\.(\w+)/g)].map((match) => match[1])).toEqual([...TABLES].reverse());
  });
});
