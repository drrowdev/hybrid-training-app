import { createHash } from "node:crypto";
import { addDaysToYmd, daysBetweenYmd } from "../dates";
import type { AheadWeekInput } from "@/components/coach/coach-view";
import { headOf, patchRoadmap, reviseRoadmap, type Revision } from "./accepted-roadmap";
import { athleteSkeleton, correctedPlanningFacts, roadmapChangeOf, roadmapFactsOf } from "./athlete-skeleton";
import { noteWritable } from "./note-start";
import { assembleCoachContext } from "./context";
import type { CoachState, RoadmapState } from "./coach-state";
import { exportDay } from "./effort-facts";
import { demandChanged, eventsFromIntake, maxWeeklyMinutesFromIntake, type TrainingEvent } from "./events";
import { avoidFromIntake, sessionLimitsFromIntake, unavailableFromIntake } from "./limits";
import { ridingFromExport } from "./riding";
import { contextInputFromExport } from "./export-input";
import { commitmentsFromIntake, externalProgramsFromIntake, intakeToLedger, isExternallyProgrammed, notesFromIntake, swimSessionGoalFromIntake, watchRulesFromIntake } from "./intake";
import { prepareModelPayload } from "./outbound";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import { providerFailureCode } from "./provider";
import { replyContextOf, replyRecordAtExport, type ReplyHistory } from "./reply-context";
import { withoutCoachsWords, type Conversation } from "./conversation";
import { followUpOf, type FollowUp } from "./follow-up";
import { sourceOf } from "./competition-review";
import type { AssessmentInput } from "./assessment";
import { numbersNotGiven } from "./weekly-note";
import { WEEK_GONE_BY } from "./reply-text";
import { weekChanges } from "./revision-reader";
import { detailedDifferences, improvesPlan, losesPreparation, needsCorrection, prescriptionReview, prescriptionWarnings, scheduleKey, weeklyDifferences, type PlanRepair } from "./prescription-review";
import { stableId, type PhaseIntent, type RoadmapFacts } from "./roadmap-candidate";
import { redrawSeason, type Redraw } from "./season-redraw";
import { CHECK_REASON, riseWarnings, seasonContext, scopeLine, stateWith } from "./season-state";
import { catalogFor } from "./movement-review";
import { catalogLines } from "./session-parts";
import { applyTell, compareSkeletons, isRecordTell, TellError, warningsOf, type Tell } from "./tell";
import { parseTells, REPLY_MAX_CHARS, sayingOf, tellBrief, TELL_SYSTEM, TELL_TASK } from "./tell-interpret";
import { possibleRecordedResult, recordings, resolveActivity } from "./activity-result";
import { activeInjuriesOf, avoidFromInjuries, injuryName, injuryReach, injuryRef, isInjuryTell, type ActiveInjury } from "./injuries";
import { statedPoolOf } from "./swim-facts";
import { swimFactsBrief, swimProfileOfExport } from "./swim-profile-facts";
import { verifySwimFacts } from "./swim-facts-tell";
import { focusFromIntake, unbuiltFocus } from "./focus";
import type { EarlierWords } from "./earlier";
import { NOTE_WEEKS, type Ask } from "./week-run";
import { planningHorizon } from "./planning-horizon";

type Row = Record<string, unknown>;

/** What a reply comes to: nothing to keep, only what the athlete told the coach, a next revision of the season, or something the season cannot take yet. */
export type ReplyEffect = "none" | "intake" | "revision" | "blocked";

export const REDRAW_FAILED = "The season couldn't be redrawn for this change.";
export const NOT_HELD = "The weeks this makes don't hold within the limits, so it can't be applied.";
export const NO_EVENT = "That leaves the season with no event to plan towards.";
export const NOT_ENOUGH_TRAINING = "There isn't enough training recorded to plan from yet.";

/** The skeleton for what the athlete has told the coach, or null when their record holds too little training to build one from: that is said, and is not an error. */
function skeletonOf(raw: Row, intake: Row, options: { asOf: string; externalRuns: boolean; start?: string }): ReturnType<typeof athleteSkeleton> | null {
  try {
    return athleteSkeleton(raw, intake, options);
  } catch (error) {
    if (error instanceof Error && /some recent training/.test(error.message)) return null;
    throw error;
  }
}


/**
 * The facts a reply works the season out from: those the season was written from, with only what the athlete's words changed in them. What the record has shown since, which is the length and days of the runs
 * another coach sets and how much of a week the longest ride was, is for the week's note to take in, so that a reply moves the weeks by what was said and by nothing else. A fact the words did not change is the
 * season's own, and one they did is read from the record as it is today.
 */
