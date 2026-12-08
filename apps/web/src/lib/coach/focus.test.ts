import { describe, expect, it, vi } from "vitest";
import { headOf } from "./accepted-roadmap";
import { describeFocus, focusFactsOf, focusFromIntake, focusUntilOf, outcomeOf, sportPlanOf, unbuiltFocus } from "./focus";
import { withFocus } from "./focus-skeleton";
import { athleteSkeleton } from "./athlete-skeleton";
import { sportsOf } from "./season-page";
import { intakeToLedger } from "./intake";
import { consider, readReply, REDRAW_FAILED, SWIM_PLAN_RUNNING } from "./reply";
import { AS_OF, intake, raw, roadmap, roadmapFor, weeks } from "./reply-fixtures";
import { reconcileCandidate, type RoadmapCandidate } from "./roadmap-candidate";
import { roadmapBrief } from "./roadmap-ask";
import { applyTell, TellError, type Tell } from "./tell";
import { undoneState, undoPlanOf } from "./undo";
import { parseTells, tellBrief } from "./tell-interpret";
import type { CoachResult } from "./provider";
import type { Ask } from "./week-run";

const head = headOf(roadmap.roadmap);
const candidate: RoadmapCandidate = { id: "c", phases: head.intents };
const swimmingBy = (facts: typeof head.facts, text = candidate) => reconcileCandidate(text, facts).skeleton.weeks.map((week) => week.minutes.swim);
const minutesOf = (stance: Parameters<typeof applyTell>[1], from = intake) => applyTell(from, stance, AS_OF);
const result = (text: string): CoachResult => ({ text, inputTokens: 100, outputTokens: 20, costUsd: 0.01, requestId: null, manifest: {} as CoachResult["manifest"] });

describe("what the athlete wants of a sport, as they tell it", () => {
  const swim: Tell = { kind: "focus", modality: "swim", stance: "build" };

  it("is kept as reported and dated, replaces what they said of the same sport, and leaves the record it was given as it was", () => {
    const frozen = structuredClone(intake);
    const told = minutesOf(swim);
    expect(intake).toEqual(frozen);
    expect(told["focus"]).toEqual([{ modality: "swim", stance: "build", provenance: "reported", reportedOn: AS_OF }]);
    const both = applyTell(minutesOf({ kind: "focus", modality: "run", stance: "maintain" }), { kind: "focus", modality: "swim", stance: "pause" }, "2027-01-18");
    expect(focusFromIntake(both).map((focus) => [focus.modality, focus.stance, focus.on])).toEqual([["run", "maintain", AS_OF], ["swim", "pause", "2027-01-18"]]);
    expect(focusFactsOf(both)).toEqual({ run: "maintain", swim: "pause" });
  });

  it("says why when it cannot be taken: the same stance again, a stance that is not one, a sport that was never set", () => {
    expect(() => applyTell(minutesOf(swim), swim, AS_OF)).toThrow("Swimming is already set to build.");
    expect(() => minutesOf({ kind: "focus", modality: "swim", stance: "grow" as never })).toThrow(TellError);
    expect(() => minutesOf({ kind: "focus", modality: "golf" as never, stance: "build" })).toThrow(TellError);
    expect(() => minutesOf({ kind: "clear-focus", modality: "swim" })).toThrow("You haven't said what you want of swimming.");
  });

  it("is taken away by clearing it, and the record holds no focus once none is left", () => {
    const cleared = applyTell(minutesOf(swim), { kind: "clear-focus", modality: "swim" }, AS_OF);
    expect(cleared).not.toHaveProperty("focus");
  });

  it("is read from the interpreter's change, and a change that is not a sport and a stance is not taken", () => {
    expect(parseTells(JSON.stringify({ changes: [{ kind: "focus", modality: "swim", stance: "build" }, { kind: "clear-focus", modality: "run" }] }))).toMatchObject({ tells: [swim, { kind: "clear-focus", modality: "run" }] });
    const bad = parseTells(JSON.stringify({ changes: [{ kind: "focus", modality: "swim" }, { kind: "focus", modality: "triathlon", stance: "build" }, { kind: "clear-focus" }] }));
    expect(bad).toMatchObject({ tells: [] });
    expect("unclear" in bad && bad.unclear).toHaveLength(3);
  });

  it("is in what the interpreter is given of what the coach holds, so that a stance told again is read as a change of it", () => {
    const brief = tellBrief("Pause swimming", AS_OF, { events: [], sessionLimits: [], avoid: [], focus: [{ modality: "swim", stance: "build" }] });
    expect(brief.training).toMatchObject({ state: { focus: [{ modality: "swim", stance: "build" }] } });
    expect(JSON.stringify(tellBrief("x", AS_OF, { events: [], sessionLimits: [], avoid: [] }))).not.toContain("focus");
  });

  it("is in what the coach remembers of the athlete, in a sentence that says which sport and what they want of it", () => {
    const told = minutesOf(swim);
    const memory = intakeToLedger(told, AS_OF).filter((entry) => entry.topic === "preference").map((entry) => (entry.data as { text: string }).text);
    expect(memory).toContain(`${describeFocus(swim)}, as told on ${AS_OF}`);
    expect(describeFocus({ modality: "run", stance: "maintain" })).toBe("the athlete wants to keep running where it is");
  });
});

