import { describe, expect, it } from "vitest";
import { parsePoolCourse } from "@hta/domain";
import { experienceOfSetup, parseSwimProfile, poolMetresOf, sameSwimProfile, swimProfileOfRow, swimSetupDefaults, withSwimFacts, type SwimProfile } from "../swim-profile";
import { readSwimProfile, restoreSwimFacts, writeSwimFacts, type ProfileClient } from "../swim-profile-store";
import { performUpdateSwimProfile, swimFactsChangeOf } from "../swim-profile-update";

const course = (numerator: number, denominator = 1, unit: "m" | "yd" = "m") => {
  const parsed = parsePoolCourse({ lengthNumerator: numerator, lengthDenominator: denominator, unit });
  if (!parsed.ok) throw new Error("bad course");
  return parsed.value;
};
const FULL: SwimProfile = {
  version: 1, pool: { numerator: 25, denominator: 1, unit: "m", on: "2026-12-01" }, strokes: { value: ["freestyle", "backstroke"], on: "2026-12-01" },
  equipment: { value: ["kickboard", "pull_buoy"], on: "2026-12-02" }, experience: { value: "regular", on: "2026-12-03" }, comfortableMetres: { value: 400, on: "2026-12-04" },
};

describe("what the athlete holds true of their swimming (profiles.swim_profile)", () => {
  it("is each fact that is what a fact is, in the order the app names them, and nothing else", () => {
    expect(parseSwimProfile(FULL)).toEqual(FULL);
    expect(parseSwimProfile({ version: 1, strokes: { value: ["backstroke", "freestyle"], on: "2026-12-01" } })).toEqual({ version: 1, strokes: { value: ["freestyle", "backstroke"], on: "2026-12-01" } });
    expect(parseSwimProfile(null)).toBeNull();
    expect(parseSwimProfile([])).toBeNull();
    expect(parseSwimProfile({ version: 1 })).toBeNull();
  });

  it("leaves out a fact that cannot be read and keeps the others, never repairing it: varying only one fact", () => {
    const broken: [string, Record<string, unknown>][] = [
      ["pool", { pool: { numerator: 0, denominator: 1, unit: "m", on: "2026-12-01" } }],
      ["pool unit", { pool: { numerator: 25, denominator: 1, unit: "ft", on: "2026-12-01" } }],
      ["strokes", { strokes: { value: ["freestyle", "dolphin"], on: "2026-12-01" } }],
      ["equipment", { equipment: { value: "fins", on: "2026-12-01" } }],
      ["experience", { experience: { value: "expert", on: "2026-12-01" } }],
      ["distance", { comfortableMetres: { value: 400.5, on: "2026-12-01" } }],
      ["day", { comfortableMetres: { value: 400, on: "yesterday" } }],
    ];
    for (const [fact, change] of broken) {
      const read = parseSwimProfile({ ...FULL, ...change });
      const key = Object.keys(change)[0] as keyof SwimProfile;
      expect(read, fact).not.toBeNull();
      expect(read![key], fact).toBeUndefined();
      for (const other of ["pool", "strokes", "equipment", "experience", "comfortableMetres"] as const) if (other !== key) expect(read![other], `${fact}: ${other}`).toEqual(FULL[other]);
    }
  });

  it("is read from a profile row, and is nothing for a row with no such column", () => {
    expect(swimProfileOfRow({ swim_profile: FULL })).toEqual(FULL);
    expect(swimProfileOfRow({ timezone: "UTC" })).toBeNull();
    expect(swimProfileOfRow(null)).toBeNull();
  });

  it("gives a fact the day it was set, keeps the day of one that is the same, takes one away, and touches no other", () => {
    const set = withSwimFacts(FULL, { equipment: ["fins", "paddles"] }, "2026-12-08");
    expect(set.equipment).toEqual({ value: ["fins", "paddles"], on: "2026-12-08" });
    for (const key of ["pool", "strokes", "experience", "comfortableMetres"] as const) expect(set[key]).toEqual(FULL[key]);
    // The same kit again, in another order, is the same fact and keeps its day.
    expect(withSwimFacts(FULL, { equipment: ["pull_buoy", "kickboard"] }, "2026-12-08").equipment).toEqual(FULL.equipment);
    expect(withSwimFacts(FULL, { comfortableMetres: 400 }, "2026-12-08").comfortableMetres).toEqual(FULL.comfortableMetres);
    expect(withSwimFacts(FULL, { comfortableMetres: 800 }, "2026-12-08").comfortableMetres).toEqual({ value: 800, on: "2026-12-08" });
    expect(withSwimFacts(FULL, { pool: course(25) }, "2026-12-08").pool).toEqual(FULL.pool);
    expect(withSwimFacts(FULL, { pool: course(50) }, "2026-12-08").pool).toEqual({ numerator: 50, denominator: 1, unit: "m", on: "2026-12-08" });
    expect(withSwimFacts(FULL, { experience: null }, "2026-12-08").experience).toBeUndefined();
    expect(withSwimFacts(null, { strokes: ["butterfly", "freestyle"] }, "2026-12-08")).toEqual({ version: 1, strokes: { value: ["freestyle", "butterfly"], on: "2026-12-08" } });
  });

  it("does not change the profile it was given", () => {
    const frozen = structuredClone(FULL);
    withSwimFacts(FULL, { pool: course(50), strokes: null }, "2026-12-08");
    expect(FULL).toEqual(frozen);
    expect(sameSwimProfile(FULL, frozen)).toBe(true);
  });

  it("measures a pool in metres, a yard pool at 0.9144 m a yard", () => {
    expect(poolMetresOf(course(25))).toBe(25);
    expect(poolMetresOf(course(25, 1, "yd"))).toBe(22.86);
    expect(poolMetresOf(course(100, 3))).toBe(33.33);
  });

  it("is what the setup starts from: the pool as it names it, a custom length as the form takes it, and nothing for what was never told", () => {
    expect(swimSetupDefaults(FULL)).toMatchObject({ pool: "25m", strokes: ["freestyle", "backstroke"], equipment: ["kickboard", "pull_buoy"], experience: "regular", comfortableMetres: 400 });
    expect(swimSetupDefaults(withSwimFacts(FULL, { pool: course(50) }, "2026-12-08")).pool).toBe("50m");
    expect(swimSetupDefaults(withSwimFacts(FULL, { pool: course(25, 1, "yd") }, "2026-12-08"))).toMatchObject({ pool: "25yd", customUnit: "yd" });
    expect(swimSetupDefaults(withSwimFacts(FULL, { pool: course(100, 3) }, "2026-12-08"))).toMatchObject({ pool: "custom", customLength: "100/3", customUnit: "m" });
    expect(swimSetupDefaults(null)).toEqual({ pool: null, customLength: "", customUnit: "m", strokes: null, equipment: null, experience: null, comfortableMetres: null });
  });

  it("names the experience a plan's setup holds and the one the athlete chose, each way", () => {
    expect(experienceOfSetup("learning")).toBe("beginner");
    expect(experienceOfSetup("recreational")).toBe("regular");
  });
});

