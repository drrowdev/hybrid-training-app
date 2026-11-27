import { addDaysToYmd, daysBetweenYmd } from "../dates";
import type { Revision } from "./accepted-roadmap";
import type { Conversation } from "./conversation";
import { runScheduleFromIntake, runSourceFromIntake } from "./intake";
import type { LayoutVsLived, ProgramDays, UsualDays } from "./layout-lived";
import { limitOn, sessionLimitsFromIntake, unavailableFromIntake, unavailableOn, type SessionLimit, type Unavailable } from "./limits";
import type { SpecialistBrief } from "./outbound";
import { auditPlan } from "./plan-audit";
import { DAYS, type CoachPlan, type Day, type Intensity, type Modality, type PlanSession } from "./plan-eval";
import { PROGRAM_PROMPT, type ProgramFacts } from "./program-facts";
import { MODALITIES } from "./progression-eval";
import { RIDE_LONG_MAX_MINUTES } from "./progression-skeleton";
import { RISE_WARN_NOTE } from "./rise";
import type { Trigger } from "./triggers";

/**
 * The coach's layout of the coming week: which sessions, on which day, how long and how hard. It is a proposal the athlete accepts or declines and, accepted, the coach's own record of the week,
 * which the next layout and the next note read against what the athlete did. It writes nothing to the athlete's programs or to what Today shows.
 */
export type LayoutSession = {
  modality: Modality;
  title: string;
  minutes: number;
  intensity: Intensity;
  note?: string;
  /** Someone else sets this session, as the athlete's runs can be: the layout places it on its day and does not write it. */
  held?: true;
};
export type WeekLayout = { weekStart: string; days: Record<Day, LayoutSession[]>; reasons: string[] };
/** A layout as it is kept, with what has become of it: the readers of a week's layout take it from a list of these. */
export type KeptLayout = { status: string; weekStart: string; layout: WeekLayout };

/** What a session may be, in minutes, and how many a day may hold: the bounds of a layout that can be read at all, and not of what is wise. A session can be as long as the app lets a long ride be. */
export const MIN_SESSION_MINUTES = 5;
export const MAX_SESSION_MINUTES = RIDE_LONG_MAX_MINUTES;
export const MAX_SESSIONS_PER_DAY = 6;
/** Over these a session, or the sessions of a day, are warned of and not refused: conventions with no source. */
export const LONG_SESSION_MINUTES = 240;
export const BUSY_DAY_SESSIONS = 3;
/** The reasons a layout keeps, and how much of each: the model is asked for three short sentences, and the athlete is shown what is kept. */
export const MAX_REASONS_KEPT = 3;
export const MAX_REASON_CHARS = 500;
const TITLE_CHARS = 80;
const NOTE_CHARS = 200;
/** A figure over a modality's, or over the week's, that is a warning and not a refusal: conventions with no source. */
const MODALITY_SLACK = 0.15;
const MODALITY_SLACK_MINUTES = 15;
const WEEK_SLACK = 0.1;

const INTENSITIES: readonly string[] = ["easy", "moderate", "hard"];
const MODALITY_KEYS: readonly string[] = MODALITIES;
const LABEL: Record<Modality, string> = { strength: "Strength", run: "Running", hyrox: "HYROX", swim: "Swimming", mobility: "Mobility", bike: "Riding" };

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const clip = (value: string, max: number): string => (value.length > max ? value.slice(0, max).trimEnd() : value);
const textOf = (value: unknown, max: number): string | null => (typeof value === "string" && value.trim() !== "" ? clip(value.trim(), max) : null);

/* ─────────── what the coach is asked ─────────── */

