import { parseSwimActualResult, swimSnapshotExposure } from "@hta/domain";
import { MODALITY_REGION } from "../cardio/modality-region";
import { addDaysToYmd, daysBetweenYmd, mondayOfYmd } from "../dates";
import { stationKeyForSlug } from "../hyrox/materialize-actuals";
import { EFFORT_RECENT_WEEKS, EFFORT_WEEKS, exportDay, profileTimeZone } from "./effort-facts";
import { EFFORT_DIFFERENCE, EFFORT_MIN_SESSIONS, marksFromExport, medianRating, statedEffort, windowOf, type EffortRatings } from "./effort-ratings";
import { isLeftOut, type WatchRule } from "./garmin-modality";
import { fusedSessionsWithSources, type FusedSource } from "./load-fusion";
import { efficiencyTrend, steadyEfficiency } from "./response-facts";
import { kindOfSession } from "./run-kind";
import { sharedSeedCatalog } from "./seed-catalog";
import { loggedSetMetres } from "./done-detail";

type Row = Record<string, unknown>;
const row = (value: unknown): value is Row => !!value && typeof value === "object" && !Array.isArray(value);
const positive = (value: unknown) => {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0;
};
const DETAIL_DAYS = 10;
const GAP_DAYS = 7;
const MAX_DETAILS = 14;
const MAX_COMPARISONS = 4;

function bySession(value: unknown) {
  const groups = new Map<string, Row[]>();
  for (const item of Array.isArray(value) ? value.filter(row) : []) {
    if (typeof item.session_id !== "string") continue;
    const group = groups.get(item.session_id) ?? [];
    group.push(item);
    groups.set(item.session_id, group);
  }
  return groups;
}

