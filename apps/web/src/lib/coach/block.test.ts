import { describe, expect, it } from "vitest";
import { addDaysToYmd } from "../dates";
import { activeBlock, blockHolds, blockOf, blockPosition, blockWeeksOf, liftsOf, MAX_BLOCK_LIFTS, MAX_BLOCK_WEEKS, MAX_LEVERS, LEVER_CHARS, readBlock, strengthWaveWeek, underWayOf, type Block, type BlockWeek } from "./block";
import { DAYS, type Day } from "./plan-eval";
import type { SkeletonKind } from "./progression-skeleton";
import type { CoachPart } from "./session-parts";
import type { LayoutSession, WeekLayout } from "./week-layout";

const START = "2026-12-07";
const seasonOf = (...kinds: SkeletonKind[]): BlockWeek[] => kinds.map((kind, index) => ({ weekStart: addDaysToYmd(START, 7 * index), kind }));

const session = (modality: LayoutSession["modality"], extra: Partial<LayoutSession> = {}): LayoutSession => ({ modality, title: modality, minutes: 60, intensity: "moderate", ...extra });
const layout = (days: Partial<Record<Day, LayoutSession[]>>): WeekLayout => ({ weekStart: START, days: Object.fromEntries(DAYS.map((day) => [day, days[day] ?? []])) as WeekLayout["days"], reasons: [] });
const parts = (...entries: [string, "main" | "accessory" | "warmup"][]): CoachPart[] => entries.map(([slug, role]) => ({ kind: "movement", slug, sets: 3, reps: 5, role }));
const week = layout({
  Mon: [session("strength", { parts: parts(["back-squat-high-bar", "warmup"], ["back-squat-high-bar", "main"], ["bench-press-flat", "main"], ["pull-up-overhand", "accessory"]) })],
  Wed: [session("bike", { steps: ["60 min easy"] })],
  Thu: [session("strength", { parts: parts(["bench-press-flat", "main"], ["deadlift-conventional", "main"]) })],
  Fri: [session("run", { held: true }), session("swim", { held: true, setBy: "swim_plan" })],
});

describe("the weeks of a block", () => {
  it("DC-K4: can choose a shorter or longer stimulus without changing a season week or the strength wave", () => {
    const season = seasonOf("build", "build", "build", "deload", "build", "build", "build", "build", "build");
    const available = blockWeeksOf(season, START);
    const choose = (weekCount: unknown) => readBlock({ weekCount, weeks: [{ weekStart: "invented" }] }, week, available)!;
    expect(choose(2).weeks).toEqual(season.slice(0, 2));
    const long = choose(8);
    expect(blockOf(long)?.weeks).toEqual(season.slice(0, 8));
    expect(long.weeks.map(({ weekStart }) => strengthWaveWeek(long, weekStart))).toEqual([1, 2, 3, 4, 1, 2, 3, 4]);
    for (const invalid of [undefined, "8", -1, 1, 3.5, 10]) expect(choose(invalid).weeks).toEqual(season.slice(0, 4));
    expect(blockWeeksOf(season, season[2]!.weekStart)).toEqual(season.slice(2));
    expect(blockWeeksOf([season[0]!, ...season.slice(2)], START)).toEqual([season[0]]);
  });

  it("held out: preserves the original default across taper and recovery, and restarts a full working wave", () => {
    for (const lighter of ["taper", "recovery"] as const) {
      const weeks = seasonOf("build", lighter, "return", "build");
      expect(readBlock({}, week, weeks)?.weeks).toEqual(weeks.slice(0, 2));
      expect(readBlock({ weekCount: 4 }, week, weeks)?.weeks).toEqual(weeks);
    }
    const weeks = seasonOf(...Array.from({ length: 8 }, () => "build" as const));
    const block = readBlock({ weekCount: 8 }, week, weeks)!;
    expect(weeks.map(({ weekStart }) => strengthWaveWeek(block, weekStart))).toEqual([1, 2, 3, 4, 5, 6, 1, 2]);
    expect(readBlock({}, week, weeks)?.weeks).toEqual(weeks.slice(0, 6));
  });

  it("go on past a week that returns from a break, and stop at MAX_BLOCK_WEEKS when none is lighter", () => {
    expect(blockWeeksOf(seasonOf("return", "build", "deload"), START).map((entry) => entry.kind)).toEqual(["return", "build", "deload"]);
    const long = blockWeeksOf(seasonOf(...Array.from({ length: MAX_BLOCK_WEEKS + 2 }, () => "build" as const)), START);
    expect(long).toHaveLength(MAX_BLOCK_WEEKS);
    expect(long.at(-1)!.weekStart).toBe(addDaysToYmd(START, 7 * (MAX_BLOCK_WEEKS - 1)));
  });

  it("are none when the season has no such week, and are the week's own kind and start", () => {
    expect(blockWeeksOf(seasonOf("build", "build"), "2026-01-05")).toEqual([]);
    expect(blockWeeksOf([{ weekStart: START, kind: "build", ...{ minutes: { strength: 100 } } } as BlockWeek, ...seasonOf("build", "deload").slice(1)], START)[0]).toEqual({ weekStart: START, kind: "build" });
  });
});

