import { addDaysToYmd, mondayOfYmd } from "../dates";
import type { CoachPlan, PlanSession } from "./plan-eval";

/**
 * A fictional athlete as a personal-export-shaped object, for testing the coach on a case with a
 * known answer. Deterministic and invented: nothing here comes from a real person's records. Alex is a
 * man born in 1988, 185 cm and 85 kg, with 20 years of weight lifting and CrossFit behind him.
 *
 * The athlete trains about five hours a week: strength Monday and Thursday (logged in the app and
 * on the watch), runs Wednesday and Friday, swims Tuesday and Saturday (watch only), Sunday off,
 * with one lighter week for realism.
 */
export const SYNTHETIC_WEEKLY_MINUTES = 293;
export const SYNTHETIC_STRENGTH_MINUTES = 123;
export const SYNTHETIC_RACE = { name: "HYROX Open (single)", date: "2027-05-08" };

export type SyntheticOptions = {
  /** The Sunday the export is made on. */
  asOf: string;
  /** Monday of a week in which the athlete is ill from Tuesday to Friday and trains nothing else. */
  illWeek?: string;
  /** A Monday on which the athlete sets a personal best on the bench press. */
  benchPbOn?: string;
  /**
   * How the last weeks went. `stall`: the bench has not moved for five weeks and drops a rep, sessions feel hard and
   * recovery has slipped. `progress`: the bench has gone up every week, sessions feel easy and recovery is good.
   */
  trend?: "stall" | "progress";
  /** A Saturday on which the athlete runs a hard 6 km with kilometre laps, so the watch holds evidence of harder running. */
  hardRunOn?: string;
  /** The first day with no running at all: the athlete stops, for example after an injury or a trip. */
  noRunsFrom?: string;
  /**
   * The athlete follows a coach's plan from a Monday on: each planned session is done unless `performed` says it was
   * missed, at the session's own length, with `rpe` as its felt effort, and recovery is steady, slipping or good.
   */
  follow?: {
    plan: Pick<CoachPlan, "detailedWeeks">;
    from: string;
    performed?: (where: string, session: PlanSession) => boolean;
    recovery?: "steady" | "slipping" | "good";
    rpe?: number;
  };
};

type Row = Record<string, unknown>;
const HISTORY_WEEKS = 12;
const LIGHT_WEEK_INDEX = 5;
const STALL_FROM_WEEK = 7;
const STRAIN_FROM_WEEK = 8;

const iso = (date: string, hour: number, minute = 0) => `${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`;
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const weekdayIndex = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

