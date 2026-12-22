import { EFFORT_RECENT_WEEKS, EFFORT_WEEKS, effortFromExport, type ModalityEffort } from "./effort-facts";
import { EFFORT_MIN_SESSIONS, ratingsFromExport, type EffortRatings } from "./effort-ratings";
import { liftProgressFromExport, NEAR_FAILURE_RPE, REPEATABILITY, type LiftProgress } from "./lift-progress";
import type { WatchRule } from "./garmin-modality";
import { fallingEfficiency, responseForBrief, responseFromExport, type ModalityResponse } from "./response-facts";
import { swimFromExport, type SwimProgress } from "./swim-facts";
import { EXPOSURE_GUIDANCE, trainingExposure } from "./training-exposure";
import { athleteProfile, PROFILE_GUIDANCE } from "./athlete-profile";
import type { LoadWeek } from "./load-fusion";

/** The most lifts shown: the ones that carry the program, by how many weeks they were done in. */
export const MAX_BRIEF_LIFTS = 8;

export type ModalityProgress = {
  lifts: LiftProgress[];
  /** Lifts the program holds a max for whose logged weight could not be matched to it. */
  notRead: string[];
  effort: ModalityEffort[];
  /** The watch's swims: metres and pace over the time spent swimming. */
  swim: SwimProgress | null;
  /** How their steady runs and rides and their best efforts have moved, as the weekly note is told it. */
  response: ModalityResponse | null;
  ratings?: EffortRatings;
  crossTraining?: NonNullable<ReturnType<typeof trainingExposure>>;
  athleteProfile?: ReturnType<typeof athleteProfile>;
};

/**
 * What the athlete's record shows beyond minutes: how each main lift is moving against its own scatter, and how hard the watch found the running and riding weeks. Null with neither.
 * A lift is shown when the weight logged can be read against the program's own max for it, which are the lifts the program is built on; a lift with a max whose weight cannot be
 * read is named and not shown, since for a bodyweight lift the logged part alone would read as a collapse. An accessory with no max has no frame to check and is left out.
 */
export function modalityProgressFromExport(raw: Record<string, unknown>, rules?: readonly WatchRule[], record?: { history: LoadWeek[]; asOf: string }): ModalityProgress | null {
  const all = liftProgressFromExport(raw);
  const lifts = all.filter((lift) => lift.frame !== "unknown").slice(0, MAX_BRIEF_LIFTS);
  const notRead = all.filter((lift) => lift.frame === "unknown" && lift.trainingMax !== null).map((lift) => lift.slug);
  const effort = effortFromExport(raw, rules) ?? [];
  const swim = swimFromExport(raw, rules);
  const response = responseFromExport(raw, rules);
  const ratings = ratingsFromExport(raw, rules);
  const crossTraining = trainingExposure(raw, rules, ratings);
  const profile = record && athleteProfile(record.history, { lifts, swim, response, ...(ratings ? { ratings } : {}) }, record.asOf);
  return lifts.length === 0 && notRead.length === 0 && effort.length === 0 && swim === null && response === null && !ratings && !crossTraining && !profile ? null
    : { lifts, notRead, effort, swim, response, ...(ratings ? { ratings } : {}), ...(crossTraining ? { crossTraining } : {}), ...(profile ? { athleteProfile: profile } : {}) };
}

export const WORK_GUIDANCE = "Choose the work first, then fit time. For strength compare frequency, working sets by pattern, reps, same-lift loads against demonstrated strength and stated set RPE (n counts identical sets). Separate session RPE, prescribed RIR and actual effort. Missing values are unknown; minutes and tonnage are not progress. Check run distance and pace, bike power and duration, swim sets, rests and pace, station loads, distances and transitions. Consider adjacent hard runs, heavy legs and stations together. Restore frequency, volume, intensity and impact separately according to dated feedback. Change only what has a concrete training or scheduling consequence.";
export const RESPONSE_GUIDANCE = `${WORK_GUIDANCE} Use efficiency, bestEfforts and stated effortRatings within each sport (${EFFORT_RECENT_WEEKS} recent complete weeks vs ${EFFORT_WEEKS - EFFORT_RECENT_WEEKS} before; compare ratings only with ${EFFORT_MIN_SESSIONS}+ each). A fall invites a question, not a diagnosis or a rise; noise or missing data proves nothing. ${EXPOSURE_GUIDANCE} ${PROFILE_GUIDANCE}`;

