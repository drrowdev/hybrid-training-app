import { z } from "zod/v4";
import { days, sports } from "../../../../coach/src/training";

export const unknownRestriction = "Restriction status unknown: the athlete has not confirmed having none";
export const needsConfirmation = (limitations: string[]) => limitations.length === 1 && limitations[0] === unknownRestriction;

const modality = z.enum([...sports, "mobility"]);
const date = z.iso.date();
const version = z.string().length(64);
const minutes = z.number().positive();
const absence = z.strictObject({ modality: modality.optional(), from: date, until: date });
const limit = z.strictObject({
  modality, maxMinutes: minutes, days: z.array(z.enum(days)).min(1).optional(), from: date.optional(), until: date.optional(),
});
const reserved = z.strictObject({ modality, minutesPerWeek: minutes, what: z.string().nullable() });

export const limitSnapshot = z.strictObject({
  version, asOf: date, weeklyLimit: minutes.nullable(), allowsDoubles: z.boolean().nullable(),
  absences: z.array(absence), limits: z.array(limit), reserved: z.array(reserved),
  external: z.array(z.strictObject({ modality, minutesPerWeek: minutes.int().nullable() })).optional(),
  workouts: z.array(z.strictObject({ key: version, date, sport: z.string(), minutes: minutes.int().nullable(),
    timeBasis: z.enum(["estimated", "stated"]).optional(), slot: z.enum(["am", "pm"]).optional() })).optional(),
});
export type LimitSnapshot = z.infer<typeof limitSnapshot>;

const index = z.int().nonnegative().optional();
export const limitRequest = z.strictObject({
  version,
  change: z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("confirmNone") }),
    z.strictObject({ action: z.literal("weeklyLimit"), value: minutes.int().nullable() }),
    z.strictObject({ action: z.literal("allowsDoubles"), value: z.boolean().nullable() }),
    z.strictObject({ action: z.literal("external"), modality, value: minutes.int().nullable() }),
    z.strictObject({ action: z.literal("bookingTime"), key: version, value: minutes.int().max(1440).nullable() }),
    z.strictObject({ action: z.literal("absences"), index, value: absence.nullable() }),
    z.strictObject({ action: z.literal("limits"), index, value: limit.extend({ maxMinutes: minutes.int() }).nullable() }),
    z.strictObject({ action: z.literal("reserved"), index, value: reserved.extend({
      minutesPerWeek: minutes.int(), what: z.string().trim().min(1).refine(text => !text.includes("\0")).nullable(),
    }).nullable() }),
  ]),
});
export type LimitRequest = z.infer<typeof limitRequest>;