export const WEEK_LAYOUT_SYSTEM = [
  "You are the athlete's coach, laying out their coming week day by day: which sessions, on which day, how long and how hard. You do not change the plan or write to the athlete's programs: what you lay out is a proposal, and the athlete accepts or declines it. Reply with one JSON object and nothing else.",
  "What you know is in the payload. brief.training.week.plan is the week's minutes by modality and its kind, as the application has worked them out from the season: it is a target for the week and not a verdict on what the athlete can do. days are the seven days with their dates; a day marked over has gone by and takes no session, and firstDay is the first that can. cannot is what they said they cannot train, by day: any is every kind of training. sessionLimits are the longest a session of a kind may be, on the days named or on every day when none are. statedWeeklyMinutes, when present, is the time they said they have in a week. held is what is in every week because someone else sets it. events are their coming events with the days to each; inWeek marks one that falls in this week. Memory and context hold what they told you, and the limitations in the payload are movements none of your sessions may ask for.",
  "brief.training.week.runs, when present, says someone else programs the athlete's runs: do not write a run of your own. Put each of those runs on a day in runs.days as a session with held: true, at the minutes and kind given; when its day is not given, leave it out and say so in reasons. held: true is honoured only for such a run, or for a kind that has minutes in held; on any other session it is left off.",
  `brief.training.week.${PROGRAM_PROMPT} programDays, when present, is by program the weekdays its week has sessions on, as the app holds it. The layout is your record of the week and writes nothing to those programs: when you put a session on a day other than where a program has it, say so in reasons.`,
  "brief.garmin.usualDays, when present, is measured from their record: for each weekday, in how many of the latest complete weeks they trained and the sessions of each kind. It says what they have done, and is not a rule for this week. brief.training.week.soFar, when present, is what their record shows they did on the days of this week that have gone by. brief.training.week.lastWeek, when present, is the layout you proposed for last week and they accepted, with what their record shows they did, by day and by kind in minutes: what they did differently is what happened, and is not to be blamed or made up. brief.training.week.conversation, when present, is what has been said since your last notes; what they wrote is theirs and dated, and a later statement overrides an earlier one on the same matter.",
  "You decide which sessions go on which days, their titles, their order, how long and how hard each is, and how hard days and easy days are spaced. Lay the week out to the minutes in plan by modality, or say in reasons where you do not and why. No code gives the week a shape: code refuses only what they stated, which is a session on a day or of a kind they cannot train, one longer than a session limit, one before firstDay and a run when someone else sets their runs, and what cannot be read, which is minutes that are not a whole number from 5 to 480, more than six sessions in a day, and a week with no session and no reason. It warns, and says it has no source, when a modality or the week is far from the plan's minutes, on hard sessions on consecutive days, on a session of more than 240 minutes and on more than three sessions in a day.",
  'Reply {"days": {"Mon": [session], "Tue": [session], "Wed": [session], "Thu": [session], "Fri": [session], "Sat": [session], "Sun": [session]}, "reasons": string[]}. Every day is a key, and a day with no session is []. A session is {"modality": "strength" | "run" | "hyrox" | "swim" | "mobility" | "bike", "title": string, "minutes": integer, "intensity": "easy" | "moderate" | "hard", "note": string (optional), "held": true (only for a session someone else sets, as described above)}. "title" says what the session is in a few words; "note" is one short line about it, only when it needs one. "reasons" are at most three short sentences the athlete reads, saying why the week is laid out as it is, in plain words in the second person; leave it [] when the week needs no explaining, and give one when the week is empty. A reason is a statement about the layout of this week: it asks the athlete nothing and tells them nothing to do. Every figure or claim in them says what it rests on: what they told you, their record, a sum of those, or an assumption, and what it depends on. Never say what they can or cannot do at an event. Nothing about sleep, heart rate variability, resting heart rate or stress is in what you were given: do not say how they feel or recover, which is theirs to say. No encouragement for its own sake, and no number that is not in the payload or a sum of numbers that are. Say nothing in reasons about how the layout is made or kept.',
].join("\n");

export const WEEK_LAYOUT_TASK = "Lay out the athlete's coming week, as the system instructions describe.";