describe("the weeks a season comes to for what the athlete wants of a sport (DC-K4: what they stated is held to, in the open)", () => {
  const facts = head.facts;

  it("has nothing in a sport they put down but what is held in it, and the same proposal keeps its swimming for an athlete who did not", () => {
    expect(swimmingBy(facts).every((minutes) => minutes > 0)).toBe(true);
    expect(swimmingBy({ ...facts, focus: { swim: "pause" } })).toEqual(weeks.map(() => 0));
    expect(swimmingBy({ ...facts, held: { swim: 30 }, focus: { swim: "pause" } })).toEqual(weeks.map(() => 30));
  });

  it("holds a sport they keep where it is to where it is now, and leaves a sport they said nothing of alone", () => {
    const run = (focus: typeof facts.focus) => reconcileCandidate(candidate, { ...facts, ...(focus ? { focus } : {}) }).skeleton.weeks.map((week) => week.minutes.run);
    const start = head.skeleton.baseline.run;
    expect(Math.max(...run(undefined))).toBeGreaterThan(start);
    expect(Math.max(...run({ run: "maintain" }))).toBeLessThanOrEqual(start);
    // Running kept where it is does not change what swimming is.
    expect(reconcileCandidate(candidate, { ...facts, focus: { run: "maintain" } }).skeleton.weeks.map((week) => week.minutes.swim)).toEqual(swimmingBy(facts));
  });

  it("holds a sport that was not the one it was written against: strength kept where it is, running put down", () => {
    const strength = reconcileCandidate(candidate, { ...facts, focus: { strength: "maintain" } }).skeleton.weeks.map((week) => week.minutes.strength);
    expect(Math.max(...strength)).toBeLessThanOrEqual(head.skeleton.baseline.strength);
    const run = reconcileCandidate(candidate, { ...facts, focus: { run: "pause" } }).skeleton.weeks.map((week) => week.minutes.run);
    expect(run.every((minutes) => minutes === 0)).toBe(true);
  });

  it("says in the record that a week was held to what they asked, with what the proposal had asked for", () => {
    const { reconciled } = reconcileCandidate(candidate, { ...facts, focus: { swim: "pause" } });
    expect(reconciled.filter((entry) => entry.because === "your focus" && entry.modality === "swim").length).toBeGreaterThan(0);
    expect(reconciled.find((entry) => entry.because === "your focus")).toMatchObject({ proposed: expect.any(Number), used: 0 });
    expect(reconcileCandidate(candidate, facts).reconciled.some((entry) => entry.because === "your focus")).toBe(false);
  });

  it("does not hold a sport they asked to build: it is warned of when the weeks do not build it, and not when they do", () => {
    const flat = reconcileCandidate(candidate, { ...facts, focus: { swim: "build", run: "build" } }).skeleton;
    expect(unbuiltFocus({ swim: "build", run: "build" }, flat, facts.start)).toEqual(["Swimming stays at 80 min a week, though you asked to build it."]);
    expect(unbuiltFocus({ swim: "maintain" }, flat, facts.start)).toEqual([]);
  });
});

