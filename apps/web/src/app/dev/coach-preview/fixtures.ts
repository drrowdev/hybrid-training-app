import type { SkeletonKind } from "@/lib/coach/progression-skeleton";
import { aheadView, effortView, lastWeekView, seasonView, swimAskView, swimPlanView, swimProgressionView, swimResultView, weekLayoutView, workoutLogView, type AheadWeekInput, type EffortView, type NoteView, type PreviewView, type SeasonInput, type SwimAskView, type SwimPlanView, type SwimProgressionView, type SwimResultView, type ThreadItem, type WeekLayoutView, type WorkoutLogView } from "@/components/coach/coach-view";
import type { LastDoneMap } from "@/lib/coach/last-done";
import type { Block } from "@/lib/coach/block";
import type { StoredSwimPlan } from "@/lib/coach/reply-store";
import type { SwimProgressionFacts } from "@/lib/coach/swim-progression";
import type { EffortAsk } from "@/lib/coach/effort-ask";
import { COMFORTABLE_QUESTION, EQUIPMENT_QUESTION, LEVEL_QUESTION, STROKES_QUESTION } from "@/lib/coach/swim-questions";
import type { ToldRun } from "@/lib/coach/told-runs";
import type { KeptWhy } from "@/lib/coach/week-account";
import type { HistorySession } from "@/lib/coach/plan-guidelines";
import { layoutWarnings, type WeekLayout } from "@/lib/coach/week-layout";
import { logWarnings, type WorkoutLog } from "@/lib/coach/workout-log";
import type { WorkoutEdit } from "@/lib/coach/workout-edit";

/** Sample data for the coach page: a made-up athlete, so every state of the page can be seen without a database. */

export const SCENARIOS = ["ready", "arriving", "thinking", "reply", "blocked", "off", "nothing", "limit", "missed-note", "missed-week", "unapplied", "paused-review", "long-review", "garmin", "activity", "revision", "long-revision", "week", "week-runs", "week-swim", "week-swim-untimed", "week-swim-replace", "week-block", "week-why", "week-accepted", "week-changed", "week-review", "swim", "swim-ask", "swim-offer", "swim-offer-kit", "swim-accepted", "swim-result", "swim-effort", "swim-progress", "swim-hold", "effort", "effort-one", "log", "log-saved", "answer", "answer-near", "fitness-plan", "stale-plan", "remembered-note", "removed-note", "check-in-error", "plan", "plan-swim", "settings", "today"] as const;
export type Scenario = (typeof SCENARIOS)[number];

export const TODAY = "2026-11-24";
const FIRST_WEEK = Date.UTC(2026, 10, 30);

const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const day = (ymd: string): string => {
  const [y = 0, m = 1, d = 1] = ymd.split("-").map(Number);
  return dayFormat.format(Date.UTC(y, m - 1, d));
};
const ymdOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const BASE_TOTALS = [450, 480, 360, 255, 325, 385, 435, 485, 345, 405, 475, 535, 595, 420, 495, 575, 645, 715, 420, 400, 300, 370, 435, 505, 565, 450, 550, 660, 760, 860, 490, 350];
const KINDS: SkeletonKind[] = ["build", "build", "taper", "recovery", "return", "return", "return", "return", "deload", "build", "build", "build", "build", "deload", "build", "build", "build", "build", "taper", "taper", "recovery", "return", "return", "build", "build", "deload", "build", "build", "build", "build", "taper", "taper"];
const OBJECTIVE: Record<SkeletonKind, string> = {
  build: "Raise weekly time, adding the long sessions gradually.",
  taper: "Cut volume, keep intensity.",
  recovery: "Easy sessions and mobility.",
  return: "Rebuild the routine with two strength sessions a week.",
  deload: "A lighter week.",
};

export function seasonInput(totals: number[] = BASE_TOTALS): SeasonInput {
  const weeks = totals.map((total, i) => ({ weekStart: ymdOf(FIRST_WEEK + i * 7 * 86_400_000), total }));
  const phases: SeasonInput["phases"] = [];
  for (let i = 0; i < KINDS.length; ) {
    let j = i;
    while (j + 1 < KINDS.length && KINDS[j + 1] === KINDS[i]) j++;
    phases.push({ role: KINDS[i]!, from: weeks[i]!.weekStart, until: weeks[j]!.weekStart, objective: OBJECTIVE[KINDS[i]!] });
    i = j + 1;
  }
  return {
    weeks,
    phases,
    events: [
      { name: "10K race", date: "2026-12-20" },
      { name: "Hybrid race", date: "2027-04-16" },
      { name: "Century ride", date: "2027-07-09" },
    ],
    today: TODAY,
  };
}
export const season = (totals?: number[]) => seasonView(seasonInput(totals), day);

