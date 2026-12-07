import { formatSwimDistance, SWIM_COURSE_VERSION, type SwimStroke, type SwimWorkout } from "@hta/domain";
import { SWIM_STROKE_LABEL, swimFocusTitle } from "@/lib/swim/presentation";
import { addDaysToYmd, daysBetweenYmd } from "../dates";
import { MAX_STEPS, readSteps } from "./layout-detail";
import { DAYS, type Day, type Intensity } from "./plan-eval";
import { MAX_SESSION_MINUTES, MIN_SESSION_MINUTES, type DraftLayout, type DraftSession } from "./week-layout";
import type { StoredSwimPlan } from "./reply-store";

/** A swim the athlete's swimming plan has on a day of the week: the swimming module wrote it, and the coach places the rest of the week around it. */
export type PlanSwim = { day: Day; date: string; title: string; minutes: number; intensity: Intensity; lines: string[] };
/** The swims of a week that an active swimming plan covers, none when the plan has no swim in it. Null when no active plan covers the week and so the coach lays the swims out itself. */
export type SwimPlanWeek = { sessions: PlanSwim[] } | null;

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);

const INTENT: Record<string, Intensity> = { easy: "easy", recovery: "easy", moderate: "moderate", hard: "hard" };
const EFFORT: Record<string, string> = { easy: "easy", steady: "steady", brisk: "brisk", threshold: "threshold", sprint: "sprint" };

const isIssued = (value: unknown): value is SwimWorkout =>
  isRow(value) && value["kind"] === "swim_workout" && Array.isArray(value["sections"]) && isRow(value["snapshot"]) && isRow(value["snapshot"]["course"]) && isRow(value["budget"]);

/** The minutes the swimming plan gives the swim: the time the athlete set for it, else what the plan estimates, else the least it takes (the stated rest and the turnarounds). Never a figure the plan does not hold: an imported course has no time budget, whatever an older import kept in it. */
function minutesOf(workout: SwimWorkout): number {
  const { accountedMs } = workout.budget;
  const minutes = workout.snapshot.versions.generator === SWIM_COURSE_VERSION ? null : workout.budget.minutes;
  const raw = minutes ?? (workout.estimatedMs !== null ? Math.ceil(workout.estimatedMs / 60_000) : Math.ceil(accountedMs / 60_000));
  return Math.min(MAX_SESSION_MINUTES, Math.max(MIN_SESSION_MINUTES, Number.isFinite(raw) ? raw : MIN_SESSION_MINUTES));
}

/** What the swim is, one line to a section of it, in the swimming plan's own words for the sections and in its own distances. */
function linesOf(workout: SwimWorkout): string[] {
  const course = workout.snapshot.course;
  const lines = workout.sections.map((section) => {
    const items = section.items.map((item) => `${item.repeats > 1 ? `${item.repeats} × ` : ""}${formatSwimDistance(item.lengths, course)} ${SWIM_STROKE_LABEL[item.stroke as SwimStroke].toLowerCase()}`);
    const main = section.kind === "main" ? section.items[0] : undefined;
    const how = main ? [EFFORT[main.effort], main.restSeconds ? `rest ${main.restSeconds} s` : null].filter(Boolean).join(", ") : "";
    return `${section.label}${section.rounds > 1 ? ` × ${section.rounds}` : ""}: ${items.join(", ")}${how ? `, ${how}` : ""}`;
  });
  const read = readSteps(lines.slice(0, MAX_STEPS));
  return "steps" in read && read.steps ? read.steps : [];
}

function swimOf(row: Row, weekStart: string): PlanSwim | null {
  const date = row["scheduled_date"];
  const definition = row["definition"];
  if (typeof date !== "string" || !isRow(definition) || !isIssued(definition["issued"])) return null;
  const workout = definition["issued"];
  const source = isRow(definition["courseSource"]) && typeof definition["courseSource"]["title"] === "string" ? definition["courseSource"]["title"].trim() : "";
  const lines = linesOf(workout);
  if (lines.length === 0) return null;
  const index = daysBetweenYmd(weekStart, date);
  const day = DAYS[index];
  if (!day) return null;
  const total = formatSwimDistance(workout.totalLengths, workout.snapshot.course);
  return {
    day, date, title: `${source || swimFocusTitle(workout.focus)} · ${total}`, minutes: minutesOf(workout),
    intensity: INTENT[String(definition["intent"])] ?? "moderate", lines,
  };
}