/** What the layout is told of how the athlete's runs are set, when someone else sets them: who, and the days and kinds the athlete said or their record shows. */
export type ExternalRuns = { source?: string; days: readonly Day[]; stated: readonly { day: Day; kind: string | null }[] };

export type LayoutBriefInput = {
  /** The plan as it stands: its first week is the week laid out. */
  head: Revision;
  weekStart: string;
  /** The athlete's own day. */
  today: string;
  unavailable: readonly Unavailable[];
  sessionLimits: readonly SessionLimit[];
  /** The time a week the athlete said they have, when they said it. */
  statedWeeklyMinutes?: number;
  externalRuns?: ExternalRuns | null;
  program?: readonly ProgramFacts[];
  programDays?: readonly ProgramDays[];
  /** Their usual days from their record: watch data, so it goes with the Garmin consent. */
  usualDays?: UsualDays | null;
  /** What they did on the days of the week that have gone by, when the week has begun. */
  soFar?: readonly { day: Day; date: string; did: Partial<Record<Modality, number>> }[];
  /** The layout they accepted for last week against what they did. */
  lastWeek?: LayoutVsLived | null;
  conversation?: Conversation | null;
};

const minutesOf = (minutes: Partial<Record<Modality, number>>) => Object.fromEntries(MODALITIES.filter((key) => (minutes[key] ?? 0) > 0).map((key) => [key, minutes[key]!]));

/** What the athlete cannot train in the week, by day: `any` for every kind, else the kinds. */
function cannotIn(unavailable: readonly Unavailable[], weekStart: string): Record<string, "any" | Modality[]> {
  const out: Record<string, "any" | Modality[]> = {};
  DAYS.forEach((day, index) => {
    const date = addDaysToYmd(weekStart, index);
    const blocked = MODALITIES.filter((modality) => unavailableOn(unavailable, modality, date));
    if (blocked.length === MODALITIES.length) out[day] = "any";
    else if (blocked.length > 0) out[day] = [...blocked];
  });
  return out;
}

export function weekLayoutBrief(input: LayoutBriefInput): SpecialistBrief {
  const { head, weekStart, today } = input;
  const week = head.skeleton.weeks.find((entry) => entry.weekStart === weekStart);
  const end = addDaysToYmd(weekStart, 6);
  const days = DAYS.map((day, index) => {
    const date = addDaysToYmd(weekStart, index);
    return { day, date, ...(date < today ? { over: true } : {}) };
  });
  const firstDay = days.find((entry) => !("over" in entry))?.day ?? null;
  const cannot = cannotIn(input.unavailable, weekStart);
  const held = head.facts.held && Object.values(head.facts.held).some((minutes) => (minutes ?? 0) > 0) ? minutesOf(head.facts.held) : null;
  const events = head.facts.events.filter((event) => event.date >= weekStart).slice(0, 3).map((event) => ({
    ...(event.name !== undefined ? { name: event.name } : {}), date: event.date, kind: event.kind, priority: event.priority, daysAway: daysBetweenYmd(today, event.date), ...(event.date <= end ? { inWeek: true } : {}),
  }));
  const runs = input.externalRuns;
  return {
    kind: "week-layout",
    training: {
      week: {
        today, weekStart, firstDay, days,
        ...(week ? { plan: { kind: week.kind, minutes: minutesOf(week.minutes), total: week.total, ...(week.race ? { event: true } : {}) } } : {}),
        ...(Object.keys(cannot).length > 0 ? { cannot } : {}),
        ...(input.sessionLimits.length > 0 ? { sessionLimits: input.sessionLimits.map((limit) => ({ modality: limit.modality, maxMinutes: limit.maxMinutes, ...(limit.days ? { days: limit.days } : {}) })) } : {}),
        ...(input.statedWeeklyMinutes !== undefined ? { statedWeeklyMinutes: input.statedWeeklyMinutes } : {}),
        ...(held ? { held } : {}),
        ...(runs ? { runs: { setElsewhere: true, ...(runs.source ? { by: runs.source } : {}), days: runs.days, ...(runs.stated.some((run) => run.kind) ? { kinds: Object.fromEntries(runs.stated.filter((run) => run.kind).map((run) => [run.day, run.kind])) } : {}) } } : {}),
        events,
        ...(input.program && input.program.length > 0 ? { program: input.program } : {}),
        ...(input.programDays && input.programDays.some((entry) => Object.keys(entry.days).length > 0) ? { programDays: input.programDays } : {}),
        ...(input.soFar && input.soFar.length > 0 ? { soFar: input.soFar } : {}),
        ...(input.lastWeek ? { lastWeek: input.lastWeek } : {}),
        ...(input.conversation ? { conversation: input.conversation } : {}),
      },
    },
    ...(input.usualDays ? { garmin: { usualDays: input.usualDays } } : {}),
  };
}

