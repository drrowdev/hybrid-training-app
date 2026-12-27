import { SWIM_COURSE_VERSION, formatSwimDistance, parsePoolLengthInput, type PoolCourse, type SwimCourse, type SwimCourseWorkout } from "@hta/domain";
import { compileSwimCourseWorkout } from "@hta/engine";
import { swimCourseWorkoutSchema } from "@/lib/swim/course-file";
import { courseWeekRequests } from "@/lib/swim/model";
import { deriveLimitationsContext, type LimitationsContext } from "@/lib/planner/limitations-context";
import { swimLimitationConflicts, swimWorkoutSafetyExposure } from "@/lib/swim/safety";
import { addDaysToYmd, isoWeekdayYmd } from "../dates";
import { limitOn, unavailableOn, type SessionLimit, type Unavailable } from "./limits";
import type { Conversation } from "./conversation";
import { PLAN_FROM_EVIDENCE } from "./performance";
import type { SpecialistBrief } from "./outbound";
import { figurePrompt, figures, renderer, swimFigures, type Evidence } from "./figure";
import { OWN_WORDS_ARE_DATA } from "./own-words";
import { RESPONSE_GUIDANCE, type prescriptionResponse } from "./modality-progress";
import { DAYS, type Intensity } from "./plan-eval";
import { MAX_SWIM_MINUTES, MIN_SESSION_MINUTES } from "./log-bounds";
import type { RecentSwims } from "./swim-facts";
import type { CompleteSwimFacts } from "./swim-choice";

/** What a swim asks, from the efforts the plan names for its main set and not from a label: the hardest of them, and moderate when it names none. A convention with no source, read the same way as a ride's intervals. */
const EFFORT_INTENSITY: Record<string, Intensity> = { easy: "easy", steady: "moderate", brisk: "moderate", threshold: "hard", sprint: "hard" };
const INTENSITY_ORDER: readonly Intensity[] = ["easy", "moderate", "hard"];
export function intensityOfEfforts(efforts: readonly string[]): Intensity {
  const found = efforts.map((effort) => EFFORT_INTENSITY[effort.toLowerCase()]).filter((value): value is Intensity => value !== undefined);
  return found.length === 0 ? "moderate" : found.reduce((hardest, value) => (INTENSITY_ORDER.indexOf(value) > INTENSITY_ORDER.indexOf(hardest) ? value : hardest));
}

/** What a swimming plan that the coach wrote says it was written by, in the stored plan: the swims are the coach's own, as the athlete is shown them. */
export const COACH_SWIM_WRITER = SWIM_COURSE_VERSION;

/** The weeks of swimming the coach writes at a time: a block it can write well from what it knows, and writes the next from how the last went. */
export const BLOCK_WEEKS = { min: 1, max: 6 } as const;
/** The most swims a block holds, whatever its weeks and days: a plan is kept as a proposal of a bounded size. */
export const MAX_BLOCK_SWIMS = 24;
const MAX_REASONS = 3;
const REASON_CHARS = 500;
const MAX_ERRORS = 6;
/** How many of the swims of the last plan the coach is shown: the latest. */
const MAX_PREVIOUS = 24;
/** Of the swims in a block, the share that must differ from every other for the weeks not to be said to repeat. */
const MIN_DISTINCT_SHARE = 0.5;
/** A first week this many times the athlete's biggest recent week is said, with both figures: a convention with no source, and only said. */
const FIRST_WEEK_SAYS = 1.3;
const BLOCK_TITLE = "Coach's swim plan";
const REPEATS_SAYS = "Every week is the same swims, or many of the swims repeat another. Write them again with each swim its own, unless they asked you for the same swims.";

