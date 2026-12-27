import type { Because } from "./accepted-roadmap";
import { readAssessment, type AssessmentIssue, type AssessmentRequest } from "./assessment";
import { PLAN_FROM_EVIDENCE } from "./performance";
import type { Conversation } from "./conversation";
import { eventBrief, isOngoingGoal, ongoingGoalBrief } from "./events";
import type { LongHistory } from "./history-brief";
import { RIDING_DAYS } from "./riding";
import type { Unavailable, SessionLimit } from "./limits";
import type { LivedAccount } from "./lived-vs-roadmap";
import { prescriptionResponse, PROGRESS_PROMPT, progressForBrief, RESPONSE_GUIDANCE, WATCH_EFFORT_PROMPT, type ModalityProgress } from "./modality-progress";
import { PROGRAM_PROMPT, type ProgramFacts } from "./program-facts";
import { SWIM_PROMPT } from "./swim-facts";
import type { SpecialistBrief } from "./outbound";
import { OWN_WORDS_ARE_DATA } from "./own-words";
import { RECOVERY_MAX_SHARE } from "./plan-audit";
import { DELOAD_MAX_SHARE, MODALITIES } from "./progression-eval";
import { baselineFrom, mondayOf, RIDE_LONG_OF_WEEK, weeksBetween } from "./progression-skeleton";
import { RISE_EVIDENCE } from "./rise";
import { currentInterruption, interruptionForBrief, recentAsRead } from "./interruption";
import { buildBalance, buildDistribution, DISTRIBUTION_GUIDANCE, eventPreparation } from "./season-account";
import type { Skeleton } from "./progression-skeleton";
import { figurePrompt, figures, liftFigures, performanceFigures, renderer, rideRecordFigures, swimFigures, workloadFigures, type Figure } from "./figure";
import { KIND_WORD } from "./week-words";
import { sayingsOf } from "./season-state";
import { KEY_SESSIONS, keySessionBrief, keySessions, planDates, weeklyAllocations, writerPhase, type EventDose, type PhaseIntent, type RoadmapCandidate, type RoadmapFacts } from "./roadmap-candidate";
import { TAPER_EVIDENCE } from "./taper";
import { livedForBrief } from "./weekly-note";
import { detailPhases, HORIZON_GUIDANCE, planningHorizon, planningWindow } from "./planning-horizon";
import { CHECK_GUIDANCE, DECISION_GUIDANCE } from "./coach-decisions";
import { splitCommitments, type RepairItem } from "./commitment-repair";
import { RETURN_GUIDANCE, type PostRace } from "./post-race";
import { REBUILD_GUIDANCE, type rebuildReview } from "./rebuild-review";
import { EXERCISE_AUTHORITY_RULE } from "./coach-prompts";

/**
 * What the head coach is asked when it writes the roadmap: the phases from today to the athlete's last event, what each is for and where the typical
 * week is at its end. It names no sport, event or program: what an event asks of this athlete is for the coach to say from their data. What the
 * application does with the numbers is stated as it is, so that a proposal can be written to arrive.
 */
