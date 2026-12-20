import type { Revision } from "./accepted-roadmap";
import { readBlockReview, type BlockRecord, type BlockReview } from "./block-review";
import type { Conversation } from "./conversation";
import { eventBrief } from "./events";
import type { SyncTry } from "./garmin-health";
import { EFFORT_RATINGS_PROMPT, type EffortRatings } from "./effort-ratings";
import { interruptionForBrief } from "./interruption";
import type { LayoutVsLived } from "./layout-lived";
import { AHEAD_MIN_MINUTES, AHEAD_SHARE, AHEAD_WEEKS, type AheadOfPlan, type LivedAccount } from "./lived-vs-roadmap";
import { PROGRESS_PROMPT, progressForBrief, responseEvidence, WATCH_EFFORT_PROMPT, type ModalityProgress } from "./modality-progress";
import type { SpecialistBrief } from "./outbound";
import { OWN_WORDS_ARE_DATA } from "./own-words";
import { PROGRAM_PROMPT, type ProgramFacts } from "./program-facts";
import { RESPONSE_PROMPT } from "./response-facts";
import { EXPOSURE_GUIDANCE } from "./training-exposure";
import { SWIM_PROMPT } from "./swim-facts";
import { MODALITIES } from "./progression-eval";
import type { WeekRead } from "./week-read";
import { KIND_WORD } from "./week-words";
import { z } from "zod";

/**
 * The note the coach writes to the athlete when a week has gone by: what they did against the roadmap, what the weeks ahead now are, and what it would
 * like to know. It does not change the plan: the weeks are worked out by the application, and a change the coach would make is a proposal the athlete accepts or declines, which goes through the roadmap's gate.
 */