/* ─────────── what the coach answered ─────────── */

/** A session as the coach wrote it, before its kind, length and hardness are checked: what is refused is named, and so it has to be kept to be named. */
export type DraftSession = { modality: unknown; title: string; minutes: unknown; intensity: unknown; note?: string; held?: true };
export type DraftLayout = { days: Record<string, DraftSession[]>; reasons: string[] };

/**
 * The coach's answer as far as it is a layout at all: a `days` object of lists of sessions each with a title, and a list of reasons. Keys it was not asked for are ignored. An answer that is not that is
 * reported and not repaired; what the sessions are, and whether they hold, is for `checkLayout`.
 */
export function parseWeekLayout(reply: string): { draft: DraftLayout } | { errors: string[] } {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) return { errors: ["The reply holds no layout."] };
  let raw: unknown;
  try { raw = JSON.parse(reply.slice(start, end + 1)); } catch { return { errors: ["The reply is not valid JSON."] }; }
  if (!isRow(raw)) return { errors: ["The reply is not an object."] };
  if (!isRow(raw["days"])) return { errors: ["The layout has no days."] };
  const errors: string[] = [];
  const days: DraftLayout["days"] = {};
  for (const [name, sessions] of Object.entries(raw["days"])) {
    if (sessions === null || sessions === undefined) continue;
    if (!Array.isArray(sessions)) { errors.push(`${clip(name, 12)} is not a list of sessions.`); continue; }
    days[name] = sessions.flatMap((entry, index): DraftSession[] => {
      const title = isRow(entry) ? textOf(entry["title"], TITLE_CHARS) : null;
      if (!isRow(entry) || !title) { errors.push(`${clip(name, 12)} session ${index + 1} has no title.`); return []; }
      const note = textOf(entry["note"], NOTE_CHARS);
      return [{ modality: entry["modality"], title, minutes: entry["minutes"], intensity: entry["intensity"], ...(note ? { note } : {}), ...(entry["held"] === true ? { held: true as const } : {}) }];
    });
  }
  const said = raw["reasons"];
  if (said !== undefined && said !== null && (!Array.isArray(said) || !said.every((reason) => typeof reason === "string"))) errors.push("The reasons are not a list of sentences.");
  if (errors.length > 0) return { errors };
  const reasons = (Array.isArray(said) ? (said as string[]) : []).flatMap((reason) => textOf(reason, MAX_REASON_CHARS) ?? []).slice(0, MAX_REASONS_KEPT);
  return { draft: { days, reasons } };
}

