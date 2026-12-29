import { authoredRange, weeklySportMinutes } from "@hta/domain";
import { movementReviewSchema, previewCatalog, type MovementReview } from "./movement-review";
import { EXERCISE_AUTHORITY_RULE, PRACTICE_REVIEW } from "./coach-prompts";
import { PLAN_FROM_EVIDENCE } from "./performance";
import { addDaysToYmd, daysBetweenYmd } from "../dates";
import type { Revision } from "./accepted-roadmap";
import { MIN_BLOCK_WEEKS, underWayOf, type Block, type BlockWeek } from "./block";
import { CIRCUIT_AND_CARDIO_FORMAT, MOVEMENT_FORMAT } from "./parts-format";
import { eventBrief, isOngoingGoal, maxWeeklyMinutesFromIntake, ongoingGoalBrief } from "./events";
import { decisionReferences, type Conversation } from "./conversation";
import { commitmentsFromIntake, externalProgramsFromIntake, isExternallyProgrammed, runScheduleFromIntake } from "./intake";
import { keySessionBrief, stableId } from "./roadmap-candidate";
import type { CoachSession } from "./done-detail";
import type { completedWeek, LayoutVsLived, ProgramDays, UsualDays, UsualSessions } from "./layout-lived";
import { cleanParts, loadKg, loadWarnings, MAX_CARDIO_REPEATS, MAX_SETS_OR_ROUNDS, MAX_STEPS, movementsOf, partTexts, readableSlug, readSteps, slugsOfParts, STEP_CHARS, withoutLiftRamps, WORKOUT_CUE_CHARS } from "./layout-detail";
import { MAX_PROGRAM_WORKOUTS_PER_DAY, usesProgramSlot } from "./coach-program";
import { MAX_WORKOUT_ITEMS } from "../planner/authored-warmups";
import { MAX_WARMUP_SETS } from "../planner/warmups";
import { LAST_DONE_WEEKS, type LastDoneMap } from "./last-done";
import { avoidFromIntake, limitOn, sessionLimitsFromIntake, unavailableFromIntake, unavailableOn, type SessionLimit, type Unavailable } from "./limits";
import type { SpecialistBrief } from "./outbound";
import { EXPLANATION_CHARS, figurePrompt, figures, liftFigures, performanceFigures, plannedFigures, renderer, storedEvidence, type Evidence } from "./figure";
import { OWN_WORDS_ARE_DATA } from "./own-words";
import { auditPlan, DOUBLE_MIN_MINUTES } from "./plan-audit";
import { DAYS, type CoachPlan, type Day, type Intensity, type Modality, type PlanSession } from "./plan-eval";
import { findingLine, guidelineFindings, guidelineLines, isGuidelineId, MAX_DEPARTURE_CHARS, type Departure, type GuidelineInput, type HistorySession, type RecentFacts } from "./plan-guidelines";
import type { Practice } from "./practice";
import { PROGRAM_PROMPT, type ProgramFacts } from "./program-facts";
import type { ObservedDay } from "./run-kind";
import { DAY_NAME, minutesText, SESSION_WORD } from "./week-words";
import { MODALITIES } from "./progression-eval";
import { prescriptionResponse, progressForBrief, RESPONSE_GUIDANCE, type ModalityProgress } from "./modality-progress";
import { higherReportedEffort } from "./effort-ratings";
import { nearOrAboveTime, WEEK_SLACK } from "./week-read";
import { KM, MAX_SWIM_MINUTES, METRES, MIN_SESSION_MINUTES, MINUTES, SECONDS, sessionMax } from "./log-bounds";
import { cardioModality, checkSessionPartsOf, estimateMinutes, intensityOfCardioParts, readParts, sportRuledOut, timedWorkSeconds, type CatalogMovement, type CoachPart, type PartMovement } from "./session-parts";
import { decisionsFor, discretionarySports, followUpsFor, hasMovement, optionalForWeek, strengthDetailDue, type Commitment } from "./coach-decisions";
import type { StrengthLoading } from "./strength-loading";
import type { SwimPlanWeek } from "./swim-plan";
import type { preservedWeek } from "./week-write";
import type { Trigger } from "./triggers";
import { movedRunDays, toldRunsInWeek, toldRunsOf } from "./told-runs";

/**
 * The coach's layout of the coming week: which sessions, on which day, how long and how hard, and what each session is. It is a proposal the athlete accepts or declines and, accepted, the coach's own record of the week,
 * which the next layout and the next note read against what the athlete did. Accepting it adds its strength and HYROX sessions, and its rides that are one cardio part, to the athlete's plan where the writer is on (`week-writer.ts`); it writes nothing else.
 */
export type LayoutSession = {
  modality: Modality;
  title: string;
  minutes: number;
  intensity: Intensity;
  note?: string;
  /** Someone else sets this session, as the athlete's runs can be: the layout places it on its day and does not write it. */
  held?: true;
  /** The swimming plan sets this session: the swimming module wrote it, so it is held, it is not the coach's to write or to change, and it carries the lines of what the plan has in it. */
  setBy?: "swim_plan";
  /** An untimed visit occupies the day. The numeric sum includes only known minutes. */
  swimTimeUnknown?: true;
  /** Existing calendar visit left in place, not a new prescription. Never read from a model reply. */
  retainedSwim?: { id: string; revision: number; unavailable: boolean; limit: number | null };
  /** Total workout distance from the pool plan at the time of scheduling. */
  metres?: number;
  /** A run done straight after the ride listed just before it on the same day, as a brick is: the coach's own run, or one someone else sets that the athlete does straight off the ride. A ride and the run off it are one training session for the day's spacing and its busyness; they are two sessions, each with its own title, minutes and detail. */
  brick?: true;
  /** What a strength or HYROX session is: its exercises, as the app records them; and what a ride is, when it is written so: one cardio part. A session someone else sets has none, since what they set is not seen. */
  parts?: CoachPart[];
  /** Instructions for swimming, and historical step-only runs, rides and mobility sessions. */
  steps?: string[];
};
type RacePractice = { defer: true } | { day: Day; title: string; partSlug?: string };
export type WeekLayout = { weekStart: string; days: Record<Day, LayoutSession[]>; reasons: string[]; evidence?: Evidence[]; runBasis?: string; racePractice?: RacePractice; movementReview?: MovementReview; departures?: Departure[] };
type ExternalProgramFact = { modality: Modality; days?: readonly Day[]; minutesPerWeek?: number; basis: "stated" | "measured" | "unknown" };
/** A layout as it is kept, with what has become of it: the readers of a week's layout take it from a list of these. */
export type WeekScheduling = "accepted" | "scheduled" | "partial" | "off" | "not_scheduled" | "replayed";
export type KeptLayout = { id?: string; basis?: string; status: string; weekStart: string; layout: WeekLayout; scheduling?: WeekScheduling; block?: Block };

/** Only the swim plan retains its original range. Program workouts use the logger's full range. */
export { MIN_SESSION_MINUTES };
export const MAX_SESSION_MINUTES = MAX_SWIM_MINUTES;
export const MAX_SESSIONS_PER_DAY = 6;
/** Space for workout detail within the proposal row, leaving room for warnings, history and explanations. */
export const MAX_LAYOUT_BYTES = 36_000;
/** Over these a session, or the sessions of a day, are warned of and not refused: conventions with no source. */
export const LONG_SESSION_MINUTES = 240;
export const BUSY_DAY_SESSIONS = 3;
/** More hard sessions than this in a week are warned of: the planner's audit reads two as usual (`many_hard_sessions`). */
const USUAL_HARD_SESSIONS = 2;
/** The reasons a layout keeps, and how much of each: the model is asked for three short sentences, and the athlete is shown what is kept. */
export const MAX_REASONS_KEPT = 3;
export const MAX_REASON_CHARS = EXPLANATION_CHARS;
const TITLE_CHARS = 80;
/** A longest ride under this share of the season's for the week is warned of: a convention with no source. */
const LONG_RIDE_SHORT = 0.8;

const INTENSITIES: readonly string[] = ["easy", "moderate", "hard"];
const MODALITY_KEYS: readonly string[] = MODALITIES;

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const clip = (value: string, max: number): string => (value.length > max ? value.slice(0, max).trimEnd() : value);
const textOf = (value: unknown, max: number): string | null => (typeof value === "string" && value.trim() !== "" ? clip(value.trim(), max) : null);

/* ─────────── what the coach is asked ─────────── */

