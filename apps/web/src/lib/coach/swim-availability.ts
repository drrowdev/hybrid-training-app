import { mondayOfYmd } from "../dates";
import { maxWeeklyMinutesFromIntake } from "./events";
import { commitmentsFromIntake, externalProgramsFromIntake } from "./intake";
import { completedWeek } from "./layout-lived";
import type { FusedSource } from "./load-fusion";
import type { StoredSwimPlan } from "./reply-store";
import { MIN_SESSION_MINUTES, weeklyTime } from "./week-layout";
import { bookedWeek } from "./week-write";

/** Only the linked layout replaces program rows. The course itself replaces the old pool schedule. */
export function swimAvailability(intake: Record<string, unknown>, raw: Record<string, unknown>, today: string,
  sessions: readonly FusedSource[], rewritingWeek?: string) {
  const limit = maxWeeklyMinutesFromIntake(intake);
  if (limit === undefined) return;
  const externalPrograms = externalProgramsFromIntake(intake).map((program) => ({ ...program, basis: "stated" as const }));
  const fixedMinutes = commitmentsFromIntake(intake, { held: true });
  const remaining = new Map<string, number>();
  return (weekStart: string) => {
    const known = remaining.get(weekStart);
    if (known !== undefined) return known;
    const booked = bookedWeek(raw, weekStart, today, weekStart === rewritingWeek);
    const { doneMinutes } = completedWeek(sessions, weekStart, today);
    const minutes = weeklyTime(booked, { fixedMinutes, externalPrograms, doneMinutes }).remainingFor("swim", limit);
    remaining.set(weekStart, minutes);
    return minutes;
  };
}

export function swimTimeConflicts(available: ReturnType<typeof swimAvailability>,
  swims: readonly { date: string; minutes?: number | null }[], sessionMinutes: number) {
  if (!available) return [];
  const byWeek = new Map<string, number>();
  for (const swim of swims) {
    const monday = mondayOfYmd(swim.date);
    const estimate = swim.minutes === undefined ? sessionMinutes : swim.minutes;
    if (estimate === null || !Number.isSafeInteger(estimate) || estimate <= 0) return [`${swim.date}: swim duration unknown.`];
    const minutes = Math.max(MIN_SESSION_MINUTES, estimate);
    byWeek.set(monday, (byWeek.get(monday) ?? 0) + minutes);
  }
  return [...byWeek].flatMap(([week, minutes]) => {
    const left = available(week);
    return minutes > left ? [`${week}: swims take about ${minutes} min; at most ${left} min remain for swimming.`] : [];
  });
}

export function swimTimeFits(available: ReturnType<typeof swimAvailability>, plan: Pick<StoredSwimPlan, "preview" | "sessionMinutes">) {
  return !swimTimeConflicts(available, plan.preview.weeks.flatMap((week) => week.swims), plan.sessionMinutes).length;
}