export function toldFacts(head: RoadmapFacts, before: RoadmapFacts, after: RoadmapFacts): RoadmapFacts {
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  // The season's own held minutes, in the order it kept them, with only the ones the words changed read from the record.
  const held: Partial<ModalityMinutes> = { ...(head.held ?? {}) };
  for (const key of MODALITIES) {
    // When recent volume is unknown, both snapshots can omit the former provider's reservation.
    const outside = (facts: RoadmapFacts) => facts.externalPrograms?.some((program) => program.modality === key) ?? false;
    if (outside(before) === outside(after) && same(before.held?.[key], after.held?.[key])) continue;
    const minutes = after.held?.[key];
    if (minutes !== undefined && minutes > 0) held[key] = minutes;
    else delete held[key];
  }
  const externalPrograms = MODALITIES.flatMap((modality) => {
    const of = (facts: RoadmapFacts) => facts.externalPrograms?.find((program) => program.modality === modality);
    const program = same(of(before), of(after)) ? of(head) : of(after);
    return program ? [program] : [];
  });
  const kept = <Key extends "maxWeeklyMinutes" | "maxLongRideMinutes" | "longRideShare" | "classes">(key: Key): Partial<Pick<RoadmapFacts, Key>> => {
    const value = same(before[key], after[key]) ? head[key] : after[key];
    return (value === undefined ? {} : { [key]: value }) as Partial<Pick<RoadmapFacts, Key>>;
  };
  const { maxWeeklyMinutes: _a, maxLongRideMinutes: _b, longRideShare: _c, held: _d, classes: _e, externalPrograms: _f, ...rest } = after;
  void [_a, _b, _c, _d, _e, _f];
  return { ...rest, held, ...(externalPrograms.length > 0 ? { externalPrograms } : {}), ...kept("maxWeeklyMinutes"), ...kept("maxLongRideMinutes"), ...kept("longRideShare"), ...kept("classes") };
}

/** JSON with its keys in order, so that the same facts are the same text whichever order a database returned them in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Row)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** What a reading was worked out from: the revision the roadmap is at and what the athlete had told the coach. It holds only while both are as they were. */
export const basisOf = (headId: string, intake: Row): string => `${headId}:${createHash("sha256").update(canonical(intake)).digest("hex").slice(0, 32)}`;

export type Considered = {
  reviewDue?: true;
  differences?: ReturnType<typeof weeklyDifferences>;
  healthOnly?: true;
  basis: string;
  taken: Tell[];
  refused: { tell: Tell; reason: string }[];
  effect: ReplyEffect;
  /** Why it cannot be applied, when it cannot. */
  blocked: string | null;
  warnings: string[];
  /** What else it does that the athlete is shown beside what they said, such as the movements a new injury leaves out. */
  effects: string[];
  /** The intake as it would be. */
  told: Row;
  /** The roadmap as it would be, when the season gets a next revision. */
  revised: RoadmapState | null;
  /** The next weeks as they would be against what they are, when the season gets a next revision. */
  ahead: AheadWeekInput[];
  /** Whether it cannot be applied only because the events changed and the coach has not drawn the season again for them. */
  redraw: boolean;
  /** What the coach said it changed in the season it drew again, and why: for the athlete, and empty when the season was not drawn again. */
  reasons: string[];
  /** How many weeks the season drawn again moves, and through which day. */
  scope: string | null;
  /** What the weeks of the season drawn again are from the first it moves, as a digest: the season is applied only if it still comes to these. */
  digest: string | null;
};

/** What a reading that did not draw the season again says of that. */
const undrawn = (): Pick<Considered, "redraw" | "reasons" | "scope" | "digest" | "effects"> => ({ redraw: false, reasons: [], scope: null, digest: null, effects: [] });

/** The most movements an injury is said to leave out by name: the rest are counted. */
const REACH_NAMED = 4;
const reachLine = (names: readonly string[]): string | null => (names.length === 0 ? null : `Left out: ${names.slice(0, REACH_NAMED).join(", ")}${names.length > REACH_NAMED ? ` and ${names.length - REACH_NAMED} more` : ""}`);

/** A swim plan that is still running keeps its swims in their weeks whatever they said of swimming, and they are told so. */
export const SWIM_PLAN_RUNNING = "Your swim plan is still running, so its swims stay in your weeks. Pause it under Swimming to stop them.";
const stillSwimming = (taken: readonly Tell[], raw: Row): string[] =>
  taken.some((tell) => tell.kind === "focus" && tell.modality === "swim" && tell.stance === "pause") && (Array.isArray(raw["swim_plans"]) ? raw["swim_plans"] : []).some((plan) => typeof plan === "object" && plan !== null && (plan as Row)["status"] === "active") ? [SWIM_PLAN_RUNNING] : [];

/** An injury they said is better or healed, with what their list calls it: the card says which, and the id alone does not. */
function named(tell: Tell, injuries: readonly ActiveInjury[]): Tell {
  if (tell.kind !== "injury-change" && tell.kind !== "injury-resolved") return tell;
  const held = injuries.find((injury) => injury.id === tell.id);
  return held ? { ...tell, area: injuryName(held) } : tell;
}

/** An event they changed, with the name the athlete's own record holds for it, which is what the card says: never one that came with the words. An event with no name has none, and the card says the day. */
function labelled(tell: Tell, events: readonly Pick<TrainingEvent, "date" | "name">[]): Tell {
  if (tell.kind !== "change-event") return tell;
  const { label: _given, ...rest } = tell;
  void _given;
  const own = events.find((event) => event.date === tell.date)?.name?.trim();
  return own ? { ...rest, label: own } : rest;
}

const minutesOf = (minutes: Record<string, number>): Record<string, number> => Object.fromEntries(MODALITIES.filter((key) => minutes[key]! > 0).map((key) => [key, minutes[key]!]));

/** The most weeks of a change that are shown: the next block as bars and, after it, the kind of each week up to this many weeks, which is a year. */
export const MAX_SHOWN_WEEKS = 60;