export function syntheticExport(options: SyntheticOptions): Record<string, unknown> {
  const { asOf, illWeek, benchPbOn, trend, hardRunOn, noRunsFrom, follow } = options;
  const firstMonday = addDaysToYmd(mondayOfYmd(asOf), -(HISTORY_WEEKS - 1) * 7);
  const sessions: Row[] = [];
  const sets: Row[] = [];
  const activities: Row[] = [];
  const days: Row[] = [];
  let activityId = 9000;
  let sessionId = 0;

  const watch = (date: string, hour: number, sport: string, minutes: number, extra: { km?: number; hr?: number; maxHr?: number; laps?: { duration: number; distance: number }[] } = {}) => {
    activities.push({
      garmin_activity_id: ++activityId, started_at: iso(date, hour, 2), sport, duration_s: minutes * 60,
      distance_m: extra.km ? extra.km * 1000 : 0, summary: { averageHR: extra.hr ?? 130, maxHR: extra.maxHr ?? (extra.hr ?? 130) + 25, aerobicTrainingEffect: 2.8, ...(extra.laps ? { laps: extra.laps } : {}) },
    });
  };
  const lift = (date: string, hour: number, appMinutes: number, watchMinutes: number, entries: [string, number, number][], rpe = 7.5) => {
    const id = `s${++sessionId}`;
    sessions.push({
      id, performed_at: iso(date, hour), completed_at: iso(date, hour + 1), deleted_at: null, duration_min: appMinutes, session_rpe: rpe,
    });
    for (const [slug, weightKg, reps] of entries) {
      for (let set = 0; set < 3; set++) sets.push({ session_id: id, movement: { slug }, weight_kg: weightKg, reps, set_kind: "main", skipped: false });
    }
    watch(date, hour, "strength_training", watchMinutes, { hr: 118 });
  };

  for (let offset = 0; offset < HISTORY_WEEKS * 7; offset++) {
    const date = addDaysToYmd(firstMonday, offset);
    if (date > asOf) break;
    const week = Math.floor(offset / 7);
    const weekday = weekdayIndex(date);
    const monday = addDaysToYmd(date, -weekday);
    const following = follow !== undefined && date >= follow.from;
    const ill = illWeek === monday && weekday >= 1 && weekday <= 4;
    const recovering = illWeek === monday && weekday >= 5;
    const stalled = trend === "stall" && week >= STALL_FROM_WEEK;
    const strained = trend === "stall" && week >= STRAIN_FROM_WEEK;
    const benchKg = date === benchPbOn ? 95
      : trend === "progress" ? 70 + 2.5 * week
        : stalled ? 75 + 2.5 * Math.floor(STALL_FROM_WEEK / 2)
          : 75 + 2.5 * Math.floor(week / 2);
    const benchReps = date === benchPbOn ? 3 : strained ? 4 : 5;
    const sessionRpe = following ? follow.rpe ?? 7.5 : strained ? 9 : trend === "progress" ? 6.5 : 7.5;
    const slipping = following && follow.recovery === "slipping";
    const rested = following && follow.recovery === "good";

    if (following) {
      const dayName = DAY_NAMES[weekday]!;
      (follow.plan.detailedWeeks.find((entry) => entry.weekStart === monday)?.days[dayName] ?? []).forEach((planned, index) => {
        const where = `${monday} ${dayName} #${index}`;
        if (planned.race || (follow.performed && !follow.performed(where, planned))) return;
        const hour = index === 0 ? 6 : 18;
        if (planned.modality === "run") watch(date, hour, "running", planned.minutes, { km: Math.round(planned.minutes / 6.2 * 10) / 10, hr: planned.intensity === "hard" ? 150 : 135 });
        else if (planned.modality === "swim") watch(date, hour, "lap_swimming", planned.minutes, { km: 1.5, hr: 128 });
        else if (planned.modality === "hyrox") watch(date, hour, "hyrox", planned.minutes, { hr: 140 });
        else if (planned.modality === "mobility") watch(date, hour, "yoga", planned.minutes, { hr: 95 });
        else lift(date, hour, planned.minutes, planned.minutes + 4, [["bench-press-flat", benchKg, benchReps], ["weighted-pull-up", 10, 5], ["leg-press-45", 140, 10]], sessionRpe);
      });
    } else if (!ill && !recovering && !(week === LIGHT_WEEK_INDEX && (weekday === 3 || weekday === 5))) {
      if (weekday === 0) lift(date, 18, 60, 65, [["bench-press-flat", benchKg, benchReps], ["weighted-pull-up", 10, 5], ["leg-press-45", 140, 10]], sessionRpe);
      if (weekday === 1) watch(date, 7, "lap_swimming", 40, { km: 1.5, hr: 128 });
      const running = !(noRunsFrom && date >= noRunsFrom);
      if (weekday === 2 && running) watch(date, 6, "running", 40, { km: 7, hr: 135 });
      if (weekday === 3) lift(date, 18, 55, 58, [["db-bench-incline", 30, 8], ["chest-supported-row-db", 32, 10]], sessionRpe);
      if (weekday === 4 && running) watch(date, 6, "running", 50, { km: 9, hr: 133 });
      if (weekday === 5) watch(date, 9, "lap_swimming", 40, { km: 1.5, hr: 128 });
    } else if (illWeek === monday && weekday === 0) {
      lift(date, 18, 60, 65, [["bench-press-flat", benchKg, benchReps], ["weighted-pull-up", 10, 5], ["leg-press-45", 140, 10]]);
    }
    if (recovering && weekday === 5) watch(date, 11, "walking", 30, { km: 2.5, hr: 95 });
    if (date === hardRunOn) {
      watch(date, 6, "running", 30, { km: 6, hr: 162, maxHr: 178, laps: [{ duration: 295, distance: 1000 }, { duration: 290, distance: 1000 }, { duration: 288, distance: 1000 }, { duration: 300, distance: 1000 }] });
    }

    const unwell = ill || (recovering && weekday === 5);
    const wobble = (offset % 3) - 1;
    const low = strained || slipping;
    const high = trend === "progress" || rested;
    days.push({
      day: date,
      summary: {
        sleep: { sleepTimeSeconds: Math.round((unwell ? 8.6 : low ? 6.2 + wobble * 0.15 : rested ? 7.6 + wobble * 0.15 : 7.2 + wobble * 0.15) * 3600), avgHeartRate: unwell ? 58 : low ? 56 : 50 },
        hrv: {
          lastNightAvg: unwell ? 49 : recovering ? 56 : low ? 52 + wobble : high ? 72 + wobble : 66 + wobble, weeklyAvg: 65,
          status: unwell ? "LOW" : low ? "UNBALANCED" : "BALANCED",
        },
        stress: { values_overallStressLevel: unwell ? 41 : low ? 38 : 28 + wobble },
        daily: { heartRate_restingValue: unwell ? 61 : recovering ? 57 : low ? 58 + wobble : 52 + wobble },
      },
    });
  }

  return {
    exported_at: iso(asOf, 18),
    profile: {
      display_name: "Alex Example", gender: "male", training_experience: "highly_advanced_10y_plus", bodyweight_kg: 85, training_days_per_week: 6, allows_two_a_days: false,
      am_window_start: "06:00:00", am_window_end: "08:00:00", pm_window_start: "17:00:00", pm_window_end: "19:00:00",
    },
    wellness: [{ date: addDaysToYmd(asOf, -14), bodyweight_kg: 85.3 }, { date: addDaysToYmd(asOf, -2), bodyweight_kg: 85 }],
    training_maxes: [{ movement: { slug: "bench-press-flat" }, one_rm_kg: 100 }],
    sessions, set_logs: sets, cardio_logs: [],
    garmin_activities: activities, garmin_daily_health: days,
    training_blocks: [{ id: "b1", status: "active", deleted_at: null, started_on: addDaysToYmd(mondayOfYmd(asOf), -14), weeks: 8, allows_two_a_days: true }],
    planned_sessions: [], limitations: [{ resolved_at: null }], priority_events: [{}], training_seasons: [], swim_plans: [{}],
  };
}