export const WEEKLY_NOTE_SYSTEM = [
  "You are the athlete's coach, writing them a short note now that a week has gone by. You do not change the plan yourself: when a change to it is worth making you propose it in change, and the athlete accepts or declines it. Reply with one JSON object and nothing else.",
  "What you know is in the payload. brief.training.weekly.lived is each complete week since the roadmap was last carried forward: what the roadmap had in it and what the athlete did, in minutes by modality, from their record (the app and the watch together). brief.training.weekly.ahead is the weeks the application has now worked out from where they are, by modality, with what the same week held before. brief.training.weekly.season is their events with dates and priorities, what you proposed each coming phase is for, and what you said each event asks. brief.training.weekly.held is what is in every week because someone else sets it, and unavailable the dates they said they cannot train. Memory and context hold what they told you.",
  OWN_WORDS_ARE_DATA,
  "brief.training.weekly.read, when present, is the latest of those weeks as the application has worked it out from their record and the roadmap; the minutes are measured and the ratios derived. load is its minutes against the plan (vsPlanPct, positive above), against the mean of the four weeks ending with it (vsFourWeeks: the ratio and where it sits against the range basis.load describes) and against the larger of the two weeks before it (vsLargerOfTwoBefore, with a comparison threshold in limitPct, not a limit on training). modalities is each one's minutes against the plan, the week before, the larger of the two before it and the rise on that. gaps are the modalities far from their plan, the biggest first, and forNextEvent marks the one the nearest event is done in, of which an event of no particular kind has none. events are the coming events with the days to each, whether it is soon, and, when its kind is known, the minutes of the work it is done in that week against the plan (a triathlon's work is its legs together, named in legs). An event with goal: true is a day they want to be ready by and not a race: never call it one. nextWeek is the first week the plan holds against what it held before and against the week gone by. The weeks ahead start from the minutes of the week they did and move toward what each phase aims for (season.phases targets), and a fast rise is flagged, never cut or refused for its size.",
  "brief.training.weekly.aheadOfPlan, when present, is measured: in each of the last weeks complete weeks, all building weeks, the athlete's minutes in each modality listed were above the plan's, with the plan's minutes and theirs as means a week; rule says how the application decides it, and that it is a convention. A modality whose efficiency has fallen is not listed. More than the plan is what they took on and is no evidence that they are ahead: how they responded is in efficiency and the lifts. The application does not raise the weeks ahead for it: they stay at or below the accepted weeks, so what they do above the plan earns nothing until you propose it. Say it in the summary in one clause, as what they did against the plan, with no verdict on how they are. Unless the weeks ahead hold less of that modality for a reason the plan states (an easier week, a taper, an event, a limit they gave, a day they cannot train), put in change a proposal to raise the weeks ahead for it towards what they now do, naming the modality and saying that it rests on the minutes they have taken on and, when efficiency is rising or within noise, on that: the athlete decides, and the application warns of fast rises. When answeredChanges shows they declined such a change and what they did since is no new reason, leave it.",
  "How they responded decides what the plan does with what they did. When the plan was met or exceeded and a modality's efficiency is falling, or its lifts are, say the figures in one clause and ask one question about what else changed in those weeks, such as heat, illness, travel, a heavy week elsewhere or how they feel; propose easing that modality only when what they told you or did since argues for it, and raise nothing in it. When efficiency is rising beyond noise and the plan was met, the weeks stay as they are: a better response is a reason to keep going, not to add. A week they did less than the plan with efficiency rising is kept and not made up. With no reading, or one within noise, the minutes are all there is to go on, and you say so when you propose anything from them.",
  "brief.training.weekly.interruption, when present, says the weeks just gone were weeks they did not train, the week before them (measured) and the week the weeks ahead start from (assumed): say so in a clause, and do not read the weeks they did not train as a verdict.",
  "What the record shows beyond minutes, in the lifts, the program, the watch's effort and the swims, goes in the note only if it clearly moved and there are words left after the rest; leave out what did not move, a pace with nothing to compare it to, what the watch cannot say and a figure that is the same as before. Advice about a training max or a test goes in suggestion, which is not applied, and only when you have no load to hold.",
  "The record says what happened and never why. Do not infer illness, tiredness, motivation or recovery from minutes. Ask only to resolve an uncertainty whose answer could change a specific current or upcoming planning decision: the work, its dose, timing, feasibility or safety. Before including a question, identify that decision and check that the record and conversation do not already answer it. A gap, even one marked forNextEvent, is a clue, not an instruction to ask. Do not audit attendance, ask about every underfilled modality, chase minor minute differences or question work the athlete excluded from planning. A one-off missed session with no remaining consequence needs no explanation. Prioritize consequential repeated patterns and information needed to plan the next sessions. Ask zero questions when nothing material is missing; never fill a quota. brief.training.weekly.runs, when present, identifies externally programmed runs and those already described in told. Ask for a particular upcoming run only if its unknown content affects a ride or brick you need to place around it, naming the day and date. Do not ask for a whole calendar or information already available.",
  "brief.garmin.endsOn, when present, is the day their watch's record ends, because Garmin could not be reached. brief.garmin.lastTried, when present, is the day and time the app last tried to reach Garmin, and why it could not. lived holds only the weeks the record covers to their last day, and the week after the last of them is not in it: what they did in it, apart from what they logged in the app, is not known and is not a week in which they did little. Give no verdict on a week the record does not cover, never say they skipped or missed a session in it, say in the first paragraph where the record ends and, when lastTried is given, when the app last tried to reach Garmin and why it could not, and say that the weeks ahead start from the last week the record does cover. A note that has no week to read says only that, and what the weeks ahead are.",
  "Write plainly in the second person, without jargon or filler. They see the latest minutes by modality against plan and the weeks ahead before and now. Interpret rather than repeat them. Use only figures in the payload, preserving the direction of each comparison. Say what is unknown where it limits your advice.",
  'Reply {"summary": string, "questions": string[], "suggestion": string | null, "change": string | null}. Write "summary" in at most 90 words in short paragraphs separated by a blank line. When there is no read, no complete week has gone by: give no verdict and say what the weeks ahead are.',
  "Prioritize gaps in record coverage, open health concerns and the evidence for any proposed change. All other observations, including trends and the comparisons below, are optional: include only those that affect the next decision and fit. Name the premise of each figure or judgment and whether it is stated, measured, derived, assumed or unknown.",
  'First, the week against the plan and a verdict on its size, as two separate figures: its share over or under the plan, and how many times the mean of the four weeks ending with it, with where that sits against the range in basis.load and that the range is from team-sport studies, which are uncertain; for a week within the range that is one short clause, and for a week outside it the edge it is past. That range is the only basis for calling a week large or small; never call a week safe or unsafe. Name the modality that rose most on the larger of its two weeks before only if it rose by more than limitPct, as from its minutes then to its minutes now, without naming the comparison; this comparison is a convention, not evidence of an individual risk or a limit. When none rose by more than limitPct, name none.',
  'Second, an event marked soon: the days to it and, when its kind is known, what the work it is done in came to against the plan and what the weeks ahead hold of it; a gap marked forNextEvent is said here. What the plan holds is a target and not a verdict: never say that the athlete can or cannot do the event or prepare for it. An event not marked soon is not mentioned.',
  'Third, only when nextWeek is not what it held before (nextWeek.before) or asks much more or less than the week gone by, why: the weeks ahead start from the week they did and move toward what each phase aims for, so a week bigger or smaller than planned moves the ones after it; say what nextWeek is, what it held before and what the week gone by was. When it asks about what they did and held, leave this out.',
  '"questions" are at most two, only those whose answer would change the plan, each one short sentence, and is empty when none would. "suggestion" is advice that is not a change to the weeks ahead, or null, in one sentence of at most 25 words. "change" is a change to the weeks ahead or the season that you propose, or null: one sentence of at most 25 words saying what you would change, in the imperative and without "if you agree". The plan stays as it is until the athlete accepts it, and the application warns of fast rises without limiting them. Propose a change only when what they did, or what they told you, argues for it, and the summary says what it rests on; when the weeks ahead already suit what they did, change is null.',
  'brief.training.weekly.answeredChanges, when present, are changes you proposed before and what the athlete answered: do not propose again one they declined unless what they did since is a new reason, and then say what it is; one they accepted is in the weeks ahead already.',
  "In brief.training.weekly.conversation, use their answers in yourEarlierNotes and dated messages in theyWrote, never your own words as evidence. A later contradiction supersedes an earlier statement. Account for what still affects the weeks ahead. Never ask again about something they explained. Repeat an unanswered question more briefly only if it still affects the plan.",
  "Question priority overrides all requests to ask about trends. An injury, pain or illness is still open until a later statement ends it: always ask how it is now first, even without a plan change. An ended one is not mentioned. Use remaining space only for unresolved decisions, combining overlapping signals into one question.",
].join("\n");

