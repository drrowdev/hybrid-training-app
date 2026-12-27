import { createHash } from "node:crypto";
import { z } from "zod";
import type { SwimCourse, SwimCourseWorkout } from "@hta/domain";
import { addDaysToYmd, mondayOfYmd } from "../dates";
import { limitOn, type SessionLimit, type Unavailable } from "./limits";
import { DAYS, type Day, type Intensity, type Modality } from "./plan-eval";
import { MINUTES } from "./log-bounds";
import type { AthleteSkeleton } from "./athlete-skeleton";
import { MAX_PROGRAM_WORKOUTS_PER_DAY } from "./coach-program";
import type { SpecialistBrief } from "./outbound";
import { OWN_WORDS_ARE_DATA } from "./own-words";
import { RESPONSE_GUIDANCE, type prescriptionResponse } from "./modality-progress";
import type { Conversation } from "./conversation";
import { PLAN_FROM_EVIDENCE } from "./performance";
import type { UsualDays } from "./layout-lived";
import type { RecentSwims } from "./swim-facts";
import { COMFORTABLE_QUESTION, EQUIPMENT_QUESTION, LEVEL_QUESTION, STROKES_QUESTION } from "./swim-questions";
import { BLOCK_WEEKS, inWeekOrder, intensityOfEfforts, MAX_BLOCK_SWIMS, swimSessionLimits, type BlockNotes } from "./swim-block";
import { verifiedFacts, type ClaimedFacts, type StatedFacts, type SwimEquipment, type SwimExperience, type SwimStroke } from "./swim-stated";
import type { ProfileFacts } from "./swim-profile-facts";

/** The bounds the swimming module holds a swim to: a swim of 10 to 240 minutes. The coach writes up to six weeks at a time. */
export const SWIM_MINUTES = { min: 10, max: 240 } as const;
export const SWIM_WEEKS = { min: BLOCK_WEEKS.min, max: BLOCK_WEEKS.max } as const;
const MAX_REASONS = 3;
const REASON_CHARS = 500;
const MAX_ASK = 2;
const ASK_CHARS = 160;
/** Under this share of the athlete's own median swim, a plan's median swim is said to be smaller than theirs: a convention with no source, and only said, with both figures. */
const SMALLER_SHARE = 0.7;

/**
 * What the coach is asked of a swimming plan. It decides what it is the head coach's to decide here: which days, about how long a swim, how many weeks it writes swims for and what they are for, from the season's swimming minutes and the athlete's own week,
 * and holds to what they told it. It is also the only reader of their words about how they swim, and asks when it cannot choose without one. The swims themselves are written in a second step, once the facts are known (`swim-block.ts`).
 */