/**
 * The weeks of a change as they are in `now` against what they were in `head`. The weeks inside the rolling detail window are shown as they are, from `first`, the first week
 * the change moves: at least `NOTE_WEEKS` of them where the block has that many left, and through `last`, the last week the change moves. The weeks after the block are an outline, since a week that far ahead
 * is set again from what the athlete has done by the time it comes up: all that is kept of such a week is what kind of week it is, and none of its minutes. A change that starts after the block has nothing but an outline.
 */
export function aheadOf(head: Revision, now: Revision, first: string, last: string | undefined, current: string): AheadWeekInput[] {
  const blockEnd = addDaysToYmd(planningHorizon(current).detailUntil, 1);
  const weeksIn = (from: string, until: string): number => Math.floor(daysBetweenYmd(from, until) / 7) + 1;
  const near = first < blockEnd ? Math.min(Math.floor(daysBetweenYmd(first, blockEnd) / 7), Math.max(NOTE_WEEKS, last && last >= first ? weeksIn(first, last) : 0)) : 0;
  const outlineFrom = first < blockEnd ? blockEnd : first;
  const outline = last && last >= outlineFrom ? Math.min(MAX_SHOWN_WEEKS - near, weeksIn(outlineFrom, last)) : 0;
  const week = (weekStart: string, far: boolean): AheadWeekInput[] => {
    const is = now.skeleton.weeks.find((entry) => entry.weekStart === weekStart);
    if (!is) return [];
    if (far) return [{ weekStart, kind: is.kind, total: 0, was: null, minutes: {}, outline: true }];
    const was = head.skeleton.weeks.find((entry) => entry.weekStart === weekStart);
    return [{ weekStart, kind: is.kind, total: is.total, was: was ? was.total : null, minutes: minutesOf(is.minutes) }];
  };
  return [
    ...Array.from({ length: near }, (_, index) => addDaysToYmd(first, index * 7)).flatMap((weekStart) => week(weekStart, false)),
    ...Array.from({ length: outline }, (_, index) => addDaysToYmd(outlineFrom, index * 7)).flatMap((weekStart) => week(weekStart, true)),
  ];
}

const restriction = (tell: Tell) => tell.kind === "unavailable" || tell.kind === "avoid" || tell.kind === "session-limit" || (tell.kind === "focus" && tell.stance === "pause");

/**
 * What it comes to for the season when the athlete has told the coach these things: each one is checked in code and taken or refused with a reason, the plan is worked out again from what
 * is taken, and the roadmap gets its next revision or says why it cannot. A change to the events is not one the weeks can be worked out for: the coach draws the season again, and with that
 * (`redraw`) it gets its next revision, held to the same checks, and without it the reading says it still needs one. Pure: nothing is kept. Reading and applying are the same working, so that what is
 * applied is what was shown.
 */