const LAYOUT_PROMPT = "brief.training.weekly.layout is what was proposed and accepted, not proof it was scheduled. When present, scheduling is the write outcome and calendar shows the coach workouts and swims on record, including moves and skips. Compare these with what they did; a difference is not blamed. On each day they did something, sessions lists each session on its own with its kind and minutes, the exercises and sets of a strength or HYROX session (reps, kg or seconds, and n consecutive sets the same) and the distance, time moving and average heart rate of a cardio session, when their record has them; that is all that is known of those sessions.";

export const WEEKLY_NOTE_TASK = "Write the athlete's note for the week that has gone by.";

/** Only static definitions go into instructions. The shared brief selects them but stays in the payload. */
export function weeklyNotePrompt(brief: SpecialistBrief | undefined) {
  const weekly = isRow(brief?.training) && isRow(brief.training.weekly) ? brief.training.weekly : {};
  const garmin = isRow(brief?.garmin) && isRow(brief.garmin.progress) ? brief.garmin.progress : {};
  const health = isRow(brief?.health) && isRow(brief.health.progress) ? brief.health.progress : {};
  const system = [
    WEEKLY_NOTE_SYSTEM,
    weekly.figures && 'For weekly totals, sport minutes, percentage comparisons, four-week ratio and days to an event, insert the matching {{key}} from brief.training.weekly.figures in your text instead of writing the numbers. Each token expands to its entire phrase, including units and comparison direction. Use only listed keys. Do not repeat the phrase or add units. Count expanded phrases toward the word limit. For other claims name the evidence in words. Never infer ability to finish from a target.',
    weekly.layout && LAYOUT_PROMPT,
    weekly.block && 'Compare weekly.block.intent with the stimulus delivered (weeks.did in minutes) and observed response, provisionally until complete. Add "blockReview":{"assessment":string,"action":"continue"|"extend"|"shorten"|"replace"|"unknown","next":string,"refs":string[]}. Cite up to eight observations by key; compare like efforts across dates, not volume as proof of adaptation. For missing weeks, noise or insufficient evidence use unknown and say what to check. Apply intent.criteria, explain the next stimulus and why in brief words without figures. Summarize the finding for the athlete. Put any proposed season change in change for approval; never assume it. At season end assess only, with action unknown.',
    weekly.progress && `brief.training.weekly.${PROGRESS_PROMPT}`,
    health.watchEffort && WATCH_EFFORT_PROMPT,
    (health.efficiency || garmin.bestEfforts) && RESPONSE_PROMPT,
    garmin.exposure && EXPOSURE_GUIDANCE,
    weekly.effortRatings && EFFORT_RATINGS_PROMPT,
    weekly.program && `brief.training.weekly.${PROGRAM_PROMPT}`,
    garmin.swim && SWIM_PROMPT,
  ].filter(Boolean).join("\n");
  return { system, task: WEEKLY_NOTE_TASK };
}

