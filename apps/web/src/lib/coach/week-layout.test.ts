import { describe, expect, it } from "vitest";
import { headOf } from "./accepted-roadmap";
import { CIRCUIT_AND_CARDIO_FORMAT, MOVEMENT_FORMAT } from "./parts-format";
import { MAX_CARDIO_MINUTES } from "../cardio/units";
import { fusedSessionsWithSources } from "./load-fusion";
import { loggedSessionOf } from "./layout-lived";
import { acceptedLayoutOf, AHEAD_WEEKS, checkLayout, layoutConflicts, layoutFits, layoutOf, layoutWarnings, MAX_LAYOUT_BYTES, MAX_REASON_CHARS, MAX_REASONS_KEPT, MAX_SESSION_MINUTES, mergeUnavailable, parseWeekLayout, retryTask, runDaysOf, statedFactsOf, WEEK_LAYOUT_SYSTEM, WEEK_LAYOUT_TASK, weekLayoutBrief, type DraftLayout, type LayoutFacts, type WeekLayout } from "./week-layout";
import { intake, roadmap } from "./reply-fixtures";
import { withSwimPlan } from "./swim-plan";
import { GUIDELINES, type HistorySession } from "./plan-guidelines";
import { isolatedPractice, practiceOf } from "./practice";
import { MODALITIES } from "./progression-eval";
import type { ModalityProgress } from "./modality-progress";
import { addDaysToYmd } from "../dates";
import { seedCatalog } from "./seed-catalog";
import { weekToRows } from "./coach-program";
import { activeInjuriesOf, avoidFromInjuries } from "./injuries";
import { weekLayout, weekLayoutFixture } from "@/app/dev/coach-preview/fixtures";

const WEEK = "2027-01-18";
const head = headOf(roadmap.roadmap);
const facts = (over: Partial<LayoutFacts> = {}): LayoutFacts => ({ weekStart: WEEK, unavailable: [], sessionLimits: [], externalRuns: false, ...over });
/** What a warning shows of the athlete's own figures and days: each of them, however it is said. */
const shows = (line: string | undefined, ...figures: (string | number)[]): void => {
  expect(line).toBeDefined();
  for (const figure of figures) expect(line!.toLowerCase()).toContain(String(figure).toLowerCase());
};

const session = (modality: string, minutes: number, intensity = "moderate", title = `${modality} session`) => ({ modality, title, minutes, intensity });
/** A week that honours everything a layout is held to, and sits within the conventions of the plan week (strength 125, running 90, swimming 80 minutes). */
const week = (over: Record<string, unknown[]> = {}): Record<string, unknown[]> => ({
  Mon: [session("strength", 60)], Tue: [session("swim", 40, "easy")], Wed: [session("run", 45)], Thu: [session("strength", 65)], Fri: [session("run", 45, "hard")], Sat: [session("swim", 40, "easy")], Sun: [], ...over,
});
const answer = (days: Record<string, unknown[]> = week(), reasons: unknown = ["Two runs, one of them hard."]) => JSON.stringify({ days, reasons });
/** A layout as it is kept, as a row holds it, to damage. */
type Copy = { weekStart: string; days: Record<string, Record<string, unknown>[]>; reasons?: unknown };
/** What the coach was given of the week, as far as the tests read it. */
type BriefWeek = { days: { day: string; over?: boolean }[]; events: Record<string, unknown>[]; [key: string]: unknown };
const weekOf = (brief: ReturnType<typeof weekLayoutBrief>) => (brief.training as { week: Record<string, unknown> }).week;
const drafted = (days: Record<string, unknown[]> = week(), reasons: unknown = []): DraftLayout => {
  const read = parseWeekLayout(answer(days, reasons));
  if (!("draft" in read)) throw new Error(read.errors.join(" "));
  return read.draft;
};
const refusedWith = (draft: DraftLayout, over: Partial<LayoutFacts> = {}): string[] => {
  const checked = checkLayout(draft, facts(over));
  if (checked.ok) throw new Error("accepted");
  return checked.reasons;
};

describe("reading the coach's answer as a layout", () => {
  it("DC-K4: an observation reaches only its intended week and adds no sessions or minutes", () => {
    const plan = structuredClone(head);
    const weekStart = addDaysToYmd(WEEK, 7);
    const followUp = { modality: "swim" as const, weekStart, criterion: "Compare rests on the same pool set." };
    const brief = (date: string) => weekOf(weekLayoutBrief({ head: plan, weekStart: date, today: date, unavailable: [], sessionLimits: [] }));
    const before = brief(weekStart);
    plan.intents[0]!.followUps = [followUp];
    expect(brief(WEEK)).not.toHaveProperty("followUps");
    expect(brief(weekStart)).toEqual({ ...before, followUps: { observeDuringPlannedWork: [followUp] } });
  });

  it("keeps the source of a session note and a reason through validation and storage", () => {
    const brief = weekLayoutBrief({ head, weekStart: WEEK, today: "2027-01-17", unavailable: [], sessionLimits: [] });
    const reply = answer(week({ Wed: [{ ...session("run", 45), note: "Part of {{runPlan0}}." }] }), ["Allow for {{strengthPlan0}}."]);
    const read = parseWeekLayout(reply, brief);
    if ("errors" in read) throw new Error(read.errors.join());
    const checked = checkLayout(read.draft, facts());
    if (!checked.ok) throw new Error(checked.reasons.join());
    const saved = layoutOf(JSON.parse(JSON.stringify(checked.layout)))!;
    expect(saved.evidence).toMatchObject([
      { field: "days.Wed.0.note", metric: "runPlan0", period: WEEK, value: head.skeleton.weeks[0]!.minutes.run },
      { field: "reasons.0", metric: "strengthPlan0", period: WEEK, unit: "min" },
    ]);
    expect(saved.days.Wed[0]?.note).toContain("running planned");
    expect(parseWeekLayout(reply.replace("runPlan0", "runPlan1"), brief)).toHaveProperty("errors");
    const mixed = parseWeekLayout(answer({ Wed: [
      { ...session("swim", 40), note: "{{swimPlan0}}" }, { ...session("run", 45), note: "{{runPlan0}}" },
    ] }), brief);
    if ("errors" in mixed) throw new Error(mixed.errors.join());
    expect(withSwimPlan(mixed.draft, { sessions: [] }).evidence).toMatchObject([{ field: "days.Wed.0.note", metric: "runPlan0" }]);
  });
  it("reads the days, their sessions and the reasons, and ignores what it was not asked for", () => {
    const read = parseWeekLayout(`Here you go: ${JSON.stringify({ days: { ...week(), Mon: [{ ...session("strength", 60), extra: "x" }] }, reasons: ["Why."], plan: "ignored" })} Thanks.`);
    expect("draft" in read && read.draft.days["Mon"]).toEqual([{ modality: "strength", title: "strength session", minutes: 60, intensity: "moderate" }]);
    expect("draft" in read && read.draft.reasons).toEqual(["Why."]);
  });

  it("keeps a note on a session and marks one that someone else sets", () => {
    const read = parseWeekLayout(answer({ Wed: [{ ...session("run", 45), note: " easy pace ", held: true }, { ...session("run", 30), held: "yes" }] }));
    expect("draft" in read && read.draft.days["Wed"]).toEqual([
      { modality: "run", title: "run session", minutes: 45, intensity: "moderate", note: "easy pace", held: true },
      { modality: "run", title: "run session", minutes: 30, intensity: "moderate" },
    ]);
  });

  it("reports an answer that is not a layout, and repairs nothing", () => {
    for (const text of ["no layout here", "{not json}", "[1]", JSON.stringify({ reasons: [] }), JSON.stringify({ days: [] }), JSON.stringify({ days: { Mon: "rest" } }), JSON.stringify({ days: { Mon: [{ modality: "run", minutes: 30, intensity: "easy" }] } })]) {
      expect(parseWeekLayout(text), text).toHaveProperty("errors");
    }
  });

  it("keeps a long reason and its verified reference through storage without cutting the conclusion", () => {
    const brief = weekLayoutBrief({ head, weekStart: WEEK, today: "2027-01-17", unavailable: [], sessionLimits: [] });
    const text = `${"Compare the prior training week. ".repeat(21)}{{strengthPlan0}}. Keep the longer rests.`;
    const read = parseWeekLayout(answer(week(), [text]), brief);
    if ("errors" in read) throw new Error(read.errors.join());
    const checked = checkLayout(read.draft, facts());
    if (!checked.ok) throw new Error(checked.reasons.join());
    const saved = layoutOf(JSON.parse(JSON.stringify(checked.layout)))!;
    expect(saved.reasons).toEqual([text.replace("{{strengthPlan0}}", saved.evidence![0]!.phrase)]);
  });

  it("keeps at most three bounded reasons, and a missing list of reasons is none", () => {
    const long = "x".repeat(MAX_REASON_CHARS + 50);
    const read = parseWeekLayout(answer(week(), [long, ...Array.from({ length: 8 }, (_, index) => `Reason ${index}.`), "   "]));
    expect(MAX_REASONS_KEPT).toBe(3);
    expect("draft" in read && read.draft.reasons).toHaveLength(3);
    expect("draft" in read && read.draft.reasons).toEqual(["Reason 0.", "Reason 1.", "Reason 2."]);
    expect(parseWeekLayout(JSON.stringify({ days: week() }))).toMatchObject({ draft: { reasons: [] } });
  });

  it("DC-K4: drops only optional ungrounded claims and keeps required explanations and workout conditions strict", () => {
    const brief = weekLayoutBrief({ head, weekStart: WEEK, today: WEEK, unavailable: [], sessionLimits: [] });
    const read = parseWeekLayout(JSON.stringify({ days: week(), reasons: [1, "{{invalid}}", "Allow for {{strengthPlan0}}."],
      departures: [{ guideline: "long-run", why: "{{runPlan0}} {{missing}}" }, { guideline: "week-rise", why: "Review {{runPlan0}}." }] }), brief);
    if ("errors" in read) throw new Error(read.errors.join());
    expect(read.draft.evidence?.map(({ field }) => field)).toEqual(["reasons.0", "departures.0.why"]);
    expect(read.draft.departures).toMatchObject([{ guideline: "week-rise" }]);
    expect(checkLayout(read.draft, facts({ explain: true })).ok).toBe(true);
    expect(checkLayout(drafted(week(), "Reduce intensity."), facts({ explain: true })).ok).toBe(true);
    const malformed = { explanation: "unreadable" };
    expect(checkLayout(drafted(week(), malformed), facts()).ok).toBe(true);
    expect(checkLayout(drafted(week(), malformed), facts({ explain: true })).ok).toBe(false);
    expect(checkLayout(drafted({}, [1]), facts()).ok).toBe(false);
    expect(parseWeekLayout(answer({ Tue: [{ ...session("run", 40), note: ["Only if comfortable."] }] }))).toHaveProperty("errors");
  });

  it("keeps the race link and its evidence ahead of excess reasons, but never an unsupported race claim", () => {
    const brief = weekLayoutBrief({ head, weekStart: WEEK, today: WEEK, unavailable: [], sessionLimits: [], reviewRace: true });
    const read = (why: string) => parseWeekLayout(JSON.stringify({ days: week(), reasons: ["First.", "Second.", "{{strengthPlan0}}"],
      raceApplication: { day: "Wed", title: "run session", why } }), brief);
    const parsed = read("Use {{runPlan0}} for rhythm.");
    if ("errors" in parsed) throw new Error(parsed.errors.join());
    const saved = layoutOf({ ...parsed.draft, weekStart: WEEK });
    expect(saved?.reasons).toEqual(["First.", "Second.", expect.stringContaining("for rhythm.")]);
    expect(saved?.evidence).toMatchObject([{ field: "raceApplication.why", metric: "runPlan0" }]);
    expect(saved?.racePractice).toMatchObject({ day: "Wed", title: "run session" });
    expect(read("{{missing}}")).toHaveProperty("errors");
  });
});