export const SWIM_PLAN_SYSTEM = [
  PLAN_FROM_EVIDENCE,
  "You are the Head Coach across all sports. Allocate each week before choosing pool visits. A swim specialist writes the sets afterwards; you write none here. Reply with one JSON object only.",
  "brief.training.swim.start is the first Monday. Read priorities and each skeleton week's objective, protected sports, decisions and minutes across all sports. These are guides, not quotas. Protect key work and supporting sessions, not just the longest ride. Count completed work and bookings once. Respect statedWeeklyMinutes, dated absences (cannot), sessionLimits and other reservations. availableSwimMinutes is the remaining ceiling after bookings, not a swim target or time left after planned training. recent is recorded pool work; poolM is pool length in metres.",
  OWN_WORDS_ARE_DATA,
  RESPONSE_GUIDANCE,
  "brief.garmin.endsOn, when present, is the day their watch's record ends, because Garmin could not be reached: what they swam after it is not known, and recent stops there.",
  "replacing describes the previous plan, not a constraint. Reconcile its schedule and goal with current pool, strokes, equipment and accepted workout targets. Keep what still fits.",
  "When reconsider.after is present, the first week's swimMinutes are what remains. Count reconsider.completed toward commitments, schedule only dates strictly after that day and never repeat missed work.",
  `Choose weeks (${BLOCK_WEEKS.min} to ${BLOCK_WEEKS.max}, no more than maxWeeks), weekdaysByWeek (one list per week, 0 Sunday to 6 Saturday, each day once per week, [] for a pause or a deliberate week off; at most ${MAX_BLOCK_SWIMS} swims in total), sessionMinutes (usual whole minutes from 10 to 240 including rests), goal "technique" or "endurance". Do not assume swimming ability.`,
  "facts is what they told you that the swims need, each only when what they told you says it, with from a quote copied exactly, whole, from what they said in memory: comfortableMetres (how far they can swim without stopping, in metres), strokes (freestyle, backstroke, breaststroke, butterfly), equipment (kickboard, pull_buoy, fins, paddles, snorkel) and experience (beginner, returning, regular, trained). A distance they gave as a minimum (at least), as a total, a session or in repeats is not how far they can swim without stopping. Leave out what they did not say: it is unknown, and you never guess it. known, when present, is what they have kept in the application of how they swim, each with the day they gave it: it is theirs and counts as what they told you, so leave it out of facts.",
  "When you cannot choose well without something only they can tell you and it is not in memory, reply {\"ask\": [one or two short questions in the second person]} and nothing else, and never ask what the payload or memory already says. Do not ask for the facts above (how far they can swim without stopping, strokes, equipment, level): the application asks for each of them that is not in what they told you, so leave out what is not and go on.",
  "allocationByWeek: one entry per week in order. Place otherSessions first: new non-pool workouts by sport, day and minutes (not completed, booked or external work). At most two program workouts daily including held runs. Choose visitMinutes including rests per new swim in date order (10–240 each, [] when off). For a material change give why: what gives way, which objective takes priority, and when to reconsider. Never change accepted commitments silently.",
  'Reply {"allocationByWeek":[{"otherSessions":[{"day":"Mon".."Sun","modality":"bike|run|strength|hyrox|mobility","minutes":integer}],"visitMinutes":[integers],"why":string (when needed)}], "weekdaysByWeek": [[integers], ...], "sessionMinutes": integer, "weeks": integer, "goal": "technique" | "endurance", "facts": {"comfortableMetres": {"value": integer, "from": string}, "strokes": {"value": [string], "from": string}, "equipment": {"value": [string], "from": string}, "experience": {"value": string, "from": string}}}, or {"ask": [string]}.',
].join(" ");

export const SWIM_PLAN_TASK = "Balance all sports, then choose each week's pool time, visit count and dates. Respect dated commitments, pauses and absences. Return allocationByWeek and weekdaysByWeek in chronological order.";

/** What the plan starts on: today when it is a Monday, else the next Monday, so that its weeks are the coach's. */
export function swimStartOf(today: string): string {
  const monday = mondayOfYmd(today);
  return monday === today ? today : addDaysToYmd(monday, 7);
}

/** What the coach is given: the season's swimming week by week, the athlete's record of how they swim, their days and what they cannot do. */
export type SwimBriefInput = {
  response?: ReturnType<typeof prescriptionResponse>;
  today: string;
  start: string;
  maxWeeks: number;
  skeleton: readonly { weekStart: string; kind: string; swimMinutes: number; total: number }[];
  priorities?: readonly unknown[];
  statedWeeklyMinutes?: number;
  externalPrograms?: AthleteSkeleton["externalPrograms"];
  fixedMinutes?: Partial<Record<Modality, number>>;
  recent: RecentSwims | null;
  reconsider?: ReturnType<typeof import("./swim-plan").swimRevisionOf>;
  poolM: number;
  unavailable: readonly Unavailable[];
  sessionLimits: readonly SessionLimit[];
  held?: readonly { day: Day; kind: string }[];
  program?: readonly unknown[];
  usualDays?: UsualDays | null;
  /** The day the watch's record ends when Garmin could not be reached for it: what they swam after it is not known. */
  garminEndsOn?: string;
  conversation?: Conversation | null;
  /** The days they swim on, the longest a swim is held to and what it is for, in the plan of theirs these swims replace. */
  replacing?: { poolM: number; endsOn: string; weekdays: readonly number[]; sessionMinutes: number | null; goal: string | null };
  /** What they asked the coach about the plan the last time, which they may have answered since. */
  asked?: readonly string[];
  /** What they have kept in the application of how they swim, each with the day they gave it. */
  known?: Record<string, unknown> | null;
};