export const SWIM_BLOCK_SYSTEM = [
  "When reconsider is present, compare issued sets, rest and intensity with the accepted workout target and recent pool performances. Write a replacement, explaining the benefit over the old session. Do not add distance solely to meet a number.",
  PLAN_FROM_EVIDENCE,
  figurePrompt("reasons only"),
  "You are the athlete's swim coach, writing the next weeks of their swimming: every swim of them, in full. Reply with one JSON object and nothing else.",
  "Follow the head coach's week.swimMinutes and dates. When given, week.visitMinutes is the elapsed time including rests for each date in order. Put only the purpose in each title, never time or distance.",
  "brief.training.swim: start is the first Monday. Write one workout per date in each week's dates, in that order. Return workouts: [] for an empty week. Do not add, move or omit visits. Only when dates are absent, follow days in order. poolM is the pool length in metres; goal is what the swimming is for. facts gives comfortableMetres without stopping, level, strokes and equipment. week gives kind in the season, estimated swimMinutes, aboutMetres at their pace when known and longestSwimMetres for the longest complete workout. Fit all swims including rests within that week's availableSwimMinutes when present. recent and progress are their recorded pool swims; metresPerMinute includes rests. previous shows what they were given and did. cannot gives dated absences; sessionLimits the longest a session may be. In conversation a later statement overrides an earlier one.",
  OWN_WORDS_ARE_DATA,
  RESPONSE_GUIDANCE,
  "Write the swims as a coach writes them for one person: the weeks build, hold and ease as their weeks do, and no swim is a copy of another. When longestSwimMetres is given, bring that week's longest workout toward that total distance; it means the whole workout, not continuous swimming. It is a progression guide, not a ceiling: later weeks may exceed an earlier milestone when the season calls for it. A week the season marks as easier or taper is lighter, with fewer or shorter swims; a build week adds to the week before. The swims of one week serve different purposes: technique and drills, steady endurance, repeats at a harder effort, as the goal and what they swim call for. From one week to the next change something real: the number or length of the repeats, the rest, the effort, the drill, the stroke or the equipment. Start from what they swim now (recent) and from what they told you they swim without stopping, never from what you suppose they can do. Treat aboutMetres as an estimate. Preserve normal rests and technique within actual availability.",
  "Use only the strokes in facts.strokes (or \"choice\" for easy swimming in any stroke, or \"kick\"), and only the equipment in facts.equipment: nothing they did not say they have. Write only what you know they do: do not assume a skill they did not mention, such as flip turns, bilateral breathing, butterfly or open water. Every distanceMetres is a whole number of the pool's lengths, so a multiple of poolM. Every swim has at least three sections, in this order: warmup, then preparation (optional), main, recovery (optional), cooldown, and a section's label is its name as swimmers say it: Warm-up, Drills, Kick, Pull, Main set, Cool-down. A repeat swum more than once has its rest (restSeconds) or its send-off (sendoffSeconds), not both. Name a drill in drill in a few words, as a coach would say it to the swimmer, and write note only when the swimmer needs a word. A swim is no longer than a limit they gave for swimming on its day.",
  'Reply {"weeks": [{"workouts": [{"title": string, "sections": [{"kind": "warmup" | "preparation" | "main" | "recovery" | "cooldown", "label": string, "rounds": integer, "items": [{"repeats": integer, "distanceMetres": integer, "stroke": "freestyle" | "backstroke" | "breaststroke" | "butterfly" | "individual_medley" | "choice" | "kick", "effort": "easy" | "steady" | "brisk" | "threshold" | "sprint", "equipment": [string], "restSeconds": integer (optional), "sendoffSeconds": integer (optional), "drill": string (optional), "note": string (optional)}]}]}]}], "reasons": string[]}. "title" says what the swim is in a few words. Write exactly the number of weeks asked for. "reasons" are at most three short sentences the athlete reads, in plain words in the second person, as a coach talks to the person they train: what these weeks do, how they change from week to week and why, and, where a week is lighter, why. Say it about their swimming and their weeks, never about how it was worked out: no plan, season, target, block, kind or application. Every figure or claim in them says what it rests on: what they told you, their record, a sum of those, or an assumption. Never say what they can or cannot swim or do at an event. Nothing about sleep, heart rate variability, resting heart rate or stress is in what you were given: do not say how they feel or recover. No encouragement for its own sake.',
].join(" ");

export const SWIM_BLOCK_TASK = "Write the athlete's next weeks of swimming. Use each week's accepted commitments, including the intended main set, effort and rests. Check the whole workout distance and time. Explain any departure and when to reassess.";

export function swimBlockRetryTask(reasons: readonly string[]): string {
  const given = reasons.slice(0, MAX_ERRORS).map((reason) => reason.slice(0, 200).replace(/[.\s]+$/, "")).join("; ");
  return `${SWIM_BLOCK_TASK} Your last answer could not be used: ${given}. Write the weeks again so that none of this is so.`;
}

/** What the athlete did of the swims they were last given, for the next weeks to be written from. */
export type PreviousSwim = { date: string; title: string; metres: string; status: string };

