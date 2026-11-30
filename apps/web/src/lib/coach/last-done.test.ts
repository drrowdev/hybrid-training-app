import { describe, expect, it } from "vitest";
import { LAST_DONE_IN_BRIEF, lastDoneFor, lastDoneFromExport, lastDoneOf, type LastDoneMap } from "./last-done";
import { seedCatalog } from "./seed-catalog";

const ASOF = "2027-01-17";
const at = (day: string, hour = 10) => `${day}T${String(hour).padStart(2, "0")}:00:00Z`;
const session = (id: string, day: string, over: Record<string, unknown> = {}) => ({ id, performed_at: at(day), completed_at: at(day, 11), deleted_at: null, ...over });
const set = (sessionId: string, slug: string, kg: number | string | null, reps: number | string | null, over: Record<string, unknown> = {}) =>
  ({ session_id: sessionId, movement: { slug }, weight_kg: kg, reps, set_kind: "main", skipped: false, ...over });
const sets = (sessionId: string, slug: string, kg: number, reps: number[], over: Record<string, unknown> = {}) => reps.map((count) => set(sessionId, slug, kg, count, over));
const exportOf = (sessions: unknown[], setLogs: unknown[], profile: Record<string, unknown> = {}) => ({ exported_at: at(ASOF, 18), profile, sessions, set_logs: setLogs });

describe("what the athlete last did of a movement", () => {
  it("is the latest session's working sets at its heaviest weight, on its day, with the heaviest set of the whole window", () => {
    const done = lastDoneFromExport(exportOf(
      [session("a", "2027-01-04"), session("b", "2027-01-11")],
      [...sets("a", "bench-press-flat", 82.5, [5, 5, 5]), ...sets("b", "bench-press-flat", 70, [8]), ...sets("b", "bench-press-flat", 77.5, [5, 5, 4])],
    ), ASOF);
    expect(done).toEqual({ "bench-press-flat": { on: "2027-01-11", sets: 3, reps: 5, topKg: 77.5, heaviestKg: 82.5 } });
  });

  it("leaves out warm-up sets, skipped sets, sets with no weight, and sessions that were deleted or never finished, and counts every other kind of set", () => {
    const done = lastDoneFromExport(exportOf(
      [session("a", "2027-01-11"), session("gone", "2027-01-12", { deleted_at: at("2027-01-13") }), session("open", "2027-01-13", { completed_at: null })],
      [
        ...sets("a", "bench-press-flat", 60, [5], { set_kind: "back_off" }), ...sets("a", "bench-press-flat", 100, [3], { set_kind: "warmup" }), ...sets("a", "bench-press-flat", 90, [3], { skipped: true }),
        set("a", "pull-up-overhand", 0, 8), set("a", "dip", null, 8), ...sets("a", "face-pull", 25, [15], { set_kind: "accessory" }), ...sets("a", "calf-raise-standing", 40, [12], { set_kind: "tendon" }),
        ...sets("gone", "back-squat-high-bar", 140, [5]), ...sets("open", "back-squat-high-bar", 140, [5]), ...sets("a", "only-warmup", 50, [10], { set_kind: "warmup" }),
      ],
    ), ASOF);
    expect(Object.keys(done).sort()).toEqual(["bench-press-flat", "calf-raise-standing", "face-pull"]);
    expect(done["bench-press-flat"]).toEqual({ on: "2027-01-11", sets: 1, reps: 5, topKg: 60, heaviestKg: 60 });
  });

  it("reads ten weeks to the day given, and no more, and a window of another length when it is asked for", () => {
    const log = exportOf([session("old", "2026-11-07"), session("edge", "2026-11-08"), session("later", "2027-01-18")], [...sets("old", "bench-press-flat", 100, [5]), ...sets("edge", "face-pull", 30, [10]), ...sets("later", "bench-press-flat", 60, [5])]);
    expect(Object.keys(lastDoneFromExport(log, ASOF))).toEqual(["face-pull"]);
    expect(lastDoneFromExport(log, ASOF, { weeks: 2 })).toEqual({});
    expect(Object.keys(lastDoneFromExport(log, ASOF, { weeks: 11 })).sort()).toEqual(["bench-press-flat", "face-pull"]);
  });

  it("is on the athlete's own calendar day, as their profile's time zone has it, and not the day in UTC", () => {
    const log = (profile: Record<string, unknown>) => exportOf([{ ...session("a", "2027-01-10"), performed_at: "2027-01-10T20:30:00Z" }], sets("a", "bench-press-flat", 80, [5]), profile);
    expect(lastDoneFromExport(log({}), ASOF)["bench-press-flat"]!.on).toBe("2027-01-10");
    expect(lastDoneFromExport(log({ timezone: "Pacific/Auckland" }), ASOF)["bench-press-flat"]!.on).toBe("2027-01-11");
  });

  it("reads the added load of a bodyweight set from its own field when it has one, and from the weight when it has not", () => {
    const done = lastDoneFromExport(exportOf([session("a", "2027-01-11"), session("b", "2027-01-04")], [
      ...sets("a", "weighted-pull-up", 0, [4, 4, 4], { external_load_kg: 12.5 }),
      ...sets("b", "weighted-pull-up", 10, [5, 5]),
      ...sets("a", "pull-up-overhand", 0, [8], { external_load_kg: 0 }),
    ]), ASOF);
    expect(done).toEqual({ "weighted-pull-up": { on: "2027-01-11", sets: 3, reps: 4, topKg: 12.5, heaviestKg: 12.5 } });
  });

  it("reads the weights and counts that a database gives as text", () => {
    expect(lastDoneFromExport(exportOf([session("a", "2027-01-11")], [set("a", "face-pull", "32.50", "8"), set("a", "face-pull", "32.50", "8")]), ASOF)).toEqual({ "face-pull": { on: "2027-01-11", sets: 2, reps: 8, topKg: 32.5, heaviestKg: 32.5 } });
  });

  it("counts a set logged by time or distance, which has no reps, and says nothing of reps when none of them has", () => {
    const carry = (distance: number) => set("a", "farmer-carry-db", 24, null, { distance_m: distance });
    const done = lastDoneFromExport(exportOf([session("a", "2027-01-11")], [carry(40), carry(40), set("a", "dead-hang", 10, null, { duration_sec: 30 })]), ASOF);
    expect(done["farmer-carry-db"]).toEqual({ on: "2027-01-11", sets: 2, topKg: 24, heaviestKg: 24 });
    expect(done["dead-hang"]).toMatchObject({ sets: 1, topKg: 10 });
    expect(done["dead-hang"]).not.toHaveProperty("reps");
    // A set with neither reps nor time nor distance records nothing.
    expect(lastDoneFromExport(exportOf([session("a", "2027-01-11")], [set("a", "face-pull", 20, null)]), ASOF)).toEqual({});
  });

  it("takes the lower count when two are as common, and the later session of the day when there are two", () => {
    expect(lastDoneFromExport(exportOf([session("a", "2027-01-11")], sets("a", "face-pull", 30, [10, 8, 10, 8])), ASOF)["face-pull"]!.reps).toBe(8);
    const two = exportOf([session("am", "2027-01-11", { performed_at: at("2027-01-11", 7) }), session("pm", "2027-01-11", { performed_at: at("2027-01-11", 18) })], [...sets("am", "face-pull", 20, [10]), ...sets("pm", "face-pull", 25, [12])]);
    expect(lastDoneFromExport(two, ASOF)["face-pull"]).toEqual({ on: "2027-01-11", sets: 1, reps: 12, topKg: 25, heaviestKg: 25 });
  });

  it("is nothing for an export with no sets, or one that is not what was asked for", () => {
    expect(lastDoneFromExport(exportOf([], []), ASOF)).toEqual({});
    expect(lastDoneFromExport({ sessions: "x", set_logs: [null, 4, { movement: 3 }] }, ASOF)).toEqual({});
  });
});