export const WEEK_LAYOUT_SYSTEM = [
  EXERCISE_AUTHORITY_RULE,
  PLAN_FROM_EVIDENCE,
  "conversation.priorChoices is dated history, not a prescription. A coachReason is not the athlete's reason. Follow current standing preferences over superseded chat. Revisit declined work only with new evidence.",
  figurePrompt("reasons, departures.why and session notes only"),
  "You are the athlete's coach, laying out their coming week day by day: which sessions, on which day, how long and how hard. You do not change the plan or write to the athlete's programs: what you lay out is a proposal, and the athlete accepts or declines it. Reply with one JSON object and nothing else.",
  "What you know is in the payload. brief.training.week.plan is how big the season makes this week: its kind, its total in minutes and the minutes by modality that the total was split into. The total is the size of the week. The split by modality is where the season started from and is a guide, not a quota and not a verdict on what the athlete can do. days are the seven days with their dates; a day marked over has gone by and takes no session, and firstDay is the first that can. cannot is what they said they cannot train, by day: any is every kind of training. sessionLimits are the longest a session of a kind may be, on the days named or on every day when none are. statedWeeklyMinutes, when present, is the time they said they have in a week. held is what is in every week because someone else sets it. events are their coming events with the days to each; inWeek marks one that falls in this week; one with goal: true is a day they want to be ready by and not a race, so there is no race to taper for or to say anything of. Memory and context hold what they told you, and the limitations in the payload are movements none of your sessions may ask for.",
  OWN_WORDS_ARE_DATA,
  RESPONSE_GUIDANCE,
  "week.decisions are due now. For pause omit new sessions of that sport; optional requires no sessions. Preserve completed work, fixed sessions and external programmes. fullBodyDays counts distinct days with a lower-body movement, press and pull in one session. slotMinutes reserves time including rests; it does not measure effectiveness.",
  "If brief.training.week.runs exists, someone else programs running. Do not prescribe runs. Place confirmed runs on runs.days with held: true; omit undated ones and explain. runs.guessed days are optional predictions, not commitments. runs.told, when present, is what the athlete told you of the run on a day of this week: preserve its day, minutes and effort, plan around it and only pair it with a ride as a brick if its contents are known. Use brief.garmin.runsByDay for usual intensity when consistent, otherwise the stated kind.",
  "With week.running you plan all runs. This supersedes earlier messages, even today: never defer to a former provider. Use preferredDays, phase, events, recent runs, prior intervals and feedback. Account for mixed work, bricks and leg loading. Do not repeat completedRunsToday. Prescribe by effort, not a guessed pace or heart rate.",
  "brief.training.week.externalPrograms, when present, names modalities programmed elsewhere, with any known schedule and volume. Do not write Coach sessions for those modalities. A held placeholder is allowed only when its weekly volume is known and only on a listed day; if its days or volume are unknown, leave it out. The running schedule follows the runs rule above.",
  "You own the whole week. poolStrategy is your earlier allocation, not a booking. Compare it with current priorities, completed work and the dated swims in week.swims. Use those visits once; do not write extra swims. Reconsider material differences under sport-balance, including work outside the longest ride. Unknown time is not spare time.",
  "Respect the latest athlete statements, open symptoms and limits. Unanswered routine questions are not restrictions. week.progression is a comparison, not permission to increase. For reviewEffort check the session mix and response before increasing work. Do not substitute unrelated work to match a total.",
  PRACTICE_REVIEW,
  `brief.training.week.${PROGRAM_PROMPT} programDays, when present, is by program the weekdays its week has sessions on, as the app holds it. The layout is your record of the week and writes nothing to those programs: when you put a session on a day other than where a program has it, say so in reasons.`,
  "brief.garmin.usualDays, when present, is measured from their record: for each weekday, in how many of the latest complete weeks they trained and the sessions of each kind. It says what they have done, and is not a rule for this week. brief.training.week.soFar, when present, is what their record shows they did on the days of this week that have gone by: for each day, sessions lists each session on its own with its kind and minutes (a day with two runs lists two), and did is the minutes of the day by kind. A strength or HYROX session lists exercises, each a slug with its working sets: reps, kg and seconds are what was done, and n is how many consecutive sets were the same. A run, ride, row or swim lists cardio, with only what their record has: distanceM in metres, seconds it moved for, avgHr its average heart rate, and for a run paceSecPerKm and for a swim secPer100m. That is all that is known of those sessions, so say nothing of how heavy or hard they were beyond it. brief.training.week.lastWeek, when present, is the layout you proposed for last week and they accepted, with what their record shows they did, by day and by kind in minutes, and, on each day they did something, sessions listing each session as soFar does: what they did differently is what happened, and is not to be blamed or made up. brief.training.week.conversation, when present, is what has been said since your last notes; what they wrote is theirs and dated, and a later statement overrides an earlier one on the same matter.",
  "brief.training.week.usualSessions, when present, is measured from their record: for each kind of training they do, how many sessions a week they usually do (sessionsPerWeek) and how long one usually is (typicalMinutes), over their latest complete weeks. It says what they have done and is not a rule for this week. A kind that is missing has too few sessions in their record to say.",
  "brief.training.week.practice, when present, is what the events this week trains for ask of it, as the sport-frequency and quality-sessions guidelines say; lines say what changes as an event nears. A session serves every event it suits, so a ride is for a 70.3 and for a long ride alike: write each sport once for the week and not once for each goal.",
  "brief.garmin.endsOn, when present, is the day their watch's record ends, because Garmin could not be reached: what they did after it is not known, and is not skipped, so soFar and lastWeek stop there. Say so in reasons.",
  `You decide which sessions go on which days. Prescribe the stimulus first. Include external work. Allow full rests and realistic durations. Weekly and sport estimates are not caps: a small overrun needs no offset. Respect statedWeeklyMinutes, sessionLimits and unavailable days. Avoid abrupt increases from sustained work; explain material departures. A session is never cut down to what is left of its modality's minutes: a lifting session is a whole lifting session, normally close to brief.training.week.usualSessions. A lift the athlete explicitly requires is one movement of a whole session and not a session of its own. No code gives the week a shape. It warns when the week is far over the plan's total. Keep ongoingGoals in the mix beyond blockThrough without a countdown or taper. Use whole minutes from ${MIN_SESSION_MINUTES} to ${MINUTES.max} (swims up to ${MAX_SESSION_MINUTES}). At most ${MAX_PROGRAM_WORKOUTS_PER_DAY} calendar workouts per day including held runs; a brick uses both slots. Swims and other held work are separate, ${MAX_SESSIONS_PER_DAY} entries total per day. Use only available catalog exercises and no percentage loads.`,
  `Strength, HYROX and mobility workouts use catalog parts in order, never steps. Use 1–${MAX_SETS_OR_ROUNDS} whole sets or circuit rounds, at most ${SECONDS.max} seconds or ${METRES.max} whole metres per set. At most ${MAX_WORKOUT_ITEMS} sets and cardio parts after expanding rounds, allowing ${MAX_WARMUP_SETS} warm-ups per main lift. A ride or a run of yours has one part and nothing else: a cardio part on a catalog movement whose modality is cycling for a ride and running for a run. Include warm-up and cool-down in intervals. Use whole seconds or metres, 1–${MAX_CARDIO_REPEATS} repeats of the entire list; include repeats in duration and distance (at most ${KM.max} km). A swim has 1 to ${MAX_STEPS} steps of at most ${STEP_CHARS} characters. A held session has neither parts nor steps.`,
  MOVEMENT_FORMAT,
  CIRCUIT_AND_CARDIO_FORMAT,
  `Keep days under ${MAX_LAYOUT_BYTES} UTF-8 bytes. Use up to ${WORKOUT_CUE_CHARS} characters per note, interval label or circuit name; keep exercise cues and conditions with the workout, not in reasons.`,
  'In a session\'s parts a movement\'s role can also be "warmup": what prepares for the work and is not work itself, which is the drills that get the body ready and an easier version of a lift that comes later in the session (the bodyweight version before the weighted one). Write them first, in the order they are done, and mark each one. Never write warm-up sets of a lift that you also give working sets of: the application adds the athlete\'s own ramp before every main lift, and a ramp you write is left out. The session reads warm-up, main lifts, accessories: "main" is only the one or two lifts the session is built around, and "accessory" is all the rest, supplemental volume included.',
  `brief.training.week.ahead, when present, is the plan's next weeks: each with its kind, its minutes by modality and its total, and event when one falls in it. Check progress.lifts. A lift whose reading is falling is held at what it was last taken to and not raised. Follow the intent, levers and main lifts of brief.training.week.block when under way. For brief.training.week.newBlock choose block.weekCount from 2 through newBlock.weeks.length to suit the stimulus and review; keep those week kinds, including any lighter weeks within it. Give one short lever per sport you set: what rises or stays level. In block.intent give purpose, stimulus, expectedResponse and criteria in under 200 characters each. Choose a comparison available from the logs. Use conversation.blockReview as advice, not evidence or approval.`,
  "Use slugs from the catalog field (each line is slug|pattern|equipment|modality) and only available equipment. Respect limitations. Only if a specific strength exercise is needed and absent, propose its full name as a lowercase hyphenated slug for review. brief.training.week.lastDone, when present, is what their record shows they last did of a movement, by slug, over the last ten weeks: on is the day, sets and reps are the working sets at topKg in that session (reps is missing when they were logged by time or distance), and heaviestKg is the heaviest working set in the window. It is what they did, and not what they can do. Work a load in kilograms out from lastDone, rounded to 2.5 kg, and give RIR for bodyweight, light or unlogged movements; never a percentage. A movement with no entry in lastDone, or no lastDone at all, has no load in kilograms. The exercises of a session add up to its minutes, rests and warm-up included, and its title is a short name: the detail lives in the parts or the steps.",
  "For main rep-based lifts in brief.training.week.strengthLoading.targets, omit load only to use the saved 1RM target with referenceReps or fewer. If that would raise a falling lift, or the athlete needs lighter work or more reps, give a lower weight based on lastDone or use RIR. Explain the adjustment in notes. Do not schedule a max test.",
  `Guidelines are what coaches do, and a guide and not a rule: ${guidelineLines().join(" ")} brief.garmin.recent, when present, is the athlete's own record the guidelines are measured against: weeklyMinutes is each of their last eight complete weeks in minutes, oldest first, biggestWeekMinutes is the biggest of them, longestRunMinutes is their longest run of the last thirty days (null when they had none), and weeksWithoutLighter is how many weeks in a row before this one were not a lighter week (null when their record does not say). You may lay out a week that departs from a guideline when what they told you, their record or the plan's week calls for it, and code does not refuse it. Code checks every layout against the guidelines and shows the athlete each one it departs from. For each departure add an entry to departures: the guideline's id and a short reason in the second person that says what rests on it. A departure with no entry is shown to the athlete without a reason; a run that someone else sets is shown with the figures and no reason asked for.`,
  "A brick is a ride followed straight away by a run on the same day: write it as the ride and then the run, two sessions in that order, the run with \"brick\": true, each with its own title, minutes and detail. A brick is read as one session when the day's busyness and spacing are counted. Whether a week has one, and how long and how hard its two parts are, is yours to decide from the athlete's event, their record and what they told you. A triathlon in events carries its course (the swim in metres, the ride and the run in kilometres, and where each length comes from) or says it is not known: a length that is not known is never assumed, and the race is never described as one they can or cannot do.",
  'Reply {"days": {"Mon": [session], "Tue": [session], "Wed": [session], "Thu": [session], "Fri": [session], "Sat": [session], "Sun": [session]}, "reasons": string[], "departures": [{"guideline": string, "why": string}], "block": {"weekCount": integer, "levers": [{"modality": string, "lever": string}], "intent": {"purpose": string, "stimulus": string, "expectedResponse": string, "criteria": string}} (only when brief.training.week.newBlock is present)}. Every day is a key, and a day with no session is []. A session is {"modality": "strength" | "run" | "hyrox" | "swim" | "mobility" | "bike", "title": string, "minutes": integer, "intensity": "easy" | "moderate" | "hard", "note": string (optional), "held": true (only for a session someone else sets, as described above), "brick": true (only on a run that follows a ride straight away on the same day, listed right after it), "parts": [part] (your non-swim workouts), "steps": [string] (your swims only)}. "title" says what the session is in a few words; "note" is one short line about it, only when it needs one.',
  '"reasons" are two or three short statements the athlete reads, one string each: what this week is for in terms of their goals and the date of their next event, and the choices in it they would otherwise ask about (why a lift or a hard day is on the day it is, why a day is easy or empty, what was left out and why). When the week is lighter or heavier than they usually do, or sits close to their event, say so and why, and say why a kind of training appears once or not at all when they would expect more of it. Say it the way you would say it out loud to the person you train, in the second person: name a session by its day and what it is, and give what they did lately or told you as the reason ("you lifted on Monday, so Thursday is your lower-body day"), never how many minutes were left. When brief.training.week.plan.kind is not build, say first what kind of week it is and what that means for this week, in your own words. Never describe how the week was worked out: no plan, target, held, ramp, limit, bound, quota, budget, "asked for" or "came to", nothing of how minutes were split or counted, no "the watch shows", and no studies, papers or guidelines by name. A figure is in a reason only when it helps them decide something, and says what it rests on: what they told you, their record, a sum of those, or an assumption. Leave reasons [] only when nothing in the week needs saying, and give one when the week is empty. A reason is a statement about the layout of this week: it asks the athlete nothing and tells them nothing to do. Never say what they can or cannot do at an event. Nothing about sleep, heart rate variability, resting heart rate or stress is in what you were given: do not say how they feel or recover, which is theirs to say. No encouragement for its own sake, and no number that is not in the payload or a sum of numbers that are. Say nothing in reasons about how the layout is made or kept. "departures" is [] when the week departs from no guideline.',
].join("\n");

export const WEEK_LAYOUT_TASK = "Lay out the athlete's coming week, as the system instructions describe.";

/** At most this many of the reasons an answer was not used go back to the coach, each clipped: they are the code's words for what could not be built, and a long list is a model that is off its form. */
export const RETRY_REASONS = 6;
export const RETRY_REASON_CHARS = 160;

/** The task when the coach is asked again, with what was wrong with its last answer, which it is not shown: only the checks' own reasons, never the athlete's words. */
export function retryTask(reasons: readonly string[]): string {
  const given = reasons.slice(0, RETRY_REASONS).map((reason) => reason.slice(0, RETRY_REASON_CHARS).replace(/[.\s]+$/, "")).join("; ");
  return `${WEEK_LAYOUT_TASK} Your last answer could not be used: ${given}. Lay the week out again so that none of this is so.`;
}

/** What the layout is told of how the athlete's runs are set, when someone else sets them: who, the days and kinds the athlete said or their record shows, and what they told the coach of the runs of this week's days. */
export type ExternalRuns = { source?: string; days: readonly Day[]; stated: readonly { day: Day; kind: string | null }[]; told?: readonly { day: Day; text: string }[]; /** The days among `days` that only their record suggests: neither said by the athlete nor a run they told of. */ guessed?: readonly Day[] };