export function consider(input: { raw: Row; intake: Row; roadmap: RoadmapState; tells: readonly Tell[]; today: string; redraw?: Redraw; healthOnly?: boolean }): Considered {
  const { raw, intake, roadmap, today } = input;
  const catalog = catalogFor(raw);
  const externalRuns = isExternallyProgrammed(intake, "run");
  const head = headOf(roadmap.roadmap);
  const basis = basisOf(head.id, intake);
  const none = (taken: Tell[], refused: Considered["refused"]): Considered => ({ basis, taken, refused, effect: "none", blocked: null, warnings: [], told: intake, revised: null, ahead: [], ...undrawn() });

  let told = intake;
  const taken: Tell[] = [];
  const refused: Considered["refused"] = [];
  const profileRow = typeof raw["profile"] === "object" && raw["profile"] !== null ? (raw["profile"] as Row) : null;
  const world = { injuries: activeInjuriesOf(raw), swim: { available: profileRow !== null && "swim_profile" in profileRow, profile: swimProfileOfExport(raw) } };
  for (const tell of input.tells) {
    // An event is named as the record held it before this change, so that a change after another is named as it then stood.
    const shown = tell.kind === "change-event" ? labelled(tell, eventsFromIntake(told)) : tell;
    try {
      if (tell.kind === "activity-result") {
        const matched = recordings(raw, watchRulesFromIntake(intake), tell.date).filter((row) => row.activityId === tell.activityId);
        const current = matched[0];
        if (matched.length !== 1 || !current || current.startedAt !== tell.startedAt || current.originalSport !== tell.originalSport ||
          current.date !== tell.date || current.time !== tell.time || current.recordedSeconds !== tell.recordedSeconds) {
          throw new TellError("The Garmin activity changed. Please select it again.");
        }
      }
      told = applyTell(told, tell, today, catalog, world);
      taken.push(named(shown, world.injuries));
    } catch (error) {
      if (!(error instanceof TellError)) throw error;
      refused.push({ tell: shown, reason: error.message });
    }
  }
  if (taken.length === 0) return none(taken, refused);

  const effects = taken.flatMap((tell) => (tell.kind === "injury" ? (reachLine(injuryReach({ region: tell.region, muscles: tell.muscles }, catalog)) ?? []) : []));
  if (input.healthOnly && taken.every((tell) => isRecordTell(tell) || restriction(tell))) {
    return { basis, taken, refused, effect: "intake", blocked: null, warnings: ["The season hasn't been updated. Review the remaining sessions."], told, revised: null, ahead: [], ...undrawn(), effects, healthOnly: true };
  }
  // Record-only changes do not redraw the season and can be saved even if the weekly review is overdue.
  if (taken.every(isRecordTell)) return { basis, taken, refused, effect: "intake", blocked: null, warnings: [], told, revised: null, ahead: [], ...undrawn(), effects };
  const blocked = (reason: string, warnings: string[] = []): Considered => ({ basis, taken, refused, effect: "blocked", blocked: reason, warnings, told, revised: null, ahead: [], ...undrawn() });
  // A season that is a week behind is carried forward by the week's note, not by a reply: what a reply changes is then what the athlete told the coach and nothing else.
  if (noteWritable(head, today)) return { ...blocked(WEEK_GONE_BY), reviewDue: true };
  // A season that is over has no weeks to carry forward: what is told is worked out from the weeks ahead, which start where a note would start them.
  const season = seasonContext(head, today);
  const options = { asOf: today, externalRuns, start: season.start };
  // Who sets their runs is part of what they told: a tell that gives or takes it away changes how the weeks are worked out.
  const externalRunsAfter = isExternallyProgrammed(told, "run");
  const before = skeletonOf(raw, intake, options);
  let after: ReturnType<typeof athleteSkeleton> | null;
  try {
    after = skeletonOf(raw, told, { ...options, externalRuns: externalRunsAfter });
  } catch (error) {
    if (error instanceof Error && /no reported event/.test(error.message)) return blocked(NO_EVENT);
    throw error;
  }
  if (!before || !after) return blocked(NOT_ENOUGH_TRAINING);
  if (after.ended) return blocked(NO_EVENT);
  const warnings = [...(before.ended ? [] : warningsOf(compareSkeletons(before.skeleton, after.skeleton))), ...stillSwimming(taken, raw)];
  const intakeOnly: Considered = { basis, taken, refused, effect: "intake", blocked: null, warnings, told, revised: null, ahead: [], ...undrawn(), effects };

  const change = roadmapChangeOf(after, head.id, today, { externalRuns: externalRunsAfter, facts: (facts) => season.fresh ? season.facts(facts) : toldFacts(head.facts, roadmapFactsOf(before, { externalRuns }), facts) });
  // Compare the intake on both sides, not legacy revisions missing the original distance.
  const changedDemand = after.events.some((event) => event.priority !== "C" && event.date >= season.start
    && before.events.some((old) => old.date === event.date && demandChanged(old, event)));
  // Older seasons held running minutes without recording the owner.
  const patched = changedDemand || externalRuns !== externalRunsAfter
    ? { committed: false as const, reason: "needs-candidate" as const } : patchRoadmap(roadmap.roadmap, change);
  if (patched.committed) {
    if (patched.duplicate) return intakeOnly;
    const now = headOf(patched.roadmap);
    // A revision that moves no week, such as an event's new name, has no weeks to show.
    const moved = weekChanges(head.skeleton, now.skeleton, after.start);
    return { ...intakeOnly, effect: "revision", differences: detailedDifferences(after.start, weeklyDifferences(head, now, moved)),
      warnings: [...warnings, ...riseWarnings(now, { before: head, until: addDaysToYmd(now.facts.start, NOTE_WEEKS * 7) }), ...prescriptionWarnings(prescriptionReview(head, now))], revised: { ...roadmap, roadmap: patched.roadmap }, ahead: moved.length === 0 ? [] : aheadOf(head, now, after.start, moved.at(-1)?.weekStart, after.start) };
  }
  if (patched.reason === "unchanged") return intakeOnly;
  if (patched.reason !== "needs-candidate") return blocked(NOT_HELD, warnings);

  const { redraw } = input;
  if (!redraw) return { ...blocked(REDRAW_FAILED, warnings), redraw: true };
  // Missing targets inherit old minutes, which cannot represent a transfer
  // from a provider's reserved slots to an explicitly planned season.
  if (externalRuns && !externalRunsAfter && (!redraw.candidate.phases.length ||
    redraw.candidate.phases.some((phase) => phase.targets.run === undefined))) {
    return { ...blocked("The new season is missing running targets. Try planning your runs again.", warnings), redraw: true };
  }
  // What the weeks come to is the season as the coach drew it for the events as they now are, held to the same checks as any revision: the athlete's events and limits are the told intake's, and the weeks
  // the season was worked out from stay as they were. A season that cannot be worked out at all, as a stored one that was damaged cannot, is one that could not be redrawn.
  let drawn: ReturnType<typeof reviseRoadmap>;
  try {
    const ref = changedDemand ? [redraw.candidate.phases, change.facts.events] : redraw.candidate.phases;
    drawn = reviseRoadmap(roadmap.roadmap, { ...change, facts: correctedPlanningFacts(season.facts(change.facts), raw, told), id: `${change.id}-${stableId(ref)}`, candidate: redraw.candidate, because: redraw.because });
  } catch {
    return blocked(REDRAW_FAILED, warnings);
  }
  if (!drawn.committed) return blocked(drawn.detail.some((reason) => CHECK_REASON.test(reason)) ? NOT_HELD : REDRAW_FAILED, warnings);
  if (drawn.duplicate) return intakeOnly;
  const now = headOf(drawn.roadmap);
  // The weeks shown are the whole stretch the new season moves, from the first week it moves: an event moves weeks months ahead, and the weeks next to come are then as they were. The first week is read against the season as it was and as
  // it would be, and not against the weeks code builds, which are not the weeks the athlete would have.
  const moved = weekChanges(head.skeleton, now.skeleton, head.facts.start);
  const shown = moved[0]?.weekStart ?? after.start;
  const differences = weeklyDifferences(head, now, moved);
  return {
    ...intakeOnly, effect: "revision", differences: detailedDifferences(after.start, differences),
    warnings: [...(season.fresh ? [] : warningsOf(compareSkeletons(head.skeleton, now.skeleton))), ...riseWarnings(now, { before: head, until: addDaysToYmd(now.facts.start, NOTE_WEEKS * 7) }), ...unbuiltFocus(now.facts.focus, now.skeleton, after.start), ...stillSwimming(taken, raw), ...prescriptionWarnings(prescriptionReview(head, now))], revised: stateWith(roadmap, drawn.roadmap, redraw.candidate), ahead: aheadOf(head, now, shown, moved.at(-1)?.weekStart, after.start),
    reasons: redraw.candidate.tradeoffs ?? [], scope: scopeLine(head, now, differences), digest: scheduleKey(now),
  };
}

