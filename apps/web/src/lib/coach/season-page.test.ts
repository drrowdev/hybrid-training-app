import { describe, expect, it } from "vitest";
import { addDaysToYmd } from "../dates";
import { headOf, type Revision } from "./accepted-roadmap";
import { DETAIL_WEEKS } from "./planning-horizon";
import type { ActiveInjury } from "./injuries";
import { intake as baseIntake, roadmap, roadmapFor } from "./reply-fixtures";
import type { StoredWeekProposal } from "./reply-store";
import { swimPlanRows } from "./swim-plan-fixtures";
import type { SwimProfile } from "../settings/swim-profile";
import { blocksOf, buildingOf, seasonPageOf, type SeasonPageInput } from "./season-page";
import { applyTell } from "./tell";
import { weekBasisOf, type WeekLayout } from "./week-layout";
import type { ModalityMinutes } from "./progression-eval";
import type { SkeletonKind } from "./progression-skeleton";

const day = (ymd: string) => ymd.slice(5);
const weekday = () => "Mon";
const minutes = (over: Partial<ModalityMinutes> = {}): ModalityMinutes => ({ strength: 100, run: 90, hyrox: 30, swim: 40, mobility: 0, bike: 60, ...over });

/** The head of the fixture's roadmap with its weeks set to the kinds given, from the same Monday. */
function headWith(kinds: readonly SkeletonKind[], weekMinutes: (index: number) => ModalityMinutes = () => minutes()): Revision {
  const head = structuredClone(headOf(roadmap.roadmap));
  head.skeleton.weeks = kinds.map((kind, index) => ({ ...head.skeleton.weeks[index % head.skeleton.weeks.length]!, weekStart: new Date(Date.parse(`${head.skeleton.weeks[0]!.weekStart}T00:00:00Z`) + index * 7 * 86_400_000).toISOString().slice(0, 10), kind, race: false, minutes: weekMinutes(index), total: 0 }));
  head.intents = [];
  return head;
}
const spans = (head: Revision) => blocksOf(head, day).map((block) => [block.title, block.from, block.to]);