describe("the main lifts of a layout", () => {
  it("are the lifts its strength sessions are built around, each once and in the order they come, and no warm-up, accessory or lift of a session that is not the coach's", () => {
    expect(liftsOf(week)).toEqual(["back-squat-high-bar", "bench-press-flat", "deadlift-conventional"]);
    expect(liftsOf(layout({ Mon: [session("strength", { held: true, parts: parts(["ohp-standing", "main"]) })], Tue: [session("hyrox", { parts: parts(["sled-push", "main"]) })], Wed: [session("strength")] }))).toEqual([]);
  });
});

describe("the block a layout begins", () => {
  const weeks = seasonOf("build", "build", "deload");
  const said = (levers: unknown) => ({ levers });

  it("is the season's weeks, a lever for each kind of training the coach sets, and the lifts of the layout's strength sessions", () => {
    const block = readBlock(said([{ modality: "strength", lever: "Top sets of the squat and the bench rise." }, { modality: "bike", lever: "The long ride grows." }]), week, weeks);
    expect(block).toEqual({
      weeks,
      levers: [{ modality: "strength", lever: "Top sets of the squat and the bench rise." }, { modality: "bike", lever: "The long ride grows." }],
      lifts: ["back-squat-high-bar", "bench-press-flat", "deadlift-conventional"],
    });
    expect(block!.weeks).not.toBe(weeks);
  });

  it("leaves out a lever for a kind the layout has no session of that the coach sets, a held kind, a second for a kind, one that is not words and any past the most, and is never an error for them", () => {
    const levers = [
      { modality: "run", lever: "The long run grows." },
      { modality: "swim", lever: "The main set grows." },
      { modality: "hyrox", lever: "More stations." },
      { modality: "strength", lever: "  First.  " },
      { modality: "strength", lever: "Second." },
      { modality: "bike", lever: "   " },
      { modality: "mobility", lever: 4 },
      { modality: "rowing", lever: "Not a kind." },
      "strength",
      null,
    ];
    expect(readBlock(said(levers), week, weeks)!.levers).toEqual([{ modality: "strength", lever: "First." }]);
    const all = layout({ Mon: ["strength", "bike", "hyrox", "mobility", "run", "swim"].map((kind) => session(kind as LayoutSession["modality"])) });
    expect(readBlock(said(["strength", "bike", "hyrox", "mobility", "run", "swim"].map((modality) => ({ modality, lever: `${modality}.` }))), all, weeks)!.levers).toHaveLength(MAX_LEVERS);
  });

  it("cuts a long lever and keeps the rest", () => {
    const lever = readBlock(said([{ modality: "strength", lever: `${"a".repeat(LEVER_CHARS)} ${"b".repeat(50)}` }]), week, weeks)!.levers[0]!.lever;
    expect(lever.length).toBeLessThanOrEqual(LEVER_CHARS);
    expect(lever.startsWith("a")).toBe(true);
    const spaced = readBlock(said([{ modality: "strength", lever: `${"a".repeat(LEVER_CHARS - 1)} ${"b".repeat(50)}` }]), week, weeks)!.levers[0]!.lever;
    expect(spaced).toBe("a".repeat(LEVER_CHARS - 1));
  });

  it("is still its weeks and its lifts when the coach said nothing readable, and nothing when it has neither a lever nor a lift", () => {
    for (const raw of [undefined, null, "words", [], {}, said("no"), said([])]) expect(readBlock(raw, week, weeks), JSON.stringify(raw)).toMatchObject({ levers: [], lifts: ["back-squat-high-bar", "bench-press-flat", "deadlift-conventional"] });
    const noLifts = layout({ Wed: [session("bike", { steps: ["60 min easy"] })] });
    expect(readBlock(undefined, noLifts, weeks)).toBeNull();
    expect(readBlock(said([{ modality: "bike", lever: "The long ride grows." }]), noLifts, weeks)!.levers).toHaveLength(1);
  });

  it("is none when the season gives it fewer than two weeks", () => {
    expect(readBlock(said([{ modality: "strength", lever: "Up." }]), week, weeks.slice(0, 1))).toBeNull();
    expect(readBlock(said([{ modality: "strength", lever: "Up." }]), week, [])).toBeNull();
    expect(readBlock(said([{ modality: "strength", lever: "Up." }]), week, weeks.slice(0, 2))).not.toBeNull();
  });

  it("keeps no more lifts than a block holds", () => {
    const many = layout({ Mon: [session("strength", { parts: parts(...Array.from({ length: 12 }, (_, index): [string, "main"] => [`lift-${index}`, "main"])) })] });
    expect(readBlock(undefined, many, weeks)!.lifts).toHaveLength(MAX_BLOCK_LIFTS);
  });
});