/** A layout as it is kept, read back, or null when what is kept is not one: a damaged row is left out and never drawn. */
export function layoutOf(value: unknown): WeekLayout | null {
  if (!isRow(value) || typeof value["weekStart"] !== "string" || !YMD.test(value["weekStart"]) || !isRow(value["days"]) || !Array.isArray(value["reasons"])) return null;
  const days = {} as Record<Day, LayoutSession[]>;
  for (const day of DAYS) {
    const sessions = value["days"][day] ?? [];
    if (!Array.isArray(sessions)) return null;
    const read: LayoutSession[] = [];
    for (const entry of sessions) {
      const title = isRow(entry) ? textOf(entry["title"], TITLE_CHARS) : null;
      if (!isRow(entry) || !title || !MODALITY_KEYS.includes(entry["modality"] as string) || !INTENSITIES.includes(entry["intensity"] as string)) return null;
      const minutes = entry["minutes"];
      if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < MIN_SESSION_MINUTES || minutes > MAX_SESSION_MINUTES) return null;
      const note = textOf(entry["note"], NOTE_CHARS);
      read.push({ modality: entry["modality"] as Modality, title, minutes, intensity: entry["intensity"] as Intensity, ...(note ? { note } : {}), ...(entry["held"] === true ? { held: true as const } : {}) });
    }
    days[day] = read;
  }
  const reasons = value["reasons"].flatMap((reason) => textOf(reason, MAX_REASON_CHARS) ?? []).slice(0, MAX_REASONS_KEPT);
  return { weekStart: value["weekStart"], days, reasons };
}

/* ─────────── what code holds the layout to ─────────── */

/** A layout is made for the plan as it stands and the week it starts with: it holds only while the plan's first week is still this one, on this revision. */
export const weekBasisOf = (head: { id: string; facts: { start: string } }): string => `${head.id}:${head.facts.start}`;

/** What the athlete stated, and the plan's week for the conventions to read the layout against. */
export type LayoutFacts = {
  weekStart: string;
  /** The athlete's own day: a session before it is refused. Absent when the layout is only held to what they stated. */
  today?: string;
  unavailable: readonly Unavailable[];
  sessionLimits: readonly SessionLimit[];
  /** Someone else sets the athlete's runs: a run the layout writes is refused, and one it places as held, on a day of theirs, is not. */
  externalRuns: boolean;
  /** The days those runs are on, from what the athlete said or their record shows; absent when the day is not checked. */
  runDays?: readonly Day[];
  /** What is in every week because someone else sets it, by kind: a session of a kind with minutes here may be placed as held. Absent when nothing is. */
  held?: Partial<Record<Modality, number>>;
  /** The plan week's minutes by modality, which the layout is read against for the warnings; none are given when it is not known. */
  planned?: Partial<Record<Modality, number>>;
  /** Movements and kinds of work the athlete said they cannot do, in their own words: a session that seems to ask for one is warned of. */
  avoid?: readonly (Trigger & { from?: string; until?: string })[];
  /** The time a week the athlete said they have: a layout well over it is warned of. */
  statedWeeklyMinutes?: number;
};

export type LayoutCheck = { ok: true; layout: WeekLayout; warnings: string[] } | { ok: false; reasons: string[] };

const CONVENTION = `(${RISE_WARN_NOTE})`;
const calendarOnly = (detail: string): string =>
  detail.replace(/\bWeek \d{4}-\d{2}-\d{2}/, "The week").replace(/\d{4}-\d{2}-\d{2} (Mon|Tue|Wed|Thu|Fri|Sat|Sun)/g, "$1").replace(/\.$/, "");

/** Whether a session of a kind on a day is one someone else sets: a run when they set the athlete's runs and the day is one of theirs, any other kind when something of it is held in every week. */
function heldOn(facts: Pick<LayoutFacts, "externalRuns" | "runDays" | "held">, kind: Modality, day: Day): boolean {
  if (kind === "run") return facts.externalRuns && (facts.runDays === undefined || facts.runDays.includes(day));
  return (facts.held?.[kind] ?? 0) > 0;
}