describe("the season in blocks", () => {
  it("is a run of building weeks with the lighter week that follows it, and a taper, a recovery and a return each on their own", () => {
    const head = headWith(["build", "build", "build", "deload", "build", "build", "deload", "taper", "recovery", "return", "return"]);
    expect(spans(head)).toEqual([["Build 1", 0, 3], ["Build 2", 4, 6], ["Taper", 7, 7], ["Recovery", 8, 8], ["Return", 9, 10]]);
  });

  it("holds every week once, in order, whatever the kinds: varying only the weeks", () => {
    for (const kinds of [["build"], ["build", "deload", "build", "deload"], ["taper", "taper", "taper", "recovery", "build", "build"], ["deload", "build", "build", "build", "build"]] as SkeletonKind[][]) {
      const blocks = blocksOf(headWith(kinds), day);
      expect(blocks.flatMap((block) => Array.from({ length: block.to - block.from + 1 }, (_, i) => block.from + i)), kinds.join()).toEqual(kinds.map((_, i) => i));
    }
  });

  it("does not join a lighter week to the weeks before it unless they build, and does not run a block across it", () => {
    expect(spans(headWith(["recovery", "deload", "build", "build"]))).toEqual([["Recovery", 0, 0], ["Lighter week", 1, 1], ["Build", 2, 3]]);
    expect(spans(headWith(["build", "deload", "deload"]))).toEqual([["Build", 0, 1], ["Lighter week", 2, 2]]);
  });

  it("keeps the weeks of a taper together up to its race week, which is the taper's last", () => {
    const head = headWith(["build", "taper", "taper", "taper", "recovery"]);
    head.skeleton.weeks[3]!.race = true;
    expect(spans(head)).toEqual([["Build", 0, 0], ["Taper", 1, 3], ["Recovery", 4, 4]]);
    head.skeleton.weeks[2]!.race = true;
    expect(spans(head)).toEqual([["Build", 0, 0], ["Taper 1", 1, 2], ["Taper 2", 3, 3], ["Recovery", 4, 4]]);
  });

  it("says what the coach said the block is for, and what it protects, from the phase that holds its first week; a phase of another kind is not its", () => {
    const head = headWith(["build", "build", "taper"]);
    const [first, second, third] = head.skeleton.weeks.map((week) => week.weekStart) as [string, string, string];
    head.intents = [
      { id: "a", role: "build", from: first, until: second, objective: "Raise the swim and the ride. Lift twice a week.", targets: {}, protect: ["strength", "run"], basis: "derived" },
      { id: "b", role: "deload", from: third, until: third, objective: "Not for the taper.", targets: {}, basis: "derived" },
    ];
    const [build, taper] = blocksOf(head, day);
    expect(build).toMatchObject({ purpose: "Raise the swim and the ride.", protects: ["strength", "run"] });
    expect(taper).toMatchObject({ purpose: "", protects: [] });
  });

  describe("what a block builds", () => {
    const weeks = (list: Partial<ModalityMinutes>[], kinds: SkeletonKind[] = list.map(() => "build")) => list.map((over, i) => ({ kind: kinds[i]!, minutes: minutes(over) }));

    it("is what rises across its building weeks by a seventh and ten minutes, and not what stays or moves a little", () => {
      expect(buildingOf(weeks([{ swim: 60 }, { swim: 70 }, { swim: 80 }]))).toEqual(["swim"]);
      expect(buildingOf(weeks([{ swim: 60 }, { swim: 62 }, { swim: 64 }]))).toEqual([]);
      expect(buildingOf(weeks([{ swim: 60, bike: 60 }, { swim: 60, bike: 95 }]))).toEqual(["bike"]);
    });

    it("counts a modality that starts at nothing, and not one weeks of a lighter kind move", () => {
      expect(buildingOf(weeks([{ hyrox: 0 }, { hyrox: 30 }]))).toEqual(["hyrox"]);
      expect(buildingOf(weeks([{ swim: 60 }, { swim: 20 }, { swim: 60 }], ["build", "deload", "build"]))).toEqual([]);
    });

    it("is nothing for a block with fewer than two weeks that build: one week is no rise", () => {
      expect(buildingOf(weeks([{ swim: 60 }]))).toEqual([]);
      expect(buildingOf(weeks([{ swim: 60 }, { swim: 90 }], ["taper", "taper"]))).toEqual([]);
    });
  });
});

