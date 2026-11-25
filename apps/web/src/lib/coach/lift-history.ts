type Row = Record<string, unknown>;

/** What the athlete has actually lifted in a movement, from the sets they logged. */
export type LiftHistory = {
  slug: string;
  sets: number;
  /** Best estimated one-rep max over the logged window. */
  bestE1rmKg: number;
  lastWeightKg: number;
  lastReps: number;
  lastOn: string;
};

const asRows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((row): row is Row => typeof row === "object" && row !== null) : []);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const num = (row: Row, key: string) => (typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : null);

/** Epley: the heaviest single a set of this weight and reps points to. */
export const e1rm = (weightKg: number, reps: number): number => weightKg * (1 + reps / 30);

/**
 * Reps in reserve a set would have, judged by the athlete's own best: negative means the athlete has
 * not shown they can do it. An estimate, good to about a rep or two.
 */
export function predictedRir(weightKg: number, reps: number, e1rmKg: number): number {
  return 30 * (e1rmKg / weightKg - 1) - reps;
}

/** The weights and reps in the personal export's set logs, by movement. Warm-ups and skipped sets are left out. */
export function liftHistoryFromExport(raw: Record<string, unknown>): Map<string, LiftHistory> {
  const sessionDate = new Map<string, string>();
  for (const session of asRows(raw["sessions"])) {
    const id = text(session, "id");
    const performed = text(session, "performed_at");
    if (id && performed && session["deleted_at"] == null && session["completed_at"] != null) sessionDate.set(id, performed.slice(0, 10));
  }
  const history = new Map<string, LiftHistory>();
  const latest = new Map<string, { date: string; weightKg: number; reps: number }>();
  for (const set of asRows(raw["set_logs"])) {
    const slug = (set["movement"] as Row | null | undefined)?.["slug"];
    const date = sessionDate.get(text(set, "session_id") ?? "");
    const weightKg = num(set, "weight_kg");
    const reps = num(set, "reps");
    if (typeof slug !== "string" || !date || weightKg === null || reps === null || weightKg <= 0 || reps < 1 || reps > 12) continue;
    if (set["set_kind"] === "warmup" || set["skipped"] === true) continue;
    const estimate = e1rm(weightKg, reps);
    const entry = history.get(slug);
    const last = latest.get(slug);
    const isLatest = !last || date > last.date || (date === last.date && weightKg > last.weightKg);
    if (isLatest) latest.set(slug, { date, weightKg, reps });
    const kept = latest.get(slug)!;
    history.set(slug, {
      slug, sets: (entry?.sets ?? 0) + 1, bestE1rmKg: Math.round(Math.max(entry?.bestE1rmKg ?? 0, estimate) * 10) / 10,
      lastWeightKg: kept.weightKg, lastReps: kept.reps, lastOn: kept.date,
    });
  }
  return history;
}