export function responseEvidence(progress?: ModalityProgress | null) {
  const response = progress?.response ? responseForBrief(progress.response) : {};
  const cross = progress?.crossTraining;
  return {
    garmin: cross || progress?.athleteProfile ? { ...response.garmin, ...(cross ? { exposure: cross.exposure } : {}),
      ...(progress?.athleteProfile ? { athleteProfile: progress.athleteProfile } : {}) } : response.garmin,
    health: cross?.patterns || cross?.competitionHeart ? { ...response.health, ...(cross.patterns ? { patterns: cross.patterns } : {}),
      ...(cross.competitionHeart ? { competitionHeart: cross.competitionHeart } : {}) } : response.health,
  };
}

/** Compact evidence for the prescribing calls, without watch identifiers or raw activities. */
export function prescriptionResponse(progress?: ModalityProgress | null) {
  const response = responseEvidence(progress);
  const ratings = progress?.ratings;
  const pace = progress?.swim?.pace;
  const garmin = response.garmin || ratings || pace ? {
    ...response.garmin,
    ...(pace ? { swimPace: { basis: "measured", ...pace } } : {}),
    ...(ratings ? { effortRatings: { basis: "stated", byModality: ratings.byModality, sources: [...new Set(ratings.sessions.map((session) => session.source))] } } : {}),
  } : undefined;
  return { garmin, health: response.health };
}

const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;

/**
 * The plan's modalities whose response has fallen by more than the athlete's own scatter: running or riding by the efficiency of their steady sessions, and lifting by any main lift's reading. More than the
 * plan in one of them is not read as being ahead of it.
 */
export function fallingModalities(progress: Pick<ModalityProgress, "lifts" | "response"> | null | undefined): ReadonlySet<"run" | "bike" | "strength"> {
  const falling = new Set<"run" | "bike" | "strength">(fallingEfficiency(progress?.response));
  if (progress?.lifts.some((lift) => lift.reading === "falling")) falling.add("strength");
  return falling;
}

/** What the coach is told of `progress.lifts`, once, for every brief that carries it. */
export const PROGRESS_PROMPT = [
  `progress, when present, is what their record shows beyond minutes; its basis is measured. progress.lifts has an entry for each main lift whose weight can be read against the program's own max: activeWeeks is how many weeks it was done in; bestEstimateKg, bestWeek and bestSet (kg, reps and the effort logged) are the highest weekly estimate and the set it came from, which is a floor, since the equations assume a set taken to failure and a set stopped short points higher; bestNearFailureKg is the highest estimate from sets logged at an effort of ${NEAR_FAILURE_RPE} or more, where the estimate is close to the maximum itself, and is absent when there was none; earlierKg and recentKg are the mean weekly estimate over the earlier and the later half of those weeks; weeklyScatterKg is how far a week's estimate usually moves from the week before it and repeatabilityKg what a one-rep-max test repeats to (${round(REPEATABILITY * 100, 1)}% of the max across 32 studies); reading is what the change comes to against the larger of the two: within scatter means the sets cannot tell a change from noise, which is not the same as no progress, and too few weeks means there is nothing to read; includesBodyweight marks a lift whose weight counts their body.`,
  "storedOneRepMaxKg is the one-rep max the app holds for the lift, with oneRepMaxSource and oneRepMaxUpdatedOn, where it came from and when its record was last updated (the record does not keep what it was before, so do not say by how much or whether it rose). storedOverNearFailurePct is that max as a share of bestNearFailureKg and is the only figure that says how far the stored max is from what their sets show; without a near-failure set there is none, and the floor says nothing about it. progress.notRead names lifts the program holds a max for whose logged weight could not be matched to it: say nothing of them.",
  "A training max is theirs to change in the app: you may say that one looks ahead of or behind what their sets show and that a harder set or a test would tell, and when that would cost least; you never write a weight. Use progress to judge whether a modality is moving, and say so with the weeks it rests on.",
].join(" ");