const WEEKS = [
  { kind: "build", was: 400, minutes: { strength: 150, run: 65, hyrox: 60, swim: 45, mobility: 75, bike: 55 } },
  { kind: "build", was: 480, minutes: { strength: 110, run: 70, hyrox: 80, swim: 50, mobility: 75, bike: 95 } },
  { kind: "taper", was: 360, minutes: { strength: 70, run: 60, hyrox: 60, swim: 35, mobility: 75, bike: 60 } },
  { kind: "recovery", was: 255, minutes: { strength: 35, run: 50, hyrox: 25, swim: 20, mobility: 75, bike: 50 } },
] as const;
const sum = (minutes: Record<string, number>) => Object.values(minutes).reduce((total, value) => total + value, 0);
const weekInput = (i: number, minutes: Record<string, number>, was: number): AheadWeekInput => ({
  weekStart: ymdOf(FIRST_WEEK + i * 7 * 86_400_000),
  kind: WEEKS[i]!.kind,
  total: sum(minutes),
  was,
  minutes,
});

export const ahead = () => aheadView(WEEKS.map((week, i) => weekInput(i, week.minutes, week.was)), day);
/** The weeks with no strength or swimming in the second one, as a trip would make them, against the weeks as they stand. */
export const aheadWhileAway = () =>
  aheadView(WEEKS.map((week, i) => weekInput(i, i === 1 ? { ...week.minutes, strength: 0, swim: 0 } : week.minutes, sum(week.minutes))), day);
export const NORMAL_TOTAL = sum(WEEKS[1].minutes);
export const AWAY_TOTAL = NORMAL_TOTAL - WEEKS[1].minutes.strength - WEEKS[1].minutes.swim;

/** A goal added with no race to train for, as the card shows it: the weeks it moves first start months ahead, so there is an outline and no bars; with `near`, the change reaches the next block too, and the card has bars for it before the outline. The card still has a question open. */
export const goalPreview = (near = false): PreviewView => ({
  title: "Plan change",
  lines: [
    { tone: "ok", text: "Goal: 70.3 fitness, ready by 12 Sep" },
    { tone: "ok", text: "Half (70.3): 1.9 km swim, 90 km ride, 21.1 km run" },
    { tone: "ok", text: near ? "36 weeks change, through 12 Sep." : "10 weeks change, through 12 Sep." },
    { tone: "ask", text: "Which days can you get to the pool?" },
  ],
  blocked: null,
  ahead: aheadView([
    ...(near ? [
      { weekStart: "2027-01-04", kind: "return" as const, total: 390, was: 385, minutes: { strength: 65, run: 60, hyrox: 45, swim: 65, mobility: 75, bike: 80 } },
      { weekStart: "2027-01-11", kind: "return" as const, total: 455, was: 450, minutes: { strength: 80, run: 60, hyrox: 60, swim: 80, mobility: 75, bike: 100 } },
      { weekStart: "2027-01-18", kind: "return" as const, total: 505, was: 500, minutes: { strength: 90, run: 60, hyrox: 70, swim: 95, mobility: 75, bike: 115 } },
      { weekStart: "2027-01-25", kind: "deload" as const, total: 300, was: 335, minutes: { strength: 30, run: 60, hyrox: 20, swim: 45, mobility: 75, bike: 70 } },
      { weekStart: "2027-02-01", kind: "build" as const, total: 380, was: 405, minutes: { strength: 45, run: 60, hyrox: 40, swim: 60, mobility: 75, bike: 100 } },
      { weekStart: "2027-02-08", kind: "build" as const, total: 450, was: 470, minutes: { strength: 60, run: 60, hyrox: 55, swim: 75, mobility: 75, bike: 125 } },
      ...Array.from({ length: 26 }, (_, index) => {
        const kind = (index === 19 || index === 20 ? "taper" : index === 21 ? "recovery" : index >= 22 ? "return" : index % 4 === 3 ? "deload" : "build") as "build" | "deload" | "taper" | "recovery" | "return";
        return { weekStart: new Date(Date.UTC(2027, 1, 15 + index * 7)).toISOString().slice(0, 10), kind, total: 0, was: null, minutes: {}, outline: true as const };
      }),
    ] : []),
    ...(near ? [] : ([
      ["2027-07-05", "taper"], ["2027-07-12", "recovery"], ["2027-07-19", "return"], ["2027-07-26", "return"], ["2027-08-02", "return"],
      ["2027-08-09", "return"], ["2027-08-16", "deload"], ["2027-08-23", "build"], ["2027-08-30", "build"], ["2027-09-06", "deload"],
    ] as const).map(([weekStart, kind]) => ({ weekStart, kind, total: 0, was: null, minutes: {}, outline: true as const }))),
  ], day),
  fact: null,
  status: "open",
});