export type LayoutBriefInput = {
  changedSinceApproval?: string[];
  coachRunning?: import("./athlete-skeleton").CoachRunning;
  completedToday?: readonly CoachSession[];
  alreadyScheduled?: NonNullable<ReturnType<typeof preservedWeek>>["kept"];
  completedRunsToday?: readonly CoachSession[];
  remainingRunMinutes?: number;
  postRace?: import("./post-race").PostRace;
  rebuildReview?: ReturnType<typeof import("./rebuild-review").rebuildReview>;
  completedWork?: ReturnType<typeof import("./strength-work").completedWork>;
  decisionHistory?: ReturnType<typeof import("./planning-checks").decisionHistory>;
  eventWork?: ReturnType<typeof import("./practice").eventWorkToReview>;
  raceReviews?: import("./competition-review").RacePlanning;
  reviewRace?: boolean;
  raceFocus?: import("./roadmap-candidate").PhaseIntent["raceFocus"];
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
  /** Modalities the athlete has assigned elsewhere, with only known days and stated or measured weekly volume. */
  externalPrograms?: readonly ExternalProgramFact[];
  /** The swims of an active swimming plan that covers the week, which the coach places the week around; null or absent when none does. */
  swimPlan?: SwimPlanWeek;
  poolStrategy?: import("./swim-choice").SwimAllocation & { dates: string[] };
  program?: readonly ProgramFacts[];
  programDays?: readonly ProgramDays[];
  /** Their usual days from their record: watch data, so it goes with the Garmin consent. */
  usualDays?: UsualDays | null;
  /** How many sessions of each kind they usually do in a week and how long one runs, from their record: what a whole session is for them. Watch data, so it goes with the Garmin consent. */
  usualSessions?: UsualSessions | null;
  /** What they did on the days of the week that have gone by, when the week has begun: each session as the coach is given it (`CoachSession`). */
  soFar?: readonly { day: Day; date: string; did: Partial<Record<Modality, number>>; sessions?: readonly CoachSession[] }[];
  /** The layout they accepted for last week against what they did. */
  lastWeek?: LayoutVsLived | null;
  earlierPractice?: ReturnType<typeof import("./layout-lived").earlierPractice>;
  conversation?: Conversation | null;
  /** What their record shows they last did of the movements the coach may choose from: the loads in kilograms of a layout are worked out from it. */
  lastDone?: LastDoneMap;
  strengthLoading?: StrengthLoading;
  /** Their own recent record that the guidelines are measured against; watch data, so it goes with the Garmin consent. */
  recent?: RecentFacts | null;
  /** What their runs on each day were over the last weeks (`run-kind.ts`), when someone else sets their runs: derived from the watch and its heart rate, so it goes with the Garmin consent. */
  runsByDay?: Partial<Record<Day, ObservedDay>> | null;
  /** Lift trends and compact watch response, not the full weekly load series. */
  progress?: ModalityProgress | null;
  /** The block under way for the week: where the week is in it, what it says rises and its lifts. */
  block?: Block | null;
  /** What the week owes the events it trains for: the least sessions of each sport, the least hard sessions, and what changes as each event nears (`practice.ts`). */
  practice?: (Practice & { revisit?: ReturnType<typeof import("./practice").practiceToRevisit> }) | null;
  /** The weeks of the block this week begins, when none is under way and the season has one to give: the coach is asked to say what rises across them. */
  newBlock?: readonly BlockWeek[];
  /** The day the watch's record ends when Garmin could not be reached for it: what they did after it is not known. */
  garminEndsOn?: string;
};

/** How many of the plan's weeks after this one the coach is shown. */
export const AHEAD_WEEKS = 3;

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

export function layoutGoals(events: Revision["facts"]["events"], weekStart: string) {
  return {
    ongoing: events.filter(event => isOngoingGoal(event) && (!event.from || event.from <= weekStart)),
    dated: events.filter(event => !isOngoingGoal(event) && event.date >= weekStart).slice(0, 3),
  };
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
  const sessionLimits = input.sessionLimits.flatMap((limit) => {
    const { modality, maxMinutes, from, until } = limit;
    if (!from && !until) return [{ modality, maxMinutes, ...(limit.days && { days: limit.days }) }];
    const applying = days.filter(({ day, date }) => date >= today && limitOn([limit], limit.modality, day, date) !== null);
    return applying.length ? [{ modality, maxMinutes, ...(from && { from }), ...(until && { until }), days: applying.map(({ day }) => day) }] : [];
  });
  const held = head.facts.held && Object.values(head.facts.held).some((minutes) => (minutes ?? 0) > 0) ? minutesOf(head.facts.held) : null;
  const goals = layoutGoals(head.facts.events, weekStart);
  const ongoingGoals = goals.ongoing.map(ongoingGoalBrief);
  const events = goals.dated.map((event) => ({
    ...(event.name !== undefined ? { name: event.name } : {}), date: event.date, kind: event.kind, ...eventBrief(event), priority: event.priority, daysAway: daysBetweenYmd(today, event.date), ...(event.date <= end ? { inWeek: true } : {}),
  }));
  const runs = input.externalRuns;
  const keySessions = keySessionBrief(head);
  const keysFor = (date: string, optionalRide: boolean) => {
    const { longRideMinutes, ...other } = keySessions.get(date) ?? {};
    if (longRideMinutes === undefined) return other;
    return { ...other, ...(optionalRide ? { optionalLongRideMinutes: longRideMinutes } : { longRideMinutes }) };
  };
  const ahead = head.skeleton.weeks.filter((entry) => entry.weekStart > weekStart).slice(0, AHEAD_WEEKS).map((entry) => {
    const options = optionalForWeek(head.intents, entry.weekStart);
    return { weekStart: entry.weekStart, kind: entry.kind, minutes: minutesOf(entry.minutes), total: entry.total, ...options,
      ...keysFor(entry.weekStart, !!options.optional?.includes("bike")),
      ...(entry.race ? { event: true } : {}) };
  });
  const shownProgress = input.progress ? progressForBrief(input.progress) : {};
  const response = prescriptionResponse(input.progress);
  const performance = performanceFigures(input.progress);
  const underWay = input.block ? underWayOf(input.block, weekStart) : null;
  // What the season drew for the phase this week is in: its aim and what it keeps over the others. The coach's own earlier statement, and not a quota.
  const phase = head.intents.find((intent) => intent.from <= weekStart && weekStart <= intent.until);
  const decisions = decisionsFor(head.intents, weekStart);
  const discretionary = discretionarySports(decisions);
  const followUps = followUpsFor(head.intents, weekStart);
  const { conversation } = decisionReferences(input.decisionHistory, input.conversation);
  const strengthDetail = !head.facts.externalPrograms?.some((entry) => entry.modality === "strength") && strengthDetailDue(decisions);
  const last = input.lastWeek;
  const progression = week?.kind === "build" && !week.race && last && last.weekStart === addDaysToYmd(weekStart, -7)
    && !input.garminEndsOn && today <= weekStart ? MODALITIES.flatMap((modality) => {
      const prior = last.week[modality];
      if (modality === "strength" || discretionary.has(modality) || !prior || prior.layout === null || !nearOrAboveTime(prior.did, prior.layout) ||
        week.minutes[modality] <= Math.max(prior.did, prior.layout) ||
        input.decisionHistory?.some((row) => row.weekStart === last.weekStart && row.decision.modality === modality &&
          row.decision.metric !== "minutes" && row.decision.metric !== "optional" && row.logged.status !== "fulfilled")
        || (modality === "run" && runs) || (modality === "swim" && input.swimPlan)
        || input.externalPrograms?.some((program) => program.modality === modality)) return [];
      return [{ modality, previousWeek: last.weekStart, loggedMinutes: prior.did, previousLayoutMinutes: prior.layout,
        plannedMinutes: week.minutes[modality], basis: "accepted build week vs logged training" }];
    }) : [];
  const reviewEffort = input.garminEndsOn ? [] : MODALITIES.flatMap((modality) => {
    const signal = higherReportedEffort(input.progress, modality);
    return signal ? [signal] : [];
  });
  return {
    kind: "week-layout",
    training: {
      ...figures([...plannedFigures(week ? [{ ...week, optional: [...discretionary] }] : []), ...liftFigures(input.progress)]),
      week: {
        ...(!runs && input.coachRunning && { running: { ...input.coachRunning.training,
          ...(input.completedRunsToday && { completedRunsToday: input.completedRunsToday, remainingRunMinutes: input.remainingRunMinutes }) } }),
        today, weekStart, firstDay, days,
        ...(input.completedToday?.length && { completedToday: input.completedToday }),
        ...(input.alreadyScheduled?.length && { alreadyScheduled: input.alreadyScheduled }),
        ...(input.changedSinceApproval && { changedSinceApproval: input.changedSinceApproval }),
        ...(input.postRace ? { postRace: input.postRace } : {}),
        ...(input.rebuildReview ? { rebuildReview: input.rebuildReview } : {}),
        ...(input.completedWork?.length ? { completedWork: input.completedWork } : {}),
        ...(decisions.length ? { decisions } : {}),
        ...(followUps.length ? { followUps: { observeDuringPlannedWork: followUps } } : {}),
        ...(strengthDetail ? { strengthDetailDue: strengthDetail } : {}),
        ...(input.decisionHistory?.length ? { decisionHistory: input.decisionHistory } : {}),
        ...(input.eventWork?.length ? { eventWork: input.eventWork } : {}),
        ...(input.raceReviews?.length ? { raceReviews: input.raceReviews } : {}),
        ...(input.reviewRace ? { reviewRace: true } : {}),
        ...(input.raceFocus ? { raceFocus: input.raceFocus } : {}),
        ...(progression.length ? { progression } : {}),
        ...(week ? { plan: { kind: week.kind, minutes: minutesOf(week.minutes), total: week.total,
          ...(discretionary.size ? { optional: [...discretionary] } : {}),
          ...keysFor(weekStart, discretionary.has("bike")),
          ...(week.race ? { event: true } : {}) } } : {}),
        ...(phase ? { season: { phase: phase.role, aim: phase.objective, ...(phase.protect && phase.protect.length > 0 ? { protects: phase.protect } : {}) } } : {}),
        ...(input.usualSessions ? { usualSessions: { weeksRead: input.usualSessions.weeks, ...Object.fromEntries(Object.entries(input.usualSessions.kinds).map(([kind, usual]) => [kind, { sessionsPerWeek: usual.perWeek, typicalMinutes: usual.minutes }])) } } : {}),
        ...(Object.keys(cannot).length > 0 ? { cannot } : {}),
        ...(sessionLimits.length > 0 ? { sessionLimits } : {}),
        ...(input.statedWeeklyMinutes !== undefined ? { statedWeeklyMinutes: input.statedWeeklyMinutes } : {}),
        ...(input.poolStrategy && { poolStrategy: input.poolStrategy }),
        ...(held ? { held } : {}),
        ...(runs ? { runs: { setElsewhere: true, ...(runs.source ? { by: runs.source } : {}), days: runs.days, ...(runs.guessed && runs.guessed.length > 0 ? { guessed: runs.guessed } : {}), ...(runs.stated.some((run) => run.kind) ? { kinds: Object.fromEntries(runs.stated.filter((run) => run.kind).map((run) => [run.day, run.kind])) } : {}), ...(runs.told && runs.told.length > 0 ? { told: runs.told } : {}) } } : {}),
        ...(input.externalPrograms && input.externalPrograms.length > 0 ? { externalPrograms: input.externalPrograms.map(({ modality, days, minutesPerWeek, basis }) => ({ modality, ...(days ? { days } : {}), ...(minutesPerWeek !== undefined ? { minutesPerWeek } : {}), volumeBasis: basis })) } : {}),
        ...(input.swimPlan ? { swims: { setBy: "the athlete's swimming plan", sessions: input.swimPlan.sessions.map(({ day, date, title, minutes, intensity, lines, retainedSwim }) =>
          ({ day, date, title, minutes, intensity, lines, ...(retainedSwim && { bookingConflict: true }) })) } } : {}),
        events,
        ...(ongoingGoals.length ? { ongoingGoals } : {}),
        ...(input.program && input.program.length > 0 ? { program: input.program } : {}),
        ...(input.programDays && input.programDays.some((entry) => Object.keys(entry.days).length > 0) ? { programDays: input.programDays } : {}),
        ...(input.soFar && input.soFar.length > 0 ? { soFar: input.soFar } : {}),
        ...(input.lastWeek ? { lastWeek: input.lastWeek } : {}),
        ...(input.earlierPractice?.length ? { earlierPractice: input.earlierPractice } : {}),
        ...(conversation ? { conversation } : {}),
        ...(input.lastDone && Object.keys(input.lastDone).length > 0 ? { lastDone: input.lastDone } : {}),
        ...(input.strengthLoading ? { strengthLoading: input.strengthLoading } : {}),
        ...(ahead.length > 0 ? { ahead } : {}),
        ...(input.practice ? { practice: input.practice } : {}),
        ...(shownProgress.training ? { progress: shownProgress.training } : {}),
        ...(underWay ? { block: underWay } : input.newBlock && input.newBlock.length >= MIN_BLOCK_WEEKS ? { newBlock: { weeks: input.newBlock.map((entry) => entry.kind) } } : {}),
      },
    },
    ...(response.health ? { health: { progress: response.health, ...figures(performance.health) } } : {}),
    ...(response.garmin || reviewEffort.length || input.usualDays || input.recent || input.garminEndsOn || input.coachRunning?.garmin || (input.runsByDay && Object.keys(input.runsByDay).length > 0)
      ? { garmin: { ...figures(performance.garmin), ...(reviewEffort.length ? { reviewEffort } : {}),
        ...(!runs && input.coachRunning?.garmin && { running: input.coachRunning.garmin }),
        ...(response.garmin ? { progress: response.garmin } : {}), ...(input.usualDays ? { usualDays: input.usualDays } : {}), ...(input.recent ? { recent: input.recent } : {}), ...(input.runsByDay && Object.keys(input.runsByDay).length > 0 ? { runsByDay: input.runsByDay } : {}), ...(input.garminEndsOn ? { endsOn: input.garminEndsOn } : {}) } } : {}),
  };
}