function roadmapSystem(staged: boolean) {
  return [
  REBUILD_GUIDANCE,
  EXERCISE_AUTHORITY_RULE,
  PLAN_FROM_EVIDENCE,
  figurePrompt("tradeoffs, assumptions and any assessment explanations"),
  RESPONSE_GUIDANCE,
  "Only when roadmap.running is present: you plan running. This assignment overrides older messages and phases, even from the same date. Give targets.run for each phase you write, including taper and recovery, using recent runs, feedback, event demands and competing work. Past pace is not a target. Never target runs programmed elsewhere.",
  "Budget for roadmap.scheduledSwims within the week's swimming time, not in addition to it. These are upcoming workouts, not evidence of ability. If they conflict with the plan, identify the trade-off.",
  "Distinguish longestOnRecord (historical experience) from longest in the stated rideHistory window and recent sustained training. Name the period. Neither a past peak nor a reference is current readiness.",
  "A goal marked horizon is ongoing. Its date is only the end of the first training block, not a deadline, test, rehearsal or race. Keep ongoingGoals in the plan beyond blockThrough. Do not taper or lighten a week merely because a block ends. Respect real race dates. Explain the next emphasis from completed training and athlete feedback.",
  "You are the head coach in a training app, for one athlete. You write the roadmap: how the time from the start to the athlete's last event is divided into phases, what each phase is for, and where the athlete's typical week should be at the end of each. You do not write sessions; they are written inside the roadmap afterwards. Reply with one JSON object and nothing else.",
  "What you know is in the payload. brief.training.roadmap holds the athlete's events, their recent weeks by modality (measured), the time limit they gave for a week if they gave one, what is in every week because someone else sets it (held), the longest single session they can fit in, and the dates they cannot train. Its swimming field, when present, gives the longest total distance of a recent complete pool workout (measured), the athlete's stated longest-workout goal, and the pool length. Memory and context hold what they told the coach. Nothing about their sleep, heart-rate variability, resting heart rate or stress is in what you were given: how they feel or recover is theirs to say. What the athlete tells you, and what they did (the minutes they trained and how sessions felt), are what move the plan. " + OWN_WORDS_ARE_DATA,
  DISTRIBUTION_GUIDANCE,
  "Check every objective, including ongoing legs, against sustained work and the same time budget. In objectives and tradeoffs explain the chosen progression and any gap with its basis. Never predict readiness or chase an estimate.",
  "Phases follow each other with no gap and no overlap. The first starts on roadmap.start, a Monday. Every phase but the last starts on a Monday and ends on a Sunday; the last ends on the date of the last event or goal. Every race with priority A or B has its week inside a phase: give that phase the role taper unless the athlete has asked you for less taper or none (see Tapering). A dated goal (goal: true without horizon) is a day the athlete wants to be ready by, not a race. It has a lighter week but no taper, race week or recovery after it. For either kind of goal: When it has startsOn, the athlete said it starts that day: the weeks before it are for their other events, and no phase before it builds towards the goal.",
  "role is one of build, deload, taper, recovery or return. For each sport in targets, longRide (minutes) and longestSwimMetres use a single endpoint or an array of whole numbers, one per Monday from phase start. Choose the key sessions independently of weekly totals. End each array with a number. Earlier nulls use the fixed-origin projection; zero means no such work. Retain wanted variations in rewritten phases. Never allocate external work. Ease race demands without automatically reducing every sport. More than four building weeks in a row without an easier week is warned against.",
  RETURN_GUIDANCE,
  `The weekly hours of a phase are the mean of its weeks as the application works them out, so a building phase that climbs averages below its end targets. An easier phase is read against the building before it: a deload or recovery phase should average at most ${Math.round(DELOAD_MAX_SHARE * 100)}% of its weekly hours and the phase after an event at most ${Math.round(RECOVERY_MAX_SHARE * 100)}% of the one before the event; both are conventions with no source, so a target that does not reach them is accepted with a warning, and you say in the objective why you chose otherwise. The phase that holds an event is expected to average fewer weekly hours than the building phase before it, and its event week to be lighter than the week before it. The application warns when it is not and does not refuse: that is the athlete's call.`,
  `Tapering: for an event with priority A the evidence (${TAPER_EVIDENCE.source}) is a taper of about ${TAPER_EVIDENCE.weeks} weeks with training volume cut by ${Math.round(TAPER_EVIDENCE.minCut * 100)} to ${Math.round(TAPER_EVIDENCE.maxCut * 100)}% across them against the weeks before, and intensity and frequency kept. The application warns when the ${TAPER_EVIDENCE.weeks} weeks up to the event are cut by less than ${Math.round(TAPER_EVIDENCE.minCut * 100)}% against the larger of the two weeks before them, so let the taper phases cover those weeks, and say in the objective what you chose and why. That evidence is for endurance sport: say in assumptions that applying it to an event of another kind is an assumption. For an event with priority B nothing in the evidence says how much to cut: it is yours to judge, with the reason in its objective. The athlete may ask for less taper than the evidence supports, or none. When they do, and revising.yourEarlierTradeoffs does not show that you have already told them what the evidence says, do the part of what they ask that it supports, keep the taper, and say in tradeoffs what you kept and why and that you will plan it their way if they confirm. When they confirm or repeat the request after you have said so, plan it as they asked, with the role they choose for the phase, and say in tradeoffs what it costs against the evidence. The application warns and does not refuse.`,
  "targets are minutes of the athlete's typical week at the end of the phase, on the clock, for any of strength, run, hyrox, swim, mobility and bike; a modality left out stays where it was. Mobility reserves existing classes and walks until you explicitly introduce exercises with weekly mobility values. Later phases may continue them; never invent a class. longRide is the longest ride, in minutes, at the end of a phase that rides. When swim is planned by the Coach, longestSwimMetres is the total distance of the longest complete workout at the end of that phase, not continuous swimming. Set it in every phase using the recent measured workout, the athlete's stated milestone and the season's progression. The stated milestone is not a permanent cap: later phase totals may reasonably exceed it. Do not treat comfortableMetres as a total-workout distance. roadmap.externalPrograms names modalities programmed elsewhere: never target or protect them, give them event doses, or set a longRide for outside-programmed bike. Their stated or measured weekly volume and basis are provided; preserve only that volume, and say when it is unknown.",
  `Explicit weekly minutes replace the straight-line steps to a phase target. Accepted weeks stay in place until a change is approved or a real constraint applies. How fast a week rises is yours to propose from the athlete's own record, the doses and what each modality asks, running and impact work carrying more risk per minute than riding. The application never cuts or refuses a week for rising fast: it warns the athlete of a rise above 15% (10% for running) on the larger of the two weeks before it, and of a week above ${RISE_EVIDENCE.acuteChronic.ratio} times the mean of the four weeks before it: guidelines with little support for this athlete, so a phase that climbs faster says why in its objective, in terms of this athlete's weeks. A week never goes over roadmap.weeklyTime.limitMinutes when the athlete gave one or below what is held. A ride must fit that week's cycling time and roadmap.longestSessionMinutes.bike when given. roadmap.longestRideShareOfWeek.share is a guide, not a limit. Explain a larger share against effort and other riding. A phase too short for its targets climbs faster than it should: make the phases long enough to arrive, and say in the objective what the phase reaches. When the athlete gave no weekly limit (roadmap.weeklyTime.limit says none set) nothing caps a week but your targets: how big the weeks get is yours to propose from their history and the doses, and weeklyTime.bestFourWeeksInARowMinutes is what they have sustained so far, not a ceiling. Say in assumptions how much time a week you planned for and where that comes from. Respect roadmap.unavailable. Decide what fits on other dates without crowding sessions or making up missed work.`,
  "protect names the modalities a phase must not give up first when the athlete's time turns out to be shorter than roadmap.weeklyTime, as it may when they say so later: the application then takes minutes from the other modalities, in proportion, before it touches these. Name what the phase is for and not everything; leave it out when the phase has no priority.",
  "roadmap.focus, when present, is what the athlete said they want of a sport across the season (stated): build is for the sport's typical week to rise across the phases as far as their time and the weekly steps allow, maintain is for it to stay where it is now, and pause is for it to go down to what is held and stay there. Plan the phases from it, and say in tradeoffs where a sport they asked to build cannot rise and why. When a maintain or a pause has an until, it holds up to and including that day: from the week after it the sport is yours to decide again, so plan how it comes back, in steps the weeks allow. The application holds a paused sport to what is held and a maintained one to where it is now for the days it covers, and tells the athlete when a sport they asked to build does not rise. A sport that is not in roadmap.focus is yours to decide from their events and record.",
  (staged ? "Review existing event estimates; return only justified replacements for assumed guides, with their premises. " :
    "doses: for each event with priority A or B, say what it asks of this athlete in the modality it is done in (an event done in more than one, which its legs list, gets a dose for each), as a minimum (the least it is reasonable to arrive prepared with) and a recommended level, each as longestSessionMinutes (the longest single session), peakWeekMinutes (the busiest week before the event) and sessionsPerWeek (in that week), whichever of these apply, with basis and a sentence or two of why in plain words for the athlete. ") +
    "An event that has a course in roadmap.events carries its lengths and where each comes from, or says it is not known, in which case you do not assume one; how long it takes this athlete is unknown unless expectedMinutes is given. Give no verdict on whether the athlete can do the event. The application measures the weeks against your doses and tells the athlete where they fall short; the weeks are not worked out from them, so set the phases by what you judge this athlete can fit and not to make the doses come out.",
  "An event with buildTo in roadmap.events is one the athlete has chosen to be built towards your minimum or your recommended dose for it: set the weeks before it so that they reach that level as far as the athlete's time and what they have told you allow, and say in the tradeoffs where they cannot and why. roadmap.earlierDoses are the doses you gave before: keep each unless the athlete's record or words have changed, and when you change one say why in it.",
  "Compare recentWeeksMinutes with history by sport. Gaps mean no logged work, not confirmed inactivity or detraining. interruption is an assumed restart, not a limit. Check preparation in the accepted weeks against the new goal, recent work and prior sustained training. If proposing a build, make it visible in the phase targets; otherwise state the constraint and tradeoff. Missing routine feedback alone is not a constraint. Respect open symptoms, declining performance, limits and tapers.",
  `roadmap.${PROGRESS_PROMPT} ${WATCH_EFFORT_PROMPT}`,
  `roadmap.${PROGRAM_PROMPT}`,
  SWIM_PROMPT,
  "basis says where the numbers of a phase come from: stated (the athlete said it), measured (their own record), derived (worked out from those), assumed or unknown. List each assumption under assumptions. Never present a guess as a measurement.",
  "objective is what the phase is for, in one or two plain sentences the athlete will read: what changes and why. Write it the way you would tell them out loud what this stretch is for, in terms of their goals, their events and what they did lately, and never describe the data or the application: no \"the watch shows\", \"the record\", plan, ramp, split or target. State no minutes or hours in it: the application changes any number it cannot reach, and the athlete reads the weeks it works out. No encouragement, no promise of results, no marketing words.",
  "When brief.training.roadmap.revising.current is empty, write a complete new season from roadmap.start. Use the previous season only as history. Otherwise replace only affected whole phases, preserving their outer dates even when splitting or combining them. Omit unchanged phases. Compare revising.lived with current, athleteSaid, coachSuggested and yourEarlierTradeoffs. In revising.conversation the athlete’s latest statement on each issue wins; symptoms stay open until they say otherwise. Your own questions are not symptoms. Do not extrapolate a temporary reduction across the season without supporting evidence. Address new event demands from startsOn or the first remaining week, preserving other events and tapers. Explain changes, evidence duration and compromises in tradeoffs, including any gap between progression and event demands. Do not infer recovery or change earlierDoses to fit.",
  'Reply {"id":string,"phases":[{"id":string,"role":"build|deload|taper|recovery|return","from":"YYYY-MM-DD","until":"YYYY-MM-DD","objective":string,"targets":{"strength":minutes,"run":minutes,"hyrox":minutes,"swim":minutes,"mobility":minutes,"bike":minutes},"longRide":minutes,"longestSwimMetres":metres,"protect":["strength|run|hyrox|swim|mobility|bike"],"basis":"stated|measured|derived|assumed|unknown"}],"doses":[{"event":"YYYY-MM-DD","modality":"strength|run|hyrox|swim|mobility|bike","minimum":{"longestSessionMinutes":number,"peakWeekMinutes":number,"sessionsPerWeek":number},"recommended":{"longestSessionMinutes":number,"peakWeekMinutes":number,"sessionsPerWeek":number},"basis":"stated|measured|derived|assumed|unknown","why":string}],"assumptions":[string],"tradeoffs":[string]}. Each minutes or metres value is a number or weekly array. Leave out longRide in a phase that does not ride, longestSwimMetres when swim is programmed elsewhere, and protect in a phase with no priority.',
  HORIZON_GUIDANCE,
  staged ? `Existing strategy decisions carry forward. Only additional promises need new phase commitments. ${CHECK_GUIDANCE}` : DECISION_GUIDANCE,
  "Commitments are positive minimums only. For recovery, optional work or a temporary omission with no minimum, leave that check out and explain the decision and review trigger in the objective or tradeoffs. A zero phase target is distinct from a commitment. Never add a session to satisfy the format.",
].join("\n");
}
export const ROADMAP_SYSTEM = roadmapSystem(false);
export const PROGRAMME_SYSTEM = roadmapSystem(true);