const QUESTIONS = [
  { id: "q1", text: "Was the extra lifting a one-off, or something you want to keep?" },
  { id: "q2", text: "What kept the ride from happening: time, a swap, or work that wasn't recorded?" },
];

export function noteView(over: Partial<NoteView> = {}): NoteView {
  return {
    eyebrow: "Week of 16 Nov",
    planUpdated: true,
    paragraphs: [
      "You did 345 of the 400 planned minutes. Lifting ran ahead of plan; the ride and most of the HYROX work didn't happen.",
      "Running held a steady pace at the same effort. Overhead press is up from 60 to 62.5 kg over six weeks.",
      "The week of 30 November goes to 450 minutes from 400, with the ride back at 55.",
    ],
    last: lastWeekView([
      { modality: "strength", did: 150, planned: 120 },
      { modality: "run", did: 60, planned: 45 },
      { modality: "hyrox", did: 20, planned: 60 },
      { modality: "swim", did: 40, planned: 40 },
      { modality: "mobility", did: 75, planned: 75 },
      { modality: "bike", did: 0, planned: 60 },
    ]),
    ahead: ahead(),
    questions: QUESTIONS.map((question) => ({ ...question, answered: false })),
    suggestion: { text: "Hold off on a hard bench test until after the race.", dismissed: false },
    unmatched: [],
    ...over,
  };
}

export const earlier = (): ThreadItem[] => [
  { kind: "divider", id: "d-earlier", label: "Earlier" },
  { kind: "earlier", id: "e1", eyebrow: "Week of 2 Nov", answered: 2, text: "You did 405 of 380 planned minutes, mostly lifting and one swim. The rides were easy and too few to judge." },
  { kind: "earlier", id: "e2", eyebrow: "Week of 9 Nov", answered: 2, text: "A lighter week at 298 of 340 planned minutes. Running was 25 minutes and HYROX 72." },
];

export function previewView(kind: "travel" | "answer" | "blocked" | "injury" | "pool" | "focus" | "swim" | "swim-without"): PreviewView {
  if (kind === "swim-without") {
    return { title: "Swimming", lines: [{ tone: "ok", text: "Equipment: Pull buoy, Paddles" }, { tone: "ok", text: "No longer have: Fins" }], blocked: null, ahead: null, fact: null, status: "open" };
  }
  if (kind === "swim") {
    return { title: "Swimming", lines: [{ tone: "ok", text: "Equipment: Pull buoy, Fins, Paddles" }], blocked: null, ahead: null, fact: null, status: "open" };
  }
  if (kind === "focus") {
    return {
      title: "Plan change",
      lines: [
        { tone: "ok", text: "Build swimming" },
        { tone: "ok", text: "Pause HYROX" },
        { tone: "ok", text: "I moved some lifting into the pool and left the Runna runs as they are." },
        { tone: "ok", text: "11 weeks change, through 28 Feb." },
        { tone: "warn", text: "Cycling stays at 40 min a week, though you asked to build it." },
      ],
      blocked: null, ahead: null, fact: null, status: "open",
    };
  }
  if (kind === "injury") {
    return {
      title: "Injury",
      lines: [{ tone: "ok", text: "Left knee strain, moderate" }, { tone: "ok", text: "Left out: ATG Split Squat, Back Squat (high-bar), Front Squat, Leg Press and 169 more" }],
      blocked: null, ahead: null, fact: null, status: "open",
    };
  }
  if (kind === "pool") {
    return { title: "Pool", lines: [{ tone: "ok", text: "25 m pool from 4 Jan" }], blocked: null, ahead: null, fact: null, status: "open" };
  }
  if (kind === "travel") {
    return {
      title: "Plan change",
      lines: [{ tone: "ok", text: "No strength or swimming 7–13 Dec" }, { tone: "ask", text: "Can you still run or ride while you're away?" }],
      blocked: null,
      ahead: aheadWhileAway(),
      fact: { label: "Week of 7 Dec", value: `${NORMAL_TOTAL} → ${AWAY_TOTAL} min` },
      status: "open",
    };
  }
  if (kind === "answer") {
    return { title: "Note", lines: [{ tone: "ok", text: "The extra lifting in the week of 16 Nov was a one-off" }], blocked: null, ahead: null, fact: null, status: "open" };
  }
  return {
    title: "Can't apply yet",
    lines: [{ tone: "ok", text: "Move the hybrid race from 16 Apr to 23 Apr" }],
    blocked: "The season couldn't be redrawn for this change.",
    ahead: null,
    fact: null,
    status: "open",
  };
}