describe("what a layout is held to", () => {
  it("accepts a layout that honours what the athlete stated and what can be read, with no warning when it is near the plan's week", () => {
    const checked = checkLayout(drafted(), facts({ today: "2027-01-17", planned: { strength: 125, run: 90, hyrox: 5, swim: 80 } }));
    expect(checked).toMatchObject({ ok: true, warnings: [] });
    expect(checked.ok && checked.layout.days.Mon).toEqual([{ modality: "strength", title: "strength session", minutes: 60, intensity: "moderate" }]);
    expect(checked.ok && checked.layout.weekStart).toBe(WEEK);
  });

  it("refuses a day, a kind or a hardness that does not exist", () => {
    expect(refusedWith(drafted(week({ Funday: [session("run", 30)] })))).toEqual(['"Funday" is not a day of the week.']);
    expect(refusedWith(drafted(week({ Mon: [session("yoga", 30)] })))).toEqual(['Mon session 1: "yoga" is not a kind of training.']);
    expect(refusedWith(drafted(week({ Mon: [session("run", 30, "brutal")] })))).toEqual(['Mon session 1: "brutal" is not an intensity.']);
  });

  it("does not refuse a day that does not exist and has nothing in it", () => {
    expect(checkLayout(drafted(week({ Funday: [] })), facts()).ok).toBe(true);
  });

  it("keeps whole-minute limits separate from the seasonal long-ride target", () => {
    for (const minutes of [4, 721, 47.5, "45", null, 0, -30]) {
      expect(refusedWith(drafted(week({ Mon: [{ ...session("strength", 60), minutes }] }))), String(minutes)).toEqual(["Mon session 1: minutes are not a whole number from 5 to 720."]);
    }
    expect(checkLayout(drafted(week({ Tue: [session("swim", MAX_SESSION_MINUTES + 1)] })), facts()).ok).toBe(false);
    expect(checkLayout(drafted(week({ Mon: [session("strength", 5)], Tue: [session("bike", 480, "easy")] })), facts()).ok).toBe(true);
  });

  it("warns, and does not refuse, a session of more than 240 minutes, with both figures", () => {
    const checked = checkLayout(drafted(week({ Sat: [session("bike", 300, "easy")] })), facts());
    const long = checked.ok ? checked.warnings : [];
    expect(long).toHaveLength(1);
    shows(long[0], "Saturday", 300, 240);
    expect(checkLayout(drafted(week({ Sat: [session("bike", 240, "easy")] })), facts())).toMatchObject({ ok: true, warnings: [] });
  });

  it("refuses more than six sessions in a day, and warns of more than three", () => {
    const sessions = (count: number) => Array.from({ length: count }, () => session("mobility", 10, "easy"));
    expect(refusedWith(drafted(week({ Mon: sessions(7) })))).toEqual(["Mon has 7 sessions, at most 6."]);
    const six = checkLayout(drafted(week({ Mon: sessions(6) })), facts());
    expect(six.ok && six.warnings).toHaveLength(1);
    shows(six.ok ? six.warnings[0] : undefined, "Monday", 6, 3);
    expect(checkLayout(drafted(week({ Mon: sessions(3) })), facts())).toMatchObject({ ok: true, warnings: [] });
    const four = checkLayout(drafted(week({ Mon: sessions(4) })), facts());
    expect(four.ok && four.warnings).toHaveLength(1);
    shows(four.ok ? four.warnings[0] : undefined, "Monday", 4);
  });

  it("refuses a session before the athlete's own day, and none after it", () => {
    expect(refusedWith(drafted(), { today: "2027-01-20" })).toEqual(["Mon is before today.", "Tue is before today."]);
    expect(checkLayout(drafted(), facts({ today: "2027-01-18" })).ok).toBe(true);
    expect(checkLayout(drafted(week({ Mon: [], Tue: [] })), facts({ today: "2027-01-20" })).ok).toBe(true);
  });

  it("refuses a session on a day or of a kind the athlete said they cannot train, and only on those days (DC-K4: what they stated is not overruled)", () => {
    const draft = drafted();
    const thursday = [{ from: "2027-01-21", until: "2027-01-21" }];
    expect(refusedWith(draft, { unavailable: thursday })).toEqual(["Thu session 1: a strength session on a day the athlete said they cannot do it."]);
    // Varying one input: the same layout is accepted when the day is another one, or the kind is not in the layout that day, or the absence is not in the week.
    expect(checkLayout(draft, facts({ unavailable: [{ from: "2027-01-22", until: "2027-01-22", modality: "swim" }] })).ok).toBe(true);
    expect(checkLayout(draft, facts({ unavailable: [{ from: "2027-01-21", until: "2027-01-21", modality: "swim" }] })).ok).toBe(true);
    expect(checkLayout(draft, facts({ unavailable: [{ from: "2027-01-25", until: "2027-01-26" }] })).ok).toBe(true);
    // A kind they cannot do for the whole week is refused wherever it is.
    expect(refusedWith(draft, { unavailable: [{ from: WEEK, until: "2027-01-24", modality: "swim" }] })).toHaveLength(2);
  });

  it("refuses a session longer than a limit the athlete gave, on the days it applies to", () => {
    const draft = drafted();
    expect(refusedWith(draft, { sessionLimits: [{ modality: "strength", maxMinutes: 60 }] })).toEqual(["Thu session 1: a strength session of 65 min, the athlete can fit in 60."]);
    expect(checkLayout(draft, facts({ sessionLimits: [{ modality: "strength", maxMinutes: 60, days: ["Mon"] }] })).ok).toBe(true);
    expect(checkLayout(draft, facts({ sessionLimits: [{ modality: "swim", maxMinutes: 60 }] })).ok).toBe(true);
    expect(refusedWith(draft, { sessionLimits: [{ modality: "strength", maxMinutes: 60, days: ["Thu"] }] })).toHaveLength(1);
  });

  it("refuses a run the coach writes when someone else sets the athlete's runs, and allows one it places as held; when they are not set elsewhere it is allowed", () => {
    const draft = drafted();
    expect(refusedWith(draft, { externalRuns: true })).toEqual(["Wed session 1: a run was written, and the athlete's runs are set elsewhere.", "Fri session 1: a run was written, and the athlete's runs are set elsewhere."]);
    expect(checkLayout(draft, facts({ externalRuns: false })).ok).toBe(true);
    const held = drafted(week({ Wed: [{ ...session("run", 45), held: true }], Fri: [{ ...session("run", 45, "hard"), held: true }] }));
    expect(checkLayout(held, facts({ externalRuns: true })).ok).toBe(true);
  });

  it("refuses Coach-authored sessions for any outside-programmed modality and only keeps a placeholder with known volume on a stated day", () => {
    const externalPrograms = [{ modality: "swim" as const, days: ["Tue" as const], minutesPerWeek: 80, basis: "stated" as const }];
    const authored = drafted(week({ Tue: [session("swim", 40, "easy")], Sat: [] }));
    const refused = checkLayout(authored, facts({ externalPrograms }));
    expect(refused).toMatchObject({ ok: false, reasons: ["Tue session 1: swim was written, and the athlete has assigned it elsewhere."] });

    const placeholder = drafted(week({ Tue: [{ ...session("swim", 40, "easy"), held: true }], Sat: [] }));
    expect(checkLayout(placeholder, facts({ externalPrograms }))).toMatchObject({ ok: true, layout: { days: { Tue: [{ held: true }] } } });

    const unknownVolume = checkLayout(placeholder, facts({ externalPrograms: [{ modality: "swim", days: ["Tue"], basis: "unknown" }] }));
    expect(unknownVolume).toMatchObject({ ok: false, reasons: ["Tue session 1: swim was written, and the athlete has assigned it elsewhere."] });
    const unlistedDay = checkLayout(drafted(week({ Tue: [], Sat: [{ ...session("swim", 40, "easy"), held: true }] })), facts({ externalPrograms }));
    expect(unlistedDay).toMatchObject({ ok: false, reasons: ["Sat session 1: swim was written, and the athlete has assigned it elsewhere."] });

    for (const modality of MODALITIES.filter((kind) => kind !== "run")) {
      const authoredKind = drafted(week({ Mon: [session(modality, 40)], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] }));
      const check = checkLayout(authoredKind, facts({ externalPrograms: [{ modality, days: ["Mon"], minutesPerWeek: 40, basis: "stated" }] }));
      expect(!check.ok && check.reasons).toContain(`Mon session 1: ${modality} was written, and the athlete has assigned it elsewhere.`);
    }
  });

  describe("a session placed as held, which someone else sets", () => {
    const runs = (day = "Wed", over: Record<string, unknown> = {}) => drafted(week({ Wed: [], Fri: [], [day]: [{ ...session("run", 45), held: true, ...over }] }));
    const kept = (checked: ReturnType<typeof checkLayout>, day: "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun") => (checked.ok ? checked.layout.days[day] : []);

    it("is honoured for a run when someone else sets the athlete's runs and the day is one of theirs, and for no other day", () => {
      const external = { externalRuns: true, runDays: ["Wed", "Fri"] as const };
      expect(kept(checkLayout(runs("Wed"), facts(external)), "Wed")[0]).toMatchObject({ held: true });
      // The same held run on a day that is not one of theirs is a run the coach wrote, and is refused.
      expect(refusedWith(runs("Thu"), external)).toEqual(["Thu session 1: a run was written, and the athlete's runs are set elsewhere."]);
      // Varying only the days: a day the athlete said is theirs makes the same layout acceptable.
      expect(checkLayout(runs("Thu"), facts({ externalRuns: true, runDays: ["Thu"] })).ok).toBe(true);
    });

    it("is honoured on any day when the days are not checked, as when a layout is read again after it was accepted", () => {
      expect(kept(checkLayout(runs("Thu"), facts({ externalRuns: true })), "Thu")[0]).toMatchObject({ held: true });
    });

    it("is not honoured for a run when nobody else sets the athlete's runs: the run is kept without the flag", () => {
      expect(kept(checkLayout(runs("Wed"), facts({ externalRuns: false, runDays: ["Wed"] })), "Wed")).toEqual([{ modality: "run", title: "run session", minutes: 45, intensity: "moderate" }]);
    });

    it("is honoured for another kind only where something of it is held in every week, and is left off elsewhere", () => {
      const swim = drafted(week({ Tue: [{ ...session("swim", 40, "easy"), held: true }] }));
      expect(kept(checkLayout(swim, facts({ held: { swim: 40 } })), "Tue")[0]).toMatchObject({ held: true });
      for (const held of [undefined, {}, { swim: 0 }, { strength: 60 }]) {
        expect(kept(checkLayout(swim, facts(held ? { held } : {})), "Tue"), JSON.stringify(held)).toEqual([{ modality: "swim", title: "swim session", minutes: 40, intensity: "easy" }]);
      }
    });

    it("is still held to the days the athlete cannot train, their session limits and the bounds of a session", () => {
      const external = { externalRuns: true, runDays: ["Wed"] as const };
      expect(refusedWith(runs("Wed"), { ...external, unavailable: [{ from: "2027-01-20", until: "2027-01-20", modality: "run" }] })).toEqual(["Wed session 1: a run session on a day the athlete said they cannot do it."]);
      expect(refusedWith(runs("Wed"), { ...external, sessionLimits: [{ modality: "run", maxMinutes: 30 }] })).toEqual(["Wed session 1: a run session of 45 min, the athlete can fit in 30."]);
      expect(refusedWith(runs("Wed", { minutes: 721 }), external)).toEqual(["Wed session 1: minutes are not a whole number from 5 to 720."]);
    });
  });

    describe("a swim the swimming plan sets (DC-K4)", () => {
      const planned = (over: Record<string, unknown> = {}) => ({ ...session("swim", 45, "moderate", "Technique & base · 1325 m"), held: true, setBy: "swim_plan", steps: ["Warm-up: 100 m freestyle", "Main set: 20 × 50 m freestyle, steady, rest 25 s"], ...over });
      const swims = (over: Record<string, unknown> = {}): DraftLayout => ({ ...drafted(week({ Tue: [] })), days: { ...drafted(week({ Tue: [] })).days, Tue: [planned(over) as never] } });

      it("is kept held, marked and with its lines, whether or not anything is held in every week or the athlete's runs are set elsewhere", () => {
        for (const over of [{}, { held: { strength: 60 } }, { held: { swim: 45 } }]) {
          const checked = checkLayout(swims(), facts(over as Partial<LayoutFacts>));
          expect(checked.ok && checked.layout.days.Tue[0], JSON.stringify(over)).toMatchObject({ modality: "swim", held: true, setBy: "swim_plan", minutes: 45, steps: ["Warm-up: 100 m freestyle", "Main set: 20 × 50 m freestyle, steady, rest 25 s"] });
        }
      });

      it("is the plan's only when it is a held swim: the mark on a run, or on a swim that is not held, sets nothing", () => {
      const tuesday = (over: Record<string, unknown>) => { const checked = checkLayout(swims(over), facts()); return checked.ok ? checked.layout.days.Tue[0] : null; };
      expect(tuesday({ held: undefined })).toEqual({ modality: "swim", title: "Technique & base · 1325 m", minutes: 45, intensity: "moderate", steps: ["Warm-up: 100 m freestyle", "Main set: 20 × 50 m freestyle, steady, rest 25 s"] });
      expect(tuesday({ modality: "run" })).toEqual({ modality: "run", title: "Technique & base · 1325 m", minutes: 45, intensity: "moderate", steps: ["Warm-up: 100 m freestyle", "Main set: 20 × 50 m freestyle, steady, rest 25 s"] });
    });

    it("identifies a newly conflicting held swim and invalidates the open layout", () => {
      const planned = (checkLayout(swims(), facts()) as { layout: WeekLayout }).layout;
      const absent = { ...intake, unavailable: [{ from: "2027-01-19", until: "2027-01-19", modality: "swim", provenance: "reported" }] };
      const onDay = layoutConflicts(planned, head, absent, "2027-01-17");
      expect(onDay).toHaveLength(1);
      shows(onDay[0], "Tuesday");
      expect(layoutConflicts(planned, head, intake, "2027-01-17")).toEqual([]);
      const limited = { ...intake, sessionLimits: [{ modality: "swim", maxMinutes: 30, provenance: "reported" }] };
      const overLimit = layoutConflicts(planned, head, limited, "2027-01-17");
      expect(overLimit).toHaveLength(1);
      shows(overLimit[0], "Tuesday", 45, 30);
      expect(layoutFits(planned, head, absent, "2027-01-17")).toBe(false);
      expect(layoutFits(planned, head, limited, "2027-01-17")).toBe(false);
      const future = { ...intake, sessionLimits: [{ ...limited.sessionLimits[0]!, from: "2027-01-20", until: "2027-01-22" }] };
      expect(layoutFits(planned, head, future, "2027-01-17")).toBe(true);
      expect(layoutConflicts(planned, head, future, "2027-01-17")).toEqual([]);
      // A swim the coach wrote on the same day goes stale instead, since it can be written again somewhere else.
      const own = (checkLayout(drafted(week({ Tue: [session("swim", 40, "easy")] })), facts()) as { layout: WeekLayout }).layout;
      expect(layoutFits(own, head, absent, "2027-01-17")).toBe(false);
    });

    it("is not an answer when the coach said nothing of its own: the plan's swims alone are no layout, and with a reason they are", () => {
      const empty = (reasons: string[]) => withSwimPlan(drafted(week({ Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [] }), reasons), { sessions: [{ day: "Tue", date: "2027-01-19", title: "Technique & base · 1325 m", minutes: 45, intensity: "moderate", lines: ["Warm-up: 100 m freestyle"] }] });
      expect(refusedWith(empty([]))).toEqual(["The layout has no sessions and no reason for it."]);
      expect(checkLayout(empty(["No sessions of mine this week."]), facts()).ok).toBe(true);
    });

    it("is never read from what the coach wrote: the mark is not in a reply, and a plain swim with the mark kept off the draft has none", () => {
        const read = parseWeekLayout(answer(week({ Tue: [{ ...session("swim", 40, "easy"), held: true, setBy: "swim_plan", steps: ["200 m easy"] }] })));
        if (!("draft" in read)) throw new Error("not read");
        const tuesday = read.draft.days["Tue"]![0]!;
        expect(tuesday).not.toHaveProperty("setBy");
        expect(tuesday).toMatchObject({ held: true });
        // Without the mark the swim is the coach's: held only where something is held, and written with its own detail.
        const checked = checkLayout(read.draft, facts());
        expect(checked.ok && checked.layout.days.Tue[0]).toEqual({ modality: "swim", title: "swim session", minutes: 40, intensity: "easy", steps: ["200 m easy"] });
      });

      it("cannot override an explicit absence or time limit", () => {
        const absent = checkLayout(swims(), facts({ unavailable: [{ from: "2027-01-19", until: "2027-01-19", modality: "swim" }] }));
        expect(absent).toMatchObject({ ok: false, reasons: [expect.stringContaining("Tue")] });
        const limited = checkLayout(swims(), facts({ sessionLimits: [{ modality: "swim", maxMinutes: 30, days: ["Tue"] }] }));
        expect(limited).toMatchObject({ ok: false, reasons: [expect.stringMatching(/Tue.*45.*30/)] });
        expect(refusedWith(drafted(week({ Tue: [session("swim", 45, "easy")] })), { sessionLimits: [{ modality: "swim", maxMinutes: 30, days: ["Tue"] }] })).toEqual(["Tue session 1: a swim session of 45 min, the athlete can fit in 30."]);
      });

      it("counts both a plan swim and external swimming against available time (DC-K4)", () => {
        const base = week({ Tue: [] });
        const tight = (draft: DraftLayout, over: Partial<LayoutFacts> = {}) => { const checked = checkLayout(draft, facts({ statedWeeklyMinutes: 300, ...over })); return checked.ok ? checked.warnings.filter((line) => /own time/.test(line)) : ["refused"]; };
        // The plan's swim is put on the draft by code, so the draft is not read from a reply, which would drop the mark.
        const days = (tuesday: unknown): DraftLayout => { const rest = drafted({ ...base, Tue: [], Sat: [session("swim", 40, "easy")] }); return { ...rest, days: { ...rest.days, Tue: [tuesday as never] } }; };
        const own = tight(days(planned({ minutes: 120 })));
        expect(own).toEqual(["refused"]);
        expect(tight(days({ ...session("swim", 120, "easy"), held: true }), { held: { swim: 120 } })).toEqual(["refused"]);
      });
    });

  it("refuses a layout with no session and no reason for it, and accepts an empty week the coach explains", () => {
    expect(refusedWith(drafted({}))).toEqual(["The layout has no sessions and no reason for it."]);
    expect(refusedWith(drafted(week({ Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [] })))).toEqual(["The layout has no sessions and no reason for it."]);
    const explained = checkLayout(drafted({}, ["Nothing is laid out: you can't train this week."]), facts());
    expect(explained).toMatchObject({ ok: true, layout: { reasons: ["Nothing is laid out: you can't train this week."] } });
  });

  it("names every refusal and does not stop at the first", () => {
    const reasons = refusedWith(drafted(week({ Mon: [session("strength", 800)], Funday: [session("run", 30)] })), { unavailable: [{ from: "2027-01-19", until: "2027-01-19" }] });
    expect(reasons).toHaveLength(3);
  });
});

describe("what the athlete cannot train", () => {
  it("is the plan's absences and what they said since as one list, each absence once", () => {
    const a = { from: "2027-01-20", until: "2027-01-21", provenance: "reported" } as const;
    const b = { modality: "swim", from: "2027-01-22", until: "2027-01-22", provenance: "reported" } as const;
    expect(mergeUnavailable([a], [a, b])).toEqual([a, b]);
    expect(mergeUnavailable([], [])).toEqual([]);
  });
});