describe("which of what they last did is given, and kept", () => {
  const entry = (on: string): LastDoneMap[string] => ({ on, sets: 3, reps: 5, topKg: 50, heaviestKg: 60 });
  const done: LastDoneMap = { a: entry("2027-01-05"), b: entry("2027-01-11"), c: entry("2027-01-11"), d: entry("2027-01-02") };

  it("is the movements asked for, the most recently done first and by name when on one day, at most as many as the cap", () => {
    expect(Object.keys(lastDoneFor(done, ["a", "b", "c", "d", "z"]))).toEqual(["b", "c", "a", "d"]);
    expect(Object.keys(lastDoneFor(done, ["d", "a"]))).toEqual(["a", "d"]);
    expect(Object.keys(lastDoneFor(done, ["a", "b", "c", "d"], 2))).toEqual(["b", "c"]);
    expect(LAST_DONE_IN_BRIEF).toBe(40);
  });

  it("is read back from what was kept, without an entry that is not one, and with a slug of the catalog whatever it is", () => {
    const kept = lastDoneOf({
      ...done, bad: { on: "soon", sets: 3, topKg: 50, heaviestKg: 60 }, none: { on: "2027-01-05", sets: 0, topKg: 50, heaviestKg: 60 }, light: { on: "2027-01-05", sets: 3, topKg: 50, heaviestKg: 40 },
      fraction: { on: "2027-01-05", sets: 3, reps: 2.5, topKg: 50, heaviestKg: 60 }, text: "x", "bad slug!": entry("2027-01-05"), noreps: { on: "2027-01-05", sets: 1, topKg: 20, heaviestKg: 20 },
    });
    expect(Object.keys(kept).sort()).toEqual(["a", "b", "c", "d", "noreps"]);
    expect(kept["noreps"]).not.toHaveProperty("reps");
    expect(lastDoneOf(null)).toEqual({});
    expect(lastDoneOf([entry("2027-01-05")])).toEqual({});
    const catalog = seedCatalog();
    expect(Object.keys(lastDoneOf(Object.fromEntries(catalog.map((movement) => [movement.slug, entry("2027-01-05")]))))).toHaveLength(catalog.length);
  });
});
