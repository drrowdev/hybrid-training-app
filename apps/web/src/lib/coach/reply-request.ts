import { addDaysToYmd, daysBetweenYmd, isoWeekdayYmd, mondayOfYmd } from "../dates";
import { DAYS } from "./plan-eval";
import { headOf } from "./accepted-roadmap";
import { noteWritable } from "./note-start";
import { APP_CALL_TIMEOUT_MS, coachConfigForApp, coachConfigForProposal, coachConfigForReview, PROPOSAL_OUTPUT_TOKENS, reviewIsOn } from "./app-config";
import { CoachConfigError } from "./config";
import type { CoachState } from "./coach-state";
import { billingReplies, storedLedger, type CoachStore } from "./coach-store";
import type { EarlierWords } from "./earlier";
import { localDate, profileTimeZone, exportDay } from "./effort-facts";
import { isRunId } from "./ids";
import { isExternallyProgrammed, runScheduleFromIntake, watchRulesFromIntake } from "./intake";
import { askUntil, CoachProviderError, type AzureConfig, type ProviderDeps } from "./provider";
import { applyReply, basisOf, MAX_REPLY_CHARS, NOT_HELD, readChanges, readReply, withProposalFeedback, type Considered } from "./reply";
import type { ReplyStore, StoredLogProposal, StoredSeasonProposal, StoredSwimProposal, StoredWeekProposal } from "./reply-store";
import { NO_MATCH, NO_MINUTES, NO_REPS, NO_WORKOUT } from "./reply-text";
import type { CheckedLog } from "./workout-log";
import { previewRecordOf, readingLines, tellLines, withDays, type PreviewRecord } from "./reply-view";
import { FORM_KINDS, isNoteTell, MAX_FORM_CHANGES, NOTE_MAX, WEEKLY_HOURS_RANGE, type Tell } from "./tell";
import { readChange } from "./tell-interpret";
import { MIN_SEASON_CORRECTION_MS, proposeSeason, reviseFromProposal, stateWith, type AssessmentRepair } from "./season-proposal";
import { STAGE_TOKENS, STRATEGY_RESUME_TOKENS, type SeasonStage } from "./season-stages";
import { scheduleKey } from "./prescription-review";
import { resultsOf } from "./activity-result";
import { catalogFor, movementSelections, planningCatalog, type MovementSelections } from "./movement-review";
import type { SwimWriter } from "./swim-writer";
import { COACH_SWIM_WRITER } from "./swim-block";
import { swimAskAnswered } from "./swim-ask";
import { undoPlanOf, type Held, type LimitationUndo, type SwimFactsUndo } from "./undo";
import { activeInjuriesOf, avoidFromInjuries } from "./injuries";
import { injuryWritesOf } from "./injury-writes";
import type { InjuryWriter } from "./injury-writer";
import { swimFactsWritesOf } from "./swim-facts-tell";
import type { SwimFactsWriter } from "./swim-facts-writer";
import { hasUnscheduledSwim, layoutFits, statedFactsOf, weekBasisOf } from "./week-layout";
import { limitOn, unavailableOn } from "./limits";
import { activeSwimsFit, proposedSwimWeek } from "./swim-plan";
import { swimAvailability, swimTimeFits } from "./swim-availability";
import { completedWeek, runOverlaps } from "./layout-lived";
import { fusedSessionsWithSources } from "./load-fusion";
import { preservedWeek, type WeekPreflight, type WeekWriteConfirm, type WeekWriter } from "./week-write";
import { readWorkoutLog, type LogRead } from "./workout-log-request";
import { saveWorkout, type WorkoutWriter } from "./workout-save";
import { conversationFor, followUps, MIN_PROPOSAL_MS, REQUEST_BUDGET_MS } from "./write-note-request";
import type { AssessmentInput, AssessmentRequest } from "./assessment";
import { reportRef, type FollowUp } from "./follow-up";
import { addRequestedHistory, replyContextOf, replyRecordAtExport } from "./reply-context";
import { MIN_REVIEW_MS } from "./revision-review";
import type { DayLabel } from "@/components/coach/coach-view";
import type { Ask } from "./week-run";
import { athleteSkeleton, correctedPlanningFacts } from "./athlete-skeleton";
import { maxWeeklyMinutesFromIntake } from "./events";
import { baselineFrom } from "./progression-skeleton";
import { PHASE_LABEL, trainingTime } from "@/components/coach/coach-view";

export type ReplyRequest = { status: number; body: { kind: string; [key: string]: unknown } };

/** Server-only continuation. Never read this from a chat request. */
export type ReviewCheckpoint = {
  failedRepairs?: number;
  stage?: SeasonStage;
  input: { text: string; noteId: string | null; questionId: string | null; answers?: { questionId: string; text: string }[] } | { retryId: string; revision?: string };
  request: AssessmentRequest;
  athleteSaid: string;
  updates?: FollowUp;
  version: string;
  day: string;
  pending: string | null;
  repair?: AssessmentRepair;
  findingsSaved?: boolean;
};

export type ReplyDeps = {
  enqueueReview?: (checkpoint: ReviewCheckpoint) => Promise<ReplyRequest>;
  deadline?: number;
  /** The coach's state and spend, read for the athlete the request is for. */
  store: CoachStore;
  replies: ReplyStore;
  /** The athlete's own export, read with their own client. */
  readExport: () => Promise<{ ok: true; payload: Record<string, unknown> } | { ok: false }>;
  env: Record<string, string | undefined>;
  /** The athlete's own date format, for the words kept of what a change says. */
  day: DayLabel;
  ask?: (config: AzureConfig, call: Parameters<Ask>[0], deps: ProviderDeps) => ReturnType<Ask>;
  now?: () => Date;
};

/** The id of a question, as the page names them: q0, q1, … with no leading zero. */
const QUESTION = /^q(0|[1-9]\d?)$/;
const reply = (status: number, kind: string, more: Record<string, unknown> = {}): ReplyRequest => ({ status, body: { kind, ...more } });

/** The changes a form sent, or null when they are not a few changes of the kinds a form makes, each whole: nothing is repaired. */
function formTells(value: unknown): Tell[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_FORM_CHANGES) return null;
  const tells: Tell[] = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return null;
    const read = readChange(entry as Record<string, unknown>);
    if (typeof read === "string" || !FORM_KINDS.includes(read.kind)) return null;
    // What they no longer have is read from their words and held to them, never from a form.
    if (read.kind === "swim-facts" && read.without !== undefined) return null;
    if (read.kind === "note" && read.text.length > NOTE_MAX) return null;
    tells.push(read);
  }
  return tells;
}

/** What the model is given of a reply: a short answer, not a plan, so the lighter setting of the routine tier. */
const replyConfig = (env: ReplyDeps["env"]): AzureConfig => ({ ...coachConfigForApp(env), maxOutputTokens: 6000, reasoningEffort: "medium" });

/** What the model is given of a workout: every set of it, written out, and no plan. */
const workoutConfig = (env: ReplyDeps["env"]): AzureConfig => ({ ...coachConfigForApp(env), maxOutputTokens: 8000, reasoningEffort: "medium" });

/** The least of the request that is left for reading a workout: it is a short call, and is not asked for when less is left. */
const MIN_WORKOUT_MS = 20_000;

const REVIEW_AGAIN = "Review again";

/** Old chat retries only recorded the button label. Follow the uninterrupted
 * chain of review messages, never the text of a recommendation. */
async function priorReview(replies: ReplyStore, basis: string, before?: string, request?: AssessmentRequest) {
  const rows = await replies.replies("1970-01-01", 20, { chatOnly: true });
  const end = before ? rows.findIndex((row) => row.id === before) : rows.length;
  if (end < 1) return null;
  const proposals = await replies.seasonProposals("1970-01-01", 20);
  for (const row of rows.slice(0, end).reverse()) {
    const prior = proposals.find((entry) => entry.noteId === row.id);
    if (prior && prior.basis !== basis) return null;
    const origin = row.reviewOrigin ?? (prior?.assessment && prior.because.athleteSaid
      ? { request: prior.assessment, words: prior.because.athleteSaid } : null);
    if (origin) {
      if (request && (request.scope !== origin.request.scope || request.propose !== origin.request.propose)) return null;
      if (origin.words !== REVIEW_AGAIN) return origin;
    }
    if (row.text !== REVIEW_AGAIN) return null;
  }
  return null;
}

/** Older assessments used the answering statement as their origin. Recover the
 * original question by its verified link, never by guessing from coach prose. */
