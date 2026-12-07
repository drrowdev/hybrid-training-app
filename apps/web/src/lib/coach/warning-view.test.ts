import { describe, expect, it } from "vitest";
import { addDaysToYmd } from "../dates";
import type { HistorySession } from "./plan-guidelines";
import { seedCatalog } from "./seed-catalog";
import type { CoachPart } from "./session-parts";
import { warningRows } from "./warning-view";
import { layoutWarnings, type LayoutSession, type WeekLayout } from "./week-layout";

const WEEK = "2027-01-18";
const catalog = seedCatalog();
const slugOf = (pattern: string): string => catalog.find((entry) => entry.pattern === pattern)!.slug;
const main = (slug: string, load: string): CoachPart => ({ kind: "movement", slug, role: "main", sets: 4, reps: "5", load });
const lift = (title: string, slug: string, load: string, over: Partial<LayoutSession> = {}): LayoutSession => ({ modality: "strength", title, minutes: 60, intensity: "moderate", parts: [main(slug, load)], ...over });
const plain = (modality: LayoutSession["modality"], title: string, minutes: number, intensity: LayoutSession["intensity"] = "easy", over: Partial<LayoutSession> = {}): LayoutSession => ({ modality, title, minutes, intensity, steps: ["Easy"], ...over });
const weekHistory = (back: number, minutes: number): HistorySession[] => [0, 2, 4].map((day) => ({ day: addDaysToYmd(WEEK, -7 * back + day), modality: "strength" as const, minutes: minutes / 3 }));
const history: HistorySession[] = [200, 200, 200, 150, 200, 200, 155, 200].flatMap((minutes, index) => weekHistory(8 - index, minutes)).concat({ day: addDaysToYmd(WEEK, -10), modality: "run", minutes: 45 });

describe("a warning of a layout as a line to scan", () => {
  // Every kind of warning the checks write, from one layout that departs from all of them.
  const squat = slugOf("squat");
  const hinge = slugOf("hinge");
  const layout: WeekLayout = {
    weekStart: WEEK, reasons: [],
    days: {
      Mon: [lift("Squat day", squat, "130 kg", { intensity: "hard" }), lift("Hinge day", hinge, "140 kg", { intensity: "hard" }), plain("mobility", "Mobility", 20), plain("mobility", "More mobility", 20)],
      Tue: [plain("run", "Long run", 250, "moderate")],
      Wed: [plain("swim", "Technique", 45, "moderate", { held: true, setBy: "swim_plan" }), lift("Deep squats and rows", squat, "RIR 2", { minutes: 15, intensity: "hard" })],
      Thu: [lift("Heavy squats", squat, "150 kg", { intensity: "hard" })],
      Fri: [plain("run", "Tempo run", 90, "hard")],
      Sat: [lift("Press day", "bench-press-flat", "100 kg", { minutes: 60 })],
      Sun: [plain("bike", "Ride", 60)],
    },
  };
  const lines = layoutWarnings(layout, {
    planned: { strength: 100, run: 30, swim: 30 }, externalRuns: false, statedWeeklyMinutes: 120, avoid: [{ label: "deep squats" }], catalog, lastDone: {}, history,
    fallingLifts: { [squat]: 100 }, blockLifts: ["bench-press-flat"], weekStart: WEEK, today: "2027-01-17",
    unavailable: [{ from: "2027-01-20", until: "2027-01-20", modality: "swim" }], sessionLimits: [{ modality: "swim", maxMinutes: 30, days: ["Wed"] }],
  }, [{ guideline: "week-rise", why: "Last week was cut short." }]);
  const rows = warningRows(lines);

  it("knows every sentence the checks write for a layout, so that none is shown without what it is about", () => {
    expect(lines.length).toBeGreaterThan(14);
    expect(rows.filter((row) => row.subject === null).map((row) => row.text)).toEqual([]);
    const subjects = new Set(rows.map((row) => row.subject));
    for (const subject of ["Against what you said", "Swim plan", "Your time", "Weekly rise", "Longest run", "Falling lift", "Busy day", "Long session", "Spacing", "Heavy leg work", "Block lifts", "Week total", "Strength against plan"]) {
      expect(subjects, subject).toContain(subject);
    }
  });

  it("puts what the athlete said first, then their record, then the conventions, then the plan's minutes, and keeps the checks' order within each", () => {
    const at = (subject: string) => rows.findIndex((row) => row.subject === subject);
    expect(rows.slice(0, 4).map((row) => row.subject)).toEqual(["Your time", "Against what you said", "Swim plan", "Swim plan"]);
    expect(at("Swim plan")).toBeLessThan(at("Weekly rise"));
    expect(at("Falling lift")).toBeLessThan(at("Busy day"));
    expect(at("Block lifts")).toBeLessThan(at("Strength against plan"));
    expect(new Set(rows.slice(-5).map((row) => row.subject))).toEqual(new Set(["Strength against plan", "Running against plan", "Mobility against plan", "Riding against plan", "Week total"]));
  });

  it("anchors a warning to its day or to the days it names, and to none when it is about the week", () => {
    const by = (subject: string) => rows.filter((row) => row.subject === subject).map((row) => row.where);
    expect(by("Busy day")).toEqual([["Mon"]]);
    expect(by("Long session")).toEqual([["Tue"]]);
    expect(by("Heavy leg work")).toEqual([["Mon", "Wed", "Thu"]]);
    expect(by("Weekly rise")).toEqual([[]]);
  });

  it("moves the rule a guideline rests on and the coach's reason behind the line, and keeps the figures in it", () => {
    const rise = rows.find((row) => row.subject === "Weekly rise")!;
    expect(rise.text).toMatch(/^The week comes to \d+ min, [\d.]+ times the biggest of the last 8 weeks, \d+ min\.$/);
    expect(rise.why).toBe("Coaches build about 10% a week. Reason: Last week was cut short.");
    expect(rows.find((row) => row.subject === "Longest run")!.why).toBe("Coaches add 15 to 20 min at a time. No reason given.");
    expect(rows.find((row) => row.subject === "Busy day")!.why).toBeNull();
  });

  it("leaves a sentence it does not know whole and with no subject, and keeps the order it was given", () => {
    expect(warningRows(["Something new. Coaches do not do this. No reason given."])).toEqual([{ subject: null, where: [], text: "Something new.", why: "Coaches do not do this. No reason given." }]);
    expect(warningRows(["Something new.", "The week has no rest day."]).map((row) => row.subject)).toEqual([null, "Spacing"]);
  });

  it("reads the guideline sentences the layout above did not need", () => {
    expect(warningRows(["7 weeks in a row without a lighter one, this week included. Coaches plan a lighter week every 3 to 6 weeks. No reason given."])).toEqual([
      { subject: "Lighter week", where: [], text: "7 weeks in a row without a lighter one, this week included.", why: "Coaches plan a lighter week every 3 to 6 weeks. No reason given." },
    ]);
    expect(warningRows(["The week comes to 295 min, and nothing is on record for the last 8 weeks to compare it with. No reason given."])[0]).toMatchObject({ subject: "Weekly rise", why: "No reason given." });
    expect(warningRows(["Running: 90 min, and no run on record in the last 30 days to compare it with. No reason given."])[0]).toMatchObject({ subject: "Longest run", text: "90 min, and no run on record in the last 30 days to compare it with." });
    expect(warningRows(["Mon, \"Squat day\": the exercises add up to about 70 min, and the session says 60."])[0]).toMatchObject({ subject: "Session length", where: ["Mon"] });
  });
});