describe("what a layout is warned of", () => {
  const planned = { strength: 125, run: 90, hyrox: 5, swim: 80 };
  const warned = (days: Record<string, unknown[]>, over: Partial<LayoutFacts> = {}) => {
    const checked = checkLayout(drafted(days), facts({ planned, ...over }));
    if (!checked.ok) throw new Error(checked.reasons.join(" "));
    return checked.warnings;
  };

  it("does not say a modality is far from the plan's: the split by modality is a guide, and the layout is made from the sessions", () => {
    expect(warned(week({ Tue: [session("swim", 20, "easy")], Sat: [] }))).toEqual([]);
    expect(warned(week({ Tue: [], Sat: [] }))).toEqual([]);
    expect(warned(week({ Mon: [session("strength", 60), session("mobility", 20, "easy")] }), { planned: { ...planned, mobility: 0 } })).toEqual([]);
    // A lift much longer than the plan's strength minutes is a whole lift and not a warning, while the week as a whole is still held to the plan's total.
    expect(warned(week({ Thu: [session("strength", 100)], Sat: [] }))).toEqual([]);
  });

  it("says when the week is over the plan's total by more than a tenth, with both totals", () => {
    // 330 is a tenth over the plan's 300 and 331 is more.
    const days = (strength: number) => week({ Mon: [session("strength", 65), session("hyrox", 20, "easy")], Thu: [session("strength", strength)], Wed: [session("run", 50)], Fri: [session("run", 50, "hard")], Tue: [session("swim", 45, "easy")], Sat: [session("swim", 45, "easy")] });
    expect(warned(days(55))).toEqual([]);
    expect(warned(days(56))).toHaveLength(1);
    shows(warned(days(56))[0], 331, 300);
  });

  describe("of the season's longest ride in the week", () => {
    const rides = (minutes: number) => week({ Sat: [], Sun: [session("bike", minutes, "easy")] });
    const long = (days: Record<string, unknown[]>, over: Partial<LayoutFacts> = {}) => warned(days, { planned: { ...planned, bike: 130 }, longRide: 120, ...over }).filter((line) => /ride/.test(line));

    it("says when it is under four fifths of the season's, with both figures, and nothing at or over", () => {
      expect(long(rides(96))).toEqual([]);
      expect(long(rides(120))).toEqual([]);
      const short = long(rides(95));
      expect(short).toHaveLength(1);
      shows(short[0], 95, 120);
      // A week with no ride at all is said so.
      const none = long(week());
      expect(none).toHaveLength(1);
      shows(none[0], "no ride", 120);
    });

    it("is read against the season's figure and not a fixed one, and says nothing when the season has no long ride in the week", () => {
      expect(long(rides(95), { longRide: 100 })).toEqual([]);
      expect(long(rides(95), { longRide: 150 })).toHaveLength(1);
      expect(long(week(), { longRide: undefined })).toEqual([]);
    });

    it("is not said of a week that has begun, which may have had its ride, or of rides someone else sets", () => {
      const begun = week({ Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [session("bike", 60, "easy")] });
      expect(long(begun, { today: "2027-01-21" })).toEqual([]);
      expect(long(begun)).toHaveLength(1);
      expect(long(week(), { externalPrograms: [{ modality: "bike", days: ["Sun"], minutesPerWeek: 120, basis: "stated" }] })).toEqual([]);
    });
  });
  it("says it again from the middle of the week, against what is left of the plan's total and not the whole of it", () => {
    const ahead = week({ Mon: [], Tue: [], Wed: [], Thu: [session("strength", 65)], Fri: [session("run", 45, "hard")], Sat: [session("swim", 40, "easy")] });
    const total = (today: string) => warned(ahead, { today, planned: { strength: 60, run: 40, swim: 35 } });
    for (const today of ["2027-01-20", "2027-01-18"]) {
      expect(total(today)).toHaveLength(1);
      shows(total(today)[0], 150, 135);
    }
    expect(total("2027-01-20")).not.toEqual(total("2027-01-18"));
  });

  it("warns of hard sessions on consecutive days in the week's own days", () => {
    const warnings = warned(week({ Thu: [session("strength", 65, "hard")] }));
    expect(warnings).toHaveLength(1);
    shows(warnings[0], "Thursday", "Friday");
    expect(warned(week({ Thu: [session("strength", 65, "hard")], Fri: [session("run", 45, "moderate")] }))).toEqual([]);
  });

  it("warns of more than two hard sessions in the week, two that are not easy in one day, and no rest day, without a date", () => {
    const trained = { Mon: [session("strength", 60, "hard")], Wed: [session("run", 45, "hard")], Fri: [session("run", 45, "hard")], Sun: [session("mobility", 30, "easy")], Tue: [session("swim", 40), session("mobility", 30)] };
    const warnings = warned(week(trained));
    // Each is one warning of its own: the three hard sessions, the two that are not easy on Tuesday, and the seventh day with a session.
    expect(warnings.filter((line) => /\b3\b/.test(line))).toHaveLength(1);
    expect(warnings.filter((line) => line.includes("Tuesday"))).toHaveLength(1);
    expect(warnings.length - warned(week({ ...trained, Sun: [], Tue: [...trained.Tue, session("mobility", 30, "easy")] })).length).toBe(1);
    expect(warnings.join(" ")).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it("warns of a week with a session on every day with the coach's reason when it gave one, and asks nothing of the athlete", () => {
    const everyDay = week({ Sun: [session("mobility", 30, "easy")] });
    const [bare] = warned(everyDay);
    shows(bare, "no day off");
    expect(bare).not.toMatch(/tell me|can't train/i);
    const checked = checkLayout({ ...drafted(everyDay), departures: [{ guideline: "rest-day", why: "Your swim plan sets a swim on every day." }] }, facts({ planned }));
    expect(checked.ok && checked.warnings.filter((line) => line.includes("no day off"))).toEqual([`${bare} My reason: Your swim plan sets a swim on every day.`]);
    expect(warned(week({ Sun: [] }))).toEqual([]);
  });

  it("allows one hard session beyond what the events ask for before a week is more than the athlete usually has", () => {
    const hardWeek = (friday: "easy" | "hard") => week({ Mon: [session("strength", 60, "hard")], Wed: [session("bike", 60, "hard")], Fri: [session("run", 45, friday)], Sat: [session("hyrox", 40, "hard")], Sun: [] });
    const over = { planned: { ...planned, bike: 60, hyrox: 40 } };
    const many = (days: Record<string, unknown[]>, extra: Partial<LayoutFacts> = {}) => warned(days, { ...over, ...extra }).filter((line) => /hard sessions, more than/.test(line));
    expect(many(hardWeek("easy"))).toHaveLength(1);
    expect(many(hardWeek("easy"), { practice: { sessions: {}, quality: 2 } })).toEqual([]);
    expect(many(hardWeek("hard"), { practice: { sessions: {}, quality: 2 } })).toHaveLength(1);
  });

  it("warns of a sport with fewer sessions than the events ask, with the coach's reason when it gave one, and not once it has them", () => {
    const practice = { sessions: { bike: 2 }, quality: 0 };
    const [line] = warned(week(), { practice });
    shows(line, "0 rides", "at least 2 rides");
    const checked = checkLayout({ ...drafted(week()), departures: [{ guideline: "sport-frequency", why: "Your legs are carrying a race this week." }] }, facts({ planned, practice }));
    expect(checked.ok && checked.warnings.join(" ")).toContain(`${line} My reason: Your legs are carrying a race this week.`);
    const twice = week({ Tue: [session("swim", 40, "easy"), session("bike", 60, "easy")], Sat: [session("swim", 40, "easy"), session("bike", 60, "easy")] });
    expect(warned(twice, { practice, planned: { ...planned, bike: 120 } })).toEqual([]);
  });

  it("says each warning in the athlete's words and not in the checks'", () => {
    const trained = { Mon: [session("strength", 60, "hard"), session("run", 45, "hard"), session("swim", 40), session("mobility", 30)], Tue: [session("swim", 40), session("mobility", 30)], Wed: [session("run", 250, "hard")], Thu: [session("strength", 65, "hard")], Fri: [session("run", 45, "hard")], Sat: [session("swim", 40, "easy")], Sun: [session("mobility", 30, "easy")] };
    const lines = [...warned(week(trained)), ...weekLayoutFixture().warnings];
    expect(lines.length).toBeGreaterThan(8);
    for (const line of lines) expect(line, line).not.toMatch(/convention|guideline|laid out|the plan has|coaches|no reason given|season|\bpairs?\b|canonical|derived|mapped/i);
  });
  it("leaves the runs someone else sets out of the plan's total and the layout's, so that they are no part of the week's size", () => {
    const long = drafted(week({ Wed: [{ ...session("run", 120), held: true }], Fri: [{ ...session("run", 120), held: true }] }));
    const warnings = (externalRuns: boolean) => {
      const checked = checkLayout(long, facts({ planned, externalRuns }));
      if (!checked.ok) throw new Error(checked.reasons.join(" "));
      return checked.warnings;
    };
    expect(warnings(true)).toEqual([]);
    expect(warnings(false)).toHaveLength(1);
    shows(warnings(false)[0], 445, 300);
  });

  it("reads nothing against the plan when the plan week is not given", () => {
    const checked = checkLayout(drafted(week({ Tue: [session("swim", 200, "easy")] })), facts());
    expect(checked).toMatchObject({ ok: true, warnings: [] });
  });

  it("is the same warnings for a layout read back as for the one just checked", () => {
    const checked = checkLayout(drafted(week({ Thu: [session("strength", 65, "hard")] })), facts({ planned }));
    expect(checked.ok && layoutWarnings(checked.layout, { planned, externalRuns: false })).toEqual(checked.ok && checked.warnings);
  });

  describe("of what the athlete said", () => {
    const avoid = (label: string, extra: Record<string, unknown> = {}) => [{ label, ...extra }];

    it("says a session seems to ask for something they said they cannot do, in their own words, and does not refuse it", () => {
      const checked = checkLayout(drafted(week({ Mon: [{ ...session("strength", 60), title: "Deep squats and rows" }] })), facts({ avoid: avoid("deep squats") }));
      expect(checked).toMatchObject({ ok: true, warnings: [expect.stringMatching(/Monday.*"Deep squats and rows".*deep squats/)] });
    });

    it("reads a session's note too, and the movement patterns and slugs they named", () => {
      const note = checkLayout(drafted(week({ Thu: [{ ...session("strength", 65), note: "finish with box jumps" }] })), facts({ avoid: avoid("jumping", { patterns: ["box jumps"] }) }));
      expect(note.ok && note.warnings).toHaveLength(1);
      shows(note.ok ? note.warnings[0] : undefined, "Thursday", "jumping");
      const slug = checkLayout(drafted(week({ Mon: [{ ...session("strength", 60), title: "Back squat day" }] })), facts({ avoid: avoid("knee loading", { slugs: ["back-squat"] }) }));
      expect(slug.ok && slug.warnings).toHaveLength(1);
      shows(slug.ok ? slug.warnings[0] : undefined, "Monday", "Back squat day", "knee loading");
    });

    it("does not say it of a session that leaves the movement out, of one that is not in the window they gave, or of one that has nothing to do with it", () => {
      const days = week({ Mon: [{ ...session("strength", 60), title: "Upper body, no squats" }] });
      expect(checkLayout(drafted(days), facts({ avoid: avoid("squats") }))).toMatchObject({ ok: true, warnings: [] });
      const squats = week({ Mon: [{ ...session("strength", 60), title: "Squats" }] });
      expect(checkLayout(drafted(squats), facts({ avoid: avoid("squats", { until: "2027-01-17" }) }))).toMatchObject({ warnings: [] });
      expect(checkLayout(drafted(squats), facts({ avoid: avoid("squats", { from: "2027-01-19" }) }))).toMatchObject({ warnings: [] });
      expect(checkLayout(drafted(squats), facts({ avoid: avoid("squats", { from: "2027-01-18", until: "2027-01-18" }) }))).toMatchObject({ warnings: [expect.stringContaining("squats")] });
      expect(checkLayout(drafted(week()), facts({ avoid: avoid("squats") }))).toMatchObject({ warnings: [] });
    });

    it("DC-K4: 8h15 fits an eight-hour estimate but not an explicit eight-hour ceiling", () => {
      const draft = drafted(week({ Sat: [session("swim", 40, "easy"), session("bike", 200, "easy")] }));
      const planned = { strength: 125, swim: 80, run: 90, bike: 185 };
      expect(checkLayout(draft, facts({ planned }))).toMatchObject({ ok: true, warnings: [] });
      expect(checkLayout(draft, facts({ planned, statedWeeklyMinutes: 480 })).ok).toBe(false);
    });

    it("DC-K4: holds the week including external and completed work to stated availability", () => {
      expect(checkLayout(drafted(), facts({ statedWeeklyMinutes: 295 }))).toMatchObject({ ok: true, warnings: [] });
      expect(checkLayout(drafted(), facts({ statedWeeklyMinutes: 295, doneMinutes: { bike: 1 } })).ok).toBe(false);
      const held = drafted(week({ Wed: [{ ...session("run", 45), held: true }], Fri: [{ ...session("run", 45, "hard"), held: true }] }));
      expect(checkLayout(held, facts({ externalRuns: true, statedWeeklyMinutes: 295 }))).toMatchObject({ ok: true, warnings: [] });
      const heldOver = checkLayout(held, facts({ externalRuns: true, statedWeeklyMinutes: 180 }));
      expect(heldOver.ok).toBe(false);
      shows(!heldOver.ok ? heldOver.reasons[0] : undefined, 295, 180);
    });

    it("says nothing of either when the athlete said nothing", () => {
      expect(checkLayout(drafted(), facts({ avoid: [] }))).toMatchObject({ warnings: [] });
    });
  });
});

describe("what a layout is warned of against the athlete's own record", () => {
  const WEEK_DAY = (offset: number): string => addDaysToYmd(WEEK, offset);
  const weekHistory = (back: number, minutes: number): HistorySession[] => [0, 2, 4].map((day) => ({ day: WEEK_DAY(-7 * back + day), modality: "strength" as const, minutes: minutes / 3 }));
  // Eight weeks of 200 min with a lighter one among them; the 45 min run ten days before the week is in the third of them.
  const history: HistorySession[] = [200, 200, 200, 150, 200, 200, 155, 200].flatMap((minutes, index) => weekHistory(8 - index, minutes)).concat({ day: WEEK_DAY(-10), modality: "run", minutes: 45 });

  it("reads the departures the coach gave: a guideline that exists, with a reason, once", () => {
    const read = parseWeekLayout(JSON.stringify({
      days: week(), reasons: [],
      departures: [{ guideline: "week-rise", why: " Last week was cut short. " }, { guideline: "week-rise", why: "A second reason." }, { guideline: "no-such-guideline", why: "Unknown." }, { guideline: "long-run", why: "  " }, { guideline: "heavy-legs" }, "week-rise", { guideline: "lighter-week", why: "x".repeat(500) }],
    }));
    expect("draft" in read && read.draft.departures).toEqual([{ guideline: "week-rise", why: "Last week was cut short." }, { guideline: "lighter-week", why: "x".repeat(500) }]);
    const tooLong = [{ guideline: "week-rise", why: "x".repeat(501) }];
    expect(parseWeekLayout(JSON.stringify({ days: week(), reasons: [], departures: tooLong }))).not.toHaveProperty("draft.departures");
    for (const departures of [undefined, null, "week-rise", {}, []]) expect(parseWeekLayout(JSON.stringify({ days: week(), reasons: [], departures })), JSON.stringify(departures)).not.toHaveProperty("draft.departures");
  });

  it("does not refuse a week for departing from a guideline, and says with the athlete's figures where it departs, with no reason where the coach gave none", () => {
    const checked = checkLayout(drafted(), facts({ history }));
    expect(checked.ok && checked.warnings).toHaveLength(1);
    shows(checked.ok ? checked.warnings[0] : undefined, 295, 200);
  });

  it("warns of a lift taken above what it was last taken to while its sets have been falling, with no record of the athlete's sessions needed", () => {
    const press = (load: string) => drafted(week({ Mon: [{ ...session("strength", 60), parts: [{ kind: "movement", slug: "bench-press-flat", sets: 3, reps: 5, load, role: "main" }] }] }));
    const falling = { "bench-press-flat": 95 };
    const checked = checkLayout(press("100 kg"), facts({ fallingLifts: falling }));
    expect(checked.ok && checked.warnings).toHaveLength(1);
    shows(checked.ok ? checked.warnings[0] : undefined, "Bench press flat", 100, 95);
    expect(checkLayout(press("95 kg"), facts({ fallingLifts: falling }))).toMatchObject({ ok: true, warnings: [] });
    const reasoned = checkLayout({ ...press("100 kg"), departures: [{ guideline: "falling-lift", why: "It is a deload week." }] }, facts({ fallingLifts: falling }));
    // The reason comes after the same sentence.
    const plainLine = checked.ok ? checked.warnings[0]! : "";
    expect(reasoned.ok && reasoned.warnings[0]!.startsWith(plainLine)).toBe(true);
    expect(reasoned.ok && reasoned.warnings[0]).toContain("It is a deload week.");
  });

  it("shows the coach's reason beside the departure it answers, and not beside one it does not", () => {
    const answered = checkLayout({ ...drafted(), departures: [{ guideline: "week-rise", why: "Last week was cut short by travel." }] }, facts({ history }));
    const bare = checkLayout(drafted(), facts({ history }));
    const bareLine = bare.ok ? bare.warnings[0]! : "";
    expect(answered.ok && answered.warnings).toHaveLength(1);
    expect(answered.ok && answered.warnings[0]!.startsWith(bareLine)).toBe(true);
    expect(answered.ok && answered.warnings[0]).toContain("Last week was cut short by travel.");
    const other = checkLayout({ ...drafted(), departures: [{ guideline: "long-run", why: "Another guideline." }] }, facts({ history }));
    expect(other.ok && other.warnings).toEqual(bare.ok && bare.warnings);
  });

  it("says nothing of the guidelines when the week is within them, or when the athlete's record is not given", () => {
    expect(checkLayout(drafted(week({ Thu: [], Sat: [] })), facts({ history }))).toMatchObject({ ok: true, warnings: [] });
    expect(checkLayout(drafted(), facts())).toMatchObject({ ok: true, warnings: [] });
  });

  it("shows a run that someone else sets without asking the coach for a reason", () => {
    const set = drafted(week({ Wed: [{ ...session("run", 90), held: true }], Fri: [{ ...session("run", 45, "hard"), held: true }] }));
    const checked = checkLayout(set, facts({ history, externalRuns: true, runDays: ["Wed", "Fri"] }));
    const runs = checked.ok ? checked.warnings.filter((line) => line.includes("90")) : [];
    expect(runs).toHaveLength(1);
    shows(runs[0], 45, 90);
    // A reason the coach gives for a run it does not set is not put beside it.
    const reasoned = checkLayout({ ...set, departures: [{ guideline: "long-run", why: "A reason it was not asked for." }] }, facts({ history, externalRuns: true, runDays: ["Wed", "Fri"] }));
    expect(reasoned.ok && reasoned.warnings).toEqual(checked.ok && checked.warnings);
  });

  it("warns of a main lift outside the block under way, with the coach's reason beside it when it gave one, and refuses nothing for it", () => {
    const lifting = (slug: string) => drafted(week({ Mon: [{ ...session("strength", 60), parts: [{ kind: "movement", slug, sets: 3, reps: 5, load: "RIR 2", role: "main" }] }] }));
    const inBlock = checkLayout(lifting("bench-press-flat"), facts({ blockLifts: ["bench-press-flat"] }));
    expect(inBlock).toMatchObject({ ok: true, warnings: [] });
    const outside = checkLayout(lifting("ohp-standing"), facts({ blockLifts: ["bench-press-flat"] }));
    expect(outside.ok && outside.warnings).toHaveLength(1);
    shows(outside.ok ? outside.warnings[0] : undefined, "Ohp standing", "Bench press flat");
    const reasoned = checkLayout({ ...lifting("ohp-standing"), departures: [{ guideline: "block-lifts", why: "The shoulder is not ready for the bench." }] }, facts({ blockLifts: ["bench-press-flat"] }));
    expect(reasoned.ok && reasoned.warnings[0]!.startsWith(outside.ok ? outside.warnings[0]! : "")).toBe(true);
    expect(reasoned.ok && reasoned.warnings[0]).toContain("The shoulder is not ready for the bench.");
    expect(checkLayout(lifting("ohp-standing"), facts())).toMatchObject({ ok: true, warnings: [] });
  });

  it("keeps what the coach added about a block as it was written, for the block to be read from it, and is never refused for it", () => {
    const block = { levers: [{ modality: "strength", lever: "Top sets rise." }] };
    const read = parseWeekLayout(JSON.stringify({ days: week(), reasons: [], block }));
    expect("draft" in read && read.draft.block).toEqual(block);
    for (const odd of ["words", 4, [], { levers: "no" }]) {
      const checked = parseWeekLayout(JSON.stringify({ days: week(), reasons: [], block: odd }));
      expect(checked, JSON.stringify(odd)).toHaveProperty("draft.block", odd);
      expect(checkLayout((checked as { draft: DraftLayout }).draft, facts()).ok).toBe(true);
    }
    for (const none of [undefined, null]) expect(parseWeekLayout(JSON.stringify({ days: week(), reasons: [], block: none }))).not.toHaveProperty("draft.block");
  });

  it("tells the coach each guideline and how to give a departure, and says what the record it is measured against holds", () => {
    for (const guideline of GUIDELINES) expect(WEEK_LAYOUT_SYSTEM).toContain(`${guideline.id}: ${guideline.rule}`);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/Guidelines are what coaches do, and a guide and not a rule/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/For each departure add an entry to departures: the guideline's id and a short reason/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/"departures": \[\{"guideline": string, "why": string\}\]/);
    const input = { head, weekStart: WEEK, today: "2027-01-17", unavailable: [], sessionLimits: [] };
    const recent = { weeklyMinutes: [200, 200, 200, 150, 200, 200, 200, 200], biggestWeekMinutes: 200, longestRunMinutes: 45, weeksWithoutLighter: 4 };
    expect(weekLayoutBrief({ ...input, recent }).garmin).toEqual({ recent });
    expect(weekLayoutBrief({ ...input, recent, usualDays: { weeks: 8, days: {} } }).garmin).toEqual({ usualDays: { weeks: 8, days: {} }, recent });
    expect(weekLayoutBrief({ ...input, recent: null }).garmin).toBeUndefined();
  });

  it("tells the coach what the week owes the events it trains for, only when an event asks, and to write each sport once", () => {
    const input = { head, weekStart: WEEK, today: "2027-01-17", unavailable: [], sessionLimits: [] };
    const practice = practiceOf([{ kind: "triathlon", date: "2027-04-11", priority: "A", goal: true }], WEEK, "build")!;
    expect(weekOf(weekLayoutBrief({ ...input, practice }))["practice"]).toEqual(practice);
    expect(practice).toMatchObject({ sessions: { swim: 2, bike: 2, run: 2 }, quality: 2 });
    expect(weekOf(weekLayoutBrief(input))).not.toHaveProperty("practice");
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/write each sport once for the week and not once for each goal/);
  });

  it("tells the coach the day the watch's record ends when Garmin could not be reached, beside what else it is given of the watch, and nothing when it could", () => {
    const input = { head, weekStart: WEEK, today: "2027-01-17", unavailable: [], sessionLimits: [] };
    const recent = { weeklyMinutes: [200, 200, 200, 150, 200, 200, 200, 200], biggestWeekMinutes: 200, longestRunMinutes: 45, weeksWithoutLighter: 4 };
    expect(weekLayoutBrief({ ...input, garminEndsOn: "2027-01-13" }).garmin).toEqual({ endsOn: "2027-01-13" });
    expect(weekLayoutBrief({ ...input, recent, usualDays: { weeks: 8, days: {} }, garminEndsOn: "2027-01-13" }).garmin).toEqual({ usualDays: { weeks: 8, days: {} }, recent, endsOn: "2027-01-13" });
    expect(weekLayoutBrief({ ...input, recent }).garmin).not.toHaveProperty("endsOn");
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/brief\.garmin\.endsOn, when present, is the day their watch's record ends, because Garmin could not be reached: what they did after it is not known, and is not skipped, so soFar and lastWeek stop there\. Say so in reasons\./);
  });
});

describe("a layout as it is kept", () => {
  const kept = (): WeekLayout => {
    const checked = checkLayout(drafted(week({ Wed: [{ ...session("run", 45), held: true, note: "easy" }], Fri: [{ ...session("run", 45, "hard"), held: true }] }), ["Why."]), facts({ externalRuns: true, runDays: ["Wed", "Fri"] }));
    if (!checked.ok) throw new Error(checked.reasons.join(" "));
    return checked.layout;
  };

  it("reads back what was kept, and nothing else", () => {
    const layout = kept();
    expect(layout.days.Wed[0]).toMatchObject({ held: true, note: "easy" });
    expect(layoutOf(JSON.parse(JSON.stringify(layout)))).toEqual(layout);
  });

  it("leaves out a layout that is damaged, whatever way it is", () => {
    const layout = kept();
    const damaged = (change: (copy: Copy) => void) => { const copy = JSON.parse(JSON.stringify(layout)) as Copy; change(copy); return layoutOf(copy); };
    expect(damaged((copy) => { copy.days["Mon"]![0]!["minutes"] = 3; })).toBeNull();
    expect(damaged((copy) => { copy.days["Mon"]![0]!["modality"] = "yoga"; })).toBeNull();
    expect(damaged((copy) => { copy.days["Mon"]![0]!["intensity"] = "brutal"; })).toBeNull();
    expect(damaged((copy) => { copy.days["Mon"]![0]!["title"] = ""; })).toBeNull();
    expect(damaged((copy) => { (copy.days as Record<string, unknown>)["Mon"] = "rest"; })).toBeNull();
    expect(damaged((copy) => { copy.weekStart = "next week"; })).toBeNull();
    expect(damaged((copy) => { delete copy.reasons; })).toBeNull();
    expect(layoutOf(null)).toBeNull();
    expect(layoutOf("layout")).toBeNull();
  });

  it("fills a day the row does not hold with none, and keeps at most three reasons", () => {
    const copy = JSON.parse(JSON.stringify(kept())) as Copy;
    delete copy.days["Sun"];
    copy.reasons = Array.from({ length: 9 }, (_, index) => `Reason ${index}.`);
    expect(layoutOf(copy)).toMatchObject({ days: { Sun: [] }, reasons: expect.any(Array) });
    expect(layoutOf(copy)!.reasons).toHaveLength(MAX_REASONS_KEPT);
  });

  it("keeps the lines of a swim the swimming plan sets, and the mark only on a held swim: the lines of any other held session are not kept", () => {
    const planned = { modality: "swim", title: "Technique & base · 1325 m", minutes: 45, intensity: "moderate", held: true, setBy: "swim_plan", steps: ["Warm-up: 100 m freestyle"] };
    const copy = (over: Record<string, unknown>, modality = "swim") => layoutOf({ weekStart: WEEK, reasons: [], days: { Tue: [{ ...planned, modality, ...over }] } });
    expect(copy({})!.days.Tue[0]).toEqual(planned);
    expect(copy({ held: undefined })!.days.Tue[0]).toEqual({ modality: "swim", title: planned.title, minutes: 45, intensity: "moderate", steps: planned.steps });
    expect(copy({}, "run")!.days.Tue[0]).toEqual({ modality: "run", title: planned.title, minutes: 45, intensity: "moderate", held: true });
    expect(copy({ setBy: "someone" })!.days.Tue[0]).toEqual({ modality: "swim", title: planned.title, minutes: 45, intensity: "moderate", held: true });
  });
});

describe("what the coach is given of the week", () => {
  const input = { head, weekStart: WEEK, today: "2027-01-17", unavailable: [], sessionLimits: [] };
  const trainingOf = (brief: ReturnType<typeof weekLayoutBrief>) => (brief.training as { week: BriefWeek }).week;

  it("gives what they usually do of each kind as sessions a week and how long one is, and nothing of how the season split the plan's minutes", () => {
    const given = trainingOf(weekLayoutBrief({ ...input, usualSessions: { weeks: 8, kinds: { strength: { perWeek: 2.5, minutes: 60 } } } }));
    expect(given.usualSessions).toEqual({ weeksRead: 8, strength: { sessionsPerWeek: 2.5, typicalMinutes: 60 } });
    for (const absent of ["usual", "changes"]) expect(given).not.toHaveProperty(absent);
    expect(trainingOf(weekLayoutBrief(input))).not.toHaveProperty("usualSessions");
    expect(trainingOf(weekLayoutBrief({ ...input, usualSessions: null }))).not.toHaveProperty("usualSessions");
  });

  it("tells the coach to build the week from sessions: the plan's split is a guide, a lift is never cut to what is left of its minutes, and the reasons say nothing of how minutes were counted", () => {
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/The split by modality is where the season started from and is a guide, not a quota/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/A session is never cut down to what is left of its modality's minutes: a lifting session is a whole lifting session/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/a lift the athlete explicitly requires is one movement of a whole session and not a session of its own/i);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/usualSessions, when present, is measured from their record/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/never how many minutes were left/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/Never describe how the week was worked out/);
    expect(WEEK_LAYOUT_SYSTEM).not.toMatch(/brief\.training\.week\.changes|brief\.training\.week\.usual is/);
  });

  it("is the plan's week by modality with its kind, the seven days and the first that can hold a session, and the events with the days to each", () => {
    const week = trainingOf(weekLayoutBrief(input));
    expect(week.plan).toEqual({ kind: "build", minutes: { strength: 125, run: 90, hyrox: 5, swim: 80 }, total: 300 });
    expect(week.days).toHaveLength(7);
    expect(week.days[0]).toEqual({ day: "Mon", date: WEEK });
    expect(week.firstDay).toBe("Mon");
    expect(week.events[0]).toMatchObject({ date: "2027-04-16", daysAway: 89, kind: "hyrox" });
    // Mid-week the days that have gone by are marked, and the first that can hold a session is today.
    const midweek = trainingOf(weekLayoutBrief({ ...input, today: "2027-01-20" }));
    expect(midweek.days.filter((entry: { over?: boolean }) => entry.over).map((entry: { day: string }) => entry.day)).toEqual(["Mon", "Tue"]);
    expect(midweek.firstDay).toBe("Wed");
  });

  it("tells the coach the longest ride the season has in the week and what its phase is for and keeps, only when the season has them", () => {
    const phase = head.intents.find((entry) => entry.from <= WEEK && WEEK <= entry.until)!;
    const plain = trainingOf(weekLayoutBrief(input));
    expect(plain.plan).not.toHaveProperty("longRideMinutes");
    expect(plain.season).toEqual({ phase: phase.role, aim: phase.objective });
    const planned = {
      ...head,
      skeleton: { ...head.skeleton, weeks: head.skeleton.weeks.map((entry, index) => (index <= 1 ? { ...entry, longRide: 95 + index * 10 } : entry)) },
      intents: head.intents.map((entry) => (entry.id === phase.id ? { ...entry, protect: ["strength" as const] } : entry)),
    };
    const week = trainingOf(weekLayoutBrief({ ...input, head: planned }));
    expect(week.plan).toMatchObject({ longRideMinutes: 95 });
    expect(week.season).toEqual({ phase: phase.role, aim: phase.objective, protects: ["strength"] });
    expect((week.ahead as { longRideMinutes?: number }[])[0]).toMatchObject({ longRideMinutes: 105 });
    // A season with no phase for the week, as one built by code has none, has nothing of its aim to say.
    expect(trainingOf(weekLayoutBrief({ ...input, head: { ...head, intents: [] } }))).not.toHaveProperty("season");
  });

  it("says by day what the athlete cannot train, what a session may take and the time they have, and only when there is something to say", () => {
    const plain = trainingOf(weekLayoutBrief(input));
    for (const key of ["cannot", "sessionLimits", "statedWeeklyMinutes", "held", "runs", "program", "programDays", "soFar", "lastWeek", "conversation"]) expect(plain, key).not.toHaveProperty(key);
    const stated = trainingOf(weekLayoutBrief({
      ...input, unavailable: [{ from: "2027-01-20", until: "2027-01-21" }, { from: "2027-01-22", until: "2027-01-22", modality: "swim" }],
      sessionLimits: [{ modality: "strength", maxMinutes: 60, days: ["Mon"] }], statedWeeklyMinutes: 280,
    }));
    expect(stated.cannot).toEqual({ Wed: "any", Thu: "any", Fri: ["swim"] });
    expect(stated.sessionLimits).toEqual([{ modality: "strength", maxMinutes: 60, days: ["Mon"] }]);
    expect(stated.statedWeeklyMinutes).toBe(280);
  });

  it("says when someone else sets the runs, who, and on which days, and the garmin tier holds only what the watch recorded", () => {
    const brief = weekLayoutBrief({ ...input, externalRuns: { source: "the club", days: ["Wed", "Fri"], stated: [{ day: "Wed", kind: "quality" }, { day: "Fri", kind: null }] }, usualDays: { weeks: 8, days: { Wed: { trainedIn: 6, sessions: { run: 6 } } } } });
    expect(trainingOf(brief).runs).toEqual({ setElsewhere: true, by: "the club", days: ["Wed", "Fri"], kinds: { Wed: "quality" } });
    expect(brief.garmin).toEqual({ usualDays: { weeks: 8, days: { Wed: { trainedIn: 6, sessions: { run: 6 } } } } });
    expect(weekLayoutBrief(input).garmin).toBeUndefined();
  });

  it("gives the coach what the athlete told of the runs of this week, each with its day, and nothing of it when they told none", () => {
    const stated = [{ day: "Wed" as const, kind: "quality" }, { day: "Sat" as const, kind: "long" }];
    const told = [{ day: "Sat" as const, text: "90 min easy long run" }];
    expect(trainingOf(weekLayoutBrief({ ...input, externalRuns: { days: ["Wed", "Sat"], stated, told } })).runs).toMatchObject({ told });
    expect(trainingOf(weekLayoutBrief({ ...input, externalRuns: { days: ["Wed", "Sat"], stated, told: [] } })).runs).not.toHaveProperty("told");
    expect(trainingOf(weekLayoutBrief({ ...input, externalRuns: { days: ["Wed", "Sat"], stated } })).runs).not.toHaveProperty("told");
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/runs\.told, when present, is what the athlete told you of the run on a day of this week/);
  });

  it("gives the coach the swims of the swimming plan, where an active one covers the week: an empty list when it has none left, and nothing at all when none covers it", () => {
    const sessions = [{ day: "Tue" as const, date: "2027-01-19", title: "Technique & base · 1325 m", minutes: 45, intensity: "moderate" as const, lines: ["Warm-up: 100 m freestyle"] }];
    expect(trainingOf(weekLayoutBrief({ ...input, swimPlan: { sessions } })).swims).toEqual({ setBy: "the athlete's swimming plan", sessions });
    expect(trainingOf(weekLayoutBrief({ ...input, swimPlan: { sessions: [] } })).swims).toEqual({ setBy: "the athlete's swimming plan", sessions: [] });
    expect(trainingOf(weekLayoutBrief({ ...input, swimPlan: null }))).not.toHaveProperty("swims");
    expect(trainingOf(weekLayoutBrief(input))).not.toHaveProperty("swims");
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/brief\.training\.week\.swims, when present, says the athlete's swimming plan sets their swims: do not write a swim of your own/);
  });

  it("gives the coach the block under way for the week, where the week is in it, and else the kinds of the weeks of the block it begins, and nothing when there is neither", () => {
    const block = { weeks: [WEEK, addDaysToYmd(WEEK, 7), addDaysToYmd(WEEK, 14)].map((weekStart, index) => ({ weekStart, kind: index === 2 ? "deload" as const : "build" as const })), levers: [{ modality: "strength" as const, lever: "Top sets rise." }], lifts: ["bench-press-flat"] };
    const second = { ...input, weekStart: addDaysToYmd(WEEK, 7) };
    expect(trainingOf(weekLayoutBrief({ ...second, block })).block).toEqual({ week: 2, of: 3, kind: "build", next: "deload", levers: block.levers, lifts: block.lifts });
    expect(trainingOf(weekLayoutBrief({ ...second, block }))).not.toHaveProperty("newBlock");
    // With a block under way the weeks of a new one are not asked for, and a block the week is not in is not under way.
    expect(trainingOf(weekLayoutBrief({ ...second, block, newBlock: block.weeks }))).not.toHaveProperty("newBlock");
    expect(trainingOf(weekLayoutBrief({ ...input, weekStart: addDaysToYmd(WEEK, 28), block }))).not.toHaveProperty("block");
    expect(trainingOf(weekLayoutBrief({ ...input, weekStart: addDaysToYmd(WEEK, 28), block, newBlock: block.weeks })).newBlock).toEqual({ weeks: ["build", "build", "deload"] });
    expect(trainingOf(weekLayoutBrief({ ...input, newBlock: block.weeks })).newBlock).toEqual({ weeks: ["build", "build", "deload"] });
    expect(trainingOf(weekLayoutBrief({ ...input, newBlock: block.weeks.slice(0, 2) })).newBlock).toEqual({ weeks: ["build", "build"] });
    expect(trainingOf(weekLayoutBrief({ ...input, newBlock: block.weeks.slice(0, 1) }))).not.toHaveProperty("newBlock");
    for (const plain of [input, { ...input, block: null }, { ...input, newBlock: [] }]) {
      expect(trainingOf(weekLayoutBrief(plain))).not.toHaveProperty("block");
      expect(trainingOf(weekLayoutBrief(plain))).not.toHaveProperty("newBlock");
    }
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/intent, levers and main lifts of brief\.training\.week\.block/);
    expect(WEEK_LAYOUT_SYSTEM).toContain("block.weekCount from 2 through newBlock.weeks.length");
    expect(WEEK_LAYOUT_SYSTEM).toContain('"block": {"weekCount": integer, "levers": [{"modality": string, "lever": string}], "intent": {"purpose": string, "stimulus": string, "expectedResponse": string, "criteria": string}} (only when brief.training.week.newBlock is present)');
  });

  it("gives the coach how its main lifts are moving, with the plan's next weeks, and not the watch's effort or the swims; the plan's weeks only when it has some", () => {
    const progress = {
      lifts: [{
        slug: "bench-press-flat", frame: "external", weeks: [{ weekStart: "2027-01-04" }], best: null, bestNearFailure: null, weeksSinceBest: null, change: { earlierKg: 100, recentKg: 96, pct: -4 }, scatterKg: 1.5, repeatabilityKg: 4,
        reading: "falling", trainingMax: null, maxOverNearFailurePct: null,
      }],
      notRead: [],
      effort: [{ modality: "run", sessionsWithLoad: 3, weeks: [{ weekStart: "2027-01-11", sessions: 3, sessionsWithLoad: 3, minutes: 120, loadPoints: 90 }], loadPerMinute: { recent: 0.8, earlier: 0.7 } }],
      swim: { weeks: [] },
    } as unknown as ModalityProgress;
    const brief = weekLayoutBrief({ ...input, progress });
    expect(trainingOf(brief).progress).toMatchObject({ basis: "measured", lifts: [{ lift: "bench-press-flat", reading: "falling", activeWeeks: 1, earlierKg: 100, recentKg: 96 }] });
    expect(brief.health).toBeUndefined();
    expect(brief.garmin).toBeUndefined();
    expect(trainingOf(weekLayoutBrief({ ...input, progress: null }))).not.toHaveProperty("progress");

    const ahead = trainingOf(weekLayoutBrief(input)).ahead as { weekStart: string; kind: string; minutes: Record<string, number>; total: number }[];
    expect(ahead).toHaveLength(AHEAD_WEEKS);
    expect(ahead.map((entry) => entry.weekStart)).toEqual([7, 14, 21].map((days) => addDaysToYmd(WEEK, days)));
    for (const entry of ahead) expect(entry).toMatchObject({ kind: expect.any(String), minutes: expect.any(Object), total: expect.any(Number) });
    for (const entry of ahead) expect(entry).not.toHaveProperty("event");
    const race = { ...head, skeleton: { ...head.skeleton, weeks: head.skeleton.weeks.map((entry) => (entry.weekStart === addDaysToYmd(WEEK, 14) ? { ...entry, race: true } : entry)) } };
    const raced = trainingOf(weekLayoutBrief({ ...input, head: race })).ahead as { weekStart: string; event?: boolean }[];
    expect(raced.filter((entry) => entry.event === true).map((entry) => entry.weekStart)).toEqual([addDaysToYmd(WEEK, 14)]);
    const last = { ...head, skeleton: { ...head.skeleton, weeks: head.skeleton.weeks.filter((entry) => entry.weekStart <= WEEK) } };
    expect(trainingOf(weekLayoutBrief({ ...input, head: last }))).not.toHaveProperty("ahead");
  });

  it("tells the coach where the plan's next weeks are and that a falling lift is held, in a paragraph kept short", () => {
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/brief\.training\.week\.ahead, when present, is the plan's next weeks: each with its kind, its minutes by modality and its total/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/A lift whose reading is falling is held at what it was last taken to and not raised\./);
    // The real model refused a layout in three of four runs when the whole account of progress was in the instructions: its figures are not explained here.
    expect(WEEK_LAYOUT_SYSTEM).not.toMatch(/watchEffort|weeklyScatterKg|you never write a weight/);
  });

  it("carries last week's accepted layout against what they did, and the conversation, only when there are some", () => {
    const lastWeek = { weekStart: "2027-01-11", days: [], week: { run: { layout: 90, did: 80 } } };
    const conversation = { yourEarlierNotes: [], theyWrote: [{ on: "2027-01-12", text: "Away on Friday." }] };
    const week = trainingOf(weekLayoutBrief({ ...input, lastWeek, conversation }));
    expect(week.lastWeek).toEqual(lastWeek);
    expect(week.conversation).toEqual(conversation);
    expect(trainingOf(weekLayoutBrief({ ...input, lastWeek: null, conversation: null }))).not.toHaveProperty("lastWeek");
  });

  it("DC-K4: distinguishes a supported build from catch-up, a partial record and externally programmed work", () => {
    const lastWeek = { weekStart: "2027-01-11", days: [], week: { run: { layout: 75, did: 75 }, strength: { layout: 110, did: 95 }, swim: { layout: 60, did: 65 } } };
    const request = { ...input, lastWeek };
    expect(trainingOf(weekLayoutBrief(request)).progression).toMatchObject([
      { modality: "run", loggedMinutes: 75, plannedMinutes: 90 },
      { modality: "swim", loggedMinutes: 65, plannedMinutes: 80 },
    ]);
    expect(trainingOf(weekLayoutBrief({ ...request, garminEndsOn: "2027-01-15" }))).not.toHaveProperty("progression");
    expect(trainingOf(weekLayoutBrief({ ...request, externalRuns: { days: [], stated: [] } })).progression).toMatchObject([{ modality: "swim" }]);
    expect(trainingOf(weekLayoutBrief({ ...request, today: "2027-01-20" }))).not.toHaveProperty("progression");
    const effort = (recent: number) => weekLayoutBrief({ ...request, progress: {
      effort: [], lifts: [], notRead: [], response: null, swim: null, ratings: { sessions: [], byModality: [
        { modality: "run", recent: { sessions: 4, median: recent }, before: { sessions: 5, median: 4 } },
      ] },
    } }).garmin;
    expect(effort(7)).toMatchObject({ reviewEffort: [{ modality: "run", recent: { median: 7 } }] });
    expect(effort(4)).not.toHaveProperty("reviewEffort");
    const run = (did: number) => trainingOf(weekLayoutBrief({ ...request,
      lastWeek: { ...lastWeek, week: { run: { layout: 75, did } } } })).progression;
    expect(run(74)).toMatchObject([{ modality: "run", loggedMinutes: 74 }]);
    expect(run(35)).toBeUndefined();
  });

  it("tells the coach, when it is asked again, what was wrong with its last answer, in the checks' own words and no more than a few of them", () => {
    expect(retryTask(["Mon session 2: unknown_slug: scap-pull-up"])).toBe(`${WEEK_LAYOUT_TASK} Your last answer could not be used: Mon session 2: unknown_slug: scap-pull-up. Lay the week out again so that none of this is so.`);
    expect(retryTask(["The layout has no days.", "The reply is not valid JSON."])).toContain("The layout has no days; The reply is not valid JSON.");
    const many = retryTask(Array.from({ length: 12 }, (_, index) => `Reason ${index}`));
    expect(many).toContain("Reason 5");
    expect(many).not.toContain("Reason 6");
    const long = retryTask(["x".repeat(500)]);
    expect(long).toContain("x".repeat(160));
    expect(long).not.toContain("x".repeat(161));
  });

  it("asks for what the coach decides and does not write a week for it, and names no program, no sleep and no heart measure to use", () => {
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/which sessions go on which days/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/No code gives the week a shape/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/Nothing about sleep, heart rate variability, resting heart rate or stress is in what you were given/);
  });

  it("tells the coach each session of the days gone by is listed on its own, what a strength session lists of what was done, and nothing of how its warnings are labelled", () => {
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/soFar, when present, is what their record shows they did on the days of this week that have gone by: for each day, sessions lists each session on its own with its kind and minutes \(a day with two runs lists two\), and did is the minutes of the day by kind/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/A strength or HYROX session lists exercises, each a slug with its working sets: reps, kg and seconds are what was done, and n is how many consecutive sets were the same/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/say nothing of how heavy or hard they were beyond it/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/a movement's role can also be "warmup": what prepares for the work and is not work itself, which is the drills that get the body ready and an easier version of a lift that comes later in the session/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/Never write warm-up sets of a lift that you also give working sets of: the application adds the athlete's own ramp before every main lift/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/"main" is only the one or two lifts the session is built around, and "accessory" is all the rest, supplemental volume included/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/A run, ride, row or swim lists cardio, with only what their record has: distanceM in metres, seconds it moved for, avgHr its average heart rate, and for a run paceSecPerKm and for a swim secPer100m/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/by day and by kind in minutes, and, on each day they did something, sessions listing each session as soFar does/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/It warns when the week is far over the plan's total/);
    expect(WEEK_LAYOUT_SYSTEM).not.toMatch(/says it has no source/);
  });

  it("tells the coach the bounds a layout is refused at, and not the conventions it is only warned of", () => {
    expect(WEEK_LAYOUT_SYSTEM).toContain(`from 5 to ${MAX_CARDIO_MINUTES}`);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/2 calendar workouts per day including held runs/);
    expect(WEEK_LAYOUT_SYSTEM).not.toContain("from 5 to 240");
  });

  it("gives the record of what they last did of the movements only when there is some, as it is", () => {
    const done = { "bench-press-flat": { on: "2027-01-11", sets: 4, reps: 5, topKg: 77.5, heaviestKg: 80 } };
    expect(trainingOf(weekLayoutBrief({ ...input, lastDone: done })).lastDone).toEqual(done);
    for (const none of [undefined, {}]) expect(trainingOf(weekLayoutBrief({ ...input, ...(none ? { lastDone: none } : {}) })), JSON.stringify(none)).not.toHaveProperty("lastDone");
  });

  it("asks for what each session is: exercises for strength and HYROX, one cardio part for a ride, lines of what to do for the rest, none for one someone else sets, and loads from the record in kilograms and never a percentage", () => {
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/mobility workouts use catalog parts/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/A ride or a run of yours has one part and nothing else: a cardio part on a catalog movement whose modality is cycling for a ride and running for a run/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/A swim has 1 to 8 steps/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/A held session has neither parts nor steps/);
    expect(WEEK_LAYOUT_SYSTEM).toContain(MOVEMENT_FORMAT);
    expect(WEEK_LAYOUT_SYSTEM).toContain(CIRCUIT_AND_CARDIO_FORMAT);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/slugs from the catalog field/);
    expect(WEEK_LAYOUT_SYSTEM).toMatch(/Work a load in kilograms out from lastDone, rounded to 2\.5 kg, and give RIR for bodyweight, light or unlogged movements; never a percentage\. A movement with no entry in lastDone, or no lastDone at all, has no load in kilograms/);
    expect(WEEK_LAYOUT_SYSTEM).toContain('"steps": [string] (your swims only)');
  });
});