async function assessmentOrigin(proposal: StoredSeasonProposal, replies: ReplyStore): Promise<{
  request?: AssessmentRequest; words: string;
} | null> {
  if (proposal.assessment && proposal.because.athleteSaid) {
    if (proposal.because.athleteSaid === REVIEW_AGAIN) {
      return priorReview(replies, proposal.basis, proposal.noteId, proposal.assessment);
    }
    return { request: proposal.assessment, words: proposal.because.athleteSaid };
  }
  const statement = await replies.statement(proposal.noteId);
  if (!statement || statement.form) return null;
  if (statement.reviewOrigin) return statement.reviewOrigin;
  const words = proposal.because.athleteSaid ?? statement.text;
  const links = statement.followUp?.updates;
  if (links?.length) {
    const original = (await followUps(replies)).find((row) =>
      row.followUp?.assessment && links.some((update) => update.ref === reportRef(row.id)));
    if (original?.followUp?.assessment) {
      return { request: original.followUp.assessment, words: withProposalFeedback(original.text, words)! };
    }
  }
  // A direct chat assessment predating scope storage needs interpretation again.
  return { words };
}

/** What the athlete said in the last hours and what the coach asked them after it, each with the day they said it on where they live, and what they wrote earlier that the coach asked about and was not answered. When it cannot be read the words are read as they are, with nothing earlier. */
async function earlierWordsOf(replies: ReplyStore, now: Date, raw: Record<string, unknown>): Promise<EarlierWords[]> {
  const zone = profileTimeZone(raw);
  const [open, recent] = await Promise.all([replies.unanswered(now).catch(() => []), replies.earlier(now).catch(() => [])]);
  return [...open, ...recent].map((entry) => ({ on: localDate(entry.at, zone), said: entry.said, asked: entry.asked, ...(entry.answered ? { answered: entry.answered } : {}) }));
}

/** The questions the coach has put to the athlete for a swimming plan that they have not written since, as one text; none when it has none open or they cannot be read. The next thing they write may be the answer. */
async function openSwimQuestions(replies: ReplyStore, state: CoachState): Promise<string | undefined> {
  if (!state.roadmap) return undefined;
  const basis = basisOf(headOf(state.roadmap.roadmap).id, state.intake);
  const kept = await replies.swimProposals("1970-01-01T00:00:00Z", 50).catch(() => []);
  const open = kept.filter((entry) => entry.status === "pending" && entry.ask.length > 0 && entry.basis === basis).at(-1);
  if (!open || (await swimAskAnswered(replies, [open]))) return undefined;
  return open.ask.join(" ");
}

/** What a workout that could not be written down is said to be: nothing of it is in the library, no minutes were given, no reps were, or else it is not a workout. */
const noWorkoutText = (one: CheckedLog): string => (!one.ok && one.kind === "unmatched" ? (one.noMinutes ? NO_MINUTES : one.noReps ? NO_REPS : NO_MATCH) : NO_WORKOUT);

/** What a form's change came to, as `tellRequest` worked it out: the lines of a reading that holds nothing to apply, or the preview of one that does. */
export type SeenReading = { lines?: PreviewRecord["lines"]; preview?: PreviewRecord };

/**
 * Reads what the athlete wrote to the coach, works out what it comes to and keeps both for the page to show. Nothing is changed in the athlete's plan: a change is applied only when they say so.
 * The browser is told what happened and which proposal was made, never what was said or what was read of it, which the page reads from where it is kept.
 * `form` marks the words as made with a form in the Coach view, which shows what came of them; `seen` is given what the reading came to, for the one who asked.
 */
