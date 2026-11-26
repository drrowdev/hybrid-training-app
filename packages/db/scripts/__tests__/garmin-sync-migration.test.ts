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

describe("ADR 0090 amended: the Garmin daily health store is dropped (no database)", () => {
  const drop = read("../../drizzle/0173_drop_garmin_daily_health.sql");
  const back = read("../../rollbacks/0173_drop_garmin_daily_health.down.sql");
  const statements = drop.split("\n").filter((line) => !line.trimStart().startsWith("--")).join("\n").split(";").map((statement) => statement.trim()).filter(Boolean);

  it("drops the health table and the column that tracked it, and nothing else", () => {
    expect(statements).toEqual([
      "DROP TABLE IF EXISTS public.garmin_daily_health",
      "ALTER TABLE public.garmin_sync_state DROP COLUMN IF EXISTS last_health_day",
    ]);
    expect(statements.join(";")).not.toMatch(/garmin_activities|TRUNCATE|DELETE FROM|CREATE /);
  });

  it("is journalled as the next migration", () => {
    const journal = JSON.parse(read("../../drizzle/meta/_journal.json")) as { entries: { idx: number; tag: string }[] };
    expect(journal.entries.find((entry) => entry.idx === 173)).toMatchObject({ tag: "0173_drop_garmin_daily_health" });
  });

  it("rolls back to the same table, constraints, RLS and grants 0172 made, empty, and adds back only the column", () => {
    expect(back).toContain("CREATE TABLE IF NOT EXISTS public.garmin_daily_health");
    expect(back).toContain("PRIMARY KEY (user_id, day)");
    expect(back).toContain("pg_column_size(summary) <= 16384");
    expect(back).toContain("ALTER TABLE public.garmin_daily_health ENABLE ROW LEVEL SECURITY;");
    expect(back).toContain("REVOKE ALL ON public.garmin_daily_health FROM PUBLIC, anon, authenticated;");
    expect(back).toContain("GRANT SELECT, DELETE ON public.garmin_daily_health TO authenticated;");
    expect(back).not.toMatch(/GRANT [^;]*(INSERT|UPDATE)/);
    expect([...back.matchAll(/CREATE POLICY (\w+)\s+ON public\.garmin_daily_health FOR (\w+) USING \(user_id = auth\.uid\(\)\)/g)].map((match) => match[2]).sort()).toEqual(["DELETE", "SELECT"]);
    expect(back).toContain("ALTER TABLE public.garmin_sync_state ADD COLUMN IF NOT EXISTS last_health_day date;");
    expect(back).not.toMatch(/INSERT INTO/);
  });

  it("leaves the schema in TypeScript without the table or the column", () => {
    const schema = read("../../src/schema/garmin.ts");
    expect(schema).not.toMatch(/garmin_daily_health|garminDailyHealth|last_health_day|lastHealthDay/);
  });
});

describe("0174: recovery figures are stripped from stored activities (no database)", () => {
  const strip = read("../../drizzle/0174_strip_garmin_recovery_from_activities.sql");
  const undo = read("../../rollbacks/0174_strip_garmin_recovery_from_activities.down.sql");
  const sql = strip.split("\n").filter((line) => !line.trimStart().startsWith("--")).join("\n");
  const pattern = new RegExp(/!~\* '([^']+)'/.exec(sql)![1]!, "i");

  it("is one UPDATE of garmin_activities.summary: no row, table or other column is touched", () => {
    expect(sql.split(";").map((statement) => statement.trim()).filter(Boolean)).toHaveLength(1);
    expect(sql).toMatch(/^\s*UPDATE public\.garmin_activities\s+SET summary = /);
    expect(sql).not.toMatch(/DELETE|DROP|TRUNCATE|ALTER|INSERT|GRANT/);
    expect(sql.match(/~\* '([^']+)'/g)).toHaveLength(2);
    expect(sql.match(/~\* '([^']+)'/g)![0]).toBe(sql.match(/~\* '([^']+)'/g)![1]!.replace("!~*", "~*"));
  });

  it("removes the recovery and health figures Garmin stored and keeps the training ones", () => {
    for (const key of ["differenceBodyBattery", "avgRespirationRate", "maxRespirationRate", "minRespirationRate", "bmrCalories", "waterEstimated", "beginPotentialStamina", "restingHeartRate", "avgOvernightHrv", "sleepScore", "hydration"]) {
      expect(pattern.test(key), key).toBe(true);
    }
    for (const key of ["trainingStressScore", "activityTrainingLoad", "aerobicTrainingEffect", "anaerobicTrainingEffect", "averageHR", "minHR", "normPower", "directWorkoutRpe", "totalSets", "hrTimeInZone_1", "laps"]) {
      expect(pattern.test(key), key).toBe(false);
    }
  });

  it("is journalled as the next migration and rolls back as a no-op", () => {
    const journal = JSON.parse(read("../../drizzle/meta/_journal.json")) as { entries: { idx: number; tag: string }[] };
    expect(journal.entries.find((entry) => entry.idx === 174)).toMatchObject({ tag: "0174_strip_garmin_recovery_from_activities" });
    expect(undo.split("\n").filter((line) => line.trim() && !line.startsWith("--")).map((line) => line.trim())).toEqual([
      "BEGIN;", "SET LOCAL lock_timeout = '5s';", "SET LOCAL statement_timeout = '30s';", "COMMIT;",
    ]);
  });
});