export const roadmapTask = (task: { today: string; start: string; to: string }): string =>
  `Write the roadmap from ${task.start} to ${task.to} as the system instructions describe. Today is ${task.today}.`;

/**
 * What the athlete reads of a change is what the coach says it changed, so the coach is asked to write that for them: short, and only about the change. Left to the system instructions, which are
 * for a whole season, it explained the rest of the season too.
 */
export const PROPOSAL_TASK_ADDENDUM = "In tradeoffs give at most three short sentences: what changes, why, and which weeks support it. Name a future week or give a figure for it only through planningWindow.detailUntil. If the goal changed, compare the proposed peak with the new demands and prior sustained work. State any preparation gap and the decision needed, without predicting success or forcing a catch-up.";

export type RoadmapBriefInput = {
  scheduledSwims?: ReturnType<typeof import("./swim-plan").scheduledSwims>;
  coachRunning?: import("./athlete-skeleton").CoachRunning;
  postRace?: PostRace;
  rebuildReview?: ReturnType<typeof rebuildReview>;
  returnReview?: ReturnType<typeof import("./post-race").returnReductions>;
  raceReviews?: import("./competition-review").RacePlanning;
  today: string;
  facts: RoadmapFacts;
  /** The most minutes a week, and whether the athlete said it or it is worked out from their own best weeks. */
  weeklyTime: { minutes: number; stated: boolean; bestFourWeeksInARowMinutes?: number };
  sessionLimits: readonly SessionLimit[];
  unavailable: readonly Unavailable[];
  athleteLongestRideMinutes: number | null;
  rideHistory?: import("./athlete-skeleton").AthleteSkeleton["rideHistory"];
  /** What the athlete has done by modality over the last year and at their best, so that a recent gap is not read as never having done it. */
  history?: LongHistory | null;
  acceptedWeeks?: Skeleton;
  /** The doses the coach gave the last time, so that a new proposal does not move them to suit itself. */
  earlierDoses?: readonly EventDose[];
  /** What his record shows beyond minutes: how each main lift is moving, and how hard the watch found the running and riding weeks. */
  progress?: ModalityProgress | null;
  /** The programs he is running in the app, with where the date falls in each and what the Test week asks. */
  program?: readonly ProgramFacts[];
  /**
   * Present when the coach is asked to change a roadmap it proposed before: the phases of it that are still to come, what the athlete did against it, and why it is asked,
   * in the words it was given.
   */
  revising?: { current: readonly PhaseIntent[]; lived: LivedAccount | null; because?: Because; earlierTradeoffs?: readonly string[]; previousProposal?: RoadmapCandidate["phases"]; /** What the athlete wrote since the coach's last notes, as the weekly note is given it. */ conversation?: Conversation | null };
};