export async function tellRequest(deps: ReplyDeps, body: unknown, options: { form?: boolean; seen?: SeenReading; review?: ReviewCheckpoint } = {}): Promise<ReplyRequest> {
  const deadline = Math.min(deps.deadline ?? Infinity, Date.now() + REQUEST_BUDGET_MS);
  const input = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const batch = input["answers"];
  if (batch !== undefined && (!Array.isArray(batch) || batch.length === 0 || !isRunId(input["noteId"]) || input["questionId"] !== undefined || input["buildId"] !== undefined || input["retryId"] !== undefined || input["tells"] !== undefined)) return reply(400, "invalid");
  const buildId = isRunId(input["buildId"]) ? input["buildId"] : null;
  if (input["buildId"] !== undefined && !buildId) return reply(400, "invalid");
  const retryId = isRunId(input["retryId"]) ? input["retryId"] : null;
  const discussId = isRunId(input["discussId"]) ? input["discussId"] : null;
  if (input["discussId"] !== undefined && (!discussId || options.form || options.review ||
    Object.keys(input).some((key) => key !== "discussId" && key !== "text"))) return reply(400, "invalid");
  if ((input["retryId"] !== undefined && !retryId) || (retryId && buildId)) return reply(400, "invalid");
  const revision = typeof input["revision"] === "string" ? input["revision"].trim() : "";
  if (input["revision"] !== undefined && (!retryId || !revision || revision.length > MAX_REPLY_CHARS || input["tells"] !== undefined || input["text"] !== undefined || input["noteId"] !== undefined || input["questionId"] !== undefined || options.form)) return reply(400, "invalid");
  const retrySeason = retryId ? await deps.replies.seasonProposal(retryId) : null;
  const retry = retryId && !retrySeason ? await deps.replies.proposal(retryId) : null;
  const retryProposal = retrySeason ?? retry;
  if (retryId && (!retryProposal || !["pending", "stale"].includes(retryProposal.status))) return reply(200, "build_stale");
  const draft = buildId ? await deps.replies.proposal(buildId) : null;
  if (buildId && (!draft?.preview.build || draft.status !== "pending")) return reply(200, "build_stale");
  const hours = input["weeklyHours"];
  const weeks = input["weeks"];
  if (draft && hours !== null && (typeof hours !== "number" || !Number.isFinite(hours) || hours < WEEKLY_HOURS_RANGE.min || hours > WEEKLY_HOURS_RANGE.max)) return reply(400, "build_hours");
  if (draft && weeks !== undefined && (draft.preview.build?.weeks === undefined || typeof weeks !== "number" || !Number.isInteger(weeks) || weeks < 1 || weeks > 52)) return reply(400, "invalid");
  const state = await deps.store.state();
  if (!state) return reply(404, "no_coach");
  if (!state.shared) return reply(200, "stopped", { reason: "not_shared" });
  const discussion = discussId ? await deps.replies.seasonProposal(discussId) : null;
  if (discussId && (!discussion || discussion.status !== "pending" || discussion.needsRefresh || discussion.preview.blocked ||
    !state.roadmap || discussion.basis !== basisOf(headOf(state.roadmap.roadmap).id, state.intake))) return reply(409, "build_stale");
  const resume = options.review;
  const pendingSeason = async () => (await deps.replies.seasonProposals("1970-01-01T00:00:00Z", 1, ["pending"]))[0]?.id ?? null;
  if (resume && (!state.roadmap || state.updatedAt !== resume.version || await pendingSeason() !== resume.pending)) return reply(200, "build_stale");
  if (draft && (!state.roadmap || draft.basis !== basisOf(headOf(state.roadmap.roadmap).id, state.intake))) return reply(200, "build_stale");
  // A form gives the changes themselves, which are checked here as the model's are; what the athlete is shown of what they did is made of them, and is not what the browser says it is.
  const formChanges = draft ? [
    ...draft.tells.filter((tell) => tell.kind !== "weekly-hours" && tell.kind !== "clear-weekly-hours").map((tell): Tell =>
      tell.kind === "add-event" && tell.horizon && typeof weeks === "number" && draft.preview.build?.weeks !== undefined
        ? { ...tell, date: addDaysToYmd(tell.date, (weeks - draft.preview.build.weeks) * 7) } : tell),
    ...(hours === null ? maxWeeklyMinutesFromIntake(state.intake) === undefined ? [] : [{ kind: "clear-weekly-hours" } as const]
      : hours === draft.preview.build?.weeklyHours ? draft.tells.filter((tell) => tell.kind === "weekly-hours")
      : [{ kind: "weekly-hours" as const, hours: Number(hours) }]),
  ] : retry && !revision ? retry.tells : input["tells"] === undefined ? null : formTells(input["tells"]);
  if (input["tells"] !== undefined && formChanges === null) return reply(400, "invalid");
  const source = draft ?? retry;
  const original = source?.statementId ? await deps.replies.statement(source.statementId) : null;
  const priorRequest = revision ? withProposalFeedback(source?.priorRequest, original?.text) : source?.priorRequest;
  let said = revision || (original?.text ?? retrySeason?.suggestion ?? (formChanges ? formChanges.flatMap((tell) => tellLines(tell, deps.day)).join("; ") : typeof input["text"] === "string" ? input["text"].trim() : ""));
  if (batch === undefined && (said === "" || said.length > MAX_REPLY_CHARS)) return reply(400, "invalid");
  const noteId = !formChanges && !revision && isRunId(input["noteId"]) ? input["noteId"] : null;
  const questionId = !formChanges && !revision && typeof input["questionId"] === "string" && QUESTION.test(input["questionId"]) ? input["questionId"] : null;

  let config: AzureConfig;
  try {
    config = replyConfig(deps.env);
  } catch (error) {
    if (error instanceof CoachConfigError) return reply(503, "not_set_up");
    throw error;
  }

  // The question an answer answers is the one the coach asked, as it was kept: what the browser says it was is not taken.
  let quote: string | null = discussion?.preview.title ?? null;
  const grouped: { questionId: string; text: string }[] = [];
  const groupedQuestions: string[] = [];
  if (Array.isArray(batch)) {
    const note = (await deps.store.notes(8)).find((run) => run.id === noteId);
    if (!note || batch.length > note.note.questions.length) return reply(400, "invalid");
    const words: string[] = [];
    for (const entry of batch) {
      if (!entry || typeof entry !== "object" || typeof entry.questionId !== "string" || !QUESTION.test(entry.questionId) || typeof entry.text !== "string" || !entry.text.trim() || grouped.some((answer) => answer.questionId === entry.questionId)) return reply(400, "invalid");
      const question = note.note.questions[Number(entry.questionId.slice(1))];
      if (!question) return reply(400, "invalid");
      grouped.push({ questionId: entry.questionId, text: entry.text.trim() });
      groupedQuestions.push(question);
      words.push(`${question}\n${entry.text.trim()}`);
    }
    said = words.join("\n\n");
    if (said.length > MAX_REPLY_CHARS) return reply(400, "invalid");
  }
  if (noteId && questionId) {
    const kept = (await deps.store.notes(8)).find((run) => run.id === noteId);
    quote = kept?.note.questions[Number(questionId.slice(1))] ?? null;
  }
  const answers = grouped.length ? { noteId, questionId: null, answers: grouped } : quote ? { noteId, questionId } : { noteId: null, questionId: null };

  const exported = await deps.readExport();
  if (!exported.ok) return reply(503, "failed", { code: "export" });
  if (resume && exportDay(exported.payload) !== resume.day) return reply(200, "build_stale");
  // What they said a little while ago and what the coach asked after it, so that an answer is read with the question it answers. Without it the words are read as they always were.
  const earlier = formChanges || revision || retrySeason ? [] : await earlierWordsOf(deps.replies, (deps.now ?? (() => new Date()))(), exported.payload);
  // The questions the coach has open for a swimming plan: what they say next may answer them, and is then not asked what it refers to.
  const open = quote || formChanges || revision || retrySeason ? undefined : await openSwimQuestions(deps.replies, state);

  // What the model costs is counted as it is billed, and not from what comes back: a reply that was paid for and then refused has a cost and no result.
  let billed = 0;
  const ledger = storedLedger(deps.store, (amount) => { billed += amount; });
  const billing = billingReplies(deps.replies, ledger);
  const ask: Ask = (call) => askUntil(deadline, deps.ask)(config, call, { ledger });
  // Drawing the season again is the long call, as a change the coach proposes in a note is: it has the time the request has left, is asked once, and is not asked for when too little is left.
  const askRedraw: Ask = async (call) => {
    const left = deadline - Date.now();
    // A checked redraw can stand on its own. Don't start a second full season
    // with only enough time for a small edit. Missing targets still need repair.
    const optionalRewrite = !retrySeason && call.stage === "correction" && call.correction;
    if (left < (optionalRewrite ? MIN_SEASON_CORRECTION_MS : MIN_PROPOSAL_MS)) throw new CoachProviderError("timeout", "Too little of the request is left to draw the season again.");
    return askUntil(deadline, deps.ask)(coachConfigForProposal(deps.env, Math.min(APP_CALL_TIMEOUT_MS, left)), call, { ledger });
  };
  let origin: Awaited<ReturnType<typeof assessmentOrigin>> = null;
  const chatRetry = !discussion && !source && !retrySeason && !questionId && !options.form && !formChanges && !batch && said === REVIEW_AGAIN;
  if (retrySeason || chatRetry) {
    const today = exportDay(exported.payload);
    if (!today || !state.roadmap) return reply(200, "build_failed");
    if (noteWritable(headOf(state.roadmap.roadmap), today)) return reply(200, "stopped", { reason: "week_gone_by" });
    try {
      origin = resume ? { request: resume.request, words: resume.athleteSaid } : retrySeason
        ? await assessmentOrigin(retrySeason, deps.replies)
        : await priorReview(deps.replies, basisOf(headOf(state.roadmap.roadmap).id, state.intake));
      if (!origin && (chatRetry || retrySeason?.because.athleteSaid === REVIEW_AGAIN)) return reply(409, "review_missing");
    } catch {
      return reply(503, "failed", { code: "error" });
    }
  }
  if (resume && retrySeason && !origin) return reply(200, "build_stale");
  if (retrySeason && !origin) {
    // The second reader has what the request has left, and is not asked for when too little is.
    const askReview: Ask | undefined = reviewIsOn(deps.env) ? async (call) => {
      const left = deadline - Date.now();
      if (left < MIN_REVIEW_MS) throw new CoachProviderError("timeout", "Too little of the request is left to read the change.");
      return askUntil(deadline, deps.ask)(coachConfigForReview(deps.env, Math.min(APP_CALL_TIMEOUT_MS, left)), call, { ledger });
    } : undefined;
    try {
      const athleteSaid = withProposalFeedback(retrySeason.because.athleteSaid, revision);
      if (retrySeason.adjustment && !revision) {
        const latest = await deps.replies.replies(retrySeason.createdAt, 1, { chatOnly: true });
        if (!state.roadmap || retrySeason.basis !== basisOf(headOf(state.roadmap.roadmap).id, state.intake) ||
          latest.some((message) => Date.parse(message.recordedAt) > Date.parse(retrySeason.createdAt))) return reply(200, "build_stale");
      }
      const conversation = await conversationFor(deps.store, deps.replies, profileTimeZone(exported.payload), { state });
      const rebuilt = await proposeSeason({ raw: exported.payload, state, suggestion: retrySeason.suggestion, refreshing: true,
        ...(retrySeason.adjustment ? { adjustment: revision ? { ...retrySeason.adjustment, commitments: [] } : retrySeason.adjustment } : {}),
        ...(athleteSaid ? { athleteSaid, previousProposal: retrySeason.candidate.phases } : {}), ...(conversation ? { conversation } : {}), ask: askRedraw, ...(askReview ? { review: askReview } : {}), day: deps.day });
      if (rebuilt.status !== "proposed") {
        await billing.keepCost(Math.max(billed, "costUsd" in rebuilt ? rebuilt.costUsd : 0), "season");
        return reply(200, "build_failed");
      }
      const made = await billing.keepSeason({ noteId: retrySeason.noteId, proposal: rebuilt.proposal, costUsd: Math.max(billed, rebuilt.costUsd), ...(retrySeason.status === "stale" ? { replaces: retrySeason.id } : {}) });
      return reply(200, "previewed", { proposalId: made.proposalId });
    } catch {
      await billing.keepCost(billed).catch(() => console.error("Coach cost not saved"));
      return reply(503, "failed", { code: "not_kept" });
    }
  }
  // Whatever goes wrong in the reading, what the model was billed is kept: a reply paid for and then lost to an error has a cost and no result.
  let read: Awaited<ReturnType<typeof readReply>> | { status: "reassess"; assessment: AssessmentInput; costUsd: 0; followUp?: never };
  try {
    const history = state.roadmap ? await Promise.all([
      formChanges ? null : deps.replies.weekProposals("1970-01-01T00:00:00Z", 20, ["approved"]).catch(() => {
        console.warn(JSON.stringify({ event: "coach_reply_layouts_unread" }));
        return null;
      }),
      conversationFor(deps.store, deps.replies, profileTimeZone(exported.payload), { state, ...(!formChanges && { interpreting: true, query: said }) }),
    ]).then(([layouts, conversation]) => ({ layouts, conversation })) : undefined;
    const reassess = resume?.request ?? origin?.request;
    if (reassess && state.roadmap) {
      const today = exportDay(exported.payload);
      if (!today) return reply(200, "build_failed");
      const context = replyContextOf(replyRecordAtExport(exported.payload), today, state.roadmap.roadmap, watchRulesFromIntake(state.intake), history);
      read = { status: "reassess", costUsd: 0, assessment: { request: reassess, context } };
    } else if (formChanges) {
      read = await readChanges({ raw: exported.payload, state, tells: formChanges, said: withProposalFeedback(priorRequest, said) ?? said, askRedraw, reviewGoals: retry !== null, conversation: history?.conversation });
    } else {
      const findings = discussion?.assessment
        ? (await deps.replies.says("1970-01-01T00:00:00Z", 1, [discussion.noteId]))[0]?.sections
        : undefined;
      read = await readReply({
        raw: exported.payload, state, said: origin?.words ?? said, answering: discussion ? null : grouped.length ? groupedQuestions.join("\n") : quote,
        ...(discussion ? { discussion: { phases: discussion.candidate.phases, differences: discussion.preview.differences ?? [],
          recommendation: discussion.suggestion, findings, warnings: discussion.preview.lines.filter((line) => line.tone === "warn").map((line) => line.text) } } : {}),
        ...(grouped.length ? { athleteWords: grouped.map((answer) => answer.text).join("\n") } : {}),
        ...(open ? { open } : {}), earlier, ...(history ? { history } : {}), ask, askRedraw: origin ? undefined : askRedraw, reviewGoals: true,
        ...(retry && revision ? { revising: { request: priorRequest ?? null, changes: retry.tells } } : {}),
      });
    }
  } catch {
    await billing.keepCost(billed).catch(() => console.error("Coach cost not saved"));
    return reply(200, "failed", { code: "error" });
  }
  if (read.status === "stopped") {
    // A reply stopped after the model read it was still paid for.
    const spent = Math.max(read.costUsd ?? 0, billed);
    if (spent > 0) await billing.keepCost(spent).catch(() => console.error("Coach cost not saved"));
    return reply(200, "stopped", { reason: read.reason });
  }
  if (read.status === "failed") {
    if (read.code === "timeout") console.warn(JSON.stringify({ event: "coach_reply_timeout", stage: "interpretation" }));
    await billing.keepCost(Math.max(read.costUsd, billed)).catch(() => console.error("Coach cost not saved"));
    return reply(200, "failed", { code: read.code });
  }

  if (origin && !read.assessment) {
    await billing.keepCost(Math.max(billed, read.costUsd));
    return reply(200, "build_failed");
  }
  const firstCost = Math.max(read.costUsd, billed);
  const runAssessment = async (assessment: AssessmentInput, updates?: FollowUp): Promise<ReplyRequest> => {
    const { request, context } = assessment;
    const today = exportDay(exported.payload);
    if (request.propose && state.roadmap && today && noteWritable(headOf(state.roadmap.roadmap), today)) {
      await billing.keepCost(firstCost);
      return reply(200, "stopped", { reason: "week_gone_by" });
    }
    const planTier = request.scope === "season" || request.scope === "block";
    const assessmentDeadline = planTier ? deps.deadline ?? deadline : deadline;
    const assess: Ask = async (call) => {
      const left = assessmentDeadline - Date.now();
      if (left < MIN_PROPOSAL_MS) {
        console.warn(JSON.stringify({ event: "coach_assessment_skipped", stage: call.stage, correction: call.correction ?? null, reason: "deadline" }));
        throw new CoachProviderError("timeout", "Too little time for an assessment.");
      }
      const tier = planTier
        ? { ...coachConfigForReview(deps.env, left), maxOutputTokens: PROPOSAL_OUTPUT_TOKENS }
        : coachConfigForProposal(deps.env, Math.min(APP_CALL_TIMEOUT_MS, left));
      const format = call.format === "programme_correction" ? "programme" : call.format;
      if (format === "athlete" || format === "strategy" || format === "strategy_page" || format === "programme") {
        tier.maxOutputTokens = (format === "strategy" || format === "strategy_page") && resume?.stage?.step === "strategy" && resume.stage.outputLimited
          ? STRATEGY_RESUME_TOKENS : STAGE_TOKENS[format];
        tier.reasoningEffort = format === "programme" || format === "strategy_page" ? "low" : "medium";
      } else if (call.format === "overlap_repair") {
        tier.reasoningEffort = "low";
        tier.maxOutputTokens = 2048;
      } else if (call.format === "commitment_repair" || call.format === "minimum_repair") {
        tier.reasoningEffort = "low";
        // Reserve space for the affected rows and reasoning, not a new season.
        tier.maxOutputTokens = Math.min(tier.maxOutputTokens, 2048 + Buffer.byteLength(call.prepared.body));
      }
      return askUntil(assessmentDeadline, deps.ask)(tier, call, { ledger });
    };
    let owed = firstCost;
    try {
      const athleteSaid = resume?.athleteSaid ?? (origin ? withProposalFeedback(origin.words, revision)! : withProposalFeedback(assessment.originalRequest, said)!);
      if (planTier && deps.enqueueReview && !resume && state.roadmap && today) {
        await billing.keepCost(firstCost);
        owed = 0;
        if (!state.updatedAt) return reply(503, "failed", { code: "not_kept" });
        return await deps.enqueueReview({
          input: retrySeason ? { retryId: retrySeason.id, ...(revision ? { revision } : {}) } : { text: said, ...answers },
          request, athleteSaid, updates, version: state.updatedAt, day: today, pending: await pendingSeason(),
          ...(request.scope === "season" ? { stage: { step: "athlete" as const } } : {}),
        });
      }
      // A paused pre-split initial call has no draft to lose. Existing correction
      // checkpoints continue on the contract under which they were created.
      const stage = resume?.stage ?? (resume && !resume.repair && request.scope === "season" ? { step: "athlete" as const } : undefined);
      if (request.evidence && state.roadmap && today) {
        await addRequestedHistory(assessment, deps.store, deps.replies, state.roadmap.roadmap, exported.payload, today, watchRulesFromIntake(state.intake));
      }
      const result = await proposeSeason({ raw: exported.payload, state, athleteSaid,
        ...(revision && retrySeason ? { previousProposal: retrySeason.candidate.phases } : {}),
        ...(resume ? { background: { repair: resume.repair, stage } } : {}),
        assessment, conversation: context.training.pastConversation, ask: assess, day: deps.day });
      owed = Math.max(billed, firstCost + ("costUsd" in result ? result.costUsd : 0));
      if (resume) {
        await billing.keepCost(owed, "season");
        owed = 0;
        const current = await deps.store.state();
        if (!current?.shared || current.updatedAt !== resume.version || await pendingSeason() !== resume.pending) return reply(200, "build_stale");
      }
      if (result.status === "stale") return reply(200, "build_stale");
      if (result.status === "advance") {
        if (!resume || !deps.enqueueReview) throw new Error("Missing review continuation");
        return await deps.enqueueReview({ ...resume, stage: result.stage });
      }
      if (result.status === "correction") {
        if (!resume || !deps.enqueueReview) throw new Error("Missing review continuation");
        const next = stage?.step === "validation" ? {
          step: "programme" as const, digest: stage.digest, findings: stage.findings, strategy: stage.strategy,
        } : stage;
        return await deps.enqueueReview({ ...resume, stage: next, repair: result.repair });
      }
      if (result.status === "failed" && result.code === "timeout") {
        console.warn(JSON.stringify({ event: "coach_reply_timeout", stage: resume?.repair ? "correction" : stage?.step ?? "assessment", scope: request.scope }));
      }
      const failure = result.status === "failed" ? { code: result.code, ...(result.issue ? { issue: result.issue } : {}) } : null;
      // A partial chat entry would change the evidence digest on resume.
      if (failure && stage && !(stage.step === "strategy" && result.assessment)) return reply(200, "failed", failure);
      if (failure && resume?.findingsSaved) return reply(200, "failed", { ...failure, assessmentSaved: true });
      if (!result.assessment) {
        await billing.keepCost(owed, "season");
        if (result.status === "stopped") return reply(200, "stopped", { reason: result.reason });
        return reply(200, "failed", failure ?? { code: "not_read", issue: "assessment" });
      }
      const { text, sections, question, evidence, unmatched } = result.assessment;
      const followUp = question ? { ...updates, asked: [question], assessment: request, assessmentText: athleteSaid } : updates;
      const { statementId } = await billing.keep({ text: origin ? revision || REVIEW_AGAIN : said, ...answers, quote, reading: "words", says: text,
        reviewOrigin: { request, words: athleteSaid },
        followUp, sections, evidence, saysUnmatched: unmatched, costUsd: owed });
      owed = 0;
      if (failure) return reply(200, "failed", { ...failure, assessmentSaved: true });
      if (result.status === "refused" && retrySeason) {
        return reply(200, "failed", { code: "not_read", issue: "constraints", assessmentSaved: true });
      }
      if ("proposal" in result && result.proposal) {
        // Chat-originated season proposals belong to the request, not the most recent weekly note.
        const made = await billing.keepSeason({ noteId: statementId, proposal: result.proposal, costUsd: 0,
          ...(retrySeason ? { replaces: retrySeason.id } : {}) });
        return reply(200, "previewed", { proposalId: made.proposalId });
      }
      if (retrySeason?.status === "pending") await deps.replies.decide(retrySeason.id, "superseded");
      return reply(200, "nothing");
    } catch {
      if (owed) await billing.keepCost(Math.max(owed, billed), "season").catch(() => console.error("Coach cost not saved"));
      return reply(503, "failed", { code: "not_kept" });
    }
  };
  if (read.status === "reassess") return runAssessment(read.assessment, resume?.updates);
  if (read.assessment && !source && !options.form) return runAssessment(read.assessment, read.followUp);

  const { considered, unclear } = read;
  // Only an uncommitted planning request may be replayed after reviewing the
  // week. Never resubmit a workout, health report or accepted change.
  if (considered.reviewDue && !read.did && !read.followUp?.symptom) {
    await billing.keepCost(firstCost);
    return reply(200, "stopped", { reason: "week_gone_by" });
  }
  // The second call is counted even when nothing came of it, so that what was billed is what is kept.
  const costUsd = firstCost;
  if (draft && (!read.redraw || considered.refused.length > 0)) {
    await billing.keepCost(costUsd).catch(() => console.error("Coach cost not saved"));
    return reply(200, "build_failed");
  }
  const kept = { text: said, ...answers, quote, costUsd, ...(read.followUp ? { followUp: read.followUp } : {}), ...(options.form ? { form: true as const } : {}), ...(read.evidence ? { evidence: read.evidence } : {}), ...(read.says ? { says: read.says, ...(read.saysUnmatched && read.saysUnmatched.length > 0 ? { saysUnmatched: read.saysUnmatched } : {}) } : {}) };
  const reviewGoal = !draft && !options.form && considered.redraw && considered.taken.some((tell) => tell.kind === "add-event" && tell.goal);

  // A workout they say they did is read apart from what they changed, once, with what is left of the request. It changes nothing in the plan, and is saved only when they say so.
  let workout: LogRead | null = null;
  let workoutCost = 0;
  if (read.did) {
    const left = deadline - Date.now();
    const before = billed;
    const askWorkout: Ask = (call) => askUntil(deadline, deps.ask)({ ...workoutConfig(deps.env), timeoutMs: Math.min(APP_CALL_TIMEOUT_MS, left) }, call, { ledger });
    try {
      workout = left < MIN_WORKOUT_MS ? { status: "failed", code: "timeout", costUsd: 0 } : await readWorkoutLog({ raw: exported.payload, said, earlier, ask: askWorkout });
    } catch {
      workout = { status: "failed", code: "error", costUsd: 0 };
    }
    workoutCost = Math.max(workout.costUsd, billed - before);
  }
  const cards = workout?.status === "read" ? [workout.checked, ...(workout.also ?? [])].flatMap((one) => (one.ok ? [one] : [])) : [];
  const checked = cards[0] ?? null;
  // What the reader needs to know before it can write the workout down is asked of the athlete, and no workout is made of the words until they answer.
  const asking = workout?.status === "asking" ? workout.ask.map((text) => ({ tone: "ask" as const, text })) : [];
  // What of the workouts they told could not be written down, as a line each when others could: it holds none of their words.
  const leftOut = workout?.status === "read" && cards.length > 0 ? [workout.checked, ...(workout.also ?? [])].flatMap((one) => (one.ok ? [] : [{ tone: "warn" as const, text: noWorkoutText(one) }])) : [];
  // Why no workout came of what they said, as one line: it holds none of their words.
  const noWorkout = asking.length > 0 ? asking : workout !== null && checked === null ? [{ tone: "warn" as const, text: workout.status === "read" ? noWorkoutText(workout.checked) : NO_WORKOUT }] : leftOut;
  // Only a workout: nothing they said changes the plan, and the line the plan's reading would give is not the answer to it. What was refused of the rest stands beside the words.
  const onlyWorkout = read.did && considered.taken.length === 0;
  // What the words left open, and why the changes in them were not taken, stand beside the words: the athlete is told of them when a workout is all that came of it.
  const beside = [...readingLines(considered, read.unclear, deps.day), ...(read.held ? [{ tone: "warn" as const, text: read.held }] : []), ...leftOut];

  let owed = costUsd + workoutCost;
  // Each separate workout they told is a card of its own, from the same words: the cost of reading them is counted once, with the first.
  const keepCards = async (statementId: string) => {
    let first: Awaited<ReturnType<ReplyStore["keepLog"]>> | undefined;
    for (const [index, one] of cards.entries()) {
      const made = await billing.keepLog({ log: one.log, unmatched: one.unmatched, incomplete: one.incomplete, warnings: one.warnings, statementId, costUsd: index === 0 ? workoutCost : 0 });
      if (index === 0) { first = made; owed -= workoutCost; }
    }
    return first!;
  };
  try {
    const replacesPlanWithSettings = (source?.preview.build || source?.preview.phases || source?.preview.ahead) && considered.effect === "intake" && !reviewGoal;
    if (revision && (considered.effect === "none" || (considered.effect === "blocked" && !reviewGoal) || replacesPlanWithSettings || considered.refused.length > 0 || unclear.length > 0)) {
      const lines = beside.filter((line) => line.tone !== "ok");
      await billing.keep({ ...kept, costUsd: owed, reading: "nothing", lines: lines.length ? lines : [{ tone: "warn", text: "No updated proposal was made." }] });
      return reply(200, "nothing");
    }
    if (onlyWorkout) {
      if (!workout || workout.status === "failed") {
        await billing.keepCost(owed).catch(() => console.error("Coach cost not saved"));
        return reply(200, "failed", { code: workout?.status === "failed" ? workout.code : "error" });
      }
      if (!checked) {
        await billing.keep({ ...kept, costUsd: owed, reading: "nothing", lines: [...beside, ...noWorkout] });
        return reply(200, "nothing");
      }
      // Changes the season could not take go with the workout as the line that says so, kept with the words.
      const { statementId } = await billing.keep(beside.length > 0 ? { ...kept, reading: "nothing", lines: beside } : { ...kept, reading: "words" });
      owed -= costUsd;
      const made = await keepCards(statementId);
      return reply(200, "log", made.already ? { already: true, status: made.status } : {});
    }

    // What the athlete said that changes the plan is kept as it always was, and a workout they told with it is kept beside it, as a card of its own.
    const withWorkout = checked ? 0 : workoutCost;
    let statementId: string;
    let proposalId: string | null = null;
    if (considered.effect === "none") {
      const lines = [...readingLines(considered, unclear, deps.day), ...(read.held ? [{ tone: "warn" as const, text: read.held }] : [])];
      if (options.seen) options.seen.lines = lines;
      // Words that only asked something are answered and nothing more: the line that says nothing changes is not a reply to them.
      ({ statementId } = lines.length === 0 && (read.says || quote || grouped.length > 0)
        ? await billing.keep({ ...kept, costUsd: costUsd + withWorkout, reading: "words" })
        : await billing.keep({ ...kept, costUsd: costUsd + withWorkout, reading: "nothing", lines }));
    } else {
      const preview: PreviewRecord = previewRecordOf(considered, unclear, deps.day);
      if (reviewGoal && (unclear.length > 0 || considered.refused.length > 0)) {
        preview.title = "Before building the plan";
        preview.blocked = "Resolve the details above first.";
      } else if (reviewGoal) {
        const inputs = athleteSkeleton(exported.payload, considered.told, { asOf: exportDay(exported.payload)!, externalRuns: isExternallyProgrammed(considered.told, "run") });
        const races = inputs.events.filter((event) => !event.goal);
        preview.title = "What I’ll use to build the plan";
        preview.blocked = null;
        preview.lines = [
          ...considered.taken.filter((tell) => tell.kind !== "weekly-hours" && tell.kind !== "clear-weekly-hours").flatMap((tell) => tell.kind === "add-event" && tell.horizon
            ? [tell.from ? `${tell.name} from ${deps.day(tell.from)}` : tell.name] : tellLines(tell, deps.day)).map((text) => ({ tone: "ok" as const, text })),
          ...races.map((race) => ({ tone: "ok" as const, text: `${race.name ?? "Event"} · ${deps.day(race.date)}` })),
          ...inputs.sessionLimits.map((limit) => ({ tone: "ok" as const, text: tellLines({ kind: "session-limit", ...limit }, deps.day)[0]! })),
          ...runScheduleFromIntake(considered.told).map((run) => ({ tone: "ok" as const, text: `Run · ${run.day}${run.kind ? ` · ${run.kind}` : ""}` })),
          { tone: "ok", text: `Typical recent week: ${trainingTime(baselineFrom(inputs.recent).total)} logged (as of ${deps.day(exportDay(exported.payload)!)})` },
        ];
        const horizons = considered.taken.filter((tell) => tell.kind === "add-event" && tell.horizon);
        const goal = horizons.length === 1 ? horizons[0] : undefined;
        const weeks = goal && goal.kind === "add-event" ? Math.floor(daysBetweenYmd(goal.from ?? mondayOfYmd(exportDay(exported.payload)!), goal.date) / 7) + 1 : undefined;
        const minutes = maxWeeklyMinutesFromIntake(considered.told);
        preview.build = { weeklyHours: minutes === undefined ? null : minutes / 60, ...(weeks !== undefined ? { weeks } : {}) };
      }
      if (draft && read.redraw) {
        preview.title = "Proposed training plan";
        preview.phases = read.redraw.candidate.phases.map((phase) => ({
          label: `${PHASE_LABEL[phase.role]} · ${deps.day(phase.from)}–${deps.day(phase.until)}`,
          objective: withDays(phase.objective, deps.day),
        }));
        preview.fact = null;
      }
      if (options.seen) options.seen.preview = preview;
      ({ statementId, proposalId } = await billing.keep({ ...kept, costUsd: costUsd + withWorkout, reading: "proposal", basis: considered.basis, tells: considered.taken, preview: { ...preview, lines: [...preview.lines, ...noWorkout] }, ...(read.redraw ? { redraw: read.redraw } : {}), ...(priorRequest ? { priorRequest } : {}), ...(source?.status === "stale" ? { replaces: source.id } : {}) }));
    }
    owed -= costUsd + withWorkout;
    if (source?.status === "pending" && proposalId) await deps.replies.decide(source.id, "superseded").catch(() => false);
    if (checked) await keepCards(statementId);
    // Notes are kept as they were told, with no card to apply: the card stays, applied, with how to take it back. When that cannot be done it is left to apply, as any change is.
    if (proposalId && !options.form && !revision && keptAtOnce(considered)) await applyRequest(deps, { proposalId }).catch(() => undefined);
    return proposalId ? reply(200, "previewed", { proposalId }) : reply(200, "nothing");
  } catch {
    await billing.keepCost(owed).catch(() => console.error("Coach cost not saved"));
    return reply(503, "failed", { code: "not_kept" });
  }
}