/** A swim the swimming plan sets: held, marked as the plan's, with the lines the plan has in it. */
const PLAN_SWIM = {
  modality: "swim" as const, title: "Technique & base · 1325 m", minutes: 45, intensity: "moderate" as const, held: true as const, setBy: "swim_plan" as const,
  steps: ["Warm-up: 100 m freestyle", "Preparation: 4 × 25 m kick, 2 × 25 m freestyle", "Main set: 20 × 50 m freestyle, steady, rest 25 s", "Loosen off: 25 m your choice", "Cool-down: 50 m your choice"],
};

/** The week of 30 November laid out by day, each session saying what it is; with `held`, the runs are the ones someone else sets, and say nothing of what they are; with `swimPlan`, the swims are the swimming plan's, set by it and carrying its lines. */
export const PLANNING_WEEK = "2026-11-30";
export const weekLayout = (held = false, swimPlan = false): WeekLayout => ({
  weekStart: PLANNING_WEEK,
  reasons: held
    ? ["The two runs are on the days they are set for."]
    : ["Thursday and Saturday are the hard days, with Friday free between them.", "The ride is on Sunday, the one day without another session."],
  days: {
    Mon: [{
      modality: "strength", title: "Upper body strength", minutes: 60, intensity: "moderate", note: "Same lifts as last week.",
      parts: [
        { kind: "movement", slug: "scapular-push-up", role: "warmup", sets: 2, reps: "8", restSeconds: 45, notes: "Keep your elbows straight." },
        { kind: "movement", slug: "bench-press-flat", role: "main", sets: 4, reps: "5", load: "80 kg", restSeconds: 180, notes: "Pause on the chest." },
        { kind: "movement", slug: "bench-press-incline", role: "accessory", sets: 3, reps: "8", load: "70 kg", restSeconds: 120 },
        { kind: "movement", slug: "pull-up-overhand", role: "accessory", sets: 3, reps: "6-8", load: "RIR 2", restSeconds: 120 },
        { kind: "movement", slug: "lateral-raise-db", role: "accessory", sets: 3, reps: "12", load: "8 kg", restSeconds: 60 },
        { kind: "movement", slug: "face-pull", role: "tendon", sets: 3, reps: "15", load: "RIR 2", restSeconds: 60 },
      ],
    }],
    Tue: [
      swimPlan ? PLAN_SWIM : { modality: "swim", title: "Easy swim", minutes: 40, intensity: "easy", steps: ["200 m easy, any stroke", "6 × 50 m drills, 20 s rest", "4 × 100 m steady, 15 s rest", "200 m easy"] },
      { modality: "mobility", title: "Mobility", minutes: 20, intensity: "easy", parts: [
        { kind: "movement", slug: "glute-bridge", sets: 3, reps: 10 },
        { kind: "movement", slug: "bird-dog", sets: 3, reps: "6/side" },
        { kind: "movement", slug: "side-plank", sets: 4, seconds: 30, notes: "Alternate sides." },
      ] },
    ],
    Wed: [{
      modality: "run", title: held ? "Run" : "Steady run", minutes: 45, intensity: "moderate",
      ...(held ? { held: true as const } : { parts: [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ label: "Warm-up", effort: "easy", seconds: 600 }, { label: "Conversational pace", effort: "steady", seconds: 1500 }, { label: "Cool-down", effort: "easy", seconds: 600 }] }] }),
    }],
    Thu: [{
      modality: "strength", title: "Lower body strength", minutes: 60, intensity: "hard",
      parts: [
        { kind: "movement", slug: "goblet-squat", role: "warmup", sets: 2, reps: "8", load: "RIR 3", restSeconds: 60 },
        { kind: "movement", slug: "back-squat-high-bar", role: "main", sets: 5, reps: "3", load: "120 kg", restSeconds: 210 },
        { kind: "movement", slug: "hip-thrust-bb", role: "accessory", sets: 3, reps: "8", load: "100 kg", restSeconds: 120 },
        { kind: "movement", slug: "walking-lunge-db", role: "accessory", sets: 3, reps: "10", load: "24 kg", restSeconds: 120 },
        { kind: "movement", slug: "calf-raise-standing", role: "tendon", sets: 3, reps: "15", load: "RIR 2", restSeconds: 60 },
      ],
    }],
    Fri: swimPlan ? [{ ...PLAN_SWIM, title: "Endurance swim · 1500 m", minutes: 50, steps: ["Warm-up: 200 m freestyle", "Main set: 6 × 150 m freestyle, steady, rest 20 s", "Cool-down: 100 m your choice"] }] : [],
    Sat: [
      {
        modality: "hyrox", title: "HYROX stations", minutes: 60, intensity: "hard",
        parts: [
          { kind: "circuit", name: "Stations", rounds: 5, movements: [{ slug: "sled-push-heavy", metres: 20, load: "100 kg" }, { slug: "farmer-carry-db", metres: 40, load: "24 kg" }, { slug: "walking-lunge-db", reps: 12, load: "16 kg" }] },
          { kind: "cardio", slug: "row-erg", intensity: "threshold", repeats: 6, intervals: [{ label: "Row", effort: "hard", metres: 500 }, { label: "Easy", effort: "recovery", seconds: 90 }], notes: "Hold the same split on every one." },
        ],
      },
      ...(held ? [{ modality: "run" as const, title: "Run", minutes: 40, intensity: "easy" as const, held: true as const }] : []),
    ],
    Sun: [{
      modality: "bike", title: "Long ride", minutes: 70, intensity: "easy",
      parts: [{ kind: "cardio", slug: "bike-outdoor-easy", intensity: "z2", intervals: [{ label: "Warm-up", effort: "easy", seconds: 600 }, { label: "Steady, conversational", effort: "steady", seconds: 3000 }, { label: "Cool-down", effort: "easy", seconds: 600 }] }],
    }],
  },
});

