import type { Revision } from "./accepted-roadmap";
import { keySessionBrief } from "./roadmap-candidate";
import { RETURN_GUIDANCE, returnReductions, type PostRace } from "./post-race";
import { EXERCISE_AUTHORITY_RULE, PRACTICE_REVIEW } from "./coach-prompts";
import { DETAIL_WEEKS, HORIZON_GUIDANCE, phaseOutlook, planningHorizon } from "./planning-horizon";
import type { decisionHistory, planningChecks } from "./planning-checks";
import { followUpsFor, optionalForWeek, readDecisionReviews, weeklyAdjustment, type WeeklyAdjustment, type DecisionReview } from "./coach-decisions";
import { strategyErrors } from "./prescriptions";
import { readBlockReview, type BlockRecord, type BlockReview } from "./block-review";
import { decisionReferences, type Conversation } from "./conversation";
import { eventBrief, isOngoingGoal, ongoingGoalBrief } from "./events";
import type { SyncTry } from "./garmin-health";
import { EFFORT_RATINGS_PROMPT, type EffortRatings } from "./effort-ratings";
import { currentInterruption, interruptionForBrief } from "./interruption";
import { buildBalance, buildDistribution, eventPreparation, goalOutlook } from "./season-account";
import { eventProgressionGaps } from "./prescription-review";
import type { LongHistory } from "./history-brief";
import type { SessionLimit } from "./limits";
import type { LayoutVsLived } from "./layout-lived";
import { AHEAD_MIN_MINUTES, AHEAD_SHARE, AHEAD_WEEKS, completeWeeks, reviewExclusion, type AheadOfPlan, type LivedAccount, type ObservedTraining } from "./lived-vs-roadmap";
import { PROGRESS_PROMPT, progressForBrief, responseEvidence, WATCH_EFFORT_PROMPT, WORK_GUIDANCE, type ModalityProgress } from "./modality-progress";
import type { completedWork } from "./strength-work";
import type { SpecialistBrief } from "./outbound";
import { OWN_WORDS_ARE_DATA } from "./own-words";
import { PROGRAM_PROMPT, type ProgramFacts } from "./program-facts";
import { RESPONSE_PROMPT } from "./response-facts";
import { EXPOSURE_GUIDANCE } from "./training-exposure";
import { SWIM_PROMPT } from "./swim-facts";
import { MODALITIES } from "./progression-eval";
import { EVENT_SOON_DAYS, nearOrAboveTime, type WeekRead } from "./week-read";
import { addDaysToYmd } from "../dates";
import { PRE_RACE_TASK, RACE_TASK, readRacePlans, readRaceReviews, type racePreparation, type RaceBrief, type RacePlan, type RaceReview } from "./competition-review";
import { PROFILE_GUIDANCE, type decisionChecks } from "./athlete-profile";
import { REBUILD_GUIDANCE, type rebuildReview } from "./rebuild-review";
import { INVESTIGATE } from "./performance";
import { KIND_WORD } from "./week-words";
import { figures, liftFigures, performanceFigures, renderer, swimFigures, type Figure as NoteFigure, type Evidence } from "./figure";

/**
 * The note the coach writes to the athlete when a week has gone by: what they did against the roadmap, what the weeks ahead now are, and what it would
 * like to know. It does not change the plan: the weeks are worked out by the application, and a change the coach would make is a proposal the athlete accepts or declines, which goes through the roadmap's gate.
 */