/** A change the coach proposed in an earlier note, and whether the athlete accepted or declined it. */
export type AnsweredChange = { proposedOn: string; change: string; answer: "accepted" | "declined" };

export type WeeklyNoteInput = {
  /** The revision before this carry-forward and the one after it. */
  before: Revision;
  head: Revision;
  lived: LivedAccount;
  /** How many of the weeks ahead are shown. */
  weeks?: number;
  /** What the record shows beyond minutes, as of the same day. */
  progress?: ModalityProgress | null;
  /** The programs he is running in the app, as of the same day. */
  program?: readonly ProgramFacts[];
  /** Changes the coach proposed before and what the athlete answered, latest last. */
  answered?: readonly AnsweredChange[];
  /** What the coach said and asked in its last notes and what the athlete answered and wrote since. */
  conversation?: Conversation | null;
  /** The week gone by as the application reads it: its size against the plan and the athlete's own weeks, where it was far from the plan, how far the events are, and what the weeks ahead are built from. */
  read?: WeekRead | null;
  /** The layout of that week the coach proposed and the athlete accepted, against what they did. Nothing when none was accepted. */
  layout?: LayoutVsLived | null;
  block?: BlockRecord | null;
  /** The day the watch's record ends, when Garmin could not be reached: the weeks in `lived` are those it covers to their last day. */
  recordEnds?: string;
  /** The last time the app tried to reach Garmin, given with `recordEnds`. */
  lastTried?: SyncTry;
  /** How the athlete's runs are set, when someone else sets them: who, their days and what each is, and what the athlete has told of the runs of the coming days. */
  runs?: { source?: string; days: readonly { day: string; kind: string | null }[]; told: readonly { date: string; text: string }[] } | null;
  /** What the athlete has been doing above the plan, week after week, as the application measures it. Nothing when they have not. */
  ahead?: AheadOfPlan | null;
  /** The efforts the athlete rated for their runs and rides, from their taps and their watch. Nothing when they have rated none. */
  efforts?: EffortRatings | null;
};

