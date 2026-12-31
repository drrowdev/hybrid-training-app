import { z } from "zod/v4";
import { evidence } from "../../../../coach/src/training";
import { EVENT_KINDS, EVENT_NAME_MAX, TRI_DISTANCES } from "./events";

const positive = z.number().positive();
export const goalFields = z.strictObject({
  type: z.enum(["event", "target", "block"]), name: z.string(), date: z.iso.date(), kind: z.enum(EVENT_KINDS),
  priority: z.enum(["A", "B", "C"]).optional(), from: z.iso.date().optional(), target: z.string().optional(),
  distanceKm: positive.optional(), expectedHours: positive.optional(), triDistance: z.enum(TRI_DISTANCES).optional(),
  swimM: positive.optional(), bikeKm: positive.optional(), runKm: positive.optional(),
});
export type GoalFields = z.infer<typeof goalFields>;

const id = z.string().min(1);
const version = z.string().length(64);
const goal = evidence.shape.goals.element;
const row = z.union([
  z.strictObject({ goal, source: z.literal("coach"), id, fields: goalFields }),
  z.strictObject({ goal, source: z.enum(["settings", "both", "note", "ambiguous"]) }),
]);
export type GoalRow = z.infer<typeof row>;
export const goalSnapshot = z.strictObject({ version, asOf: z.iso.date(), pending: z.boolean(), goals: z.array(row) });
export type GoalSnapshot = z.infer<typeof goalSnapshot>;

// Bounds apply to new input, never to existing text in an unrelated edit.
const text = z.string().trim().min(1).refine(value => !value.includes("\0"));
const input = goalFields.extend({ name: text.max(EVENT_NAME_MAX), target: text.optional() });
const patch = input.partial().extend({
  priority: input.shape.priority.nullable(), from: input.shape.from.nullable(), target: input.shape.target.nullable(),
  distanceKm: input.shape.distanceKm.nullable(), expectedHours: input.shape.expectedHours.nullable(),
  triDistance: input.shape.triDistance.nullable(), swimM: input.shape.swimM.nullable(),
  bikeKm: input.shape.bikeKm.nullable(), runKm: input.shape.runKm.nullable(),
}).refine(value => Object.keys(value).length > 0);
export const goalRequest = z.strictObject({
  version, discardPending: z.boolean().optional(),
  change: z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("create"), fields: input }),
    z.strictObject({ action: z.literal("edit"), id, patch }),
    z.strictObject({ action: z.literal("remove"), id }),
  ]),
});
export type GoalRequest = z.infer<typeof goalRequest>;
