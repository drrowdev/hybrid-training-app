import { coachSessionOf, doneDetailOf } from "./done-detail";
import { marksFromExport, statedEffort } from "./effort-ratings";
import type { FusedSource } from "./load-fusion";
import type { StoredEffort } from "./reply-store";

type Row = Record<string, unknown>;
type Target = { modality: string; minutes: number; slugs: string[] };
const SAMPLE_CHARS = 5000;
const SAMPLE_SESSIONS = 4;
// Retrieval heuristic, not a training threshold: a short spin is not a long-ride comparison.
const MIN_DURATION_RATIO = 2 / 3;

/** Look at actual sessions independently of whether a Coach layout existed.
 * Restrict the detail reader to this session's rows, not a full log scan per candidate. */
export function comparableWork(sessions: readonly FusedSource[], raw: Row, since: string, covered: string,
  targets: readonly Target[] = [], marks: readonly StoredEffort[] = []) {
  const latest = [...marks, ...marksFromExport(raw)].sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt));
  const index = (rows: unknown) => {
    const bySession = new Map<string, Row[]>();
    if (Array.isArray(rows)) for (const row of rows) {
      const id = row?.session_id;
      if (typeof id === "string") (bySession.get(id) ?? bySession.set(id, []).get(id)!).push(row);
    }
    return bySession;
  };
  const sets = index(raw.set_logs);
  const cardio = index(raw.cardio_logs);
  const detail = (source: FusedSource) => {
    const id = source.session?.id;
    return doneDetailOf(typeof id === "string" ? { set_logs: sets.get(id), cardio_logs: cardio.get(id) } : {}, source, true);
  };
  const reference = [...targets];
  for (const source of sessions) {
    if (source.day < since || source.day > covered || source.minutes < 0.5) continue;
    reference.push({ modality: source.modality, minutes: source.minutes,
      slugs: detail(source)?.exercises?.map(({ slug }) => slug) ?? [] });
  }
  const candidates = sessions.flatMap((source) => {
    const { day: date, modality, minutes } = source;
    if (date >= since || date > covered || minutes < 0.5 ||
      !(modality === "run" || modality === "bike" || modality === "swim" || modality === "strength" || modality === "hyrox")) return [];
    const same = reference.filter((item) => item.modality === modality);
    if (!same.length) return [];
    const done = coachSessionOf({ modality, minutes: Math.round(minutes), detail: detail(source) });
    const slugs = done.exercises?.map(({ slug }) => slug) ?? [];
    const matches = same.map((item) => {
      if (slugs.length) return item.slugs.filter((slug) => slugs.includes(slug)).length / Math.max(item.slugs.length, slugs.length);
      if (item.slugs.length || !done.cardio?.distanceM || !done.cardio.seconds) return 0;
      const ratio = Math.min(item.minutes, minutes) / Math.max(item.minutes, minutes);
      return ratio >= MIN_DURATION_RATIO ? ratio : 0;
    });
    const score = Math.max(...matches);
    if (!score) return [];
    const effort = statedEffort(source, latest);
    // These excerpts are shared with chat too. No heart data, raw IDs or free-text logs.
    if (done.cardio) delete done.cardio.avgHr;
    const origin = source.activity ? source.session ? "watch and app" : "watch" : "app";
    return [{ score, work: { date, source: origin, ...done, effort } }];
  }).sort((a, b) => b.score - a.score || Number(!!b.work.effort) - Number(!!a.work.effort) || b.work.date.localeCompare(a.work.date));
  const sample: typeof candidates[number]["work"][] = [];
  for (const { work } of candidates) {
    if (sample.some((prior) => prior.modality === work.modality)) continue;
    if (JSON.stringify([...sample, work]).length > SAMPLE_CHARS) continue;
    sample.push(work);
    if (sample.length === SAMPLE_SESSIONS) break;
  }
  return sample;
}