export const WEEKLY_NOTE_SYSTEM = [
  EXERCISE_AUTHORITY_RULE,
  INVESTIGATE,
  "You are the athlete's coach, writing them a short note now that a week has gone by. You do not change the plan yourself: when a change to it is worth making you propose it in change, and the athlete accepts or declines it. Reply with one JSON object and nothing else.",
  "What you know is in the payload. brief.training.weekly.lived is each complete week since the roadmap was last carried forward: what the roadmap had in it and what the athlete did, in minutes by modality, from their record (the app and the watch together). brief.training.weekly.ahead is their accepted training by date, with any changes from constraints. brief.training.weekly.season is their events with dates and priorities, what you proposed each coming phase is for, and what you said each event asks. brief.training.weekly.held is what is in every week because someone else sets it, and unavailable the dates they said they cannot train. Memory and context hold what they told you.",
  OWN_WORDS_ARE_DATA,
  "brief.training.weekly.read, when present, is the latest of those weeks as the application has worked it out from their record and the roadmap; the minutes are measured and the ratios derived. load is its minutes against the plan (vsPlanPct, positive above), against the mean of the four weeks ending with it (vsFourWeeks: the ratio and where it sits against the range basis.load describes) and against the larger of the two weeks before it (vsLargerOfTwoBefore, with a comparison threshold in limitPct, not a limit on training). modalities is each one's minutes against the plan, the week before, the larger of the two before it and the rise on that. gaps are the modalities far from their plan, the biggest first, and forNextEvent marks the one the nearest event is done in, of which an event of no particular kind has none. events are the coming events with the days to each, whether it is soon, and, when its kind is known, the minutes of the work it is done in that week against the plan (a triathlon's work is its legs together, named in legs). An event with goal: true is a day they want to be ready by and not a race: never call it one. nextWeek compares accepted work with the prior plan and logged training. A rise against the log need not be a plan increase. Performance never changes accepted weeks automatically: propose any adjustment for approval.",
  "brief.training.weekly.aheadOfPlan compares mean logged and planned minutes across complete building weeks. Its rule is a convention. A modality whose efficiency has fallen is not listed. More than the plan is what they took on and is no evidence that they are ahead. Give no verdict on how they are from duration. Upcoming weeks do not automatically increase: they stay at or below the accepted weeks. Unless the weeks ahead hold less of that modality for a reason the plan states, check what work increased, comparable performance, effort and the athlete's response before proposing progression. Do not fill a quota, make up a shortfall or cut productive work to match an estimate. Respect stated availability. The application warns of fast rises; the athlete decides.",
  "For falling efficiency or lifts, ask one question about what else changed in those weeks only if unresolved and consequential; propose easing that modality only when what they told you or did since argues for it, and raise nothing in it. Better efficiency alone is not a reason to add work. A week they did less than the plan with efficiency rising is kept and not made up.",
  "weekly.interruption means no work logged in the tracked sports, not confirmed inactivity or detraining. Its restart estimate is assumed. A gap in one sport is not a break from all training.",
  "Prioritize what changed in comparable work and performance over time differences. A lifting time gap is a scheduling observation only. Never infer a missed set or a need to progress from it. Advice about a training max or a test goes in suggestion, which is not applied, and only when you have no load to hold.",
  "The record says what happened and never why. Do not infer illness, tiredness, motivation or recovery from minutes. Ask only to resolve an uncertainty whose answer could change a specific current or upcoming planning decision: the work, its dose, timing, feasibility or safety. Before including a question, identify that decision and check that the record and conversation do not already answer it. A gap, even one marked forNextEvent, is a clue, not an instruction to ask. Do not audit attendance, ask about every underfilled modality, chase minor minute differences or question work the athlete excluded from planning. A one-off missed session with no remaining consequence needs no explanation. Prioritize consequential repeated patterns and information needed to plan the next sessions. Ask zero questions when nothing material is missing; never fill a quota. brief.training.weekly.runs, when present, identifies externally programmed runs and those already described in told. Ask for a particular upcoming run only if its unknown content affects a ride or brick you need to place around it, naming the day and date. Do not ask for a whole calendar or information already available.",
  "brief.garmin.endsOn, when present, is the day their watch's record ends, because Garmin could not be reached. brief.garmin.lastTried, when present, is the day and time the app last tried to reach Garmin, and why it could not. lived holds only the weeks the record covers to their last day. Give no verdict on an uncovered week. Never infer missed sessions from missing data. Say in the first paragraph where the record ends and, when lastTried is given, when the app last tried to reach Garmin and why it could not. A note that has no week to read says only that, and what the weeks ahead are.",
  "Write plainly in the second person, without jargon or filler. They see the latest minutes by modality against plan and the weeks ahead before and now. Interpret rather than repeat them. Use only figures in the payload, preserving the direction of each comparison. Say what is unknown where it limits your advice.",
  'Reply {"summary": string, "questions": string[], "suggestion": string | null, "change": null or {summary,commitments,followUps}}. Use short paragraphs separated by a blank line. Keep routine weeks brief; give significant results and tradeoffs the space they need. When there is no read, no complete week has gone by: give no verdict on the week.',
  "Prioritize gaps in record coverage, open health concerns and the evidence for any proposed change. All other observations, including trends and the comparisons below, are optional: include only those that affect the next decision and fit. Name the premise of each figure or judgment and whether it is stated, measured, derived, assumed or unknown.",
  "Use load ratios only when material. The team-sport range is uncertain and rise thresholds are conventions, not personal risk estimates or limits; never call a week safe or unsafe.",
  "Lead with the most consequential result this week and what it means for the next block. Consider the whole season privately. Mention a later event only when it changes a current decision or is the direct next test of a race finding. Never list provisional gaps or quote distant estimates in the note. Address stalled progression when action is needed now; never say that the athlete can or cannot do the event. For a race reported only in chat, discuss what the athlete's splits suggest for the next related event, clearly as reported. Chat alone does not prove a Garmin correction was applied. Use the logged classification and flag a disagreement rather than claiming it was counted correctly.",
  "Explain material changes in nextWeek versus before and logged work. An unanswered routine question alone is not a reason to hold a reduced plan. Use repeated completed work and measured response to propose the next step. Missing feedback is neither ongoing illness nor evidence of recovery; respect unresolved symptoms and limits.",
  'Ask at most two short questions, only if the answer changes a decision. "suggestion" is advice without a plan change or null. Use change:null when the weeks ahead already fit. Otherwise explain the basis in summary and put one short recommendation in change.summary for approval. In change.commitments encode each specific near-term promise as {modality,metric,minimum,timing:"weekly",from,until,why,expected,review}. Use a weekly.ahead Monday for from and the last covered Sunday for until. Use positive minimums: minutes, sessions, trainingDays, fullBodyDays, longRide (minutes), supportMinutes, longestMetres, or movement (include slug, optional sets and reps). No external prescriptions. Use [] for a change without a measurable promise; never invent a dose. Include change.followUps:[{modality,weekStart,criterion}] for each affected sport. Choose a weekly.ahead Monday. Name the observable evidence for resuming, holding or revising, and the first graded step. A review date never establishes recovery. No figure placeholders in these structured fields.',
  'weekly.answeredChanges and conversation.priorChoices are historical decisions, not current prescriptions or performance evidence. Respect the latest correction and standing preferences. Revisit declined work only with a new reason and say what changed. Never infer why they declined.',
  "Use the latest dated athlete statement on each issue in conversation, including performance answers, theyWrote and answers in yourEarlierNotes. Your questions, suggestions and past plans are not evidence of symptoms. Never ask again about something they explained.",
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
    weekly.completedWork && WORK_GUIDANCE,
    "For a specific strength movement use its recorded slug. For exact work or changing one set, give setPlan:[{reps,loadKg?}] instead of sets/reps/loadKg. List ALL work sets in order including unchanged sets, never just the changed set. Include prescribed kg and restSeconds for agreed rests, never invent them. Compare accepted layout parts with logged work; planned rests are not measured rests. For a minimum dose use sets/reps and any prescribed loadKg. Use trainingDay (1-based) with minimum:1 for the nth day of that sport. For temporary reductions state the baseline, first graded step, and what would prolong the hold. Resolve a repeated hold with the latest evidence, not silence; ask about any remaining blocker.",
    weekly.planningWindow && `${HORIZON_GUIDANCE} Use the supplied weekly.ahead weekStart and until dates exactly. For a season ending midweek, use the final event date instead of Sunday.`,
    (weekly.decisionHistory || weekly.planningChecks) && "sameDecisionAs points to the same prescription in weekly (zero-based). Compare each week's own delivery, feedback and evidence. Older athlete statements are dated history; current corrections and restrictions take precedence.",
    weekly.postRace && RETURN_GUIDANCE,
    weekly.reviewGoals && "For each reviewGoal, its first block has ended, not the goal. State the next emphasis or what to maintain from logged work, feedback and the remaining priorities. If evidence is incomplete say what to check. Do not assume a new block was accepted.",
    weekly.rebuildReview && REBUILD_GUIDANCE,
    weekly.decisionHistory && 'Review accepted commitments against their expected benefit and any prior nextCheck due in the week reviewed. Return decisionReviews:[{ref,action:"continue"|"progress"|"adjust"|"stop"|"unknown",reason,evidenceIndexes:number[],nextCheck:{weekStart,criterion}}] with the most important finding first. Use each decision’s latest ref and up to eight zero-based indexes into that row’s evidence. None logged is not proof of inactivity. Respect travel and feedback across sports. Optional work and matchedWithoutRest (sessions matching work but rest unverified) can inform adjustments, not progression. Progress requires a fulfilled dose and comparable measured performance, not completion or a single rating. Without comparable logs or required feedback use unknown. In reason tell the athlete what was tried, what the cited performance or stated effort showed and what you recommend. In criterion give one observable if/then condition for reconsidering it, relative to that evidence, not a new benchmark. Pick the weekStart from weekly.ahead, omit nextCheck if none. The main follow-up is displayed separately: avoid repeating it in summary. Use change for edits requiring approval.',
    weekly.reassess && "Use weekly.reassess and planningChecks. For weeks entering detail, develop the block objective from completed training, comparable performances, feedback and fixed commitments. A simulated target is not a promise. Propose adjustments for approval only when warranted; otherwise keep the plan. Do not infer recovery or session frequency from minutes.",
    weekly.optionalPriorities && "Optional or paused work is not a missed obligation. Check whether upcoming objectives still have enough practice without it. Use logged work, feedback, access and competing priorities to keep the choice or propose a change; never prescribe catch-up.",
    weekly.followUps && "Address each weekly.followUps criterion in the summary using comparable dated work and the latest athlete feedback. These are prior intentions, not evidence or extra workouts. If a temporary reduction is still in force, decide whether to resume a graded step or hold and name the next review. Propose changes for approval. If evidence is missing, say what to check; never assume recovery.",
    Array.isArray(weekly.decisionHistory) && weekly.decisionHistory.some((row) => isRow(row) && row.includedInWeeklyMinimum) &&
      "A check marked includedInWeeklyMinimum covers the same minutes. Review its distinct outcome or trade-off, but don't count it as additional training or a separate success.",
    garmin.athleteProfile && PROFILE_GUIDANCE,
    weekly.racePreparation && PRE_RACE_TASK,
    weekly.observedTraining && "Compare dated logged minutes with acceptedLayout when present and the season plan (planned). Separate changes in prescription from changes in execution. Excluded sports and non-comparable weeks are context, not shortfalls. Missing data is unknown. Review weekly.decisions as clues, not instructions. Flat time is not a plateau.",
    garmin.athleteProfile && "If comparable results stall or decline despite consistent execution, investigate the stimulus and competing demands. Check whether earlier race priorities actually appeared in completed sessions. Suggest a specific adjustment or test only when supported, never diagnose recovery from volume.",
    weekly.races && RACE_TASK,
    weekly.races && "Where a race has prior, add lesson to that raceReview. Compare the reported outcome to the pre-race expectation and premise, identify what was wrong or remains unknown, and how the next block should differ. Do not assume the athlete followed the advice.",
    weekly.races && "A reported finish and the watch duration are different measures of the same effort. Only recorded.countedAs establishes how the chart counts it. If recorded is null, analyse reported splits without claiming a watch match. Do not infer race pace from total recording time.",
    weekly.raceReviews && "Earlier raceReviews are hypotheses. Check them against recent exercises and performance. Revisit only when evidence changes or a current session or block decision depends on them.",
    (weekly.figures || [brief?.training, brief?.garmin, brief?.health].some((tier) => isRow(tier) && tier.figures)) && 'For weekly totals, sport minutes, comparisons, performance and event timing insert the matching {{key}} from brief.training.weekly.figures or the other figures tables. Each expands to a whole phrase including units and direction. Use only listed keys. For other claims name the evidence in words. Never infer ability to finish from a target.',
    weekly.layout && LAYOUT_PROMPT,
    isRow(weekly.season) && weekly.season.goalOutlook && "Privately weigh every goal and leg against logged practice, performance, feedback and remaining opportunity. Test priorEstimate against sustained work; never raise work just to match it. goalOutlook, simulatedBuildBalance and buildDistribution are provisional, not quotas. Compare earlier investment with waiting. oneBuildLost tests each available build separately: compare surviving steps, supporting rides and later opportunities without catch-up. Decide which goals develop, hold or temporarily yield. A blockThrough is never a deadline. Preserve effective work, pauses, external plans and agreed reviews. Respect unavailable dates without cramming. Raise only decisions needed now. Explain a proposed trade-off and when to reassess.",
    (weekly.earlierPractice || weekly.layout) && PRACTICE_REVIEW,
    weekly.running && "You now plan running. This assignment overrides earlier messages and old plans, even from the same date. Never defer to a former provider. Compare the planned intervals with logged duration, distance, effort and feedback. Totals do not prove interval completion. Explain how you will adapt the next run alongside other training.",
    isRow(weekly.layout) && weekly.layout.racePractice && "Compare layout.racePractice with calendar and dated exercise or interval evidence. An accepted session, similar minutes or a matching sport alone does not establish that the stimulus happened. Revisit a deferral or an unaddressed weakness when it changes the next decision.",
    weekly.eventWork && "For weekly.eventWork compare the event demands and latest athlete feedback with decisionHistory. Unknown delivery is not a miss. isolatedWeeks describes prescriptions, not results. Where appropriate substitute a familiar exercise or transition within existing work. Name the next observable check and what would change the decision, or explain the reason to defer. Do not assume recovery or add work to an external programme.",
    weekly.block && 'Compare weekly.block.intent against delivered work and observed response. Add "blockReview":{"assessment":string,"action":"continue"|"extend"|"shorten"|"replace"|"unknown","next":string,"refs":string[]}. Action is a recommendation, not proof of adaptation. Apply criteria to comparable efforts on different dates; cite up to eight observation keys. Missing subjective details do not invalidate measured trends. If weeks are missing or no decision is supported, use unknown and identify the missing evidence. Explain the next stimulus and why without figures. Summarize for the athlete; request approval via change. At season end assess only, action unknown.',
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
  coachRunning?: import("./athlete-skeleton").CoachRunning;
  postRace?: PostRace;
  rebuildReview?: ReturnType<typeof rebuildReview>;
  completedWork?: ReturnType<typeof completedWork>;
  decisionHistory?: ReturnType<typeof decisionHistory>;
  eventWork?: ReturnType<typeof import("./practice").eventWorkToReview>;
  planningChecks?: ReturnType<typeof planningChecks>;
  /** The revision before this carry-forward and the one after it. */
  before: Revision;
  head: Revision;
  lived: LivedAccount;
  history?: LongHistory | null;
  races?: RaceBrief[];
  raceReviews?: RaceReview[];
  upcoming?: ReturnType<typeof racePreparation>;
  decisions?: ReturnType<typeof decisionChecks>;
  observed?: ObservedTraining;
  sessionLimits?: readonly SessionLimit[];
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
  earlierPractice?: ReturnType<typeof import("./layout-lived").earlierPractice>;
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
  const performance = performanceFigures(input.progress);
  const garminProgress = shownProgress.garmin || shownResponse.garmin ? { ...shownProgress.garmin, ...shownResponse.garmin } : undefined;
  const healthProgress = shownProgress.health || shownResponse.health ? { ...shownProgress.health, ...shownResponse.health } : undefined;
  const start = head.facts.start;
  const ahead = head.skeleton.weeks.slice(0, Math.min(input.weeks ?? DETAIL_WEEKS, DETAIL_WEEKS));
  const keySessions = keySessionBrief(head);
  const previousKeys = keySessionBrief(before);
  const end = head.facts.events.filter((event) => event.priority !== "C").map((event) => event.date).sort().at(-1);
  const phase = head.intents.find((entry) => entry.from <= start && entry.until >= start);
  const boundary = !!phase && before.intents.some((entry) => entry.until >= before.facts.start && entry.until < start);
  const priorDetail = new Set(before.skeleton.weeks.slice(0, DETAIL_WEEKS).map((week) => week.weekStart));
  const enteringDetail = ahead.map((week) => week.weekStart).filter((date) => !priorDetail.has(date));
  const newlyDue = enteringDetail.length ? eventProgressionGaps(head).filter((item) => enteringDetail.includes(item.weekStart)) : [];
  const optionalPriorities = input.planningChecks?.some((week) => week.optionalPriorities?.length);
  const followUps = completeWeeks(before, lived.asOf)
    .flatMap(({ weekStart }) => followUpsFor(before.intents, weekStart));
  const reassess = followUps.length || optionalPriorities || enteringDetail.length > 0 || input.rebuildReview?.sports.some((sport) => sport.mode === "review") || input.postRace || boundary || input.block || input.races?.length || input.decisions?.length || input.decisionHistory?.length ||
    input.planningChecks?.some((week) => week.warnings.length || week.commitments?.some((item) => item.status === "partial" || item.status === "compromised"));
  const gap = !input.recordEnds && ahead.length ? currentInterruption(head.facts.recent, head.facts.returning) : undefined;
  const horizon = addDaysToYmd(lived.asOf, EVENT_SOON_DAYS);
  const ongoingGoals = head.facts.events.filter(isOngoingGoal).map(ongoingGoalBrief);
  const goals = ahead.length ? goalOutlook(before, head, planningHorizon(start).detailUntil, input.history) : [];
  const reviewGoals = ongoingGoals.filter(({ blockThrough }) => blockThrough >= before.facts.start && blockThrough <= lived.asOf);
  const near = head.facts.events.filter((event) => !isOngoingGoal(event) && event.date <= horizon);
  const preparation = eventPreparation(head.skeleton, near, head.doses ?? [], input.history, planningHorizon(start).detailUntil);
  const raceFigures = input.races?.flatMap((race) => race.figures) ?? [];
  const last = lived.weeks.at(-1);
  const delivery = last && last.weekStart === input.layout?.weekStart && !input.recordEnds ? MODALITIES.flatMap((modality) => {
    const accepted = input.layout?.week[modality];
    if (!accepted || accepted.layout === null || reviewExclusion(before, last.weekStart, modality) || accepted.layout >= last.planned[modality] || !nearOrAboveTime(accepted.did, accepted.layout)) return [];
    return [{ modality, weekStart: last.weekStart, seasonMinutes: last.planned[modality], acceptedLayoutMinutes: accepted.layout,
      loggedMinutes: accepted.did, basis: "logged time near or above the accepted workout time, below-target prescription; verify the work separately" }];
  }) : [];
  const { reference, conversation } = decisionReferences(input.decisionHistory, input.conversation);
  const phases = phaseOutlook(head.intents.filter((phase) => phase.until >= start).slice(0, 4), start);
  const outlook = phases.map((entry, i) => !entry.commitments ? entry : { ...entry,
    commitments: entry.commitments.map((item, j) => reference(item, `season.phases[${i}].commitments[${j}]`)) });
  const checks = input.planningChecks?.map((week) => !week.commitments?.length ? week : { ...week,
    commitments: week.commitments.map((row) => ({ ...row, decision: reference(row.decision) })) });
  return {
    kind: "weekly-note",
    training: {
      ...figures(liftFigures(input.progress)),
      weekly: {
        ...(input.coachRunning && { running: input.coachRunning.training }),
        today: lived.asOf,
        planningWindow: planningHorizon(start),
        ...(reviewGoals.length ? { reviewGoals } : {}),
        ...(input.completedWork?.length ? { completedWork: input.completedWork } : {}),
        ...(input.postRace ? { postRace: { ...input.postRace, review: returnReductions(input.postRace, head, input.planningChecks) } } : {}),
        ...(input.rebuildReview && !input.recordEnds ? { rebuildReview: input.rebuildReview } : {}),
        ...(input.decisionHistory?.length ? { decisionHistory: input.decisionHistory.map((row, i) => ({ ...row, ref: `d${i}` })) } : {}),
        ...(checks?.length ? { planningChecks: checks } : {}),
        ...(optionalPriorities ? { optionalPriorities: true } : {}),
        ...(followUps.length ? { followUps } : {}),
        ...(reassess ? { reassess: { phaseBoundary: boundary, enteringDetail, objective: phase?.objective, reviewBy: phase?.until,
          ...(newlyDue.length ? { preparationToReview: newlyDue } : {}),
          raceReported: !!input.races?.length, blockReview: !!input.block, changedResponse: !!input.decisions?.length } } : {}),
        lived: livedForBrief(lived).map((week) => ({ ...week, ...optionalForWeek(before.intents, week.weekStart) })),
        ...(input.upcoming?.length ? { racePreparation: input.upcoming } : {}),
        ...(input.decisions?.length ? { decisions: input.decisions } : {}),
        ...(input.eventWork?.length ? { eventWork: input.eventWork } : {}),
        ...(input.observed?.length ? { observedTraining: input.observed } : {}),
        ...(input.ahead ? { aheadOfPlan: { ...input.ahead, basis: "measured", rule: `each week above the plan by at least ${Math.round(AHEAD_SHARE * 100)}% and ${AHEAD_MIN_MINUTES} minutes, in ${AHEAD_WEEKS} comparable builds: a convention with no source` } } : {}),
        ...(input.read ? { read: input.read } : {}),
        ...(input.races?.length ? { races: input.races.map(({ figures, ...race }) => ({ ...race, keys: figures.map((figure) => figure.metric) })) } : {}),
        ...(input.raceReviews?.length ? { raceReviews: input.raceReviews } : {}),
        ...(input.read || raceFigures.length ? { figures: { ...(input.read ? noteFigures(input.read, preparation) : {}),
          ...Object.fromEntries(raceFigures.map((figure) => [figure.metric, figure])) } } : {}),
        ...(gap ? { interruption: interruptionForBrief(gap) } : {}),
        ...(input.layout ? { layout: input.layout } : {}),
        ...(input.earlierPractice?.length ? { earlierPractice: input.earlierPractice } : {}),
        ...(delivery.length ? { delivery } : {}),
        ...(input.block ? { block: input.block } : {}),
        ...(input.answered && input.answered.length > 0 ? { answeredChanges: input.answered } : {}),
        ...(conversation ? { conversation } : {}),
        ahead: ahead.map((week) => {
          const earlier = before.skeleton.weeks.find((entry) => entry.weekStart === week.weekStart);
          const sunday = addDaysToYmd(week.weekStart, 6);
          return { weekStart: week.weekStart, until: end && end < sunday ? end : sunday, kind: week.kind, ...(week.race ? { event: true } : {}), ...optionalForWeek(head.intents, week.weekStart),
            minutes: minutesOf(week.minutes), total: week.total, ...keySessions.get(week.weekStart),
            ...(earlier ? { before: { total: earlier.total, minutes: minutesOf(earlier.minutes), ...previousKeys.get(week.weekStart), ...optionalForWeek(before.intents, week.weekStart) } } : {}) };
        }),
        season: {
          ...(goals.length ? { goalOutlook: goals, simulatedBuildBalance: buildBalance(head.skeleton, head.facts.events, start),
            buildDistribution: buildDistribution(head.skeleton, head.facts, head.intents, head.unavailable, head.doses) } : {}),
          ...(preparation.length ? { preparation } : {}),
          events: head.facts.events.filter((event) => !isOngoingGoal(event)).map((event) => ({ date: event.date, ...(event.name !== undefined ? { name: event.name } : {}), kind: event.kind, ...eventBrief(event), priority: event.priority })),
          ...(ongoingGoals.length ? { ongoingGoals } : {}),
          phases: outlook,
          ...(head.doses?.length ? { eventAsks: head.doses.filter((dose) => dose.event >= start && near.some((event) => event.date === dose.event)).map((dose) => ({ event: dose.event, modality: dose.modality, minimum: dose.minimum, recommended: dose.recommended, basis: dose.basis, why: dose.why })) } : {}),
        },
        ...(head.facts.held && Object.values(head.facts.held).some((minutes) => (minutes ?? 0) > 0) ? { held: head.facts.held } : {}),
        ...(head.statedWeeklyMinutes !== undefined && { statedWeeklyMinutes: head.statedWeeklyMinutes }),
        ...(head.facts.externalPrograms?.length && { externalPrograms: head.facts.externalPrograms }),
        ...(input.sessionLimits?.length && { sessionLimits: input.sessionLimits }),
        ...(head.unavailable.length > 0 ? { unavailable: head.unavailable } : {}),
        ...(shownProgress.training ? { progress: shownProgress.training } : {}),
        ...(input.efforts ? { effortRatings: { basis: "stated", ...input.efforts } } : {}),
        ...(input.program && input.program.length > 0 ? { program: input.program } : {}),
        ...(input.runs ? { runs: { setElsewhere: true, ...(input.runs.source ? { by: input.runs.source } : {}), days: input.runs.days, told: input.runs.told } } : {}),
      },
    },
    ...(garminProgress || input.recordEnds || input.coachRunning?.garmin ? { garmin: { ...figures([...performance.garmin, ...swimFigures(input.progress?.swim?.weeks)]),
      ...(input.coachRunning?.garmin && { running: input.coachRunning.garmin }), ...(garminProgress ? { progress: garminProgress } : {}), ...(input.recordEnds ? { endsOn: input.recordEnds, ...(input.lastTried ? { lastTried: input.lastTried } : {}) } : {}) } } : {}),
    ...(healthProgress ? { health: { progress: healthProgress, ...figures(performance.health) } } : {}),
  };
}