describe("the season page", () => {
  const TODAY = "2027-01-20";
  const input = (over: Partial<SeasonPageInput> = {}): SeasonPageInput => ({ roadmap, intake: baseIntake, enabled: true, today: TODAY, day, weekday, weekProposals: [], injuries: [], swimPlan: null, resumes: "1 Feb", ...over });
  const page = (over: Partial<SeasonPageInput> = {}) => seasonPageOf(input(over))!;
  const layout = (weekStart: string): WeekLayout => ({
    weekStart, reasons: [],
    days: { Mon: [], Tue: [{ modality: "swim", title: "Swim", minutes: 45, intensity: "easy", setBy: "swim_plan", held: true }], Wed: [{ modality: "run", title: "Run", minutes: 45, intensity: "easy", held: true }], Thu: [], Fri: [], Sat: [], Sun: [] },
  });
  const proposal = (status: StoredWeekProposal["status"], weekStart: string, id = "w1"): StoredWeekProposal => ({ id, createdAt: "2027-01-17T19:10:00Z", status, basis: weekBasisOf(headOf(roadmap.roadmap)), weekStart, layout: layout(weekStart), warnings: [], unmatched: [], because: {}, lastDone: {}, detail: true });

  it("is nothing while there is no season", () => {
    expect(seasonPageOf(input({ roadmap: null }))).toBeNull();
  });

  it("has the weeks as the plan holds them, the week the athlete is in, and a block for every week", () => {
    const model = page();
    expect(model.weeks).toHaveLength(headOf(roadmap.roadmap).skeleton.weeks.length);
    expect(model.weeks[model.now]!.start <= TODAY && TODAY <= new Date(Date.parse(`${model.weeks[model.now]!.start}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10)).toBe(true);
    expect(model.blocks.flatMap((block) => Array.from({ length: block.to - block.from + 1 }, (_, i) => block.from + i))).toEqual(model.weeks.map((_, i) => i));
    expect(page({ today: "2020-01-01" }).now).toBe(0);
    expect(page({ today: "2099-01-01" }).now).toBe(model.weeks.length - 1);
  });

  it("shows upcoming swim milestones and rolls weekly detail forward with the athlete", () => {
    const state = structuredClone(roadmap);
    const head = headOf(state.roadmap);
    const skeleton = head.skeleton.weeks;
    const endOf = (index: number) => addDaysToYmd(skeleton[index]!.weekStart, 6);
    head.facts.swimming = { recentLongestSessionMetres: 1700, goalLongestSessionMetres: 2000, poolMetres: 25 };
    head.intents = [
      { id: "swim-build-1", role: "build", from: skeleton[0]!.weekStart, until: endOf(7), objective: "Build the swim.", targets: {}, basis: "measured", longestSwimMetres: 2000 },
      { id: "swim-build-2", role: "build", from: skeleton[8]!.weekStart, until: endOf(skeleton.length - 1), objective: "Keep building the swim.", targets: {}, basis: "derived", longestSwimMetres: 2500 },
    ];

    const model = page({ roadmap: state, today: skeleton[0]!.weekStart });
    expect(model.swimMilestones).toEqual([
      { id: "swim-build-1", label: "Build 1", dateLabel: day(endOf(7)), metres: 2000 },
    ]);
    expect(model.weeks.slice(0, DETAIL_WEEKS).every((week) => week.longestSwimMetres !== null)).toBe(true);
    expect(model.weeks[0]!.longestSwimMetres).toBeGreaterThan(1700);
    expect(model.weeks[0]!.longestSwimMetres! % 25).toBe(0);
    expect(model.weeks[DETAIL_WEEKS]).toMatchObject({ longestSwimMetres: null, outline: true });
    const later = page({ roadmap: state, today: skeleton[1]!.weekStart });
    expect(later.weeks[DETAIL_WEEKS]!.longestSwimMetres).not.toBeNull();
    expect(later.weeks[DETAIL_WEEKS + 1]?.outline).toBe(true);
  });

  it("omits swim targets when the athlete assigns swimming elsewhere", () => {
    const state = structuredClone(roadmap);
    const head = headOf(state.roadmap);
    const skeleton = head.skeleton.weeks;
    head.facts.swimming = { recentLongestSessionMetres: 1700, goalLongestSessionMetres: 2000, poolMetres: 25 };
    head.intents = [{ id: "swim-build", role: "build", from: skeleton[0]!.weekStart, until: addDaysToYmd(skeleton.at(-1)!.weekStart, 6), objective: "Build the swim.", targets: {}, basis: "measured", longestSwimMetres: 2000 }];
    const intake = applyTell(baseIntake, { kind: "external-program", modality: "swim", source: "Another planner" }, TODAY);

    const model = page({ roadmap: state, intake });
    expect(model.swimMilestones).toEqual([]);
    expect(model.weeks.every((week) => week.longestSwimMetres === null)).toBe(true);
  });

  it("has the races the plan is for, with their priority", () => {
    expect(page().races).toEqual([
      expect.objectContaining({ name: "HYROX Open", date: "2027-04-16", priority: "B", goal: false, becomes: null }),
      expect.objectContaining({ name: "Half marathon", date: "2027-06-06", priority: "A" }),
    ]);
  });

  it("keeps the goal editable after the initial block without marking its end as a race", () => {
    const goal = { name: "Endurance", date: "2027-01-24", kind: "run", goal: true, horizon: true, provenance: "reported" };
    const intake = { goals: { events: [goal, { name: "Ride", kind: "ride", date: "2027-05-16", provenance: "reported" }] } };
    const season = { intake, roadmap: roadmapFor(intake) };
    expect(page(season).events).toHaveLength(1);
    const later = page({ ...season, today: "2027-01-25" });
    expect(later.races[0]).toMatchObject({ date: goal.date, horizon: true, blockEnded: true, becomes: { eventKind: "run" } });
  });

  it("has a goal as one, with the course it would carry to a race: only what the athlete stated of it is carried as lengths", () => {
    const goalPage = (entry: Record<string, unknown>) => {
      const told = { ...baseIntake, goals: { events: [{ name: "70.3 fitness", date: "2027-03-28", kind: "triathlon", goal: true, provenance: "reported", ...entry }] } };
      return seasonPageOf(input({ roadmap: roadmapFor(told), intake: told }))!.races;
    };
    expect(goalPage({ triDistance: "half" })).toEqual([expect.objectContaining({ goal: true, course: "Half (70.3): 1.9 km swim, 90 km ride, 21.1 km run", becomes: { eventKind: "triathlon", triathlon: { distance: "half" } } })]);
    expect(goalPage({ triDistance: "custom", swimM: 600, bikeKm: 30, runKm: 6 })).toEqual([expect.objectContaining({ becomes: { eventKind: "triathlon", triathlon: { distance: "custom", swimM: 600, bikeKm: 30, runKm: 6 } } })]);
    expect(goalPage({ kind: "hyrox" })).toEqual([expect.objectContaining({ goal: true, course: null, becomes: { eventKind: "hyrox" } })]);
  });

  describe("the sports and what the athlete asked of them", () => {
    const sport = (modality: string, over: Partial<SeasonPageInput> = {}) => page(over).sports.find((entry) => entry.modality === modality)!;

    it("holds the sports the plan has minutes in, with where each starts and gets to, and no stance for what was not told", () => {
      const run = sport("run");
      expect(run).toMatchObject({ label: "Running", stance: null, misses: false });
      expect(run.plan).toContain("90");
      expect(run.plan).not.toMatch(/\d+ min a week by /);
      expect(page().sports.map((entry) => entry.modality)).not.toContain("mobility");
    });

    it("says what they asked, shows the ones they asked of first, and says when the plan does not build what they asked to build: varying only the stance", () => {
      const told = (stance: string) => ({ ...baseIntake, focus: [{ modality: "swim", stance, provenance: "reported", reportedOn: "2027-01-18" }] });
      expect(page({ intake: told("build") }).sports[0]).toMatchObject({ modality: "swim", stance: "build", plan: "Stays at 80 min a week", misses: true });
      expect(page({ intake: told("maintain") }).sports[0]).toMatchObject({ modality: "swim", stance: "maintain", plan: "Stays at 80 min a week", misses: false });
      expect(page({ intake: { ...baseIntake, focus: [{ modality: "run", stance: "build", provenance: "reported", reportedOn: "2027-01-18" }] } }).sports[0]).toMatchObject({ modality: "run", stance: "build", misses: false });
    });

    it("keeps a sport they put down in the list with none planned, even when the plan has no minutes in it", () => {
      const paused = { ...baseIntake, focus: [{ modality: "mobility", stance: "pause", provenance: "reported", reportedOn: "2027-01-18" }] };
      expect(page({ intake: paused }).sports[0]).toMatchObject({ modality: "mobility", stance: "pause", plan: "None planned", misses: false });
    });
  });

  describe("the week in progress", () => {
    const week = () => page().weeks[page().now]!.start;

    it("is the layout the athlete accepted, else the newest still open, and none that was declined or replaced: varying only the status", () => {
      expect(page({ weekProposals: [] }).thisWeek).toBeNull();
      expect(page({ weekProposals: [proposal("pending", week())] }).thisWeek).not.toBeNull();
      expect(page({ weekProposals: [{ ...proposal("pending", week()), basis: "old" }] }).thisWeek).toBeNull();
      expect(page({ weekProposals: [proposal("approved", week(), "a"), proposal("pending", week(), "b")] }).thisWeek!.days[1]!.sessions[0]!.title).toBe("Swim");
      for (const status of ["rejected", "superseded", "stale"] as const) expect(page({ weekProposals: [proposal(status, week())] }).thisWeek, status).toBeNull();
    });

    it("is not the layout of another week", () => {
      expect(page({ weekProposals: [proposal("approved", "2020-01-06")] }).thisWeek).toBeNull();
    });

    it("says who sets a session that is not the coach's: the swim plan, and a run another coach programs, with the name they gave it", () => {
      const days = page({ weekProposals: [proposal("approved", week())], intake: { ...baseIntake, runSchedule: { provenance: "reported", source: "Runna", days: ["Wed"] } } }).thisWeek!.days;
      expect(days[1]!.sessions[0]).toMatchObject({ modality: "swim", held: "Swim plan" });
      expect(days[2]!.sessions[0]).toMatchObject({ modality: "run", held: "Runna" });
      const unnamed = page({ weekProposals: [proposal("approved", week())] }).thisWeek!.days;
      expect(unnamed[2]!.sessions[0]!.held).toBe("Fixed");
    });

    it("marks today", () => {
      expect(page({ weekProposals: [proposal("approved", week())] }).thisWeek!.days.filter((entry) => entry.today)).toHaveLength(1);
    });
  });

  describe("what they said they are training for", () => {
    it("is their own words, with the day when it is known, and only when they reported it", () => {
      const said = (provenance: string, over: Record<string, unknown> = {}) => ({ ...baseIntake, goals: { ...(baseIntake["goals"] as Record<string, unknown>), main: "HYROX first, then the ride.", provenance, ...over } });
      expect(page({ intake: said("reported", { reportedOn: "2027-01-10" }) }).said).toEqual({ text: "HYROX first, then the ride.", on: "01-10" });
      expect(page({ intake: said("reported") }).said).toEqual({ text: "HYROX first, then the ride.", on: null });
      expect(page({ intake: said("inferred") }).said).toBeNull();
    });
  });

  describe("what the coach works from", () => {
    const rows = (model: ReturnType<typeof page>, title: string) => model.details.find((group) => group.title === title)?.rows ?? [];
    const row = (model: ReturnType<typeof page>, title: string, id: string) => rows(model, title).find((entry) => entry.id === id);

    it("is the pool they said, with when they said it, else the pool of their swim plan, else none told: varying only what is told", () => {
      const told = (lengthM: number) => ({ ...baseIntake, swimming: { pool: { value: `${lengthM} m`, lengthM, provenance: "reported", reportedOn: "2027-01-12" } } });
      expect(row(page({ intake: told(25) }), "Swimming", "pool")).toEqual({ id: "pool", label: "Pool", value: "25 m", basis: "You told it · 01-12", edit: { kind: "pool", lengthM: 25 } });
      const plan = swimPlanRows({ start: "2027-01-18", weeks: 2, poolM: 50 }).swim_plans[0]!;
      expect(row(page({ swimPlan: plan }), "Swimming", "pool")).toEqual({ id: "pool", label: "Pool", value: "50 m", basis: "From your swim plan", edit: { kind: "pool", lengthM: 50 } });
      // What they said beats the plan they have, which is the pool it was written for.
      expect(row(page({ intake: told(25), swimPlan: plan }), "Swimming", "pool")!.value).toBe("25 m");
      expect(row(page(), "Swimming", "pool")).toEqual({ id: "pool", label: "Pool", value: null, basis: null, edit: { kind: "pool", lengthM: null } });
    });

    it("has the swim plan's strokes, equipment and days, and says what was never told without one", () => {
      const plan = swimPlanRows({ start: "2027-01-18", weeks: 2, weekdays: [2, 5] }).swim_plans[0]!;
      const model = page({ swimPlan: plan });
      expect(row(model, "Swimming", "strokes")).toMatchObject({ value: "Freestyle, Backstroke", basis: "From your swim plan" });
      expect(row(model, "Swimming", "equipment")).toMatchObject({ value: "Kickboard, Pull buoy" });
      expect(row(model, "Swimming", "swim-days")).toMatchObject({ value: "Tue and Fri, up to 45 min" });
      expect(row(page(), "Swimming", "strokes")).toEqual({ id: "strokes", label: "Strokes", value: null, basis: null });
      expect(row(page(), "Swimming", "swim-days")).toBeUndefined();
    });

    it("is what they keep in their profile of how they swim, with the day they gave each, and a form to change it only where it can be kept: varying only what the profile holds", () => {
      const kept: SwimProfile = {
        version: 1, pool: { numerator: 50, denominator: 1, unit: "m", on: "2027-01-14" }, strokes: { value: ["freestyle"], on: "2027-01-14" }, equipment: { value: [], on: "2027-01-14" },
        experience: { value: "regular", on: "2027-01-14" }, comfortableMetres: { value: 800, on: "2027-01-15" },
      };
      const edit = { kind: "swim", strokes: ["freestyle"], equipment: [], experience: "regular", comfortableMetres: 800 };
      const model = page({ swimProfile: { available: true, profile: kept } });
      expect(row(model, "Swimming", "pool")).toEqual({ id: "pool", label: "Pool", value: "50 m", basis: "You told it · 01-14", edit: { kind: "pool", lengthM: 50 } });
      expect(rows(model, "Swimming").map((entry) => [entry.id, entry.value, entry.basis])).toEqual([
        ["pool", "50 m", "You told it · 01-14"], ["strokes", "Freestyle", "You told it · 01-14"], ["equipment", "None", "You told it · 01-14"], ["level", "Regular swimmer", "You told it · 01-14"], ["distance", "800 m", "You told it · 01-15"],
      ]);
      for (const id of ["strokes", "equipment", "level", "distance"]) expect(row(model, "Swimming", id)!.edit, id).toEqual(edit);
      // Where the database has no place for it, there is nothing to change.
      expect(row(page({ swimProfile: { available: false, profile: null } }), "Swimming", "strokes")).toEqual({ id: "strokes", label: "Strokes", value: null, basis: null });
      // What they told the coach later than the profile holds is the pool, and a fact the profile lacks is the plan's.
      const told = { ...baseIntake, swimming: { pool: { value: "25 m", lengthM: 25, provenance: "reported", reportedOn: "2027-01-16" } } };
      expect(row(page({ intake: told, swimProfile: { available: true, profile: kept } }), "Swimming", "pool")).toMatchObject({ value: "25 m", basis: "You told it · 01-16" });
      const plan = swimPlanRows({ start: "2027-01-18", weeks: 2 }).swim_plans[0]!;
      const partial = row(page({ swimPlan: plan, swimProfile: { available: true, profile: { version: 1, experience: kept.experience! } } }), "Swimming", "equipment")!;
      expect(partial).toMatchObject({ value: "Kickboard, Pull buoy", basis: "From your swim plan", edit: { kind: "swim", equipment: ["kickboard", "pull_buoy"], strokes: ["freestyle", "backstroke"], experience: "regular", comfortableMetres: null } });
    });

    it("is the weekly time they gave, and says it was never told, with what the plan uses, when they did not", () => {
      expect(row(page(), "Time", "weekly")).toMatchObject({ value: null, edit: { kind: "weekly", hours: null } });
      const stated = structuredClone(roadmap);
      headOf(stated.roadmap).statedWeeklyMinutes = 480;
      expect(row(page({ roadmap: stated }), "Time", "weekly")).toEqual({ id: "weekly", label: "Weekly time", value: "Up to 8 h", basis: "You told it", edit: { kind: "weekly", hours: 8 } });
    });

    it("has what a form needs to change or take back each day away and each session limit they told it", () => {
      const told = { ...baseIntake, sessionLimits: [{ modality: "swim", maxMinutes: 45, provenance: "reported" }, { modality: "bike", maxMinutes: 90, days: ["Sat", "Sun"], provenance: "reported" }], unavailable: [{ from: "2027-01-24", until: "2027-01-31", provenance: "reported" }, { modality: "swim", from: "2027-02-02", until: "2027-02-02", provenance: "reported" }] };
      const model = page({ intake: told });
      const away = rows(model, "Time").filter((entry) => entry.label === "Away");
      expect(away.map((entry) => entry.edit)).toEqual([{ kind: "away", modality: null, from: "2027-01-24", until: "2027-01-31" }, { kind: "away", modality: "swim", from: "2027-02-02", until: "2027-02-02" }]);
      expect(away.map((entry) => entry.remove!.tells)).toEqual([[{ kind: "clear-unavailable", from: "2027-01-24", until: "2027-01-31" }], [{ kind: "clear-unavailable", from: "2027-02-02", until: "2027-02-02", modality: "swim" }]]);
      expect(row(model, "Time", "limit-swim")).toMatchObject({ edit: { kind: "limit", modality: "swim", maxMinutes: 45, days: [] }, remove: { tells: [{ kind: "clear-limit", modality: "swim" }] } });
      expect(row(model, "Time", "limit-bike-SatSun")).toMatchObject({ value: "Cycling up to 90 min on Sat, Sun", remove: { tells: [{ kind: "clear-limit", modality: "bike", days: ["Sat", "Sun"] }] } });
    });

    it("distinguishes temporary limits from standing ones in the label and edit and remove actions", () => {
      const base = { modality: "swim", provenance: "reported", maxMinutes: 60 };
      const dates = { from: "2027-01-19", until: "2027-01-22" };
      const model = page({ intake: { ...baseIntake, sessionLimits: [base, { ...base, maxMinutes: 30, ...dates }] } });
      const limits = rows(model, "Time").filter((entry) => entry.edit?.kind === "limit");
      expect(new Set(limits.map((limit) => limit.id)).size).toBe(2);
      expect(limits[1]).toMatchObject({ value: expect.stringMatching(/30.*01-19.*01-22/), edit: dates,
        remove: { tells: [{ kind: "clear-limit", modality: "swim", ...dates }] } });
    });

    it("has the session limits and the days away they told it that have not ended, and none that have", () => {
      const told = { ...baseIntake, sessionLimits: [{ modality: "swim", maxMinutes: 45, provenance: "reported" }], unavailable: [{ from: "2027-01-24", until: "2027-01-31", provenance: "reported" }, { from: "2026-12-01", until: "2026-12-05", provenance: "reported" }] };
      const model = page({ intake: told });
      expect(row(model, "Time", "limit-swim")).toMatchObject({ value: "Swimming up to 45 min", basis: "You told it" });
      expect(rows(model, "Time").filter((entry) => entry.label === "Away").map((entry) => entry.value)).toEqual(["01-24 – 01-31"]);
    });

    it("can return running to the Coach even when the outside plan has no name or weekdays", () => {
      const told = { ...baseIntake, externalPrograms: [{ modality: "run", provenance: "reported" }] };
      const runs = row(page({ intake: told }), "In your week", "runs")!;
      expect(runs.edit).toMatchObject({ kind: "runs", external: true, source: null, days: [] });
      const own = applyTell(told, runs.remove!.tells[0]!, "2027-01-17");
      expect(own.externalPrograms).toBeUndefined();
      const preferred = applyTell(own, { kind: "run-schedule", days: [{ day: "Tue" }] }, "2027-01-17");
      expect(row(page({ intake: preferred }), "In your week", "runs")?.edit).toMatchObject({
        external: false, days: [{ day: "Tue", kind: null }],
      });
    });

    it("has the runs another coach sets, and the injuries on their list with when they started", () => {
      const told = { ...baseIntake, runSchedule: { provenance: "reported", source: "Runna", days: [{ day: "Wed", kind: "quality" }, "Sat"] } };
      expect(row(page({ intake: told }), "In your week", "runs")).toMatchObject({
        value: expect.stringContaining("Runna"),
        edit: { kind: "runs", external: true, source: "Runna", days: [{ day: "Wed", kind: "quality" }, { day: "Sat", kind: null }] },
        remove: { tells: [{ kind: "clear-run-schedule" }] },
      });
      const injury: ActiveInjury = { id: "i1", region: "knee", kind: "Knee strain", severity: "moderate", side: "left", muscles: [], startedOn: "2027-01-12T10:00:00Z" };
      const listed = page({ injuries: [injury] }).details.find((group) => group.title === "Injuries")!.rows[0]!;
      expect(listed).toMatchObject({ label: "Left knee strain", value: "Moderate", basis: "You told it · 01-12", edit: { kind: "injury", id: "i1", severity: "moderate" }, remove: { label: "Healed", tells: [{ kind: "injury-resolved", id: "i1" }] } });
      expect(page().details.find((group) => group.title === "Injuries")).toBeUndefined();
    });

    it("has every other thing they told it, each with what changes or takes it back: regular sessions, classes, what they want of a sport, what they cannot do, who they are, and notes", () => {
      const told = {
        ...baseIntake,
        commitments: [{ modality: "mobility", minutesPerWeek: 75, what: "gymnastics class, Wednesday evening", held: true, provenance: "reported" }, { modality: "swim", minutesPerWeek: 80, provenance: "reported" }],
        watchClassification: [{ sport: "indoor_cardio", otherwise: "hyrox", provenance: "reported", classes: [{ name: "gymnastics", weekday: "Wed", from: "17:00", to: "23:00" }] }],
        focus: [{ modality: "swim", stance: "maintain", until: "2027-03-01", provenance: "reported", reportedOn: "2027-01-10" }],
        avoid: [{ label: "overhead pressing", slugs: ["overhead-press"], provenance: "reported" }],
        athlete: { sex: "male", birthYear: 1988, heightCm: 185, trainingYears: 20, trainingBackground: "weight lifting", provenance: "reported" },
        goals: { ...(baseIntake as { goals?: object }).goals, constraints: [{ text: "no training before 7", provenance: "reported", reportedOn: "2027-01-11" }] },
      };
      const model = page({ intake: told });
      expect(row(model, "In your week", "commitment-mobility-gymnastics-class-wednesday-evening")).toMatchObject({ value: "75 min a week", basis: "Gymnastics class, Wednesday evening · Every week · You told it", edit: { kind: "commitment", held: true }, remove: { tells: [{ kind: "clear-commitment", modality: "mobility", what: "gymnastics class, Wednesday evening" }] } });
      expect(row(model, "In your week", "commitment-swim")).toMatchObject({ value: "80 min a week", edit: { kind: "commitment", what: null, held: false } });
      expect(row(model, "In your week", "class-gymnastics-Wed")).toMatchObject({ label: "Gymnastics", value: "Wed 17:00–23:00", edit: { kind: "class", sport: "indoor_cardio" }, remove: { tells: [{ kind: "clear-class", name: "gymnastics", weekday: "Wed" }] } });
      expect(model.details.find((group) => group.title === "In your week")!.adds!.map((add) => add.form.kind)).toEqual(["runs", "commitment", "class"]);
      expect(row(model, "What you want", "stance-swim")).toMatchObject({ value: "Keep where it is until 03-01", edit: { kind: "stance", stance: "maintain", until: "2027-03-01" }, remove: { tells: [{ kind: "clear-focus", modality: "swim" }] } });
      expect(row(model, "Cannot do", "avoid-overhead-pressing")).toMatchObject({ label: "Overhead pressing", value: "No end date", remove: { tells: [{ kind: "clear-avoid", label: "overhead pressing" }] } });
      expect(row(model, "You", "you")).toMatchObject({ value: "Male, born 1988, 185 cm", edit: { kind: "you", sex: "male", birthYear: 1988, heightCm: 185, trainingYears: 20, trainingBackground: "weight lifting" } });
      expect(row(model, "You", "history")).toMatchObject({ value: "20 years, Weight lifting" });
      expect(row(model, "Notes", "note-0")).toMatchObject({ value: "no training before 7", remove: { tells: [{ kind: "clear-note", text: "no training before 7" }] } });
      // What was never told is shown as that, and can be added.
      const bare = page();
      expect(row(bare, "You", "you")).toMatchObject({ value: null, edit: { kind: "you" } });
      expect(bare.details.find((group) => group.title === "In your week")!.adds!.map((add) => add.form.kind)).toEqual(["runs", "commitment"]);
    });

    it("shows a class they leave out of their plan as that, starts its form from that, and has no regular minutes left for it", () => {
      const told = {
        ...baseIntake,
        commitments: [{ modality: "mobility", minutesPerWeek: 75, what: "gymnastics class, Wednesday evening", held: true, provenance: "reported" }, { modality: "swim", minutesPerWeek: 80, provenance: "reported" }],
        watchClassification: [{ sport: "indoor_cardio", otherwise: "hyrox", provenance: "reported", classes: [{ name: "gymnastics", weekday: "Wed", from: "17:00", to: "23:00" }] }],
      };
      const counted = row(page({ intake: told }), "In your week", "class-gymnastics-Wed")!;
      const leftIntake = applyTell(told, { kind: "class", name: "gymnastics", weekday: "Wed", from: "17:00", to: "23:00", ignored: true }, "2027-01-17");
      const left = page({ intake: leftIntake });
      expect(counted.edit).toMatchObject({ kind: "class", ignored: false });
      expect(row(left, "In your week", "class-gymnastics-Wed")).toMatchObject({ label: "Gymnastics", value: "Wed 17:00–23:00", edit: { kind: "class", ignored: true }, remove: { tells: [{ kind: "clear-class", name: "gymnastics", weekday: "Wed" }] } });
      expect(row(left, "In your week", "class-gymnastics-Wed")!.basis).not.toBe(counted.basis);
      expect(left.details.find((group) => group.title === "In your week")!.rows.map((entry) => entry.id)).toEqual(["commitment-swim", "class-gymnastics-Wed"]);
    });
  });
});
