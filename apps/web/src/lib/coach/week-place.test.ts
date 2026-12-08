import { describe, expect, it } from "vitest";
import { weekToRows } from "./coach-program";
import type { Day } from "./plan-eval";
import { seedCatalog } from "./seed-catalog";
import type { CoachPart } from "./session-parts";
import { placesOfDay, scheduleTitle } from "./week-place";
import type { LayoutSession, WeekLayout } from "./week-layout";

const catalog = seedCatalog();
const lift: CoachPart[] = [{ kind: "movement", slug: "bench-press-flat", role: "main", sets: 3, reps: "5", load: "75%", restSeconds: 150 }];
const ride: CoachPart[] = [{ kind: "cardio", slug: "bike-outdoor-easy", intensity: "z2", intervals: [{ label: "Steady", effort: "steady", seconds: 2700 }] }];
const made = (modality: LayoutSession["modality"], title: string, extra: Partial<LayoutSession> = {}): LayoutSession => ({ modality, title, minutes: 45, intensity: "moderate", ...extra });
const laid = (days: Partial<Record<Day, LayoutSession[]>>): WeekLayout => ({ weekStart: "2027-01-18", reasons: [], days: { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [], ...days } });
const slugOf = (kind: "run" | "bike" | "row") => catalog.find((entry) => entry.modality === kind)?.slug;
const DAYS: Day[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

describe("where the sessions of an accepted week are found afterwards", () => {
  const week = laid({
    Mon: [made("strength", "Upper", { parts: lift })],
    Tue: [made("swim", "Technique", { held: true, setBy: "swim_plan", steps: ["Easy"] }), made("mobility", "Mobility", { steps: ["20 min"] })],
    Wed: [made("run", "Steady run", { steps: ["40 min easy"] }), made("swim", "Easy swim", { steps: ["Easy"] })],
    Thu: [made("run", "Set run", { held: true }), made("bike", "Their ride", { held: true })],
    Fri: [made("bike", "Ride", { parts: ride }), made("bike", "Ride as steps", { steps: ["60 min"] })],
    Sat: [made("strength", "One", { parts: lift }), made("strength", "Two", { parts: lift }), made("strength", "Three", { parts: lift })],
  });
  const placed = (today: string) => DAYS.flatMap((day, index) => {
    const date = `2027-01-${18 + index}`;
    return placesOfDay(week.days[day], date, today).map((place, i) => ({ date, day, session: week.days[day][i]!, place }));
  });

  it("agrees with what weekToRows writes", () => {
    for (const today of ["2027-01-17", "2027-01-20"]) {
      const written = new Set(weekToRows(week, { today, catalog, weekIndex: 0, cardioSlug: slugOf }).rows.map((row) => `${row.date}|${row.title}`));
      for (const { date, day, session, place } of placed(today)) {
        expect(place === "schedule", `${today} ${date} ${session.title}`).toBe(session.setBy === "swim_plan" || written.has(`${date}|${scheduleTitle(session, day)}`));
      }
    }
  });

  it("puts a session with exercises, a ride's cardio part, a run set elsewhere and the swimming plan's swim on the schedule, and the rest only on the card", () => {
    expect(placed("2027-01-17").map((entry) => `${entry.session.title}:${entry.place}`)).toEqual([
      "Upper:schedule", "Technique:schedule", "Mobility:card", "Steady run:card", "Easy swim:card", "Set run:schedule", "Their ride:card", "Ride:schedule", "Ride as steps:card",
      "One:schedule", "Two:schedule", "Three:card",
    ]);
  });

  it("leaves a day that has gone off the schedule, but not the swimming plan's swim, which the plan holds", () => {
    expect(placesOfDay(week.days.Mon, "2027-01-18", "2027-01-19")).toEqual(["card"]);
    expect(placesOfDay(week.days.Tue, "2027-01-19", "2027-01-20")).toEqual(["schedule", "card"]);
  });

  it("names a session as the schedule does, by its title, or by its day and kind when it has none", () => {
    expect(scheduleTitle({ title: "  Upper  ", modality: "strength" }, "Mon")).toBe("Upper");
    expect(scheduleTitle({ title: " ", modality: "run" }, "Wed")).toBe("Wed run");
    expect(scheduleTitle({ title: "x".repeat(120), modality: "run" }, "Wed")).toHaveLength(100);
  });
});