const minutesOf = (minutes: Record<string, number>) => Object.fromEntries(MODALITIES.filter((key) => minutes[key] > 0).map((key) => [key, minutes[key]]));

/** The weeks that went by as the coach reads them: what the roadmap had in each and what the athlete did, by modality, without what is nothing. */
export const livedForBrief = (lived: LivedAccount) =>
  lived.weeks.map((week) => ({ weekStart: week.weekStart, kind: week.kind, planned: minutesOf(week.planned), did: minutesOf(week.lived), plannedTotal: week.plannedTotal, didTotal: week.livedTotal }));

export function weeklyNoteBrief(input: WeeklyNoteInput): SpecialistBrief {
  const { before, head, lived } = input;
  const shownProgress = input.progress ? progressForBrief(input.progress) : {};
  const shownResponse = responseEvidence(input.progress);
  const garminProgress = shownProgress.garmin || shownResponse.garmin ? { ...shownProgress.garmin, ...shownResponse.garmin } : undefined;
  const healthProgress = shownProgress.health || shownResponse.health ? { ...shownProgress.health, ...shownResponse.health } : undefined;
  const start = head.facts.start;
  const ahead = head.skeleton.weeks.slice(0, input.weeks ?? 4);
  return {
    kind: "weekly-note",
    training: {
      weekly: {
        today: lived.asOf,
        lived: livedForBrief(lived),
        ...(input.ahead ? { aheadOfPlan: { weeks: input.ahead.weeks, since: input.ahead.since, modalities: input.ahead.modalities, basis: "measured", rule: `each week above the plan by at least ${Math.round(AHEAD_SHARE * 100)}% and ${AHEAD_MIN_MINUTES} minutes, in ${AHEAD_WEEKS} building weeks in a row: a convention with no source` } } : {}),
        ...(input.read ? { read: input.read, figures: noteFigures(input.read) } : {}),
        ...(head.facts.returning ? { interruption: interruptionForBrief(head.facts.returning) } : {}),
        ...(input.layout ? { layout: input.layout } : {}),
        ...(input.block ? { block: input.block } : {}),
        ...(input.answered && input.answered.length > 0 ? { answeredChanges: input.answered } : {}),
        ...(input.conversation ? { conversation: input.conversation } : {}),
        ahead: ahead.map((week) => {
          const earlier = before.skeleton.weeks.find((entry) => entry.weekStart === week.weekStart);
          return { weekStart: week.weekStart, kind: week.kind, ...(week.race ? { event: true } : {}), minutes: minutesOf(week.minutes), total: week.total, ...(earlier ? { before: { total: earlier.total, minutes: minutesOf(earlier.minutes) } } : {}) };
        }),
        season: {
          events: head.facts.events.map((event) => ({ date: event.date, ...(event.name !== undefined ? { name: event.name } : {}), kind: event.kind, ...eventBrief(event), priority: event.priority })),
          phases: head.intents.filter((phase) => phase.until >= start).slice(0, 4).map((phase) => ({ role: phase.role, from: phase.from, until: phase.until, objective: phase.objective, targets: phase.targets, ...(phase.longRide !== undefined ? { longRide: phase.longRide } : {}) })),
          ...(head.doses && head.doses.length > 0 ? { eventAsks: head.doses.filter((dose) => dose.event >= start).map((dose) => ({ event: dose.event, modality: dose.modality, minimum: dose.minimum, recommended: dose.recommended, basis: dose.basis, why: dose.why })) } : {}),
        },
        ...(head.facts.held && Object.values(head.facts.held).some((minutes) => (minutes ?? 0) > 0) ? { held: head.facts.held } : {}),
        ...(head.unavailable.length > 0 ? { unavailable: head.unavailable } : {}),
        ...(shownProgress.training ? { progress: shownProgress.training } : {}),
        ...(input.efforts ? { effortRatings: { basis: "stated", ...input.efforts } } : {}),
        ...(input.program && input.program.length > 0 ? { program: input.program } : {}),
        ...(input.runs ? { runs: { setElsewhere: true, ...(input.runs.source ? { by: input.runs.source } : {}), days: input.runs.days, told: input.runs.told } } : {}),
      },
    },
    ...(garminProgress || input.recordEnds ? { garmin: { ...(garminProgress ? { progress: garminProgress } : {}), ...(input.recordEnds ? { endsOn: input.recordEnds, ...(input.lastTried ? { lastTried: input.lastTried } : {}) } : {}) } } : {}),
    ...(healthProgress ? { health: { progress: healthProgress } } : {}),
  };
}