describe("what each session of a layout is", () => {
  const catalog = seedCatalog();
  const bench = (over: Record<string, unknown> = {}) => ({ kind: "movement", slug: "bench-press-flat", role: "main", sets: 4, reps: "5", load: "80 kg", restSeconds: 180, ...over });
  const squat = (over: Record<string, unknown> = {}) => ({ kind: "movement", slug: "back-squat-high-bar", role: "accessory", sets: 4, reps: "5", load: "RIR 2", restSeconds: 120, ...over });
  const MOVES = ["pull-up-overhand", "lateral-raise-db", "face-pull", "pull-up-neutral"];
  /** What a session is, with exercises that add up to about its minutes: loads that are RIR, so that nothing is asked of the record. */
  const exercises = (minutes: number) => Array.from({ length: Math.ceil((minutes * 0.9 * 60) / (4 * 160)) }, (_, index) => ({ kind: "movement", slug: MOVES[index % MOVES.length], role: "accessory", sets: 4, reps: "8", load: "RIR 2", restSeconds: 120 }));
  const detail = (modality: string, minutes: number) => modality === "strength" || modality === "hyrox" ? { parts: exercises(minutes) }
    : modality === "run" || modality === "bike" ? { parts: [{ kind: "cardio", slug: modality === "run" ? "run-easy-z2" : "bike-outdoor-easy", intensity: "z2", intervals: [{ label: "Steady", effort: "easy", seconds: minutes * 60 }] }] }
      : { steps: ["10 min easy", "Steady in the middle", "10 min easy"] };
  const lined = (days: Record<string, unknown[]> = week()): Record<string, unknown[]> =>
    Object.fromEntries(Object.entries(days).map(([name, sessions]) => [name, (sessions as { modality: string; minutes: number }[]).map((entry) => ({ ...detail(entry.modality, entry.minutes), ...entry }))]));
  const strict = (over: Partial<LayoutFacts> = {}) => facts({ catalog, requireDetail: true, ...over });
  const padded = (parts: unknown[] = [bench()]) => [...parts, ...exercises(60)];
  const checked = (days: Record<string, unknown[]>, over: Partial<LayoutFacts> = {}) => checkLayout(drafted(days), strict(over));
  const refused = (days: Record<string, unknown[]>, over: Partial<LayoutFacts> = {}): string[] => {
    const result = checked(days, over);
    if (result.ok) throw new Error("accepted");
    return result.reasons;
  };
  const ok = (days: Record<string, unknown[]>, over: Partial<LayoutFacts> = {}) => {
    const result = checked(days, over);
    if (!result.ok) throw new Error(result.reasons.join(" "));
    return result;
  };

  describe("as the coach writes it", () => {
    it("DC-K4: the same approved minimum survives grouping, but warm-ups and mismatched loads do not count", () => {
      const slug = "bench-press-flat";
      const compile = (parts: unknown[]) => {
        const result = ok({ Mon: [{ ...session("strength", 30), parts }] }, {
          strengthLoading: { percent: 75, referenceReps: 5, targets: { [slug]: { oneRmKg: 100, kg: 75 } } },
          approvedLifts: [{ modality: "strength", metric: "movement", minimum: 1, timing: "weekly", slug,
            sets: 3, reps: 4, loadKg: 80, restSeconds: 180, why: "Build.", expected: "Steady.", review: "Check." }],
        });
        return weekToRows(result.layout, { catalog, weekIndex: 0, today: WEEK }).rows[0]!.prescription.items.map((item) => item.targetWeightKg);
      };
      const group = (sets: number, over = {}) => bench({ sets, reps: 4, ...over });
      expect(compile([group(3)])).toEqual([80, 80, 80]);
      expect(compile([group(2), group(1)])).toEqual([80, 80, 80]);
      expect(compile([group(1, { role: "warmup" }), group(2)])).toEqual([75, 75]);
      expect(compile([group(2), group(1, { load: "65 kg" })])).toEqual([75, 75, 65]);
      expect(compile([group(2), group(1, { restSeconds: 30 })])).toEqual([75, 75, 75]);
      expect(compile([group(3), group(1, { restSeconds: 30 })])).toEqual([80, 80, 80, 75]);
    });

    it("DC-K4: timed intervals inside a mixed session count against real limits, not estimated allocations", () => {
      const row = { kind: "cardio", slug: "row-erg", intensity: "z2", repeats: 3,
        intervals: [{ label: "Row", effort: "hard", seconds: 900 }] };
      const work = { Mon: [{ ...session("hyrox", 30), parts: [row] }] };
      const result = ok(work, { planned: { hyrox: 30 }, statedWeeklyMinutes: 300, doneMinutes: { run: 255 } });
      expect(result.layout.days.Mon[0]).toMatchObject({ minutes: 45, intensity: "hard" });
      expect(checked(work, { statedWeeklyMinutes: 300, doneMinutes: { run: 270 } }).ok).toBe(false);
      expect(checked(work, { sessionLimits: [{ modality: "hyrox", maxMinutes: 30 }] }).ok).toBe(false);
      const mixed = { Mon: [{ ...session("strength", 20), parts: [
        { ...row, repeats: 1 }, { kind: "circuit", name: "Holds", rounds: 3, movements: [
          { slug: "plank", seconds: 60, restSeconds: 30 }, { slug: "farmer-carry-db", metres: 20, restSeconds: 30 },
        ] },
      ] }] };
      expect(ok(mixed).layout.days.Mon[0]?.minutes).toBe(21);
      expect(checked(mixed, { sessionLimits: [{ modality: "strength", maxMinutes: 20 }] }).ok).toBe(false);
      const run = { ...row, slug: "run-easy-z2", repeats: 1, intervals: [{ label: "Run", effort: "steady", seconds: 600 }] };
      const linked = { Mon: [{ ...session("hyrox", 40), parts: [run, { ...row, repeats: 1 }, run] }] };
      expect(checked(linked, { sessionLimits: [{ modality: "run", maxMinutes: 15, days: ["Mon"] }] }).ok).toBe(false);
      expect(checked(linked, { sessionLimits: [{ modality: "run", maxMinutes: 15, days: ["Tue"] }] }).ok).toBe(true);
    });

    it("DC-K4: the catalogue, transition check and calendar agree on migrated station work", () => {
      const draft = (restSeconds?: number) => ({ Mon: [{ ...session("hyrox", 30), parts: [
        { kind: "circuit", name: "Practice", rounds: 2, movements: [
          { slug: "farmer-carry-kb", metres: 40, restSeconds }, { slug: "sled-pull", metres: 15, load: "90 kg", restSeconds: 60 },
          { slug: "burpee-broad-jump", metres: 10, restSeconds: 30 }, { slug: "sandbag-lunge", metres: 20, load: "15 kg", restSeconds: 30 },
          { slug: "wall-ball", reps: 8, load: "6 kg", restSeconds: 45 },
        ] },
      ] }] });
      for (const rest of [undefined, 0, 15]) {
        const { layout } = ok(draft(rest));
        const { rows, skipped } = weekToRows(layout, { catalog, weekIndex: 0, today: WEEK });
        expect(skipped).toEqual([]);
        const items = rows[0]!.prescription.items;
        expect(items).toHaveLength(10);
        expect(items[0]!.meta?.restSeconds).toBe(rest ?? 90);
        expect(isolatedPractice(layout, "hyrox")).toBe(items[0]!.meta?.restSeconds !== 0);
        expect(items[6]).toMatchObject({ movementSlug: "sled-pull", targetWeightKg: 90, distanceM: { min: 15 }, meta: { restSeconds: 60 } });
        expect(items[9]).toMatchObject({ movementSlug: "wall-ball", targetWeightKg: 6, reps: 8 });
      }
      expect(checked(draft(0), { avoid: [{ label: "Pulls", slugs: ["sled-pull"] }] }).ok).toBe(false);
    });

    it("DC-K4: the third build week's saved-max wave never increases lighter or RIR work in the calendar", () => {
      const strengthLoading = { percent: 85, referenceReps: 3, targets: { "bench-press-flat": { oneRmKg: 100, kg: 85 } } };
      const compile = (load: string | undefined, reps: string) => {
        const result = checked({ Mon: [{ ...session("strength", 40), parts: [bench({ load, reps })] }] }, { strengthLoading, fallingLifts: { "bench-press-flat": 65 } });
        if (!result.ok) return result.reasons;
        const calendar = weekToRows(result.layout, { catalog, weekIndex: 0, today: WEEK });
        expect(calendar.skipped).toEqual([]);
        return calendar.rows[0]!.prescription.items.filter((item) => item.kind === "main");
      };
      expect(compile("55 kg", "8")).toEqual(Array(4).fill(expect.objectContaining({ targetWeightKg: 55, reps: 8 })));
      expect(compile("RIR 3", "8")).toEqual(Array(4).fill(expect.objectContaining({ targetRir: { min: 3, max: 3 }, reps: 8 })));
      expect(compile(undefined, "3")).toEqual(Array(4).fill(expect.objectContaining({ targetWeightKg: 85, reps: 3 })));
      const cue = `${"Use a steady tempo. ".repeat(15)}Stop if form changes.`;
      const lift = ok({ Mon: [{ ...session("strength", 40), parts: [bench({ load: undefined, reps: 3, notes: cue })] }] }, { strengthLoading });
      const stored = layoutOf(JSON.parse(JSON.stringify(lift.layout)))!;
      expect(weekToRows(stored, { today: WEEK, catalog, weekIndex: 0 }).rows[0]?.prescription.items[0]).toMatchObject({
        targetWeightKg: 85, notes: expect.stringContaining(cue),
      });
      for (const load of [undefined, "85 kg"]) expect(compile(load, "3-8")).toEqual([expect.stringContaining("at most 3 reps")]);
    });

    it.each(["run", "bike"])("DC-K4: %s limits use repeated work and recovery down to the last second", (kind) => {
      const workout = (seconds: number) => ({ Mon: [{ ...session(kind, 30), parts: [{
        kind: "cardio", slug: kind === "run" ? "run-easy-z2" : "bike-outdoor-easy", intensity: "z2", repeats: 3,
        intervals: [{ label: "Work", effort: "steady", seconds }, { label: "Easy", effort: "easy", seconds: 60 }],
      }] }] });
      const limits = { sessionLimits: [{ modality: kind as "run" | "bike", maxMinutes: 30 }] };
      expect(checked(workout(540), limits).ok).toBe(true);
      for (const seconds of [541, 740, 1440]) expect(checked(workout(seconds), limits).ok).toBe(false);
      const layout = ok(workout(740)).layout;
      expect(layout.days.Mon[0]?.minutes).toBe(40);
      expect(weekToRows(layout, { catalog, weekIndex: 0, today: WEEK }).rows[0]?.prescription.meta?.coachSession).toMatchObject({ minutes: 40 });
    });

    it("reads the parts and the steps of a session, drops a note of null and keeps the rest as they are given", () => {
      const read = parseWeekLayout(answer({ Mon: [{ ...session("strength", 60), parts: [bench()] }], Tue: [{ ...session("swim", 40, "easy"), steps: [" 200 m easy ", "6 × 50 m, 20 s rest"], parts: null }] }));
      expect("draft" in read && read.draft.days["Mon"]![0]!.parts).toEqual([bench()]);
      expect("draft" in read && read.draft.days["Tue"]![0]).toEqual({ modality: "swim", title: "swim session", minutes: 40, intensity: "easy", steps: ["200 m easy", "6 × 50 m, 20 s rest"] });
    });

    it("clips a step to 100 characters, and reports parts and steps that are not what was asked for, and repairs nothing", () => {
      const read = parseWeekLayout(answer({ Mon: [{ ...session("swim", 30), steps: ["x".repeat(150), "y"] }] }));
      expect("draft" in read && read.draft.days["Mon"]![0]!.steps![0]).toHaveLength(100);
      const bad: [string, Record<string, unknown>][] = [
        ["parts that are not a list", { parts: "bench" }], ["a part of no known kind", { parts: [{ kind: "mystery" }] }], ["steps that are not a list", { steps: "easy" }],
        ["a step that is not text", { steps: ["easy", 4] }], ["a step with nothing in it", { steps: ["easy", "  "] }], ["more than eight steps", { steps: Array.from({ length: 9 }, () => "easy") }],
      ];
      for (const [what, over] of bad) expect(parseWeekLayout(answer({ Mon: [{ ...session("swim", 30), ...over }] })), what).toHaveProperty("errors");
      expect(parseWeekLayout(answer({ Mon: [{ ...session("swim", 30), steps: Array.from({ length: 8 }, () => "easy") }] }))).toHaveProperty("draft");
    });
  });

  describe("as it is held", () => {
    it("accepts a week in which every session says what it is, and keeps the parts and steps, only with the fields a part has", () => {
      const days = lined(week({ Mon: [{ ...session("strength", 60), parts: [{ ...bench(), extra: "z".repeat(5000), notes: "n".repeat(300) }, ...exercises(60)] }] }));
      const result = ok(days);
      const [first] = result.layout.days.Mon[0]!.parts!;
      expect(first).toEqual({ kind: "movement", slug: "bench-press-flat", role: "main", sets: 4, reps: "5", load: "80 kg", restSeconds: 180, notes: "n".repeat(300) });
      expect(result.layout.days.Tue[0]!.steps).toEqual(["10 min easy", "Steady in the middle", "10 min easy"]);
      expect(result.layout.days.Wed[0]?.parts?.[0]).toMatchObject({ kind: "cardio", slug: "run-easy-z2" });
    });

    it("keeps a warm-up as a role a part may have, and refuses a role that is not one", () => {
      const parts = (role: string) => lined(week({ Mon: [{ ...session("strength", 60), parts: [{ ...bench(), role }, ...exercises(60)] }] }));
      expect(ok(parts("warmup")).layout.days.Mon[0]!.parts![0]).toMatchObject({ role: "warmup" });
      expect(checked(parts("cooldown")).ok).toBe(false);
    });

    it("requires executable exercises for mobility as well as lifting, and steps only for swims", () => {
      expect(refused({ ...lined(), Mon: [session("strength", 60)] })).toEqual(["Mon session 1: no exercises."]);
      expect(refused({ ...lined(), Mon: [{ ...session("hyrox", 60), parts: [] }] })).toEqual(["Mon session 1: no exercises."]);
      expect(refused({ ...lined(), Sun: [session("swim", 40, "easy")] })).toEqual(["Sun session 1: no steps."]);
      expect(refused({ ...lined(), Sun: [session("mobility", 40, "easy")] })).toEqual(["Sun session 1: no exercises."]);
      for (const kind of ["bike", "run"]) expect(refused({ ...lined(), Sun: [session(kind, 40, "easy")] }), kind).toEqual([expect.stringContaining("cardio part")]);
      const old = { Sun: [{ ...session("mobility", 20, "easy"), steps: ["only one"] }] };
      expect(checked(old).ok).toBe(false);
      expect(layoutOf({ weekStart: WEEK, days: old, reasons: [] })?.days.Sun).toEqual(old.Sun);
    });

    it("DC-K4: a mobility workout retains its timed sets through approval, calendar and completed history", () => {
      const parts = [{ kind: "movement", slug: "plank", sets: 3, seconds: 45, notes: "Stop if uncomfortable." }];
      const draft = { Tue: [{ ...session("mobility", 10, "easy"), parts }] };
      expect(checked(draft, { avoid: [{ label: "planks", slugs: ["plank"] }] }).ok).toBe(false);
      const saved = layoutOf(JSON.parse(JSON.stringify(ok(draft).layout)))!;
      expect(saved.days.Tue[0]?.parts).toEqual(parts);
      expect(layoutFits(saved, head, intake, WEEK, catalog)).toBe(true);
      const made = weekToRows(saved, { today: WEEK, catalog, weekIndex: 0 });
      expect(made.skipped).toEqual([]);
      const prescription = made.rows[0]!.prescription;
      expect(prescription.items).toHaveLength(3);
      expect(prescription.items[2]).toMatchObject({ holdSec: { min: 45, max: 45 }, notes: "Stop if uncomfortable." });
      const raw = { exported_at: "2027-01-19T12:00:00Z", sessions: [{ id: "a", performed_at: "2027-01-19T09:00:00Z",
        completed_at: "2027-01-19T09:10:00Z", duration_min: 10, prescription }],
        set_logs: [{ session_id: "a", movement: { slug: "plank" }, duration_sec: 38 }] };
      expect(loggedSessionOf(fusedSessionsWithSources(raw)[0]!, raw)).toMatchObject({
        modality: "mobility", minutes: 10, detail: { exercises: [{ slug: "plank", sets: [{ seconds: 38 }] }] },
      });
    });

    it("DC-R3: counts a mobility workout and a reserved run against the two slots, but not an issued swim or outside class", () => {
      const mobility = { ...session("mobility", 10), parts: [{ kind: "movement", slug: "plank", sets: 2, seconds: 45 }] };
      const heldRun = { ...session("run", 30), held: true };
      const facts = { externalRuns: true, runDays: ["Tue" as const], held: { mobility: 30 } };
      const draft = { Tue: [mobility, heldRun, { ...session("mobility", 30), held: true }] };
      const withPool = withSwimPlan(drafted(draft), { sessions: [{ day: "Tue", date: "2027-01-19", title: "Swim", minutes: 45, intensity: "easy", lines: ["Easy"] }] });
      const result = checkLayout(withPool, strict(facts));
      if (!result.ok) throw new Error(result.reasons.join());
      const compiled = weekToRows(result.layout, { today: WEEK, weekIndex: 0, catalog, cardioSlug: () => "run-easy-z2" });
      expect(compiled.rows.map((row) => row.slot)).toEqual(["am", "pm"]);
      expect(compiled.skipped.map((skip) => skip.reason)).toEqual(["external"]);
      expect(checked({ Tue: [...draft.Tue, mobility] }, facts).ok).toBe(false);
    });

    describe("a ride", () => {
      const ride = (minutes: number, over: Record<string, unknown> = {}) => ({ kind: "cardio", slug: "bike-outdoor-easy", intensity: "z2", intervals: [{ label: "Steady", effort: "easy", seconds: minutes * 60 }], ...over });
      const rideOn = (parts: unknown[], over: Record<string, unknown> = {}) => ({ ...lined(week({ Sat: [] })), Sat: [{ ...session("bike", 90, "easy"), parts, ...over }] });

      it("DC-K4: longer rides round-trip through the calendar up to the logger limit, still respecting stated time", () => {
        for (const minutes of [481, 540, 600, 601, 720]) {
          const draft = rideOn([ride(minutes)], { minutes });
          const { layout, warnings } = ok(draft);
          expect(warnings.some((line) => line.includes(String(minutes)))).toBe(true);
          const restored = layoutOf(JSON.parse(JSON.stringify(layout)));
          if (!restored) throw new Error("Lost ride");
          const row = weekToRows(restored, { today: WEEK, catalog, weekIndex: 0 }).rows.find((entry) => entry.day_index === 5);
          expect(row?.prescription.items[0]?.durationMin).toBe(minutes);
          expect(checked(draft, { sessionLimits: [{ modality: "bike", maxMinutes: 480 }] }).ok).toBe(false);
          expect(checked(draft, { statedWeeklyMinutes: 480 }).ok).toBe(false);
        }
        expect(checked(rideOn([ride(361, { repeats: 2 })], { minutes: 720 })).ok).toBe(false);
        expect(checked(rideOn([ride(720)], { minutes: 721 })).ok).toBe(false);
      });

      it("is one cardio part on a cycling movement, and is kept with only the fields a part has", () => {
        const result = ok(rideOn([ride(90, { extra: "z".repeat(5000), notes: "Fuel early" })]));
        expect(result.layout.days.Sat[0]).toMatchObject({ modality: "bike", minutes: 90, parts: [{ kind: "cardio", slug: "bike-outdoor-easy", intensity: "z2", intervals: [{ label: "Steady", effort: "easy", seconds: 5400 }], notes: "Fuel early" }] });
        expect(result.layout.days.Sat[0]).not.toHaveProperty("steps");
        expect(result.layout.days.Sat[0]!.parts![0]).not.toHaveProperty("extra");
      });

      it("keeps its warm-up, work and cool-down as the intervals of the one part", () => {
        const intervals = [{ label: "Warm-up", effort: "easy", seconds: 900 }, { label: "Tempo", effort: "hard", seconds: 600 }, { label: "Easy", effort: "recovery", seconds: 300 }, { label: "Cool-down", effort: "easy", seconds: 600 }];
        const result = ok(rideOn([ride(0, { intensity: "threshold", repeats: 3, intervals })], { minutes: 90 }));
        expect(result.layout.days.Sat[0]!.parts).toHaveLength(1);
      });

      it("is refused when it is more than one part, a movement that is not cardio, a cardio movement that is not cycling or a movement that is not in the catalog, and says what a ride is", () => {
        const reasonOf = (parts: unknown[]) => refused(rideOn(parts));
        const what = ["Sat session 1: a ride is one cardio part on a cycling movement."];
        expect(reasonOf([ride(45), ride(45)])).toEqual(what);
        expect(reasonOf([ride(90), bench()])).toEqual(what);
        expect(reasonOf([bench()])).toEqual(what);
        expect(reasonOf([{ kind: "movement", slug: "bike-outdoor-easy", sets: 1, reps: "10" }])).toEqual(what);
        expect(reasonOf([ride(90, { slug: "run-easy-z2" })])).toEqual(what);
        expect(reasonOf([ride(90, { slug: "no-such-bike" })])).toEqual(what);
      });

      it("is refused with steps as well as the part, and with a part that is not in the form asked for", () => {
        expect(refused(rideOn([ride(90)], { steps: ["90 min easy"] }))).toEqual(["Sat session 1: a ride has its detail in one part, and no steps."]);
        expect(refused(rideOn([{ kind: "cardio", slug: "bike-outdoor-easy", intensity: "z2", intervals: [] }]))).toEqual([expect.stringContaining("at least one interval")]);
      });

      it("requires a cardio part, and a swim is still held to steps", () => {
        expect(refused({ ...lined(week({ Sat: [] })), Sat: [{ ...session("bike", 90, "easy"), steps: ["90 min easy"] }] })).toEqual([expect.stringContaining("cardio part")]);
        expect(refused({ ...lined(), Sun: [{ ...session("swim", 40, "easy"), steps: ["40 min easy"], parts: [ride(40, { slug: "swim-easy" })] }] })).toEqual(["Sun session 1: a swim session has parts, and what to do goes in steps."]);
      });

      it("holds to what the athlete said they cannot do, on the day it holds for (DC-K4)", () => {
        const avoid = [{ label: "indoor trainer", slugs: ["bike-indoor-z2"] }];
        const days = (slug: string) => rideOn([ride(90, { slug })]);
        expect(checked(days("bike-outdoor-easy"), { avoid }).ok).toBe(true);
        expect(refused(days("bike-indoor-z2"), { avoid })).toEqual(["Sat session 1: bike-indoor-z2 is something the athlete said they cannot do."]);
        expect(refused(days("bike-outdoor-easy"), { unavailable: [{ from: "2027-01-23", until: "2027-01-23", modality: "bike" }] })).toEqual(["Sat session 1: a bike session on a day the athlete said they cannot do it."]);
      });
    });

    it("refuses a strength session that has steps and a swim that has parts, since each has only its own kind of detail", () => {
      expect(refused({ ...lined(), Sun: [{ ...session("strength", 60), parts: exercises(60), steps: ["a", "b"] }] })).toEqual(["Sun session 1: a strength session has steps, and its exercises go in parts."]);
      expect(refused({ ...lined(), Sun: [{ ...session("swim", 40, "easy"), steps: ["a", "b"], parts: [bench()] }] })).toEqual(["Sun session 1: a swim session has parts, and what to do goes in steps."]);
    });

    it("keeps no detail on a session someone else sets, whatever the coach wrote for it, and holds a run of the coach's to a cardio part or steps when it is not honoured as held", () => {
      const runs = (day: string) => ({ ...lined(week({ Wed: [], Fri: [] })), [day]: [{ ...session("run", 45), held: true, steps: ["not seen", "by the coach"] }] });
      const external = { externalRuns: true, runDays: ["Wed", "Fri"] as const };
      expect(ok(runs("Wed"), external).layout.days.Wed).toEqual([{ modality: "run", title: "run session", minutes: 45, intensity: "moderate", held: true }]);
      expect(refused(runs("Wed"))).toEqual([expect.stringContaining("cardio part")]);
      const withoutSteps = { ...lined(week({ Wed: [], Fri: [] })), Wed: [{ ...session("run", 45), held: true }] };
      expect(ok(withoutSteps, external).layout.days.Wed[0]).toMatchObject({ held: true });
      expect(refused(withoutSteps)).toEqual([expect.stringContaining("cardio part")]);
    });

    describe("a run of the coach's", () => {
      const run = (minutes: number, over: Record<string, unknown> = {}) => ({ kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ label: "Steady", effort: "easy", seconds: minutes * 60 }], ...over });
      const runOn = (parts: unknown[], over: Record<string, unknown> = {}) => ({ ...lined(week({ Sun: [] })), Sun: [{ ...session("run", 45, "easy"), parts, ...over }] });

      it("is one cardio part on a running movement, like a ride, so that the app can run it", () => {
        const result = ok(runOn([run(45)]));
        expect(result.layout.days.Sun[0]).toMatchObject({ modality: "run", parts: [{ kind: "cardio", slug: "run-easy-z2" }] });
        expect(result.layout.days.Sun[0]).not.toHaveProperty("steps");
        // Written to the program, it is a workout and is not left out for having no parts.
        const written = weekToRows(result.layout, { today: "2027-01-18", catalog: seedCatalog(), weekIndex: 0 });
        expect(written.rows.map((row) => row.title)).toContain("run session");
        expect(written.skipped.filter((entry) => entry.modality === "run" && entry.date === "2027-01-24")).toEqual([]);
      });

      it("DC-K4: a 12-hour run is executable but one extra second or a tighter athlete limit is not", () => {
        const workout = (extra: number) => runOn([run(720, { intervals: [{ label: "Steady", effort: "easy", seconds: 43_200 + extra }] })], { minutes: 720 });
        const saved = layoutOf(JSON.parse(JSON.stringify(ok(workout(0)).layout)))!;
        expect(weekToRows(saved, { today: WEEK, weekIndex: 0, catalog }).rows.at(-1)?.prescription.items[0]?.durationMin).toBe(720);
        expect(checked(workout(1)).ok).toBe(false);
        expect(checked(workout(0), { sessionLimits: [{ modality: "run", maxMinutes: 719 }] }).ok).toBe(false);
      });

      it("is refused when it is more than one part, a movement that is not running, or has steps as well, and says what a run is", () => {
        const what = ["Sun session 1: a run is one cardio part on a running movement."];
        expect(refused(runOn([run(20), run(25)]))).toEqual(what);
        expect(refused(runOn([run(45, { slug: "bike-outdoor-easy" })]))).toEqual(what);
        expect(refused(runOn([bench()]))).toEqual(what);
        expect(refused(runOn([run(45)], { steps: ["45 min easy"] }))).toEqual(["Sun session 1: a run has its detail in one part, and no steps."]);
      });

      it("is held to what the athlete cannot do on its day, as a ride is, and one written as steps is read as it was", () => {
        expect(refused(runOn([run(45)]), { unavailable: [{ from: "2027-01-24", until: "2027-01-24", modality: "run" }] })).toEqual(["Sun session 1: a run session on a day the athlete said they cannot do it."]);
        expect(refused({ ...lined(week({ Sun: [] })), Sun: [{ ...session("run", 45, "easy"), steps: ["45 min easy"] }] })).toEqual([expect.stringContaining("cardio part")]);
      });

      describe("historical steps, which name no movement", () => {
        const ok = (days: Record<string, unknown[]>, over: Partial<LayoutFacts>) => {
          const result = checked(days, { ...over, requireDetail: false });
          if (!result.ok) throw new Error(result.reasons.join(" "));
          return result;
        };
        // The week has no other session, so that what is refused or warned of is this one.
        const empty = week({ Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] });
        const stepped = (modality: "run" | "bike") => ({ ...empty, Sun: [{ ...session(modality, 45, "easy"), steps: ["45 min easy"] }] });
        const knee = { label: "knee", regions: ["knee"] };

        it("is refused when everything of its sport that can be written is something the athlete said they cannot do, whatever the steps say", () => {
          expect(refused(stepped("run"), { avoid: [knee], requireDetail: false })).toEqual(["Sun session 1: a run is something the athlete said they cannot do."]);
          expect(refused(stepped("bike"), { avoid: [knee], requireDetail: false })).toEqual(["Sun session 1: a ride is something the athlete said they cannot do."]);
          // Nothing of it for a day the statement does not hold on, or for a part of the body no movement of the sport loads.
          expect(ok(stepped("run"), { avoid: [{ ...knee, until: "2027-01-23" }] }).layout.days.Sun[0]).toMatchObject({ steps: ["45 min easy"] });
          expect(ok(stepped("run"), { avoid: [{ label: "shoulder", regions: ["shoulder_scapular"] }] }).layout.days.Sun[0]).toMatchObject({ steps: ["45 min easy"] });
        });

        it("is warned of, and not refused, when only some of the movements of its sport are what they said they cannot do", () => {
          const hills = { label: "hill sprints", slugs: ["hill"] };
          const result = ok(stepped("run"), { avoid: [hills] });
          expect(result.warnings.some((line) => /Sunday's "run session" lists no movements, so I can't tell whether it has hill sprints in it/.test(line))).toBe(true);
          expect(ok(stepped("run"), { avoid: [] }).warnings.some((line) => /lists no movements/.test(line))).toBe(false);
        });

        it("is warned of for a run someone else sets, which the coach cannot change", () => {
          const held = drafted({ ...empty, Sun: [{ ...session("run", 45), held: true }] });
          const result = checkLayout(held, strict({ externalRuns: true, runDays: ["Sun"], avoid: [knee] }));
          if (!result.ok) throw new Error(result.reasons.join(" "));
          expect(result.warnings.some((line) => /Sunday's run is set by someone else, and you told me you can't do knee/.test(line))).toBe(true);
        });
      });

      it("is counted as a hard session when its own intervals are hard, whatever the label, and the athlete is told so", () => {
        const intervals = [{ label: "Warm-up", effort: "easy", seconds: 900 }, { label: "Reps", effort: "hard", seconds: 600 }, { label: "Cool-down", effort: "easy", seconds: 600 }];
        const labelled = (label: string) => ok(runOn([run(35, { intensity: "threshold", intervals })], { minutes: 35, intensity: label }));
        for (const label of ["easy", "moderate"]) {
          const result = labelled(label);
          expect(result.layout.days.Sun[0]!.intensity, label).toBe("hard");
          expect(result.warnings.some((line) => /Sunday's run has hard work in its intervals/.test(line)), label).toBe(true);
        }
        // A label that is already hard is said nothing of, and an easy run is not lifted.
        expect(labelled("hard").warnings.some((line) => /hard work in its intervals/.test(line))).toBe(false);
        const easy = ok(runOn([run(45)]));
        expect(easy.layout.days.Sun[0]!.intensity).toBe("easy");
        expect(easy.warnings.some((line) => /hard work/.test(line))).toBe(false);
        // The spacing is read with what the run is: it is a hard day beside a hard Saturday.
        const beside = ok({ ...lined(week({ Sun: [], Sat: [session("strength", 60, "hard")] })), Sun: [{ ...session("run", 35, "easy"), parts: [run(35, { intensity: "vo2", intervals })] }] });
        expect(beside.warnings.some((line) => /Saturday and Sunday are both hard days/.test(line))).toBe(true);
      });
    });

    it("counts a hard Monday after the hard Sunday that closed last week as back to back, and not one after an easy Sunday or with nothing known of last week", () => {
      const monday = lined(week({ Mon: [session("strength", 60, "hard")] }));
      const said = (over: Partial<LayoutFacts>) => ok(monday, over).warnings.some((line) => /hard Sunday that closed last week/.test(line));
      expect(said({ lastWeekEndedHard: true })).toBe(true);
      expect(said({ lastWeekEndedHard: false })).toBe(false);
      expect(said({})).toBe(false);
      expect(ok(lined(week({ Mon: [session("strength", 60)] })), { lastWeekEndedHard: true }).warnings.some((line) => /closed last week/.test(line))).toBe(false);
    });

    it("refuses an exercise that is not in the catalog, one that cannot be built, a percentage, and a part that is not in the form asked for", () => {
      const strength = (parts: unknown[]) => ({ ...lined(), Sun: [{ ...session("strength", 5), parts }] });
      const said = (parts: unknown[]) => refused(strength(parts)).join(" ");
      expect(said([bench({ slug: "made-up-lift" })])).toBe("Sun session 1: unknown_slug: made-up-lift");
      expect(said([bench({ load: "75%" })])).toContain("percent_load: bench-press-flat: 75%. Give the load in kilograms.");
      expect(said([{ kind: "circuit", name: "Floor", rounds: 2, movements: [{ slug: "burpee", reps: 4 }, { slug: "broad-jump", reps: 3 }] }])).toContain("cannot_compile");
      expect(said([bench({ sets: { many: true } })])).toBe("Sun session 1: part 1 is not in the form asked for: sets is not a number from 1 or a range such as 8-10.");
      expect(said([{ kind: "movement", slug: "bench-press-flat", sets: 4 }])).toBe("Sun session 1: part 1 is not in the form asked for: has none of reps, seconds or metres.");
      expect(said([{ kind: "circuit", name: "One", rounds: 3, movements: [{ slug: "farmer-carry-db", metres: 30 }] }])).toContain("short_circuit");
    });

    it("says what is wrong with a load that is not one the app takes, and what it takes, so that the second answer can be right", () => {
      const strength = (parts: unknown[]) => ({ ...lined(), Sun: [{ ...session("strength", 5), parts }] });
      const said = (parts: unknown[]) => refused(strength(parts)).join(" ");
      // Words in place of a weight: the load is named, and so are the forms it can take.
      expect(said([bench({ load: "Light" })])).toBe('Sun session 1: bad_load: bench-press-flat: "Light" is not a load: write "80 kg" or "RIR 2", or leave it out');
      for (const load of ["+5 kg", "Assisted, RIR 12", "80 kg, RIR 2", "Light; 85%"]) {
        expect(said([bench({ load })])).toContain("bad_load");
      }
      // A load too long to keep: its length and the forms, and that words go in notes, in the part and in a station of a circuit.
      const long = "Familiar, submaximal load";
      expect(said([bench({ load: long })])).toBe('Sun session 1: part 1 is not in the form asked for: load "Familiar, submaximal…" is over 24 characters: write "80 kg" or "RIR 2"; words go in notes.');
      const station = said([{ kind: "circuit", name: "Carries", rounds: 3, movements: [{ slug: "farmer-carry-db", metres: 30, load: long }, { slug: "walking-lunge", metres: 12 }] }]);
      expect(station).toContain("part 1 is not in the form asked for: movement 1 load");
      // The coach is told only the first 160 characters of a reason: the forms are inside them.
      for (const reason of [said([bench({ load: long })]), station]) expect(reason.slice(0, 160)).toContain('"RIR 2"');
      // What it takes is as it was: kilograms and reps in reserve are read, and so is a load left out.
      for (const load of ["80 kg", "RIR 2", undefined]) expect(() => ok(strength([bench({ load })]))).not.toThrow();
    });

    it("DC-R3: limits the expanded workout rather than rejecting lists of 15 parts or 31 stations", () => {
      const parts = (count: number) => Array.from({ length: count }, () => squat({ slug: "pull-up-overhand", sets: 1, restSeconds: 30 }));
      const strength = (list: unknown[]) => ({ ...lined(), Sun: [{ ...session("strength", 120), parts: list }] });
      const circuit = (stations: number) => ({ kind: "circuit", name: "Stations", rounds: 2, movements: Array.from({ length: stations }, () => ({ slug: "farmer-carry-db", metres: 20 })) });
      const saved = layoutOf(JSON.parse(JSON.stringify(ok(strength([...parts(15), circuit(16), circuit(15)])).layout)))!;
      const sunday = weekToRows(saved, { today: WEEK, catalog, weekIndex: 0 }).rows.find((row) => row.day_index === 6);
      expect(sunday?.prescription.items).toHaveLength(77);
      const large = { ...circuit(25), rounds: 20 };
      expect(checked(strength([large])).ok).toBe(true);
      expect(refused(strength([large, ...parts(1)]))).toEqual([expect.stringContaining("500")]);
      expect(refused(strength([{ ...circuit(26), rounds: 19 }, bench({ sets: 2 })]))).toEqual([expect.stringContaining("warm-ups")]);
    });

    it("refuses an exercise the athlete said they cannot do, citing their statement, and the same layout is accepted when they said nothing or the day is outside their words (DC-K4)", () => {
      const days = { ...lined(), Mon: [{ ...session("strength", 60), parts: [bench(), squat(), ...exercises(40)] }] };
      const avoid = [{ label: "squats", patterns: ["squat"] }];
      expect(refused(days, { avoid })).toEqual(["Mon session 1: back-squat-high-bar is something the athlete said they cannot do."]);
      // Varying one input at a time: nothing said, a movement the statement vouches for, or the days their words hold for not being this one.
      expect(() => ok(days)).not.toThrow();
      expect(() => ok(days, { avoid: [{ ...avoid[0]!, except: ["back-squat-high-bar"] }] })).not.toThrow();
      expect(() => ok(days, { avoid: [{ ...avoid[0]!, until: "2027-01-17" }] })).not.toThrow();
      expect(() => ok(days, { avoid: [{ ...avoid[0]!, from: "2027-01-19" }] })).not.toThrow();
      expect(refused(days, { avoid: [{ ...avoid[0]!, from: "2027-01-18", until: "2027-01-18" }] })).toHaveLength(1);
    });

    it("refuses a run or a ride written into a session of another kind on a day they cannot do it, and accepts it on any other (DC-K4)", () => {
      const easyRun = { kind: "cardio", slug: "run-easy-z2", intensity: "z2", repeats: 1, intervals: [{ label: "Easy", effort: "easy", seconds: 600 }] };
      const days = { ...lined(), Mon: [{ ...session("hyrox", 60), parts: [easyRun, ...exercises(50)] }] };
      expect(() => ok(days)).not.toThrow();
      expect(refused(days, { unavailable: [{ from: "2027-01-18", until: "2027-01-18", modality: "run" }] })).toEqual(["Mon session 1: a run on a day the athlete said they cannot do it."]);
      expect(() => ok(days, { unavailable: [{ from: "2027-01-19", until: "2027-01-19", modality: "run" }] })).not.toThrow();
      expect(() => ok(days, { unavailable: [{ from: "2027-01-18", until: "2027-01-18", modality: "swim" }] })).not.toThrow();
    });

    it("takes an empty list of parts or steps for none, and does not refuse a session for the other kind's", () => {
      expect(() => ok({ ...lined(), Mon: [{ ...session("strength", 60), parts: exercises(60), steps: [] }], Tue: [{ ...session("swim", 40, "easy"), steps: ["200 m easy"], parts: [] }] })).not.toThrow();
      expect(refused({ ...lined(), Mon: [{ ...session("strength", 60), parts: [], steps: [] }] })).toEqual(["Mon session 1: no exercises."]);
    });

    it("refuses a dose of nothing: no sets and no reps", () => {
      for (const [what, over] of [["no sets", { sets: 0 }], ["no reps", { reps: "0" }], ["no reps as a number", { reps: 0 }]] as const) {
        expect(refused({ ...lined(), Mon: [{ ...session("strength", 60), parts: padded([bench(over)]) }] }), what).toHaveLength(1);
      }
      expect(() => ok({ ...lined(), Mon: [{ ...session("strength", 60), parts: padded([bench({ sets: 1, reps: "1" })]) }] })).not.toThrow();
    });

    it("warns of what they cannot do where the coach wrote it in a step, a note, the name of a circuit or the label of an interval, and not where it is left out", () => {
      const avoid = [{ label: "burpees", slugs: ["burpee"] }];
      const warned = (days: Record<string, unknown[]>, over: Partial<LayoutFacts> = {}) => ok(days, over).warnings.filter((line) => line.includes("burpees"));
      expect(warned({ ...lined(), Tue: [{ ...session("swim", 40, "easy"), steps: ["200 m easy", "Finish with 10 burpees on deck"] }] }, { avoid })).toHaveLength(1);
      expect(warned({ ...lined(), Mon: [{ ...session("strength", 60), parts: padded([bench({ notes: "Then burpees to finish" })]) }] }, { avoid })).toHaveLength(1);
      expect(warned({ ...lined(), Mon: [{ ...session("hyrox", 60), parts: [{ kind: "circuit", name: "Burpees and carries", rounds: 3, movements: [{ slug: "farmer-carry-db", metres: 20 }, { slug: "farmer-carry-kb", metres: 20 }] }, ...exercises(40)] }] }, { avoid })).toHaveLength(1);
      expect(warned({ ...lined(), Tue: [{ ...session("swim", 40, "easy"), steps: ["200 m easy", "No burpees today"] }] }, { avoid })).toHaveLength(0);
      expect(warned({ ...lined(), Tue: [{ ...session("swim", 40, "easy"), steps: ["200 m easy", "Finish with 10 burpees on deck"] }] })).toHaveLength(0);
    });

    it("cuts a step that is too long at a space, so that a figure at its end is not cut in two", () => {
      const read = parseWeekLayout(answer({ Mon: [{ ...session("swim", 30), steps: [`${"easy ".repeat(18)}steady 4000 m`] }] }));
      const step = "draft" in read ? read.draft.days["Mon"]![0]!.steps![0]! : "";
      expect(step.length).toBeLessThanOrEqual(100);
      expect(step.endsWith("steady")).toBe(true);
    });

    it("refuses a layout too long to keep with the rest of what is kept, and accepts a realistic week of twelve sessions of ten parts well inside it", () => {
      const heavy = (minutes: number, over: Record<string, unknown> = {}) => ({ ...session("strength", minutes), parts: Array.from({ length: 10 }, (_, index) => ({ kind: "movement", slug: MOVES[index % MOVES.length], role: index === 0 ? "main" : "accessory", sets: 4, reps: "8-10", load: "RIR 2", restSeconds: 120, notes: "Slow on the way down, hold the top for a second." })), ...over });
      const twelve = { Mon: [heavy(75), heavy(75)], Tue: [heavy(75), heavy(75)], Wed: [heavy(75), heavy(75)], Thu: [heavy(75), heavy(75)], Fri: [heavy(75), heavy(75)], Sat: [heavy(75), heavy(75)] };
      const result = ok(twelve);
      const stored = JSON.stringify([{ kind: "week", weekStart: WEEK, basis: "r1:2027-01-18", layout: result.layout, warnings: result.warnings, unmatched: [], because: {}, lastDone: {}, detail: true }]);
      expect(stored.length).toBeLessThan(25_000);
      expect(MAX_LAYOUT_BYTES).toBeLessThan(60_000);
      const long = (index: number) => ({ ...heavy(75), title: `Strength ${index}`, parts: Array.from({ length: 14 }, () => bench({ notes: "x".repeat(200) })) });
      expect(refused(Object.fromEntries(Object.keys(twelve).map((day) => [day, [long(0), long(1)]])))).toEqual(["The layout is too long to keep."]);
    });

    it("does not look at the exercises when no catalog is given, as when a layout is read again, and keeps what it was given", () => {
      const plain = checkLayout(drafted(week({ Mon: [{ ...session("strength", 60), parts: [bench({ slug: "made-up-lift" })] }] })), facts());
      expect(plain.ok && plain.layout.days.Mon[0]!.parts).toHaveLength(1);
      expect(checkLayout(drafted(), facts({ catalog })).ok).toBe(true);
    });
  });

  describe("what it is warned of", () => {
    const lift = (parts: unknown[], minutes = 60) => ({ ...lined(), Mon: [{ ...session("strength", minutes), parts }] });
    const warned = (days: Record<string, unknown[]>, over: Partial<LayoutFacts> = {}) => ok(days, over).warnings.filter((line) => line.includes(" kg"));
    const done = { "bench-press-flat": { on: "2027-01-15", sets: 3, reps: 5, topKg: 80, heaviestKg: 82 } };

    it("says that the exercises of a session do not add up to its minutes, with both figures and that it has no source, and does not refuse", () => {
      const short = lift([bench({ sets: 2, load: "RIR 2" })]);
      expect(ok(short).warnings).toEqual([expect.stringMatching(/Monday.*"strength session".*60.*\d+/)]);
      expect(ok(lift(padded([bench({ load: "RIR 2" })]))).warnings.filter((line) => line.includes("Monday"))).toEqual([]);
    });

    it("says that a load in kilograms has nothing logged behind it, or is more than double the heaviest set logged, and each says it has no source; it varies with the record and with nothing else", () => {
      const days = lift(padded([bench({ load: "91 kg" })]));
      const at = (load: string, heaviestKg: number) => warned(lift(padded([bench({ load })])), { lastDone: { "bench-press-flat": { ...done["bench-press-flat"], heaviestKg } } });
      // No record given: nothing is read against it.
      expect(warned(days)).toEqual([]);
      // A record with no sets of the movement.
      expect(warned(days, { lastDone: {} })).toEqual([expect.stringMatching(/Bench.*10 weeks.*91/)]);
      // Over double the heaviest it is, and at exactly double it is not: a step up is not warned of.
      expect(warned(lift(padded([bench({ load: "170 kg" })])), { lastDone: done })).toEqual([expect.stringMatching(/Bench.*170.*10 weeks.*82/)]);
      expect(warned(days, { lastDone: done })).toEqual([]);
      expect(at("200 kg", 100)).toEqual([]);
      expect(at("201 kg", 100)).toHaveLength(1);
      expect(at("91 kg", 91)).toEqual([]);
      // A load that is not in kilograms is not asked of the record, and a movement is told once however often it is used.
      expect(warned(lift(padded([bench({ load: "RIR 2" })])), { lastDone: {} })).toEqual([]);
      expect(warned(lift(padded([bench({ load: "90 kg" }), bench({ load: "90 kg" })])), { lastDone: {} })).toHaveLength(1);
    });

    it("is the same warnings for a layout read back as for the one just checked", () => {
      const result = ok(lift(padded([bench({ load: "90 kg" })])), { lastDone: {} });
      expect(result.warnings.length).toBeGreaterThan(0);
      expect(layoutWarnings(result.layout, { externalRuns: false, catalog, lastDone: {} })).toEqual(result.warnings);
    });
  });

  describe("as it is kept", () => {
    const kept = (): WeekLayout => ok({ ...lined(), Mon: [{ ...session("strength", 60), parts: padded() }], Wed: [{ ...session("run", 45), steps: ["10 min easy", "30 min steady"] }] }, { requireDetail: false }).layout;
    const damaged = (change: (copy: Copy) => void) => { const copy = JSON.parse(JSON.stringify(kept())) as Copy; change(copy); return layoutOf(copy); };

    it("DC-K4: new dose rules do not strip stored parts or mark an unchanged week stale", () => {
      const row = { kind: "cardio", slug: "row-erg", intensity: "z2", repeats: 3,
        intervals: [{ label: "Row", effort: "steady", seconds: 900, metres: 3000 }] };
      const circuit = { kind: "circuit", rounds: 2, name: "Work", movements: [
        { slug: "plank", sets: 2, seconds: 30 }, { slug: "farmer-carry-db", metres: 20 },
      ] };
      const days = { Mon: [{ ...session("hyrox", 30), parts: [row] }], Tue: [{ ...session("strength", 15), parts: [circuit] }] };
      expect(refused(days)).toHaveLength(2);
      const old = layoutOf({ weekStart: WEEK, days, reasons: [] })!;
      const calendar = weekToRows(old, { catalog, today: WEEK, weekIndex: 0 });
      expect(calendar.skipped).toEqual([]);
      expect(calendar.rows.map((r) => r.prescription.items.length)).toEqual([1, 4]);
      expect(calendar.rows[0]?.prescription.items[0]?.durationMin).toBe(45);
      expect(layoutFits(old, { ...head, unavailable: [] }, {}, WEEK, catalog)).toBe(true);
      expect(layoutFits(old, { ...head, unavailable: [] }, { sessionLimits: [
        { modality: "hyrox", maxMinutes: 40, provenance: "reported" },
      ] }, WEEK, catalog)).toBe(false);
    });

    it("reads back what was kept, parts and steps with it, and a ride's one cardio part", () => {
      const layout = kept();
      expect(layout.days.Mon[0]!.parts![0]).toMatchObject({ slug: "bench-press-flat", load: "80 kg" });
      expect(layoutOf(JSON.parse(JSON.stringify(layout)))).toEqual(layout);
      const withRide = ok({ ...lined(), Sat: [{ ...session("bike", 90, "easy"), parts: [{ kind: "cardio", slug: "bike-outdoor-easy", intensity: "z2", intervals: [{ label: "Steady", effort: "easy", seconds: 5400 }] }] }] }).layout;
      expect(layoutOf(JSON.parse(JSON.stringify(withRide)))).toEqual(withRide);
      expect(layoutOf(JSON.parse(JSON.stringify(withRide)))!.days.Sat[0]).toHaveProperty("parts");
      // A ride kept as steps, as every ride was before, is read as it was.
      const asSteps = ok({ ...lined(), Sat: [{ ...session("bike", 90, "easy"), steps: ["90 min easy"] }] }, { requireDetail: false }).layout;
      expect(layoutOf(JSON.parse(JSON.stringify(asSteps)))!.days.Sat[0]).toMatchObject({ steps: ["90 min easy"] });
    });

    it("leaves a session whose detail is damaged with its title, minutes and hardness and without its detail, and the rest of the layout as it was", () => {
      const parts = (copy: Copy) => copy.days["Mon"]![0]!["parts"] as Record<string, unknown>[];
      const cases: [string, (copy: Copy) => void][] = [
        ["a part of no known kind", (copy) => { parts(copy)[0]!["kind"] = "mystery"; }],
        ["a part with a dose that is not one", (copy) => { parts(copy)[1]!["sets"] = { many: true }; }],
        ["parts that are not a list", (copy) => { copy.days["Mon"]![0]!["parts"] = "bench"; }],
        ["no parts at all", (copy) => { copy.days["Mon"]![0]!["parts"] = []; }],
        ["a malformed part late in a long list", (copy) => { copy.days["Mon"]![0]!["parts"] = [...Array.from({ length: 15 }, () => parts(copy)[0]), { kind: "movement" }]; }],
      ];
      for (const [what, change] of cases) {
        const read = damaged(change);
        expect(read?.days.Mon, what).toEqual([{ modality: "strength", title: "strength session", minutes: 60, intensity: "moderate" }]);
        expect(read?.days.Wed[0], what).toHaveProperty("steps");
        expect(read?.days.Thu, what).toEqual(kept().days.Thu);
      }
      expect(damaged((copy) => { copy.days["Wed"]![0]!["steps"] = ["one", 2]; })?.days.Wed).toEqual([{ modality: "run", title: "run session", minutes: 45, intensity: "moderate" }]);
      expect(damaged((copy) => { copy.days["Wed"]![0]!["steps"] = []; })?.days.Wed[0]).not.toHaveProperty("steps");
      expect(damaged((copy) => { copy.days["Wed"]![0]!["held"] = true; })?.days.Wed[0]).not.toHaveProperty("steps");
      // The minutes are still what makes a layout unreadable.
      expect(damaged((copy) => { copy.days["Mon"]![0]!["minutes"] = 3; })).toBeNull();
    });

    it("reads a layout that was kept without any detail as it was", () => {
      const old = { weekStart: WEEK, reasons: [], days: { Mon: [{ modality: "strength", title: "Lift", minutes: 60, intensity: "moderate" }] } };
      expect(layoutOf(old)).toMatchObject({ days: { Mon: [{ title: "Lift" }], Tue: [] } });
    });
  });

  describe("against what they said since it was kept", () => {
    const stored = () => ok({ ...lined(), Mon: [{ ...session("strength", 60), parts: [squat(), ...exercises(60)] }] }).layout;
    const noPlanAbsence = { ...head, unavailable: [] };
    const told = { avoid: [{ label: "squats", patterns: ["squat"], provenance: "reported" }] };

    it("checks a newly stated session limit only on the days still ahead", () => {
      const limits = { sessionLimits: [{ modality: "strength", maxMinutes: 30, days: ["Mon"], provenance: "reported" }] };
      expect(layoutFits(stored(), noPlanAbsence, limits, WEEK, catalog)).toBe(false);
      expect(layoutFits(stored(), noPlanAbsence, limits, "2027-01-19", catalog)).toBe(true);
    });

    it("no longer fits when they said they cannot do an exercise it uses, and does when they said nothing or it was before it, and is not read for it without the catalog (DC-K4)", () => {
      expect(layoutFits(stored(), noPlanAbsence, {}, WEEK, catalog)).toBe(true);
      expect(layoutFits(stored(), noPlanAbsence, told, WEEK, catalog)).toBe(false);
      expect(layoutFits(stored(), noPlanAbsence, told, WEEK)).toBe(true);
      // A statement that ended before the week, or holds only from after the session's day, leaves it fitting.
      expect(layoutFits(stored(), noPlanAbsence, { avoid: [{ ...told.avoid[0]!, until: "2027-01-10" }] }, WEEK, catalog)).toBe(true);
      expect(layoutFits(stored(), noPlanAbsence, { avoid: [{ ...told.avoid[0]!, from: "2027-01-20" }] }, WEEK, catalog)).toBe(true);
      // The days that have gone by are not held against it.
      expect(layoutFits(stored(), noPlanAbsence, told, "2027-01-19", catalog)).toBe(true);
    });

    it("no longer fits when an injury on their list in the app loads what a session uses, and does when the list holds none, or only an injury that is resolved (DC-V1)", () => {
      const injury = (over: Record<string, unknown> = {}) => ({ id: "6f1c2a40-5d9e-4a51-9c7e-0b8a1f2d3c4e", region: "knee", kind: "strain", severity: "moderate", affected_muscles: ["quads"], resolved_at: null, ...over });
      const listed = (...rows: Record<string, unknown>[]) => avoidFromInjuries(activeInjuriesOf({ limitations: rows }));
      expect(layoutFits(stored(), noPlanAbsence, {}, WEEK, catalog, listed())).toBe(true);
      expect(layoutFits(stored(), noPlanAbsence, {}, WEEK, catalog, listed(injury()))).toBe(false);
      expect(layoutFits(stored(), noPlanAbsence, {}, WEEK, catalog, listed(injury({ resolved_at: "2027-01-10T00:00:00Z" })))).toBe(true);
      // The days that have gone by are not held against it: only from Sunday on, when the week has no session, does the injury hold, and its runs of Wednesday and Friday are of days that are over.
      expect(layoutFits(stored(), noPlanAbsence, {}, "2027-01-24", catalog, listed(injury()))).toBe(true);
    });

    it("does not need the detail again when it is read for a fit: a layout whose detail was lost still fits", () => {
      const bare: WeekLayout = { ...stored(), days: { ...stored().days, Mon: [{ modality: "strength", title: "Lift", minutes: 60, intensity: "moderate" }] } };
      expect(layoutFits(bare, noPlanAbsence, {}, WEEK, catalog)).toBe(true);
    });
  });

  it("is a layout the checks accept, for the one the preview shows", () => {
    const shown = weekLayout();
    const result = checkLayout(drafted(JSON.parse(JSON.stringify(shown.days))), { weekStart: shown.weekStart, unavailable: [], sessionLimits: [], externalRuns: false, catalog, requireDetail: true });
    expect(result.ok, result.ok ? "" : result.reasons.join()).toBe(true);
    const runs = weekLayout(true);
    expect(checkLayout(drafted(JSON.parse(JSON.stringify(runs.days))), { weekStart: runs.weekStart, unavailable: [], sessionLimits: [], externalRuns: true, held: {}, catalog, requireDetail: true }).ok).toBe(true);
  });
});