/** The facts the roadmap is written from, each with where it comes from. */
export function roadmapBrief(input: RoadmapBriefInput): SpecialistBrief {
  const { facts } = input;
  const shownProgress = input.progress ? progressForBrief(input.progress) : {};
  const response = prescriptionResponse(input.progress);
  const performance = performanceFigures(input.progress);
  const training = liftFigures(input.progress);
  if (input.weeklyTime.stated) training.push({ metric: "weeklyLimit", value: input.weeklyTime.minutes, unit: "min", period: facts.start,
    basis: "stated", premise: "athlete's weekly availability at plan start", phrase: `your stated limit of ${input.weeklyTime.minutes} minutes per week` });
  for (const key of MODALITIES) {
    const best = input.history?.modalities[key].bestWeek;
    if (best) training.push({ metric: `${key}Peak`, value: best.minutes, unit: "min", period: best.weekStart, basis: "measured",
      premise: `highest weekly ${KIND_WORD[key]} volume in the record`, phrase: `${best.minutes} minutes of ${KIND_WORD[key]} logged the week of ${best.weekStart}` });
  }
  input.revising?.lived?.weeks.slice(-2).forEach((week, i) => {
    const logged: Figure = { metric: `logged${i}`, value: week.livedTotal, unit: "min", period: week.weekStart, basis: "measured",
      premise: "training record", phrase: `${week.livedTotal} minutes logged the week of ${week.weekStart}` };
    training.push(logged, { metric: `planned${i}`, value: week.plannedTotal, unit: "min", period: week.weekStart, basis: "derived",
      premise: "accepted week", phrase: `${week.plannedTotal} minutes planned for the week of ${week.weekStart}` });
  });
  const last = planDates(facts).at(-1);
  const baseline = baselineFrom(recentAsRead(facts.recent, facts.returning));
  const gap = currentInterruption(facts.recent, facts.returning);
  const window = planningWindow(facts.start, input.acceptedWeeks?.weeks ?? []);
  const acceptedKeys = input.acceptedWeeks && input.revising
    ? keySessionBrief({ facts, intents: input.revising.current, skeleton: input.acceptedWeeks }) : undefined;
  const continuing = facts.events.filter((event) => isOngoingGoal(event) && event.date < facts.start);
  const events = facts.events.filter((event) => event.date >= facts.start);
  const preparation = input.acceptedWeeks ? eventPreparation(input.acceptedWeeks, facts.events, input.earlierDoses ?? [], input.history, window.detailUntil) : [];
  return {
    kind: "roadmap",
    training: {
      ...figures(training),
      roadmap: {
        ...(input.coachRunning && { running: input.coachRunning.training }),
        ...(input.scheduledSwims?.length && { scheduledSwims: input.scheduledSwims }),
        ...(input.postRace ? { postRace: { ...input.postRace, review: input.returnReview ?? [] } } : {}),
        ...(input.rebuildReview ? { rebuildReview: input.rebuildReview } : {}),
        ...(input.raceReviews?.length ? { raceReviews: input.raceReviews } : {}),
        today: input.today,
        start: facts.start,
        planningWindow: { ...planningHorizon(facts.start), blocks: window.blocks },
        ...(last ? { weeks: weeksBetween(facts.start, mondayOf(last)) + 1, lastEvent: last } : {}),
        ...(continuing.length ? { ongoingGoals: continuing.map(ongoingGoalBrief) } : {}),
        events: events.map((event) => ({
          date: event.date, ...(event.name !== undefined ? { name: event.name } : {}), kind: event.kind, ...eventBrief(event), priority: event.priority, ...(event.buildTo !== undefined ? { buildTo: event.buildTo } : {}),
          ...(event.minutes !== undefined ? { expectedMinutes: event.minutes, expectedMinutesFrom: event.minutesBasis ?? "assumed" } : {}),
        })),
        recentWeeksMinutes: { basis: "measured", weeks: facts.recent.map((week) => Object.fromEntries(MODALITIES.map((key) => [key, week[key] ?? 0]))), typicalWeekMinutes: baseline.total },
        ...(gap ? { interruption: interruptionForBrief(gap) } : {}),
        ...(preparation.length ? { preparation } : {}),
        ...(input.acceptedWeeks && { simulatedBuildBalance: buildBalance(input.acceptedWeeks, facts.events, facts.start),
          buildDistribution: buildDistribution(input.acceptedWeeks, facts, input.revising?.current ?? [], input.unavailable, input.earlierDoses) }),
        weeklyTime: { ...(input.weeklyTime.stated ? { limitMinutes: input.weeklyTime.minutes, basis: "stated" } : { limit: "none set" }), ...(input.weeklyTime.bestFourWeeksInARowMinutes !== undefined ? { bestFourWeeksInARowMinutes: input.weeklyTime.bestFourWeeksInARowMinutes, bestFourWeeksInARowBasis: "measured" } : {}) },
        ...(facts.held && Object.values(facts.held).some((minutes) => (minutes ?? 0) > 0) ? { held: { minutesPerWeek: facts.held } } : {}),
        ...(facts.externalPrograms && facts.externalPrograms.length > 0 ? { externalPrograms: facts.externalPrograms.map(({ modality, days, minutesPerWeek, basis }) => ({ modality, ...(days ? { days } : {}), ...(minutesPerWeek !== undefined ? { minutesPerWeek } : {}), volumeBasis: basis })) } : {}),
        ...(facts.swimming ? { swimming: {
          ...(facts.swimming.recentLongestSessionMetres !== undefined ? { recentLongestSessionMetres: { metres: facts.swimming.recentLongestSessionMetres, basis: "measured" } } : {}),
          ...(facts.swimming.goalLongestSessionMetres !== undefined ? { statedLongestSessionGoalMetres: { metres: facts.swimming.goalLongestSessionMetres, basis: "stated" } } : {}),
          ...(facts.swimming.poolMetres !== undefined ? { poolLengthMetres: { metres: facts.swimming.poolMetres, basis: "stated" } } : {}),
        } } : {}),
        ...(facts.focus && Object.keys(facts.focus).length > 0 ? { focus: Object.entries(facts.focus).map(([modality, stance]) => ({ modality, stance, ...(facts.focusUntil?.[modality as keyof typeof facts.focusUntil] ? { until: facts.focusUntil[modality as keyof typeof facts.focusUntil] } : {}), basis: "stated" })) } : {}),
        ...(facts.maxLongRideMinutes !== undefined ? { longestSessionMinutes: { bike: facts.maxLongRideMinutes, basis: "stated" } } : {}),
        longestRideShareOfWeek: { share: facts.longRideShare ?? RIDE_LONG_OF_WEEK, basis: facts.longRideShare !== undefined ? "measured" : "assumed" },
        ...(input.history ? { history: input.history } : {}),
        ...(input.earlierDoses && input.earlierDoses.length > 0 ? { earlierDoses: input.earlierDoses.filter((dose) => !(facts.externalPrograms ?? []).some((program) => program.modality === dose.modality)).map((dose) => ({ event: dose.event, modality: dose.modality, minimum: dose.minimum, recommended: dose.recommended, basis: dose.basis, why: dose.why })) } : {}),
        ...(shownProgress.training ? { progress: shownProgress.training } : {}),
        ...(input.program && input.program.length > 0 ? { program: input.program } : {}),
        ...(input.revising ? {
          revising: {
            current: detailPhases(input.revising.current, facts.start).map(writerPhase).map((phase) => ({ role: phase.role, from: phase.from, until: phase.until, objective: phase.objective, targets: phase.targets, ...(phase.longRide !== undefined ? { longRide: phase.longRide } : {}), ...(phase.longestSwimMetres !== undefined ? { longestSwimMetres: phase.longestSwimMetres } : {}), ...(phase.protect ? { protect: phase.protect } : {}), ...(phase.commitments?.length ? { commitments: phase.commitments } : {}), basis: phase.basis })),
            ...(input.acceptedWeeks ? { acceptedWeeks: window.weeks.map((week) => {
              const { longRideMinutes, ...keys } = acceptedKeys?.get(week.weekStart) ?? {};
              return { ...week, longRide: longRideMinutes, ...keys };
            }) } : {}),
            ...(input.revising.lived && input.revising.lived.weeks.length > 0 ? { lived: livedForBrief(input.revising.lived) } : {}),
            ...(input.revising.because?.athleteSaid ? { athleteSaid: input.revising.because.athleteSaid } : {}),
            ...(input.revising.because?.coachSuggested ? { coachSuggested: input.revising.because.coachSuggested } : {}),
            ...(input.revising.previousProposal ? { previousProposal: detailPhases(input.revising.previousProposal, facts.start).map(writerPhase) } : {}),
            ...(input.revising.earlierTradeoffs && input.revising.earlierTradeoffs.length > 0 ? { yourEarlierTradeoffs: input.revising.earlierTradeoffs } : {}),
            ...(input.revising.conversation ? { conversation: input.revising.conversation } : {}),
          },
        } : {}),
        ...(input.athleteLongestRideMinutes !== null ? { athleteLongestRideMinutes: { minutes: input.athleteLongestRideMinutes, windowDays: RIDING_DAYS, basis: "measured" } } : {}),
        ...(input.sessionLimits.length > 0 ? { sessionLimits: input.sessionLimits } : {}),
        ...(input.unavailable.length > 0 ? { unavailable: input.unavailable } : {}),
      },
    },
    ...(shownProgress.garmin || response.garmin || input.rideHistory?.longestOnRecord || input.coachRunning?.garmin ? { garmin: {
      ...(input.coachRunning?.garmin && { running: input.coachRunning.garmin }),
      ...(input.rideHistory?.longestOnRecord ? { rideHistory: { ...input.rideHistory, windowDays: RIDING_DAYS, basis: "measured" } } : {}),
      progress: { ...shownProgress.garmin, ...response.garmin }, ...figures([...rideRecordFigures(input.rideHistory), ...performance.garmin, ...swimFigures(input.progress?.swim?.weeks),
        ...workloadFigures(input.progress?.athleteProfile)]),
    } } : {}),
    ...(shownProgress.health || response.health ? { health: { progress: { ...shownProgress.health, ...response.health }, ...figures(performance.health) } } : {}),
  };
}

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);