export type SwimBlockBriefInput = {
  response?: ReturnType<typeof prescriptionResponse>;
  today: string;
  start: string;
  weeks: number;
  /** Recurring days for legacy setups only. */
  days?: readonly string[];
  poolM: number;
  goal: "technique" | "endurance";
  facts: { comfortableMetres: number; level: string; strokes: readonly string[]; equipment: readonly string[] };
  season: readonly { weekStart: string; kind: string; swimMinutes: number; aboutMetres: number | null; longestSwimMetres?: number | null; dates?: readonly string[]; visitMinutes?: readonly number[] }[];
  recent: RecentSwims | null;
  metresPerMinute: number | null;
  progress?: { weeks: { weekStart: string; metres: number; swims: number; movingMinutes?: number | null; pacePer100m?: number | null }[]; pace?: unknown };
  previous?: readonly PreviousSwim[];
  reconsider?: ReturnType<typeof import("./swim-plan").swimRevisionOf>;
  unavailable: readonly Unavailable[];
  sessionLimits: readonly SessionLimit[];
  conversation?: Conversation | null;
  garminEndsOn?: string;
};

export function poolMinutes(metres: number, metresPerMinute: number | null) {
  return metresPerMinute !== null && Number.isFinite(metresPerMinute) && metresPerMinute > 0 && metres > 0
    ? Math.max(MIN_SESSION_MINUTES, Math.ceil(metres / metresPerMinute)) : null;
}

/** Keep time and distance out of the descriptive name; the calendar shows both separately. */
export function swimPurpose(title: string): string {
  return title
    .replace(/(?:(?:about|around|approx\.?|roughly|total)\s*)?[~≈]?\s*(?:\d+\s*[×x]\s*)?\d+(?:[.,:]\d+)*(?:\s*[-–]\s*\d+)?\s*[-‑]?\s*(?:min(?:ute)?s?|hrs?|hours?|km|met(?:re|er)s?|yards?|yds?|m)\b/gi, " ")
    .replace(/\([\s·,;:|/–—-]*\)|\[[\s·,;:|/–—-]*\]/g, " ").replace(/^[\s·,;:|/–—-]+|[\s·,;:|/–—-]+$/g, "").replace(/\s+/g, " ") || "Pool swim";
}

/** The swims of the athlete's latest swimming plan as their export holds them, each with what became of it: what the next weeks are written from. */
export function previousSwimsOf(raw: Record<string, unknown>): PreviousSwim[] {
  const plans = (Array.isArray(raw["swim_plans"]) ? raw["swim_plans"] : []).filter(isRow).sort((a, b) => String(b["started_on"]).localeCompare(String(a["started_on"])));
  const plan = plans[0];
  if (!plan) return [];
  const rows = (Array.isArray(raw["swim_workouts"]) ? raw["swim_workouts"] : []).filter(isRow).filter((row) => row["plan_id"] === plan["id"] && typeof row["scheduled_date"] === "string");
  return rows.sort((a, b) => String(a["scheduled_date"]).localeCompare(String(b["scheduled_date"]))).slice(-MAX_PREVIOUS).flatMap((row): PreviousSwim[] => {
    const definition = isRow(row["definition"]) ? row["definition"] : {};
    const issued = isRow(definition["issued"]) ? definition["issued"] : null;
    const source = isRow(definition["courseSource"]) && typeof definition["courseSource"]["title"] === "string" ? swimPurpose(definition["courseSource"]["title"]) : "Swim";
    try {
      const course = issued && isRow(issued["snapshot"]) ? (issued["snapshot"]["course"] as PoolCourse) : null;
      const metres = course && typeof issued?.["totalLengths"] === "number" ? formatSwimDistance(issued["totalLengths"], course) : "";
      return [{ date: String(row["scheduled_date"]), title: source, metres, status: String(row["status"] ?? "scheduled") }];
    } catch {
      return [];
    }
  });
}

export function swimSessionLimits(limits: readonly SessionLimit[]) {
  return limits.flatMap(({ modality, ...bounds }) => modality === "swim" ? [bounds] : []);
}