/**
 * The swims the athlete's own swimming plan has in a week, from their export: those of the one active plan that covers the week, still to be done (scheduled or started) on a day that has not gone by. The swimming module writes
 * and progresses them, so what they are is its to say and the coach reads them. A row that is damaged is left out. With no active plan covering the week the result is null, and the coach lays out the swims it would
 * have laid out.
 */
export function swimPlanWeek(raw: Record<string, unknown>, weekStart: string, today: string): SwimPlanWeek {
  const end = addDaysToYmd(weekStart, 6);
  const plans = rowsOf(raw["swim_plans"]).filter((plan) => plan["status"] === "active" && typeof plan["id"] === "string"
    && typeof plan["started_on"] === "string" && typeof plan["ends_on"] === "string" && plan["started_on"] <= end && plan["ends_on"] >= weekStart);
  if (plans.length === 0) return null;
  const ids = new Set(plans.map((plan) => plan["id"]));
  const from = today > weekStart ? today : weekStart;
  const sessions = rowsOf(raw["swim_workouts"]).flatMap((row) => {
    const date = row["scheduled_date"];
    if (!ids.has(row["plan_id"]) || typeof date !== "string" || date < from || date > end) return [];
    if (row["status"] !== "scheduled" && row["status"] !== "started") return [];
    try {
      const swim = swimOf(row, weekStart);
      return swim ? [swim] : [];
    } catch {
      return [];
    }
  }).sort((a, b) => a.date.localeCompare(b.date));
  return { sessions };
}

/**
 * The swims of a swimming plan the coach proposed and the athlete has not accepted yet, in the week, from the module's own preview of it: those on a day that has not gone by. They are what the plan's swims in the week will be once the plan is
 * accepted, which is when the week is, so the layout is made around them as it is around an active plan's. Null when the plan does not reach the week and so the coach lays the swims out itself. The preview holds no hardness of its own and a
 * standalone plan sets every swim to moderate, as it is when written.
 */
export function proposedSwimWeek(plan: Pick<StoredSwimPlan, "preview" | "sessionMinutes" | "start">, weekStart: string, today: string): SwimPlanWeek {
  const end = addDaysToYmd(weekStart, 6);
  const swims = plan.preview.weeks.flatMap((week) => week.swims);
  if (plan.start > end || !swims.some((swim) => swim.date >= weekStart)) return null;
  const from = today > weekStart ? today : weekStart;
  const sessions = swims.flatMap((swim): PlanSwim[] => {
    if (swim.date < from || swim.date > end) return [];
    const day = DAYS[daysBetweenYmd(weekStart, swim.date)];
    const read = readSteps(swim.lines.slice(0, MAX_STEPS));
    if (!day || !("steps" in read) || !read.steps || read.steps.length === 0) return [];
    return [{ day, date: swim.date, title: `${swim.title} · ${swim.total}`, minutes: Math.min(MAX_SESSION_MINUTES, Math.max(MIN_SESSION_MINUTES, plan.sessionMinutes)), intensity: "moderate", lines: read.steps }];
  }).sort((a, b) => a.date.localeCompare(b.date));
  return { sessions };
}

/**
 * A layout draft with the swimming plan's swims in it: any swim the coach wrote is left out, since the plan sets them, and each of the plan's goes on its day as a session the plan sets, held and carrying its lines. The mark is
 * put on here and never read from what the coach wrote. With no plan covering the week the draft is as it was.
 */
export function withSwimPlan(draft: DraftLayout, plan: SwimPlanWeek): DraftLayout {
  if (!plan) return draft;
  const days: Record<string, DraftSession[]> = {};
  for (const [name, sessions] of Object.entries(draft.days)) days[name] = sessions.filter((session) => session.modality !== "swim");
  for (const swim of plan.sessions) {
    days[swim.day] = [...(days[swim.day] ?? []), { modality: "swim", title: swim.title, minutes: swim.minutes, intensity: swim.intensity, held: true, setBy: "swim_plan", steps: swim.lines }];
  }
  return { ...draft, days };
}