describe("a block as it is kept", () => {
  const block: Block = { weeks: seasonOf("build", "build", "deload"), levers: [{ modality: "strength", lever: "Top sets rise." }], lifts: ["back-squat-high-bar"] };

  it("is read back as it was kept", () => {
    expect(blockOf(JSON.parse(JSON.stringify(block)))).toEqual(block);
  });

  it("is none when what is kept is not one: no weeks, one week, too many, a week with no date or kind, a lever with no words or a kind that is not one, or a part missing", () => {
    const bad = (over: Record<string, unknown>) => blockOf({ ...block, ...over });
    expect(bad({ weeks: [block.weeks[0], block.weeks[2]] })).toBeNull();
    for (const over of [{ weeks: [] }, { weeks: block.weeks.slice(0, 1) }, { weeks: seasonOf(...Array.from({ length: MAX_BLOCK_WEEKS + 1 }, () => "build" as const)) },
      { weeks: [{ weekStart: "Monday", kind: "build" }, { weekStart: START, kind: "build" }] }, { weeks: [{ weekStart: START, kind: "rest" }, { weekStart: START, kind: "build" }] }, { weeks: "x" },
      { levers: [{ modality: "strength", lever: "" }] }, { levers: [{ modality: "rowing", lever: "Up." }] }, { levers: [{ modality: "strength" }] }, { levers: "x" }, { lifts: "x" }]) expect(bad(over), JSON.stringify(over)).toBeNull();
    for (const missing of ["weeks", "levers", "lifts"]) expect(blockOf(Object.fromEntries(Object.entries(block).filter(([key]) => key !== missing)))).toBeNull();
    for (const value of [null, undefined, "x", [], 3]) expect(blockOf(value)).toBeNull();
    expect(bad({ levers: Array.from({ length: MAX_LEVERS + 1 }, () => ({ modality: "strength", lever: "Up." })) })).toBeNull();
  });

  it("keeps the lifts that are slugs, no more than a block holds, and cuts a lever to its length", () => {
    const read = blockOf({ ...block, lifts: ["back-squat-high-bar", 4, "Not A Slug", "", ...Array.from({ length: 12 }, (_, index) => `lift-${index}`)], levers: [{ modality: "strength", lever: "x".repeat(LEVER_CHARS + 20) }] })!;
    expect(read.lifts).toHaveLength(MAX_BLOCK_LIFTS);
    expect(read.lifts.slice(0, 2)).toEqual(["back-squat-high-bar", "lift-0"]);
    expect(read.levers[0]!.lever).toHaveLength(LEVER_CHARS);
  });
});