export function swimBlockBrief(input: SwimBlockBriefInput): SpecialistBrief {
  const end = addDaysToYmd(input.start, input.weeks * 7 - 1);
  const cannot = input.unavailable.filter((entry) => (entry.modality === undefined || entry.modality === "swim") && entry.until >= input.start && entry.from <= end).map((entry) => ({ from: entry.from, until: entry.until }));
  const limits = swimSessionLimits(input.sessionLimits);
  return {
    kind: "swim-block",
    training: {
      swim: {
        today: input.today, start: input.start, weeks: input.weeks, ...(input.days ? { days: input.days } : {}), poolM: input.poolM, goal: input.goal,
        facts: input.facts,
        week: input.season.slice(0, input.weeks),
        ...(input.recent ? { recent: input.recent } : {}),
        ...(input.metresPerMinute !== null ? { metresPerMinute: input.metresPerMinute } : {}),
        ...(input.progress ? { progress: input.progress } : {}),
        ...(input.previous && input.previous.length > 0 ? { previous: input.previous } : {}),
        ...(input.reconsider ? { reconsider: input.reconsider } : {}),
        ...(cannot.length > 0 ? { cannot } : {}),
        ...(limits.length > 0 ? { sessionLimits: limits } : {}),
        ...(input.conversation ? { conversation: input.conversation } : {}),
      },
    },
    ...(input.response?.health ? { health: { progress: input.response.health } } : {}),
    ...(input.response?.garmin || input.garminEndsOn || input.progress?.weeks.length ? { garmin: { ...figures(swimFigures(input.progress?.weeks)), ...(input.response?.garmin ? { progress: input.response.garmin } : {}), ...(input.garminEndsOn ? { endsOn: input.garminEndsOn } : {}) } } : {}),
  };
}

/* ─────────── what the coach answered ─────────── */

export type BlockDraft = { weeks: { workouts: SwimCourseWorkout[] }[]; reasons: string[]; evidence?: Evidence[] };

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);

/** The coach's answer as far as it is weeks of swims in the form the swimming module reads: each swim read with the module's own schema, and what is not is reported with where, for the coach to write again. */
export function parseSwimBlock(reply: string, brief?: SpecialistBrief): { draft: BlockDraft } | { errors: string[] } {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) return { errors: ["The reply holds no swims."] };
  let raw: unknown;
  try { raw = JSON.parse(reply.slice(start, end + 1)); } catch { return { errors: ["The reply is not valid JSON."] }; }
  if (!isRow(raw) || !Array.isArray(raw["weeks"])) return { errors: ["The reply has no weeks."] };
  const errors: string[] = [];
  const weeks: BlockDraft["weeks"] = [];
  raw["weeks"].forEach((week, w) => {
    if (!isRow(week) || !Array.isArray(week["workouts"])) { errors.push(`Week ${w + 1} has no swims.`); return; }
    const workouts: SwimCourseWorkout[] = [];
    week["workouts"].forEach((workout, s) => {
      const parsed = swimCourseWorkoutSchema.safeParse(workout);
      if (parsed.success) workouts.push(parsed.data);
      else {
        const issue = parsed.error.issues[0];
        errors.push(`Week ${w + 1}, swim ${s + 1}: ${issue ? `${issue.path.join(".")} ${issue.message}`.trim() : "is not a swim"}.`);
      }
    });
    weeks.push({ workouts });
  });
  const said = raw["reasons"];
  const { render, evidence, errors: invalid } = renderer(brief);
  const reasons = Array.isArray(said) ? said.flatMap((reason) => (typeof reason === "string" && reason.trim() !== "" ? [reason.trim()] : [])).slice(0, MAX_REASONS)
    .map((reason, i) => render(reason, `reasons.${i}`, REASON_CHARS).slice(0, REASON_CHARS)) : [];
  errors.push(...invalid);
  if (errors.length > 0) return { errors: errors.slice(0, MAX_ERRORS) };
  return { draft: { weeks, reasons, ...(evidence.length ? { evidence } : {}) } };
}

/* ─────────── what code holds the weeks to ─────────── */

export type BlockNotes = {
  absentDates: string[];
  firstWeek: { metres: number; recentMetres: number } | null;
  /** Weeks whose longest workout total is below the season roadmap's progression. */
  roadmapSwimTargetShortfalls?: { weekStart: string; targetMetres: number; proposedMetres: number }[];
  /** Many of the swims repeat another, after the coach was asked to write them again. */
  repeats: boolean;
};
export type BlockSwim = { date: string; metres: number; minutes: number | null };
export type BlockCheckInput = {
  limitations?: LimitationsContext;
  start: string;
  weeks: number;
  /** The weekdays they swim on, 0 Sunday to 6 Saturday. */
  weekdays: readonly number[];
  weekdaysByWeek?: readonly (readonly number[])[];
  sessionMinutes?: number;
  visitMinutes?: ReadonlyMap<string, number>;
  poolM: number;
  facts: CompleteSwimFacts;
  sessionLimits: readonly SessionLimit[];
  unavailable: readonly Unavailable[];
  metresPerMinute: number | null;
  /** The most they swam in a week of the last two, in metres: what a first week of more is said against. */
  recentWeekMetres: number | null;
  /** The season's longest complete-workout target for each week in the block, where the roadmap has one. */
  longestSwimTargets?: readonly (number | null)[];
};
export type BlockCheck = { ok: true; course: SwimCourse; swims: BlockSwim[]; reasons: string[]; evidence?: Evidence[]; notes: BlockNotes } | { ok: false; reasons: string[] };