/** What the athlete told the coach to remember, or to forget, or that nothing hurts or restricts them, and nothing else: it moves nothing of the season and has nothing to look over, so it is kept as they said it. */
const keptAtOnce = (considered: Considered): boolean =>
  considered.effect === "intake" && considered.refused.length === 0 && considered.taken.length > 0 && considered.taken.every((tell) => isNoteTell(tell) || tell.kind === "no-restrictions");

/** What `applyRequest` is given beyond the coach's state and what it keeps: the athlete's own day, which a change to the season is held against, and what saves a workout. */
export type ApplyDeps = Pick<ReplyDeps, "store" | "replies" | "readExport"> & {
  resolveMovements?: (id: string, choices: MovementSelections) => Promise<ReplyRequest>;
  today?: string;
  /** Writes a workout as the app's own logger does; a workout cannot be saved without it. */
  workouts?: WorkoutWriter;
  /** Writes an accepted week into the athlete's plan. Without it accepting a week writes nothing. */
  weeks?: WeekWriter;
  /** Writes an accepted swimming plan through the swimming module. Without it accepting a swimming plan writes nothing and is not marked. */
  swims?: SwimWriter;
  /** Puts what they told the coach of their injuries on their injuries list. Without it a reading that holds an injury cannot be applied. */
  injuries?: InjuryWriter;
  /** Keeps what they told the coach of how they swim in their profile. Without it a reading that holds one cannot be applied. */
  swimFacts?: SwimFactsWriter;
  now?: () => Date;
};