describe("the layout of a week that was accepted", () => {
  const entry = (status: string, weekStart: string, id: string) => ({ status, weekStart, id });

  it("is the latest accepted for that week, with the rows oldest first, and is none while the only one is open, declined or for another week", () => {
    const rows = [entry("approved", WEEK, "first"), entry("pending", WEEK, "open"), entry("approved", "2027-01-25", "later week"), entry("approved", WEEK, "second"), entry("rejected", WEEK, "declined")];
    expect(acceptedLayoutOf(rows, WEEK)?.id).toBe("second");
    expect(acceptedLayoutOf(rows.filter((row) => row.id !== "second"), WEEK)?.id).toBe("first");
    expect(acceptedLayoutOf([entry("pending", WEEK, "a"), entry("rejected", WEEK, "b"), entry("stale", WEEK, "c")], WEEK)).toBeUndefined();
    expect(acceptedLayoutOf([], WEEK)).toBeUndefined();
  });
});

describe("what the athlete told the coach since a layout was written", () => {
  const stored = (): WeekLayout => {
    const checked = checkLayout(drafted(), facts());
    if (!checked.ok) throw new Error(checked.reasons.join(" "));
    return checked.layout;
  };
  const absent = (day: string, extra: Record<string, unknown> = {}) => ({ unavailable: [{ from: day, until: day, provenance: "reported", ...extra }] });
  const noPlanAbsence = { ...head, unavailable: [] };

  it("still fits when nothing they said touches it, and does not when they said they cannot train on a day it has a session", () => {
    expect(layoutFits(stored(), noPlanAbsence, {}, WEEK)).toBe(true);
    expect(layoutFits(stored(), noPlanAbsence, absent("2027-01-21"), WEEK)).toBe(false);
    // Varying one input: the same absence on a day with no session, or before the days asked for, leaves it fitting.
    expect(layoutFits(stored(), noPlanAbsence, absent("2027-01-24"), WEEK)).toBe(true);
    expect(layoutFits(stored(), noPlanAbsence, absent("2027-01-21"), "2027-01-22")).toBe(true);
  });

  it("does not fit when someone else now sets the runs it wrote, and does when the runs are not theirs", () => {
    const elsewhere = { runSchedule: { source: "the club", days: ["Wed", "Fri"], provenance: "reported" } };
    expect(layoutFits(stored(), noPlanAbsence, elsewhere, WEEK)).toBe(false);
    expect(layoutFits(stored(), noPlanAbsence, {}, WEEK)).toBe(true);
  });

  it("DC-K4: a new Friday run or a moved Wednesday run invalidates an open week", () => {
    const elsewhere = { runSchedule: { source: "club", days: ["Wed"], provenance: "reported" } };
    const layout = stored();
    layout.days.Wed[0]!.held = true;
    layout.days.Fri = [];
    expect(layoutFits(layout, noPlanAbsence, elsewhere, WEEK)).toBe(true);
    const friday = { date: "2027-01-22", text: "Intervals" };
    expect(layoutFits(layout, noPlanAbsence, { ...elsewhere, toldRuns: [friday] }, WEEK)).toBe(false);
    const moved = { ...elsewhere, toldRuns: [{ ...friday, movedFrom: "2027-01-20" }] };
    layout.days.Fri = [...layout.days.Wed];
    expect(layoutFits(layout, noPlanAbsence, moved, WEEK)).toBe(false);
    layout.days.Wed = [];
    expect(layoutFits(layout, noPlanAbsence, moved, WEEK)).toBe(true);
  });

  it("reads the stated facts as one: the plan's absences with theirs, whether the runs are set elsewhere, and what else is held", () => {
    const facts = statedFactsOf({ unavailable: [{ from: "2027-01-19", until: "2027-01-19" }], facts: { held: { swim: 40 } } }, { runSchedule: { source: "the club", days: ["Wed"], provenance: "reported" }, ...absent("2027-01-21") }, WEEK);
    expect(facts.externalRuns).toBe(true);
    expect(facts.held).toEqual({ swim: 40 });
    expect(facts.unavailable.map((entry) => entry.from).sort()).toEqual(["2027-01-19", "2027-01-21"]);
    expect(statedFactsOf({ unavailable: [], facts: {} }, {}, WEEK)).toMatchObject({ externalRuns: false, held: {}, unavailable: [], sessionLimits: [] });
  });

  it("names the days their runs are on as the days they usually run with the days they stated, in week order, once each", () => {
    expect(runDaysOf({ runSchedule: { source: "the club", days: ["Fri", "Wed"], provenance: "reported" } }, ["Wed", "Sun"])).toEqual(["Wed", "Fri", "Sun"]);
    expect(runDaysOf({}, ["Tue"])).toEqual(["Tue"]);
    expect(runDaysOf({}, ["Tue"], ["Thu", "Tue"])).toEqual(["Tue", "Thu"]);
    expect(runDaysOf({}, [])).toEqual([]);
  });
});
