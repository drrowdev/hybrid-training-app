import { z } from "zod/v4";
import { actions, evidence, journal, result, skippedWorkout } from "./training";

export const liveSnapshot = z.strictObject({
  scope: z.string().length(64), revision: z.string().length(64),
  athlete: evidence.extend({ live: z.literal(true) }),
  state: journal, version: z.uuid().nullable(), sync: z.boolean(), reviewing: z.boolean(), canConsult: z.boolean(),
});
export type Live = z.infer<typeof liveSnapshot>;

export const command = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("sync") }),
  z.strictObject({ kind: z.literal("trial") }),
  z.strictObject({ kind: z.literal("forecast") }),
  z.strictObject({ kind: z.literal("consult"), action: z.enum(actions), question: z.string().trim().min(1).max(1600),
    mode: z.enum(["manual", "answer", "automatic"]), available: journal.shape.available }),
  z.strictObject({ kind: z.literal("decide"), accept: z.boolean() }),
  z.strictObject({ kind: z.literal("remember"), index: z.number().int().nonnegative(), keep: z.boolean() }),
  z.strictObject({ kind: z.literal("preferences"), ...journal.pick({ available: true, reminders: true, delegated: true }).shape }),
  z.strictObject({ kind: z.literal("match"), sessionId: z.uuid(), ref: z.string().length(64).nullable() }),
  skippedWorkout.extend({ kind: z.literal("skip"), reason: skippedWorkout.shape.reason.nullable() }),
  z.strictObject({ kind: z.literal("feedback"), sessionId: z.uuid(), feedback: result.shape.feedback.min(1).nullable() }),
]);
export type Command = z.infer<typeof command>;
export const liveRequest = liveSnapshot.pick({ version: true, revision: true }).extend({ command });