/** What the athlete confirmed of a week that asked: the program to replace, the sessions already planned, and the schedule they were shown. Only what is shaped like one is taken. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function confirmOf(body: unknown): WeekWriteConfirm | undefined {
  const raw = typeof body === "object" && body !== null ? (body as Record<string, unknown>)["confirm"] : undefined;
  if (typeof raw !== "object" || raw === null) return undefined;
  const { replaceBlockId, acceptOverlap, revision } = raw as Record<string, unknown>;
  return {
    ...(typeof replaceBlockId === "string" && UUID.test(replaceBlockId) ? { replaceBlockId } : {}),
    ...(acceptOverlap === true ? { acceptOverlap: true } : {}),
    ...(typeof revision === "string" && /^[a-f0-9]{32}$/.test(revision) ? { revision } : {}),
  };
}

/**
 * Applies a proposal the athlete was shown. What it comes to is worked out again from the state as it is now, and it is kept only if that is what they were shown and the state has not changed
 * since it was read: otherwise it is stale and nothing is kept. The intake and the season are kept together or not at all.
 */
/** `today` is the athlete's own day, which a change to the season is held against: once its first week is over it is not one to apply. */
export async function applyRequest(deps: ApplyDeps, body: unknown): Promise<ReplyRequest> {
  const id = typeof body === "object" && body !== null ? (body as Record<string, unknown>)["proposalId"] : undefined;
  if (!isRunId(id)) return reply(400, "invalid");
  const season = await deps.replies.seasonProposal(id);
  if (season) return applySeason(deps, season);
  const week = await deps.replies.weekProposal(id);
  if (week) {
    const confirm = typeof body === "object" && body && "confirm" in body ? body.confirm : undefined;
    const selecting = typeof confirm === "object" && confirm && "movements" in confirm;
    if (week.layout.movementReview || selecting) {
      if (week.status !== "pending" || !week.layout.movementReview) return reply(200, "stale");
      const choices = movementSelections.safeParse(selecting ? confirm.movements : null);
      if (!choices.success || !deps.resolveMovements) return reply(200, "blocked", { reason: "Choose the missing exercises first." });
      return deps.resolveMovements(week.id, choices.data);
    }
    return applyWeek(deps, week, confirmOf(body));
  }
  const swim = await deps.replies.swimProposal(id);
  if (swim) return applySwim(deps, swim);
  const workout = await deps.replies.logProposal(id);
  if (workout) return applyLog(deps, workout);
  const proposal = await deps.replies.proposal(id);
  if (!proposal) return reply(404, "gone");
  if (proposal.status !== "pending") return reply(200, "decided", { status: proposal.status });
  if (proposal.preview.build) return reply(200, "blocked", { reason: "Build the plan first." });

  const state = await deps.store.state();
  if (!state) return reply(404, "no_coach");
  if (state.storagePending) return reply(503, "failed", { code: "not_kept" });
  const exported = await deps.readExport();
  if (!exported.ok) return reply(503, "failed", { code: "export" });

  const applied = applyReply({ raw: exported.payload, state, tells: proposal.tells, basis: proposal.basis, healthOnly: proposal.preview.healthOnly, ...(proposal.redraw ? { redraw: proposal.redraw } : {}) });
  if (applied.status === "blocked") return reply(200, "blocked", { reason: applied.reason });
  const stale = async () => { await deps.replies.decide(id, "stale"); return reply(200, "stale"); };
  if (applied.status === "stale" || !state.updatedAt) return stale();

  const { considered } = applied;
  // What they told the coach of their injuries goes on their injuries list first, which is put there once however many times this is applied: a change to what the coach holds that then could not be kept takes it off again, and a write
  // that failed leaves nothing on the list, so the athlete applies it again.
  const writes = injuryWritesOf(proposal.tells, activeInjuriesOf(exported.payload), proposal.id);
  let limitations: LimitationUndo | undefined;
  if (writes.length > 0) {
    const written = deps.injuries ? await deps.injuries.write(writes) : null;
    if (written?.status !== "written") return reply(503, "failed", { code: "not_kept" });
    limitations = written.undo;
  }
  // What they told the coach of how they swim goes in their profile, where Settings and the swimming setup read it: a pool, once the day they gave has come, and the strokes, equipment, level and distance. Written once however many times this is applied.
  const steps = swimFactsWritesOf(proposal.tells, exportDay(exported.payload) ?? deps.today ?? "");
  let swimFacts: SwimFactsUndo | undefined;
  const compensate = async () => {
    // Another application of this very proposal may have won using the same
    // deterministic injury id. Its writes are no longer ours to take back.
    if (!limitations && !swimFacts) return true;
    if ((await deps.replies.proposal(id))?.status === "approved") return true;
    const injury = limitations && await deps.injuries?.undo(limitations);
    const profile = swimFacts && await deps.swimFacts?.undo(swimFacts);
    return (!limitations || injury?.status === "undone") && (!swimFacts || profile?.status === "undone");
  };
  if (steps.length > 0 && (deps.swimFacts || proposal.tells.some((tell) => tell.kind === "swim-facts"))) {
    const written = deps.swimFacts ? await deps.swimFacts.write(steps) : null;
    if (written?.status !== "written") {
      await compensate();
      return reply(503, "failed", { code: "not_kept" });
    }
    swimFacts = written.undo ?? undefined;
  }
  let kept: boolean;
  try {
    kept = await deps.replies.keepTold({ proposalId: id, intake: considered.told, roadmap: considered.revised, expectedUpdatedAt: state.updatedAt });
  } catch {
    await compensate();
    return reply(503, "failed", { code: "not_kept" });
  }
  // A write that lost to another one is not decided here: the other may be this same proposal applied from another tab, and the page shows an open proposal against a changed plan as stale on its own.
  if (!kept) {
    if (!(await compensate())) return reply(503, "failed", { code: "not_kept" });
    return reply(200, "stale");
  }
  const undoable = await keepUndoOf(deps.replies, id, proposal.statementId, state, { intake: considered.told, roadmap: considered.revised ?? state.roadmap }, limitations, swimFacts);
  return reply(200, "applied", { undoable, ...(swimFacts ? { swimFacts: true } : {}) });
}