export function swimPlanBrief(input: SwimBriefInput): SpecialistBrief {
  const end = addDaysToYmd(input.start, input.maxWeeks * 7 - 1);
  const cannot = input.unavailable.filter((entry) => entry.until >= input.start && entry.from <= end).map((entry) => ({ ...(entry.modality ? { modality: entry.modality } : {}), from: entry.from, until: entry.until }));
  const limits = swimSessionLimits(input.sessionLimits);
  return {
    kind: "swim-plan",
    training: {
      swim: {
        today: input.today, start: input.start, maxWeeks: input.maxWeeks, poolM: input.poolM,
        ...(input.priorities?.length && { priorities: input.priorities }),
        ...(input.statedWeeklyMinutes !== undefined && { statedWeeklyMinutes: input.statedWeeklyMinutes }),
        skeleton: input.skeleton, ...(input.recent ? { recent: input.recent } : {}),
        ...(input.reconsider ? { reconsider: input.reconsider } : {}),
        ...(cannot.length > 0 ? { cannot } : {}), ...(limits.length > 0 ? { sessionLimits: limits } : {}),
        other: {
          ...(input.externalPrograms?.length && { externalPrograms: input.externalPrograms }),
          ...(input.fixedMinutes && Object.keys(input.fixedMinutes).length && { fixedMinutes: input.fixedMinutes }),
          ...(input.sessionLimits.some((limit) => limit.modality !== "swim") && { sessionLimits: input.sessionLimits.filter((limit) => limit.modality !== "swim") }),
          ...(input.held && input.held.length > 0 ? { held: input.held } : {}),
          ...(input.program && input.program.length > 0 ? { program: input.program } : {}),
        },
        ...(input.asked && input.asked.length > 0 ? { asked: input.asked } : {}),
        ...(input.known ? { known: input.known } : {}),
        ...(input.replacing ? { replacing: { ...input.replacing, weekdays: [...input.replacing.weekdays] } } : {}),
        ...(input.conversation ? { conversation: input.conversation } : {}),
      },
    },
    ...(input.response?.health ? { health: { progress: input.response.health } } : {}),
    ...(input.response?.garmin || input.usualDays || input.garminEndsOn ? { garmin: { ...(input.response?.garmin ? { progress: input.response.garmin } : {}), ...(input.usualDays ? { usualDays: input.usualDays } : {}), ...(input.garminEndsOn ? { endsOn: input.garminEndsOn } : {}) } } : {}),
  };
}

/* ─────────── what the coach answered ─────────── */

export const swimAllocations = z.array(z.object({
  visitMinutes: z.array(z.number().int().min(SWIM_MINUTES.min).max(SWIM_MINUTES.max)).max(7),
  otherSessions: z.array(z.object({
    day: z.enum(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]),
    modality: z.enum(["bike", "run", "hyrox", "strength", "mobility"]),
    minutes: z.number().int().positive().max(MINUTES.max),
  })).max(DAYS.length * MAX_PROGRAM_WORKOUTS_PER_DAY).optional(),
  why: z.string().trim().min(1).max(REASON_CHARS).refine((text) => !/[{}]/.test(text)).optional().catch(undefined),
})).max(SWIM_WEEKS.max);
export type SwimAllocation = z.infer<typeof swimAllocations>[number];
export type SwimChoice = { weekdays: number[]; weekdaysByWeek?: number[][]; allocationByWeek?: SwimAllocation[]; sessionMinutes: number; weeks: number; goal: "technique" | "endurance"; reasons: string[] };
export type SwimDraft = { choice: SwimChoice; claimed: ClaimedFacts };

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const clip = (value: string, max: number): string => (value.length > max ? value.slice(0, max).trimEnd() : value);
const textOf = (value: unknown, max: number): string | null => (typeof value === "string" && value.trim() !== "" ? clip(value.trim(), max) : null);

function strings(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string") ? (value as string[]) : null;
}

function claimedOf(value: unknown, errors: string[]): ClaimedFacts {
  if (value === undefined || value === null) return {};
  if (!isRow(value)) { errors.push("facts is not an object."); return {}; }
  const out: ClaimedFacts = {};
  const from = (fact: unknown): string | null => (isRow(fact) ? textOf(fact["from"], 300) : null);
  const metres = value["comfortableMetres"];
  if (metres !== undefined && metres !== null) {
    if (isRow(metres) && typeof metres["value"] === "number" && from(metres)) out.comfortableMetres = { value: metres["value"], from: from(metres)! };
    else errors.push("comfortableMetres is not a figure with the words it rests on.");
  }
  const list = (key: "strokes" | "equipment") => {
    const fact = value[key];
    if (fact === undefined || fact === null) return;
    const items = isRow(fact) ? strings(fact["value"]) : null;
    if (items && from(fact)) (out as Record<string, unknown>)[key] = { value: items, from: from(fact)! };
    else errors.push(`${key} is not a list with the words it rests on.`);
  };
  list("strokes");
  list("equipment");
  const experience = value["experience"];
  if (experience !== undefined && experience !== null) {
    if (isRow(experience) && typeof experience["value"] === "string" && from(experience)) out.experience = { value: experience["value"] as SwimExperience, from: from(experience)! };
    else errors.push("experience is not a level with the words it rests on.");
  }
  return out;
}