function exposureReader(raw: Row, rules?: readonly WatchRule[]) {
  const sets = bySession(raw.set_logs);
  const cardio = bySession(raw.cardio_logs);
  const catalog = new Map(sharedSeedCatalog().map((move) => [move.slug, move]));
  const lastDay = new Map<string, string>();
  const marks = marksFromExport(raw).toSorted((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  return (source: FusedSource) => {
    const { day, modality, minutes, activity, session } = source;
    const effort = statedEffort(source, marks);
    const id = session?.id;
    const blocks = typeof id === "string" ? cardio.get(id) ?? [] : [];
    const setRegions = new Set<string>();
    const primarySets = new Map<string, number>();
    const stations = new Map<string, { sets: number; metres: number; reps: number; peakKg: number }>();
    let workingSets = 0;
    let peakSetRpe = 0;
    for (const set of typeof id === "string" ? sets.get(id) ?? [] : []) {
      if (set.skipped || set.set_kind === "warmup") continue;
      const reps = positive(set.reps);
      const metres = loggedSetMetres(set, blocks);
      if (!reps && !positive(set.distance_m) && !positive(set.duration_sec)) continue;
      workingSets++;
      peakSetRpe = Math.max(peakSetRpe, positive(set.rpe));
      const slug = row(set.movement) && typeof set.movement.slug === "string" ? set.movement.slug : "";
      const movement = catalog.get(slug);
      if (movement?.primaryRegion) {
        setRegions.add(movement.primaryRegion);
        primarySets.set(movement.primaryRegion, (primarySets.get(movement.primaryRegion) ?? 0) + 1);
      }
      for (const region of movement?.secondaryRegions ?? []) setRegions.add(region);
      const key = stationKeyForSlug(slug);
      if (!key) continue;
      const station = stations.get(key) ?? { sets: 0, metres: 0, reps: 0, peakKg: 0 };
      station.sets++;
      station.metres += metres;
      station.reps += reps;
      station.peakKg = Math.max(station.peakKg, positive(set.external_load_kg ?? set.weight_kg));
      stations.set(key, station);
    }
    const swim = blocks.find((block) => block.swim_result != null);
    const parsed = swim && parseSwimActualResult(swim.swim_result);
    const actual = parsed?.ok ? swimSnapshotExposure(parsed.value.snapshot) : null;
    const regions = new Set(setRegions);
    for (const region of actual?.regions ?? []) regions.add(region);
    const sports = new Set([String(modality), ...blocks.map((block) => block.modality === "swimming" ? "swim" : String(block.modality))]);
    for (const sport of sports) {
      const map = MODALITY_REGION[sport];
      if (!map?.primaryRegion || (sport === "swim" && actual)) continue;
      regions.add(map.primaryRegion);
      for (const region of map.secondaryRegions) regions.add(region);
    }
    const summary = row(activity?.summary) ? activity.summary : {};
    const competition = activity && rules?.some((rule) => rule.competition && rule.activityId === String(activity.garmin_activity_id));
    const aerobic = modality === "run" || modality === "bike";
    const shape = aerobic ? kindOfSession({ minutes, summary }) : null;
    const intervals = shape?.kind === "intervals" ? { source: shape.source, detail: shape.why } : undefined;
    const efficiency = aerobic && !intervals ? steadyEfficiency(modality, minutes * 60, summary) : null;
    const distance = positive(activity?.distance_m) || (blocks.length && blocks.every((b) => positive(b.distance_km))
      ? Math.round(blocks.reduce((total, block) => total + positive(block.distance_km), 0) * 1000) : 0);
    const previous = lastDay.get(modality);
    lastDay.set(modality, day);
    const detail = {
      ...(competition ? { competition: true, competitionBasis: "stated" } : {}),
      day, modality, ...(minutes > 0 ? { minutes: Math.round(minutes) } : {}),
      ...(effort && { sessionRpe: effort.rpe, ratingSource: effort.source }),
      ...(previous && daysBetweenYmd(previous, day) > GAP_DAYS ? { previousLoggedDay: previous } : {}),
      ...(distance ? { metres: distance } : {}), ...(intervals ? { intervals } : {}),
      ...(workingSets ? { workingSets } : {}), ...(peakSetRpe ? { peakSetRpe } : {}),
      ...(primarySets.size ? { primarySets: Object.fromEntries(primarySets) } : {}),
      ...(stations.size ? { stations: [...stations].map(([station, s]) => ({
        station, sets: s.sets, ...(s.metres ? { metres: s.metres } : {}), ...(s.reps ? { reps: s.reps } : {}), ...(s.peakKg ? { peakKg: s.peakKg } : {}),
      })) } : {}),
      ...(regions.size ? { regions: [...regions].sort() } : {}),
      ...(sports.has("swim") ? { swimRegions: actual ? "logged snapshot" : swim ? "invalid snapshot; modality default" : "modality default" } : {}),
    };
    return { detail, effort, efficiency, setRegions, minutes, day, modality,
      ...(competition && positive(summary.averageHR) ? { competitionHeart: { day, modality, averageBpm: positive(summary.averageHR), basis: "measured" } } : {}) };
  };
}

type Exposure = ReturnType<ReturnType<typeof exposureReader>>;

function totals(entries: Exposure[]) {
  return {
    minutes: entries.every((e) => e.minutes > 0) ? Math.round(entries.reduce((n, e) => n + e.minutes, 0)) : null,
    days: new Set(entries.map((e) => e.day)).size,
  };
}

// Use only preceding local days. Neither another session later that day nor the
// outcome itself gets to define the exposure being compared.
function contexts(all: Exposure[], current: Exposure) {
  const prior = all.filter((e) => e.day < current.day);
  const yesterday = addDaysToYmd(current.day, -1);
  const labels = new Set<string>();
  for (const entry of prior.filter((e) => e.day === yesterday)) {
    labels.add(`day after ${entry.modality}`);
    if (entry.detail.intervals) labels.add(`day after ${entry.modality} intervals`);
    if (entry.detail.stations) labels.add("day after stations");
    if (current.detail.regions?.some((r) => entry.setRegions.has(r))) labels.add("day after overlapping set regions");
  }
  const last = prior.findLast((e) => e.modality === current.modality);
  const gap = `after ${GAP_DAYS}+ days without this sport logged`;
  const rise = "more logged minutes in preceding 7 days vs prior 7";
  const distribution = "fewer logged days in preceding 7 days vs prior 7";
  const unknown = new Set<string>();
  if (!last) unknown.add(gap);
  else if (daysBetweenYmd(last.day, current.day) > GAP_DAYS) labels.add(gap);
  const start = addDaysToYmd(current.day, -7);
  const before = addDaysToYmd(start, -7);
  const recent = totals(prior.filter((e) => e.day >= start));
  const previous = totals(prior.filter((e) => e.day >= before && e.day < start));
  if (previous.days && recent.days && prior[0]!.day <= before) {
    if (recent.minutes === null || previous.minutes === null) unknown.add(rise);
    else if (recent.minutes > previous.minutes) labels.add(rise);
    if (recent.days < previous.days) labels.add(distribution);
  } else {
    unknown.add(rise);
    unknown.add(distribution);
  }
  return { labels, unknown };
}

function ratingContrast(values: number[], others: number[]) {
  const recent = { sessions: values.length, median: medianRating(values) };
  const before = { sessions: others.length, median: medianRating(others) };
  const difference = recent.median === null || before.median === null ? null : recent.median - before.median;
  const reading = difference === null || Math.min(values.length, others.length) < EFFORT_MIN_SESSIONS ? "too few sessions"
    : Math.abs(difference) < EFFORT_DIFFERENCE ? "within noise" : difference > 0 ? "rising" : "falling";
  return { recent, before, reading };
}

function comparisons(all: Exposure[], from: string, ratings?: EffortRatings) {
  return (["run", "bike"] as const).flatMap((modality) => {
    // Do not attach a rating to an ambiguous double, or compare intervals to continuous work.
    const sessions = all.filter((e) => e.day >= from && e.modality === modality);
    const unique = sessions.flatMap((e, i) => {
      if (e.detail.intervals || sessions[i - 1]?.day === e.day || sessions[i + 1]?.day === e.day) return [];
      const matches = ratings?.sessions.filter((r) => r.date === e.day && r.modality === modality && r.minutes === e.detail.minutes);
      const value = ratings ? matches?.length === 1 ? matches[0]!.rpe : null : e.efficiency;
      return value === null ? [] : [{ day: e.day, value, ...contexts(all, e) }];
    });
    return [...new Set(unique.flatMap((p) => [...p.labels]))].map((when) => {
      const withIt = unique.filter((p) => p.labels.has(when));
      const other = unique.filter((p) => !p.labels.has(when) && !p.unknown.has(when));
      const values = withIt.map((p) => p.value);
      const others = other.map((p) => p.value);
      const trend = ratings ? ratingContrast(values, others) : efficiencyTrend(modality, values, others);
      const higher = trend.reading === "rising";
      const signal = higher || trend.reading === "falling";
      const reference = trend.before.median;
      const examples = (support: boolean) => withIt.filter((p) => reference !== null && ((higher ? p.value > reference : p.value < reference) === support)).slice(-2).map((p) => p.day);
      return {
        modality, when, measure: ratings ? "stated RPE" : modality === "run" ? "metres/beat" : "watts/beat",
        exposed: trend.recent, other: trend.before,
        confidence: !signal ? trend.reading : "tentative",
        ...(signal ? { observed: higher ? "higher" : "lower", supporting: examples(true), contraryOrEqual: examples(false), otherDates: other.slice(-2).map((p) => p.day) } : {}),
      };
    }).sort((a, b) => Number(!!b.observed) - Number(!!a.observed) || b.exposed.sessions - a.exposed.sessions).slice(0, MAX_COMPARISONS);
  });
}

export function trainingExposure(raw: Row, rules?: readonly WatchRule[], ratings?: EffortRatings | null) {
  const asOf = exportDay(raw);
  if (!asOf) return null;
  const monday = mondayOfYmd(asOf);
  const from = addDaysToYmd(monday, -7 * EFFORT_WEEKS);
  const start = addDaysToYmd(from, -14);
  const zone = profileTimeZone(raw);
  const all = fusedSessionsWithSources(raw, rules)
    .filter(({ day, activity }) => day >= start && day <= asOf && !(activity && isLeftOut(String(activity.sport), String(activity.started_at), rules, zone)))
    .sort((a, b) => a.day.localeCompare(b.day)).map(exposureReader(raw, rules));
  const weeks = Array.from({ length: EFFORT_RECENT_WEEKS + 1 }, (_, i) => addDaysToYmd(monday, (i - EFFORT_RECENT_WEEKS) * 7)).flatMap((weekStart) => {
    const entries = all.filter((e) => mondayOfYmd(e.day) === weekStart);
    if (!entries.length) return [];
    const bySport = [...new Set(entries.map((e) => e.modality))].map((modality) => {
      const sport = entries.filter((e) => e.modality === modality);
      const rated = sport.flatMap((e) => e.detail.sessionRpe === undefined ? [] : [e.detail.sessionRpe]);
      return { modality, sessions: sport.length, ...totals(sport), statedSessionRpe: rated };
    });
    return [{ weekStart, ...totals(entries), bySport, intervalSessions: entries.filter((e) => e.detail.intervals).length,
      workingSets: entries.reduce((n, e) => n + (e.detail.workingSets ?? 0), 0), stationSessions: entries.filter((e) => e.detail.stations).length,
      swims: entries.filter((e) => e.detail.swimRegions).length }];
  });
  if (!weeks.length) return null;
  const recentFrom = addDaysToYmd(monday, -7 * EFFORT_RECENT_WEEKS);
  const ratedWork = all.flatMap(({ day, modality, effort }) => day >= from && day < monday && effort
    ? [{ day, modality, rpe: effort.rpe, source: effort.source }] : []);
  const effortWindows = [...new Set(ratedWork.map((entry) => entry.modality))].map((modality) => {
    const mine = ratedWork.filter((entry) => entry.modality === modality);
    return { modality, recent: windowOf(mine.filter((entry) => entry.day >= recentFrom)),
      before: windowOf(mine.filter((entry) => entry.day < recentFrom)), sources: [...new Set(mine.map((entry) => entry.source))] };
  });
  const since = addDaysToYmd(asOf, 1 - DETAIL_DAYS);
  const latest = all.filter((e) => e.day >= since).slice(-MAX_DETAILS).map((e) => e.detail);
  const patterns = comparisons(all, from);
  const competitionHeart = all.flatMap((entry) => entry.competitionHeart ?? []).slice(-MAX_DETAILS);
  const rated = ratings ? comparisons(all, from, ratings) : [];
  return { exposure: { basis: "derived from logged work; regions estimated", asOf, weeks, latest,
    ...(effortWindows.length ? { effortWindows } : {}), ...(rated.length ? { patterns: rated } : {}) },
    ...(competitionHeart.length ? { competitionHeart } : {}), ...(patterns.length ? { patterns } : {}) };
}

export const EXPOSURE_GUIDANCE = "Compare exposure.weeks.bySport including statedSessionRpe (unrated sessions unknown), working sets, hard efforts and performance before duration. Weekly minutes measure time, not strain or availability. Protect normal rests. Check adjacent days across weeks for overlapping regions, intervals, stations and swims. Weigh spacing and progression against tentative patterns (efficiency or rated effort vs other logged days), including counterexamples. Gaps are unknown, not rest. Explain tradeoffs; never infer recovery, causation or a cap.";