describe("what the plan comes to for a sport, said plainly", () => {
  const day = (ymd: string) => `on ${ymd}`;
  const skeleton = reconcileCandidate(candidate, head.facts).skeleton;

  it("is where it starts and where it gets to when it rises, and that it stays when it does not", () => {
    const run = sportPlanOf(skeleton, "run", head.facts.start);
    expect(run).toMatchObject({ now: 90, peakWeek: expect.any(String) });
    expect(outcomeOf("build", run, 0, day)).toEqual({ text: `90 \u2192 ${run.peak} min a week by on ${run.peakWeek}`, misses: false });
    const swim = sportPlanOf(skeleton, "swim", head.facts.start);
    expect(swim.peakWeek).toBeNull();
    expect(outcomeOf("build", swim, 0, day)).toEqual({ text: "Stays at 80 min a week", misses: true });
    expect(outcomeOf("maintain", swim, 0, day)).toEqual({ text: "Stays at 80 min a week", misses: false });
  });

  it("is none for a sport they put down, or only what is fixed in their week, and a miss when more than that is planned", () => {
    expect(outcomeOf("pause", { now: 0, peak: 0, peakWeek: null }, 0, day)).toEqual({ text: "None planned", misses: false });
    expect(outcomeOf("pause", { now: 30, peak: 30, peakWeek: null }, 30, day)).toEqual({ text: "Only the 30 min a week that is fixed in your week", misses: false });
    expect(outcomeOf("pause", { now: 30, peak: 45, peakWeek: null }, 30, day).misses).toBe(true);
  });
});