/**
 * The coach's answer as far as it is a plan or a question: an `ask` of one or two short questions, or the choice of days, length, weeks and goal with the facts it says the athlete told it. An answer that is not either is reported and not repaired;
 * whether the choice holds, and whether the facts are theirs, is for `checkSwimDraft`.
 */
export function parseSwimReply(reply: string): { ask: string[] } | { draft: SwimDraft } | { errors: string[] } {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) return { errors: ["The reply holds no plan."] };
  let raw: unknown;
  try { raw = JSON.parse(reply.slice(start, end + 1)); } catch { return { errors: ["The reply is not valid JSON."] }; }
  if (!isRow(raw)) return { errors: ["The reply is not an object."] };
  if (raw["ask"] !== undefined) {
    const asks = strings(raw["ask"]);
    if (!asks || asks.length < 1 || asks.length > MAX_ASK || asks.some((line) => line.trim() === "" || line.length > ASK_CHARS)) return { errors: [`ask is ${MAX_ASK} questions at most, each 1 to ${ASK_CHARS} characters.`] };
    return { ask: asks.map((line) => line.trim()) };
  }
  const errors: string[] = [];
  const dayList = (value: unknown): value is number[] => Array.isArray(value) && value.every((day) => typeof day === "number");
  const byWeek = raw["weekdaysByWeek"];
  if (byWeek !== undefined && (!Array.isArray(byWeek) || !byWeek.every(dayList))) return { errors: ["Give one list of weekdays per week."] };
  const allocation = swimAllocations.optional().safeParse(raw.allocationByWeek);
  if (!allocation.success) return { errors: ["Give each week's visit minutes and other sessions."] };
  const weekdays = byWeek ? [...new Set(byWeek.flat())] : dayList(raw["weekdays"]) ? raw["weekdays"] : null;
  if (!weekdays) errors.push("weekdays is not a list of numbers.");
  if (typeof raw["sessionMinutes"] !== "number") errors.push("sessionMinutes is not a number.");
  if (typeof raw["weeks"] !== "number") errors.push("weeks is not a number.");
  if (raw["goal"] !== "technique" && raw["goal"] !== "endurance") errors.push("goal is technique or endurance.");
  const said = raw["reasons"];
  const claimed = claimedOf(raw["facts"], errors);
  if (errors.length > 0 || !weekdays) return { errors };
  const reasons = (Array.isArray(said) ? said : [said]).flatMap((reason) => textOf(reason, REASON_CHARS) ?? []).slice(0, MAX_REASONS);
  return { draft: { choice: { weekdays, ...(byWeek ? { weekdaysByWeek: byWeek } : {}), ...(allocation.data && { allocationByWeek: allocation.data }), sessionMinutes: raw["sessionMinutes"] as number, weeks: raw["weeks"] as number, goal: raw["goal"] as "technique" | "endurance", reasons }, claimed } };
}

/* ─────────── what code holds the plan to ─────────── */

/** What each fact the swimming module needs is resting on, for the athlete to see: their own words, what the watch recorded, or what they have kept in their profile. */
export type SwimFactBasis = "stated" | "record" | "profile";
export type SwimSetupFact = { label: "Pool" | "Without stopping" | "Strokes" | "Equipment" | "Level"; value: string; basis: SwimFactBasis; from?: string };

/** What they told the coach, each fact only when their words say it: what is not said is unknown, and the plan is not made until they say it. */
export type SwimFacts = {
  poolM: number;
  strokes: { value: SwimStroke[]; basis: SwimFactBasis; from?: string } | null;
  equipment: { value: SwimEquipment[]; basis: SwimFactBasis; from?: string } | null;
  experience: { value: SwimExperience; basis: SwimFactBasis; from?: string } | null;
  comfortableMetres: { value: number; from?: string; basis?: SwimFactBasis } | null;
};