/**
 * A change made with a form in the Coach view, applied where it was made: what it comes to is worked out and checked as any change is, and when it can be applied it is applied, with no model asked to read it (the season is drawn
 * again by the coach for a change to the events, as for any). What the athlete is told is what changed beyond what they set, and how to put it back; the conversation shows nothing of it. A change that cannot be applied is kept as nothing, with why.
 */
export async function changeRequest(deps: ReplyDeps & ApplyDeps, body: unknown): Promise<ReplyRequest> {
  const input = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const tells = formTells(input["tells"]);
  if (tells === null) return reply(400, "invalid");
  const seen: SeenReading = {};
  const told = await tellRequest(deps, { tells }, { form: true, seen });
  if (told.body.kind === "nothing") return reply(200, "refused", { lines: seen.lines ?? [] });
  if (told.body.kind !== "previewed" || typeof told.body["proposalId"] !== "string" || !seen.preview) return told;
  const proposalId = told.body["proposalId"];
  // What cannot be applied is not left open to be applied later, since nothing shows it.
  const close = async () => { await deps.replies.decide(proposalId, "rejected").catch(() => false); };
  if (seen.preview.blocked !== null) {
    await close();
    return reply(200, "blocked", { reason: seen.preview.blocked });
  }
  const applied = await applyRequest(deps, { proposalId });
  if (applied.body.kind !== "applied") {
    await close();
    return applied;
  }
  // What they set is already what they see; the rest is what moved with it.
  const set = new Set(tells.flatMap((tell) => tellLines(tell, deps.day)));
  return reply(200, "applied", {
    proposalId, undoable: applied.body["undoable"] === true, lines: seen.preview.lines.filter((line) => !(line.tone === "ok" && set.has(line.text))), fact: seen.preview.fact,
    ...(applied.body["swimFacts"] === true ? { swimFacts: true } : {}),
  });
}

