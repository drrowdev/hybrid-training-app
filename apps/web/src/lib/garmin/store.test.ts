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