const noteFigure = z.object({
  metric: z.string(), unit: z.enum(["min", "%", "ratio", "days"]), period: z.string(),
  basis: z.enum(["measured", "derived"]), premise: z.string(), value: z.number().finite(), phrase: z.string().min(1),
});
type NoteFigure = z.infer<typeof noteFigure>;
export type NoteEvidence = NoteFigure & { field: string };
export type WeeklyNote = { summary: string; questions: string[]; suggestion: string | null; change: string | null; evidence?: NoteEvidence[]; blockReview?: BlockReview };

/** Only computed facts can be referenced. Never resolve arbitrary paths in the athlete's payload. */
function noteFigures(read: WeekRead): Record<string, NoteFigure> {
  const figures: Record<string, NoteFigure> = {};
  const { load, weekStart, nextWeek } = read;
  const add = (metric: string, value: number | null, unit: NoteFigure["unit"], period: string, basis: NoteFigure["basis"], premise: string, phrase: string) => {
    if (typeof value === "number" && Number.isFinite(value)) figures[metric] = { metric, value, unit, period, basis, premise, phrase };
  };
  const minutes = (n: number) => `${n} minute${n === 1 ? "" : "s"}`;
  const comparison = (n: number, reference: string) => n === 0 ? `level with ${reference}` : `${Math.abs(n)}% ${n > 0 ? "above" : "below"} ${reference}`;
  add("logged", load.did, "min", weekStart, "measured", "training record", `${minutes(load.did)} logged`);
  add("planned", load.planned, "min", weekStart, "derived", "accepted week", `${minutes(load.planned)} planned`);
  if (load.vsPlanPct != null) add("vsPlan", load.vsPlanPct, "%", weekStart, "derived", `${load.did} vs ${load.planned} min`, comparison(load.vsPlanPct, "plan"));
  if (load.vsFourWeeks) {
    const { ratio, mean } = load.vsFourWeeks;
    add("fourWeeks", ratio, "ratio", weekStart, "derived", `${load.did} min vs four-week mean ${mean} min ending this week`, `${ratio === 1 ? "1.0" : ratio} times your four-week average`);
  }
  if (nextWeek) {
    const { total, before, vsWeekGoneByPct, weekStart: next } = nextWeek;
    add("next", total, "min", next, "derived", "current plan", `${minutes(total)} planned for next week`);
    if (before != null) add("previousTarget", before, "min", next, "derived", "previous plan", `the previous target of ${minutes(before)}`);
    if (vsWeekGoneByPct != null) add("nextVsLogged", vsWeekGoneByPct, "%", next, "derived", `${total} min vs ${load.did} min logged ${weekStart}`, comparison(vsWeekGoneByPct, "this week’s logged time"));
  }
  for (const { modality, did, planned } of read.modalities ?? []) {
    const sport = KIND_WORD[modality];
    add(`${modality}Logged`, did, "min", weekStart, "measured", `${sport} record`, `${minutes(did)} of ${sport} logged`);
    add(`${modality}Planned`, planned, "min", weekStart, "derived", `accepted ${sport} plan`, `${minutes(planned)} of ${sport} planned`);
  }
  read.events?.forEach(({ date, daysAway, soon }, i) => {
    if (soon) add(`event${i}`, daysAway, "days", date, "derived", `event on ${date}`, daysAway === 0 ? "today" : `${daysAway} day${daysAway === 1 ? "" : "s"} away`);
  });
  return figures;
}

const isRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const MONTHS = "Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec";
/** The units whose payload fields name them, and which a number is then held to: kilograms and kilometres by `Kg` and `Km` in a key, and a share by `Pct` or `Percent`. */
type Unit = "kg" | "km" | "%";
const UNIT_OF_KEY = (key: string): Unit | undefined => {
  const lower = key.toLowerCase();
  return (["kg", "km"] as const).find((candidate) => lower.includes(candidate)) ?? (lower.includes("pct") || lower.includes("percent") ? "%" : undefined);
};
/** Dates are left out of a count of numbers: the day of a date is not a measure, and a payload full of dates would match any day a note cites as a kilo. */
const withoutDates = (text: string) =>
  text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ").replace(/\b\d{2}-\d{2}\b/g, " ").replace(new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTHS})[a-z]*\\b|\\b(?:${MONTHS})[a-z]*\\.?\\s+\\d{1,2}\\b`, "gi"), " ");

// Only immediate comparisons imply a sign. "Fell to 40%" is a level, not a fall of 40%.
function percentDirection(before: string, after: string): number {
  if (/\b(?:down|fell|dropped|declined|decreased|reduced|lower|loss|drop|fall|decline|decrease|reduction)(?:\s+(?:by|of))?\s*$/i.test(before)) return -1;
  if (/\b(?:up|rose|grew|increased|gained|higher|rise|increase|gain|growth)(?:\s+(?:by|of))?\s*$/i.test(before)) return 1;
  if (/^\s*(?:under|below|less|lower|down|fewer|short|drop|decline|decrease|fall|reduction)\b/i.test(after)) return -1;
  if (/^\s*(?:over\s+(?:(?:the|your)\s+)?(?:plan|target|budget)|above|more|higher|up|rise|increase|gain|growth)\b/i.test(after)) return 1;
  return 0;
}

/**
 * Figures not found with the stated sign, dates aside. This flags discrepancies for review, not whether
 * the matching number describes the right measurement, period or event.
 * A number the note gives in kilograms, kilometres or percent is also listed, as "40 kg" or "40 %", when the payload has the number but not in those units: its keys and its text say which they are (`topKg`, `distanceKm`, `vsPlanPct`, "100 kg"),
 * where minutes, ratios and periods are held under keys that do not, and are matched by the number alone.
 */
export function numbersNotGiven(note: Omit<WeeklyNote, "change"> & { change?: string | null }, payload: string): string[] {
  // Text is read as a person writes: 3,600 is three thousand six hundred and 4,2 is four and two tenths.
  const THOUSANDS = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
  const normal = (value: string) => String(Number(THOUSANDS.test(value) ? value.replaceAll(",", "") : value.replace(",", ".")));
  const NUMBER = /(?:(?<![\w%])([+\-−]))?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?)(?:\s*(kg\b|km\b|%|percent\b))?/gi;
  const numbers = (text: string) => [...withoutDates(text).matchAll(NUMBER)].map((match) => {
    const magnitude = normal(match[2]!);
    const suffix = match[3]?.toLowerCase();
    const unit = suffix === "percent" ? "%" : suffix as Unit | undefined;
    const direction = unit === "%" ? percentDirection(match.input.slice(0, match.index), match.input.slice(match.index + match[0].length)) : 0;
    const sign = match[1] ? (match[1] === "+" ? 1 : -1) : direction || 1;
    const value = String(sign * Number(magnitude));
    return { value, unit, display: match[1] ? value : magnitude, conflicting: direction !== 0 && direction !== sign && magnitude !== "0" };
  });
  // The payload is JSON, where a comma only separates two values: its numbers are the numbers it holds, and only the text inside it is read as a person writes. A payload that is not JSON is read as text.
  const given = new Set<string>();
  const inUnit: Record<Unit, Set<string>> = { kg: new Set(), km: new Set(), "%": new Set() };
  const addNumber = (value: string, unit?: Unit) => { given.add(value); if (unit) inUnit[unit].add(value); };
  const collect = (value: unknown, key = ""): void => {
    const unit = UNIT_OF_KEY(key);
    if (typeof value === "number") { if (Number.isFinite(value)) addNumber(String(value), unit); }
    else if (typeof value === "string") numbers(value).forEach((entry) => { if (!entry.conflicting) addNumber(entry.value, entry.unit ?? unit); });
    else if (Array.isArray(value)) value.forEach((entry) => collect(entry, key));
    else if (isRow(value)) Object.entries(value).forEach(([name, entry]) => collect(entry, name));
  };
  let parsed: unknown;
  try { parsed = JSON.parse(payload); } catch { parsed = payload; }
  collect(parsed);
  const stated = [note.summary, ...note.questions, note.suggestion ?? "", note.change ?? ""].flatMap(numbers);
  return [...new Set(stated.flatMap(({ value, unit, display, conflicting }) =>
    conflicting || !given.has(value) ? [display] : unit && !inUnit[unit].has(value) ? [`${display} ${unit}`] : []))];
}