/** The facts a plan is made from: what they told the coach, where it is in their words. */
export function swimFactsOf(stated: StatedFacts, poolM: number): SwimFacts {
  return {
    poolM,
    strokes: stated.strokes ? { value: stated.strokes.value, basis: "stated", from: stated.strokes.from } : null,
    equipment: stated.equipment ? { value: stated.equipment.value, basis: "stated", from: stated.equipment.from } : null,
    experience: stated.experience ? { value: stated.experience.value, basis: "stated", from: stated.experience.from } : null,
    comfortableMetres: stated.comfortableMetres ?? null,
  };
}

/** What they gave their profile stands for what the plan is made from: a fact they kept there is the fact, and their words fill what it does not hold. */
export function withProfileFacts(facts: SwimFacts, profile: ProfileFacts): SwimFacts {
  return {
    poolM: facts.poolM,
    strokes: profile.strokes ? { value: profile.strokes.value, basis: "profile" } : facts.strokes,
    equipment: profile.equipment ? { value: profile.equipment.value, basis: "profile" } : facts.equipment,
    experience: profile.experience ? { value: profile.experience.value, basis: "profile" } : facts.experience,
    comfortableMetres: profile.comfortableMetres ? { value: profile.comfortableMetres.value, basis: "profile" } : facts.comfortableMetres,
  };
}


/** What is asked when the plan cannot be made without a fact the athlete has not said: the page draws these as one form, and the words are in `swim-questions.ts`. */
export { COMFORTABLE_QUESTION, EQUIPMENT_QUESTION, LEVEL_QUESTION, STROKES_QUESTION };

/** The facts the swimming module needs, once the athlete has said every one of them. */
export type CompleteSwimFacts = {
  poolM: number;
  strokes: NonNullable<SwimFacts["strokes"]>;
  equipment: NonNullable<SwimFacts["equipment"]>;
  experience: NonNullable<SwimFacts["experience"]>;
  comfortableMetres: NonNullable<SwimFacts["comfortableMetres"]>;
};

/** Every fact the athlete has said, or the questions for those they have not: how far they swim without stopping, their strokes, their equipment and their level. None has a default. */
export function completeSwimFacts(facts: SwimFacts): { facts: CompleteSwimFacts } | { ask: string[] } {
  const { strokes, equipment, experience, comfortableMetres } = facts;
  if (strokes && equipment && experience && comfortableMetres) return { facts: { poolM: facts.poolM, strokes, equipment, experience, comfortableMetres } };
  return { ask: [...(comfortableMetres ? [] : [COMFORTABLE_QUESTION]), ...(strokes ? [] : [STROKES_QUESTION]), ...(equipment ? [] : [EQUIPMENT_QUESTION]), ...(experience ? [] : [LEVEL_QUESTION])] };
}

/** What a checked plan says to the athlete beside its choice, as figures and dates the view words: none of it refuses the plan. */
export type SwimNotes = BlockNotes;

export type SwimCheck = { ok: true; choice: SwimChoice; facts: SwimFacts } | { ok: false; reasons: string[] };

export type SwimCheckInput = {
  maxWeeks: number;
  poolM: number;
  sessionLimits: readonly SessionLimit[];
  /** What the athlete said, each statement whole. */
  texts: readonly string[];
  /** What they wrote after the coach asked them how far they swim without stopping: a reply that is only a distance answers it. */
  answers?: readonly string[];
};

/**
 * Holds the coach's choice to what the swimming module can write and to what the athlete stated. Refused: days that are not a weekday of the module, repeated or none; a swim not a whole number of minutes from 10 to 240, or over the limit
 * they gave for swimming on a recurring day; more weeks than the season has, or than the coach writes at a time; a goal that is not one. The facts it says they told it stand only where their words say them (`verifiedFacts`); the rest are
 * unknown, which is for the request to ask (`completeSwimFacts`): none has a default. What the swims themselves meet is held and said by `checkSwimBlock`.
 */