/** What the record shows they last did of the movements the week uses: what the card shows under the exercises. */
export const weekLastDone: LastDoneMap = {
  "bench-press-flat": { on: "2026-11-23", sets: 4, reps: 5, topKg: 77.5, heaviestKg: 80 },
  "bench-press-incline": { on: "2026-11-23", sets: 3, reps: 8, topKg: 67.5, heaviestKg: 70 },
  "back-squat-high-bar": { on: "2026-11-26", sets: 5, reps: 3, topKg: 117.5, heaviestKg: 120 },
  "hip-thrust-bb": { on: "2026-11-26", sets: 3, reps: 8, topKg: 100, heaviestKg: 100 },
  "walking-lunge-db": { on: "2026-11-26", sets: 3, reps: 10, topKg: 24, heaviestKg: 24 },
};

const MOVEMENT_NAMES: Record<string, string> = {
  "glute-bridge": "Glute bridge", "bird-dog": "Bird dog", "side-plank": "Side plank",
  "bench-press-flat": "Bench press", "bench-press-incline": "Incline bench press", "pull-up-overhand": "Pull-up", "lateral-raise-db": "Dumbbell lateral raise", "face-pull": "Face pull",
  "back-squat-high-bar": "High-bar back squat", "hip-thrust-bb": "Barbell hip thrust", "walking-lunge-db": "Dumbbell walking lunge", "calf-raise-standing": "Standing calf raise",
  "sled-push-heavy": "Heavy sled push", "farmer-carry-db": "Dumbbell farmer carry", "row-erg": "Rowing erg", "bike-outdoor-easy": "Outdoor Bike \u2014 Easy", "run-easy-z2": "Easy run",
};

/** What the athlete told of the two runs someone else sets in the week of 30 November. */
export const toldRuns: ToldRun[] = [
  { date: "2026-12-02", text: "2 km conversational, 6 \u00d7 400 m repeats, 2 km conversational" },
  { date: "2026-12-05", text: "9 km conversational" },
];

/** What the athlete's record shows: eight weeks of training, the biggest 265 minutes, a lighter one among them, and one 25-minute run. */
const WEEK_RECORD: HistorySession[] = [
  ...[220, 240, 150, 250, 265, 230, 245, 235].flatMap((minutes, index): HistorySession[] =>
    [0, 2, 4].map((offset) => ({ day: ymdOf(FIRST_WEEK - (8 - index) * 7 * 86_400_000 + offset * 86_400_000), modality: "strength", minutes: minutes / 3 }))),
  { day: ymdOf(FIRST_WEEK - 10 * 86_400_000), modality: "run", minutes: 25 },
];

/** What the checks say of the week of 30 November, as the code writes it: the athlete's own figures, and the coach's reason for the week that is bigger than the athlete's record. */
const WEEK_WARNINGS = layoutWarnings(weekLayout(false, false), {
  planned: { strength: 150, run: 45, hyrox: 60, swim: 40, bike: 70 }, externalRuns: false, history: WEEK_RECORD, fallingLifts: { "bench-press-flat": 75 }, weekStart: "2026-11-30", today: TODAY,
}, [{ guideline: "week-rise", why: "The last two weeks were cut short by travel." }]);

/** The block the week of 30 November is the first of: three build weeks and a lighter one from the season, what the coach said rises, and the lifts of the week's strength sessions. */
export const weekBlock: Block = {
  weeks: [{ weekStart: "2026-11-30", kind: "build" }, { weekStart: "2026-12-07", kind: "build" }, { weekStart: "2026-12-14", kind: "build" }, { weekStart: "2026-12-21", kind: "deload" }],
  levers: [{ modality: "strength", lever: "The top sets of the bench and the squat rise a little each week, and the sets stay at four or five." }, { modality: "bike", lever: "The long ride grows by about ten minutes each week." }],
  lifts: ["bench-press-flat", "back-squat-high-bar"],
};