// Resolve only prose in the parsed reply, before any structural fields are
// discarded or sent for repair. A reference is never a target or a source ID.
function explainProgramme(phases: unknown[], doses: unknown, reader: ReturnType<typeof renderer>) {
  const explain = (row: Row, key: string, path: string) => {
    const value = row[key];
    if (typeof value !== "string" || !/[{}]/.test(value)) return;
    const text = reader.tryRender(value, `${path}.${key}`);
    if (text !== undefined) row[key] = text;
    // A trade-off can acknowledge a shortfall. An unsupported one must not
    // count as that acknowledgement; all required reasons remain mandatory.
    else if (key === "tradeoff") delete row[key];
    else reader.errors.push("Invalid programme explanation.");
  };
  phases.forEach((phase, index) => {
    if (!isRow(phase)) return;
    const path = `phases.${index}`;
    explain(phase, "objective", path);
    if (Array.isArray(phase.commitments)) phase.commitments.forEach((item, i) => {
      if (!isRow(item)) return;
      // Grouped wire commitments and flat commitments share the stored path.
      if (isRow(item.rationale) && Object.keys(item.rationale).some((key) => Object.hasOwn(item, key))) return;
      const rationale = isRow(item.rationale) ? item.rationale : item;
      for (const key of ["why", "expected", "review", "tradeoff"]) explain(rationale, key, `${path}.commitments.${i}`);
    });
  });
  if (Array.isArray(doses)) doses.forEach((dose, i) => {
    if (isRow(dose)) explain(dose, "why", `doses.${i}`);
  });
}

