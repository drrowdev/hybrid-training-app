import { addDaysToYmd, mondayOfYmd } from "@/lib/dates";
import { aheadView, effortView, failureText, lastWeekView, MODALITIES, SWIM_OFFER_ID, swimAskView, swimOfferOf, swimPlanView, swimProgressionView, swimResultView, weekLayoutView, workoutLogView, type AheadWeekInput, type DayLabel, type MovementName, type NoteView, type SeasonInput, type StatusTone, type SwimPlanView, type ThreadItem, type WorkoutLogView } from "@/components/coach/coach-view";
import { headOf, type Revision } from "./accepted-roadmap";
import type { CoachRunView, RoadmapState, StoredNote } from "./coach-state";
import { STALE_RUN_MS } from "./coach-store";
import { eventName, isOngoingGoal } from "./events";
import { isExternallyProgrammed, noteKey, notesFromIntake, watchRulesFromIntake } from "./intake";
import { resultsOf } from "./activity-result";
import { datedWeeksByModality } from "./skeleton-plan";
import { garminNotice, type GarminHealth } from "./garmin-health";
import { recordEndsOf } from "./note-record";
import { roadmapForNote, seasonOver } from "./note-start";
import type { ScheduledFailure } from "./scheduled-outcome";
import { fusedWeeklyLoad, type FusedSource } from "./load-fusion";
import { overviewOf, RECORD_WEEKS, type OverviewModel } from "./overview-model";
import type { StoredLogProposal, StoredNothing, StoredProposal, StoredReply, StoredSaved, StoredSays, StoredSeasonProposal, StoredSwimProposal, StoredUndone, StoredWeekProposal } from "./reply-store";
import { factOf, NOTHING_CHANGES, previewViewOf, withDays } from "./reply-view";
import { changeScope, phasesOf, routineLoadComparison } from "./season-state";
import { phaseDirection, planningHorizon, planningWindow } from "./planning-horizon";
import { decisionSections } from "./prescriptions";
import { savedAllocationLead, savedComparisons, seasonSummary } from "./proposal-summary";
import { WEEK_GONE_BY } from "./reply-text";
import type { SeasonPageModel } from "./season-view";
import { currentSwimDraft, usableLinkedSwim } from "./swim-plan";
import { swimStartOf } from "./swim-choice";
import { type PlanMoved } from "./swim-facts";
import type { SwimResultCandidate } from "./swim-result-match";
import type { SwimProgressionFacts } from "./swim-progression";
import type { EffortAsk } from "./effort-ask";
import type { ToldRun } from "./told-runs";
import { acceptedLayoutOf, hasUnscheduledSwim, weekBasisOf, type WeekLayout } from "./week-layout";
import { weekAlignment, type WeekDelivery } from "./week-alignment";
import { noRecordOf } from "./week-words";
import type { Modality } from "./plan-eval";
import type { SkeletonKind } from "./progression-skeleton";

/**
 * What the coach page shows, worked out from what the coach keeps. Pure: the page is given the athlete's own day, their date format and what the month has cost, and reads nothing else, so
 * every state of it can be built and tested without a database.
 */

const KINDS: readonly string[] = ["build", "deload", "taper", "recovery", "return"];
const MODALITY_KEYS: readonly string[] = MODALITIES.map((m) => m.key);
const isKind = (kind: string): kind is SkeletonKind => KINDS.includes(kind);
const isModality = (key: string): key is Modality => MODALITY_KEYS.includes(key);

export type CoachLabels = {
  messageDay?: (iso: string) => string;
  /** "30 Nov", in the athlete's own date format. */
  day: DayLabel;
  /** "Tue 24 Nov". */
  weekday: DayLabel;
  /** "17:32" or "5:32 PM", of an instant, on the athlete's own clock and in their time format. */
  time?: (iso: string) => string;
};

/** The most words of what a phase is for that the season shows: the rest is in the roadmap the coach keeps. */
export const OBJECTIVE_WORDS = 25;