/** A taper week with an event in it, as the card says it: the kind of week, the coach's words for the phase, and the coach's reasons for this week in plain words. */
export const weekWhyFixture: KeptWhy = {
  kind: "taper",
  objective: "Keep a brief reminder of station pace and remove work likely to leave your legs sore. A short taper fits a B race: freshness matters, particularly with Saturday's Runna run still in place.",
  event: { name: "HYROX Mens Doubles Open", date: "2026-12-06", inWeek: true },
};
const WHY_REASONS = [
  "Your race is on Sunday, so this week is lighter and sharper: shorter sessions, and you arrive fresh.",
  "Thursday is your lower-body lift, with the single-leg RDLs your physio gave you inside it, since you already lifted on Monday.",
  "Your Runna runs and the class stay as they are, and the swim is easy so your legs are fresh for Saturday.",
];

export const weekLayoutFixture = (status: WeekLayoutView["status"] = "open", held = false, swimPlan = false, block = false, why = false): WeekLayoutView =>
  weekLayoutView(why ? { ...weekLayout(held, swimPlan), reasons: WHY_REASONS } : weekLayout(held, swimPlan), { warnings: held ? [] : WEEK_WARNINGS, unmatched: [], lastDone: weekLastDone, today: TODAY, ...(held ? { toldRuns } : {}), ...(block ? { block: weekBlock } : {}), ...(why ? { why: weekWhyFixture } : {}), ...(swimPlan ? { swim: swimPlanFixture(status === "accepted" ? "accepted" : "open") } : {}) }, status, day, (slug) => MOVEMENT_NAMES[slug]);

/** What accepting the week asks first: a program it would replace, and a session already planned on one of its days. */
export const weekReviewFixture = (): NonNullable<WeekLayoutView["review"]> => {
  const [, tuesday] = weekLayoutFixture().days;
  return { revision: "a".repeat(32), replaces: "Hybrid block", replacesBlockId: "0b1f5a76-5d4e-4a3b-8f33-2f0c1c1d5a10", overlaps: [{ date: tuesday!.date, title: "Easy swim" }] };
};
/** What accepting the week added to the schedule. */
export const weekWrittenFixture = (): NonNullable<WeekLayoutView["written"]> => ({
  added: [{ date: "2026-11-30", title: "Upper body strength" }, { date: "2026-12-02", title: "Steady run" }, { date: "2026-12-03", title: "Lower body strength" }, { date: "2026-12-05", title: "HYROX stations" }, { date: "2026-12-06", title: "Long ride" }],
  notAdded: [{ modality: "swim", count: 1 }, { modality: "mobility", count: 1 }],
});

const LOG_NAMES: Record<string, string> = { ...MOVEMENT_NAMES };

/** The swims the coach wrote for the plan, a Tuesday and a Friday swim to a week, a lighter week with one: the title, the distance, about how long it takes, and a line to each part of it. */
const SWIM_WEEKS: { title: string; total: string; minutes: number; lines: string[] }[][] = [
  [
    { title: "Easy technique with drills", total: "1100 m", minutes: 31, lines: ["Warm-up: 200 m freestyle", "Drills: 4 × 50 m freestyle, catch-up", "Main set: 6 × 100 m freestyle, steady, rest 20 sec", "Cool-down: 100 m your choice"] },
    { title: "Steady swim with the pull buoy", total: "1200 m", minutes: 33, lines: ["Warm-up: 200 m your choice", "Kick: 4 × 25 m kick", "Main set: 4 × 200 m freestyle, pull buoy, steady, rest 30 sec", "Cool-down: 100 m backstroke"] },
  ],
  [
    { title: "Longer repeats", total: "1350 m", minutes: 38, lines: ["Warm-up: 300 m freestyle", "Drills: 4 × 50 m freestyle, fingertip drag", "Main set: 5 × 150 m freestyle, steady, rest 25 sec", "Cool-down: 100 m your choice"] },
    { title: "Backstroke with fins", total: "1100 m", minutes: 31, lines: ["Warm-up: 200 m freestyle", "Main set: 8 × 50 m backstroke, fins, brisk, rest 20 sec; 4 × 100 m freestyle, steady, rest 20 sec", "Cool-down: 100 m your choice"] },
  ],
  [
    { title: "Light and smooth", total: "700 m", minutes: 19, lines: ["Warm-up: 200 m freestyle", "Main set: 4 × 100 m freestyle, easy, rest 20 sec", "Cool-down: 100 m your choice"] },
  ],
  [
    { title: "Steady 300s", total: "1300 m", minutes: 36, lines: ["Warm-up: 200 m freestyle; 2 × 50 m backstroke", "Main set: 3 × 300 m freestyle, steady, rest 40 sec", "Cool-down: 100 m backstroke"] },
    { title: "Short and sharp", total: "700 m", minutes: 19, lines: ["Warm-up: 200 m your choice", "Drills: 4 × 25 m freestyle, single arm", "Main set: 6 × 50 m freestyle, brisk, rest 30 sec", "Cool-down: 100 m backstroke"] },
  ],
];