export type ReplyRead =
  /** Nothing was asked of the model: the athlete has not chosen to share, there is no roadmap, or the export has no date. `week_gone_by` is the exception: the words were read first, and `costUsd` is what the model was billed for them. */
  | { status: "stopped"; reason: "not_shared" | "no_roadmap" | "no_date" | "no_history" | "week_gone_by"; costUsd?: number }
  /** The model was asked and no reading came of it. */
  | { status: "failed"; code: string; costUsd: number }
  /**
   * `costUsd` is what the reading and, when the events changed, the redrawing of the season cost. `redraw` is the season as the coach drew it, when the reading holds it to be applied. `held` is why the changes
   * the words hold were not taken, when a workout they did is all that goes on: the season is a week behind, which a workout does not touch.
   */
  | { status: "read"; considered: Considered; unclear: string[]; costUsd: number; followUp?: FollowUp;
    assessment?: AssessmentInput;
    /** They reported a workout they did. */ did: boolean; held?: string; redraw?: Redraw; /** What the coach answers when they asked it something. */ says?: string; evidence?: import("./figure").Evidence[]; /** The numbers in that answer that are nowhere in what the coach was given. */ saysUnmatched?: string[] };

/** The most of what the athlete writes that is read in one reply. */
export { MAX_REPLY_CHARS } from "./reply-limits";

export function withProposalFeedback(prior: string | null | undefined, latest: string | null | undefined): string | undefined {
  return prior && latest ? `${prior}\n\nLater proposal feedback: ${latest}` : prior || latest || undefined;
}

/**
 * Reads what the athlete wrote to the coach into changes, with the model, and works out what they come to. The model only reads: each change is checked in code before it counts, and what the
 * athlete said is data to it, never an instruction. When the changes are to the season's events, the coach is asked to draw the season again (`askRedraw`) and the reading is worked out with it; without
 * one, or when it cannot, the reading says the season could not be redrawn. Nothing is kept here. `answering` is the coach's own question, when the words answer one, and `earlier` is what they said a little while ago with what the coach asked after it, which words that answer it are read with.
 * `open` is a question the coach put to them that they have not answered: what they say may be the answer, and is then read as one that asks nothing back.
 * Once a week of the season is over its note carries the season forward first, and a change is not worked out until then: the words are still read, since a workout they did changes nothing in the season.
 * Blocked changes retain their tells so the request can be saved and reviewed after the note.
 */