/* ─────────── what the coach answered ─────────── */

/** A session as the coach wrote it, before its kind, length and hardness are checked: what is refused is named, and so it has to be kept to be named. */
export type DraftSession = { modality: unknown; title: string; minutes: unknown; intensity: unknown; note?: string; held?: true; setBy?: "swim_plan"; swimTimeUnknown?: true; retainedSwim?: LayoutSession["retainedSwim"]; metres?: number; brick?: true; parts?: CoachPart[]; steps?: string[] };
export type DraftLayout = { days: Record<string, DraftSession[]>; reasons: string[]; evidence?: Evidence[]; racePractice?: RacePractice; /** Why the week departs from a guideline, by guideline; each is shown with the finding it answers. */ departures?: Departure[]; /** What the coach said rises across the block the week begins, as it was written: read by `readBlock`, and never a reason to refuse the layout. */ block?: unknown };

/**
 * The coach's answer as far as it is a layout at all: a `days` object of lists of sessions each with a title. Keys it was not asked for are ignored. An answer that is not that is
 * reported and not repaired; what the sessions are, and whether they hold, is for `checkLayout`. The parts of a session must be a list of parts of a known kind, and its steps a list of at most eight lines of text.
 */
export function parseWeekLayout(reply: string, brief?: SpecialistBrief): { draft: DraftLayout } | { errors: string[] } {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) return { errors: ["The reply holds no layout."] };
  let raw: unknown;
  try { raw = JSON.parse(reply.slice(start, end + 1)); } catch { return { errors: ["The reply is not valid JSON."] }; }
  if (!isRow(raw)) return { errors: ["The reply is not an object."] };
  if (!isRow(raw["days"])) return { errors: ["The layout has no days."] };
  const { errors, render, tryRender, evidence } = renderer(brief);
  const days: DraftLayout["days"] = {};
  for (const [name, sessions] of Object.entries(raw["days"])) {
    if (sessions === null || sessions === undefined) continue;
    if (!Array.isArray(sessions)) { errors.push(`${clip(name, 12)} is not a list of sessions.`); continue; }
    days[name] = sessions.flatMap((entry, index): DraftSession[] => {
      const title = isRow(entry) ? textOf(entry["title"], TITLE_CHARS) : null;
      const where = `${clip(name, 12)} session ${index + 1}`;
      if (!isRow(entry) || !title) { errors.push(`${where} has no title.`); return []; }
      if (entry.note != null && typeof entry.note !== "string") errors.push(`${where}: write the session note as text.`);
      const note = typeof entry.note === "string" ? render(entry.note, `days.${name}.${index}.note`).trim() : "";
      if (note.length > WORKOUT_CUE_CHARS) errors.push(`${where}: shorten the session note to ${WORKOUT_CUE_CHARS} characters.`);
      const given = entry["parts"] === null ? undefined : entry["parts"];
      const parts = readParts(given);
      for (const problem of parts.problems) errors.push(`${where}: ${problem.detail}`);
      const steps = readSteps(entry["steps"]);
      if ("error" in steps) errors.push(`${where}: ${steps.error}`);
      return [{
        modality: entry["modality"], title, minutes: entry["minutes"], intensity: entry["intensity"], ...(note ? { note } : {}), ...(entry["held"] === true ? { held: true as const } : {}), ...(entry["brick"] === true ? { brick: true as const } : {}),
        ...(given !== undefined ? { parts: parts.parts } : {}), ...("steps" in steps && steps.steps ? { steps: steps.steps } : {}),
      }];
    });
  }
  if (errors.length > 0) return { errors };
  // Reserve space and references for the required application before optional explanations.
  const week = isRow(brief?.training) ? brief.training.week : null;
  let racePractice: RacePractice | undefined;
  let application: string | undefined;
  if (isRow(week) && week.reviewRace === true) {
    const use = raw.raceApplication;
    const why = isRow(use) && typeof use.why === "string" && use.why.trim();
    if (!isRow(use) || !why) return { errors: ["Explain the race application or why it is deferred."] };
    let prefix = "";
    if (use.defer !== true) {
      const day = DAYS.find((key) => key === use.day);
      const matching = day && days[day]?.filter((session) => session.title === use.title && !session.held && !(session.modality === "swim" && week.swims));
      if (!day || matching?.length !== 1) return { errors: ["Link raceApplication to one of your own sessions by day and exact title, or defer it."] };
      if (week.raceFocus && (typeof use.partSlug !== "string" || !matching[0]!.parts?.some((part) =>
        part.kind === "circuit" ? part.movements.some((move) => move.slug === use.partSlug) : part.slug === use.partSlug))) {
        return { errors: ["Link the accepted priority to an exercise or interval in the selected session using partSlug, or defer it."] };
      }
      prefix = `${DAY_NAME[day]} · ${matching[0]!.title}: `;
      racePractice = { day, title: matching[0]!.title, ...(week.raceFocus && typeof use.partSlug === "string" ? { partSlug: use.partSlug } : {}) };
    } else racePractice = { defer: true };
    application = `${prefix}${render(why, "raceApplication.why", MAX_REASON_CHARS)}`;
    if (application.length > MAX_REASON_CHARS) return { errors: ["Shorten raceApplication."] };
  }
  if (errors.length) return { errors };
  const reasons: string[] = [];
  for (const line of Array.isArray(raw.reasons) ? raw.reasons : [raw.reasons]) {
    if (reasons.length >= MAX_REASONS_KEPT - (application ? 1 : 0)) break;
    if (typeof line !== "string" || !line.trim()) continue;
    const reason = tryRender(line.trim(), `reasons.${reasons.length}`);
    if (reason) reasons.push(reason);
  }
  if (application) reasons.push(application);
  const departures: Departure[] = [];
  for (const entry of departuresOf(raw.departures)) {
    const why = tryRender(entry.why, `departures.${departures.length}.why`, MAX_DEPARTURE_CHARS);
    if (why) departures.push({ ...entry, why });
  }
  return { draft: { days, reasons, ...(racePractice ? { racePractice } : {}), ...(evidence.length ? { evidence } : {}), ...(departures.length > 0 ? { departures } : {}), ...(raw["block"] !== undefined && raw["block"] !== null ? { block: raw["block"] } : {}) } };
}

/** The departures the coach gave: an entry for a guideline that exists with a reason in words. An entry that is neither is left out and not an error, since what it answers is then shown without a reason; a guideline has one. */
function departuresOf(value: unknown): Departure[] {
  if (!Array.isArray(value)) return [];
  const out: Departure[] = [];
  for (const entry of value) {
    if (!isRow(entry) || !isGuidelineId(entry["guideline"]) || out.some((kept) => kept.guideline === entry["guideline"])) continue;
    const why = typeof entry["why"] === "string" ? entry["why"].trim() : "";
    if (why && why.length <= MAX_DEPARTURE_CHARS) out.push({ guideline: entry["guideline"], why });
  }
  return out;
}

/** Whether a stored session is one the swimming plan sets: a held swim marked so. The mark is only ever put on by code, never read from what the coach wrote. */
const planSwimEntry = (entry: Row, kind: Modality): boolean => entry["setBy"] === "swim_plan" && entry["held"] === true && kind === "swim";

/** Keep executable parts on read-back, falling back to steps for historical runs and rides. */
function detailKept(entry: Row, kind: Modality): Pick<LayoutSession, "parts" | "steps"> {
  if (entry["held"] === true && !planSwimEntry(entry, kind)) return {};
  if (kind === "strength" || kind === "hyrox" || (kind !== "swim" && Array.isArray(entry["parts"]) && entry["parts"].length > 0)) {
    if (!Array.isArray(entry["parts"])) return {};
    const cleaned = cleanParts(entry["parts"]);
    return "parts" in cleaned && cleaned.parts.length > 0 ? { parts: cleaned.parts } : {};
  }
  const read = readSteps(entry["steps"]);
  return "steps" in read && read.steps && read.steps.length > 0 ? { steps: read.steps } : {};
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
      const untimed = planSwimEntry(entry, entry.modality as Modality) && entry.swimTimeUnknown === true && minutes === 0;
      if (typeof minutes !== "number" || !Number.isInteger(minutes) || (!untimed && minutes < MIN_SESSION_MINUTES) || minutes > sessionMax(entry["modality"])) return null;
      const note = textOf(entry["note"], WORKOUT_CUE_CHARS);
      const brick = entry["brick"] === true && entry["modality"] === "run" && read.at(-1)?.modality === "bike";
      const retained = entry.retainedSwim;
      const retainedSwim = isRow(retained) && typeof retained.id === "string" && typeof retained.revision === "number" &&
        typeof retained.unavailable === "boolean" && (retained.limit === null || typeof retained.limit === "number")
        ? { id: retained.id, revision: retained.revision, unavailable: retained.unavailable, limit: retained.limit } : undefined;
      read.push({
        modality: entry["modality"] as Modality, title, minutes, intensity: entry["intensity"] as Intensity, ...(note ? { note } : {}), ...(entry["held"] === true ? { held: true as const } : {}), ...(brick ? { brick: true as const } : {}),
        ...(planSwimEntry(entry, entry["modality"] as Modality) ? { setBy: "swim_plan" as const,
          ...(untimed && { swimTimeUnknown: true }),
          ...(retainedSwim && { retainedSwim }),
          ...(typeof entry.metres === "number" && Number.isFinite(entry.metres) && entry.metres > 0 ? { metres: entry.metres } : {}) } : {}),
        ...detailKept(entry, entry["modality"] as Modality),
      });
    }
    days[day] = read;
  }
  const reasons = value["reasons"].flatMap((reason) => textOf(reason, MAX_REASON_CHARS) ?? []).slice(0, MAX_REASONS_KEPT);
  const evidence = storedEvidence.safeParse(value.evidence);
  const use = value.racePractice;
  let racePractice: RacePractice | undefined;
  if (isRow(use)) {
    const day = DAYS.find((key) => key === use.day);
    if (use.defer === true) racePractice = { defer: true };
    else if (day && typeof use.title === "string" && days[day].some((session) => session.title === use.title && !session.held)) {
      racePractice = { day, title: use.title, ...(typeof use.partSlug === "string" ? { partSlug: use.partSlug } : {}) };
    }
  }
  const review = movementReviewSchema.optional().safeParse(value.movementReview);
  if (!review.success) return null;
  return { weekStart: value["weekStart"], days, reasons,
    ...(review.data && { movementReview: review.data, departures: departuresOf(value.departures) }),
    ...(racePractice ? { racePractice } : {}), ...(evidence.success ? { evidence: evidence.data } : {}), ...(typeof value["runBasis"] === "string" ? { runBasis: value["runBasis"] } : {}) };
}

