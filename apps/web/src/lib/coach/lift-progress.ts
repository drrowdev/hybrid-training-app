import { addDaysToYmd, mondayOfYmd } from "../dates";
import { conservativeEstimate, type FormulaId } from "../training-maxes/e1rm";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const num = (row: Row | undefined, key: string) => {
  const value = row?.[key];
  const parsed = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : null;
};
const round = (value: number, places = 1) => Math.round(value * 10 ** places) / 10 ** places;
const median = (values: readonly number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/** How many weeks back a lift is read. */
export const LIFT_WEEKS = 26;
/** The most reps a set may have to estimate a maximum from: the equations are reliable to about ten reps and best near five (Reynolds 2006, PMID 16937972). */
export const E1RM_MAX_REPS = 10;
/** Active weeks a lift needs before a change in it is read at all. A guess, labelled so wherever it is shown. */
export const MIN_ACTIVE_WEEKS = 4;
/**
 * How much a one-rep-max measurement repeats to, as a share of the max: the median coefficient of variation of 32 test-retest studies was 4.2%, from 0.5% to 12.1%
 * (Grgic et al 2020, Sports Med Open, PMID 32681399). A change in a lift smaller than this is not one a maximum test would tell either.
 */
export const REPEATABILITY = 0.042;
/**
 * The effort a set was logged at from which it counts as taken near failure. The equations estimate a maximum from a set taken to failure, so for a set stopped earlier they give a
 * floor, not the maximum. RPE 8.5 is about one to two reps short of failure. A guess, labelled so wherever it is shown.
 */
export const NEAR_FAILURE_RPE = 8.5;
/** How far the weight logged may sit from the load the program prescribed, as a share of the max, before it is not the load itself: the max may have moved since the set. */
const EXTERNAL_TOLERANCE = 0.1;

/**
 * What the weight logged on a set means. The program prescribes a share of the working max (the stored one-rep max times its training-max percent), so the frame is read from what
 * it prescribed: when the prescribed load exceeds the weight logged by about the athlete's body mass, the max is the whole load (body plus added) and the log is the added part.
 */
export type LiftFrame = "external" | "bodyweight-plus" | "unknown";
export type LiftReading = "too few weeks" | "within scatter" | "rising" | "falling";

export type LiftWeek = {
  weekStart: string;
  /** The highest estimate of the week's sets: the lowest of the equations that apply, so a floor for a set stopped short of failure. */
  e1rmKg: number;
  formula: FormulaId;
  topSet: { kg: number; reps: number; rpe: number | null };
  /** The highest estimate among the week's sets logged near failure; null without one. */
  nearFailureE1rmKg: number | null;
  sets: number;
};
export type LiftProgress = {
  slug: string;
  frame: LiftFrame;
  /** Weeks with a main or back-off set, oldest first. */
  weeks: LiftWeek[];
  /** The highest weekly estimate, and the set it came from. A floor: it is what the sets show at least. */
  best: { e1rmKg: number; weekStart: string; set: { kg: number; reps: number; rpe: number | null } } | null;
  /** The highest weekly estimate from sets logged near failure, where the estimate is close to the maximum itself; null without such a set. */
  bestNearFailure: { e1rmKg: number; weekStart: string } | null;
  weeksSinceBest: number | null;
  /** The mean weekly best over the later half of the active weeks against the earlier half; null before MIN_ACTIVE_WEEKS. */
  change: { earlierKg: number; recentKg: number; pct: number } | null;
  /** The median distance a weekly best moves from the one before it, in kg: the lift's own week to week scatter. Null with fewer than three weeks. */
  scatterKg: number | null;
  /** What a maximum measurement repeats to for this lift, in kg: REPEATABILITY of the mean weekly best. */
  repeatabilityKg: number | null;
  /**
   * What the change comes to against the larger of the lift's own scatter and what a test repeats to: a change no larger than that is one the sets cannot tell from noise, which is not
   * the same as no progress. "too few weeks" before MIN_ACTIVE_WEEKS.
   */
  reading: LiftReading;
  /** What the app holds for the lift: the stored one-rep max, the working max (the max times its training-max percent) the program prescribes from, and where and when it was last updated. */
  trainingMax: { oneRepMaxKg: number; workingMaxKg: number; source: string; updatedOn: string | null } | null;
  /**
   * The stored one-rep max as a share of the best near-failure estimate: above 100 the sets taken near failure do not reach the max the app holds. Null without a near-failure set,
   * since the estimate from a set stopped short is a floor and says nothing of how far the max is from it.
   */
  maxOverNearFailurePct: number | null;
};

const RPE_FLOOR = 5;
const RPE_CEILING = 10;

/** `basis` is what the prescribed share was of: the one-rep max ("1RM", as an authored program prescribes) or the training max ("TM"), as the set recorded it. */
type LoggedSet = { date: string; weightKg: number; reps: number; rpe: number | null; prescribedPct: number | null; basis?: "1RM" | "TM" | null };
/** The movement's main and back-off sets in the export, with the date they were done. Warm-ups, accessories and skipped sets are not strength evidence. */
function mainSets(raw: Record<string, unknown>, asOf: string, from: string): Map<string, LoggedSet[]> {
  const sessionDate = new Map<string, string>();
  for (const session of rowsOf(raw["sessions"])) {
    const id = text(session, "id");
    const performed = text(session, "performed_at");
    if (id && performed && session["deleted_at"] == null && session["completed_at"] != null) sessionDate.set(id, performed.slice(0, 10));
  }
  const by = new Map<string, LoggedSet[]>();
  for (const set of rowsOf(raw["set_logs"])) {
    const slug = isRow(set["movement"]) ? text(set["movement"], "slug") : null;
    const date = sessionDate.get(text(set, "session_id") ?? "");
    const weightKg = num(set, "weight_kg");
    const reps = num(set, "reps");
    if (!slug || !date || date < from || date > asOf || set["skipped"] === true || weightKg === null || reps === null || weightKg <= 0 || reps < 1 || reps > E1RM_MAX_REPS) continue;
    if (set["set_kind"] !== "main" && set["set_kind"] !== "back_off") continue;
    const rpe = num(set, "rpe");
    const snapshot = isRow(set["prescribed"]) ? set["prescribed"] : null;
    const prescribed = snapshot ? num(snapshot, "percentTm") : null;
    const basis = snapshot?.["basis"] === "1RM" ? "1RM" : snapshot?.["basis"] === "TM" ? "TM" : null;
    (by.get(slug) ?? by.set(slug, []).get(slug)!).push({ date, weightKg, reps, rpe: rpe !== null && rpe >= RPE_FLOOR && rpe <= RPE_CEILING ? rpe : null, prescribedPct: prescribed, basis });
  }
  return by;
}

/**
 * The frame of a lift's logged weight, from what the program prescribed. The share of the working max a set was prescribed at, times the working max, is the load it asked for;
 * what the log holds beyond that is the body when the difference is about the athlete's body mass. Needs a prescribed share and a max, and a body mass to tell a bodyweight lift.
 * The max is the one now held, so a set from before it moved can sit a little off; the tolerance is for that.
 */
export function liftFrame(sets: readonly LoggedSet[], workingMaxKg: number | null, bodyweightKg: number | null): LiftFrame {
  if (workingMaxKg === null) return "unknown";
  const gaps = sets.filter((set) => set.prescribedPct !== null).map((set) => (set.prescribedPct! / 100) * workingMaxKg - set.weightKg);
  const gap = median(gaps);
  if (gap === null || gaps.length < 3) return "unknown";
  if (Math.abs(gap) <= workingMaxKg * EXTERNAL_TOLERANCE) return "external";
  if (bodyweightKg === null || bodyweightKg <= 0) return "unknown";
  return Math.abs(gap - bodyweightKg) <= bodyweightKg * 0.15 ? "bodyweight-plus" : "unknown";
}

/** A change read against the larger of the lift's own scatter and what a maximum repeats to; without both it is not read. */
export function readLift(change: LiftProgress["change"], scatterKg: number | null, repeatabilityKg: number | null): LiftReading {
  if (change === null || scatterKg === null || repeatabilityKg === null) return "too few weeks";
  const moved = change.recentKg - change.earlierKg;
  return Math.abs(moved) <= Math.max(scatterKg, repeatabilityKg) ? "within scatter" : moved > 0 ? "rising" : "falling";
}

/** What each lift the athlete has logged main or back-off sets of shows, from the personal export. Every figure is measured from their sets. */
export function liftProgressFromExport(raw: Record<string, unknown>): LiftProgress[] {
  const exportedAt = text(raw, "exported_at");
  if (!exportedAt) return [];
  const asOf = exportedAt.slice(0, 10);
  const from = mondayOfYmd(addDaysToYmd(asOf, -(LIFT_WEEKS - 1) * 7));
  const profile = isRow(raw["profile"]) ? raw["profile"] : {};
  const bodyweightKg = num(profile, "bodyweight_kg");
  const maxes = new Map<string, Row>();
  for (const row of rowsOf(raw["training_maxes"])) {
    const slug = isRow(row["movement"]) ? text(row["movement"], "slug") : null;
    if (slug) maxes.set(slug, row);
  }
  const out: LiftProgress[] = [];
  for (const [slug, sets] of mainSets(raw, asOf, from)) {
    const max = maxes.get(slug);
    const oneRepMaxKg = num(max, "one_rm_kg");
    const workingMaxKg = oneRepMaxKg !== null ? oneRepMaxKg * ((num(max, "tm_percent") ?? 100) / 100) : null;
    // A share of the one-rep max is turned into the share of the working max that asks the same load, so that the frame is read from what the program asked.
    const asked = sets.map((set) => (set.basis === "1RM" && set.prescribedPct !== null && oneRepMaxKg !== null && workingMaxKg ? { ...set, prescribedPct: (set.prescribedPct * oneRepMaxKg) / workingMaxKg } : set));
    const frame = liftFrame(asked, workingMaxKg, bodyweightKg);
    // A weight whose frame is not known is not turned into a maximum: for a bodyweight lift the logged part alone would read as a collapse.
    if (frame === "unknown" && oneRepMaxKg !== null) { out.push({ slug, frame, weeks: [], best: null, bestNearFailure: null, weeksSinceBest: null, change: null, scatterKg: null, repeatabilityKg: null, reading: "too few weeks", trainingMax: { oneRepMaxKg, workingMaxKg: round(workingMaxKg!), source: text(max!, "source") ?? "unknown", updatedOn: (text(max!, "updated_at") ?? "").slice(0, 10) || null }, maxOverNearFailurePct: null }); continue; }
    const bodyKg = frame === "bodyweight-plus" ? bodyweightKg! : 0;
    const weeks = new Map<string, LiftWeek>();
    for (const set of sets) {
      const total = set.weightKg + bodyKg;
      const estimate = conservativeEstimate(total, set.reps, set.rpe ?? undefined);
      const near = set.rpe !== null && set.rpe >= NEAR_FAILURE_RPE;
      const weekStart = mondayOfYmd(set.date);
      const week = weeks.get(weekStart);
      const topSet = { kg: total, reps: set.reps, rpe: set.rpe };
      if (!week) weeks.set(weekStart, { weekStart, e1rmKg: round(estimate.value), formula: estimate.formula, topSet, nearFailureE1rmKg: near ? round(estimate.value) : null, sets: 1 });
      else {
        week.sets++;
        // Of two sets that estimate the same, the one taken harder is the one the week's best came from.
        if (round(estimate.value) > week.e1rmKg || (round(estimate.value) === week.e1rmKg && (set.rpe ?? 0) > (week.topSet.rpe ?? 0))) Object.assign(week, { e1rmKg: round(estimate.value), formula: estimate.formula, topSet });
        if (near && estimate.value > (week.nearFailureE1rmKg ?? 0)) week.nearFailureE1rmKg = round(estimate.value);
      }
    }
    const ordered = [...weeks.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
    if (ordered.length === 0) continue;
    const best = ordered.reduce((top, week) => (week.e1rmKg > top.e1rmKg ? week : top));
    const nearWeeks = ordered.filter((week) => week.nearFailureE1rmKg !== null);
    const bestNear = nearWeeks.length > 0 ? nearWeeks.reduce((top, week) => (week.nearFailureE1rmKg! > top.nearFailureE1rmKg! ? week : top)) : null;
    const steps = ordered.slice(1).map((week, index) => Math.abs(week.e1rmKg - ordered[index]!.e1rmKg));
    const half = Math.floor(ordered.length / 2);
    const mean = (list: LiftWeek[]) => list.reduce((sum, week) => sum + week.e1rmKg, 0) / list.length;
    const change = ordered.length >= MIN_ACTIVE_WEEKS ? { earlierKg: round(mean(ordered.slice(0, half))), recentKg: round(mean(ordered.slice(ordered.length - half))), pct: round(((mean(ordered.slice(ordered.length - half)) - mean(ordered.slice(0, half))) / mean(ordered.slice(0, half))) * 100) } : null;
    const scatterKg = steps.length >= 2 ? round(median(steps)!) : null;
    const repeatabilityKg = round(mean(ordered) * REPEATABILITY);
    out.push({
      slug, frame, weeks: ordered, best: { e1rmKg: best.e1rmKg, weekStart: best.weekStart, set: best.topSet }, bestNearFailure: bestNear ? { e1rmKg: bestNear.nearFailureE1rmKg!, weekStart: bestNear.weekStart } : null,
      weeksSinceBest: Math.round((Date.parse(asOf) - Date.parse(best.weekStart)) / (7 * 86_400_000)),
      change, scatterKg, repeatabilityKg, reading: readLift(change, scatterKg, repeatabilityKg),
      trainingMax: oneRepMaxKg !== null ? { oneRepMaxKg, workingMaxKg: round(workingMaxKg!), source: text(max!, "source") ?? "unknown", updatedOn: (text(max!, "updated_at") ?? "").slice(0, 10) || null } : null,
      maxOverNearFailurePct: oneRepMaxKg !== null && bestNear ? round((oneRepMaxKg / bestNear.nearFailureE1rmKg!) * 100, 0) : null,
    });
  }
  return out.sort((a, b) => b.weeks.length - a.weeks.length || a.slug.localeCompare(b.slug));
}