/** What the coach is told of the watch's effort, which is heart-rate derived and so travels only with the Garmin and health consents. */
export const WATCH_EFFORT_PROMPT =
  "brief.health.progress.watchEffort, when present, is the watch's own training load for running and for riding (modality), by week (weekStart, sessions, minutes and loadPoints), and loadPerMinuteRecent and loadPerMinuteEarlier for how hard a minute was by the watch's score in the last four weeks and before: a trend within one sport, never added across sports and never compared between them; sessionsWithLoad is how many of the sessions had a load, and a week with fewer than its sessions is not a week of low load. There is none for lifting or swimming because the watch's figure did not follow the work there.";

/**
 * The progress as the coach is shown it, in the tier each part travels in: the lifts are the athlete's own log and go with the training numbers, the swims are the watch's distance and time and go with
 * the Garmin consent, and the watch's effort is derived from heart rate and goes only with the Garmin and health consents. Every figure is from the record and none is a verdict.
 */
export function progressForBrief(progress: ModalityProgress): { training?: Record<string, unknown>; garmin?: Record<string, unknown>; health?: Record<string, unknown> } {
  const training = progress.lifts.length > 0 || progress.notRead.length > 0 ? {
    basis: "measured",
    ...(progress.lifts.length > 0 ? {
      lifts: progress.lifts.map((lift) => ({
        lift: lift.slug, activeWeeks: lift.weeks.length, reading: lift.reading,
        ...(lift.best ? { bestEstimateKg: lift.best.e1rmKg, bestWeek: lift.best.weekStart, bestSet: { kg: lift.best.set.kg, reps: lift.best.set.reps, ...(lift.best.set.rpe !== null ? { effort: lift.best.set.rpe } : {}) } } : {}),
        ...(lift.bestNearFailure ? { bestNearFailureKg: lift.bestNearFailure.e1rmKg } : {}),
        ...(lift.change ? { earlierKg: lift.change.earlierKg, recentKg: lift.change.recentKg } : {}),
        ...(lift.scatterKg !== null ? { weeklyScatterKg: lift.scatterKg } : {}),
        ...(lift.repeatabilityKg !== null ? { repeatabilityKg: lift.repeatabilityKg } : {}),
        ...(lift.trainingMax ? { storedOneRepMaxKg: lift.trainingMax.oneRepMaxKg, oneRepMaxSource: lift.trainingMax.source, ...(lift.trainingMax.updatedOn ? { oneRepMaxUpdatedOn: lift.trainingMax.updatedOn } : {}), ...(lift.maxOverNearFailurePct !== null ? { storedOverNearFailurePct: lift.maxOverNearFailurePct } : {}) } : {}),
        ...(lift.frame === "bodyweight-plus" ? { includesBodyweight: true } : {}),
      })),
    } : {}),
    ...(progress.notRead.length > 0 ? { notRead: progress.notRead } : {}),
  } : undefined;
  const health = progress.effort.length > 0 ? {
    basis: "measured",
    watchEffort: progress.effort.map((entry) => ({
      modality: entry.modality, sessionsWithLoad: entry.sessionsWithLoad,
      weeks: entry.weeks.map((week) => ({ weekStart: week.weekStart, sessions: week.sessions, sessionsWithLoad: week.sessionsWithLoad, minutes: week.minutes, ...(week.loadPoints !== null ? { loadPoints: week.loadPoints } : {}) })),
      ...(entry.loadPerMinute.recent !== null ? { loadPerMinuteRecent: entry.loadPerMinute.recent } : {}),
      ...(entry.loadPerMinute.earlier !== null ? { loadPerMinuteEarlier: entry.loadPerMinute.earlier } : {}),
    })),
  } : undefined;
  // Metres and pace come from the watch but are not heart-rate figures: they travel with the Garmin consent alone.
  const garmin = progress.swim ? { basis: "measured", swim: progress.swim } : undefined;
  return { ...(training ? { training } : {}), ...(garmin ? { garmin } : {}), ...(health ? { health } : {}) };
}