export async function readReply(input: { raw: Row; state: CoachState; said: string; athleteWords?: string; answering: string | null; open?: string; earlier?: readonly EarlierWords[]; history?: ReplyHistory; ask: Ask; askRedraw?: Ask; reviewGoals?: boolean; revising?: { request: string | null; changes: readonly Tell[] };
  discussion?: { phases: readonly PhaseIntent[]; differences: { weekStart: string; lines: string[] }[]; recommendation: string;
    findings?: { label: string; text: string }[]; warnings: string[] };
}): Promise<ReplyRead> {
  const { raw, state, ask } = input;
  if (!state.shared) return { status: "stopped", reason: "not_shared" };
  if (!state.roadmap) return { status: "stopped", reason: "no_roadmap" };
  const today = exportDay(raw);
  if (!today) return { status: "stopped", reason: "no_date" };

  const record = replyRecordAtExport(raw);
  const watchRules = watchRulesFromIntake(state.intake);
  const rideKmh = ridingFromExport(record, today, watchRules).longRidePaceKmh;
  const season = seasonContext(headOf(state.roadmap.roadmap), today);
  const memory = intakeToLedger(state.intake, today);
  const profile = (raw["profile"] ?? {}) as Record<string, unknown>;
  const swimSessionGoal = swimSessionGoalFromIntake(state.intake);
  const evidence = replyContextOf(record, today, state.roadmap.roadmap, watchRules, input.history);
  const context = input.discussion ? { ...evidence, training: { ...evidence.training, pendingProposal: input.discussion } } : evidence;
  const prepared = prepareModelPayload({
    today, context: assembleCoachContext(contextInputFromExport(raw), memory), memory, limitations: [], catalog: catalogLines(catalogFor(raw)),
    identity: [typeof profile["display_name"] === "string" ? (profile["display_name"] as string) : ""],
    brief: tellBrief(input.said, today, {
      events: season.events(eventsFromIntake(state.intake, rideKmh === null ? {} : { rideKmh })), sessionLimits: sessionLimitsFromIntake(state.intake, today),
      avoid: [...avoidFromIntake(state.intake, today), ...avoidFromInjuries(activeInjuriesOf(raw))], unavailable: unavailableFromIntake(state.intake, today),
      notes: notesFromIntake(state.intake).map((note) => note.text),
      commitments: commitmentsFromIntake(state.intake), fixedMinutes: commitmentsFromIntake(state.intake, { held: true }),
      classes: watchRules.flatMap((rule) => rule.classes), externalPrograms: externalProgramsFromIntake(state.intake), weeklyMinutes: maxWeeklyMinutesFromIntake(state.intake),
      ...(statedPoolOf(raw, state.intake) ? { pool: statedPoolOf(raw, state.intake)! } : {}),
      ...(swimSessionGoal ? { swimSessionGoalMetres: swimSessionGoal.metres } : {}),
      swim: swimFactsBrief(swimProfileOfExport(raw)), focus: focusFromIntake(state.intake), injuries: activeInjuriesOf(raw),
    }, input.answering ?? undefined, input.earlier, input.open, input.revising && {
      ...input.revising,
      changes: input.revising.changes.flatMap((tell): Tell[] => {
        if (tell.kind === "activity-result") return [];
        if (tell.kind !== "injury-change" && tell.kind !== "injury-resolved") return [tell];
        const index = activeInjuriesOf(raw).findIndex((injury) => injury.id === tell.id);
        return index < 0 ? [] : [{ ...tell, id: injuryRef(index) }];
      }),
    }, context),
  }, { granted: false, garmin: state.shared });

  let reply: Awaited<ReturnType<Ask>>;
  try {
    const task = input.discussion
      ? "Answer the athlete’s question about training.pendingProposal in reply. It is a draft, not accepted training or evidence of performance. Explain the choice from their record and the calculated differences. Return changes:[], unclear:[] and no other actions. For edits direct them to Request changes."
      : TELL_TASK;
    reply = await ask({ system: TELL_SYSTEM, task, prepared, day: today, stage: "interpretation" });
  } catch (error) {
    return { status: "failed", code: providerFailureCode(error), costUsd: 0 };
  }
  const read = parseTells(reply.text, today, prepared.payload.brief);
  if ("errors" in read) return { status: "failed", code: "not_read", costUsd: reply.costUsd };
  if (input.discussion) {
    if (!read.says || read.tells.length || read.did || read.activity || read.assessment || read.unclear.length) {
      return { status: "failed", code: "not_read", costUsd: reply.costUsd };
    }
    const saysUnmatched = numbersNotGiven({ summary: read.says, questions: [], suggestion: null }, withoutCoachsQuestions(prepared.body));
    return propose({ raw, state, tells: [], today, said: input.said, unclear: [], did: false,
      costUsd: reply.costUsd, says: read.says, saysUnmatched });
  }
  // An injury the model names by the ref it was given is the row of the list that ref stood for; a ref that stands for none is left as it is and is refused as an injury that is not on the list.
  const injuries = activeInjuriesOf(raw);
  const named = read.tells.map((tell) => {
    if (tell.kind !== "injury-change" && tell.kind !== "injury-resolved") return tell;
    const at = injuries.findIndex((_injury, index) => injuryRef(index) === tell.id);
    return at < 0 ? tell : { ...tell, id: injuries[at]!.id };
  });
  // What they say of how they swim stands only where their words say it; what does not is asked for again.
  const said = withProposalFeedback(input.revising?.request, input.said) ?? input.said;
  const checked = verifySwimFacts(named, { texts: [said, ...(input.earlier ?? []).map((entry) => entry.said)], poolM: statedPoolOf(raw, state.intake)?.poolM ?? null, held: swimProfileOfExport(raw) });
  const tells = checked.tells;
  const unclear = [...read.unclear, ...checked.unclear];
  if (read.did && possibleRecordedResult(input.said, evidence.garmin.activities?.filter((entry) => entry.date === today) ?? [])) {
    read.did = false;
    unclear.push("Are these results for an existing Garmin activity? If so, give its date, sport and start time.");
  }
  if (read.activity !== undefined) {
    const result = resolveActivity(read.activity, record, watchRules, [...(input.earlier ?? []).filter((entry) => entry.asked.length).map((entry) => entry.said), input.athleteWords ?? input.said]);
    if (typeof result === "string") unclear.push(result);
    else if (tells.length) unclear.push("Send the activity update separately so you can review its details.");
    else tells.push(result);
  }
  const review = input.reviewGoals && tells.some((tell) => tell.kind === "add-event" && tell.goal);
  const followUp = followUpOf(read, input.athleteWords ?? input.said, input.history?.conversation?.openReports ?? []);
  const finding = followUp.performance;
  if (finding) {
    const reported = tells.find((tell) => tell.kind === "activity-result");
    const reportedRef = reported?.competition ? sourceOf(reported) : undefined;
    if (finding.ref === "reported" && reportedRef) finding.ref = reportedRef;
    const known = input.history?.conversation?.performance?.find((entry) => entry.ref === finding.ref);
    const fresh = finding.ref === reportedRef || (finding.ref === "new" && finding.decision === "ask" && !read.activity);
    if ((!known && !fresh)
      || (finding.decision === "ask" && (known?.question || known?.answer))) {
      delete followUp.performance;
    } else if (finding.decision === "ask" && !read.says?.includes(finding.question)) {
      const summary = sayingOf(read.says, REPLY_MAX_CHARS - finding.question.length - 1);
      read.says = [summary, finding.question].filter(Boolean).join(" ");
    }
  }
  // What the coach answers is held to what it was given, as a note is: its figures that are in none of it are listed for the athlete, and the coach's own earlier questions and answers are not a source.
  const saysUnmatched = read.says ? numbersNotGiven({ summary: read.says, questions: [], suggestion: null }, withoutCoachsQuestions(prepared.body)) : [];
  if (tells.some((tell) => tell.kind === "injury" || tell.kind === "injury-change")) followUp.symptom = true;
  const result = await propose({ raw, state, tells, today, said, unclear, did: !input.revising && read.did, costUsd: reply.costUsd, ...(read.says ? { says: read.says } : {}), ...(saysUnmatched.length > 0 ? { saysUnmatched } : {}), ...(input.history?.conversation ? { conversation: input.history.conversation } : {}), ...(!review && (!input.revising || unclear.length === 0) && input.askRedraw ? { askRedraw: input.askRedraw } : {}), ...(followUp.symptom ? { symptom: true } : {}) });
  if (result.status !== "read") return result;
  const resumed = input.history?.conversation?.openReports?.find((report) =>
    report.assessment && followUp.updates?.some((update) => update.ref === report.ref));
  const request = resumed?.assessment ?? read.assessment;
  if (request && !input.revising && !read.did && !tells.length && !unclear.length && !followUp.symptom && followUp.performance?.decision !== "ask") {
    // The current answer is not in the stored conversation until this request succeeds.
    const conversation = evidence.training.pastConversation;
    if (conversation?.performance && finding && finding.decision !== "ask" && followUp.performance) {
      evidence.training.pastConversation = { ...conversation, performance: conversation.performance.map((entry) =>
        entry.ref === finding.ref ? { ...entry, answer: { on: today, decision: finding.decision, quote: finding.quote } } : entry) };
    }
    return { ...result, followUp, assessment: { request: { ...request, propose: request.propose && request.scope !== "workout" }, context: evidence,
      ...(resumed ? { originalRequest: resumed.text } : {}) } };
  }
  return { ...result, ...(Object.keys(followUp).length ? { followUp } : {}), ...(result.says && read.evidence ? { evidence: read.evidence } : {}) };
}