describe("telling the coach what to focus on moves the season, drawn again by the coach and held to what they said", () => {
  const build: Tell = { kind: "focus", modality: "swim", stance: "build" };
  const pause: Tell = { kind: "focus", modality: "swim", stance: "pause" };
  /** The whole season written again, with swimming asked for at `swim` minutes by the end of each building phase. */
  const drawn = (swim: (phase: RoadmapCandidate["phases"][number]) => number | undefined): { candidate: RoadmapCandidate; because: { athleteSaid: string } } => ({
    candidate: { id: "c2", phases: head.intents.map((phase) => ({ ...phase, targets: { ...phase.targets, ...(swim(phase) !== undefined ? { swim: swim(phase)! } : {}) } })), assumptions: [], tradeoffs: ["Swimming is the focus."] },
    because: { athleteSaid: "Focus on swimming" },
  });

  it("needs the coach to draw the season again, as an event that moved does, and is blocked when nobody can", () => {
    expect(consider({ raw, intake, roadmap, tells: [build], today: AS_OF })).toMatchObject({ effect: "blocked", blocked: REDRAW_FAILED, redraw: true });
  });

  it("is the next season with swimming put down when the coach writes it so, and holds it there even when the coach writes swimming back in", () => {
    for (const swim of [(): number => 0, (phase: RoadmapCandidate["phases"][number]): number => (phase.role === "build" ? 100 : 60)]) {
      const considered = consider({ raw, intake, roadmap, tells: [pause], today: AS_OF, redraw: drawn(swim) });
      expect(considered).toMatchObject({ effect: "revision", blocked: null, taken: [pause] });
      const now = headOf(considered.revised!.roadmap);
      expect(now.facts.focus).toEqual({ swim: "pause" });
      expect(now.skeleton.weeks.map((week) => week.minutes.swim)).toEqual(weeks.map(() => 0));
      expect(considered.told["focus"]).toEqual([expect.objectContaining({ modality: "swim", stance: "pause" })]);
    }
  });

  it("builds swimming when the coach writes it rising, and warns when what it writes does not", () => {
    const rising = consider({ raw, intake, roadmap, tells: [build], today: AS_OF, redraw: drawn((phase) => (phase.role === "build" ? 100 : phase.targets.swim)) });
    expect(rising.effect).toBe("revision");
    expect(Math.max(...headOf(rising.revised!.roadmap).skeleton.weeks.map((week) => week.minutes.swim))).toBeGreaterThan(80);
    expect(rising.warnings.filter((text) => /though you asked to build it/.test(text))).toEqual([]);
    const flat = consider({ raw, intake, roadmap, tells: [build], today: AS_OF, redraw: drawn(() => undefined) });
    expect(flat.effect).toBe("revision");
    expect(flat.warnings).toContain("Swimming stays at 80 min a week, though you asked to build it.");
  });

  it("is warned of when a swim plan is still running that the swims it holds stay, and not when none is: varying only the plan", () => {
    const running = { ...raw, swim_plans: [{ id: "p", status: "active" }] };
    const redraw = drawn(() => 0);
    expect(consider({ raw: running, intake, roadmap, tells: [pause], today: AS_OF, redraw }).warnings).toContain(SWIM_PLAN_RUNNING);
    expect(consider({ raw: { ...raw, swim_plans: [{ id: "p", status: "finished" }] }, intake, roadmap, tells: [pause], today: AS_OF, redraw }).warnings).not.toContain(SWIM_PLAN_RUNNING);
    expect(consider({ raw: running, intake, roadmap, tells: [build], today: AS_OF, redraw: drawn(() => 100) }).warnings).not.toContain(SWIM_PLAN_RUNNING);
  });

  it("is put back with the season it moved, so that no stance is left on the record that the season was not drawn for", () => {
    const considered = consider({ raw, intake, roadmap, tells: [pause], today: AS_OF, redraw: drawn(() => 0) });
    const before = { intake, roadmap };
    const after = { intake: considered.told, roadmap: considered.revised! };
    const plan = undoPlanOf(before, after)!;
    expect(plan.remove).toContain("focus");
    const back = undoneState(after, plan)!;
    expect(back.intake).toEqual(intake);
    expect(headOf(back.roadmap!.roadmap).id).toBe(head.id);
  });

  it("is not a change to the season for a stance it already holds, and is nothing the season needs to be drawn again for", () => {
    const held = roadmapFor(minutesOf(pause));
    expect(consider({ raw, intake: minutesOf(pause), roadmap: held, tells: [pause], today: AS_OF })).toMatchObject({ effect: "none", taken: [] });
  });

  it("is asked of the coach with what they said it for, and is the coach's season to the athlete once it is read and drawn", async () => {
    const asked = vi.fn<Ask>(async () => result(JSON.stringify({ changes: [build] })));
    const redraw = vi.fn<Ask>(async () => result(JSON.stringify({ id: "c3", phases: drawn((phase) => (phase.role === "build" ? 100 : undefined)).candidate.phases, assumptions: [], tradeoffs: ["Swimming is the focus."] })));
    const outcome = await readReply({ raw, state: { intake, roadmap, shared: true }, said: "Focus on swimming", answering: null, ask: asked, askRedraw: redraw });
    expect(outcome.status).toBe("read");
    if (outcome.status !== "read") return;
    expect(outcome.considered).toMatchObject({ effect: "revision", reasons: ["Swimming is the focus."] });
    // The coach that draws the season is told what they want of the sport, as something they said.
    const sent = JSON.stringify(redraw.mock.calls[0]![0].prepared);
    expect(sent).toContain('"focus":[{"modality":"swim","stance":"build","basis":"stated"}]');
  });
});

