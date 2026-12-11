import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const mock = vi.hoisted(() => ({
  user: { id: "owner" } as { id: string } | null,
  activity: { data: null, error: null } as { data: unknown; error: unknown },
  profile: { data: { timezone: "Europe/Helsinki", time_format: null, date_format: null, units: "metric" } } as { data: unknown },
  tables: [] as { table: string; filters: [string, unknown][] }[],
  rules: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (path: string) => { throw new Error(`REDIRECT ${path}`); },
}));
vi.mock("@/lib/supabase/server", () => ({
  getAuthUser: async () => ({ data: { user: mock.user } }),
  createClient: async () => ({
    from: (table: string) => {
      const call = { table, filters: [] as [string, unknown][] };
      mock.tables.push(call);
      const chain = { select: () => chain, eq: (column: string, value: unknown) => { call.filters.push([column, value]); return chain; }, maybeSingle: async () => (table === "profiles" ? mock.profile : mock.activity) };
      return chain;
    },
  }),
}));
vi.mock("@/lib/today/week-watch", async (original) => ({ ...(await original<typeof import("@/lib/today/week-watch")>()), athleteWatchRules: () => mock.rules }));

import ActivityPage from "./page";

const stored = {
  garmin_activity_id: 12345678901, started_at: "2026-12-11T14:05:00Z", sport: "running", duration_s: 2482, distance_m: 6664.1,
  summary: { averageHR: 152, hrTimeInZone_1: 600, hrTimeInZone_3: 1800, laps: [{ lapIndex: 1, duration: 300 }, { lapIndex: 2, duration: 310 }] },
};
const open = async (id: string) => renderToStaticMarkup(await ActivityPage({ params: Promise.resolve({ id }) }));

beforeEach(() => {
  mock.user = { id: "owner" };
  mock.activity = { data: stored, error: null };
  mock.profile = { data: { timezone: "Europe/Helsinki", time_format: null, date_format: null, units: "metric" } };
  mock.tables = [];
  mock.rules.mockReset();
  mock.rules.mockResolvedValue([]);
});

describe("a watch workout's page", () => {
  it("shows what is stored of it, in the athlete's zone, for the signed-in athlete only", async () => {
    const html = await open("12345678901");
    expect(html).toContain(">Run</h1>");
    expect(html).toContain("Fri 11 Dec · 16:05");
    expect(html).toContain(">152 bpm<");
    expect(html).toContain('data-testid="activity-zones"');
    expect(html).toContain('data-testid="activity-laps"');
    expect(html).toContain('href="/app"');
    expect(mock.tables.find((call) => call.table === "garmin_activities")!.filters).toEqual([["user_id", "owner"], ["garmin_activity_id", "12345678901"]]);
    expect(mock.tables.map((call) => call.table).sort()).toEqual(["garmin_activities", "profiles"]);
  });

  it("is a page not found for anything but an activity number, without asking the database", async () => {
    for (const id of ["abc", "12ab", "-1", "0", "012", "1.5", "", "12345678901234567890", "1e5"]) {
      await expect(open(id)).rejects.toThrow("NOT_FOUND");
    }
    expect(mock.tables).toEqual([]);
  });

  it("is not found when the athlete has no such activity, which is how another athlete's is seen", async () => {
    mock.activity = { data: null, error: null };
    await expect(open("12345678901")).rejects.toThrow("NOT_FOUND");
  });

  it("sends a signed-out visitor to sign in, and reads nothing", async () => {
    mock.user = null;
    await expect(open("12345678901")).rejects.toThrow("REDIRECT /login");
    expect(mock.tables).toEqual([]);
  });

  it("fails, and is not 'not found', when the database cannot be read", async () => {
    mock.activity = { data: null, error: { message: "down" } };
    await expect(open("12345678901")).rejects.toThrow("Couldn't load the workout");
  });

  it("names a class as its row in the week does, from what the athlete said of their sports, and by its sport when that cannot be read", async () => {
    mock.activity = { data: { ...stored, sport: "indoor_cardio", started_at: "2026-12-09T15:30:00Z" }, error: null };
    mock.rules.mockResolvedValue([{ sport: "indoor_cardio", otherwise: "hyrox", classes: [{ name: "gymnastics", weekday: "Wed", from: "17:00", to: "23:00" }] }]);
    expect(await open("12345678901")).toContain(">Gymnastics</h1>");
    mock.rules.mockRejectedValue(new Error("down"));
    expect(await open("12345678901")).toContain(">Cardio</h1>");
  });

  it("uses UTC and the formats the zone implies when the athlete has no profile row", async () => {
    mock.profile = { data: null };
    expect(await open("12345678901")).toContain("Fri 11 Dec · 14:05");
  });
});
