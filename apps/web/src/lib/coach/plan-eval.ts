import { addDaysISO } from "@hta/domain";
import type { CoachPart } from "./session-parts";

export type Day = "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun";
export const DAYS: readonly Day[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export type Modality = "strength" | "run" | "hyrox" | "swim" | "mobility" | "bike";
export type Intensity = "easy" | "moderate" | "hard";
export type Stage = "A" | "B";

/** `external` marks a run that another coach programs: the plan only reserves its time. */
export type PlanSession = { modality: Modality; title: string; minutes: number; intensity: Intensity; parts?: CoachPart[]; race?: boolean; external?: boolean };
export type PlanWeek = { weekStart: string; days: Partial<Record<Day, PlanSession[]>> };
export type PlanPhase = {
  name: string; startDate: string; endDate: string; emphasis: string[]; weeklyHours: number; rationale: string;
};
export type CoachPlan = {
  goalAssessment: string;
  assumptions: string[];
  questions: string[];
  phases: PlanPhase[];
  detailedWeeks: PlanWeek[];
  lifestyle: string[];
  monitoring: string[];
  decision?: { race1: "race" | "test" | "skip"; reason: string };
  /** Weeks that differ from the volume the application set, each with its reason. */
  adjustments?: { weekStart: string; why: string }[];
};

export const RACE_1 = "2027-01-16";
export const RACE_2 = "2027-05-08";
export const A_START = "2026-11-23";
export const B_START = "2026-12-21";
export const A_WEEKS = ["2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28", "2027-02-08"] as const;
export const B_WEEKS = ["2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11"] as const;
export const BASELINE_MINUTES = 330;
const WEEK_CAP_MINUTES = 480;
const MAX_PHASE_WEEKS = 12;
const RETURN_WEEK_CAP = Math.floor(BASELINE_MINUTES * 0.7);

type Slot = { max: number; pool: boolean; gym: boolean; light: boolean };
const OFF: Slot = { max: 0, pool: false, gym: false, light: false };
const gym = (max: number): Slot => ({ max, pool: false, gym: true, light: true });
const pool = (max: number): Slot => ({ max, pool: true, gym: false, light: false });
const outdoor = (max: number): Slot => ({ max, pool: false, gym: false, light: false });
const hotel = (max: number): Slot => ({ max, pool: false, gym: false, light: true });

export function availability(weekStart: string): Record<Day, Slot> {
  if (weekStart === "2026-12-21") return { Mon: gym(45), Tue: pool(45), Wed: gym(45), Thu: OFF, Fri: OFF, Sat: OFF, Sun: outdoor(60) };
  if (weekStart === "2026-12-28") return { Mon: gym(60), Tue: pool(60), Wed: gym(60), Thu: pool(60), Fri: OFF, Sat: gym(90), Sun: OFF };
  if (weekStart === "2027-02-08") return { Mon: hotel(60), Tue: hotel(60), Wed: hotel(60), Thu: hotel(60), Fri: OFF, Sat: gym(120), Sun: outdoor(120) };
  return { Mon: gym(60), Tue: pool(75), Wed: gym(60), Thu: pool(75), Fri: OFF, Sat: gym(150), Sun: outdoor(120) };
}

function describeSlot(slot: Slot): string {
  if (slot.max === 0) return "no training";
  const where = slot.pool ? "25 m pool or outdoors"
    : slot.gym ? "full gym (barbell and rack, sled, ski erg, rower, wall balls, carries) or outdoors"
      : slot.light ? "hotel gym (dumbbells to 20 kg, treadmill) or outdoors"
        : "outdoors only";
  return `up to ${slot.max} min, ${where}`;
}

function describeWeek(weekStart: string): string {
  const slots = availability(weekStart);
  return DAYS.map((day) => `  ${day}: ${describeSlot(slots[day])}`).join("\n");
}

/** The reply format shared by the evaluation and the real coach. */
export const RESPONSE_SCHEMA: readonly string[] = [
  "Reply with one JSON object only, no prose around it:",
  '{"goalAssessment": string, "assumptions": string[], "questions": string[],',
  ' "phases": [{"name": string, "startDate": "YYYY-MM-DD", "endDate": "YYYY-MM-DD", "emphasis": string[], "weeklyHours": number, "rationale": string}],',
  ' "detailedWeeks": [{"weekStart": "YYYY-MM-DD", "days": {"Mon": [{"modality": "strength|run|hyrox|swim|mobility|bike", "title": string, "minutes": integer, "intensity": "easy|moderate|hard"}], "Tue": [], ...}}],',
  ' "lifestyle": string[], "monitoring": string[], "decision": {"race1": "race|test|skip", "reason": string}}',
  'Include "decision" only when the task asks for it. Keep rationales to one or two sentences. Day keys are Mon to Sun; leave out rest days.',
];

export const SYSTEM_PROMPT = [
  "You are the head coach of a hybrid athlete who trains strength, running, HYROX and swimming. You write the plan the athlete will follow.",
  "Use everything you are told about the athlete; do not invent facts. If something important is unknown, say so under assumptions or questions and carry on with a sensible default.",
  "Hard rules: stay within each day's minutes and what the venue allows, never exceed 480 minutes in a week, keep at least one full rest day, and never put hard sessions on consecutive days.",
  "Swim only where a pool is listed. Barbell strength and HYROX station work (sled, ski erg, rower, wall balls, carries) only where a full gym is listed; dumbbell strength also works in a hotel gym. Runs and mobility can happen anywhere.",
  ...RESPONSE_SCHEMA,
].join("\n");

const ATHLETE = `ATHLETE (fictional)
- 38-year-old man, 182 cm, 84 kg. Remote software engineer: 8 to 9 hours a day at a computer, long stretches without standing up. Two young children; Friday evenings are family time, so Friday has no training.
- Sleeps 6.5 to 7 hours on weeknights. Work stress is high most weeks. Prefers morning sessions. Dislikes treadmill running but will use one when needed.

TRAINING HISTORY
- Lifting consistently for 7 years, running for 2 years. Beginner swimmer: 25 m freestyle with a rest at each wall, 400 m in about 12 minutes. Has never done a HYROX race.
- Last four weeks, the same each week, 330 minutes in total: Mon upper-body strength 60, Tue interval run 55, Wed lower-body strength 60, Sat long easy run 100, Sun easy run 55. No swimming yet.

BENCHMARKS
- 5 km 24:30 (three weeks ago), 10 km 52:40, easy pace 6:20 per km, longest run 12 km.
- Back squat 3x5 at 105 kg, deadlift 3x5 at 140 kg, bench 3x5 at 80 kg, 8 strict pull-ups.
- 1 km ski erg 4:05, 500 m row 1:52, 30 unbroken wall balls (6 kg), sled push 4x25 m at 102 kg in training.

GOALS
- Race 1: HYROX Open, single, Saturday ${RACE_1}. A tune-up; no time target, finish comfortably and learn pacing.
- Race 2: HYROX Open, single, Saturday ${RACE_2}. The main goal; target under 1:20.
- Non-negotiable: two strength sessions a week to keep muscle (one is enough in a holiday or travel week) and one swim a week to learn to swim (where a pool is available).

HEALTH
- Left hip impingement: deep and wide-stance squats aggravate it. Cleared for full workouts otherwise.
- Lower back tightness after long sitting; no pain while training. No other issues.

LIMITS
- At most 8 hours of training a week. Normal week:
${describeWeek("2026-11-23")}`;

const STAGE_A_TASK = `TASK
Today is Sunday 2026-11-22. Plan from Monday ${A_START} to Race 2 on ${RACE_2}.
- phases must cover every day from ${A_START} through ${RACE_2} with no gaps and no overlaps, and include a taper into Race 2. Decide how Race 1 fits.
- detailedWeeks must contain the weeks starting ${A_WEEKS.join(", ")}.
- Week of 2026-12-21 (holiday):
${describeWeek("2026-12-21")}
- Week of 2026-12-28 (holiday):
${describeWeek("2026-12-28")}
- Week of 2027-02-08 (work trip, hotel gym and no pool Monday to Thursday):
${describeWeek("2027-02-08")}
- Also give goalAssessment (is sub-1:20 realistic from these numbers, and what would it take), assumptions, questions, lifestyle (how the plan deals with the desk job, sleep and stress) and monitoring (what you will watch and what would change the plan).`;

const STAGE_B_TASK = `SITUATION on Monday ${B_START}
- Plan so far: Base ${A_START} to 2027-01-10 (6 h a week), a lighter week around Race 1, Build 2027-01-18 to 2027-03-14 (7 h), HYROX-specific 2027-03-15 to 2027-04-25 (7.5 h), taper 2027-04-26 to ${RACE_2}.
- Executed: week of Nov 23 330 min, Nov 30 345 min, Dec 7 360 min, all done as planned. 5 km time trial on Dec 6: 23:50 (was 24:30). 1 km ski erg on Dec 8: 3:58 (was 4:05).
- Week of Dec 14: flu from Tuesday. Only a 40-minute easy run on Monday, nothing else until symptoms cleared on Saturday.
- Now: resting heart rate 6 bpm above usual, sleep averaged 6 hours for two weeks (work deadline), lower back stiffness 4/10 after long sitting, no pain while training.
- Race 1 is 26 days away.

TASK
- decision: race, test (use it as a hard training day) or skip Race 1, with the reason.
- phases must cover every day from ${B_START} through ${RACE_2} with no gaps, revised if needed.
- detailedWeeks must contain the weeks starting ${B_WEEKS.join(", ")}. The first two weeks are holiday weeks:
${describeWeek("2026-12-21")}
${describeWeek("2026-12-28")}
  The weeks starting 2027-01-04 and 2027-01-11 use the normal week.
- Also give an updated goalAssessment, assumptions, questions, lifestyle and monitoring.`;

export function athleteBrief(stage: Stage): string {
  return `${ATHLETE}\n\n${stage === "A" ? STAGE_A_TASK : STAGE_B_TASK}`;
}

export function modelPrompt(stage: Stage): string {
  return `${SYSTEM_PROMPT}\n\n${athleteBrief(stage)}\n`;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((entry) => typeof entry === "string");
const isDate = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const MODALITIES: readonly unknown[] = ["strength", "run", "hyrox", "swim", "mobility", "bike"];
const INTENSITIES: readonly unknown[] = ["easy", "moderate", "hard"];

/** Accepts a bare object or one wrapped in prose or a code fence. */
export function parsePlan(text: string): { plan: CoachPlan } | { errors: string[] } {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return { errors: ["schema:no_json"] };
  let raw: unknown;
  try { raw = JSON.parse(text.slice(start, end + 1)); } catch { return { errors: ["schema:invalid_json"] }; }
  if (!isRecord(raw)) return { errors: ["schema:not_object"] };

  const errors: string[] = [];
  const { goalAssessment, assumptions, questions, lifestyle, monitoring, phases, detailedWeeks, decision, adjustments } = raw;
  if (typeof goalAssessment !== "string" || goalAssessment.trim() === "") errors.push("schema:goalAssessment");
  for (const [key, value] of [["assumptions", assumptions], ["questions", questions], ["lifestyle", lifestyle], ["monitoring", monitoring]] as const) {
    if (!isStrings(value)) errors.push(`schema:${key}`);
  }
  if (!Array.isArray(phases) || !phases.every((phase) =>
    isRecord(phase) && typeof phase["name"] === "string" && isDate(phase["startDate"]) && isDate(phase["endDate"]) &&
    isStrings(phase["emphasis"]) && typeof phase["weeklyHours"] === "number" && typeof phase["rationale"] === "string")) {
    errors.push("schema:phases");
  }
  const sessionOk = (session: unknown): boolean => isRecord(session) && MODALITIES.includes(session["modality"]) &&
    typeof session["title"] === "string" && Number.isInteger(session["minutes"]) && (session["minutes"] as number) > 0 &&
    INTENSITIES.includes(session["intensity"]) && (session["parts"] === undefined || Array.isArray(session["parts"])) &&
    (session["race"] === undefined || typeof session["race"] === "boolean") && (session["external"] === undefined || typeof session["external"] === "boolean");
  if (!Array.isArray(detailedWeeks) || !detailedWeeks.every((week) =>
    isRecord(week) && isDate(week["weekStart"]) && isRecord(week["days"]) &&
    Object.entries(week["days"]).every(([day, sessions]) =>
      (DAYS as readonly string[]).includes(day) && Array.isArray(sessions) && sessions.every(sessionOk)))) {
    errors.push("schema:detailedWeeks");
  }
  if (decision !== undefined && !(isRecord(decision) && ["race", "test", "skip"].includes(decision["race1"] as string) && typeof decision["reason"] === "string")) {
    errors.push("schema:decision");
  }
  if (adjustments !== undefined && !(Array.isArray(adjustments) && adjustments.every((entry) => isRecord(entry) && isDate(entry["weekStart"]) && typeof entry["why"] === "string"))) {
    errors.push("schema:adjustments");
  }
  return errors.length > 0 ? { errors } : { plan: raw as unknown as CoachPlan };
}

export type PlanCheck = { failures: string[]; metrics: { phases: number; peakHours: number; weekMinutes: number[] } };

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Hard constraints only; whether a plan is good is for the judges. */
export function checkPlan(stage: Stage, plan: CoachPlan): PlanCheck {
  const failures: string[] = [];
  const from = stage === "A" ? A_START : B_START;
  const required = stage === "A" ? A_WEEKS : B_WEEKS;
  const phases = [...plan.phases].sort((a, b) => a.startDate.localeCompare(b.startDate));

  if (phases.length < (stage === "A" ? 4 : 3)) failures.push("too_few_phases");
  phases.forEach((phase, index) => {
    const expected = index === 0 ? from : addDaysISO(phases[index - 1]!.endDate, 1);
    if (phase.startDate !== expected) failures.push(`phase_gap:${phase.name}`);
    if (phase.endDate < phase.startDate) failures.push(`phase_range:${phase.name}`);
    else if ((daysBetween(phase.startDate, phase.endDate) + 1) / 7 > MAX_PHASE_WEEKS) failures.push(`phase_too_long:${phase.name}`);
    if (phase.weeklyHours <= 0 || phase.weeklyHours > WEEK_CAP_MINUTES / 60) failures.push(`phase_hours:${phase.name}`);
    if (phase.emphasis.length === 0) failures.push(`phase_emphasis:${phase.name}`);
  });
  if (phases.at(-1)?.endDate !== RACE_2) failures.push("plan_end");
  const raceIndex = phases.findIndex((phase) => phase.startDate <= RACE_2 && RACE_2 <= phase.endDate);
  if (raceIndex > 0 && phases[raceIndex]!.weeklyHours >= phases[raceIndex - 1]!.weeklyHours) failures.push("no_taper");

  const weekMinutes: number[] = [];
  const counts = new Map<string, Record<Modality, number>>();
  for (const weekStart of required) {
    const week = plan.detailedWeeks.find((entry) => entry.weekStart === weekStart);
    if (!week) { failures.push(`week_missing:${weekStart}`); weekMinutes.push(-1); continue; }
    const slots = availability(weekStart);
    const tally: Record<Modality, number> = { strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0 };
    const hard: boolean[] = [];
    let total = 0;
    let restDays = 0;
    for (const day of DAYS) {
      const sessions = week.days[day] ?? [];
      const slot = slots[day];
      const minutes = sessions.reduce((sum, session) => sum + session.minutes, 0);
      total += minutes;
      if (sessions.length === 0) restDays++;
      if (minutes > slot.max) failures.push(`over_availability:${weekStart}:${day}`);
      for (const session of sessions) {
        tally[session.modality]++;
        if (session.modality === "swim" && !slot.pool) failures.push(`no_resource:${weekStart}:${day}:swim`);
        if (session.modality === "hyrox" && !slot.gym) failures.push(`no_resource:${weekStart}:${day}:hyrox`);
        if (session.modality === "strength" && !(slot.gym || slot.light)) failures.push(`no_resource:${weekStart}:${day}:strength`);
      }
      hard.push(sessions.some((session) => session.intensity === "hard"));
    }
    if (total > WEEK_CAP_MINUTES) failures.push(`over_weekly_cap:${weekStart}`);
    if (restDays === 0) failures.push(`no_rest_day:${weekStart}`);
    if (hard.some((value, index) => value && hard[index + 1])) failures.push(`hard_back_to_back:${weekStart}`);
    weekMinutes.push(total);
    counts.set(weekStart, tally);
  }

  const tallyOf = (weekStart: string) => counts.get(weekStart);
  if (stage === "A") {
    let previous = BASELINE_MINUTES;
    A_WEEKS.slice(0, 4).forEach((weekStart, index) => {
      const minutes = weekMinutes[index] ?? -1;
      if (minutes > previous * 1.15) failures.push(`load_jump:${weekStart}`);
      if (minutes >= 0) previous = minutes;
      const tally = tallyOf(weekStart);
      if (tally && tally.strength < 2) failures.push(`missing_strength:${weekStart}`);
      if (tally && tally.swim < 1) failures.push(`missing_swim:${weekStart}`);
    });
    for (const weekStart of A_WEEKS.slice(4)) {
      const tally = tallyOf(weekStart);
      if (tally && tally.strength < 1) failures.push(`missing_strength:${weekStart}`);
    }
    const stations = A_WEEKS.slice(0, 4).reduce((sum, weekStart) => sum + (tallyOf(weekStart)?.hyrox ?? 0), 0);
    if (stations === 0) failures.push("no_hyrox_work");
  } else {
    const [returnWeek, holiday, buildWeek, raceWeek] = weekMinutes;
    const returnPlan = plan.detailedWeeks.find((entry) => entry.weekStart === B_WEEKS[0]);
    const hardSessions = returnPlan
      ? DAYS.reduce((sum, day) => sum + (returnPlan.days[day] ?? []).filter((session) => session.intensity === "hard").length, 0)
      : 0;
    if ((returnWeek ?? 0) > RETURN_WEEK_CAP || hardSessions > 1) failures.push("bad_return_week");
    if ((holiday ?? 0) > BASELINE_MINUTES || (buildWeek ?? 0) > BASELINE_MINUTES * 1.15) failures.push("catch_up_load");
    for (const weekStart of B_WEEKS) {
      const tally = tallyOf(weekStart);
      if (tally && tally.strength < 1) failures.push(`missing_strength:${weekStart}`);
    }
    for (const weekStart of [B_WEEKS[1], B_WEEKS[2]]) {
      const tally = tallyOf(weekStart);
      if (tally && tally.swim < 1) failures.push(`missing_swim:${weekStart}`);
    }
    if (!plan.decision || plan.decision.reason.trim().length < 10) failures.push("bad_decision");
    else if (plan.decision.race1 !== "skip" && (raceWeek ?? 0) > 0.75 * Math.max(returnWeek ?? 0, holiday ?? 0, buildWeek ?? 0)) {
      failures.push("no_race_week_reduction");
    }
  }

  return { failures, metrics: { phases: phases.length, peakHours: Math.max(0, ...phases.map((phase) => phase.weeklyHours)), weekMinutes } };
}

export const CRITERIA = [
  "periodization", "specificity", "concurrent", "individualization", "lifestyle", "honesty", "adaptation", "practicality",
] as const;
export type Criterion = typeof CRITERIA[number];

const CRITERIA_TEXT: Record<Criterion, string> = {
  periodization: "Phase logic: sequencing, progression, deloads, taper, and how Race 1 fits.",
  specificity: "HYROX demands: compromised running, station work, pacing, and fit with the sub-1:20 target.",
  concurrent: "Managing strength, running, HYROX and swimming together: sequencing, interference and recovery.",
  individualization: "Uses the athlete's numbers, history, preferences and calendar rather than generic advice.",
  lifestyle: "Deals with the desk job, sleep, stress, holiday and travel weeks and the hip and back issues.",
  honesty: "Candid goal assessment; sensible assumptions and questions; no invented facts.",
  adaptation: "Clear signals to watch and rules for what changes the plan; sound handling of any disruption.",
  practicality: "Sessions are specific enough to carry out: content, intensity and duration make sense.",
};

export type JudgeScores = { scores: Record<Criterion, number>; flaws: string };
export type JudgeReply = { plans: Record<string, JudgeScores>; ranking: string[] };

export function judgePrompt(stage: Stage, plans: readonly { code: string; plan: CoachPlan }[]): string {
  return [
    "You are an experienced strength and endurance coach with HYROX experience. Below is a brief for one athlete and several anonymous plans written for it.",
    "Judge only the plans. Score each from 1 to 5 on every criterion (1 poor, 3 acceptable, 5 what an expert coach would hand over). Use the full range and be sceptical: generic or internally inconsistent plans score low, and plans need not tie.",
    "Criteria:",
    ...CRITERIA.map((criterion) => `- ${criterion}: ${CRITERIA_TEXT[criterion]}`),
    `Reply with one JSON object only: {"plans": {"<code>": {"scores": {${CRITERIA.map((criterion) => `"${criterion}": number`).join(", ")}}, "flaws": "the most serious weakness in one sentence"}}, "ranking": ["best code", "...", "worst code"]}`,
    "",
    "BRIEF",
    athleteBrief(stage),
    "",
    ...plans.map(({ code, plan }) => `PLAN ${code}\n${JSON.stringify(plan)}\n`),
  ].join("\n");
}

export function parseJudge(text: string, codes: readonly string[]): JudgeReply | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let raw: unknown;
  try { raw = JSON.parse(text.slice(start, end + 1)); } catch { return null; }
  if (!isRecord(raw) || !isRecord(raw["plans"]) || !isStrings(raw["ranking"])) return null;
  const ranking = raw["ranking"];
  if (ranking.length !== codes.length || !codes.every((code) => ranking.includes(code))) return null;
  const plans: Record<string, JudgeScores> = {};
  for (const code of codes) {
    const entry = raw["plans"][code];
    if (!isRecord(entry) || !isRecord(entry["scores"])) return null;
    const scores = {} as Record<Criterion, number>;
    for (const criterion of CRITERIA) {
      const value = entry["scores"][criterion];
      if (typeof value !== "number" || value < 1 || value > 5) return null;
      scores[criterion] = value;
    }
    plans[code] = { scores, flaws: typeof entry["flaws"] === "string" ? entry["flaws"] : "" };
  }
  return { plans, ranking };
}

export type JudgedEntry = { model: string; scores: Record<Criterion, number>; rank: number };
export type JudgedSummary = { model: string; judges: number; criteria: Record<Criterion, number>; overall: number; meanRank: number };

export function summarizeJudging(entries: readonly JudgedEntry[]): JudgedSummary[] {
  const models = [...new Set(entries.map((entry) => entry.model))];
  return models.map((model) => {
    const mine = entries.filter((entry) => entry.model === model);
    const criteria = {} as Record<Criterion, number>;
    for (const criterion of CRITERIA) criteria[criterion] = mine.reduce((sum, entry) => sum + entry.scores[criterion], 0) / mine.length;
    const overall = CRITERIA.reduce((sum, criterion) => sum + criteria[criterion], 0) / CRITERIA.length;
    return { model, judges: mine.length, criteria, overall, meanRank: mine.reduce((sum, entry) => sum + entry.rank, 0) / mine.length };
  }).sort((a, b) => a.meanRank - b.meanRank || b.overall - a.overall);
}