export function swimLimitations(raw: Record<string, unknown>): LimitationsContext {
  const rows = Array.isArray(raw["limitations"]) ? raw["limitations"].filter(isRow) : [];
  return deriveLimitationsContext(rows.filter((row) => row["resolved_at"] == null).map((row) => ({
    region: typeof row["region"] === "string" ? row["region"] : null, resolved_at: null, kind: null,
    affected_muscles: Array.isArray(row["affected_muscles"]) ? row["affected_muscles"].filter((muscle): muscle is string => typeof muscle === "string") : [],
  })));
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
/** The weekdays in the order a week from Monday meets them. */
export const inWeekOrder = (weekdays: readonly number[]): number[] => [...weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
export const dayNamesOf = (weekdays: readonly number[]): string[] => inWeekOrder(weekdays).map((day) => DAY_NAMES[day]!);

/** The pool as the swimming module's course: a pool in metres, which is the only one its coach-written plans are in. */
export function poolCourseOf(poolM: number): PoolCourse | null {
  const course = parsePoolLengthInput(String(poolM), "m");
  return course.ok ? course.value : null;
}

const signature = (workout: SwimCourseWorkout): string => JSON.stringify(workout.sections);

/** Why a stroke is not one they swim, or null when it is: an individual medley is all four, and easy swimming in any stroke and kick are not strokes they have to have said. */
function strokeProblem(stroke: string, known: readonly string[]): string | null {
  if (stroke === "choice" || stroke === "kick") return null;
  if (stroke === "individual_medley") return ["freestyle", "backstroke", "breaststroke", "butterfly"].every((entry) => known.includes(entry)) ? null : "an individual medley needs all four strokes, and they did not say they swim all four.";
  return known.includes(stroke) ? null : `${stroke} is not a stroke they said they swim.`;
}

/**
 * Check each dated visit against availability, the athlete's facts and the course compiler.
 * Only older recurring schedules bind a short week to the first days of the list.
 */
export function checkSwimBlock(draft: BlockDraft, input: BlockCheckInput): BlockCheck {
  const reasons: string[] = [];
  const course = poolCourseOf(input.poolM);
  if (!course) return { ok: false, reasons: ["The pool's length is not one the swimming module can write."] };
  const days = inWeekOrder(input.weekdays);
  const byWeek = input.weekdaysByWeek?.map(inWeekOrder);
  const calendar = courseWeekRequests(input.start, input.weeks, days, byWeek);
  if (draft.weeks.length !== input.weeks) reasons.push(`Write ${input.weeks} weeks, and ${draft.weeks.length} were written.`);
  draft.weeks.forEach((week, w) => {
    if (byWeek) {
      if (week.workouts.length !== byWeek[w]?.length || calendar[w]?.slots.length !== week.workouts.length) {
        reasons.push(`Week ${w + 1} needs exactly ${byWeek[w]?.length ?? 0} swims on the scheduled dates.`);
      }
      return;
    }
    if (week.workouts.length < 1) reasons.push(`Week ${w + 1} has no swim.`);
    if (week.workouts.length > days.length) reasons.push(`Week ${w + 1} has ${week.workouts.length} swims for ${days.length} swim days.`);
  });
  if (!byWeek && draft.weeks.length > 0 && Math.max(...draft.weeks.map((week) => week.workouts.length)) < days.length) reasons.push(`One week must have a swim on each of the ${days.length} swim days.`);
  const knownStrokes: readonly string[] = input.facts.strokes.value;
  const equipment: readonly string[] = input.facts.equipment.value;
  const swims: BlockSwim[] = [];
  const weeks = draft.weeks.map(() => ({ workouts: [] as SwimCourseWorkout[] }));
  const longestByWeek = draft.weeks.map(() => 0);
  const signatures: string[] = [];
  draft.weeks.forEach((week, w) => {
    week.workouts.forEach((workout, s) => {
      const where = `Week ${w + 1}, swim ${s + 1}`;
      for (const item of workout.sections.flatMap((section) => section.items)) {
        const stroke = strokeProblem(item.stroke, knownStrokes);
        if (stroke) reasons.push(`${where}: ${stroke}`);
        for (const piece of item.equipment) if (!equipment.includes(piece)) reasons.push(`${where}: ${piece.replace("_", " ")} is not equipment they said they have.`);
      }
      const compiled = compileSwimCourseWorkout(workout, course, { knownStrokes: input.facts.strokes.value, equipment: input.facts.equipment.value });
      if (!compiled.ok) { reasons.push(`${where}: ${compiled.error.message}`); return; }
      if (input.limitations && swimLimitationConflicts(input.limitations, swimWorkoutSafetyExposure(compiled.value.workout)).regions.length) {
        reasons.push(`${where}: the strokes or equipment load a region with an active limitation (DC-SW9).`);
      }
      signatures.push(signature(workout));
      const date = calendar[w]?.slots[s]?.dateISO;
      if (date === undefined) return;
      if (unavailableOn(input.unavailable, "swim", date)) reasons.push(`${where}: the athlete cannot swim on ${date}.`);
      const paced = poolMinutes(compiled.value.distanceMetres, input.metresPerMinute);
      const minutes = paced ?? input.visitMinutes?.get(date) ?? input.sessionMinutes ?? null;
      const limit = limitOn(input.sessionLimits, "swim", DAYS[isoWeekdayYmd(date)]!, date);
      if (minutes === null && limit !== null) reasons.push(`${where}: no elapsed estimate to check against the stated time limit.`);
      if (minutes !== null && (!Number.isInteger(minutes) || minutes <= 0 || minutes > MAX_SWIM_MINUTES ||
        minutes * 60_000 <= compiled.value.workout.budget.accountedMs)) reasons.push(`${where}: check elapsed minutes including rests and send-offs.`);
      if (limit !== null && minutes !== null && minutes > limit) reasons.push(`${where}: about ${minutes} min${paced === null ? "" : " at their recent pace"}, and the athlete can fit in ${limit}.`);
      weeks[w]!.workouts.push({ ...workout, title: swimPurpose(workout.title),
        ...(minutes !== null && { elapsed: { minutes, basis: paced === null ? "coach" : "pace" } }) });
      swims.push({ date, metres: compiled.value.distanceMetres, minutes });
      longestByWeek[w] = Math.max(longestByWeek[w] ?? 0, compiled.value.distanceMetres);
    });
  });
  if (reasons.length > 0) return { ok: false, reasons };

  // A block of weeks that are all the same, or of swims that mostly repeat, is not what a coach writes unless the athlete asked for it, which the code cannot tell: it is asked for again once, and said when it stands.
  const weekSigs = draft.weeks.map((week) => week.workouts.map(signature).join("|"));
  const repeats = (draft.weeks.length > 1 && weekSigs.every((sig) => sig === weekSigs[0])) || (signatures.length >= 4 && new Set(signatures).size < Math.ceil(signatures.length * MIN_DISTINCT_SHARE));

  const firstWeekMetres = swims.filter((swim) => swim.date < addDaysToYmd(input.start, 7)).reduce((sum, swim) => sum + swim.metres, 0);
  const roadmapSwimTargetShortfalls = (input.longestSwimTargets ?? []).flatMap((target, index) =>
    target !== null && target !== undefined && target > 0 && (longestByWeek[index] ?? 0) < target
      ? [{ weekStart: addDaysToYmd(input.start, index * 7), targetMetres: target, proposedMetres: longestByWeek[index] ?? 0 }]
      : [],
  );
  const block: SwimCourse = {
    version: SWIM_COURSE_VERSION, title: BLOCK_TITLE, source: { reference: "Your coach", edition: input.start },
    weeks,
    ...(byWeek || input.weeks === 1 ? { weekdaysByWeek: byWeek ?? [days] } : {}),
  };
  return {
    ok: true, course: block, swims, reasons: draft.reasons, ...(draft.evidence ? { evidence: draft.evidence } : {}),
    notes: {
      absentDates: [],
      firstWeek: input.recentWeekMetres !== null && input.recentWeekMetres > 0 && firstWeekMetres > input.recentWeekMetres * FIRST_WEEK_SAYS ? { metres: firstWeekMetres, recentMetres: input.recentWeekMetres } : null,
      roadmapSwimTargetShortfalls,
      repeats,
    },
  };
}

/** What the coach is told when the weeks it wrote repeat: it may write them again, and keeps them when the athlete asked for the same swims. */
export const BLOCK_REPEATS_SAYS = REPEATS_SAYS;