/** The swimming plan the coach proposes as it is kept: four weeks of swims it wrote for a Tuesday and a Friday, each fact with where it comes from, and what the plan says of the days it falls on. */
export const storedSwimPlan = (over: Partial<StoredSwimPlan> = {}): StoredSwimPlan => ({
  form: {}, start: "2026-12-01", weekdays: [5, 2], sessionMinutes: 40, weeks: 4, goal: "technique",
  setup: [
    { label: "Pool", value: "25 m", basis: "record" },
    { label: "Without stopping", value: "400 m", basis: "stated", from: "I can swim 400 m without stopping." },
    { label: "Strokes", value: "Freestyle, Backstroke", basis: "stated", from: "Freestyle and backstroke." },
    { label: "Equipment", value: "Pull buoy, Fins", basis: "stated", from: "I have a pull buoy and fins" },
    { label: "Level", value: "Regular swimmer", basis: "stated", from: "Regular." },
  ],
  preview: {
    course: "25 m",
    weeks: SWIM_WEEKS.map((swims, w) => ({
      startDate: ymdOf(FIRST_WEEK + w * 7 * 86_400_000),
      swims: swims.map((swim, i) => ({ date: ymdOf(FIRST_WEEK + (w * 7 + (i === 0 ? 1 : 4)) * 86_400_000), ...swim })),
    })),
    sameDay: [{ date: "2026-12-01", title: "Mobility" }],
  },
  digest: "fixture",
  reasons: [
    "The first week is easy swimming with drills, to get the stroke right before the distance goes up.",
    "The second week is longer repeats and a backstroke swim with fins. The third week is one light swim, since you have less time that week, and the fourth builds back to steady 300s.",
  ],
  unmatched: [],
  notes: { absentDates: ["2026-12-25"], firstWeek: null, repeats: false },
  smaller: null,
  generator: "fixture",
  ...over,
});

export const swimPlanFixture = (status: SwimPlanView["status"] = "open", over: Partial<StoredSwimPlan> = {}): SwimPlanView => swimPlanView(storedSwimPlan(over), status, day);

/** What the coach asks instead of a plan when it cannot choose one without the answers. */
export const swimAskFixture = (): SwimAskView => swimAskView([COMFORTABLE_QUESTION, STROKES_QUESTION, EQUIPMENT_QUESTION, LEVEL_QUESTION]);

/** Two swims of the watch to record as swims of the plan: one on the day it was planned for and as long as planned, and one swum a day later and shorter. */
export const swimResultFixtures = (): SwimResultView[] => [
  { activityId: "21000000002", workoutId: "8d1b8a3e-3f0a-4a63-9d1c-0f0a0f1b2c02", workoutRevision: 2, startedAt: "2026-11-22T08:10:00Z", swumOn: "2026-11-22", plannedOn: "2026-11-21", lengths: 36, metres: 900, plannedLengths: 40, timeMs: 1_385_000, clear: false },
  { activityId: "21000000001", workoutId: "8d1b8a3e-3f0a-4a63-9d1c-0f0a0f1b2c01", workoutRevision: 2, startedAt: "2026-11-19T07:05:00Z", swumOn: "2026-11-19", plannedOn: "2026-11-19", lengths: 40, metres: 1000, plannedLengths: 40, timeMs: 1_542_000, clear: true },
].map((candidate) => swimResultView(candidate, day));