/** What a phase is for as the season card shows it: the first sentence, and no more than OBJECTIVE_WORDS words of it. A sentence ends where a full stop is followed by a capital: "e.g. by" and "vs. last" and "approx. 200" do not end one. */
export function objectiveLine(objective: string): string {
  const first = (objective.replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+(?=[A-Z"'\u201C\u2018(])/)[0] ?? "").trim();
  const words = first.split(" ");
  return words.length > OBJECTIVE_WORDS ? `${words.slice(0, OBJECTIVE_WORDS).join(" ").replace(/[,;:\s]+$/, "")}\u2026` : first;
}

/** The roadmap's weeks as the season draws them: the weekly total, the phases as runs of weeks of one kind, and the events. */
export function seasonInputOf(state: RoadmapState | null, today: string): SeasonInput | null {
  if (!state) return null;
  const head = headOf(state.roadmap);
  const weeks = head.skeleton.weeks.map((week) => ({ weekStart: week.weekStart, total: week.total, kind: week.kind }));
  if (weeks.length === 0) return null;
  const phases: SeasonInput["phases"] = [];
  for (let i = 0; i < weeks.length; ) {
    let j = i;
    while (j + 1 < weeks.length && weeks[j + 1]!.kind === weeks[i]!.kind) j++;
    const kind = weeks[i]!.kind;
    // What the coach said a phase is for is shown only under a stretch of the same kind: a deload week inside a building phase is not that phase's objective.
    const intent = head.intents.find((entry) => entry.role === kind && entry.from <= weeks[i]!.weekStart && weeks[i]!.weekStart <= entry.until);
    phases.push({ role: kind, from: weeks[i]!.weekStart, until: weeks[j]!.weekStart, objective: objectiveLine(intent?.objective ?? "") });
    i = j + 1;
  }
  const events = head.facts.events.filter((event) => !isOngoingGoal(event)).map((event) => ({ name: eventName(event), date: event.date }));
  return { weeks: weeks.map(({ weekStart, total }) => ({ weekStart, total })), phases, events, today };
}

export const paragraphsOf = (summary: string): string[] => summary.split(/\n\s*\n/).map((paragraph) => paragraph.replace(/\s+/g, " ").trim()).filter(Boolean);

/** The week the note is about: the latest complete week, or the week before the day it was written when the note kept none. */
const weekOf = (note: StoredNote): string => note.last?.weekStart ?? addDaysToYmd(mondayOfYmd(note.asOf), -7);

/** `proposed` is that the note's change was offered to the athlete as a card. A change that was not, because it was refused or moved no week, is shown as the note's advice, so that it is not lost. */
export function noteViewOf(run: CoachRunView & { note: StoredNote }, labels: CoachLabels, dismissed: string | null, answered: ReadonlySet<string> = new Set(), proposed = false): NoteView {
  const { note } = run;
  const advice = proposed ? note.suggestion : note.change ?? note.suggestion;
  const warnings = note.warnings?.filter((warning) => !routineLoadComparison(warning));
  const ahead: AheadWeekInput[] = note.ahead.map((week) => ({
    weekStart: week.weekStart,
    kind: isKind(week.kind) ? week.kind : "build",
    total: week.total,
    was: week.was,
    minutes: Object.fromEntries(Object.entries(week.minutes).filter(([key]) => isModality(key))) as Partial<Record<Modality, number>>,
  }));
  return {
    eyebrow: `Week of ${labels.day(weekOf(note))}`,
    planUpdated: ahead.some((week) => week.was !== null && Math.round(week.was) !== Math.round(week.total)),
    paragraphs: paragraphsOf(withDays(note.summary, labels.day)),
    ...(warnings?.length ? { warnings: warnings.map((warning) => withDays(warning, labels.day)) } : {}),
    last: note.last ? lastWeekView(note.last.rows.filter((row) => isModality(row.modality)).map((row) => ({ modality: row.modality as Modality, did: row.did, planned: row.planned }))) : null,
    ahead: aheadView(ahead, labels.day),
    questions: note.questions.map((text, i) => ({ id: `q${i}`, text: withDays(text, labels.day), answered: answered.has(`q${i}`) })),
    suggestion: advice ? { text: withDays(advice, labels.day), dismissed: dismissed === run.id,
      ...(!proposed && note.change && { unapplied: true as const }) } : null,
    unmatched: note.numbersNotGiven ?? [],
  };
}

export const firstOfNextMonth = (day: string): string => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 1)).toISOString().slice(0, 10);

export type CoachPageInput = {
  noteFailure?: ScheduledFailure | null;
  weekFailure?: ScheduledFailure | null;
  state: { roadmap: RoadmapState | null; shared: boolean; /** What the athlete has told the coach: the Coach view reads their runs, classes and events from it. */ intake?: Record<string, unknown> };
  /** Finished notes, newest first. */
  notes: readonly (CoachRunView & { note: StoredNote })[];
  /** The newest run of any kind. */
  latest: CoachRunView | null;
  /** The athlete's own day. */
  today: string;
  spentUsd: number;
  capUsd: number;
  /** The note the athlete last opened, and the note whose suggestion they dismissed. */
  seen: string | null;
  dismissed: string | null;
  labels: CoachLabels;
  now: Date;
  /** What the athlete has written since the newest note, and what the coach made of it. */
  conversation?: Conversation;
  /** What the roadmap and what the athlete has told the coach are now, for telling a proposal that still holds from one that does not. */
  basis?: string | null;
  /** Whether a layout of a week still holds what the athlete has told the coach since it was made (`layoutFits`); every layout holds when this is not given. */
  weekFits?: (layout: WeekLayout, status: StoredWeekProposal["status"]) => boolean;
  weekDelivery?: WeekDelivery;
  swimFits?: (plan: NonNullable<StoredSwimProposal["plan"]>) => boolean;
  /** Where a swim the swimming plan sets in a layout meets what they have told the coach since it was made (`layoutConflicts`): said beside the layout's own warnings; none when this is not given. */
  weekConflicts?: (layout: WeekLayout) => string[];
  /** The athlete has a swimming plan that has not ended: the coach does not propose another. */
  swimPlanActive?: boolean;
  /** The athlete's running swimming plan was written for something other than what they hold true of their swimming now: another pool than the one they have said they swim in, or other strokes or equipment than they have kept. The swims can be written again, and the plan replaces it. */
  swimMoved?: PlanMoved | null;
  /** The athlete has written to the coach since it asked them the questions it has open for a swimming plan: the questions are answered, and the plan can be asked for again. */
  swimAskAnswered?: boolean;
  /** Accepted swimming plans are written where this deployment has switched writing on: without it the plan cannot be asked for, since it could not be accepted. Taken as on when it is not given. */
  swimWritable?: boolean;
  /** The swimming module can write a plan from the coach's swims on this deployment: without it the plan cannot be asked for, since it could not be accepted. Taken as on when it is not given. */
  swimPlanAvailable?: boolean;
  /** The watch swims the athlete can record as swims of their swimming plan: each is offered as a card. */
  swimResults?: readonly SwimResultCandidate[];
  /** The week of swims just ended: the question about its effort, or the swimming module's recommendation for the week ahead. Shown as a card; none when this is not given. */
  swimProgression?: SwimProgressionFacts | null;
  /** The runs and rides of the last days the athlete can rate, newest first: shown as one card. None when this is not given. */
  efforts?: readonly EffortAsk[];
  /** The name of a movement from its slug, for a layout's exercises: the catalog's display name; a readable form of the slug when it is not given or has none. */
  movementName?: MovementName;
  /** The runs the athlete told the coach that someone else sets, shown on the run of their day in a layout of the week. */
  toldRuns?: readonly ToldRun[];
  /** The accepted weeks (by proposal) that can be taken back out of the athlete's plan, and the accepted swimming plans that can be taken back out of their calendar. Each is offered an undo; none when these are not given. */
  weekUndoable?: ReadonlySet<string>;
  swimUndoable?: ReadonlySet<string>;
  /** How the Garmin sync stands: said in a line when it has failed and nothing from the watch has been stored since an earlier day. */
  garmin?: GarminHealth | null;
  /** What the Coach view is drawn from: the athlete's record over the last weeks (null when it could not be read), the layouts they were offered over the same weeks, and the season page's own model. Without it there is no Coach view. */
  overview?: { record: { raw: Record<string, unknown>; sessions: readonly FusedSource[] } | null; layouts: readonly StoredWeekProposal[]; page: SeasonPageModel | null };
};

/** What the athlete wrote and what the coach made of it, as it is kept. */
export type Conversation = {
  answered?: readonly string[];
  replies: readonly StoredReply[]; proposals: readonly StoredProposal[]; nothings: readonly StoredNothing[]; /** What the coach answered when it was asked something. */ says?: readonly StoredSays[]; seasonProposals?: readonly StoredSeasonProposal[]; weekProposals?: readonly StoredWeekProposal[]; swimProposals?: readonly StoredSwimProposal[];
  /** The workouts they told the coach, and what came of saving them. */
  logProposals?: readonly StoredLogProposal[]; saved?: readonly StoredSaved[];
  /** The proposals whose change the athlete can put back, and the changes they have. */
  undoable?: readonly string[]; undone?: readonly StoredUndone[];
};

type Undos = { undoable: ReadonlySet<string>; undone: ReadonlySet<string> };
const undosOf = (conversation: Conversation | undefined): Undos => ({ undoable: new Set(conversation?.undoable ?? []), undone: new Set((conversation?.undone ?? []).map((entry) => entry.proposalId)) });
/** An applied change as the page draws it: applied, with the choice to put it back, or put back. */
const appliedView = (record: StoredProposal["preview"], id: string, day: CoachLabels["day"], undos: Undos) =>
  undos.undone.has(id) ? previewViewOf(record, "undone", day) : previewViewOf(record, "applied", day, undos.undoable.has(id));

/** What the page shows of a workout that can no longer be saved. */
export const STALE_LOG = "That workout can't be saved.";


/** What the page says when a week of the plan is over and its note has not been written. */
export const NOTE_OVERDUE = "This week's note isn't written yet.";

/** What a change to the season that no longer holds is said to be. */

function savedPreview(record: StoredProposal["preview"], basisMatches: boolean, labels: CoachLabels, retry = true) {
  const view = previewViewOf(record, basisMatches ? "open" : "stale", labels.day);
  if (!basisMatches) view.blocked = [view.blocked, retry ? "Update this proposal with your latest training and answers before saving it." : "A newer proposal replaces this one."].filter(Boolean).join(" ");
  if (retry && (!basisMatches || record.blocked === WEEK_GONE_BY)) view.retry = true;
  return view;
}

function canRetryProposal(proposal: StoredProposal | StoredSeasonProposal, siblings: readonly (StoredProposal | StoredSeasonProposal)[]): boolean {
  return proposal.status !== "superseded" && !(proposal.status === "stale" && siblings.some((entry) => entry.replaces === proposal.id));
}

/** What a layout of a week made for a plan that has since changed is said to be. */
export const STALE_WEEK = "Your plan has changed since I wrote this week.";

/** What a layout that the athlete's own words since have made impossible is said to be. */
export const LAYOUT_NO_LONGER_FITS = "This week no longer fits what you told me.";

/**
 * A layout of a week the coach proposed: the layout to look at, what was accepted or declined, or in a line why it is not open. One that a newer layout replaced is not shown, and nor is one left unanswered, or found stale,
 * for a week that is over: the note for that week says what happened in it. The line for a plan that has changed is not the line for words of the athlete's that the layout no longer fits.
 */
function weekItem(proposal: StoredWeekProposal, basis: string | null, today: string, fits: NonNullable<CoachPageInput["weekFits"]>, labels: CoachLabels, context: { name?: MovementName; toldRuns: readonly ToldRun[]; conflicts: (layout: WeekLayout) => string[]; undoable?: ReadonlySet<string>; swim?: SwimPlanView; needsSwimReplan: boolean }): ThreadItem | null {
  const warnings = [...proposal.warnings, ...context.conflicts(proposal.layout).filter((line) => !proposal.warnings.includes(line))];
  if (proposal.status === "approved" && addDaysToYmd(proposal.weekStart, 6) >= today && !fits(proposal.layout, proposal.status)) {
    warnings.unshift("This week conflicts with your current restrictions. Review the remaining sessions before training.");
  }
  const shown = (status: "open" | "accepted" | "dismissed"): ThreadItem => ({ kind: "week", id: proposal.id, week: weekLayoutView(proposal.layout, { ...proposal, warnings, toldRuns: context.toldRuns, undoable: context.undoable?.has(proposal.id) === true, today, ...(context.swim ? { swim: context.swim } : {}) }, status, labels.day, context.name) });
  const line = (text: string): ThreadItem => ({ kind: "notice", id: `stale-${proposal.id}`, tone: "plain", text });
  if (proposal.status === "superseded") return null;
  if (proposal.status === "approved") return shown("accepted");
  if (proposal.status === "rejected") return shown("dismissed");
  if (addDaysToYmd(proposal.weekStart, 6) < today) return null;
  if (basis === null || proposal.basis !== basis) return line(STALE_WEEK);
  // A layout made before layouts said what each session is has only its days and minutes to decide on: it is not offered, and the week can be laid out again.
  if (proposal.status === "pending" && !proposal.detail) return null;
  if (context.needsSwimReplan) return line("Plan this week again to update its swims.");
  if (!fits(proposal.layout, proposal.status)) return line(LAYOUT_NO_LONGER_FITS);
  return proposal.status === "pending" ? shown("open") : line(STALE_WEEK);
}

/** What the page says of a swimming proposal that no longer holds. */
export const STALE_SWIM = "That swim plan no longer holds.";

/**
 * A swimming proposal as the thread shows it: the questions asked in place of a plan, the plan once accepted (when it was accepted on its own, before plans came with the week), or a line that it no longer holds. A plan still to be accepted, and one accepted
 * with a week, is the week's and is shown in its card. A proposal for a plan whose first day has gone is not shown open.
 */
function swimProposalItem(proposal: StoredSwimProposal, basis: string | null, labels: CoachLabels, answered: boolean, undoable = false): ThreadItem | null {
  if (proposal.status === "approved" && proposal.plan) return { kind: "swim", id: proposal.id, swim: swimPlanView(proposal.plan, "accepted", labels.day, undoable) };
  if (proposal.status === "approved") return null;
  if (proposal.status === "pending" && basis !== null && proposal.basis === basis) {
    // Questions the athlete has written since are answered: they are not put to them again, and the plan is asked for with the week.
    return proposal.plan || answered ? null : { kind: "swim-ask", id: proposal.id, ask: swimAskView(proposal.ask) };
  }
  return { kind: "notice", id: `stale-${proposal.id}`, tone: "plain", text: STALE_SWIM };
}

/** Previously saved comparisons included simulated weeks. Reproject only a
 * pending comparison against its original basis; leave the approval intact. */
export function pendingPreview(proposal: StoredSeasonProposal, head: Revision, day: DayLabel) {
  const { preview } = proposal;
  const start = head.facts.start;
  const { detailUntil } = planningHorizon(start);
  if (!preview.differences?.some((week) => week.weekStart > detailUntil) &&
    !preview.ahead?.some((week) => !week.outline && week.weekStart > detailUntil)) return preview;
  const differences = preview.differences?.filter((week) => week.weekStart <= detailUntil);
  const ahead = preview.ahead?.map((week) => week.weekStart <= detailUntil ? week :
    { weekStart: week.weekStart, kind: week.kind, total: 0, minutes: {}, was: null, outline: true as const }) ?? null;
  const phases = phasesOf(proposal.candidate.phases) ?? [];
  const lines = preview.lines.map((line) => {
    if (line.tone !== "ok") return line;
    if (/^\d+ weeks? changes?, through /.test(line.text) && preview.differences?.length) {
      return { ...line, text: changeScope(start, preview.differences) ?? line.text };
    }
    const phase = phases.find((entry) => entry.until > detailUntil && line.text.startsWith(`${day(entry.from)} to ${day(entry.until)} — `));
    if (!phase) return line;
    const old = head.intents.find((entry) => entry.from === phase.from && entry.until === phase.until);
    return { ...line, text: `${phase.from} to ${phase.until} — ${phaseDirection(old, phase, start) || phase.objective}` };
  });
  return { ...preview, differences, ahead, lines, fact: factOf(ahead ?? [], day) };
}

/** Keep the proposal readable after the note or its basis changes. */
function seasonItem(proposal: StoredSeasonProposal, basis: string | null, labels: CoachLabels, undos: Undos, siblings: readonly StoredSeasonProposal[], head: Revision | null): ThreadItem | null {
  const current = !proposal.needsRefresh && proposal.status === "pending" && basis !== null && proposal.basis === basis;
  const { record, review } = seasonSummary(proposal, current && head ? pendingPreview(proposal, head, labels.day) : proposal.preview,
    current ? head : null, labels.day);
  const preview = proposal.status === "approved" ? appliedView(record, proposal.id, labels.day, undos) :
    proposal.status === "rejected" ? previewViewOf(record, "dismissed", labels.day) :
      savedPreview(record, current, labels, canRetryProposal(proposal, siblings));
  if (review) preview.review = review;
  if (preview.status === "open" && !preview.blocked && (proposal.assessment || proposal.because.athleteSaid)) preview.reviewAgain = true;
  return { kind: "preview", id: proposal.id, preview };
}

/** What a workout is shown as: the card to look at and save, what was saved or declined, or in a line that it can no longer be saved. One that a newer card replaced is not shown. */
function logItem(proposal: StoredLogProposal, saved: StoredSaved | undefined, labels: CoachLabels, context: { today: string; name?: MovementName }, undos: Undos): ThreadItem | null {
  if (proposal.status === "superseded") return null;
  const view = (status: WorkoutLogView["status"], watch = false) => workoutLogView(proposal.log, proposal, status, { today: context.today, day: labels.weekday, ...(context.name ? { name: context.name } : {}), ...(labels.time ? { time: labels.time } : {}), ...(watch && saved ? { watch: saved.watch } : {}), undoable: saved !== undefined });
  if (proposal.status === "approved") return { kind: "log", id: proposal.id, log: undos.undone.has(proposal.id) ? view("removed") : view("saved", true) };
  if (proposal.status === "rejected") return { kind: "log", id: proposal.id, log: view("dismissed") };
  if (proposal.status === "pending") return { kind: "log", id: proposal.id, log: view("open") };
  return { kind: "notice", id: `stale-${proposal.id}`, tone: "plain", text: STALE_LOG };
}

/**
 * The athlete's words and what came of each, one group for each: the change to look at, what was applied or dismissed, or in a line why nothing changes; and the workout they told, to save or leave. `at` is when they said it.
 * The page has the newest at the top, so what came of the words is above them, as the coach at work is above the words just sent, and the words are the last of their group.
 */
type ConversationContext = { today: string; name?: MovementName; intake?: Record<string, unknown> };

export function conversationGroups(conversation: Conversation, basis: string | null, labels: CoachLabels, context: ConversationContext = { today: "" }): { at: string; items: ThreadItem[] }[] {
  const undos = undosOf(conversation);
  const notes = context.intake && new Set(notesFromIntake(context.intake).map((note) => noteKey(note.text)));
  return conversation.replies.filter((reply) => reply.form !== true).map((reply): { at: string; items: ThreadItem[] } => {
    const said: ThreadItem = { kind: "athlete", id: `reply-${reply.id}`, text: reply.text, quote: reply.quote,
      ...(labels.messageDay && Number.isFinite(Date.parse(reply.recordedAt)) ? { day: labels.messageDay(reply.recordedAt) } : {}) };
    const mine = (conversation.logProposals ?? []).filter((entry) => entry.statementId === reply.id);
    // A workout put back comes back as a card of its own, which stands in its place: the one put back is shown only while there is none. A message can come to more than one workout, and a later card for another of them is not that card.
    const workout = mine.flatMap((entry, index) => {
      if (undos.undone.has(entry.id) && mine.slice(index + 1).some((later) => later.hash === entry.hash)) return [];
      const item = logItem(entry, conversation.saved?.find((one) => one.proposalId === entry.id), labels, context, undos);
      return item ? [item] : [];
    });
    const proposal = conversation.proposals.find((entry) => entry.statementId === reply.id);
    // What the coach answered stands between what came of the words and the words: it is the reply to them, and the change it suggests is the card above it.
    const answer = (conversation.says ?? []).filter((entry) => entry.statementId === reply.id).flatMap((entry): ThreadItem[] => [
      { kind: "notice", id: `says-${entry.id}`, tone: "plain", text: withDays(entry.text, labels.day), coach: true,
        ...(entry.sections ? { sections: entry.sections.map((part) => ({ ...part, text: withDays(part.text, labels.day) })) } : {}) },
      ...(entry.unmatched && entry.unmatched.length > 0 ? [{ kind: "notice" as const, id: `says-unmatched-${entry.id}`, tone: "plain" as const, text: noRecordOf(entry.unmatched), coach: true as const }] : []),
    ]);
    const group = (came: ThreadItem[]) => ({ at: reply.recordedAt, items: [...came, ...answer, said] });
    if (proposal) {
      if (proposal.status === "approved") {
        const questions = proposal.preview.lines.flatMap((line, i): ThreadItem[] => line.tone === "ask"
          ? [{ kind: "notice", id: `${proposal.id}-ask-${i}`, tone: "plain", text: withDays(line.text, labels.day), coach: true }] : []);
        const written = proposal.tells.flatMap((tell) => tell.kind === "note" || tell.kind === "replace-note" ? [noteKey(tell.text)] : []);
        let nextNote = 0;
        const lines = proposal.preview.lines.filter((line) => {
          if (line.tone === "ask") return false;
          // Saved cards contain formatted dates. Match the note lines in tell order, not by their localized display text.
          if (!notes || undos.undone.has(proposal.id) || line.tone !== "ok" || !line.text.startsWith("Remember: ") || nextNote >= written.length) return true;
          return notes.has(written[nextNote++]!);
        });
        const card: ThreadItem[] = lines.length === 0 && nextNote > 0 && !proposal.preview.ahead && !proposal.preview.phases && !proposal.preview.fact
          ? [] : [{ kind: "preview", id: proposal.id, preview: appliedView({ ...proposal.preview, lines }, proposal.id, labels.day, undos) }];
        return group([...questions, ...card, ...workout]);
      }
      if (proposal.status === "rejected") return group([{ kind: "preview", id: proposal.id, preview: previewViewOf(proposal.preview, "dismissed", labels.day) }, ...workout]);
      return group([{ kind: "preview", id: proposal.id, preview: savedPreview(proposal.preview, proposal.status === "pending" && basis !== null && proposal.basis === basis, labels, canRetryProposal(proposal, conversation.proposals)) }, ...workout]);
    }
    const nothing = conversation.nothings.find((entry) => entry.statementId === reply.id);
    if (nothing) {
      const lines = nothing.lines.length > 0 ? nothing.lines : [{ tone: "ok" as const, text: NOTHING_CHANGES }];
      return group([...lines.map((line, i): ThreadItem => ({ kind: "notice", id: `nothing-${nothing.id}-${i}`, tone: line.tone === "warn" ? "warn" : "plain", text: withDays(line.text, labels.day) })), ...workout]);
    }
    return group(workout);
  });
}

/** The athlete's words and what came of each, the groups in the order they were said. */
export function conversationItems(conversation: Conversation, basis: string | null, labels: CoachLabels, context: ConversationContext = { today: "" }): ThreadItem[] {
  return conversationGroups(conversation, basis, labels, context).flatMap((group) => group.items);
}

/** What belongs together on the page, and when it happened: the coach's own state is always the newest, and the earlier notes the oldest. */
type Group = { at: string; items: ThreadItem[] };
const NOW = "now";
const LONG_AGO = "";
const instant = (at: string): number => (at === NOW ? Infinity : at === LONG_AGO ? -Infinity : Number.isFinite(Date.parse(at)) ? Date.parse(at) : -Infinity);

/** The groups with the newest first: a note, the layout of a week, a message with what came of it, each is one group and keeps its own order inside; groups made at the same moment keep the later one first. */
export function newestFirst(groups: readonly Group[]): ThreadItem[] {
  return groups.map((group, index) => ({ group, index }))
    .sort((a, b) => (instant(b.group.at) === instant(a.group.at) ? b.index - a.index : instant(b.group.at) > instant(a.group.at) ? 1 : -1))
    .flatMap(({ group }) => group.items);
}

export type CoachPageModel = {
  status: { tone: StatusTone; text: string };
  /** A note is being written. */
  writing: boolean;
  thread: ThreadItem[];
  /** The Coach view: the card on the page and the sections of the dialog it opens. Null while there is no season to read. */
  overview: OverviewModel | null;
  /** The coach is on: the athlete has chosen to share, so the coach can be written to. */
  enabled: boolean;
  /** The newest note, for the tab and for Today. */
  latestNoteId: string | null;
  /** The note to mark as read when the page is opened: the newest, when it has not been. */
  unreadNoteId: string | null;
  /** When notes resume once the month's limit is used. */
  resumes: string;
  /** The coach is on and the plan has a week that is not over with no layout open for it: the week can be laid out. */
  canPlan: boolean;
  /** The formatted start of the week, omitted if the request may first move the roadmap. */
  planWeekLabel?: string;
  /** The week can be laid out and the athlete has accepted a layout of it already: laying it out is asking again. */
  planAgain: boolean;
  /** The coach is on, the season holds swimming and the athlete has no swimming plan and no proposal for one open: planning the week asks for a swimming plan first, which is made with the week and shown in it. */
  canPlanSwim: boolean;
};

/** How many earlier notes the thread keeps in view. */
const EARLIER = 6;

/** A confirmation can follow the note. Only refresh the sport split when
 * the corrected recordings are present and the original total reconciles. */
function correctedLastWeek(input: CoachPageInput, note: StoredNote) {
  const { last } = note;
  const record = input.overview?.record;
  const intake = input.state.intake;
  if (!last || !record || !intake || !input.state.shared) return last;
  const end = addDaysToYmd(last.weekStart, 6);
  const changes = resultsOf(intake).filter((entry) => entry.date >= last.weekStart && entry.date <= end);
  if (!changes.length || !changes.every((entry) => record.sessions.some((session) =>
    session.day === entry.date && String(session.activity?.garmin_activity_id) === entry.activityId && session.modality === entry.modality))) return last;
  const load = fusedWeeklyLoad(record.raw, RECORD_WEEKS, watchRulesFromIntake(intake), record.sessions);
  const current = datedWeeksByModality(load, end).find((week) => week.weekStart === last.weekStart);
  if (!current) return last;
  const rows = MODALITIES.map(({ key }) => ({ modality: key, planned: last.rows.find((row) => row.modality === key)?.planned ?? 0, did: current.minutes[key] }));
  const total = (entries: typeof last.rows) => entries.reduce((sum, entry) => sum + entry.did, 0);
  return total(rows) === total(last.rows) ? { weekStart: last.weekStart, rows } : last;
}

export function coachPageOf(input: CoachPageInput): CoachPageModel {
  const { notes, latest, labels } = input;
  const enabled = input.state.shared;
  const latestNote = notes[0];
  const last = latestNote && correctedLastWeek(input, latestNote.note);
  const newest = latestNote && last ? { ...latestNote, note: { ...latestNote.note, last } } : latestNote;
  const resumes = labels.day(firstOfNextMonth(input.today));
  const limitReached = input.spentUsd >= input.capUsd;
  const writing = latest?.status === "running" && input.now.getTime() - Date.parse(latest.createdAt) < STALE_RUN_MS;
  // A week of the plan is over, and no note has been written since it ended: the note is due.
  const head = input.state.roadmap ? headOf(input.state.roadmap.roadmap) : null;
  const weekEnds = head ? addDaysToYmd(head.facts.start, 6) : null;
  const weekBasis = head ? weekBasisOf(head) : null;
  const overdue = enabled && weekEnds !== null && weekEnds < input.today && !(head && seasonOver(head, input.today)) && !(newest && newest.note.asOf >= weekEnds);
  const failed = latest && latest.status === "failed" && (!newest || Date.parse(latest.createdAt) > Date.parse(newest.createdAt)) ? latest : null;

  // The thread is made of groups, each with when it happened, and shows the newest first: what was said and what came of it stay together in the order they came.
  const groups: Group[] = [];
  const earlier = notes.slice(1, 1 + EARLIER);
  if (earlier.length > 0) {
    groups.push({
      at: LONG_AGO,
      items: [{ kind: "divider", id: "earlier", label: "Earlier" }, ...earlier.map((run): ThreadItem => ({ kind: "earlier", id: `earlier-${run.id}`, eyebrow: `Week of ${labels.day(weekOf(run.note))}`, answered: 0, text: paragraphsOf(withDays(run.note.summary, labels.day)).join(" ") }))],
    });
  }
  let newestNote: NoteView | null = null;
  const seasonProposals = input.conversation?.seasonProposals ?? [];
  if (newest) {
    const unread = input.seen !== newest.id;
    const items: ThreadItem[] = [{ kind: "divider", id: `day-${newest.id}`, label: labels.weekday(newest.note.asOf) }];
    // A question the athlete has answered since is shown as answered.
    const answered = new Set([...(input.conversation?.answered ?? []), ...(input.conversation?.replies ?? []).flatMap((reply) => reply.noteId === newest.id ? [...(reply.questionId ? [reply.questionId] : []), ...(reply.answers ?? []).map((answer) => answer.questionId)] : [])]);
    const proposals = seasonProposals.filter((entry) => entry.noteId === newest.id);
    const proposed = proposals.flatMap((proposal) => seasonItem(proposal, input.basis ?? null, labels, undosOf(input.conversation), proposals, head) ?? []);
    newestNote = noteViewOf(newest, labels, input.dismissed, answered, proposals.some((proposal) => proposal.status !== "superseded"));
    items.push({ kind: "note", id: newest.id, note: newestNote, reveal: unread, unread });
    items.push(...proposed.reverse());
    groups.push({ at: newest.createdAt, items });
  }
  for (const proposal of seasonProposals) {
    if (proposal.noteId === newest?.id) continue;
    const item = seasonItem(proposal, input.basis ?? null, labels, undosOf(input.conversation), seasonProposals, head);
    if (item) groups.push({ at: proposal.createdAt, items: [item] });
  }
  // The layout of the week that follows the note. A week has one layout, as every reader takes it: the one the athlete accepted, and else the newest made since the note was kept, for the week the newest is for. One the athlete
  // asked for after accepting is the one to look at while it is open, and when they decline it the accepted one stands.
  const fits = input.weekFits ?? (() => true);
  const swimProposals = input.conversation?.swimProposals ?? [];
  const swimFor = (entry: StoredWeekProposal) => swimProposals.find((proposal) => proposal.id === entry.swimProposalId);
  const needsSwimReplan = (entry: StoredWeekProposal): boolean => {
    if (input.swimWritable === true && hasUnscheduledSwim(entry.layout, input.today)) return true;
    if (!entry.swimProposalId) return false;
    const swim = swimFor(entry);
    return !usableLinkedSwim(swim, input.basis ?? null, input.today)
      || (swim?.status === "pending" && !!swim.plan && input.swimFits?.(swim.plan) === false);
  };
  const since = (input.conversation?.weekProposals ?? []).filter((entry) => entry.status !== "superseded" && (!newest || entry.createdAt >= newest.createdAt));
  const laidFor = since.at(-1)?.weekStart;
  const forWeek = since.filter((entry) => entry.weekStart === laidFor);
  const accepted = laidFor === undefined ? undefined : acceptedLayoutOf(since, laidFor);
  const openFor = (entry: StoredWeekProposal): boolean => entry.status === "pending" && weekBasis !== null && entry.basis === weekBasis && entry.detail && !needsSwimReplan(entry) && fits(entry.layout, entry.status);
  const asked = accepted ? forWeek.slice(forWeek.indexOf(accepted) + 1).filter(openFor).at(-1) : undefined;
  const laid = laidFor === undefined ? undefined : asked ?? accepted ?? forWeek.at(-1);
  // The swimming plan a layout's swims are the plan's of is shown with the week, to look at, and is not a card of its own: while it is to be accepted with the week, and once it has been.
  const linkedSwim = laid ? swimFor(laid) : undefined;
  const swimInWeek = linkedSwim?.plan && usableLinkedSwim(linkedSwim, input.basis ?? null, input.today) ? swimPlanView(linkedSwim.plan, linkedSwim.status === "approved" ? "accepted" : "open", labels.day) : undefined;
  const laidItem = laid ? weekItem(laid, weekBasis, input.today, fits, labels, { ...(input.movementName ? { name: input.movementName } : {}), toldRuns: input.toldRuns ?? [], conflicts: input.weekConflicts ?? (() => []), ...(input.weekUndoable ? { undoable: input.weekUndoable } : {}), ...(swimInWeek ? { swim: swimInWeek } : {}), needsSwimReplan: needsSwimReplan(laid) }) : null;
  if (laid && laidItem) {
    if (laidItem.kind === "week" && laidItem.week.status === "open" && seasonProposals.some((proposal) =>
      proposal.status === "pending" && !proposal.needsRefresh && proposal.basis === input.basis && !proposal.preview.blocked &&
      (proposal.preview.differences?.some((row) => row.weekStart === laid.weekStart) ||
        proposal.adjustment?.commitments.some((item) => item.from && item.until && item.from <= laid.weekStart && item.until >= laid.weekStart)))) {
      laidItem.week.warnings.unshift("These workouts follow your current plan. Review the proposed season change before accepting this week.");
    }
    groups.push({ at: laid.createdAt, items: [laidItem] });
  }
  // The newest swimming proposal that was not replaced: a plan to look at, the questions asked in place of one, what was accepted, or in a line that it no longer holds. One the athlete declined is gone.
  // A swimming plan is the week's, shown with it: one still to be accepted, or accepted with a week, is no card of its own. What is left is the questions asked in place of one, and a plan accepted before plans came with the week.
  const inWeeks = new Set((input.conversation?.weekProposals ?? []).flatMap((entry) => (entry.swimProposalId ? [entry.swimProposalId] : [])));
  const swimNewest = swimProposals.filter((entry) => entry.status !== "superseded" && entry.status !== "rejected" && !(entry.plan !== null && (entry.status === "pending" || inWeeks.has(entry.id)))).at(-1);
  const swimItem = swimNewest ? swimProposalItem(swimNewest, input.basis ?? null, labels, input.swimAskAnswered === true, input.swimUndoable?.has(swimNewest.id) === true) : null;
  if (swimNewest && swimItem) groups.push({ at: swimNewest.createdAt, items: [swimItem] });
  // A reply is shown whether or not a note has been written: the coach can be written to as soon as it is on.
  if (input.conversation) groups.push(...conversationGroups(input.conversation, input.basis ?? null, labels, { today: input.today, intake: input.state.intake, ...(input.movementName ? { name: input.movementName } : {}) }));
  // The watch swims the athlete can record as swims of their plan, the newest first.
  const swimResults = [...(input.swimResults ?? [])].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  if (enabled && swimResults.length > 0) groups.push({ at: NOW, items: swimResults.map((candidate): ThreadItem => ({ kind: "swim-result", id: `swim-result-${candidate.activityId}`, result: swimResultView(candidate, labels.day) })) });
  // The week of swims just ended, with the question about its effort or what the swimming module recommends for the week ahead.
  if (enabled && input.swimProgression) groups.push({ at: NOW, items: [{ kind: "swim-progression", id: `swim-progression-${input.swimProgression.planId}-${input.swimProgression.week}`, progression: swimProgressionView(input.swimProgression, labels.day) }] });
  // The runs and rides of the last days that have no effort. One card whatever it holds, so that it stays in place while the athlete rates what is in it.
  if (enabled && input.efforts && input.efforts.length > 0) groups.push({ at: NOW, items: [{ kind: "effort", id: "effort", effort: effortView(input.efforts, labels.day) }] });
  const currentFailure = (failure?: ScheduledFailure | null) => failure && enabled && head && !seasonOver(head, input.today)
    && input.now.getTime() - Date.parse(failure.at) < 7 * 86_400_000 ? failure : null;
  const missedWeek = currentFailure(input.weekFailure);
  const missedNote = currentFailure(input.noteFailure);
  const needsNote = weekEnds && weekEnds <= input.today && (!newest || newest.note.asOf < weekEnds)
    && (missedNote || missedWeek?.code === "note_due");
  if (needsNote && !writing) groups.push({ at: NOW, items: [{ kind: "notice", id: "scheduled-note", tone: "warn", text: missedNote?.code === "over_budget" ? failureText("over_budget", resumes) : "The weekly note couldn’t be written.", retryJob: "note" }] });
  else if (failed) groups.push({ at: NOW, items: [{ kind: "notice", id: `failed-${failed.id}`, tone: "warn", text: failureText(failed.error, resumes) }] });
  else if (limitReached && enabled) groups.push({ at: NOW, items: [{ kind: "notice", id: "limit", tone: "warn", text: failureText("over_budget", resumes) }] });
  else if (overdue && !writing) groups.push({ at: NOW, items: [{ kind: "notice", id: "overdue", tone: "plain", text: NOTE_OVERDUE }] });
  const garmin = input.garmin ? garminNotice(input.garmin, input.today, labels.day, labels.time) : null;
  if (garmin) groups.push({ at: NOW, items: [{ kind: "notice", id: "garmin", tone: "warn", text: garmin }] });
  if (writing) groups.push({ at: NOW, items: [{ kind: "typing", id: "typing" }] });
  if (!enabled) groups.push({ at: NOW, items: [{ kind: "off", id: "off" }] });
  // A swimming plan can be asked for while the season holds swimming in the weeks ahead and nothing of it is open or written; the swimming module holds one active plan, and the request stops at one that has not ended, unless it was written for another pool than the one
  // the athlete has said they swim in now: the swims are then written again for that pool, and the plan being asked for replaces it.
  const swimKept = (input.conversation?.swimProposals ?? []).filter((entry) => entry.status !== "superseded");
  const swimOpen = swimKept.some((entry) => entry.status === "pending" && input.basis != null && entry.basis === input.basis && (entry.plan !== null ? currentSwimDraft(entry.plan, input.today) : input.swimAskAnswered !== true));
  const swimAhead = head !== null && head.skeleton.weeks.some((week) => week.weekStart >= swimStartOf(input.today) && (week.minutes.swim ?? 0) > 0);
  const swimMoved = input.swimMoved ?? null;
  const canPlanSwim = enabled && head !== null && swimAhead && !isExternallyProgrammed(input.state.intake ?? {}, "swim") && (input.swimPlanActive !== true || swimMoved !== null) && input.swimWritable !== false && input.swimPlanAvailable !== false && !swimOpen;
  // The week can be laid out while it is not over and no layout of it is open: one the athlete declined, one made for a plan that has moved, one that no longer fits what they told the coach, or one made before layouts said what each
  // session is, can be asked for again. When they accepted one, the week can be laid out again, as a proposal beside it.
  const ofHead = (input.conversation?.weekProposals ?? []).filter((entry) => head !== null && entry.weekStart === head.facts.start);
  const weekOpen = ofHead.some(openFor);
  const canPlan = enabled && head !== null && weekEnds !== null && weekEnds >= input.today && !weekOpen;
  const roadmap = input.state.roadmap?.roadmap;
  const planWeekLabel = canPlan && roadmap && roadmapForNote(roadmap, input.today) === roadmap ? labels.day(head.facts.start) : undefined;
  const planAgain = canPlan && ofHead.some((entry) => entry.status === "approved");
  const active = head && acceptedLayoutOf(ofHead, head.facts.start);
  const changed = active && roadmap && planAgain ? weekAlignment(roadmap, active, input.today, input.weekDelivery) : [];
  if (changed.length) {
    groups.push({ at: NOW, items: [{ kind: "notice", id: "updated-week", tone: "warn", retryJob: "week",
      text: `Your season changed after you accepted this week. ${changed.join(". ")}. Review the remaining workouts.` }] });
  } else if (missedWeek && !needsNote && canPlan && !ofHead.some((entry) => Date.parse(entry.createdAt) >= Date.parse(missedWeek.at))) {
    const text = missedWeek.code === "over_budget" ? `Monthly limit reached. Planning resumes ${resumes}.`
      : missedWeek.code === "note_due" ? "The week still needs a plan." : "The weekly workouts couldn’t be planned.";
    groups.push({ at: NOW, items: [{ kind: "notice", id: "scheduled-week", tone: "warn", text, retryJob: "week" }] });
  }
  // The swims written again are the week's, shown in its card and accepted with it: the offer is made where the week can be laid out.
  if (canPlan && canPlanSwim && swimMoved) groups.push({ at: NOW, items: [{ kind: "swim-offer", id: SWIM_OFFER_ID, offer: swimOfferOf(swimMoved) }] });
  const thread = newestFirst(groups);
  for (const proposal of seasonProposals) {
    if (!proposal.assessment) continue;
    const card = thread.find((item) => item.kind === "preview" && item.id === proposal.id);
    const answer = input.conversation?.says?.find((entry) => entry.statementId === proposal.noteId);
    if (card?.kind !== "preview" || !card.preview.review || !answer?.sections?.length) continue;
    const index = thread.findIndex((item) => item.id === `says-${answer.id}`);
    if (index < 0) continue;
    const review = card.preview.review;
    const parts = new Map(answer.sections.map(({ label, text }) => [label, withDays(text, labels.day)]));
    const reason = parts.get("Why");
    const recommendation = parts.get("Recommendation");
    const analysis = parts.has("Current strengths") ? ["Current strengths", "Priorities", "Trade-offs"] : [];
    if (analysis.length) review.analysis = analysis.flatMap((label) => {
      const text = parts.get(label);
      return text ? [{ label, text }] : [];
    });
    const findings = [...parts].flatMap(([label, text]) =>
      ["Recommendation", "Why", "When to reassess", "Question", ...analysis].includes(label) ? [] : [{ label, text }]);
    const legacy = parts.has("Strengths") && phasesOf(proposal.candidate.phases)?.some((phase) => phase.commitments?.some((item) => item.from));
    const record = enabled && input.overview?.record;
    const history = legacy && review.weekly && record
      ? fusedWeeklyLoad(record.raw, RECORD_WEEKS, watchRulesFromIntake(input.state.intake ?? {}), record.sessions) : [];
    const comparisons = legacy ? savedComparisons(review, history, input.today) : [];
    review.findings = comparisons.length ? comparisons : findings.filter(({ label }) =>
      !MODALITIES.some((sport) => label.startsWith(`${sport.label} · week of `)));
    // Earlier advice could list only the optional weeks, omitting positive
    // commitments added by the programme. Read the saved plan, not prose.
    if (head && card.preview.status === "open" && !analysis.length && !parts.has("Strengths")) {
      const phases = phasesOf(proposal.candidate.phases);
      if (phases?.some((phase) => phase.commitments?.some((item) => item.metric === "optional"))) {
        const dates = planningWindow(head.facts.start, head.skeleton.weeks).weeks.map((week) => week.weekStart);
        const rows = decisionSections(phases, [], [], dates, head.facts.externalPrograms?.map((item) => item.modality));
        for (const { label, reason, targets } of rows ?? []) {
          const existing = review.findings.find((item) => item.label === label);
          const text = withDays(`${reason}\n\n${targets}`, labels.day);
          if (existing) existing.text = text;
          else review.findings.push({ label, text });
        }
      }
    }
    if (reason && recommendation) {
      review.lead = head && card.preview.status === "open" && analysis.length
        ? savedAllocationLead(review, head) ?? recommendation : recommendation;
      if (!comparisons.length || !review.reason) review.reason = reason;
    } else if (!review.lead) {
      review.lead = proposal.because.coachSuggested ?? (recommendation && !recommendation.includes("\n") ? recommendation : undefined);
    }
    review.checkpoint = parts.get("When to reassess") ?? review.checkpoint;
    const question = parts.get("Question");
    if (question && card.preview.status === "open" && !card.preview.lines.some((line) => line.text === question)) {
      card.preview.lines.unshift({ tone: "ask", text: question });
    }
    thread.splice(index, 1);
  }

  const status: CoachPageModel["status"] = writing ? { tone: "busy", text: "Writing note" }
    : !enabled ? { tone: "off", text: "Coach is off" }
    : limitReached ? { tone: "limit", text: "Limit reached" }
    : newest ? { tone: "ok", text: `Last note: week of ${labels.day(weekOf(newest.note))}` }
    : { tone: "ok", text: "No notes yet" };

  const overview = input.overview && input.overview.page && input.state.roadmap
    ? overviewOf({
        roadmap: input.state.roadmap, intake: input.state.intake ?? {}, today: input.today, labels: { day: labels.day, weekday: labels.weekday }, health: input.garmin ?? null, garmin,
        record: input.overview.record, layouts: input.overview.layouts, page: input.overview.page, replies: input.conversation?.replies ?? [],
        note: newest && newestNote ? { id: newest.id, asOf: newest.note.asOf, questions: newestNote.questions, suggestion: newestNote.suggestion } : null,
      })
    : null;
  return { status, writing, thread, overview, enabled, latestNoteId: newest?.id ?? null, unreadNoteId: newest && input.seen !== newest.id ? newest.id : null, resumes, canPlan, planWeekLabel, planAgain, canPlanSwim };
}

/** The first sentence of a note, for Today. */
export function firstSentence(summary: string): string {
  const first = paragraphsOf(summary)[0] ?? "";
  return first.split(/(?<=[.!?])\s+/)[0] ?? first;
}

export type TeaserInput = {
  run: (CoachRunView & { note: StoredNote }) | null; seen: string | null; today: string; labels: CoachLabels;
  /** Saved answers to this note; null if their status could not be read. */
  answered: readonly string[] | null;
  /** How the sync stands now, when it could be read. */
  health?: GarminHealth | null;
};
export type TeaserModel = { eyebrow: string; text: string; questions: number; unread: boolean };

/**
 * The latest note as Today shows it, for a note from the last week: older than that it is not news. Not shown when the note was written with the watch's record ending on a day and the watch has since stored an activity from a later day:
 * what it says of the record is out of date. The note stays on the Coach page. Unknown health, or a note that names no end, leaves the teaser as it is.
 */
export function teaserOf(input: TeaserInput): TeaserModel | null {
  const { run } = input;
  if (!run || run.note.asOf < addDaysToYmd(input.today, -7)) return null;
  const ends = recordEndsOf(run.note);
  if (ends !== null && input.health?.savedOn != null && input.health.savedOn > ends) return null;
  const answered = input.answered === null ? null : new Set(input.answered);
  const questions = answered === null ? 0 : run.note.questions.filter((_, i) => !answered.has(`q${i}`)).length;
  return { eyebrow: `Week of ${input.labels.day(weekOf(run.note))}`, text: withDays(firstSentence(run.note.summary), input.labels.day), questions, unread: input.seen !== run.id };
}