export function checkSwimDraft(draft: SwimDraft, input: SwimCheckInput): SwimCheck {
  const { choice } = draft;
  const reasons: string[] = [];
  const byWeek = choice.weekdaysByWeek?.map(inWeekOrder);
  if (choice.allocationByWeek && (!byWeek || choice.allocationByWeek.length !== choice.weeks ||
    choice.allocationByWeek.some(({ visitMinutes }, index) => visitMinutes.length !== byWeek[index]?.length ||
      byWeek[index]?.some((day, i) => day !== choice.weekdaysByWeek?.[index]?.[i])))) {
    reasons.push("Match each week's visit minutes to its swim days in date order.");
  }
  const days = byWeek ? [...new Set(byWeek.flat())] : choice.weekdays;
  if (byWeek && (byWeek.length !== choice.weeks || byWeek.some((week) => new Set(week).size !== week.length))) reasons.push("Give each week's swim days once, including an empty list for a week off.");
  if (days.length < 1 || days.length > 7 || days.some((day) => !Number.isInteger(day) || day < 0 || day > 6) || new Set(days).size !== days.length) reasons.push("The swim days are each a weekday once, from 0 (Sunday) to 6.");
  if (!Number.isInteger(choice.sessionMinutes) || choice.sessionMinutes < SWIM_MINUTES.min || choice.sessionMinutes > SWIM_MINUTES.max) reasons.push(`A swim is a whole number of minutes from ${SWIM_MINUTES.min} to ${SWIM_MINUTES.max}.`);
  const most = Math.min(SWIM_WEEKS.max, input.maxWeeks);
  if (!Number.isInteger(choice.weeks) || choice.weeks < SWIM_WEEKS.min || choice.weeks > most) reasons.push(`The weeks are from ${SWIM_WEEKS.min} to ${most}.`);
  if (byWeek && byWeek.flat().length > MAX_BLOCK_SWIMS) reasons.push(`A block is at most ${MAX_BLOCK_SWIMS} swims.`);
  if (!byWeek && reasons.length === 0 && days.length * choice.weeks > MAX_BLOCK_SWIMS) reasons.push(`A block is at most ${MAX_BLOCK_SWIMS} swims: ${choice.weeks} weeks of ${days.length} days is more.`);
  // The usual duration isn't a promise about every visit. Check actual dated workouts in checkSwimBlock.
  if (!byWeek && reasons.length === 0) {
    for (const day of days) {
      const name = DAYS[(day + 6) % 7]!;
      const limit = limitOn(input.sessionLimits, "swim", name);
      if (limit !== null && choice.sessionMinutes > limit) reasons.push(`A swim of ${choice.sessionMinutes} min on ${name}, and the athlete can fit in ${limit}.`);
    }
  }
  if (reasons.length > 0) return { ok: false, reasons };

  const stated = verifiedFacts(draft.claimed, input.texts, input.poolM, input.answers ?? []);
  return { ok: true, choice: { ...choice, weekdays: [...days].sort((a, b) => a - b), ...(byWeek ? { weekdaysByWeek: byWeek } : {}) }, facts: swimFactsOf(stated, input.poolM) };
}

/* ─────────── what is asked of the swimming module ─────────── */

/** The fields of the swimming module's own setup form, each as the form gives it: a list for a field that can be given more than once. */
export type SwimForm = Record<string, string | string[]>;

const FORM_EXPERIENCE: Record<SwimExperience, string> = { beginner: "beginner", returning: "returning", regular: "regular", trained: "trained" };

/** The pool as the module's form names it: the two it offers by name, and any other length in metres as its own. */
function poolFields(metres: number): SwimForm {
  if (metres === 25) return { pool: "25m" };
  if (metres === 50) return { pool: "50m" };
  return { pool: "custom", poolLength: String(metres), poolUnit: "m" };
}

/**
 * What the swimming module's own preview and save of a plan it is given as a course are given: the athlete's setup as its own form has it, the days the coach chose, and the swims the coach wrote, as the module reads them. There is no
 * benchmark and a swim has no time budget: the module keeps the swims as written. Its own parser holds the setup to its bounds.
 */
export function swimFormOf(choice: SwimChoice, facts: CompleteSwimFacts, start: string, course: SwimCourse, replacePlanId?: string): SwimForm {
  return {
    ...poolFields(facts.poolM),
    goal: choice.goal, experience: FORM_EXPERIENCE[facts.experience.value],
    weekdays: choice.weekdays.map(String), startDate: start, weeks: String(course.weeks.length),
    strokes: [...facts.strokes.value], equipment: [...facts.equipment.value],
    comfortableDistance: String(facts.comfortableMetres.value),
    courseFile: JSON.stringify(course), poolChoices: "[]",
    // A plan that is over and was never finished is the athlete's one active plan: the new one replaces it as the module's own replacing does, which marks the old plan finished.
    ...(replacePlanId ? { replacePlanId } : {}),
  };
}