/** The week of swims just ended: asked for its effort once, and then what the swimming module recommends for the week ahead, as a build, a week that stays as planned, and an easier week. */
export const swimProgressionFixtures = (): { effort: SwimProgressionView; progress: SwimProgressionView; hold: SwimProgressionView; reduce: SwimProgressionView } => {
  const base = {
    planId: "6e1f2f5c-9d8a-4d33-8f27-0a5b9b6a7c10", proposalId: "0123456789abcdef0123456789abcdef", week: 2, weekStart: "2026-11-16", nextStart: "2026-11-23",
    rules: { easyRpe: 6.5, highRpe: 7.5, strongCompletion: 0.95, capFraction: 0.2 },
  };
  const proposal = (over: Partial<Extract<SwimProgressionFacts, { kind: "proposal" }>>): SwimProgressionFacts => ({
    kind: "proposal", ...base, decision: "progress", reasons: ["completed_as_prescribed", "effort_comfortable"],
    done: { swims: 3, planned: 3, plannedDistance: "2700 m", doneDistance: "2700 m" }, effort: { mean: 5, swims: 3 },
    changes: [{ date: "2026-11-23", before: "900 m", after: "950 m" }, { date: "2026-11-25", before: "900 m", after: "950 m" }, { date: "2026-11-28", before: "900 m", after: "950 m" }], ...over,
  });
  return {
    effort: swimProgressionView({ kind: "effort", planId: base.planId, week: base.week, weekStart: base.weekStart, swims: [{ date: "2026-11-16", distance: "900 m" }, { date: "2026-11-18", distance: "900 m" }, { date: "2026-11-21", distance: "900 m" }] }, day),
    progress: swimProgressionView(proposal({}), day),
    hold: swimProgressionView(proposal({ decision: "hold", reasons: ["completed_as_prescribed"], effort: { mean: 7, swims: 3 }, changes: [] }), day),
    reduce: swimProgressionView(proposal({ decision: "reduce", reasons: ["missed_sessions"], effort: { mean: 8, swims: 2 }, done: { swims: 2, planned: 3, plannedDistance: "2700 m", doneDistance: "1800 m" }, changes: [{ date: "2026-11-23", before: "900 m", after: "850 m" }, { date: "2026-11-25", before: "900 m", after: "850 m" }] }), day),
  };
};

/** The runs and rides of the last days with no effort: two runs and a ride, the newest first. `count` takes the newest of them. */
export const effortFixture = (count = 3): EffortView => effortView(([
  { activityId: "21000000103", date: "2026-11-23", modality: "run", minutes: 48, startedAt: "2026-11-23T06:40:00Z" },
  { activityId: "21000000102", date: "2026-11-21", modality: "bike", minutes: 95, startedAt: "2026-11-21T08:05:00Z" },
  { activityId: "21000000101", date: "2026-11-19", modality: "run", minutes: 31, startedAt: "2026-11-19T17:20:00Z" },
] satisfies EffortAsk[]).slice(0, count), day);

/** A workout told to the coach: equal sets, sets of one load that differ, sets of two loads, bodyweight sets with no load, a last set of a slip of the keys (1000 kg for 100), and a ride. */
export const workoutLog: WorkoutLog = {
  date: "2026-11-24", time: null, title: "Lower body", notes: null,
  exercises: [
    { slug: "back-squat-high-bar", sets: [1, 2, 3].map(() => ({ reps: 5, kg: 100, seconds: null, metres: null, rpe: 8 })) },
    { slug: "hip-thrust-bb", sets: [8, 8, 6].map((reps, i) => ({ reps, kg: i < 2 ? 100 : 1000, seconds: null, metres: null, rpe: null })) },
    { slug: "walking-lunge-db", sets: [1, 2, 3].map(() => ({ reps: 10, kg: 24, seconds: null, metres: null, rpe: null })) },
    { slug: "pull-up-overhand", sets: [5, 5, 4].map((reps) => ({ reps, kg: null, seconds: null, metres: null, rpe: null })) },
  ],
  cardio: [{ slug: "bike-outdoor-easy", modality: "bike", minutes: 20, km: 7.4 }, { slug: null, modality: "swim", minutes: 32, km: 1.5 }],
};

export const workoutLogFixture = (status: WorkoutLogView["status"] = "open", watch = false, log: WorkoutLog = workoutLog) => workoutLogView(
  log,
  { unmatched: ["Zercher squat 3 \u00d7 5 \u00b7 60 kg"], incomplete: ["Face pulls"], warnings: logWarnings(log.exercises, weekLastDone, (slug) => LOG_NAMES[slug] ?? slug) },
  status, { today: TODAY, day, name: (slug) => LOG_NAMES[slug], time: (iso) => iso.slice(11, 16), ...(watch ? { watch: { modality: "strength", startedAt: "2026-11-24T17:32:00.000Z", minutes: 58 } } : {}) },
);

/** The told workout with an athlete's changes made, as the card shows it once the server has made it a card of its own. */
export const editedWorkoutLogFixture = (edit: WorkoutEdit): WorkoutLogView => workoutLogFixture("open", false, {
  ...workoutLog,
  date: edit.date,
  exercises: workoutLog.exercises.flatMap((exercise, i) => (edit.exercises[i] ? [{ slug: exercise.slug, sets: edit.exercises[i]!.map((set) => ({ ...set })) }] : [])),
  cardio: workoutLog.cardio.flatMap((entry, i) => (edit.cardio[i] ? [{ ...entry, minutes: edit.cardio[i]!.minutes, km: edit.cardio[i]!.km }] : [])),
});
