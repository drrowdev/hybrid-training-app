import { describe, expect, it } from "vitest";
import { garminStore } from "./store";

type Admin = Parameters<typeof garminStore>[0];

function adminReading(result: { data: Record<string, unknown> | null; error: { code?: string } | null }) {
  const asked: { table?: string; columns?: string; by?: [string, unknown] } = {};
  const admin = {
    from: (table: string) => {
      asked.table = table;
      return { select: (columns: string) => { asked.columns = columns; return { eq: (column: string, value: unknown) => { asked.by = [column, value]; return { maybeSingle: async () => result }; } }; } };
    },
  } as unknown as Admin;
  return { admin, asked };
}

describe("what the store says of the last sync", () => {
  it("reads the newest runs and rides since a day whose workout has not been asked for, as rows the sync can read again", async () => {
    const asked: Array<[string, ...unknown[]]> = [];
    const chain: Record<string, unknown> = {};
    for (const name of ["select", "eq", "gte", "or", "is", "order", "limit"]) chain[name] = (...args: unknown[]) => { asked.push([name, ...args]); return name === "limit" ? Promise.resolve({ error: null, data: [{ garmin_activity_id: 25142608674, started_at: "2026-12-09T10:49:00+00:00", sport: "running", duration_s: 3115, distance_m: 8751.8, summary: { averageHR: 147 } }, { garmin_activity_id: 2, started_at: "2026-12-08T10:00:00Z", sport: "cycling", duration_s: null, distance_m: null, summary: null }] }) : chain; };
    const admin = { from: (table: string) => { asked.push(["from", table]); return chain; } } as unknown as Admin;
    expect(await garminStore(admin, "user-1").unreadWorkouts!("2026-10-17", 12)).toEqual([
      { garminActivityId: 25142608674, startedAt: "2026-12-09T10:49:00.000Z", sport: "running", durationS: 3115, distanceM: 8751.8, summary: { averageHR: 147 } },
      { garminActivityId: 2, startedAt: "2026-12-08T10:00:00.000Z", sport: "cycling", durationS: null, distanceM: null, summary: {} },
    ]);
    expect(asked).toContainEqual(["from", "garmin_activities"]);
    expect(asked).toContainEqual(["eq", "user_id", "user-1"]);
    expect(asked).toContainEqual(["gte", "started_at", "2026-10-17T00:00:00Z"]);
    expect(asked).toContainEqual(["is", "summary->workoutRead", null]);
    expect(asked).toContainEqual(["order", "started_at", { ascending: false }]);
    expect(asked).toContainEqual(["limit", 12]);
    expect(String(asked.find(([name]) => name === "or")![1])).toMatch(/run.*cycl.*bik.*ride/);
  });

  it("fails with the database's code and nothing of the rows when the activities cannot be read", async () => {
    const chain: Record<string, unknown> = {};
    for (const name of ["select", "eq", "gte", "or", "is", "order"]) chain[name] = () => chain;
    chain["limit"] = async () => ({ data: null, error: { code: "42501" } });
    await expect(garminStore({ from: () => chain } as unknown as Admin, "u").unreadWorkouts!("2026-10-17", 12)).rejects.toThrow(/garmin_activities.*42501/);
  });

  it("is when the newest activity began, when the last run ended and how it ended, read for the athlete", async () => {
    const { admin, asked } = adminReading({ data: { last_activity_at: "2026-12-05T10:30:00Z", last_run_at: "2026-12-05T17:00:00Z", last_status: "rate_limited" }, error: null });
    expect(await garminStore(admin, "user-1").state()).toEqual({ lastActivityAt: "2026-12-05T10:30:00Z", lastRunAt: "2026-12-05T17:00:00Z", lastStatus: "rate_limited" });
    expect(asked).toEqual({ table: "garmin_sync_state", columns: "last_activity_at, last_run_at, last_status", by: ["user_id", "user-1"] });
  });

  it("is nothing known of a run that has none, and nothing when there is no state", async () => {
    expect(await garminStore(adminReading({ data: { last_activity_at: null, last_run_at: null, last_status: null }, error: null }).admin, "u").state()).toEqual({ lastActivityAt: null, lastRunAt: null, lastStatus: null });
    expect(await garminStore(adminReading({ data: null, error: null }).admin, "u").state()).toBeNull();
  });

  it("fails with the database's code and nothing of the row when it cannot be read", async () => {
    await expect(garminStore(adminReading({ data: null, error: { code: "42501" } }).admin, "u").state()).rejects.toThrow(/garmin_sync_state.*42501/);
  });
});