/** The same form as the module reads it, for a request. */
export function formDataOf(form: SwimForm, extra: Record<string, string> = {}): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(form)) for (const one of Array.isArray(value) ? value : [value]) data.append(key, one);
  for (const [key, value] of Object.entries(extra)) data.set(key, value);
  return data;
}

/** The setup the card says, one line to a fact with what it rests on. */
export function setupFactsOf(facts: CompleteSwimFacts, label: (metres: number) => string, poolBasis: SwimFactBasis = "record"): SwimSetupFact[] {
  const strokeLabel = (stroke: SwimStroke) => stroke.charAt(0).toUpperCase() + stroke.slice(1);
  const equipmentLabel = (item: SwimEquipment) => (item === "pull_buoy" ? "Pull buoy" : item.charAt(0).toUpperCase() + item.slice(1));
  return [
    { label: "Pool", value: label(facts.poolM), basis: poolBasis },
    { label: "Without stopping", value: `${facts.comfortableMetres.value} m`, basis: facts.comfortableMetres.basis ?? "stated", ...(facts.comfortableMetres.from ? { from: facts.comfortableMetres.from } : {}) },
    { label: "Strokes", value: facts.strokes.value.map(strokeLabel).join(", "), basis: facts.strokes.basis, ...(facts.strokes.from ? { from: facts.strokes.from } : {}) },
    { label: "Equipment", value: facts.equipment.value.length > 0 ? facts.equipment.value.map(equipmentLabel).join(", ") : "None", basis: facts.equipment.basis, ...(facts.equipment.from ? { from: facts.equipment.from } : {}) },
    { label: "Level", value: facts.experience.value === "regular" ? "Regular swimmer" : facts.experience.value.charAt(0).toUpperCase() + facts.experience.value.slice(1), basis: facts.experience.basis, ...(facts.experience.from ? { from: facts.experience.from } : {}) },
  ];
}

/* ─────────── what the module's preview is kept as ─────────── */

/** A swim of the plan as it is kept for the card: its day, what it is, how far, one line to a section of it, and about how long it takes at the athlete's recent pace when their record says it, and how hard its main set is. */
export type StoredSwim = { date: string; title: string; total: string; lines: string[]; minutes?: number; elapsedBasis?: NonNullable<SwimCourseWorkout["elapsed"]>["basis"]; intensity?: Intensity; metres?: number };
export type StoredSwimPreview = { course: string; weeks: { startDate: string; swims: StoredSwim[] }[]; sameDay: { date: string; title: string }[] };

type PreviewStep = { section: string; title: string; detail: string; effort: string; rest: string; guidance?: string };
type PreviewLike = {
  course: string;
  weeks: { startDate: string; workouts: { date: string; title: string; total: string; steps: PreviewStep[]; elapsed?: SwimCourseWorkout["elapsed"] }[] }[];
  overlaps: readonly { date: string; title: string }[];
};

const STEP_CHARS = 100;
const EQUIPMENT_LABELS: ReadonlySet<string> = new Set(["Kickboard", "Pull buoy", "Fins", "Paddles", "Snorkel"]);
/** The most a drill's name is, to be said in a line: a longer one is an instruction, and is in the swim itself. */
const DRILL_CHARS = 40;
const cut = (line: string): string => (line.length > STEP_CHARS ? `${line.slice(0, STEP_CHARS - 1).trimEnd()}…` : line);

/** What a step is swum with: its stroke, then the equipment, from the module's detail of it, which also holds the coach's word for the swimmer that is not said in a line. */
function swumWith(detail: string): string {
  const [stroke, ...rest] = detail.split(" · ");
  return [stroke, ...rest.filter((part) => EQUIPMENT_LABELS.has(part))].filter(Boolean).join(", ").toLowerCase();
}