/** The payload of a reading without the coach's own earlier words: the questions it asked and what it answered, which are no more a source of a figure than the athlete's record is of what the coach said. */
function withoutCoachsQuestions(body: string): string {
  try {
    const payload = JSON.parse(withoutCoachsWords(body)) as { brief?: { training?: { answering?: unknown; open?: unknown; pendingProposal?: { differences?: unknown }; earlier?: { coachAsked?: unknown; coachAnswered?: unknown }[] } } };
    const training = payload.brief?.training;
    if (!training) return body;
    delete training.answering;
    delete training.open;
    if (training.pendingProposal) training.pendingProposal = { differences: training.pendingProposal.differences };
    for (const entry of Array.isArray(training.earlier) ? training.earlier : []) { delete entry.coachAsked; delete entry.coachAnswered; }
    return JSON.stringify(payload);
  } catch {
    return body;
  }
}

/**
 * What changes the athlete made with a form come to, with no model reading them: the changes are given, each is checked in code as any is, and the season is drawn again by the coach when they are to its events.
 * `said` is what the athlete is shown of what they did, and the coach is given it as the reason for the change.
 */
export async function readChanges(input: { raw: Row; state: CoachState; tells: readonly Tell[]; said: string; askRedraw?: Ask; reviewGoals?: boolean; conversation?: Conversation | null }): Promise<ReplyRead> {
  const { raw, state } = input;
  if (!state.shared) return { status: "stopped", reason: "not_shared" };
  if (!state.roadmap) return { status: "stopped", reason: "no_roadmap" };
  const today = exportDay(raw);
  if (!today) return { status: "stopped", reason: "no_date" };
  if (noteWritable(headOf(state.roadmap.roadmap), today) && !input.tells.some(isInjuryTell) && input.tells.some((tell) => !isRecordTell(tell))) return { status: "stopped", reason: "week_gone_by" };
  const review = input.reviewGoals && input.tells.some((tell) => tell.kind === "add-event" && tell.goal);
  return propose({ raw, state, tells: input.tells, today, said: input.said, unclear: [], did: false, costUsd: 0, ...(input.conversation ? { conversation: input.conversation } : {}), ...(!review && input.askRedraw ? { askRedraw: input.askRedraw } : {}) });
}