export type NoteEvidence = Evidence;
export type WeeklyNote = { summary: string; questions: string[]; suggestion: string | null; change: string | null; adjustment?: WeeklyAdjustment; adjustmentFailed?: true; evidence?: NoteEvidence[]; blockReview?: BlockReview; raceReviews?: RaceReview[]; racePlans?: RacePlan[]; decisionReviews?: DecisionReview[] };

/** Only computed facts can be referenced. Never resolve arbitrary paths in the athlete's payload. */
function noteFigures(read: WeekRead, preparation: ReturnType<typeof eventPreparation>): Record<string, NoteFigure> {
  const figures: Record<string, NoteFigure> = {};
  const { load, weekStart, nextWeek } = read;
  const add = (metric: string, value: number | null, unit: NoteFigure["unit"], period: string, basis: NoteFigure["basis"], premise: string, phrase: string) => {
    if (typeof value === "number" && Number.isFinite(value)) figures[metric] = { metric, value, unit, period, basis, premise, phrase };
  };
  const minutes = (n: number) => `${n} minute${n === 1 ? "" : "s"}`;
  const comparison = (n: number, reference: string) => n === 0 ? `level with ${reference}` : `${Math.abs(n)}% ${n > 0 ? "above" : "below"} ${reference}`;
  add("logged", load.did, "min", weekStart, "measured", "training record", `${minutes(load.did)} logged`);
  add("planned", load.planned, "min", weekStart, "derived", "accepted week",
    `${minutes(load.planned)} planned${load.optionalMinutes ? `, including ${minutes(load.optionalMinutes)} of optional work` : ""}`);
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
  for (const { modality, did, planned, optional } of read.modalities ?? []) {
    const sport = KIND_WORD[modality];
    add(`${modality}Logged`, did, "min", weekStart, "measured", `${sport} record`, `${minutes(did)} of ${sport} logged`);
    add(`${modality}Planned`, planned, "min", weekStart, "derived", `accepted ${sport} plan`,
      optional ? `${minutes(planned)} set aside for optional ${sport}` : `${minutes(planned)} of ${sport} planned`);
  }
  read.events?.forEach(({ date, daysAway }, i) => {
    add(`event${i}`, daysAway, "days", date, "derived", `event on ${date}`, daysAway === 0 ? "today" : `${daysAway} day${daysAway === 1 ? "" : "s"} away`);
    for (const { modality, peakBuildMinutes } of preparation.filter((entry) => entry.event === date)) {
      if (peakBuildMinutes !== null) add(`event${i}${modality}Peak`, peakBuildMinutes, "min", date, "derived",
        `remaining ${modality} build weeks before ${date}`, `a planned peak of ${minutes(peakBuildMinutes)} of ${KIND_WORD[modality]} per build week`);
    }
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
  text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ").replace(/\b\d{2}-\d{2}\b/g, " ")
    .replace(new RegExp(`\\b(?:\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTHS})[a-z]*|(?:${MONTHS})[a-z]*\\.?\\s+\\d{1,2}(?![.,]\\d))\\b(?:,?\\s+\\d{4}\\b)?`, "gi"), " ")
    .replace(new RegExp(`\\b(?:${MONTHS})[a-z]*\\s+\\d{4}\\b`, "gi"), " ");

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
    const precision = THOUSANDS.test(match[2]!) ? match[2]!.split(".")[1]?.length : match[2]!.split(/[.,]/)[1]?.length;
    return { value, unit, precision, display: match[1] ? value : magnitude, conflicting: direction !== 0 && direction !== sign && magnitude !== "0" };
  });
  // The payload is JSON, where a comma only separates two values: its numbers are the numbers it holds, and only the text inside it is read as a person writes. A payload that is not JSON is read as text.
  const given = new Set<string>();
  const distances = new Set<number>();
  const paces = new Set<number>();
  const durations = new Set<number>();
  const inUnit: Record<Unit, Set<string>> = { kg: new Set(), km: new Set(), "%": new Set() };
  const addNumber = (value: string, unit?: Unit) => { given.add(value); if (unit) inUnit[unit].add(value); };
  const collect = (value: unknown, key = ""): void => {
    const unit = UNIT_OF_KEY(key);
    if (typeof value === "number") { if (Number.isFinite(value)) addNumber(String(value), unit); }
    else if (typeof value === "string") numbers(value).forEach((entry) => { if (!entry.conflicting) addNumber(entry.value, entry.unit ?? unit); });
    else if (Array.isArray(value)) value.forEach((entry) => collect(entry, key));
    else if (isRow(value)) {
      const metres = value.distanceM ?? value.loggedDistanceM;
      if (typeof metres === "number" && metres > 0 && Number.isFinite(metres)) {
        distances.add(metres);
        if (typeof value.seconds === "number" && value.seconds > 0) paces.add(Math.round(value.seconds * 1000 / metres));
      }
      if (value.unit === "m" && typeof value.value === "number" && value.value > 0) distances.add(value.value);
      if (typeof value.seconds === "number") durations.add(Math.round(value.seconds));
      if (value.unit === "seconds" && typeof value.value === "number") durations.add(Math.round(value.value));
      Object.entries(value).forEach(([name, entry]) => {
        // An index in a reference name is not an observed quantity.
        if (name !== "sessionRef" && (name !== "metric" || !("phrase" in value))) collect(entry, name);
      });
    }
  };
  let parsed: unknown;
  try { parsed = JSON.parse(payload); } catch { parsed = payload; }
  collect(parsed);
  const stated = [note.summary, ...note.questions, note.suggestion ?? "", note.change ?? ""].flatMap((text) =>
    numbers(text.replace(/(?<![\d:])(\d+):([0-5]\d)\b(?!:)(\s*\/\s*km\b)?/gi, (match, minutes, seconds, pace) =>
      (pace ? paces : durations).has(Number(minutes) * 60 + Number(seconds)) ? " " : match)));
  return [...new Set(stated.flatMap(({ value, unit, display, precision, conflicting }) => {
    if (unit === "km" && !conflicting && Number(value) > 0 && (precision ?? 0) <= 3) {
      const scale = 10 ** (3 - (precision ?? 0));
      if ([...distances].some((metres) => Math.round(metres / scale) * scale / 1000 === Number(value))) return [];
    }
    return conflicting || !given.has(value) ? [display] : unit && !inUnit[unit].has(value) ? [`${display} ${unit}`] : [];
  }))];
}

