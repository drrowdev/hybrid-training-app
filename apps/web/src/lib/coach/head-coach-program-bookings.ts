import { z } from "zod/v4";
import { COACH_PROGRAM_ID } from "@hta/domain";
import type { Prescription } from "@hta/db";
import type { TrainingCommitment } from "@hta/domain";
import { applyAutoregVolumeScale } from "../planner/autoreg-volume";
import { applyModificationsToPrescription, resolveModificationsForDate, type ActiveModificationRow } from "../planner/modifications";
import { estimateSessionDurationBreakdown } from "../sessions/estimate-duration";
import { trainingRef } from "./head-coach-live";
import { EvidenceError } from "./head-coach-projection";

const row = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const prescription = z.custom<Prescription>(value => row(value) && Array.isArray(value.items) &&
  value.items.every(item => row(item) && typeof item.kind === "string" && typeof item.movementId === "string"));
const block = z.object({ id: z.string(), program_id: z.string().nullable(), status: z.string(), deleted_at: z.string().nullable(),
  program_kind: z.enum(["strength", "running", "hybrid"]).nullable() });
const planned = z.object({ id: z.string(), block_id: z.string(), prescription, skipped_at: z.string().nullable(),
  role: z.string(), completed_session_id: z.string().nullable() });
export const bookingTime = z.strictObject({ key: z.string().length(64), minutes: z.int().positive().max(1440),
  provenance: z.literal("reported"), reportedOn: z.iso.date() });
export type ProgramBooking = { key: string; date: string; sport: string; minutes: number | null; timeBasis?: "estimated" | "stated" };

/** Bind a stated time to the effective workout on its authoritative active date. */
export function programBookings(entries: TrainingCommitment[], blocks: unknown[], plannedRows: unknown[],
  modifications: ActiveModificationRow[], owner: string, today: string): ProgramBooking[] {
  const parents = new Map(z.array(block).parse(blocks).map(b => [b.id, b]));
  const workouts = new Map(z.array(planned).parse(plannedRows).map(p => [p.id, p]));
  const seen = new Set<string>();
  return entries.flatMap(entry => {
    if (entry.source !== "primary" || !["scheduled", "started"].includes(entry.state) || entry.date < today) return [];
    const parent = parents.get(entry.programId ?? "");
    if (!parent) throw new EvidenceError("read_training_blocks");
    if (parent.program_id === COACH_PROGRAM_ID || parent.status !== "active" || parent.deleted_at) return [];
    const workout = workouts.get(entry.id);
    if (!workout || workout.block_id !== parent.id || seen.has(entry.id)) throw new EvidenceError("read_planned_sessions");
    seen.add(entry.id);
    if (workout.skipped_at || workout.role === "rest") return [];
    const effective = applyModificationsToPrescription(applyAutoregVolumeScale(workout.prescription),
      resolveModificationsForDate(modifications, entry.date));
    const complete = effective.items.length > 0 && effective.items.every(item =>
      !item.kind.startsWith("cardio_") || typeof item.durationMin === "number" && Number.isFinite(item.durationMin) && item.durationMin > 0);
    const estimate = complete ? estimateSessionDurationBreakdown(effective.items).displayMinutes : null;
    const minutes = estimate !== null && Number.isFinite(estimate) && estimate > 0 ? Math.ceil(estimate) : null;
    const sport = parent.program_kind === "running" ? "run" : parent.program_kind === "strength" ? "strength" : "training";
    return [{ key: trainingRef(owner, JSON.stringify(["program-booking", parent.id, workout.id, entry.date, effective])),
      date: entry.date, sport, minutes, ...(minutes !== null && { timeBasis: "estimated" as const }) }];
  });
}

export function withBookingTimes(bookings: ProgramBooking[], intake: Record<string, unknown>, today: string) {
  const saved = intake.headCoachBookingTimes;
  if (saved !== undefined && !Array.isArray(saved)) throw new EvidenceError("read_booking_times");
  const times = z.array(bookingTime).parse(saved ?? []);
  return bookings.map(booking => {
    const matches = times.filter(time => time.key === booking.key && time.reportedOn <= today);
    if (matches.length > 1) throw new EvidenceError("read_booking_times");
    const time = matches[0];
    return time ? { ...booking, minutes: time.minutes, timeBasis: "stated" as const } : booking;
  });
}