/** What the changes come to, with the season drawn again by the coach when they need it and it can be. */
async function propose(input: { raw: Row; state: CoachState; tells: readonly Tell[]; today: string; said: string; unclear: string[]; did: boolean; costUsd: number; says?: string; saysUnmatched?: string[]; askRedraw?: Ask; conversation?: Conversation; symptom?: true }): Promise<ReplyRead> {
  const { raw, state, tells, today } = input;
  const roadmap = state.roadmap!;
  const says = input.says ? { says: input.says, ...(input.saysUnmatched ? { saysUnmatched: input.saysUnmatched } : {}) } : {};
  let costUsd = input.costUsd;
  const health = input.symptom || tells.some(isInjuryTell);
  const record = tells.filter((tell) => isRecordTell(tell) || restriction(tell));
  const canSeparate = health && record.some((tell) => restriction(tell) || isInjuryTell(tell));
  const healthOnly = (reason: string): Considered => {
    const saved = consider({ raw, intake: state.intake, roadmap, tells: record, today, healthOnly: true });
    for (const tell of tells) if (!record.includes(tell)) saved.refused.push({ tell, reason });
    return saved;
  };
  const finish = (result: Considered): ReplyRead => ({
    status: "read", considered: canSeparate && result.effect === "blocked" ? healthOnly(result.blocked ?? REDRAW_FAILED) : result,
    unclear: input.unclear, costUsd, did: input.did, ...says,
  });
  let considered: Considered;
  try {
    considered = consider({ raw, intake: state.intake, roadmap, tells, today });
  } catch (error) {
    if (!canSeparate) throw error;
    console.warn(JSON.stringify({ event: "coach_health_rebuild_failed" }));
    return finish(healthOnly(REDRAW_FAILED));
  }
  if (!considered.redraw || !input.askRedraw) return finish(considered);

  try {
    let repair: PlanRepair | undefined;
    const prior = headOf(roadmap.roadmap);
    let retryRunning = false;
    let first: { considered: Considered; redraw: Redraw; revision: Revision } | undefined;
    const offer = (considered: Considered, redraw: Redraw): ReplyRead =>
      ({ status: "read", considered, redraw, unclear: input.unclear, costUsd, did: input.did, ...says });
    for (;;) {
      const redrawn = await redrawSeason({ raw, state, told: considered.told, said: input.said, ask: input.askRedraw, repair, retryRunning, conversation: input.conversation });
      if ("costUsd" in redrawn) costUsd += redrawn.costUsd;
      // Only a complete, checked revision can survive an unusable optional correction.
      if (first && (redrawn.status === "failed" || redrawn.status === "refused")) {
        console.warn(JSON.stringify({ event: "coach_redraw_correction_unusable", code: redrawn.status === "failed" ? redrawn.code : redrawn.status }));
        return offer(first.considered, first.redraw);
      }
      if (redrawn.status !== "redrawn") return finish(considered);
      const drawn = consider({ raw, intake: state.intake, roadmap, tells, today, redraw: redrawn.redraw });
      if (drawn.redraw) {
        if (first) return offer(first.considered, first.redraw);
        if (retryRunning) return finish(drawn);
        retryRunning = true;
        continue;
      }
      const revision = drawn.revised && headOf(drawn.revised.roadmap);
      const prescription = revision ? prescriptionReview(prior, revision, { redraw: true }) : null;
      if (repair && first) {
        if (!revision || drawn.effect !== "revision" || !drawn.digest) return offer(first.considered, first.redraw);
        // Earlier preparation can change without moving the eventual peak.
        // A deliberate trade-off may tie, never worsen a gap or lose a leg.
        const allowEqual = !!(repair.prescription.initialGaps?.length || repair.prescription.brittle?.length) && drawn.reasons.length > 0;
        if (!improvesPlan(repair, prescription, revision, { allowEqual }) || losesPreparation(first.revision, revision)) {
          return offer(first.considered, first.redraw);
        }
      }
      if (!repair && !retryRunning && prescription && needsCorrection(prescription) && revision && drawn.effect === "revision" && drawn.digest) {
        first = { considered: drawn, redraw: { ...redrawn.redraw, digest: drawn.digest }, revision };
        repair = { prescription, previous: redrawn.redraw.candidate };
        continue;
      }
      if (drawn.effect === "revision" && drawn.digest) return offer(drawn, { ...redrawn.redraw, digest: drawn.digest });
      return finish(drawn);
    }
  } catch {
    console.warn(JSON.stringify({ event: "coach_redraw_failed" }));
  }
  return finish(considered);
}

export type ReplyApply =
  | { status: "ready"; considered: Considered }
  /** What the reading was worked out from has changed, or it no longer works out as it did. */
  | { status: "stale" }
  | { status: "blocked"; reason: string };

/**
 * Works out again, from the state as it is now, what a kept reading comes to: it is applied only if it comes to what the athlete was shown. `redraw` is the season as the coach drew it for the events, when
 * the reading held one, and it is applied only if its weeks are still the weeks that were shown.
 */
export function applyReply(input: { raw: Row; state: CoachState; tells: readonly Tell[]; basis: string; redraw?: Redraw; healthOnly?: boolean }): ReplyApply {
  const { raw, state } = input;
  const today = exportDay(raw);
  if (!state.roadmap || !today) return { status: "stale" };
  const considered = consider({ raw, intake: state.intake, roadmap: state.roadmap, tells: input.tells, today, healthOnly: input.healthOnly, ...(input.redraw ? { redraw: input.redraw } : {}) });
  if (considered.basis !== input.basis || considered.refused.length > 0 || considered.taken.length !== input.tells.length) return { status: "stale" };
  if (considered.effect === "blocked") return { status: "blocked", reason: considered.blocked ?? NOT_HELD };
  if (considered.effect === "none") return { status: "stale" };
  if (input.redraw && (considered.effect !== "revision" || !input.redraw.digest || considered.digest !== input.redraw.digest)) return { status: "stale" };
  return { status: "ready", considered };
}