/** Whether the athlete's words for something they cannot do are in a text, and not as a thing to leave out ("no squats"). */
const NEGATED = /\b(no|not|never|avoid|without|omit|skip|don't|do not)\b[^.;:]{0,30}$/i;
function mentions(text: string, trigger: Trigger): boolean {
  const lower = text.toLowerCase();
  const terms = [trigger.label, ...(trigger.patterns ?? []), ...(trigger.slugs ?? []).map((slug) => slug.replace(/[-_]/g, " "))].map((term) => term.trim().toLowerCase()).filter((term) => term.length >= 3);
  return terms.some((term) => {
    for (let at = lower.indexOf(term); at >= 0; at = lower.indexOf(term, at + 1)) if (!NEGATED.test(text.slice(0, at))) return true;
    return false;
  });
}

/**
 * The conventions a layout is read against, as warnings and never refusals. Those with no source say so and say both figures: a modality far from the plan week's minutes (by more than 15% of the plan's or 15 minutes,
 * whichever is more), a week more than 10% over the plan's, a session of more than 240 minutes, more than three sessions in a day, and the planner's own checks of one week's spacing, which are kept to the ones that need
 * nothing the layout does not hold: hard sessions on consecutive days, two that are not easy in one day, more than two hard in the week, and no rest day. The runs someone else sets are in the plan's minutes and not the
 * layout's, so they are left out of both. Two warnings are of what the athlete said, and say so: a session that seems to ask for something they said they cannot do, which is a match of their words and may be wrong, and
 * a week of the athlete's own time (not what someone else sets) more than 10% over the time they said they have.
 */
export function layoutWarnings(layout: WeekLayout, facts: Pick<LayoutFacts, "planned" | "externalRuns" | "avoid" | "statedWeeklyMinutes">): string[] {
  const out: string[] = [];
  const { planned, externalRuns } = facts;
  const counted = MODALITIES.filter((modality) => !(externalRuns && modality === "run"));
  if (planned) {
    const laid: Partial<Record<Modality, number>> = {};
    for (const day of DAYS) for (const session of layout.days[day]) laid[session.modality] = (laid[session.modality] ?? 0) + session.minutes;
    for (const modality of counted) {
      const plan = planned[modality] ?? 0;
      const had = laid[modality] ?? 0;
      if (Math.abs(had - plan) > Math.max(plan * MODALITY_SLACK, MODALITY_SLACK_MINUTES)) out.push(`${LABEL[modality]} is ${had} min in the layout against ${plan} in the plan week ${CONVENTION}.`);
    }
    const planTotal = counted.reduce((sum, modality) => sum + (planned[modality] ?? 0), 0);
    const laidTotal = counted.reduce((sum, modality) => sum + (laid[modality] ?? 0), 0);
    if (laidTotal > planTotal * (1 + WEEK_SLACK)) out.push(`The layout comes to ${laidTotal} min against ${planTotal} in the plan week ${CONVENTION}.`);
  }
  if (facts.statedWeeklyMinutes !== undefined) {
    const own = DAYS.reduce((sum, day) => sum + layout.days[day].reduce((inDay, session) => inDay + (session.held ? 0 : session.minutes), 0), 0);
    if (own > facts.statedWeeklyMinutes * (1 + WEEK_SLACK)) out.push(`The layout comes to ${own} min of the athlete's own time, and they said they have ${facts.statedWeeklyMinutes} in a week.`);
  }
  DAYS.forEach((day, index) => {
    const sessions = layout.days[day];
    if (sessions.length > BUSY_DAY_SESSIONS) out.push(`${day} has ${sessions.length} sessions, over ${BUSY_DAY_SESSIONS} ${CONVENTION}.`);
    for (const session of sessions) {
      if (session.minutes > LONG_SESSION_MINUTES) out.push(`${day}: a ${session.modality} session of ${session.minutes} min, over ${LONG_SESSION_MINUTES} ${CONVENTION}.`);
      const date = addDaysToYmd(layout.weekStart, index);
      for (const trigger of facts.avoid ?? []) {
        if ((trigger.from !== undefined && trigger.from > date) || (trigger.until !== undefined && trigger.until < date)) continue;
        if (mentions(session.title, trigger) || (session.note !== undefined && mentions(session.note, trigger))) out.push(`${day}: "${session.title}" may ask for ${trigger.label}, which the athlete said they cannot do.`);
      }
    }
  });
  const spacing = new Set(["hard_back_to_back", "heavy_double", "many_hard_sessions", "no_rest_day"]);
  const week: CoachPlan = {
    goalAssessment: "", assumptions: [], questions: [], phases: [], lifestyle: [], monitoring: [],
    detailedWeeks: [{ weekStart: layout.weekStart, days: Object.fromEntries(DAYS.map((day) => [day, layout.days[day].map((session): PlanSession => ({ modality: session.modality, title: session.title, minutes: session.minutes, intensity: session.intensity }))])) }],
  };
  // Only the checks of the week's own spacing are asked for: no limit on days or sessions, no races, and nothing of a baseline or a program is assumed.
  const findings = auditPlan(week, {
    planStart: layout.weekStart, races: [], baselineWeekMinutes: null, maxTrainingDays: 7, maxSessionsPerDay: MAX_SESSIONS_PER_DAY, minRunsPerWeek: 0, minSwimsPerWeek: 0, restricted: [], held: [], mustKeep: null, evidence: [],
  });
  for (const finding of findings) if (finding.scope === "micro" && spacing.has(finding.code)) out.push(`${calendarOnly(finding.detail)} ${CONVENTION}.`);
  return out;
}

/**
 * Holds the coach's layout to what the athlete stated and to what can be read at all, and warns, with a note that it has no source, where it is far from the plan's week or its spacing breaks a convention. Refused:
 * a day, kind or hardness that does not exist; minutes that are not a whole number from 5 to 480; more than six sessions in a day; a session before the athlete's own day; one on a day or of a kind they said they cannot
 * train; one longer than a limit they gave; a run written when someone else sets their runs; and a layout with no session and no reason, which is all that is left of an answer that says nothing. A session is held only
 * where something is held (`heldOn`); the flag is left off anywhere else. An athlete's own statement is not overruled; a convention is only said to be one (DC-K4).
 */
export function checkLayout(draft: DraftLayout, facts: LayoutFacts): LayoutCheck {
  const reasons: string[] = [];
  const days = {} as Record<Day, LayoutSession[]>;
  for (const day of DAYS) days[day] = [];
  for (const [name, sessions] of Object.entries(draft.days)) {
    const index = DAYS.indexOf(name as Day);
    if (index < 0) {
      if (sessions.length > 0) reasons.push(`"${clip(name, 12)}" is not a day of the week.`);
      continue;
    }
    const day = DAYS[index]!;
    const date = addDaysToYmd(facts.weekStart, index);
    if (sessions.length > MAX_SESSIONS_PER_DAY) reasons.push(`${day} has ${sessions.length} sessions, at most ${MAX_SESSIONS_PER_DAY}.`);
    if (sessions.length > 0 && facts.today !== undefined && date < facts.today) reasons.push(`${day} is before today.`);
    const built: LayoutSession[] = [];
    sessions.forEach((session, position) => {
      const where = `${day} session ${position + 1}`;
      const modality = session.modality;
      const intensity = session.intensity;
      const minutes = session.minutes;
      const kindOk = typeof modality === "string" && MODALITY_KEYS.includes(modality);
      if (!kindOk) reasons.push(`${where}: "${clip(String(modality), 12)}" is not a kind of training.`);
      const intensityOk = typeof intensity === "string" && INTENSITIES.includes(intensity);
      if (!intensityOk) reasons.push(`${where}: "${clip(String(intensity), 12)}" is not an intensity.`);
      const minutesOk = typeof minutes === "number" && Number.isInteger(minutes) && minutes >= MIN_SESSION_MINUTES && minutes <= MAX_SESSION_MINUTES;
      if (!minutesOk) reasons.push(`${where}: minutes are not a whole number from ${MIN_SESSION_MINUTES} to ${MAX_SESSION_MINUTES}.`);
      if (!kindOk) return;
      const kind = modality as Modality;
      const held = session.held === true && heldOn(facts, kind, day);
      if (unavailableOn(facts.unavailable, kind, date)) reasons.push(`${where}: a ${kind} session on a day the athlete said they cannot do it.`);
      const limit = limitOn(facts.sessionLimits, kind, day);
      if (limit !== null && minutesOk && (minutes as number) > limit) reasons.push(`${where}: a ${kind} session of ${minutes as number} min, the athlete can fit in ${limit}.`);
      if (facts.externalRuns && kind === "run" && !held) reasons.push(`${where}: a run was written, and the athlete's runs are set elsewhere.`);
      if (intensityOk && minutesOk) built.push({ modality: kind, title: session.title, minutes: minutes as number, intensity: intensity as Intensity, ...(session.note ? { note: session.note } : {}), ...(held ? { held: true as const } : {}) });
    });
    days[day] = built;
  }
  if (DAYS.every((day) => days[day].length === 0) && draft.reasons.length === 0 && reasons.length === 0) reasons.push("The layout has no sessions and no reason for it.");
  if (reasons.length > 0) return { ok: false, reasons };
  const layout: WeekLayout = { weekStart: facts.weekStart, days, reasons: draft.reasons };
  return { ok: true, layout, warnings: layoutWarnings(layout, facts) };
}

/** What the athlete cannot train, from the plan's head and from what they have told the coach since: the two lists as one, each absence once. */
export function mergeUnavailable(...lists: (readonly Unavailable[])[]): Unavailable[] {
  const seen = new Set<string>();
  return lists.flat().filter((entry) => {
    const key = `${entry.modality ?? "any"}|${entry.from}|${entry.until}`;
    return seen.has(key) ? false : (seen.add(key), true);
  });
}

/** The days the athlete's runs are on when someone else sets them: what they said, and the days their record shows, each once and in the order of the week. */
export function runDaysOf(intake: Record<string, unknown>, usual: readonly Day[]): Day[] {
  const days = new Set<Day>([...usual, ...runScheduleFromIntake(intake).map((run) => run.day)]);
  return DAYS.filter((day) => days.has(day));
}

/** What the athlete has stated that a layout is held to, as the plan stands and what they have told the coach: the plan's absences with theirs, their session limits, whether someone else sets their runs, and what else is held. */
export function statedFactsOf(head: { unavailable: readonly Unavailable[]; facts: { held?: Partial<Record<Modality, number>> } }, intake: Record<string, unknown>, from: string): Pick<LayoutFacts, "unavailable" | "sessionLimits" | "externalRuns" | "held"> {
  return {
    unavailable: mergeUnavailable(head.unavailable, unavailableFromIntake(intake, from)),
    sessionLimits: sessionLimitsFromIntake(intake, from),
    externalRuns: runSourceFromIntake(intake) !== undefined,
    held: head.facts.held ?? {},
  };
}

/**
 * Whether a layout still holds what the athlete has stated since, for the days from `from`: accepting it and showing it as open both ask. Which days their runs are on and the days that have gone by are not held against it.
 */
export function layoutFits(layout: WeekLayout, head: Parameters<typeof statedFactsOf>[0], intake: Record<string, unknown>, from: string): boolean {
  return checkLayout(layout, { weekStart: layout.weekStart, ...statedFactsOf(head, intake, from) }).ok;
}

/**
 * The layout the athlete accepted for a week, as every reader takes it: the latest of those accepted for it, `kept` being oldest first. A week has one accepted layout, and a late duplicate is not a second.
 */
export function acceptedLayoutOf<T extends { status: string; weekStart: string }>(kept: readonly T[], weekStart: string): T | undefined {
  return kept.filter((entry) => entry.status === "approved" && entry.weekStart === weekStart).at(-1);
}
