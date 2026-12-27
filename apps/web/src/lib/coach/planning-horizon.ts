import { addDaysToYmd } from "../dates";
import type { SkeletonWeek } from "./progression-skeleton";
import { KEY_SESSIONS, weeklyOf, writerPhase, type PhaseIntent } from "./roadmap-candidate";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import { SPORT } from "./focus";
import { commitments, type Commitment } from "./coach-decisions";

// Planning conventions, not physiological limits. Roll with the first week
// still being planned, never with the first week a proposed edit happens to touch.
export const DETAIL_WEEKS = 4;
export const OUTLOOK_WEEKS = 12;
const RANGE_STEP_MINUTES = 30;

export function planningHorizon(start: string) {
  return {
    start,
    detailUntil: addDaysToYmd(start, DETAIL_WEEKS * 7 - 1),
    outlookUntil: addDaysToYmd(start, OUTLOOK_WEEKS * 7 - 1),
  };
}

/** Both alternatives include the same completed work. A pause means no
 * more sessions, not a negative credit against another sport's workload. */
export function accountedWeek(plan: ModalityMinutes, logged: Partial<ModalityMinutes>) {
  const minutes = { ...plan };
  let total = 0;
  for (const key of MODALITIES) {
    minutes[key] = Math.max(logged[key] ?? 0, plan[key]);
    total += minutes[key];
  }
  return { minutes, total };
}

export function projectedRange(totals: readonly number[]) {
  if (!totals.length) return null;
  const low = Math.floor(Math.min(...totals) / RANGE_STEP_MINUTES) * RANGE_STEP_MINUTES;
  const high = Math.ceil(Math.max(...totals) / RANGE_STEP_MINUTES) * RANGE_STEP_MINUTES;
  return { low: low === high ? Math.max(0, low - RANGE_STEP_MINUTES) : low, high };
}

export function rangeLabel(totals: readonly number[]) {
  const range = projectedRange(totals);
  if (!range) return null;
  return range.high ? `About ${range.low / 60}–${range.high / 60} h per week` : "No training planned";
}

export function phaseDirection(old: PhaseIntent | undefined, phase: PhaseIntent, start: string) {
  const { detailUntil } = planningHorizon(start);
  const near = phase.until <= detailUntil;
  const changes: string[] = [];
  if (old?.objective.trim() !== phase.objective.trim() || old?.role !== phase.role) changes.push(phase.objective.trim());
  if (phase.raceFocus && old?.raceFocus?.why !== phase.raceFocus.why) changes.push(phase.raceFocus.why);
  if (old?.raceFocus && !phase.raceFocus) changes.push("Drop the practice requirement tied to this race result.");
  if (JSON.stringify(commitments.parse(old?.commitments ?? [])) !== JSON.stringify(commitments.parse(phase.commitments ?? []))) {
    if (phase.commitments?.length && !changes.length) changes.push(phase.objective.trim());
    if (!phase.commitments?.length) changes.push("Previous training commitments removed.");
  }
  const priority = (keys: typeof phase.protect) => MODALITIES.filter((key) => keys?.includes(key)).map((key) => SPORT[key]).join(", ");
  if (priority(old?.protect) !== priority(phase.protect)) changes.push(`Priority: ${priority(phase.protect) || "none"}.`);
  function target(label: string, before: number | undefined, next: number | undefined, unit: string) {
    if (before === next) return;
    if (next === undefined) changes.push(`${label}: no target.`);
    else if (near) changes.push(`${label}: ${next} ${unit}.`);
    else changes.push(`${label}: ${next === 0 ? "pause" : before === undefined ? "new target" : next > before ? "increase" : "reduce"}.`);
  }
  target("Longest swim", old?.longestSwimMetres, phase.longestSwimMetres, "m");
  for (const key of MODALITIES) {
    target(SPORT[key], old?.targets[key], phase.targets[key], "min");
    if (old && old.targets[key] === phase.targets[key] && JSON.stringify(weeklyOf(old, key)) !== JSON.stringify(weeklyOf(phase, key))) {
      changes.push(`${SPORT[key]}: weekly distribution changes.`);
    }
  }
  target("Long ride", old?.longRide, phase.longRide, "min");
  for (const key of KEY_SESSIONS) {
    if (old && old[key] === phase[key] && JSON.stringify(old.keySessions?.[key]) !== JSON.stringify(phase.keySessions?.[key])) {
      changes.push(key === "longRide" ? "Long ride durations change." : "Longest swim distances change.");
    }
  }
  return changes.join(" ");
}

export function planningWindow(start: string, weeks: readonly SkeletonWeek[]) {
  const horizon = planningHorizon(start);
  const detail = weeks.filter((week) => week.weekStart >= start && week.weekStart <= horizon.detailUntil);
  const outlook = weeks.filter((week) => week.weekStart > horizon.detailUntil && week.weekStart <= horizon.outlookUntil);
  const blocks = [...new Set(outlook.map((week) => week.phase))].map((phase) => {
    const block = outlook.filter((week) => week.phase === phase);
    return { from: block[0]!.weekStart, until: addDaysToYmd(block.at(-1)!.weekStart, 6),
      kind: block[0]!.kind, estimatedWeeklyMinutes: projectedRange(block.map((week) => week.total)) };
  });
  return { ...horizon, blocks, weeks: detail.map(({ weekStart, kind, minutes, total, longRide }) =>
    ({ weekStart, kind, minutes, total, longRide })) };
}

export const HORIZON_GUIDANCE = "Use planningWindow. Give specific weekly changes, prescriptions and commitments only through detailUntil. Through outlookUntil describe block priorities and approximate ranges. Beyond that explain strategy, event sequencing, competing demands and what evidence would change the decision. Phase targets beyond detailUntil are simulation inputs for feasibility, not prescriptions. Preserve unaffected phases. Never fine-tune distant minutes from a recent result.";

/** Limit newly proposed work, never bring a later milestone forward. */
export function detailCommitments(items: readonly Commitment[], start: string, phase?: Pick<PhaseIntent, "from" | "until">) {
  const { detailUntil } = planningHorizon(start);
  return items.flatMap((item) => {
    const from = item.from ?? phase?.from;
    const until = item.until ?? phase?.until;
    if (!from || !until || from > detailUntil || until < start || (phase && phase.from > detailUntil)) return [];
    if (until <= detailUntil) return [item];
    return item.timing === "phaseEnd" ? [] : [{ ...item, from, until: detailUntil }];
  });
}

export function detailPhases(phases: readonly PhaseIntent[], start: string): PhaseIntent[] {
  return phases.map((phase) => {
    if (!phase.commitments?.length) return phase;
    const { commitments, ...rest } = phase;
    const near = detailCommitments(commitments, start, phase);
    return near.length ? { ...rest, commitments: near } : rest;
  });
}

export function phaseOutlook(phases: readonly PhaseIntent[], start: string) {
  const { detailUntil } = planningHorizon(start);
  return detailPhases(phases, start).map(writerPhase).map(({ role, from, until, objective, protect, targets, longRide, longestSwimMetres, commitments }) => ({
    role, from, until, objective, protect,
    ...(commitments?.length && from <= detailUntil ? { commitments } : {}),
    ...(until <= detailUntil ? { targets, longRide, longestSwimMetres } : {}),
  }));
}