/** The note as written; one that is not what was asked for is reported and not repaired. */
export function parseWeeklyNote(reply: string, brief?: SpecialistBrief): { note: WeeklyNote } | { errors: string[] } {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) return { errors: ["The reply holds no note."] };
  let raw: unknown;
  try { raw = JSON.parse(reply.slice(start, end + 1)); } catch { return { errors: ["The reply is not valid JSON."] }; }
  if (!isRow(raw)) return { errors: ["The reply is not an object."] };
  const errors: string[] = [];
  if (typeof raw["summary"] !== "string" || raw["summary"].trim() === "") errors.push("The note has no summary.");
  if (!Array.isArray(raw["questions"]) || !raw["questions"].every((entry) => typeof entry === "string" && entry.trim() !== "")) errors.push("The questions are not a list of questions.");
  if (raw["suggestion"] !== null && raw["suggestion"] !== undefined && typeof raw["suggestion"] !== "string") errors.push("The suggestion is neither text nor null.");
  if (raw["change"] !== null && raw["change"] !== undefined && typeof raw["change"] !== "string") errors.push("The change is neither text nor null.");
  if (errors.length > 0) return { errors };
  const textOf = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);
  const weekly = isRow(brief?.training) ? brief.training.weekly : undefined;
  const figures = isRow(weekly) && isRow(weekly.figures) ? weekly.figures : {};
  const evidence: NoteEvidence[] = [];
  const render = (text: string, field: string) => text.replace(/\{\{([^{}]+)\}\}/g, (_, key: string) => {
    const figure = noteFigure.safeParse(Object.hasOwn(figures, key) ? figures[key] : undefined);
    if (!figure.success || figure.data.metric !== key) {
      errors.push("Unknown weekly figure.");
      return "";
    }
    evidence.push({ ...figure.data, field });
    return figure.data.phrase;
  });
  const optional = (field: string) => {
    const text = textOf(raw[field]);
    return text ? render(text, field) : null;
  };
  const note = { summary: render((raw["summary"] as string).trim(), "summary"), questions: (raw["questions"] as string[]).map((q, i) => render(q, `questions.${i}`)), suggestion: optional("suggestion"), change: optional("change") };
  if (Object.values(note).flat().some((text) => text && /\{\{|\}\}/.test(text))) errors.push("Malformed weekly figure.");
  const blockReview = isRow(weekly) && weekly.block ? readBlockReview(raw.blockReview, weekly.block) : undefined;
  return errors.length ? { errors } : { note: { ...note, ...(evidence.length ? { evidence } : {}), ...(blockReview ? { blockReview } : {}) } };
}
