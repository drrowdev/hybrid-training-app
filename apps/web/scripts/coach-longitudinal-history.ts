import { addDaysToYmd } from "../src/lib/dates";
import { DAYS } from "../src/lib/coach/plan-eval";
import { sharedSeedCatalog } from "../src/lib/coach/seed-catalog";
import { syntheticExport } from "../src/lib/coach/synthetic-athlete";
import type { LayoutSession } from "../src/lib/coach/week-layout";
import { notAddedOf, planWeekWrite, type StoredWeekRow, type WeekWriter, type WriteBlock } from "../src/lib/coach/week-write";
import { exposure, start } from "./coach-longitudinal-cases";
import { simulatedWork, type Observation } from "./coach-simulated-work";

type Row = Record<string, unknown>;
type Entry = StoredWeekRow & { block_id: string; date: string; title: string; session: LayoutSession };

export function history(cyclingBackground = false) {
  const seed = syntheticExport({ asOf: addDaysToYmd(start, -1) });
  const sessions = seed.sessions as Row[];
  const sets = seed.set_logs as Row[];
  const activities = seed.garmin_activities as Row[];
  const calendar: Entry[] = [];
  const observe = simulatedWork({ "bench-press-flat": 80 });
  let block: WriteBlock | null = null;

  function watch(at: string, sport: string, minutes: number, speed: number, hard: boolean, rpe = hard ? 8 : 4) {
    const duration_s = minutes * 60;
    activities.push({
      started_at: at, garmin_activity_id: 12000 + activities.length, sport, duration_s,
      distance_m: Math.round(speed * duration_s),
      summary: { averageHR: hard ? 165 : 138, averageSpeed: speed, directWorkoutRpe: rpe * 10,
        ...(hard ? { hrTimeInZone_4: duration_s } : { hrTimeInZone_2: duration_s }) },
    });
  }
  // Same twelve weeks in both arms. Replace pool sessions with rides and
  // establish a matched-effort reference before the first simulated run.
  for (const row of activities.splice(0)) {
    if (row.sport === "strength_training") activities.push(row);
    else {
      const run = row.sport === "running" && !cyclingBackground;
      watch(String(row.started_at), run ? "running" : "cycling", Number(row.duration_s) / 60, run ? 3 : 7, false);
    }
  }
  const raw = (day: string) => ({
    ...seed, exported_at: `${day}T22:00:00Z`, limitations: [], priority_events: [], swim_plans: [],
    training_blocks: block ? [{ id: block.id, started_on: block.startedOn, weeks: block.weeks, status: "active", deleted_at: null }] : [],
    planned_sessions: calendar.map(({ session, ...row }) => { void session; return row; }),
  });
  const write: WeekWriter["write"] = async ({ layout, today, proposalId }) => {
    const decision = planWeekWrite({ layout, today, proposalId, block, existing: calendar, catalog: sharedSeedCatalog() });
    if (decision.status !== "plan") return { status: "written", added: [], notAdded: notAddedOf(decision.skipped) };
    const { startedOn, weeks, insertions, skipped } = decision.plan;
    block = { id: "synthetic", startedOn, weeks };
    const remaining = structuredClone(layout.days);
    for (const row of insertions) {
      const meta = row.prescription.meta?.coachSession;
      if (!meta) throw new Error("Missing scheduled session");
      const day = remaining[DAYS[row.day_index]!];
      const index = day.findIndex((s) => s.modality === meta.modality && s.minutes === meta.minutes && s.title.trim().slice(0, row.title.length) === row.title);
      if (index < 0) throw new Error("Calendar differs from layout");
      calendar.push({ ...row, session: day.splice(index, 1)[0]!, id: row.ref, block_id: block.id,
        completed_session_id: null, skipped_at: null, planned_at: null, notes: null });
    }
    return { status: "written", added: insertions.map(({ date, title }) => ({ date, title })), notAdded: notAddedOf(skipped) };
  };

  function complete(week: number, monday: string) {
    const shock = exposure(week);
    const rows = calendar.filter((row) => row.date >= monday && row.date <= addDaysToYmd(monday, 6));
    const observations: Observation[] = [];
    rows.sort((a, b) => a.date.localeCompare(b.date) || a.slot.localeCompare(b.slot));
    let minutes = 0;
    for (const row of rows) {
      const at = `${row.date}T${row.slot === "pm" ? "17" : "06"}:00:00Z`;
      const s = row.session;
      const observed = observe(row.date, s, row.prescription, { fraction: shock.fraction,
        harder: s.modality === "strength" && shock.harderLifting, sensitiveLegs: shock.harderLifting });
      observations.push(observed);
      if (observed.rpe === null) { row.skipped_at = at; continue; }
      const { minutes: duration, hard, rpe } = observed;
      minutes += duration;
      if (s.modality === "run" || s.modality === "bike") {
        // Watch-only activities remain unlinked until a watch match is saved.
        const run = s.modality === "run";
        const speed = run ? shock.speed + (hard ? 0.4 : 0) : hard ? 8 : 7;
        watch(at, run ? "running" : "cycling", duration, observed.carry ? speed * 0.95 : speed, hard, rpe);
      } else {
        const id = `logged-${row.id}`;
        row.completed_session_id = id;
        sessions.push({ id, performed_at: at, completed_at: new Date(Date.parse(at) + duration * 60000).toISOString(),
          duration_min: duration, session_rpe: rpe, deleted_at: null });
        for (const set of observed.sets) sets.push({ session_id: id, ...set });
        if (s.modality === "hyrox") watch(at, "hyrox", duration, 0, hard, rpe);
      }
    }
    if (shock.extraRide) for (const offset of [1, 3]) watch(`${addDaysToYmd(monday, offset)}T12:00:00Z`, "cycling", shock.extraRide, 7, false);
    return { scheduled: rows.map(({ date, session }) => ({ date, ...session })), observations, completedMinutes: minutes + 2 * shock.extraRide };
  }
  return { raw, write, complete };
}