/** Replacing whole phases and retaining earlier guides can move an explanation
 * or remove it. Cite only the field that still contains the writer's words. */
export function withProgramme(source: RoadmapCandidate, phases: PhaseIntent[], doses: EventDose[]): RoadmapCandidate {
  const evidence = source.evidence?.flatMap((entry) => {
    const [list, index, field, check, key] = entry.field.split(".");
    if (list === "doses") {
      const dose = source.doses?.[Number(index)];
      const at = doses.findIndex((item) => item.event === dose?.event && item.modality === dose.modality && item.why === dose.why);
      return at < 0 ? [] : [{ ...entry, field: `doses.${at}.why` }];
    }
    if (list !== "phases") return [entry];
    const phase = source.phases[Number(index)];
    const at = phases.findIndex((item) => item.from === phase?.from && item.until === phase.until);
    if (at < 0) return [];
    if (field === "objective") return phases[at]?.objective === phase?.objective ? [{ ...entry, field: `phases.${at}.objective` }] : [];
    if (key !== "why" && key !== "expected" && key !== "review" && key !== "tradeoff") return [];
    const decision = phase?.commitments?.[Number(check)];
    const checks = phases[at]?.commitments ?? [];
    const matches = (item: (typeof checks)[number]) => item.metric === decision?.metric &&
      item.modality === decision.modality && item.minimum === decision.minimum && item[key] === decision[key];
    const prior = checks[Number(check)];
    const target = prior && matches(prior) ? Number(check) : checks.findIndex(matches);
    return target < 0 ? [] : [{ ...entry, field: `phases.${at}.commitments.${target}.${key}` }];
  });
  return { id: source.id, phases, assumptions: source.assumptions, tradeoffs: source.tradeoffs,
    ...(doses.length ? { doses } : {}), ...(evidence?.length ? { evidence } : {}) };
}

