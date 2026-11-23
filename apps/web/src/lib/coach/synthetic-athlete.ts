import { addDaysToYmd, mondayOfYmd } from "../dates";

/**
 * A fictional athlete as a personal-export-shaped object, for testing the coach on a case with a
 * known answer. Deterministic and entirely invented: nothing here comes from a real person.
 *
 * The athlete trains about five hours a week: strength Monday and Thursday (logged in the app and
 * on the watch), runs Wednesday and Friday, swims Tuesday and Saturday (watch only), Sunday off,
 * with one lighter week for realism.
 */
export const SYNTHETIC_WEEKLY_MINUTES = 293;
export const SYNTHETIC_RACE = { name: "HYROX Open (single)", date: "2027-05-08" };

export type SyntheticOptions = {
  /** The Sunday the export is made on. */
  asOf: string;
  /** Monday of a week in which the athlete is ill from Tuesday to Friday and trains nothing else. */
  illWeek?: string;
  /** A Monday on which the athlete sets a personal best on the bench press. */
  benchPbOn?: string;
};

type Row = Record<string, unknown>;
const HISTORY_WEEKS = 12;
const LIGHT_WEEK_INDEX = 5;

const iso = (date: string, hour: number, minute = 0) => `${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`;
const weekdayIndex = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

export function syntheticExport(options: SyntheticOptions): Record<string, unknown> {
  const { asOf, illWeek, benchPbOn } = options;
  const firstMonday = addDaysToYmd(mondayOfYmd(asOf), -(HISTORY_WEEKS - 1) * 7);
  const sessions: Row[] = [];
  const sets: Row[] = [];
  const activities: Row[] = [];
  const days: Row[] = [];
  let activityId = 9000;
  let sessionId = 0;

  const watch = (date: string, hour: number, sport: string, minutes: number, extra: { km?: number; hr?: number } = {}) => {
    activities.push({
      garmin_activity_id: ++activityId, started_at: iso(date, hour, 2), sport, duration_s: minutes * 60,
      distance_m: extra.km ? extra.km * 1000 : 0, summary: { averageHR: extra.hr ?? 130, maxHR: (extra.hr ?? 130) + 25, aerobicTrainingEffect: 2.8 },
    });
  };
  const lift = (date: string, hour: number, appMinutes: number, watchMinutes: number, entries: [string, number, number][]) => {
    const id = `s${++sessionId}`;
    sessions.push({
      id, performed_at: iso(date, hour), completed_at: iso(date, hour + 1), deleted_at: null, duration_min: appMinutes, session_rpe: 7.5,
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
    const ill = illWeek === monday && weekday >= 1 && weekday <= 4;
    const recovering = illWeek === monday && weekday >= 5;
    const benchKg = date === benchPbOn ? 95 : 75 + 2.5 * Math.floor(week / 2);
    const benchReps = date === benchPbOn ? 3 : 5;

    if (!ill && !recovering && !(week === LIGHT_WEEK_INDEX && (weekday === 3 || weekday === 5))) {
      if (weekday === 0) lift(date, 18, 60, 65, [["bench-press-flat", benchKg, benchReps], ["weighted-pull-up", 10, 5], ["leg-press-45", 140, 10]]);
      if (weekday === 1) watch(date, 7, "lap_swimming", 40, { km: 1.5, hr: 128 });
      if (weekday === 2) watch(date, 6, "running", 40, { km: 7, hr: 150 });
      if (weekday === 3) lift(date, 18, 55, 58, [["db-bench-incline", 30, 8], ["db-row-chest-supported", 32, 10]]);
      if (weekday === 4) watch(date, 6, "running", 50, { km: 9, hr: 148 });
      if (weekday === 5) watch(date, 9, "lap_swimming", 40, { km: 1.5, hr: 128 });
    } else if (illWeek === monday && weekday === 0) {
      lift(date, 18, 60, 65, [["bench-press-flat", benchKg, benchReps], ["weighted-pull-up", 10, 5], ["leg-press-45", 140, 10]]);
    }
    if (recovering && weekday === 5) watch(date, 11, "walking", 30, { km: 2.5, hr: 95 });

    const unwell = ill || (recovering && weekday === 5);
    const wobble = (offset % 3) - 1;
    days.push({
      day: date,
      summary: {
        sleep: { sleepTimeSeconds: Math.round((unwell ? 8.6 : 7.2 + wobble * 0.15) * 3600), avgHeartRate: unwell ? 58 : 50 },
        hrv: { lastNightAvg: unwell ? 49 : recovering ? 56 : 66 + wobble, weeklyAvg: 65, status: unwell ? "LOW" : "BALANCED" },
        stress: { values_overallStressLevel: unwell ? 41 : 28 + wobble },
        daily: { heartRate_restingValue: unwell ? 61 : recovering ? 57 : 52 + wobble },
      },
    });
  }

  return {
    exported_at: iso(asOf, 18),
    profile: {
      display_name: "Alex Example", gender: "x", bodyweight_kg: 82, training_days_per_week: 6, allows_two_a_days: false,
      am_window_start: "06:00:00", am_window_end: "08:00:00", pm_window_start: "17:00:00", pm_window_end: "19:00:00",
    },
    wellness: [{ date: addDaysToYmd(asOf, -14), bodyweight_kg: 82.3 }, { date: addDaysToYmd(asOf, -2), bodyweight_kg: 82 }],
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
