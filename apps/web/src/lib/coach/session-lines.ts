import { authoredLoadDisplay } from "@hta/domain";
import type { Prescription, PrescriptionItem } from "@hta/db";

export type SessionLoads = { oneRmByMovementId: Record<string, number>; bodyweightKg?: number };

/** One line of a session as the athlete reads it: the exercise, its sets, reps or time, load and rest. */
export type SessionLine = {
  name: string;
  detail: string;
  note?: string;
  /** Set on a station of a circuit, such as "Warm-up · 2 rounds". */
  group?: string;
  /** The load is a percentage of a one-rep max the app has no value for, so no weight can be shown. */
  needsMax?: boolean;
};

const span = (range: { min: number; max: number }) => range.min === range.max ? `${range.min}` : `${range.min}–${range.max}`;
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
const partId = (item: PrescriptionItem) => typeof item.meta?.["authoredPartId"] === "string" ? item.meta["authoredPartId"] : "";
const setGroup = (item: PrescriptionItem) => !item.circuit && item.distanceM && item.kind.startsWith("cardio_")
  && typeof item.meta?.authoredMovementId === "string" ? item.meta.authoredMovementId : partId(item);

function load(item: PrescriptionItem, loads: SessionLoads): { text: string; needsMax: boolean } {
  if (item.percentTm !== undefined) {
    const shown = authoredLoadDisplay({ kind: "pct", value: item.percentTm }, { slug: item.movementSlug ?? "" },
      loads.oneRmByMovementId[item.movementId], loads.bodyweightKg);
    return shown.text.endsWith("%")
      ? { text: `${item.percentTm}% · no saved 1RM`, needsMax: true }
      : { text: `${shown.text} · ${item.percentTm}%`, needsMax: false };
  }
  if (item.targetWeightKg !== undefined) return { text: `${item.systemLoad ? "+" : ""}${item.targetWeightKg} kg`, needsMax: false };
  if (item.targetRir) return { text: `RIR ${span(item.targetRir)}`, needsMax: false };
  return { text: "", needsMax: false };
}

function cardioLine(item: PrescriptionItem): SessionLine {
  const plan = item.cardioPlan;
  const rounds = plan?.meta && !/^1 round$/.test(plan.meta) ? `${plan.meta}: ` : "";
  const segments = plan?.segments?.map((segment) => `${segment.label} ${segment.detail}`).join(" · ");
  return {
    name: item.movementName ?? item.movementSlug ?? "Cardio",
    detail: segments ? `${rounds}${segments}` : item.durationMin ? `${item.durationMin} min` : "",
    ...(item.notes ? { note: item.notes } : {}),
  };
}

function strengthLine(item: PrescriptionItem, sets: number, group: string | undefined, loads: SessionLoads): SessionLine {
  const dose = item.holdSec ? `${span(item.holdSec)} s` : item.distanceM ? `${span(item.distanceM)} m`
    : item.repRange ? span(item.repRange) : item.reps !== undefined ? String(item.reps) : "";
  const amount = group ? dose : dose ? `${sets} × ${dose}` : `${sets} ${sets === 1 ? "set" : "sets"}`;
  const resolved = load(item, loads);
  const rest = typeof item.meta?.["restSeconds"] === "number" ? `rest ${clock(item.meta["restSeconds"])}` : "";
  return {
    name: item.movementName ?? item.movementSlug ?? "Exercise",
    detail: [amount, resolved.text, rest].filter(Boolean).join(" · "),
    ...(item.notes ? { note: item.notes } : {}),
    ...(group ? { group } : {}),
    ...(resolved.needsMax ? { needsMax: true } : {}),
  };
}

/** A circuit with a sled or other cardio station is stored as one single-round circuit per round: "<part id>:<round>:<station>". */
const PER_ROUND = /^(.*):(\d+):\d+$/;

/**
 * A saved session as a list of lines the athlete can read before agreeing to follow it. Sets that the
 * app stores one by one are counted back into "4 × 5", a circuit is shown once with its rounds, and a
 * percentage load is turned into kilograms from the athlete's saved one-rep max.
 */
export function sessionLines(prescription: Prescription, loads: SessionLoads): SessionLine[] {
  const sets = new Map<string, number>();
  const rounds = new Map<string, number>();
  for (const item of prescription.items) {
    const split = item.circuit ? PER_ROUND.exec(partId(item)) : null;
    if (split) rounds.set(split[1]!, Math.max(rounds.get(split[1]!) ?? 0, Number(split[2]) + 1));
    else if (!item.circuit && (item.distanceM || !item.kind.startsWith("cardio_"))) sets.set(setGroup(item), (sets.get(setGroup(item)) ?? 0) + 1);
  }

  const lines: SessionLine[] = [];
  const counted = new Set<string>();
  for (const item of prescription.items) {
    const circuit = item.circuit;
    const split = circuit ? PER_ROUND.exec(partId(item)) : null;
    if (split ? Number(split[2]) > 0 : circuit && (circuit.round ?? 0) > 0) continue;
    const count = split ? rounds.get(split[1]!) ?? 1 : circuit?.rounds ?? 1;
    const group = circuit ? `${circuit.name} · ${count} ${count === 1 ? "round" : "rounds"}` : undefined;
    if (item.kind.startsWith("cardio_") && !(item.distanceM && (group || item.meta?.authoredMovementId))) {
      lines.push(cardioLine(item));
      continue;
    }
    if (group) { lines.push(strengthLine(item, 1, group, loads)); continue; }
    const id = setGroup(item);
    if (counted.has(id)) continue;
    counted.add(id);
    lines.push(strengthLine(item, sets.get(id) ?? 1, undefined, loads));
  }
  return lines;
}

/** Movements whose percentage load cannot be shown as a weight, each named once. */
export function movementsNeedingMax(lines: readonly SessionLine[]): string[] {
  return [...new Set(lines.filter((line) => line.needsMax).map((line) => line.name))];
}