type Assessment = NonNullable<ReturnType<typeof readAssessment>["report"]>;
export type CommitmentDraft = { candidate: RoadmapCandidate; assessment: Assessment; invalid: RepairItem[] };
const omitNulls = (value: unknown) => isRow(value) ? Object.fromEntries(Object.entries(value).filter(([, field]) => field !== null)) : value;
export function parseCandidateReply(reply: string, brief?: SpecialistBrief, request?: AssessmentRequest, hasStrategyChecks = false, planningStart?: string, mode: "single" | "staged" = "single"):
  { candidate: RoadmapCandidate; assessment?: Assessment } |
  { errors: string[]; issue?: AssessmentIssue; assessment?: Assessment; evidence?: ReturnType<typeof renderer>["evidence"]; draft?: CommitmentDraft } {
  const failure = (issue: AssessmentIssue, errors: string[]) => request ? { errors, issue } : { errors };
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) return failure("json", ["The reply holds no answer."]);
  let raw: unknown;
  try { raw = JSON.parse(reply.slice(start, end + 1)); } catch { return failure("json", ["The reply is not valid JSON."]); }
  if (!isRow(raw)) return failure("json", ["The reply has no list of phases."]);
  const reader = renderer(brief, mode);
  const { render, evidence, errors } = reader;
  const result = request && readAssessment(raw.assessment, render);
  if (result?.issue) return failure(result.issue, ["Missing or inconsistent assessment."]);
  const assessment = result?.report;
  if (errors.length) return failure("evidence", errors);
  const issue = (code: AssessmentIssue, reasons: string[]) => ({
    ...failure(code, reasons), ...(assessment ? { assessment, evidence } : {}),
  });
  const supplied = raw.phases == null && assessment && assessment.decision !== "revise" ? [] : raw.phases;
  if (!Array.isArray(supplied)) return issue("phases", ["The reply has no list of phases."]);
  if (assessment && supplied.length && !request?.propose) return issue("read_only", ["This assessment is read-only."]);
  if (assessment && (assessment.decision === "revise") !== (supplied.length > 0)) return issue("decision", ["Inconsistent assessment decision."]);
  if (assessment?.decision === "revise" && !assessment.raceActions) return issue("race", ["Invalid race decisions."]);
  explainProgramme(supplied, raw.doses, reader);
  if (JSON.stringify([raw.id, supplied, raw.doses]).includes("{{")) errors.push("References belong in the explanation.");
  if (errors.length) return issue("evidence", errors);
  const invalid: RepairItem[] = [];
  const detailUntil = planningStart && planningHorizon(planningStart).detailUntil;
  const phases = supplied.map((phase, index) => {
    if (!isRow(phase)) return phase;
    const clean = Object.fromEntries(Object.entries(phase).filter(([key, value]) =>
      !(value === null && ["longRide", "longestSwimMetres", "raceFocus", "protect", "commitments"].includes(key))));
    delete clean.swimOrigin;
    delete clean.rideOrigin;
    const sequences = KEY_SESSIONS.filter((key) => Array.isArray(clean[key]));
    if (sequences.length) {
      const parsed = keySessions.safeParse(Object.fromEntries(sequences.map((key) => [key, clean[key]])));
      if (!parsed.success || clean.keySessions !== undefined || sequences.some((key) => parsed.data[key]?.at(-1) == null)) {
        errors.push(`Phase ${index + 1} has invalid weekly key sessions.`);
        return clean;
      }
      clean.keySessions = parsed.data;
      for (const key of sequences) clean[key] = parsed.data[key]!.at(-1);
    }
    // Only the dated strategy can supply monitoring decisions.
    delete clean.followUps;
    if (isRow(clean.targets)) {
      const series = Object.entries(clean.targets).flatMap(([modality, minutes]) => Array.isArray(minutes) ? [{ modality, minutes }] : []);
      if (series.length) {
        const parsed = weeklyAllocations.safeParse(series);
        if (!parsed.success || clean.weekly !== undefined || parsed.data.some((row) => row.minutes.at(-1) === null)) {
          errors.push(`Phase ${index + 1} has invalid weekly targets.`);
          return clean;
        }
        clean.weekly = parsed.data;
        for (const { modality, minutes } of parsed.data) clean.targets[modality] = minutes.at(-1);
      }
      clean.targets = omitNulls(clean.targets);
    }
    // An explicit zero-minute endpoint determines its distance. An inherited
    // target, missing field or whole-phase pause is a different decision.
    if (phase.longestSwimMetres === null && isRow(clean.targets) && clean.targets.swim === 0) {
      clean.longestSwimMetres = 0;
    }
    if (detailUntil && typeof clean.from === "string" && clean.from > detailUntil) delete clean.commitments;
    else if (clean.commitments !== undefined) clean.commitments = splitCommitments(clean.commitments, index, invalid);
    return clean;
  });
  if (errors.length) return issue("phases", errors);
  const doses = Array.isArray(raw.doses) ? raw.doses.map((dose) => isRow(dose)
    ? { ...dose, minimum: omitNulls(dose.minimum), recommended: omitNulls(dose.recommended) } : dose) : undefined;
  const lines = (key: string) => sayingsOf(raw[key], (line, i) => reader.tryRender(line, `${key}.${i}`));
  const assumptions = lines("assumptions");
  const tradeoffs = lines("tradeoffs");
  const candidate: RoadmapCandidate = { id: typeof raw["id"] === "string" && raw["id"] !== "" ? raw["id"] : "model", phases: phases as RoadmapCandidate["phases"],
    ...(doses ? { doses } : {}), assumptions, tradeoffs, ...(evidence.length ? { evidence } : {}) };
  if (invalid.length) return { ...issue("commitments", ["Invalid training commitments."]),
    ...(assessment ? { draft: { candidate, assessment, invalid } } : {}) };
  // Legacy assessments predate both the short rationale and commitment checks.
  if (!hasStrategyChecks && assessment?.decision === "revise" && isRow(raw.assessment) && raw.assessment.rationale !== undefined &&
    (!detailUntil || candidate.phases.some((phase) => phase?.from <= detailUntil)) &&
    !candidate.phases.some((phase) => phase?.commitments?.length)) {
    return issue("commitments", ["Missing training commitments."]);
  }
  return { ...(assessment ? { assessment } : {}), candidate };
}

/**
 * The accepted roadmap's reasons, for the coach that writes the sessions inside it: what each phase is for, in the words the roadmap was written in,
 * and the assumptions and tradeoffs behind it. The weeks themselves are the skeleton, so no minutes are given here.
 */
export function withRoadmapPlan(brief: SpecialistBrief | undefined, candidate: RoadmapCandidate): SpecialistBrief {
  const training = {
    ...(brief?.training !== null && typeof brief?.training === "object" ? brief.training : {}),
    roadmap: {
      phases: candidate.phases.map((phase) => ({ from: phase.from, until: phase.until, role: phase.role, objective: phase.objective,
        ...(phase.longestSwimMetres !== undefined && { longestSwimMetres: phase.keySessions?.longestSwimMetres ?? phase.longestSwimMetres }),
        ...(phase.keySessions?.longRide && { longRide: phase.keySessions.longRide }) })),
      ...(candidate.assumptions && candidate.assumptions.length > 0 ? { assumptions: candidate.assumptions } : {}),
      ...(candidate.tradeoffs && candidate.tradeoffs.length > 0 ? { tradeoffs: candidate.tradeoffs } : {}),
    },
  };
  return { ...(brief ?? { kind: "plan-skeleton" }), training };
}