/** What the athlete has told the coach, in the shape the intake mapper reads. Extra statements are added per scenario. */
export function syntheticIntake(extra: { constraints?: string[]; limitations?: Row[] } = {}): Record<string, unknown> {
  const reported = (value: Row): Row => ({ ...value, provenance: "reported" });
  return {
    athlete: reported({ sex: "male", birthYear: 1988, heightCm: 185, trainingYears: 20, trainingBackground: "weight lifting and CrossFit" }),
    limitations: [
      reported({
        area: "left hip", status: "ongoing; cleared for full workouts", aggravators: ["deep squats", "wide-stance squats"],
        tolerated: ["leg press", "cycling"], mustKeep: "physio-prescribed banded clamshell",
      }),
      ...(extra.limitations ?? []).map(reported),
    ],
    goals: {
      main: "prepare for HYROX while keeping strength and a good aerobic base", provenance: "reported",
      events: [{ ...SYNTHETIC_RACE, target: "finish under 1:25", provenance: "reported" }],
      alsoWants: ["keep running twice a week", "swim twice a week"],
      constraints: [
        reported({ text: "keep both weekly runs by default; swimming is additional aerobic work" }),
        reported({ text: "a desk job: sits about eight hours a day" }),
        ...(extra.constraints ?? []).map((text) => reported({ text })),
      ],
    },
    swimming: {
      minutesPerSwim: { value: "40", provenance: "reported" }, frequency: { value: "2 per week", provenance: "reported" },
      typicalDistance: { value: "1 to 1.5 km", provenance: "reported" },
    },
    sameDayTraining: { swimWithHybridWorkout: "allowed", allowsTwoADays: true, athleteStatement: "fine with two sessions in a day", provenance: "reported" },
  };
}

export const SYNTHETIC_TRIGGERS = [{ label: "deep squat patterns", patterns: ["squat"], except: ["leg-press-45", "box-squat"] }];