describe("where a week is in a block, and the block under way", () => {
  const block: Block = { weeks: seasonOf("build", "build", "deload"), levers: [{ modality: "strength", lever: "Top sets rise." }], lifts: ["back-squat-high-bar"] };
  const at = (index: number) => addDaysToYmd(START, 7 * index);

  it("says which week of how many it is, its kind and the kind of the week after, and nothing of a week that is not the block's", () => {
    expect(blockPosition(block, at(0))).toEqual({ week: 1, of: 3, kind: "build", next: "build" });
    expect(blockPosition(block, at(2))).toEqual({ week: 3, of: 3, kind: "deload", next: null });
    expect(blockPosition(block, at(3))).toBeNull();
    expect(underWayOf(block, at(1))).toEqual({ week: 2, of: 3, kind: "build", next: "deload", levers: block.levers, lifts: block.lifts });
    expect(underWayOf(block, at(5))).toBeNull();
  });

  it("holds while the season still has its weeks as they were, and not when a week is gone or its kind changed", () => {
    expect(blockHolds(block, seasonOf("build", "build", "deload", "build"))).toBe(true);
    expect(blockHolds(block, seasonOf("build", "build", "build", "deload"))).toBe(false);
    expect(blockHolds(block, seasonOf("build", "build"))).toBe(false);
    expect(blockHolds(block, [])).toBe(false);
  });

  const kept = (over: Partial<{ status: string; weekStart: string; block: Block | undefined }> = {}) => ({ status: "approved", weekStart: at(0), block, ...over });

  it("is the block of the layout the athlete accepted for an earlier week of it, the newest, when the season still holds it", () => {
    const season = seasonOf("build", "build", "deload", "build");
    expect(activeBlock([kept()], at(1), season)).toBe(block);
    const newer: Block = { ...block, lifts: ["bench-press-flat"] };
    expect(activeBlock([kept(), kept({ weekStart: at(1), block: newer })], at(2), season)).toBe(newer);
    expect(activeBlock([kept({ weekStart: at(1), block: newer }), kept()], at(2), season)).toBe(block);
    expect(activeBlock([kept(), kept({ weekStart: at(1), block: undefined })], at(2), season)).toBeNull();
    expect(activeBlock([kept(), kept({ weekStart: at(1), block: { ...newer, weeks: newer.weeks.slice(0, 2) } })], at(2), season)).toBeNull();
  });

  it("is none for a layout that was not accepted, for the week it was written with or a later one, for a week that is not in it, with no block, or when the season has changed", () => {
    const season = seasonOf("build", "build", "deload", "build");
    for (const status of ["pending", "rejected", "stale", "superseded"]) expect(activeBlock([kept({ status })], at(1), season), status).toBeNull();
    expect(activeBlock([kept()], at(0), season)).toBeNull();
    expect(activeBlock([kept({ weekStart: at(1) })], at(1), season)).toBeNull();
    expect(activeBlock([kept({ weekStart: at(2) })], at(1), season)).toBeNull();
    expect(activeBlock([kept()], at(3), season)).toBeNull();
    expect(activeBlock([kept({ block: undefined })], at(1), season)).toBeNull();
    expect(activeBlock([kept()], at(1), seasonOf("build", "deload", "build"))).toBeNull();
    expect(activeBlock([], at(1), season)).toBeNull();
  });
});