/** A profiles table with one row, as the athlete's own client sees it; `column: false` is a database the migration has not reached. */
function client(options: { start?: SwimProfile | null; column?: boolean; failWrites?: boolean } = {}) {
  const state = { profile: options.start ?? null as SwimProfile | null, writes: [] as unknown[] };
  const column = options.column !== false;
  const api: ProfileClient = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => (column ? { data: { swim_profile: state.profile, updated_at: String(state.writes.length) }, error: null } : { data: null, error: { code: "42703", message: "column profiles.swim_profile does not exist" } }) }) }),
      update: (row) => ({ eq: () => ({ eq: (_, version) => ({ select: async () => {
        if (options.failWrites) return { data: null, error: { message: "network" } };
        if (version !== String(state.writes.length)) return { data: [], error: null };
        state.writes.push(row);
        state.profile = (row["swim_profile"] as SwimProfile | null) ?? null;
        return { data: [{ id: "u" }], error: null };
      } }) }) }),
    }),
  };
  return { api, state };
}

describe("keeping what the athlete holds true of their swimming", () => {
  it("reads what is kept, and says the database has no place for it yet when it has none", async () => {
    expect(await readSwimProfile(client({ start: FULL }).api, "u")).toEqual({ available: true, profile: FULL });
    expect(await readSwimProfile(client({ column: false }).api, "u")).toEqual({ available: false, profile: null });
  });

  it("writes a change once, and writes nothing for one that changes nothing", async () => {
    const { api, state } = client({ start: FULL });
    const first = await writeSwimFacts(api, "u", { equipment: ["fins"] }, "2026-12-08");
    expect(first).toMatchObject({ ok: true, changed: true, before: FULL });
    expect(state.writes).toHaveLength(1);
    expect(await writeSwimFacts(api, "u", { equipment: ["fins"] }, "2026-12-09")).toMatchObject({ ok: true, changed: false });
    expect(state.writes).toHaveLength(1);
  });

  it("does not overwrite the winner when two profile changes read the same version", async () => {
    const { api, state } = client({ start: FULL });
    const results = await Promise.all([
      writeSwimFacts(api, "u", { equipment: ["fins"] }, "2026-12-08"),
      writeSwimFacts(api, "u", { comfortableMetres: 800 }, "2026-12-08"),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(state.writes).toHaveLength(1);
  });

  it("refuses, writing nothing, when the database has no place for it yet, and says so when a write fails", async () => {
    const none = client({ column: false });
    expect(await writeSwimFacts(none.api, "u", { equipment: ["fins"] }, "2026-12-08")).toEqual({ ok: false, reason: "unavailable" });
    expect(none.state.writes).toHaveLength(0);
    expect(await writeSwimFacts(client({ start: FULL, failWrites: true }).api, "u", { equipment: ["fins"] }, "2026-12-08")).toEqual({ ok: false, reason: "failed" });
  });

  it("puts the facts back only while they are as the change left them: what the athlete changed since is theirs", async () => {
    const { api, state } = client({ start: FULL });
    const written = await writeSwimFacts(api, "u", { comfortableMetres: 800 }, "2026-12-08");
    if (!written.ok) throw new Error("not written");
    expect(await restoreSwimFacts(api, "u", written.after, written.before)).toBe("restored");
    expect(state.profile).toEqual(FULL);
    const again = await writeSwimFacts(api, "u", { comfortableMetres: 800 }, "2026-12-08");
    if (!again.ok) throw new Error("not written");
    await writeSwimFacts(api, "u", { equipment: ["fins"] }, "2026-12-09");
    expect(await restoreSwimFacts(api, "u", again.after, again.before)).toBe("changed");
    expect(state.profile!.comfortableMetres?.value).toBe(800);
  });
});

describe("the settings action", () => {
  it("makes the change a payload says, a pool by its length as it is typed", () => {
    expect(swimFactsChangeOf({ pool: { length: "33 1/3", unit: "m" }, strokes: ["freestyle"], equipment: null, experience: "trained", comfortableMetres: 600 })).toMatchObject({ pool: { numerator: 100, denominator: 3, unit: "m" }, strokes: ["freestyle"], equipment: null, experience: "trained", comfortableMetres: 600 });
    expect(swimFactsChangeOf({ pool: null })).toEqual({ pool: null });
    expect(swimFactsChangeOf({})).toEqual({});
  });

  it("takes only what a fact can be: a stroke, a piece of kit, a length, a distance, and nothing else", () => {
    for (const payload of [{ strokes: ["dolphin"] }, { equipment: ["wetsuit"] }, { experience: "expert" }, { comfortableMetres: -1 }, { comfortableMetres: 2.5 }, { pool: { length: "", unit: "m" } }, { pool: { length: "abc", unit: "m" } }, { pool: { length: "25", unit: "ft" } }, { extra: 1 }, "x", null]) {
      expect(() => swimFactsChangeOf(payload), JSON.stringify(payload)).toThrow();
    }
  });

  it("saves through the athlete's own client, and says what went wrong in words", async () => {
    const { api, state } = client({ start: FULL });
    await performUpdateSwimProfile({ equipment: ["paddles"] }, { supabase: api, userId: "u", today: "2026-12-08" });
    expect(state.profile!.equipment).toEqual({ value: ["paddles"], on: "2026-12-08" });
    await expect(performUpdateSwimProfile({ equipment: ["paddles"] }, { supabase: client({ column: false }).api, userId: "u", today: "2026-12-08" })).rejects.toThrow("can't be saved yet");
    await expect(performUpdateSwimProfile({ equipment: ["paddles"] }, { supabase: client({ failWrites: true, start: FULL }).api, userId: "u", today: "2026-12-08" })).rejects.toThrow("Try again");
  });
});
