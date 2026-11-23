import { describe, expect, it } from "vitest";
import type { CoachPlan, PlanSession } from "./plan-eval";
import { runnerProfileFromExport } from "./run-profile";
import { mergeRunReply, parseRunReply, runBrief, runWeeks } from "./run-specialist";
import { prepareModelPayload } from "./outbound";

const run = (day: string, minutes: number, km: number, avg: number, max: number) => ({
  garmin_activity_id: Number(day.replaceAll("-", "")), started_at: `${day}T06:02:00Z`, sport: "running", duration_s: minutes * 60, distance_m: km * 1000,
  summary: { averageHR: avg, maxHR: max },
});
const profile = runnerProfileFromExport({
  exported_at: "2027-01-17T18:00:00Z",
  garmin_activities: ["2026-12-29", "2026-12-31", "2027-01-05", "2027-01-07", "2027-01-12", "2027-01-14"].map((day) => run(day, 40, 6.5, 140, 170)),
});

const slot = (title: string, minutes: number, intensity: PlanSession["intensity"]): PlanSession => ({ modality: "run", title, minutes, intensity });
const head: CoachPlan = {
  goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [],
  phases: [{ name: "Base", startDate: "2027-01-18", endDate: "2027-02-14", emphasis: [], weeklyHours: 6, rationale: "" }],
  detailedWeeks: [
    { weekStart: "2027-01-18", days: { Mon: [{ modality: "strength", title: "Lower", minutes: 60, intensity: "hard" }], Tue: [slot("Run", 40, "easy")], Thu: [{ modality: "hyrox", title: "Stations", minutes: 45, intensity: "moderate", parts: [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ label: "Exit", effort: "easy", seconds: 240 }], repeats: 2 }, { kind: "cardio", slug: "row-erg", intensity: "z2", intervals: [{ label: "Row", effort: "easy", seconds: 300 }] }] }], Sat: [slot("Long run", 55, "easy")] } },
    { weekStart: "2027-01-25", days: { Tue: [slot("Run", 60, "easy")], Sat: [slot("Long run", 70, "easy")], Sun: [{ modality: "hyrox", title: "Race", minutes: 90, intensity: "hard", race: true }] } },
  ],
};

describe("run specialist", () => {
  it("lists the head coach's run slots with the limits the athlete's own running sets, week after week", () => {
    const [first, second] = runWeeks(head, profile);
    expect(first).toMatchObject({ weekStart: "2027-01-18", phase: { name: "Base" }, headMinutes: 95, maxMinutes: 88 });
    expect(first!.slots).toEqual([{ day: "Tue", slot: 0, title: "Run", minutes: 40, intensity: "easy" }, { day: "Sat", slot: 0, title: "Long run", minutes: 55, intensity: "easy" }]);
    expect(first!.others).toEqual([{ day: "Mon", modality: "strength", title: "Lower", minutes: 60, intensity: "hard" }, { day: "Thu", modality: "hyrox", title: "Stations", minutes: 45, intensity: "moderate", runMinutes: 8 }]);
    expect(first!.maxRunMinutes).toBe(46);
    expect(second!.maxMinutes).toBe(Math.ceil(88 * 1.1));
    expect(second!.races).toEqual([{ day: "Sun", date: "2027-01-31" }]);
  });

  it("puts a reply into the plan slot by slot and reports a slot left empty or invented", () => {
    const reply = parseRunReply(JSON.stringify({
      sessions: [
        { weekStart: "2027-01-18", day: "Tue", slot: 0, title: "Easy aerobic", minutes: 40, intensity: "easy", why: "Base.", parts: [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ label: "Easy", effort: "easy", seconds: 2400 }] }] },
        { weekStart: "2027-01-18", day: "Fri", slot: 0, title: "Invented", minutes: 30, intensity: "easy", why: "", parts: [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ label: "Easy", effort: "easy", seconds: 1800 }] }] },
      ],
      flags: [{ where: "2027-01-25", issue: "Cut the long run to stay within the ramp." }],
    }));
    if (!("reply" in reply)) throw new Error(reply.errors.join());
    const merged = mergeRunReply(head, reply.reply);
    expect(merged.plan.detailedWeeks[0]!.days.Tue![0]).toMatchObject({ title: "Easy aerobic", parts: [{ slug: "run-easy-z2" }] });
    expect(merged.plan.detailedWeeks[0]!.days.Mon).toEqual(head.detailedWeeks[0]!.days.Mon);
    expect(merged.unfilled).toContain("2027-01-18 Sat #0");
    expect(merged.unknown).toEqual(["2027-01-18 Fri #0"]);
    expect(reply.reply.flags).toHaveLength(1);
  });

  it("rejects a reply that is not JSON, has no sessions, or carries something other than cardio parts", () => {
    expect(parseRunReply("Here is the plan")).toEqual({ errors: ["The reply is not JSON."] });
    expect(parseRunReply("{}")).toEqual({ errors: ["sessions is missing."] });
    const lift = { weekStart: "2027-01-18", day: "Tue", slot: 0, title: "x", minutes: 30, intensity: "easy", parts: [{ kind: "movement", slug: "back-squat", sets: 3, reps: 5 }] };
    expect(parseRunReply(JSON.stringify({ sessions: [lift] }))).toMatchObject({ errors: [expect.stringContaining("cardio")] });
  });

  it("sends pace and volume with Garmin consent and heart figures only with health consent too", () => {
    const brief = runBrief(profile, head);
    const base = {
      today: "2027-01-17", context: { questions: [] } as never, memory: [], limitations: [], brief,
    };
    const shared = (consent: Parameters<typeof prepareModelPayload>[1]) => JSON.stringify(prepareModelPayload(base, consent).payload.brief);
    expect(shared({ granted: true })).not.toContain("typicalPace");
    expect(shared({ granted: false, garmin: true })).toContain("typicalPace");
    expect(shared({ granted: false, garmin: true })).not.toContain("maxObservedBpm");
    expect(shared({ granted: true, garmin: true })).toContain("maxObservedBpm");
    expect(shared({ granted: false, garmin: true })).not.toContain("avgBpm");
  });
});