describe("what the coach is told of a season it writes", () => {
  it("holds what they want of each sport, as stated, and nothing when they said nothing", () => {
    const input = { today: AS_OF, weeklyTime: { minutes: 480, stated: false }, sessionLimits: [], unavailable: [], athleteLongestRideMinutes: null };
    const told = roadmapBrief({ ...input, facts: { ...head.facts, focus: { swim: "build", run: "pause" } } });
    expect((told.training as { roadmap: { focus: unknown } }).roadmap.focus).toEqual([{ modality: "swim", stance: "build", basis: "stated" }, { modality: "run", stance: "pause", basis: "stated" }]);
    expect(JSON.stringify(roadmapBrief({ ...input, facts: head.facts }))).not.toContain('"focus"');
    // A stance that has a last day says so.
    const until = roadmapBrief({ ...input, facts: { ...head.facts, focus: { swim: "pause" }, focusUntil: { swim: "2027-03-14" } } });
    expect((until.training as { roadmap: { focus: unknown } }).roadmap.focus).toEqual([{ modality: "swim", stance: "pause", until: "2027-03-14", basis: "stated" }]);
  });
});

describe("a stance that lasts until a day (DC-K4: held to in the open, and let go of on its last day)", () => {
  const FEB = "2027-02-14";
  const pauseUntil: Tell = { kind: "focus", modality: "swim", stance: "pause", until: FEB };
  const facts = head.facts;

  it("is kept with its last day, replaces the stance of the same sport, and is read back as one: a build has none", () => {
    const told = minutesOf(pauseUntil);
    expect(told["focus"]).toEqual([{ modality: "swim", stance: "pause", until: FEB, provenance: "reported", reportedOn: AS_OF }]);
    expect(focusFromIntake(told)).toEqual([{ modality: "swim", stance: "pause", on: AS_OF, until: FEB }]);
    expect(focusUntilOf(told)).toEqual({ swim: FEB });
    expect(focusUntilOf(minutesOf({ kind: "focus", modality: "swim", stance: "pause" }))).toEqual({});
    // The last day of another sport is kept when one is told, and a day a build somehow holds is not read.
    const both = applyTell(told, { kind: "focus", modality: "run", stance: "maintain", until: "2027-03-01" }, AS_OF);
    expect(focusUntilOf(both)).toEqual({ swim: FEB, run: "2027-03-01" });
    expect(focusUntilOf({ focus: [{ modality: "swim", stance: "build", until: FEB, provenance: "reported", reportedOn: AS_OF }] })).toEqual({});
  });

  it("says why when it cannot be taken: a build with a last day, a day that has passed or is not one or is over a year off, and the same stance and day again; the same stance with another day is a change", () => {
    expect(() => minutesOf({ kind: "focus", modality: "swim", stance: "build", until: FEB })).toThrow("Only keeping a sport where it is, or putting it down, has an end date.");
    for (const until of ["2027-01-10", "2027-02-30", "next month", "2028-02-01"]) expect(() => minutesOf({ ...pauseUntil, until }), until).toThrow(TellError);
    expect(() => applyTell(minutesOf(pauseUntil), pauseUntil, AS_OF)).toThrow(`Swimming is already set to pause until ${FEB}.`);
    expect(focusUntilOf(applyTell(minutesOf(pauseUntil), { ...pauseUntil, until: "2027-03-01" }, AS_OF))).toEqual({ swim: "2027-03-01" });
    expect(focusUntilOf(applyTell(minutesOf(pauseUntil), { kind: "focus", modality: "swim", stance: "pause" }, AS_OF))).toEqual({});
  });

  it("is read from the interpreter's change, with the day as it gave it, and is in what it is given of what the coach holds", () => {
    expect(parseTells(JSON.stringify({ changes: [{ kind: "focus", modality: "swim", stance: "pause", until: FEB }] }))).toMatchObject({ tells: [pauseUntil] });
    const brief = tellBrief("x", AS_OF, { events: [], sessionLimits: [], avoid: [], focus: [{ modality: "swim", stance: "pause", until: FEB }] });
    expect(brief.training).toMatchObject({ state: { focus: [{ modality: "swim", stance: "pause", until: FEB }] } });
    expect(intakeToLedger(minutesOf(pauseUntil), AS_OF).map((entry) => (entry.data as { text?: string }).text)).toContain(`${describeFocus({ modality: "swim", stance: "pause", until: FEB })}, as told on ${AS_OF}`);
  });

  it("holds the weeks up to its last day and lets the sport go after it: the same proposal with and without the day, and held out on another sport", () => {
    const swim = (over: Partial<typeof facts>) => reconcileCandidate(candidate, { ...facts, ...over }).skeleton.weeks.map((week) => [week.weekStart, week.minutes.swim] as const);
    const without = swim({ focus: { swim: "pause" } });
    const until = swim({ focus: { swim: "pause" }, focusUntil: { swim: FEB } });
    const during = until.filter(([weekStart]) => weekStart <= FEB);
    expect(during.length).toBeGreaterThan(0);
    expect(during.every(([, minutes]) => minutes === 0)).toBe(true);
    // After it the sport comes back in the steps the weeks allow, and the season holds swimming again.
    const after = until.filter(([weekStart]) => weekStart > FEB);
    expect(after.some(([, minutes]) => minutes > 0)).toBe(true);
    expect(without.every(([, minutes]) => minutes === 0)).toBe(true);
    // A day before the season starts holds nothing, and one past its end holds all of it.
    expect(swim({ focus: { swim: "pause" }, focusUntil: { swim: "2020-01-01" } })).toEqual(swim({}));
    expect(swim({ focus: { swim: "pause" }, focusUntil: { swim: "2099-01-01" } })).toEqual(without);
    // Keeping running where it is, until a day: held up to it and not after.
    const run = (over: Partial<typeof facts>) => reconcileCandidate(candidate, { ...facts, ...over }).skeleton.weeks.map((week) => [week.weekStart, week.minutes.run] as const);
    const start = head.skeleton.baseline.run;
    const kept = run({ focus: { run: "maintain" }, focusUntil: { run: FEB } });
    expect(Math.max(...kept.filter(([weekStart]) => weekStart <= FEB).map(([, minutes]) => minutes))).toBeLessThanOrEqual(start);
    expect(Math.max(...kept.map(([, minutes]) => minutes))).toBeGreaterThan(start);
  });

  it("is a change the season has to be drawn again for when it is a new last day, and the season holds it", () => {
    const redraw = { candidate: { id: "c9", phases: head.intents, assumptions: [], tradeoffs: ["Swimming waits."] }, because: { athleteSaid: "No swimming until the 14th" } };
    const considered = consider({ raw, intake, roadmap, tells: [pauseUntil], today: AS_OF });
    expect(considered).toMatchObject({ effect: "blocked", blocked: REDRAW_FAILED, redraw: true });
    const drawn = consider({ raw, intake, roadmap, tells: [pauseUntil], today: AS_OF, redraw });
    expect(drawn.effect).toBe("revision");
    const now = headOf(drawn.revised!.roadmap);
    expect(now.facts).toMatchObject({ focus: { swim: "pause" }, focusUntil: { swim: FEB } });
    expect(now.skeleton.weeks.filter((week) => week.weekStart <= FEB).every((week) => week.minutes.swim === 0)).toBe(true);
    expect(now.skeleton.weeks.some((week) => week.weekStart > FEB && week.minutes.swim > 0)).toBe(true);
    // The same stance with another day is another change of what the season is for.
    const held = roadmapFor(minutesOf(pauseUntil));
    expect(consider({ raw, intake: applyTell(minutesOf(pauseUntil), { ...pauseUntil, until: "2027-03-01" }, AS_OF), roadmap: held, tells: [], today: AS_OF })).toMatchObject({ effect: "none" });
  });
});