/** A swim's steps as one line to a section, in the swimming module's own words and distances: each with its stroke, what it is swum with and the drill the coach named, and in the main set its effort and rest. */
export function previewLinesOf(steps: readonly PreviewStep[]): string[] {
  const order: string[] = [];
  const bySection = new Map<string, PreviewStep[]>();
  for (const step of steps) {
    const name = step.section.replace(/ · Round \d+\/\d+$/, "");
    if (!bySection.has(name)) { bySection.set(name, []); order.push(name); }
    bySection.get(name)!.push(step);
  }
  return order.map((name) => {
    const items = bySection.get(name)!;
    const main = /^main/i.test(name);
    const body = items.map((step) => {
      const drill = step.guidance && step.guidance.length <= DRILL_CHARS ? step.guidance.replace(/[.\s]+$/, "").toLowerCase() : null;
      const rest = /^rest not specified$/i.test(step.rest) || !step.title.includes("×") ? null : step.rest.toLowerCase();
      return [`${step.title} ${swumWith(step.detail)}`.trim(), ...(main ? [step.effort.toLowerCase(), rest] : []), drill].filter(Boolean).join(", ");
    }).join("; ");
    return cut(`${name}: ${body}`);
  });
}

/** What the module calls a swim of a course: "Week 2 B · Longer repeats". The week is the card's own heading, and the swim is its title. */
const COURSE_LABEL = /^Week \d+ [A-G] · /;

/** The swims of a preview as they are kept; `minutes` is about how long each takes, by its date, where it is known. */
export function storedPreviewOf(preview: PreviewLike, minutes: ReadonlyMap<string, number | null> = new Map(), source?: SwimCourse): StoredSwimPreview {
  return {
    course: preview.course,
    weeks: preview.weeks.map((week, w) => ({
      startDate: week.startDate,
      swims: week.workouts.map((swim, i) => {
        const elapsed = swim.elapsed ?? source?.weeks[w]?.workouts[i]?.elapsed;
        const about = elapsed?.minutes ?? minutes.get(swim.date);
        const metres = metresOfTotal(swim.total);
        const efforts = source?.weeks[w]?.workouts[i]?.sections.filter((section) => section.kind === "main")
          .flatMap((section) => section.items.map((item) => item.effort)) ?? swim.steps.filter((step) => /^main/i.test(step.section)).map((step) => step.effort);
        return { date: swim.date, title: swim.title.replace(COURSE_LABEL, ""), total: swim.total, lines: previewLinesOf(swim.steps),
          intensity: intensityOfEfforts(efforts), ...(typeof about === "number" ? { minutes: about } : {}),
          ...(elapsed && { elapsedBasis: elapsed.basis }), ...(metres ? { metres } : {}) };
      }),
    })),
    sameDay: preview.overlaps.map((entry) => ({ date: entry.date, title: entry.title })),
  };
}

/** Legacy estimates were not part of a course. Bind new reviewed estimates, including their basis, to the preview. */
export const previewDigestOf = (preview: StoredSwimPreview): string =>
  createHash("sha256").update(JSON.stringify(
    { ...preview, weeks: preview.weeks.map((week) => ({ ...week, swims: week.swims.map((swim) => ({ date: swim.date, title: swim.title, total: swim.total, lines: swim.lines,
      ...(swim.elapsedBasis && { minutes: swim.minutes, elapsedBasis: swim.elapsedBasis }) })) })) },
    (_key, value: unknown) => {
      if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
    },
  )).digest("hex");

/** The metres of the first swim of a preview, read from its total: "1325 m" is 1325. Null when it is not in metres or yards. */
export function metresOfTotal(total: string): number | null {
  const match = /^([\d.,]+)\s*(m|yd)$/.exec(total.trim());
  if (!match) return null;
  const amount = Number(match[1]!.replace(",", ""));
  return Number.isFinite(amount) ? Math.round(match[2] === "yd" ? amount * 0.9144 : amount) : null;
}

/** The swims of a plan against the athlete's own: a swim well under their median is said, with both figures. */
export function smallerThanRecent(preview: StoredSwimPreview, recentMedianMetres: number | null): { plannedMetres: number; recentMetres: number } | null {
  if (recentMedianMetres === null || recentMedianMetres <= 0) return null;
  const totals = preview.weeks.flatMap((week) => week.swims.map((swim) => metresOfTotal(swim.total))).filter((value): value is number => value !== null);
  if (totals.length === 0) return null;
  const sorted = [...totals].sort((a, b) => a - b);
  const planned = sorted[Math.floor(sorted.length / 2)]!;
  return planned < recentMedianMetres * SMALLER_SHARE ? { plannedMetres: planned, recentMetres: recentMedianMetres } : null;
}
