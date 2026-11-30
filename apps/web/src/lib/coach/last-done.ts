import { addDaysToYmd } from "../dates";
import { localDate, profileTimeZone } from "./effort-facts";

/** How far back the record is read for what the athlete last did of a movement, in weeks. */
export const LAST_DONE_WEEKS = 10;
/** The most movements the coach is shown, the most recently done first. */
export const LAST_DONE_IN_BRIEF = 40;
/** The most movements kept with a layout. */
export const LAST_DONE_KEPT = 60;

/**
 * What the athlete's record shows of one movement: the latest session it was done in (`on`, their own calendar day) with the working sets at that session's heaviest weight
 * (`sets` of `reps`, the most common count when they differ, at `topKg`), and the heaviest working set of it in the whole window. Sets logged by time or distance have no reps.
 * Bodyweight-plus lifts are what the log holds of the added load: `external_load_kg` when the set has one, which is the actual added load of a bodyweight set, and else `weight_kg`, which older sets hold.
 */
export type LastDone = { on: string; sets: number; reps?: number; topKg: number; heaviestKg: number };
export type LastDoneMap = Record<string, LastDone>;

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const num = (row: Row, key: string): number | null => {
  const value = row[key];
  const parsed = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : null;
};
const round2 = (value: number): number => Math.round(value * 100) / 100;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const SLUG = /^[a-z0-9][a-z0-9_-]{0,79}$/i;

type Working = { kg: number; reps: number | null };
type Session = { date: string; at: string; sets: Working[] };

/** The most common of the counts, the lower one when two are as common. */
function mostCommon(values: readonly number[]): number | undefined {
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0];
}

/**
 * What the athlete last did of each movement, from the sets in their own export: working sets of completed sessions that were not deleted, in the last ten weeks to the day given, with a weight above
 * zero. Warm-up sets and skipped sets are left out, and every other kind of set counts. The latest session of a movement gives `on`, `sets`, `reps` and `topKg`; the window gives `heaviestKg`.
 */
export function lastDoneFromExport(raw: Record<string, unknown>, asOf: string, opts: { weeks?: number } = {}): LastDoneMap {
  const from = addDaysToYmd(asOf, -7 * (opts.weeks ?? LAST_DONE_WEEKS));
  const zone = profileTimeZone(raw);
  const sessions = new Map<string, { date: string; at: string }>();
  for (const session of rowsOf(raw["sessions"])) {
    const id = text(session, "id");
    const performed = text(session, "performed_at");
    if (!id || !performed || session["deleted_at"] != null || session["completed_at"] == null) continue;
    const date = localDate(performed, zone);
    if (date >= from && date <= asOf) sessions.set(id, { date, at: performed });
  }

  const bySlug = new Map<string, Map<string, Session>>();
  for (const set of rowsOf(raw["set_logs"])) {
    const slug = isRow(set["movement"]) ? text(set["movement"], "slug") : null;
    const sessionId = text(set, "session_id");
    const session = sessionId ? sessions.get(sessionId) : undefined;
    const external = num(set, "external_load_kg");
    const kg = external !== null ? external : num(set, "weight_kg");
    const reps = num(set, "reps");
    const timed = (num(set, "duration_sec") ?? 0) > 0 || (num(set, "distance_m") ?? 0) > 0;
    if (!slug || !sessionId || !session || set["skipped"] === true || set["set_kind"] === "warmup" || kg === null || kg <= 0) continue;
    if (!((reps !== null && reps >= 1) || timed)) continue;
    const mine = bySlug.get(slug) ?? bySlug.set(slug, new Map()).get(slug)!;
    const entry = mine.get(sessionId) ?? mine.set(sessionId, { ...session, sets: [] }).get(sessionId)!;
    entry.sets.push({ kg, reps: reps !== null && reps >= 1 ? reps : null });
  }

  const out: [string, LastDone][] = [];
  for (const [slug, mine] of bySlug) {
    const all = [...mine.entries()];
    const [, latest] = all.sort((a, b) => (a[1].date < b[1].date ? 1 : a[1].date > b[1].date ? -1 : a[1].at < b[1].at ? 1 : a[1].at > b[1].at ? -1 : a[0] < b[0] ? 1 : -1))[0]!;
    const topKg = Math.max(...latest.sets.map((set) => set.kg));
    const atTop = latest.sets.filter((set) => set.kg === topKg);
    const reps = mostCommon(atTop.flatMap((set) => (set.reps === null ? [] : [set.reps])));
    out.push([slug, {
      on: latest.date, sets: atTop.length, ...(reps !== undefined ? { reps } : {}), topKg: round2(topKg),
      heaviestKg: round2(Math.max(...all.flatMap(([, entry]) => entry.sets.map((set) => set.kg)))),
    }]);
  }
  return Object.fromEntries(out.sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}

/** The movements given, most recently done first and by name when on the same day, at most `cap` of them. */
export function lastDoneFor(done: LastDoneMap, slugs: Iterable<string>, cap: number = LAST_DONE_IN_BRIEF): LastDoneMap {
  const wanted = new Set(slugs);
  const kept = Object.entries(done).filter(([slug]) => wanted.has(slug)).sort((a, b) => (a[1].on < b[1].on ? 1 : a[1].on > b[1].on ? -1 : a[0] < b[0] ? -1 : 1));
  return Object.fromEntries(kept.slice(0, cap));
}

/** What was kept of what the athlete last did, read back: an entry that is not one is left out. */
export function lastDoneOf(value: unknown): LastDoneMap {
  if (!isRow(value)) return {};
  const out: LastDoneMap = {};
  for (const [slug, entry] of Object.entries(value)) {
    if (!SLUG.test(slug) || !isRow(entry) || typeof entry["on"] !== "string" || !YMD.test(entry["on"])) continue;
    const sets = num(entry, "sets");
    const reps = num(entry, "reps");
    const topKg = num(entry, "topKg");
    const heaviestKg = num(entry, "heaviestKg");
    if (sets === null || !Number.isInteger(sets) || sets < 1 || topKg === null || topKg <= 0 || heaviestKg === null || heaviestKg < topKg) continue;
    if (reps !== null && (!Number.isInteger(reps) || reps < 1)) continue;
    out[slug] = { on: entry["on"], sets, ...(reps !== null ? { reps } : {}), topKg, heaviestKg };
  }
  return out;
}