/* ─────────── what code holds the layout to ─────────── */

/** A layout is made for the plan as it stands and the week it starts with: it holds only while the plan's first week is still this one, on this revision. */
export const weekBasisOf = (head: { id: string; facts: { start: string } }): string => `${head.id}:${head.facts.start}`;

/** A draft belongs only to the revision it was written for. Approval is history. */
export function currentLayouts<T extends KeptLayout>(layouts: readonly T[], head: Revision) {
  const basis = weekBasisOf(head);
  return layouts.filter((entry) => entry.status === "approved" ||
    (entry.status === "pending" && entry.weekStart === head.facts.start && entry.basis === basis));
}

/** What the athlete stated, and the plan's week for the conventions to read the layout against. */
export type LayoutFacts = {
  weekStart: string;
  /** The athlete's own day: a session before it is refused. Absent when the layout is only held to what they stated. */
  today?: string;
  unavailable: readonly Unavailable[];
  sessionLimits: readonly SessionLimit[];
  /** Someone else sets the athlete's runs: a run the layout writes is refused, and one it places as held, on a day of theirs, is not. */
  externalRuns: boolean;
  /** Modalities assigned elsewhere; placeholders are allowed only with known volume on a listed day. */
  externalPrograms?: readonly ExternalProgramFact[];
  /** The day the week's spacing is read against: whether last week's accepted layout ended on a hard day, so that a hard Monday after it is back to back. Absent when there was none. */
  lastWeekEndedHard?: boolean;
  /** Whether last week's accepted layout ended on a day with heavy leg work, so that a hard run on Monday is the day after it. Absent when there was no such layout. */
  lastWeekEndedHeavyLegs?: boolean;
  /** The days those runs are on, from what the athlete said or their record shows; absent when the day is not checked. */
  runDays?: readonly Day[];
  /** The days of the week the athlete said their runs are on, when someone else sets them: a day that can still be trained and has no such run in the layout is refused, since what they said is not left out. Absent when it is not checked. */
  statedRunDays?: readonly Day[];
  /** The days the athlete told the coach what their run is: a run someone else sets that a day of them has and the layout leaves out is refused, and a brick on a run on a day not among them, which asks them to do what the coach has not seen, is warned of. Absent when it is not checked. */
  toldRunDays?: readonly Day[];
  /** The days among `runDays` that only the athlete's record suggests, which they did not say and told no run for: a run is not required there, and one placed there is warned of as a guess. Absent when none are. */
  guessedRunDays?: readonly Day[];
  /** What is in every week because someone else sets it, by kind: a session of a kind with minutes here may be placed as held. Absent when nothing is. */
  held?: Partial<Record<Modality, number>>;
  /** The plan week's minutes by modality, which the layout is read against for the warnings; none are given when it is not known. */
  planned?: Partial<Record<Modality, number>>;
  /** The longest ride the season has in the week, in minutes, for a week laid out from its start: a layout whose longest ride is well under it is warned of. Absent when the season has none or the rides are someone else's. */
  longRide?: number;
  /** Movements and kinds of work the athlete said they cannot do, in their own words: a session that seems to ask for one is warned of. */
  avoid?: readonly (Trigger & { from?: string; until?: string })[];
  /** Total time available, including external sessions and the days already trained. */
  statedWeeklyMinutes?: number;
  doneMinutes?: Partial<Record<Modality, number>>;
  ranToday?: boolean;
  /** On recheck, elapsed dates contribute actual work, not the old prescription. */
  remainingFrom?: string;
  calendar?: ReturnType<typeof preservedWeek>;
  approvedLifts?: readonly Commitment[];
  completedLiftDays?: readonly Day[];
  /** Only fixed bookings reserve time that is not yet on the calendar. */
  fixedMinutes?: Partial<Record<Modality, number>>;
  /**
   * The movements the parts of a session are checked against: one that is not in it, that cannot be built, that is a percentage, or that matches something in `avoid` on its day is refused (DC-K4: the athlete's own
   * statement is not overruled). Without it the parts are kept as they are given and not checked.
   */
  catalog?: readonly CatalogMovement[];
  /** New runs and rides require a cardio part. Historical layouts may contain steps. */
  requireDetail?: boolean;
  /** What their record shows they last did, by movement: a load in kilograms with nothing logged behind it, or well over the heaviest logged, is warned of. Absent when the record is not given. */
  lastDone?: LastDoneMap;
  strengthLoading?: StrengthLoading;
  /** The athlete's sessions from the watch and the app: the layout is read against the guidelines (`plan-guidelines.ts`) with them. Absent when the record is not given, and then no guideline is checked. */
  history?: readonly HistorySession[];
  /** The lifts whose sets have been falling, with the heaviest top set each was last taken to: one taken above it is warned of. */
  fallingLifts?: Readonly<Record<string, number>>;
  /** The main lifts of the block under way for the week, when it has some: a main lift outside them is warned of. */
  blockLifts?: readonly string[];
  /** What the week owes the events it trains for, and the quality runs someone else sets in it: a sport with fewer sessions, or a week with fewer hard ones, is warned of. Absent when no event asks for anything. */
  practice?: GuidelineInput["practice"];
};

export type LayoutCheck = { ok: true; layout: WeekLayout; warnings: string[]; scheduledDays?: WeekLayout["days"] } | { ok: false; reasons: string[] };

