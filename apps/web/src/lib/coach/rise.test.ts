import { addDaysISO } from "@hta/domain";
import { describe, expect, it } from "vitest";
import type { TrainingEvent } from "./events";
import type { CoachPlan } from "./plan-eval";
import { evaluateProgression, MODALITIES, type ModalityMinutes } from "./progression-eval";
import { buildSkeleton, heldToRamp, type Skeleton } from "./progression-skeleton";
import { CONVENTIONAL_RISE, RAIL_RISE, RISE_EVIDENCE, RISE_WARNS_ONLY } from "./rise";
import { reconcileCandidate, type PhaseIntent, type RoadmapCandidate, type RoadmapFacts } from "./roadmap-candidate";
import { skeletonFindings } from "./skeleton-contract";

const mins = (values: Partial<ModalityMinutes>): ModalityMinutes => ({ strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0, ...values });
const steady = (values: Partial<ModalityMinutes>, weeks = 4) => Array.from({ length: weeks }, () => mins(values));

describe("how fast a week may rise", () => {
  it("rests the highest rise it allows on one study, says what that study does not show, and calls the rest a convention", () => {
    expect(RISE_EVIDENCE.rail).toBe(1.3);
    expect(RISE_EVIDENCE.source).toMatch(/Nielsen/);
    expect(`${RISE_EVIDENCE.finding} ${RISE_EVIDENCE.limits}`).toMatch(/novice runners/);
    expect(RAIL_RISE).toMatchObject({ basis: "cited", fail: RISE_EVIDENCE.rail, hold: { chronic: RISE_EVIDENCE.acuteChronic.ratio, chronicCoupled: true } });
    expect(RISE_EVIDENCE.acuteChronic.limits).toMatch(/team sports/i);
    expect(CONVENTIONAL_RISE.basis).toBe("assumed");
    expect(Object.values(CONVENTIONAL_RISE.hold).filter((value): value is number => value !== null).every((value) => value < RISE_EVIDENCE.rail)).toBe(true);
  });

  it("holds a week to the policy it is given, and to the conventional one when it is given none", () => {
    const prior = steady({ strength: 100, run: 100, bike: 100 });
    const asked = mins({ strength: 200, run: 200, bike: 200 });
    const [byDefault, conventional, railed] = [heldToRamp(asked, prior), heldToRamp(asked, prior, undefined, CONVENTIONAL_RISE), heldToRamp(asked, prior, undefined, RAIL_RISE)];
    expect(byDefault).toEqual(conventional);
    // Each modality, and the whole week, moves only as far as the policy lets it from the larger of the last two weeks.
    expect(conventional.bike).toBe(120);
    expect(conventional.run).toBe(110);
    expect(railed.bike).toBe(130);
    expect(railed.run).toBe(130);
    expect(railed.strength).toBe(130);
    expect(MODALITIES.reduce((sum, key) => sum + railed[key], 0)).toBeLessThanOrEqual(Math.floor(300 * RISE_EVIDENCE.rail) + 5);
    expect(MODALITIES.reduce((sum, key) => sum + conventional[key], 0)).toBeLessThan(MODALITIES.reduce((sum, key) => sum + railed[key], 0));
  });

  it("holds a week to the mean of the last four with the week in it as the studies take it, and to the four before it when it is not, and to neither when the policy has none", () => {
    const rising = [mins({ bike: 100 }), mins({ bike: 100 }), mins({ bike: 100 }), mins({ bike: 130 }), mins({ bike: 169 })];
    const asked = mins({ bike: 400 });
    const none = { ...RAIL_RISE, hold: { ...RAIL_RISE.hold, chronic: null } };
    // The step alone: 30% over the larger of the last two weeks (169).
    expect(heldToRamp(asked, rising, undefined, none).bike).toBe(219);
    // With the week in the four: a week of w against the mean of 100, 130, 169 and w is at most 1.3 when w <= 1.3 x (399 + w) / 4, that is w <= 1.3 x 399 / (4 - 1.3) = 192.
    const coupled = heldToRamp(asked, rising, undefined, RAIL_RISE).bike;
    expect(coupled).toBeLessThanOrEqual(192);
    expect(coupled).toBeGreaterThan(169);
    expect(coupled / ((100 + 130 + 169 + coupled) / 4)).toBeLessThanOrEqual(1.3 + 1e-9);
    // The four before it: 1.25 times the mean of 100, 100, 130 and 169 (125) is 156.
    expect(heldToRamp(asked, rising, undefined, { ...RAIL_RISE, hold: { ...RAIL_RISE.hold, chronic: 1.25, chronicCoupled: false } }).bike).toBeLessThanOrEqual(156);
  });

  it("calls the other written limits conventions when it warns of them: the build length and the depth of an easier phase", () => {
    const week = (index: number, minutes: number) => ({ weekStart: addDaysISO("2027-01-04", index * 7), days: { Mon: [{ modality: "strength" as const, title: "Lift", minutes, intensity: "moderate" as const }] } });
    const phase = (name: string, from: number, until: number, weeklyHours: number) => ({ name, startDate: addDaysISO("2027-01-04", from * 7), endDate: addDaysISO("2027-01-04", until * 7 + 6), emphasis: [], weeklyHours, rationale: "" });
    const plan = {
      goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [],
      phases: [phase("Build", 0, 4, 5), phase("Deload", 5, 5, 4.5)],
      detailedWeeks: [100, 104, 108, 112, 116, 90].map((minutes, index) => week(index, minutes)),
    } as CoachPlan;
    const findings = evaluateProgression(plan, { priorWeeklyMinutes: [100, 100], races: [] });
    const long = findings.find((finding) => finding.code === "no_easier_week");
    const shallow = findings.find((finding) => finding.code === "shallow_deload");
    expect(long?.detail).toContain("a convention with no source");
    expect(shallow?.detail).toContain("a convention with no source");
  });

  describe("on a season", () => {
    const events: TrainingEvent[] = [{ date: "2027-05-08", kind: "ride", priority: "A", name: "ride", minutes: 400 }];
    const recent = steady({ strength: 90, run: 60, swim: 40, bike: 60, mobility: 30 }, 8);
    const start = "2027-01-18";
    const rampFindings = (skeleton: Skeleton, riseFail?: number) => skeletonFindings(skeleton, events, recent, start, riseFail !== undefined ? { riseFail } : {})
      .filter((finding) => /ramp/.test(finding.code));
    const jumped = (share: number): Skeleton => {
      const built = buildSkeleton({ start, events, recent });
      const weeks = built.weeks.map((week, index) => (index === 6 ? { ...week, minutes: { ...week.minutes, run: Math.round(built.weeks[5]!.minutes.run * share) } } : week));
      return { ...built, weeks: weeks.map((week) => ({ ...week, total: MODALITIES.reduce((sum, key) => sum + week.minutes[key], 0) })) };
    };

    it("fails a rise of 27% for running by default and warns of it under the highest rise a source supports, calling the guideline a convention", () => {
      const skeleton = jumped(1.27);
      expect(rampFindings(skeleton).filter((finding) => finding.level === "fail").map((finding) => finding.code)).toContain("run_ramp");
      const railed = rampFindings(skeleton, RISE_EVIDENCE.rail);
      expect(railed.filter((finding) => finding.level === "fail")).toEqual([]);
      const warned = railed.filter((finding) => finding.code === "run_ramp");
      expect(warned.map((finding) => finding.level)).toEqual(["warn"]);
      expect(warned[0]!.detail).toContain("a convention with no source");
    });

    it("fails a rise of 45% for running by default and under the highest rise a source supports, without calling its failing a convention", () => {
      const skeleton = jumped(1.45);
      for (const riseFail of [undefined, RISE_EVIDENCE.rail]) {
        const failed = rampFindings(skeleton, riseFail).filter((finding) => finding.level === "fail" && finding.code === "run_ramp");
        expect(failed, String(riseFail)).toHaveLength(1);
        expect(failed[0]!.detail).not.toContain("convention");
      }
    });

    it("only warns of a rise of 45% for running when a rise never fails, as the roadmap is judged, and calls the guideline a convention", () => {
      const findings = rampFindings(jumped(1.45), RISE_WARNS_ONLY);
      expect(findings.filter((finding) => finding.level === "fail")).toEqual([]);
      const warned = findings.filter((finding) => finding.code === "run_ramp");
      expect(warned.map((finding) => finding.level)).toEqual(["warn"]);
      expect(warned[0]!.detail).toContain("a convention with no source");
    });
  });

  describe("on an athlete the planner was not written for", () => {
    // A swimmer who runs and does no lifting or riding, for a swim and run season.
    const recent = steady({ swim: 120, run: 50, mobility: 20 }, 10);
    const facts: RoadmapFacts = { start: "2027-02-01", events: [{ date: "2027-04-24", kind: "general", priority: "A", name: "open-water swim", minutes: 90 }], recent, held: {} };
    const phase = (role: PhaseIntent["role"], from: string, until: string, targets: PhaseIntent["targets"]): PhaseIntent => ({ id: `${role}-${from}`, role, from, until, objective: `${role} from ${from}`, targets, basis: "assumed" });
    const candidate: RoadmapCandidate = {
      id: "held-out",
      phases: [
        phase("build", "2027-02-01", "2027-02-21", { swim: 300, run: 150 }),
        phase("deload", "2027-02-22", "2027-02-28", { swim: 160, run: 70 }),
        phase("build", "2027-03-01", "2027-03-28", { swim: 360, run: 180 }),
        phase("taper", "2027-03-29", "2027-04-11", { swim: 180, run: 80 }),
        phase("taper", "2027-04-12", "2027-04-24", { swim: 90, run: 40 }),
      ],
    };
    const weeksOf = (rise: Parameters<typeof reconcileCandidate>[2]) => reconcileCandidate(candidate, facts, rise).skeleton.weeks;

    it("reaches higher under the highest rise a source supports than under the convention, and never past it from one week to the next", () => {
      const [railed, conventional] = [weeksOf(RAIL_RISE), weeksOf(CONVENTIONAL_RISE)];
      expect(Math.max(...railed.map((week) => week.total))).toBeGreaterThan(Math.max(...conventional.map((week) => week.total)));
      railed.forEach((week, index) => {
        if (index < 2 || week.kind !== "build") return;
        const reference = Math.max(railed[index - 1]!.total, railed[index - 2]!.total);
        expect(week.total, week.weekStart).toBeLessThanOrEqual(Math.max(reference * RISE_EVIDENCE.rail, reference + 30));
      });
      expect(weeksOf(RAIL_RISE)[0]!.weekStart).toBe(addDaysISO("2027-02-01", 0));
    });
  });
});