describe("the season the code builds when the coach's proposal is not used holds to what they said of a sport", () => {
  const facts = { focus: {}, focusUntil: {} };
  const held = { swim: 20 };

  it("cuts a sport they put down to what is held and one they keep where it is to where they are, and gives none of it to another sport: varying only the stance", () => {
    const base = head.skeleton;
    expect(withFocus(base, facts, {})).toBe(base);
    const paused = withFocus(base, { focus: { swim: "pause" }, focusUntil: {} }, held);
    expect(paused.weeks.every((week) => week.minutes.swim === 20)).toBe(true);
    expect(paused.weeks.map((week) => week.minutes.run)).toEqual(base.weeks.map((week) => week.minutes.run));
    expect(paused.weeks.every((week, index) => week.total === base.weeks[index]!.total - (base.weeks[index]!.minutes.swim - 20))).toBe(true);
    const kept = withFocus(base, { focus: { run: "maintain" }, focusUntil: {} }, {});
    expect(Math.max(...kept.weeks.map((week) => week.minutes.run))).toBeLessThanOrEqual(base.baseline.run);
    expect(Math.max(...base.weeks.map((week) => week.minutes.run))).toBeGreaterThan(base.baseline.run);
    // A build changes nothing here.
    expect(withFocus(base, { focus: { swim: "build" }, focusUntil: {} }, {})).toBe(base);
  });

  it("holds only the weeks up to the stance's last day, and cuts the long ride of a week that has no riding left", () => {
    const base = head.skeleton;
    const until = base.weeks[3]!.weekStart;
    const paused = withFocus(base, { focus: { swim: "pause" }, focusUntil: { swim: until } }, {});
    expect(paused.weeks.map((week) => (week.weekStart <= until ? week.minutes.swim : null)).filter((minutes) => minutes !== null).every((minutes) => minutes === 0)).toBe(true);
    expect(paused.weeks.slice(4)).toEqual(base.weeks.slice(4));
    const noRide = withFocus(base, { focus: { bike: "pause" }, focusUntil: {} }, {});
    expect(noRide.weeks.every((week) => week.minutes.bike === 0 && week.longRide === undefined)).toBe(true);
  });

  it("is the athlete's skeleton for an athlete with a stance and the same for one without: the weeks they are shown start from it", () => {
    const options = { asOf: AS_OF };
    const free = athleteSkeleton(raw, intake, options);
    const told = athleteSkeleton(raw, minutesOf({ kind: "focus", modality: "swim", stance: "pause", until: "2027-02-14" }), options);
    expect(free.focusUntil).toEqual({});
    expect(told.focus).toEqual({ swim: "pause" });
    expect(told.focusUntil).toEqual({ swim: "2027-02-14" });
    expect(told.skeleton.weeks.filter((week) => week.weekStart <= "2027-02-14").every((week) => week.minutes.swim === 0)).toBe(true);
    expect(free.skeleton.weeks.filter((week) => week.weekStart <= "2027-02-14").some((week) => week.minutes.swim > 0)).toBe(true);
    expect(told.skeleton.weeks.filter((week) => week.weekStart > "2027-02-14")).toEqual(free.skeleton.weeks.filter((week) => week.weekStart > "2027-02-14"));
    // Held out of the sport it was written against: running kept where it is.
    const run = athleteSkeleton(raw, minutesOf({ kind: "focus", modality: "run", stance: "pause" }), options);
    expect(run.skeleton.weeks.every((week) => week.minutes.run === (free.held.run ?? 0))).toBe(true);
  });
});

describe("what the season page says of a stance that lasts until a day", () => {
  const day = (ymd: string) => ymd.slice(5);
  const told = (until?: string) => minutesOf({ kind: "focus", modality: "swim", stance: "pause", ...(until ? { until } : {}) });
  const swim = (intakeWith: Record<string, unknown>, from = head.facts.start) => sportsOf(head, intakeWith, from, day).find((sport) => sport.modality === "swim");

  it("says the day, from the week they are in, and shows no stance once its last day has passed: varying only the day", () => {
    expect(swim(told("2027-12-01"))).toMatchObject({ stance: "pause", plan: expect.stringContaining("until 12-01") });
    expect(swim(told(head.skeleton.weeks[2]!.weekStart))).toMatchObject({ stance: "pause", plan: expect.stringMatching(/^(None planned|\d+ min a week) until /) });
    expect(swim(told(), head.facts.start)).toMatchObject({ stance: "pause", plan: expect.not.stringContaining("until") });
    // Its last day was before the week they are in: the sport is the coach's again.
    expect(swim(told("2027-01-17"), "2027-01-25")?.stance).toBeNull();
  });
});