/** Keeps how to put a change back, and says whether it can be: a change that moved nothing it could take back, or whose record was not kept, is applied all the same. */
async function keepUndoOf(replies: ReplyStore, proposalId: string, statementId: string | null, before: Held, after: Held, limitations?: LimitationUndo, swimFacts?: SwimFactsUndo): Promise<boolean> {
  const plan = undoPlanOf(before, after, limitations, swimFacts);
  if (!plan) return false;
  return replies.keepUndo({ proposalId, statementId, plan }).then(() => true, () => false);
}

/**
 * Saves a workout the athlete told the coach, once they say so. What is saved is what they were shown, held to the bounds and the catalog again, and written as a free session the way the app's own logger writes one, then completed.
 * Nothing about the plan, what they told the coach or the season changes. It is marked approved only once the session is complete, and a save that failed part of the way is finished by the next one without writing anything twice.
 */
async function applyLog(deps: ApplyDeps, proposal: StoredLogProposal): Promise<ReplyRequest> {
  if (proposal.status !== "pending") return reply(200, "decided", { status: proposal.status });
  if (!deps.workouts) return reply(503, "not_set_up");
  const exported = await deps.readExport();
  if (!exported.ok) return reply(503, "failed", { code: "export" });
  const state = await deps.store.state();
  let saved: Awaited<ReturnType<typeof saveWorkout>>;
  try {
    saved = await saveWorkout({
      proposalId: proposal.id, log: proposal.log, catalog: catalogFor(exported.payload), writer: deps.workouts, raw: exported.payload,
      ...(state ? { rules: watchRulesFromIntake(state.intake) } : {}), now: (deps.now ?? (() => new Date()))(),
    });
  } catch {
    return reply(503, "failed", { code: "not_kept" });
  }
  if (saved.status === "failed") {
    console.error(JSON.stringify({ event: "coach_log_save_failed", step: saved.step }));
    return reply(503, "failed", { code: "not_kept" });
  }
  if (saved.status !== "saved") {
    console.error(JSON.stringify({ event: "coach_log_unsaveable", status: saved.status, problems: saved.status === "invalid" ? saved.problems.slice(0, 8) : [] }));
    await deps.replies.decide(proposal.id, "stale").catch(() => false);
    return reply(200, "stale");
  }
  // What the workout was taken to be is kept for the card, and a failure to keep it does not undo the save.
  const keptSaved = await deps.replies.keepSaved({ proposalId: proposal.id, sessionId: saved.sessionId, watch: saved.watch }).then(() => true, () => false);
  const decided = await deps.replies.decide(proposal.id, "approved").catch(() => null);
  if (decided === false) return reply(200, "decided", { status: (await deps.replies.logProposal(proposal.id).catch(() => null))?.status ?? "approved" });
  return reply(200, "applied", { undoable: keptSaved });
}

/**
 * Accepts the coach's layout of a week. Accepting marks the proposal approved, which is the coach's own record of the week, read against what they did by the next layout and the next note, and, where a writer is
 * given, adds the week's strength and HYROX sessions to the athlete's plan first: only what the athlete confirms replaces a program or goes on a day that has something planned, and a week that could not be written is
 * not marked, so that accepting it again tries again. It is accepted only while the week is not over, the plan's first week is still this one on the revision it was laid out for, and what the athlete has stated since
 * still holds it (a day or kind they cannot train, a limit on a session, runs set elsewhere); otherwise it is stale.
 */
async function applyWeek(deps: ApplyDeps, proposal: StoredWeekProposal, confirm?: WeekWriteConfirm): Promise<ReplyRequest> {
  if (proposal.status !== "pending") return reply(200, "decided", { status: proposal.status });
  const state = await deps.store.state();
  if (!state) return reply(404, "no_coach");
  const stale = async () => { await deps.replies.decide(proposal.id, "stale"); return reply(200, "stale"); };
  if (!state.roadmap) return stale();
  const head = headOf(state.roadmap.roadmap);
  if (weekBasisOf(head) !== proposal.basis) return stale();
  const read = await deps.readExport().catch(() => null);
  if (!read?.ok) return reply(503, "failed", { code: "injuries_unread" });
  // The days before today are not held against it: they were the coming days when it was laid out. What the athlete has stated since is: when it no longer fits, it is final as stale and the page says so in its own line.
  const from = deps.today ?? exportDay(read.payload) ?? proposal.weekStart;
  if (addDaysToYmd(proposal.weekStart, 6) < from) return stale();
  if (deps.weeks && hasUnscheduledSwim(proposal.layout, from)) return stale();
  // The injuries on their list are stated too, and not in what they told the coach, and what is written to the plan is held to the list again. A list that cannot be read is not an empty one: nothing is written, and accepting again tries again.
  const injuries = avoidFromInjuries(activeInjuriesOf(read.payload));
  const catalog = planningCatalog(read.payload);
  const rules = watchRulesFromIntake(state.intake);
  const sessions = fusedSessionsWithSources(read.payload, rules);
  const record = { ...completedWeek(sessions, proposal.weekStart, from),
    calendar: deps.weeks ? preservedWeek(read.payload, proposal.weekStart, from) : undefined };
  const completedRuns = deps.weeks ? runOverlaps(read.payload, proposal.layout, from, rules, sessions) : [];
  const swim = proposal.swimProposalId ? await deps.replies.swimProposal(proposal.swimProposalId) : null;
  if (proposal.swimProposalId && (!swim?.plan || (swim.status !== "pending" && swim.status !== "approved"))) return stale();
  if (swim?.status === "pending" && swim.plan?.allocationByWeek) {
    const visits = proposedSwimWeek(swim.plan, proposal.weekStart, from)?.sessions ?? [];
    const offered = DAYS.flatMap((day, i) => addDaysToYmd(proposal.weekStart, i) < from ? [] :
      proposal.layout.days[day].filter((session) => session.setBy === "swim_plan").map((session) => ({ day, minutes: session.minutes })));
    if (visits.length !== offered.length || visits.some((visit, i) =>
      visit.day !== offered[i]?.day || visit.minutes !== offered[i]?.minutes)) return stale();
  }
  if (swim?.status !== "pending" && !activeSwimsFit(read.payload, proposal.weekStart, from, proposal.layout, state.intake)) return stale();
  if (!layoutFits(proposal.layout, head, state.intake, from, catalog, injuries, record)) { await deps.replies.decide(proposal.id, "stale"); return reply(200, "stale", { reason: "stated" }); }
  const args = { proposalId: proposal.id, layout: proposal.layout, today: from, rules,
    ...(completedRuns.length && { completedRuns }), ...(confirm ? { confirm } : {}) };
  let reviewed: string | undefined;
  let linked = false;
  const interrupted = async (result: Exclude<WeekPreflight, { status: "ready" }>) => {
    if (result.status === "review") {
      const { revision, replaces, replacesBlockId, overlaps } = result;
      return reply(200, "review", { revision, replaces, replacesBlockId, overlaps });
    }
    await deps.replies.keepWeekWrite(proposal.id, linked ? "partial" : result.status === "off" ? "off" : "not_scheduled");
    return result.status === "off" ? reply(503, "not_set_up") : reply(503, "failed", { code: "not_written" });
  };
  // Both programs share a schedule revision, but have separate commits. Resolve replacement and overlap before importing a swim, then recheck the calendar at commit.
  if (swim) {
    if (swim.status === "pending") {
      if (!deps.weeks?.preflight || !deps.swims) return interrupted({ status: "off" });
      const ready = await deps.weeks.preflight(args);
      if (ready.status !== "ready") return interrupted(ready);
      reviewed = ready.reviewed;
      const accepted = await applySwim(deps, swim, { raw: read.payload, sessions, weekStart: proposal.weekStart });
      if (accepted.body.kind === "stale") return stale();
      if (accepted.body.kind !== "applied") return accepted;
      await deps.replies.keepWeekWrite(proposal.id, "partial");
    }
    linked = true;
  }
  const written = deps.weeks ? await deps.weeks.write({ ...args, ...(reviewed ? { reviewed } : {}) }) : null;
  if (written && written.status !== "written") return interrupted(written);
  if (written) {
    const any = linked || (written.added?.length ?? 0) > 0;
    const scheduling = written.added === null ? "replayed" : !any ? "not_scheduled" : written.notAdded.length ? "partial" : "scheduled";
    if (scheduling !== "replayed" || !proposal.written) {
      await deps.replies.keepWeekWrite(proposal.id, scheduling, { added: written.added, notAdded: written.notAdded });
    }
  } else {
    await deps.replies.keepWeekWrite(proposal.id, linked ? "partial" : "accepted");
  }
  if (await deps.replies.decide(proposal.id, "approved")) {
    // What was added to the plan can be taken back out of it, so the page offers to, unless nothing was added.
    const added = written?.status === "written" && (written.added === null || written.added.length > 0);
    return reply(200, "applied", written?.status === "written" ? { written: { added: written.added, notAdded: written.notAdded }, ...(added ? { undoable: true } : {}) } : {});
  }
  return reply(200, "decided", { status: (await deps.replies.weekProposal(proposal.id))?.status ?? "approved" });
}