/** Whether a session of a kind on a day is one someone else sets: a run when they set the athlete's runs and the day is one of theirs, any other kind when something of it is held in every week. */
function heldOn(facts: Pick<LayoutFacts, "externalRuns" | "runDays" | "held" | "externalPrograms">, kind: Modality, day: Day): boolean {
  if (kind === "run") return facts.externalRuns && (facts.runDays === undefined || facts.runDays.includes(day));
  const external = facts.externalPrograms?.find((program) => program.modality === kind);
  if (external) return (external.minutesPerWeek ?? 0) > 0 && external.days?.includes(day) === true;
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
 * A kept layout still shows the swimmer where a plan swim now conflicts with a stated limit (DC-K4).
 */
export function planSwimConflicts(layout: WeekLayout, facts: Pick<LayoutFacts, "unavailable" | "sessionLimits">): string[] {
  const out: string[] = [];
  DAYS.forEach((day, index) => {
    const date = addDaysToYmd(layout.weekStart, index);
    for (const session of layout.days[day]) {
      if (session.setBy !== "swim_plan") continue;
      if (unavailableOn(facts.unavailable, "swim", date)) out.push(session.retainedSwim
        ? `${DAY_NAME[day]}'s swim is still booked, but you said you can't swim then.`
        : `Your swim plan puts a swim on ${DAY_NAME[day]}, a day you told me you can't train.`);
      const limit = limitOn(facts.sessionLimits, "swim", day, date);
      if (limit !== null && session.minutes > limit) out.push(`Your swim plan has ${DAY_NAME[day]}'s swim at ${minutesText(session.minutes)}, and you told me you can fit in ${minutesText(limit)}.`);
    }
  });
  return out;
}

/** A day's sessions with each brick folded into the ride it follows: one session, as long as the two together and as hard as the harder of them, which is how the day's spacing and its busyness are read. */
export function foldBricks(sessions: readonly LayoutSession[]): LayoutSession[] {
  const out: LayoutSession[] = [];
  for (const session of sessions) {
    const ride = out.at(-1);
    if (session.brick === true && ride?.modality === "bike") out[out.length - 1] = { ...ride, minutes: ride.minutes + session.minutes, intensity: INTENSITIES.indexOf(session.intensity) > INTENSITIES.indexOf(ride.intensity) ? session.intensity : ride.intensity };
    else out.push(session);
  }
  return out;
}

/**
 * What a layout is warned of, never refused for, each as a sentence a coach would say to the athlete: in their own figures, with what it rests on said as the coach's own habit ("I usually stop at 3 in a day") where it is a default with no
 * source, and never as what coaches do or what a study found. In order of what the athlete said, then their own record, then how the days are spaced, then the shape of the days and sessions, and last how far the week is from what the coach had planned.
 * What they said: a session that seems to ask for something they said they cannot do (a match of their words, so it says "may"), and where a
 * swim of the swimming plan meets a day or a limit they gave. Their record (`history`, `lastDone`): a week that departs from a guideline of `plan-guidelines.ts`, with the coach's reason for it when it gave one (`departures`), and a load in kilograms
 * on a movement with no working set logged, which is the coach's guess, or more than double the heaviest, and a week with a session on every day. Spacing: the planner's own checks of one week (`auditPlan`) that need nothing the layout does not hold: hard sessions on consecutive
 * days, two that are not easy in one day, and more than the usual hard sessions in the week. Shape: more than three sessions in a day, a session of more than 240 minutes, and, with the catalog, a session whose exercises do not add up
 * to its minutes. Last: a week more than 10% over the plan's total (the plan's split by modality is a guide, and is not warned of), and, for a week laid out from its start, a longest ride under 80% of the season's. The runs someone else sets are in the plan's minutes and not the
 * layout's, so they are left out of both.
 */
export function layoutWarnings(layout: WeekLayout, facts: Pick<LayoutFacts, "planned" | "externalRuns" | "externalPrograms" | "avoid" | "statedWeeklyMinutes" | "catalog" | "lastDone" | "history" | "fallingLifts" | "blockLifts"> & Partial<Pick<LayoutFacts, "weekStart" | "today" | "unavailable" | "sessionLimits" | "strengthLoading" | "practice" | "longRide" | "toldRunDays" | "guessedRunDays" | "lastWeekEndedHard" | "lastWeekEndedHeavyLegs">>, departures: readonly Departure[] = [], anchored?: ReadonlySet<PartMovement>): string[] {
  const said: string[] = [];
  const record: string[] = [];
  const spacing: string[] = [];
  const shape: string[] = [];
  const against: string[] = [];
  const { planned, externalRuns } = facts;
  const external = new Set((facts.externalPrograms ?? []).map((program) => program.modality));
  const counted = MODALITIES.filter((modality) => !(external.has(modality) || (externalRuns && modality === "run")));
  // From the middle of the week the plan's minutes are what is left of them after what the athlete did.
  const left = facts.today !== undefined && facts.weekStart !== undefined && facts.today > facts.weekStart;
  if (planned && !DAYS.some((day) => layout.days[day].some((session) => session.swimTimeUnknown))) {
    const laid: Partial<Record<Modality, number>> = {};
    for (const day of DAYS) for (const session of layout.days[day]) laid[session.modality] = (laid[session.modality] ?? 0) + session.minutes;
    const planTotal = counted.reduce((sum, modality) => sum + (planned[modality] ?? 0), 0);
    const laidTotal = counted.reduce((sum, modality) => sum + (laid[modality] ?? 0), 0);
    if (laidTotal > planTotal * (1 + WEEK_SLACK)) against.push(`${left ? "The rest of the week is" : "The week is"} ${minutesText(laidTotal)}; I'd planned ${planTotal}.`);
  }
  // A week laid out from its start is read against the season's longest ride in it: a ride someone else sets is not the coach's to plan, and from the middle of the week a ride may be done already.
  if (facts.longRide !== undefined && !left && !external.has("bike")) {
    const longest = Math.max(0, ...DAYS.flatMap((day) => layout.days[day].filter((session) => session.modality === "bike").map((session) => session.minutes)));
    if (longest < facts.longRide * LONG_RIDE_SHORT) against.push(longest === 0 ? `The week has no ride; I'd planned a ${minutesText(facts.longRide)} one.` : `The longest ride is ${minutesText(longest)}; I'd planned ${minutesText(facts.longRide)}.`);
  }
  DAYS.forEach((day, index) => {
    const sessions = layout.days[day];
    const busy = foldBricks(sessions).length;
    if (busy > BUSY_DAY_SESSIONS) shape.push(`${DAY_NAME[day]} has ${busy} sessions. I usually stop at ${BUSY_DAY_SESSIONS} in a day.`);
    if (facts.toldRunDays !== undefined && !facts.toldRunDays.includes(day) && sessions.some((session) => session.brick === true && session.held === true)) shape.push(`${DAY_NAME[day]}'s ride is followed by a run someone else sets, and you haven't told me what it is.`);
    if (facts.guessedRunDays?.includes(day) && sessions.some((session) => session.modality === "run" && session.held === true)) shape.push(`${DAY_NAME[day]}'s run is only where your runs usually are. You haven't said there is one this week.`);
    for (const session of sessions) {
      if (session.minutes > LONG_SESSION_MINUTES) shape.push(`${DAY_NAME[day]}'s ${SESSION_WORD[session.modality]} is ${minutesText(session.minutes)}. I usually stop at ${LONG_SESSION_MINUTES} for a single session.`);
      const date = addDaysToYmd(layout.weekStart, index);
      for (const trigger of facts.avoid ?? []) {
        if ((trigger.from !== undefined && trigger.from > date) || (trigger.until !== undefined && trigger.until < date)) continue;
        const words = [session.title, ...(session.note !== undefined ? [session.note] : []), ...(session.steps ?? []), ...partTexts(session.parts ?? [])];
        if (words.some((text) => mentions(text, trigger))) said.push(`${DAY_NAME[day]}'s "${session.title}" may have ${trigger.label} in it, and you told me you can't do that.`);
      }
      if (facts.catalog && (session.modality === "run" || session.modality === "bike") && session.parts === undefined) {
        const active = (facts.avoid ?? []).filter((trigger) => (trigger.from === undefined || trigger.from <= date) && (trigger.until === undefined || trigger.until >= date));
        const ruled = active.length > 0 ? sportRuledOut(session.modality, facts.catalog, active) : null;
        if (ruled && ruled.ruledOut > 0 && session.held === true) said.push(`${DAY_NAME[day]}'s ${SESSION_WORD[session.modality]} is set by someone else, and you told me you can't do ${ruled.by}, which it can have in it.`);
        else if (ruled && ruled.ruledOut > 0 && ruled.ruledOut < ruled.of) said.push(`${DAY_NAME[day]}'s "${session.title}" lists no movements, so I can't tell whether it has ${ruled.by} in it, and you told me you can't do that.`);
      }
    }
  });
  said.push(...planSwimConflicts(layout, { unavailable: facts.unavailable ?? [], sessionLimits: facts.sessionLimits ?? [] }));
  const catalog = facts.catalog;
  if (catalog) {
    for (const day of DAYS) {
      for (const session of layout.days[day]) {
        if (!session.parts) continue;
        for (const finding of checkSessionPartsOf(session, day, catalog, [])) {
          if (finding.level === "warn" && finding.code === "length_mismatch") shape.push(`${DAY_NAME[day]}'s "${session.title}" is listed at ${minutesText(session.minutes)}, but its exercises add up to about ${estimateMinutes(session.parts, catalog)}.`);
        }
      }
    }
  }
  const week: CoachPlan = {
    goalAssessment: "", assumptions: [], questions: [], phases: [], lifestyle: [], monitoring: [],
    detailedWeeks: [{ weekStart: layout.weekStart, days: Object.fromEntries(DAYS.map((day) => [day, foldBricks(layout.days[day]).map((session): PlanSession => ({ modality: session.modality, title: session.title, minutes: session.minutes, intensity: session.intensity }))])) }],
  };
  // Only the checks of the week's own spacing are asked for: no limit on days or sessions, no races, and nothing of a baseline or a program is assumed. The checks say whether, and the layout says which days.
  const found = new Set(auditPlan(week, {
    planStart: layout.weekStart, races: [], baselineWeekMinutes: null, maxTrainingDays: 7, maxSessionsPerDay: MAX_SESSIONS_PER_DAY, minRunsPerWeek: 0, minSwimsPerWeek: 0, restricted: [], held: [], mustKeep: null, evidence: [],
  }).filter((finding) => finding.scope === "micro").map((finding) => finding.code));
  const hard = DAYS.map((day) => foldBricks(layout.days[day]).some((session) => session.intensity === "hard"));
  if (found.has("hard_back_to_back")) DAYS.forEach((day, index) => { if (hard[index] && hard[index + 1]) spacing.push(`${DAY_NAME[day]} and ${DAY_NAME[DAYS[index + 1]!]} are both hard days, back to back.`); });
  if (facts.lastWeekEndedHard === true && hard[0]) spacing.push("Monday is a hard day straight after the hard Sunday that closed last week.");
  if (found.has("heavy_double")) {
    for (const day of DAYS) {
      const notEasy = foldBricks(layout.days[day]).filter((session) => session.intensity !== "easy" && session.minutes >= DOUBLE_MIN_MINUTES).length;
      if (notEasy > 1) spacing.push(`${DAY_NAME[day]} has ${notEasy} sessions that aren't easy.`);
    }
  }
  // More hard sessions than a week usually has (2, as the planner's audit reads it), allowing the one beyond what the events ask for, such as a hard lift, so that asking for hard cardio is never what makes a week too hard.
  const hardTotal = DAYS.reduce((sum, day) => sum + foldBricks(layout.days[day]).filter((session) => session.intensity === "hard").length, 0);
  if (hardTotal > Math.max(USUAL_HARD_SESSIONS, (facts.practice?.quality ?? 0) + 1)) spacing.push(`This week has ${hardTotal} hard sessions, more than I usually give.`);
  const guidelineNames = new Map((facts.catalog ?? []).map((entry) => [entry.slug, entry.displayName]));
  const findings = guidelineFindings(layout, {
    history: facts.history ?? [], today: facts.today ?? layout.weekStart, ...(facts.catalog ? { catalog: facts.catalog } : {}),
    ...(facts.fallingLifts ? { fallingLifts: facts.fallingLifts } : {}), ...(facts.blockLifts ? { blockLifts: facts.blockLifts } : {}), ...(facts.practice ? { practice: facts.practice } : {}), ...(facts.lastWeekEndedHeavyLegs !== undefined ? { lastWeekEndedHeavyLegs: facts.lastWeekEndedHeavyLegs } : {}), name: (slug) => guidelineNames.get(slug) ?? readableSlug(slug),
  });
  for (const finding of findings) record.push(findingLine(finding, departures));
  if (catalog && facts.lastDone) {
    const names = new Map(catalog.map((entry) => [entry.slug, entry.displayName]));
    const parts = DAYS.flatMap((day) => layout.days[day].flatMap((session) => session.parts ?? []));
    record.push(...loadWarnings(parts, facts.lastDone, (slug) => names.get(slug) ?? readableSlug(slug), LAST_DONE_WEEKS, anchored));
  }
  return [...said, ...record, ...spacing, ...shape, ...against];
}

/** A matching session is not permission to exceed the wave on unrelated sets of the same lift. */
function approvedGroup(item: Commitment, part: PartMovement, kg: number, reps: { min: number; max: number }, referenceReps: number) {
  if (item.slug !== part.slug || (item.restSeconds !== undefined && item.restSeconds !== part.restSeconds)) return false;
  if (item.setPlan) return item.setPlan.some((set) => set.loadKg === kg && set.reps === reps.max);
  if (item.loadKg !== kg) return false;
  if (item.reps === undefined) return reps.max <= referenceReps;
  const approved = authoredRange(item.reps);
  return reps.min >= approved.min && reps.max <= Math.max(referenceReps, approved.max);
}

/**
 * What a session that is not held is, held to what can be built and to what the athlete stated. Refused, with the session named: a kind that has the other kind's detail, one with none when detail is required, a part
 * that is not in the form asked for, more parts or circuit movements than a session may have, a ride that is not one cardio part on a cycling movement (a ride with steps and no part is read as it was), and what the checks of a session's parts fail (an unknown movement, one that cannot be built, a percentage, and a movement that
 * matches something the athlete said they cannot do, on a day it holds for: DC-K4, their statement is not overruled). What the checks only warn of is for `layoutWarnings`.
 */
function detailOf(session: DraftSession, kind: Modality, minutes: number, where: string, date: string, day: Day, facts: LayoutFacts, reasons: string[], anchored: Set<PartMovement>, approved: readonly Commitment[], warnings: string[]): Pick<LayoutSession, "parts" | "steps"> {
  const catalog = facts.catalog;
  if (!catalog) return { ...(session.parts ? { parts: session.parts } : {}), ...(session.steps ? { steps: session.steps } : {}) };
  const required = facts.requireDetail === true;
  const bySlug = new Map(catalog.map((entry) => [entry.slug, entry]));
  const triggers = (facts.avoid ?? []).filter((trigger) => (trigger.from === undefined || trigger.from <= date) && (trigger.until === undefined || trigger.until >= date));
  const refuseFindings = (parts: CoachPart[]): void => {
    for (const finding of checkSessionPartsOf({ modality: kind, title: session.title, minutes, parts }, where, catalog, triggers)) {
      if (finding.level !== "fail") continue;
      reasons.push(finding.code === "limitation" && finding.slug ? `${finding.where}: ${finding.slug} is something the athlete said they cannot do.` : `${finding.where}: ${finding.code}: ${finding.detail}`);
    }
  };
  if (kind === "strength" || kind === "hyrox" || (kind === "mobility" && (required || session.parts?.length))) {
    if (session.steps !== undefined && session.steps.length > 0) reasons.push(`${where}: a ${kind} session has steps, and its exercises go in parts.`);
    if (!session.parts || session.parts.length === 0) {
      if (required) reasons.push(`${where}: no exercises.`);
      return {};
    }
    const cleaned = cleanParts(session.parts, required);
    if ("problem" in cleaned) { reasons.push(`${where}: ${cleaned.problem}.`); return {}; }
    const before = reasons.length;
    refuseFindings(cleaned.parts);
    if (reasons.length > before) return {};
    if (kind === "strength" && facts.strengthLoading) {
      const { percent, targets, referenceReps } = facts.strengthLoading;
      // Apply the usual wave unless this session matches the athlete's dated exception.
      const prescribed = approved.filter((decision) => hasMovement({ parts: cleaned.parts }, decision));
      for (const part of movementsOf(cleaned.parts)) {
        const target = targets[part.slug];
        if (!target || part.role !== "main" || part.reps === undefined || part.seconds || part.metres) continue;
        const proposedKg = loadKg(part.load);
        if (part.load !== undefined && (proposedKg === null || proposedKg < target.kg)) continue;
        const reps = authoredRange(part.reps);
        if (proposedKg !== null && prescribed.some((item) => approvedGroup(item, part, proposedKg, reps, referenceReps))) {
          if (proposedKg > target.kg || reps.max > referenceReps) {
            const name = bySlug.get(part.slug)?.displayName ?? readableSlug(part.slug);
            const warning = `${name}: your approved sets exceed this week’s usual ${target.kg} kg for ${referenceReps} reps based on your saved 1RM.`;
            if (!warnings.includes(warning)) warnings.push(warning);
          }
          continue;
        }
        if (reps.max > referenceReps) {
          reasons.push(`${where}: ${part.slug} at ${target.kg} kg calls for at most ${referenceReps} reps. Reduce reps or prescribe a lighter load or RIR.`);
          continue;
        }
        part.load = `${target.kg} kg`;
        part.notes = [`${percent}% of your saved ${target.oneRmKg} kg 1RM.`, part.notes].filter(Boolean).join(" ");
        if (part.notes.length > WORKOUT_CUE_CHARS) reasons.push(`${where}: shorten ${part.slug} notes to leave room for the prescribed load.`);
        anchored.add(part);
      }
    }
    // A run or a ride written into a session of another kind is still a run or a ride on the day they said they cannot.
    const timedBySport = { run: 0, bike: 0 };
    for (const part of cleaned.parts) {
      if (part.kind !== "cardio") continue;
      const doing = cardioModality(bySlug.get(part.slug)?.modality);
      if (doing !== "run" && doing !== "bike") continue;
      if (unavailableOn(facts.unavailable, doing, date)) reasons.push(`${where}: ${doing === "run" ? "a run" : "a ride"} on a day the athlete said they cannot do it.`);
      timedBySport[doing] += timedWorkSeconds([part]);
    }
    for (const sport of ["run", "bike"] as const) {
      const limit = limitOn(facts.sessionLimits, sport, day, date);
      if (limit !== null && timedBySport[sport] > limit * 60) reasons.push(`${where}: the ${sport} intervals exceed the athlete's ${limit} min limit.`);
    }
    return { parts: cleaned.parts };
  }
  // A ride or a run of the coach's is one cardio part on a cycling or running movement, so that it can be written to the plan and run from the app: its warm-up, its work and its cool-down are the intervals of that one part.
  if ((kind === "bike" || kind === "run") && session.parts !== undefined && session.parts.length > 0) {
    const [noun, movement] = kind === "bike" ? ["ride", "a cycling"] : ["run", "a running"];
    if (session.steps !== undefined && session.steps.length > 0) reasons.push(`${where}: a ${noun} has its detail in one part, and no steps.`);
    const cleaned = cleanParts(session.parts, required);
    if ("problem" in cleaned) { reasons.push(`${where}: ${cleaned.problem}.`); return {}; }
    const [only] = cleaned.parts;
    if (cleaned.parts.length !== 1 || only?.kind !== "cardio" || cardioModality(bySlug.get(only.slug)?.modality) !== kind) {
      reasons.push(`${where}: a ${noun} is one cardio part on ${movement} movement.`);
      return {};
    }
    refuseFindings(cleaned.parts);
    return { parts: cleaned.parts };
  }
  if (session.parts !== undefined && session.parts.length > 0) reasons.push(`${where}: a ${kind} session has parts, and what to do goes in steps.`);
  // A run or a ride with no movement named loads what the movements of its sport load: it is refused when the athlete cannot do any of them, and warned of when they cannot do some (`layoutWarnings`).
  if ((kind === "bike" || kind === "run") && triggers.length > 0) {
    const ruled = sportRuledOut(kind, catalog, triggers);
    if (ruled && ruled.ruledOut === ruled.of) reasons.push(`${where}: ${kind === "run" ? "a run" : "a ride"} is something the athlete said they cannot do.`);
  }
  const steps = session.steps ?? [];
  if (required && (kind === "run" || kind === "bike")) {
    reasons.push(`${where}: write one ${kind} cardio part with intervals, not steps.`);
    return {};
  }
  if (steps.length === 0) {
    if (required) reasons.push(`${where}: no steps.`);
    return {};
  }
  return { steps };
}

/** A fixed booking reserves only the part not already covered by logged or scheduled work of that sport. */
export function weeklyTime(sessions: readonly Pick<LayoutSession, "modality" | "minutes">[],
  facts: Pick<LayoutFacts, "doneMinutes" | "externalPrograms" | "fixedMinutes">) {
  const reserved: Partial<Record<Modality, number>> = {};
  let total = 0;
  for (const kind of MODALITIES) {
    const planned = sessions.filter((session) => session.modality === kind).reduce((n, session) => n + session.minutes, 0);
    const external = facts.externalPrograms?.find((program) => program.modality === kind && program.basis === "stated");
    const accounted = planned + (facts.doneMinutes?.[kind] ?? 0);
    const used = weeklySportMinutes(accounted, external?.minutesPerWeek, facts.fixedMinutes?.[kind]);
    reserved[kind] = used - accounted;
    total += used;
  }
  return { total, remainingFor: (kind: Modality, limit: number) => total > limit ? 0 : limit - total + (reserved[kind] ?? 0) };
}

/**
 * Holds the coach's layout to what the athlete stated and to what can be read at all, and warns, with a note that it has no source, where it is far from the plan's week or its spacing breaks a convention. Refused:
 * a day, kind or hardness that does not exist; minutes outside the supported range; more than six sessions in a day; a session before the athlete's own day; one on a day or of a kind they said they cannot
 * train; one longer than a limit they gave; a run written when someone else sets their runs; a layout with no session and no reason, which is all that is left of an answer that says nothing; and what `detailOf` refuses of
 * what a session is. A session is held only where something is held (`heldOn`); the flag is left off anywhere else, and a held session keeps no detail, since what someone else sets is not seen. An athlete's own statement
 * is not overruled; a convention is only said to be one (DC-K4).
 */
export function checkLayout(draft: DraftLayout, facts: LayoutFacts): LayoutCheck {
  const reasons: string[] = [];
  const counted: string[] = [];
  const anchored = new Set<PartMovement>();
  const liftDays = DAYS.filter((day) => facts.completedLiftDays?.includes(day) ||
    draft.days[day]?.some((session) => session.modality === "strength"));
  const days = {} as Record<Day, LayoutSession[]>;
  for (const day of DAYS) days[day] = [];
  for (const [name, sessions] of Object.entries(draft.days)) {
    const index = DAYS.indexOf(name as Day);
    if (index < 0) {
      if (sessions.length > 0) reasons.push(`"${clip(name, 12)}" is not a day of the week.`);
      continue;
    }
    const day = DAYS[index]!;
    const approved = facts.approvedLifts?.filter((item) => item.modality === "strength" && item.metric === "movement" &&
      (!item.day || item.day === day) && (!item.trainingDay || liftDays[item.trainingDay - 1] === day)) ?? [];
    const date = addDaysToYmd(facts.weekStart, index);
    if (sessions.length > MAX_SESSIONS_PER_DAY) reasons.push(`${day} has ${sessions.length} sessions, at most ${MAX_SESSIONS_PER_DAY}.`);
    if (sessions.length > 0 && facts.today !== undefined && date < facts.today) reasons.push(`${day} is before today.`);
    const built: LayoutSession[] = [];
    sessions.forEach((session, position) => {
      const where = `${day} session ${position + 1}`;
      const modality = session.modality;
      const intensity = session.intensity;
      let minutes = session.minutes;
      const kindOk = typeof modality === "string" && MODALITY_KEYS.includes(modality);
      if (!kindOk) reasons.push(`${where}: "${clip(String(modality), 12)}" is not a kind of training.`);
      const intensityOk = typeof intensity === "string" && INTENSITIES.includes(intensity);
      if (!intensityOk) reasons.push(`${where}: "${clip(String(intensity), 12)}" is not an intensity.`);
      const maxMinutes = sessionMax(modality);
      const untimed = modality === "swim" && session.setBy === "swim_plan" && session.held && session.swimTimeUnknown && minutes === 0;
      const minutesOk = untimed || (typeof minutes === "number" && Number.isInteger(minutes) && minutes >= MIN_SESSION_MINUTES && minutes <= maxMinutes);
      if (!minutesOk) reasons.push(`${where}: minutes are not a whole number from ${MIN_SESSION_MINUTES} to ${maxMinutes}.`);
      if (!kindOk) return;
      const kind = modality as Modality;
      const planSwim = session.setBy === "swim_plan" && session.held === true && kind === "swim";
      const held = planSwim || (session.held === true && heldOn(facts, kind, day));
      if (facts.externalRuns && kind === "run" && !held) reasons.push(`${where}: a run was written, and the athlete's runs are set elsewhere.`);
      if (kind !== "run" && facts.externalPrograms?.some((program) => program.modality === kind) && !held) reasons.push(`${where}: ${kind} was written, and the athlete has assigned it elsewhere.`);
      // A brick is a run, the coach's own or one someone else sets, listed straight after a ride: that is what the mark says, and a mark that is not so is not read.
      const brick = session.brick === true;
      if (brick && (kind !== "run" || sessions[position - 1]?.modality !== "bike")) reasons.push(`${where}: a brick is a run listed straight after a ride on the same day.`);
      const detail = planSwim ? (session.steps && session.steps.length > 0 ? { steps: session.steps } : {}) : held ? {} : detailOf(session, kind, typeof minutes === "number" ? minutes : 0, where, date, day, facts, reasons, anchored, approved, counted);
      const cardio = "parts" in detail ? detail.parts?.[0] : undefined;
      if ((kind === "bike" || kind === "run") && cardio?.kind === "cardio" && minutesOk) {
        const seconds = timedWorkSeconds([cardio]);
        const timed = Math.ceil(seconds / 60);
        if (cardio.intervals.every((interval) => interval.seconds !== undefined)) {
          if (timed < MIN_SESSION_MINUTES || timed > maxMinutes) reasons.push(`${where}: the intervals total ${timed} min, outside the session range.`);
          minutes = timed;
        } else {
          if (seconds >= (minutes as number) * 60) reasons.push(`${where}: timed work alone takes ${seconds} seconds; allow time for the distance intervals too.`);
          counted.push(`${DAY_NAME[day]}'s ${SESSION_WORD[kind]} is about ${minutes as number} min. The distance intervals depend on pace.`);
        }
      } else if ((kind === "strength" || kind === "hyrox" || kind === "mobility") && "parts" in detail && detail.parts?.length && minutesOk && facts.catalog) {
        const timed = Math.ceil(timedWorkSeconds(withoutLiftRamps(detail.parts)) / 60);
        if (timed > maxMinutes) reasons.push(`${where}: timed work alone takes ${timed} min, outside the session range.`);
        minutes = Math.max(minutes as number, timed);
      }
      const unavailable = unavailableOn(facts.unavailable, kind, date);
      const limit = limitOn(facts.sessionLimits, kind, day, date);
      if (untimed && (!facts.remainingFrom || date >= facts.remainingFrom) && (limit !== null || facts.statedWeeklyMinutes !== undefined)) {
        reasons.push(`${where}: the booked swim has no duration estimate to check against the stated time limit.`);
      }
      const retained = planSwim && session.retainedSwim?.unavailable === unavailable && session.retainedSwim.limit === limit;
      if (!retained && unavailable) reasons.push(`${where}: a ${kind} session on a day the athlete said they cannot do it.`);
      if (!retained && limit !== null && minutesOk && (minutes as number) > limit) reasons.push(`${where}: a ${kind} session of ${minutes as number} min, the athlete can fit in ${limit}.`);
      // Hard intervals count for spacing even inside a mixed session.
      const harder = "parts" in detail && detail.parts !== undefined && intensityOfCardioParts(detail.parts) === "hard" && intensity !== "hard";
      if (harder) counted.push(`${DAY_NAME[day]}'s ${SESSION_WORD[kind]} has hard work in its intervals, so I counted it as a hard session.`);
      if (intensityOk && minutesOk) built.push({ modality: kind, title: session.title, minutes: minutes as number, intensity: harder ? "hard" : intensity as Intensity, ...(session.note ? { note: session.note } : {}), ...(held ? { held: true as const } : {}), ...(brick ? { brick: true as const } : {}), ...(planSwim ? { setBy: "swim_plan" as const, ...(untimed && { swimTimeUnknown: true }), ...(retained && { retainedSwim: session.retainedSwim }), ...(session.metres ? { metres: session.metres } : {}) } : {}), ...detail });
    });
    if ((facts.requireDetail || (facts.remainingFrom && date >= facts.remainingFrom)) && built.filter(usesProgramSlot).length > MAX_PROGRAM_WORKOUTS_PER_DAY) {
      reasons.push(`${day}: at most ${MAX_PROGRAM_WORKOUTS_PER_DAY} calendar workouts including held runs. Swims and other held work are separate.`);
    }
    if (!facts.requireDetail && facts.remainingFrom && date >= facts.remainingFrom &&
      built.some((session) => session.modality === "mobility" && !session.held && !session.parts?.length)) {
      reasons.push(`${day}: write mobility exercises as catalog parts, not steps.`);
    }
    days[day] = built;
  }
  // The runs the athlete said someone else sets are in the week on their days, whatever the layout makes of the rest: the week's spacing and its hard days are read with them, and what they said is not left out.
  if (facts.externalRuns && (facts.statedRunDays || facts.toldRunDays)) {
    const left = (day: Day) => {
      const date = addDaysToYmd(facts.weekStart, DAYS.indexOf(day));
      const today = facts.today ?? facts.remainingFrom;
      if ((today !== undefined && date < today) || unavailableOn(facts.unavailable, "run", date)) return false;
      // Running today covers a recurring day, not necessarily a specific workout the athlete named.
      if (date === today && facts.ranToday && !facts.toldRunDays?.includes(day)) return false;
      return !days[day].some((session) => session.modality === "run" && session.held === true);
    };
    for (const day of facts.statedRunDays ?? []) if (left(day)) reasons.push(`${day}: a run someone else sets is on this day, and the week has none on it.`);
    for (const day of facts.toldRunDays ?? []) if (!(facts.statedRunDays ?? []).includes(day) && left(day)) reasons.push(`${day}: a run the athlete told you of is on this day, and the week has none on it.`);
  }
  const scheduledDays = facts.calendar && facts.catalog && !reasons.length ? facts.calendar.remaining(days, facts.catalog) : undefined;
  if (facts.statedWeeklyMinutes !== undefined) {
    const sessions = DAYS.flatMap((day, index) =>
      facts.remainingFrom && addDaysToYmd(facts.weekStart, index) < facts.remainingFrom ? [] : (scheduledDays ?? days)[day]);
    const { total } = weeklyTime([...sessions, ...(facts.calendar?.independent ?? [])], facts);
    if (total > facts.statedWeeklyMinutes) reasons.push(`The week totals ${total} min including training already done and external commitments. The athlete has ${facts.statedWeeklyMinutes} min.`);
  }
  if (DAYS.every((day) => days[day].every((session) => session.setBy === "swim_plan")) && draft.reasons.length === 0 && reasons.length === 0) reasons.push("The layout has no sessions and no reason for it.");
  if (!reasons.length) {
    const encoded = JSON.stringify(days);
    // Previously stored layouts were measured in UTF-16 code units. Don't invalidate them on read.
    if ((facts.requireDetail ? new TextEncoder().encode(encoded).length : encoded.length) > MAX_LAYOUT_BYTES) reasons.push("The layout is too long to keep.");
  }
  if (reasons.length > 0) return { ok: false, reasons };
  const layout: WeekLayout = { weekStart: facts.weekStart, days, reasons: draft.reasons, ...(draft.racePractice ? { racePractice: draft.racePractice } : {}), ...(draft.evidence ? { evidence: draft.evidence } : {}) };
  const warnings = layoutWarnings(scheduledDays ? { ...layout, days: scheduledDays } : layout, facts, draft.departures, anchored);
  return { ok: true, layout, ...(scheduledDays && { scheduledDays }), warnings: [...warnings, ...counted] };
}

/** What the athlete cannot train, from the plan's head and from what they have told the coach since: the two lists as one, each absence once. */
export function mergeUnavailable(...lists: (readonly Unavailable[])[]): Unavailable[] {
  const seen = new Set<string>();
  return lists.flat().filter((entry) => {
    const key = `${entry.modality ?? "any"}|${entry.from}|${entry.until}`;
    return seen.has(key) ? false : (seen.add(key), true);
  });
}

/** The days the athlete's runs are on when someone else sets them: what they said, the days of a run they told of, and the days their record shows, each once and in the order of the week. */
export function runDaysOf(intake: Record<string, unknown>, usual: readonly Day[], told: readonly Day[] = []): Day[] {
  const days = new Set<Day>([...usual, ...told, ...runScheduleFromIntake(intake).map((run) => run.day)]);
  return DAYS.filter((day) => days.has(day));
}

export function runBasisOf(intake: Record<string, unknown>, weekStart: string): string {
  if (!isExternallyProgrammed(intake, "run")) return stableId(["coach", runScheduleFromIntake(intake)]);
  const runs = toldRunsOf(intake);
  return stableId([runScheduleFromIntake(intake), toldRunsInWeek(runs, weekStart), movedRunDays(runs, weekStart)]);
}

/** What the athlete has stated that a layout is held to, as the plan stands and what they have told the coach: the plan's absences with theirs, their session limits, whether someone else sets their runs, and what else is held. */
export function statedFactsOf(head: { unavailable: readonly Unavailable[]; facts: { held?: Partial<Record<Modality, number>>; externalPrograms?: readonly ExternalProgramFact[] } }, intake: Record<string, unknown>, from: string): Pick<LayoutFacts, "unavailable" | "sessionLimits" | "externalRuns" | "externalPrograms" | "held"> {
  return {
    unavailable: mergeUnavailable(head.unavailable, unavailableFromIntake(intake, from)),
    sessionLimits: sessionLimitsFromIntake(intake, from),
    externalRuns: isExternallyProgrammed(intake, "run"),
    externalPrograms: externalProgramsFromIntake(intake).map((program) => {
      const kept = head.facts.externalPrograms?.find((entry) => entry.modality === program.modality);
      const minutesPerWeek = program.minutesPerWeek ?? kept?.minutesPerWeek;
      return {
        modality: program.modality,
        ...(program.days ? { days: program.days } : {}),
        ...(minutesPerWeek !== undefined ? { minutesPerWeek } : {}),
        basis: program.minutesPerWeek !== undefined ? "stated" as const : kept?.basis ?? "unknown" as const,
      };
    }),
    held: head.facts.held ?? {},
  };
}

/** The movements a layout's sessions use, each once. */
export function layoutSlugs(layout: WeekLayout): string[] {
  return [...new Set(DAYS.flatMap((day) => layout.days[day].flatMap((session) => (session.parts ? slugsOfParts(session.parts) : []))))];
}

/** A swim drafted by the weekly planner has no calendar writer of its own. */
export function hasUnscheduledSwim(layout: WeekLayout, from: string): boolean {
  return DAYS.some((day, index) => addDaysToYmd(layout.weekStart, index) >= from &&
    layout.days[day].some((session) => session.modality === "swim" && !session.held && session.setBy !== "swim_plan"));
}

/**
 * Whether a layout still holds what the athlete has stated since, for the days from `from`: accepting it and showing it as open both ask.
 * With the catalog, what they said they cannot do holds for the parts of its sessions too, from the day given at the earliest.
 */
export function layoutFits(layout: WeekLayout, head: Parameters<typeof statedFactsOf>[0], intake: Record<string, unknown>, from: string, catalog?: readonly CatalogMovement[], injuries: readonly Trigger[] = [], record?: ReturnType<typeof completedWeek> & Pick<LayoutFacts, "calendar">): boolean {
  if (layout.runBasis && layout.runBasis !== runBasisOf(intake, layout.weekStart)) return false;
  const held: (Trigger & { from?: string; until?: string })[] = [...avoidFromIntake(intake, from), ...injuries];
  const avoid = held.map((trigger) => ({ ...trigger, from: trigger.from !== undefined && trigger.from > from ? trigger.from : from }));
  const ahead = (day: Day) => addDaysToYmd(layout.weekStart, DAYS.indexOf(day)) >= from;
  const runs = toldRunsOf(intake);
  const moved = movedRunDays(runs, layout.weekStart);
  const statedWeeklyMinutes = maxWeeklyMinutesFromIntake(intake);
  const stated = statedFactsOf(head, intake, from);
  const checked = checkLayout(layout, {
    weekStart: layout.weekStart, ...stated, ...(catalog ? { catalog: layout.movementReview ? previewCatalog(layout, layout.movementReview, catalog) : catalog, avoid } : {}),
    sessionLimits: stated.sessionLimits.map((limit) => ({ ...limit, days: (limit.days ?? DAYS).filter(ahead) })),
    runDays: DAYS.filter((day) => !ahead(day) || !moved.includes(day)),
    ...(record && { remainingFrom: from, doneMinutes: record.doneMinutes, ranToday: record.todaySessions.some((session) => session.modality === "run"), calendar: record.calendar }),
    ...(statedWeeklyMinutes !== undefined ? { statedWeeklyMinutes } : {}),
    fixedMinutes: commitmentsFromIntake(intake, { held: true }),
    statedRunDays: runScheduleFromIntake(intake).map((run) => run.day).filter((day) => ahead(day) && !moved.includes(day)),
    toldRunDays: toldRunsInWeek(runs, layout.weekStart).map((run) => run.day).filter(ahead),
  });
  return checked.ok && DAYS.every((day) => !ahead(day) || layout.days[day].every((session, index) =>
    (session.modality === "hyrox" || session.modality === "strength" || session.minutes === checked.layout.days[day][index]?.minutes) &&
    session.held === checked.layout.days[day][index]?.held));
}

/** Where a swim the swimming plan sets in a kept layout meets what the athlete has stated since (`planSwimConflicts`), for the days from `from`: the layout does not go stale for it, since it would be made again with the same swim, so it is said. */
export function layoutConflicts(layout: WeekLayout, head: Parameters<typeof statedFactsOf>[0], intake: Record<string, unknown>, from: string): string[] {
  return planSwimConflicts(layout, statedFactsOf(head, intake, from));
}

/**
 * The layout the athlete accepted for a week, as every reader takes it: the latest of those accepted for it, `kept` being oldest first. A week has one accepted layout, and a late duplicate is not a second.
 */
export function acceptedLayoutOf<T extends { status: string; weekStart: string }>(kept: readonly T[], weekStart: string): T | undefined {
  return kept.filter((entry) => entry.status === "approved" && entry.weekStart === weekStart).at(-1);
}