// A rating needs a cited rating, not a coincidentally equal session count.
// The denominator names the scale; it is not another observation.
const RATING = /(?<![\w.,+\-−])(\d+(?:[.,]\d+)?)\s*\/\s*10\b(?![.,/]\d|\s*(?:kg\b|km\b|%))/gi;

function checkedReview(review: DecisionReview): DecisionReview {
  const ratings = new Set(review.evidence?.flatMap((item) => item.basis === "stated" ? [item.rpe] : []));
  const basis = JSON.stringify({ evidence: review.evidence, logged: review.logged.value });
  const supported = (text: string) => {
    const matches = [...text.matchAll(RATING)];
    if (text.includes("{{") || matches.some((match) => !ratings.has(Number(match[1]!.replace(",", "."))))) return false;
    return !numbersNotGiven({ summary: text.replace(RATING, " "), suggestion: null, questions: [] }, basis).length;
  };
  if (!supported(review.reason)) {
    return { weekStart: review.weekStart, decision: review.decision, logged: review.logged, delivery: review.delivery,
      action: "unknown", reason: review.decision.review, unreviewed: true };
  }
  const { nextCheck, ...observed } = review;
  if (!nextCheck) return review;
  // A previously accepted comparison belongs to the next check only.
  for (const match of review.decision.review.matchAll(RATING)) {
    const value = Number(match[1]!.replace(",", "."));
    if (value <= 10) ratings.add(value);
  }
  return supported(nextCheck.criterion) ? review : observed;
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
  const structured = isRow(raw.change) ? weeklyAdjustment.safeParse(raw.change) : null;
  if (!structured && raw.change != null && typeof raw.change !== "string") errors.push("The change is neither text nor null.");
  if (errors.length > 0) return { errors };
  const textOf = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);
  const { render, evidence, errors: invalid } = renderer(brief);
  const optional = (field: string) => {
    const text = textOf(raw[field]);
    return text ? render(text, field) : null;
  };
  const weekly = isRow(brief?.training) ? brief.training.weekly : undefined;
  const ahead = isRow(weekly) && Array.isArray(weekly.ahead) ? weekly.ahead : [];
  const upcoming = ahead.flatMap((week) => isRow(week) && typeof week.weekStart === "string" ? [week.weekStart] : []);
  const final = ahead.at(-1);
  const proposed = structured?.data;
  const adjustment = proposed && isRow(final) && typeof final.until === "string" && !JSON.stringify(proposed).includes("{{") &&
    proposed.followUps.every((item) => upcoming.includes(item.weekStart)) &&
    !strategyErrors(proposed.commitments, upcoming, final.until, []).length ? proposed : undefined;
  // Invalid work must not erase an independently grounded weekly review,
  // or be retried as an unverified free-text promise.
  const note: WeeklyNote = { summary: render((raw["summary"] as string).trim(), "summary"),
    questions: (raw["questions"] as string[]).map((q, i) => render(q, `questions.${i}`)), suggestion: optional("suggestion"),
    change: adjustment?.summary ?? optional("change"), ...(adjustment ? { adjustment } : structured ? { adjustmentFailed: true } : {}) };
  const reviews = readDecisionReviews(raw.decisionReviews, isRow(weekly) ? weekly.decisionHistory : undefined, true, upcoming)
    .map(checkedReview);
  // Only surface a follow-up for the week actually covered by this note.
  // A prior opinion is not a source for a new measurement.
  const last = isRow(weekly) && Array.isArray(weekly.lived) ? weekly.lived.at(-1) : null;
  if (isRow(last)) {
    const follow = reviews.find((item) => item.weekStart === last.weekStart && item.action !== "unknown" &&
      item.evidence?.length && item.nextCheck);
    if (follow?.nextCheck) {
      const { criterion, weekStart } = follow.nextCheck;
      const next = `Week of ${weekStart}: ${criterion}`;
      if (!note.summary.includes(follow.reason)) note.summary = `${follow.reason}\n\n${note.summary}`;
      if (!note.summary.includes(criterion)) note.summary = note.summary.replace(follow.reason, () => `${follow.reason} ${next}`);
    }
  }
  const blockReview = isRow(weekly) && weekly.block ? readBlockReview(raw.blockReview, weekly.block) : undefined;
  const raceReviews = isRow(weekly) && weekly.races ? readRaceReviews(raw.raceReviews, weekly.races, render) : [];
  if (!raceReviews) return { errors: ["Missing or ungrounded competition review."] };
  const racePlans = isRow(weekly) && weekly.racePreparation
    ? readRacePlans(raw.racePlans, weekly.racePreparation, weekly.today, render) : [];
  if (!racePlans) return { errors: ["Invalid race preparation."] };
  if (racePlans.length) {
    note.summary = [...racePlans.flatMap((plan) => [`${plan.expectation} ${plan.premise}`, `${plan.pacing} ${plan.nutrition} ${plan.taper}`]), note.summary].join("\n\n");
  }
  if (raceReviews.length) {
    for (const race of raceReviews) {
      if (race.question && !note.questions.includes(race.question)) note.questions.push(race.question);
    }
    if (note.questions.length > 2) return { errors: ["Too many weekly questions."] };
    note.summary = [...raceReviews.flatMap((race) => [[race.strength, race.development, race.lesson].filter(Boolean).join(" "),
      ...(race.next && race.check ? [`${race.next} ${race.check}`] : [])]), note.summary].join("\n\n");
  }
  return invalid.length ? { errors: invalid } : { note: { ...note, ...(reviews.length ? { decisionReviews: reviews } : {}), ...(evidence.length ? { evidence } : {}), ...(blockReview ? { blockReview } : {}), ...(raceReviews.length ? { raceReviews } : {}), ...(racePlans.length ? { racePlans } : {}) } };
}