/**
 * Accepts the coach's swimming plan. It is written through the swimming module's own actions, and marked approved only once it is written: a plan that could not be written is not marked, so that accepting it again tries again. It is accepted only
 * while its first day has not gone (the module takes a start of today or later), the generator that wrote its preview is the module's now, and the season and what the athlete has told the coach are as they were when it was proposed (their words about how they swim are what it rests on);
 * and only if the module's preview of it is still the one they were shown. Otherwise it is stale and the plan is asked for again. A set of questions is answered by the athlete and is not applied.
 */
async function applySwim(deps: ApplyDeps, proposal: StoredSwimProposal,
  linked?: { raw: Record<string, unknown>; sessions: ReturnType<typeof fusedSessionsWithSources>; weekStart: string }): Promise<ReplyRequest> {
  if (proposal.status !== "pending") return reply(200, "decided", { status: proposal.status });
  if (!proposal.plan) return reply(200, "blocked", { reason: "This is a question, not a plan." });
  const state = await deps.store.state();
  if (!state) return reply(404, "no_coach");
  const stale = async () => { await deps.replies.decide(proposal.id, "stale"); return reply(200, "stale"); };
  if (isExternallyProgrammed(state.intake, "swim") || !state.roadmap || basisOf(headOf(state.roadmap.roadmap).id, state.intake) !== proposal.basis) return stale();
  if (proposal.plan.generator !== COACH_SWIM_WRITER) return stale();
  const { unavailable, sessionLimits } = statedFactsOf(headOf(state.roadmap.roadmap), state.intake, deps.today ?? proposal.plan.start);
  const { preview, sessionMinutes } = proposal.plan;
  if (preview.weeks.some((week) => week.swims.some(({ date, minutes }) => {
    const limit = limitOn(sessionLimits, "swim", DAYS[isoWeekdayYmd(date)]!, date);
    return unavailableOn(unavailable, "swim", date) || (limit !== null && (minutes ?? sessionMinutes) > limit);
  }))) return stale();
  if (deps.today && proposal.plan.start < deps.today) return stale();
  if (deps.today && proposal.plan.replaces && proposal.plan.replaces.poolM === undefined && proposal.plan.replaces.endedOn >= deps.today) {
    return reply(200, "blocked", { reason: "Accept the new plan after your current swim plan ends." });
  }
  if (!deps.swims) return reply(503, "not_set_up");
  if (maxWeeklyMinutesFromIntake(state.intake) !== undefined) {
    const read = linked ? { ok: true, payload: linked.raw } as const : await deps.readExport();
    if (!read.ok) return reply(503, "failed", { code: "export" });
    const today = deps.today ?? exportDay(read.payload);
    if (!today) return reply(503, "failed", { code: "export" });
    const sessions = linked?.sessions ?? fusedSessionsWithSources(read.payload, watchRulesFromIntake(state.intake));
    if (!swimTimeFits(swimAvailability(state.intake, read.payload, today, sessions, linked?.weekStart), proposal.plan)) return stale();
  }
  const written = await deps.swims.write({ proposalId: proposal.id, plan: proposal.plan });
  if (written.status === "off") return reply(503, "not_set_up");
  if (written.status === "failed") return reply(503, "failed", { code: "not_written" });
  if (written.status === "changed") return stale();
  if (await deps.replies.decide(proposal.id, "approved")) return reply(200, "applied", { written: { swims: written.swims }, undoable: true });
  return reply(200, "decided", { status: (await deps.replies.swimProposal(proposal.id))?.status ?? "approved" });
}

/**
 * Applies a change to the season the coach proposed in a note. It is worked out again from the season as it stands, with no model and no read of the athlete's export, by the same working that
 * made the preview, and it is kept only if the season and what the athlete had told the coach are as they were when it was proposed: otherwise it is stale and nothing is kept.
 */
async function applySeason(deps: ApplyDeps, proposal: StoredSeasonProposal): Promise<ReplyRequest> {
  // A change the checks refused when it was proposed is shown and never applied.
  if (proposal.preview.blocked !== null) return reply(200, "blocked", { reason: proposal.preview.blocked });
  if (proposal.status !== "pending") return reply(200, "decided", { status: proposal.status });
  const state = await deps.store.state();
  if (!state) return reply(404, "no_coach");
  if (state.storagePending) return reply(503, "failed", { code: "not_kept" });
  const stale = async () => { await deps.replies.decide(proposal.id, "stale"); return reply(200, "stale"); };
  if (!state.roadmap || !state.updatedAt || basisOf(headOf(state.roadmap.roadmap).id, state.intake) !== proposal.basis) return stale();
  // Once the first week of the season is over the next note carries it forward from what was lived, and weeks that are lived are not for a change to rewrite.
  if (deps.today && addDaysToYmd(headOf(state.roadmap.roadmap).facts.start, 6) <= deps.today) return stale();

  // The day it was proposed, and not today: what is kept is what was shown.
  if (!proposal.scheduleKey) return stale();
  let facts = headOf(state.roadmap.roadmap).facts;
  if (resultsOf(state.intake).some((result) => result.date < facts.start)) {
    const exported = await deps.readExport();
    if (!exported.ok) return reply(503, "failed", { code: "export" });
    facts = correctedPlanningFacts(facts, exported.payload, state.intake);
  }
  const revised = reviseFromProposal(state.roadmap, proposal, proposal.createdAt.slice(0, 10), facts);
  if (!revised.committed) return revised.reason === "stale" ? stale() : reply(200, "blocked", { reason: NOT_HELD });
  if (scheduleKey(headOf(revised.roadmap), proposal.preview.lines, proposal.adjustment) !== proposal.scheduleKey) return stale();
  const next = stateWith(state.roadmap, revised.roadmap, proposal.candidate);
  const kept = await deps.replies.keepTold({ proposalId: proposal.id, intake: state.intake, roadmap: next, expectedUpdatedAt: state.updatedAt });
  // A write that lost to another one is not decided here: the other may be this same proposal applied from another tab.
  if (!kept) return reply(200, "stale");
  const undoable = await keepUndoOf(deps.replies, proposal.id, null, state, { intake: state.intake, roadmap: next });
  return reply(200, "applied", { undoable });
}