/**
 * coach_memory + coach_proposals — storage for the AI coach (ADR 0088, migration 0171).
 *
 * coach_memory is an append-only ledger: what the athlete said, what the app recorded and what the
 * coach proposed. coach_proposals records each proposal once by digest so an approval is bound to
 * exactly one of them. Nothing reads or writes either table yet.
 */
import { sql } from "drizzle-orm";
import { boolean, date, index, jsonb, numeric, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";

export const COACH_MEMORY_KINDS = ["statement", "observation", "hypothesis", "proposal", "decision", "action"] as const;
export type CoachMemoryKind = (typeof COACH_MEMORY_KINDS)[number];

export const COACH_MEMORY_SOURCES = ["athlete", "app", "coach"] as const;
export type CoachMemorySource = (typeof COACH_MEMORY_SOURCES)[number];

/** The one legitimate author of each kind; the database enforces the same table. */
export const COACH_KIND_SOURCE: Readonly<Record<CoachMemoryKind, CoachMemorySource>> = {
  statement: "athlete",
  decision: "athlete",
  observation: "app",
  action: "app",
  hypothesis: "coach",
  proposal: "coach",
};

export const COACH_PROPOSAL_STATUSES = ["pending", "approved", "rejected", "stale", "superseded"] as const;
export type CoachProposalStatus = (typeof COACH_PROPOSAL_STATUSES)[number];

export const coachMemory = pgTable(
  "coach_memory",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull(),
    kind: text("kind").$type<CoachMemoryKind>().notNull(),
    /** What the entry is about, e.g. a pool-availability or authority topic. */
    topic: text("topic").notNull(),
    source: text("source").$type<CoachMemorySource>().notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).default(sql`now()`).notNull(),
    validFrom: date("valid_from"),
    validUntil: date("valid_until"),
    /** True when the entry holds until the athlete corrects it; never set with a validUntil. */
    standing: boolean("standing").notNull().default(false),
    /** The earlier entry, on the same topic, that this one corrects. */
    supersedes: uuid("supersedes"),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  },
  (t) => ({
    ownerIdTopicUnq: unique("coach_memory_owner_id_topic_unq").on(t.userId, t.id, t.topic),
    userTopicIdx: index("coach_memory_user_topic_idx").on(t.userId, t.topic, t.recordedAt),
  }),
);

export const coachProposals = pgTable(
  "coach_proposals",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull(),
    /** SHA-256 hex of the basis and items; an approval names exactly this. */
    digest: text("digest").notNull(),
    /** The version of everything the proposal was derived from. */
    basis: text("basis").notNull(),
    status: text("status").$type<CoachProposalStatus>().notNull().default("pending"),
    items: jsonb("items").$type<unknown[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`now()`).notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => ({
    digestUnq: unique("coach_proposals_digest_unq").on(t.userId, t.digest),
    userCreatedIdx: index("coach_proposals_user_created_idx").on(t.userId, t.createdAt),
  }),
);

export const coachMemoryInsert = createInsertSchema(coachMemory);
export const coachMemorySelect = createSelectSchema(coachMemory);
export type CoachMemoryRow = typeof coachMemory.$inferSelect;

export const coachProposalInsert = createInsertSchema(coachProposals);
export const coachProposalSelect = createSelectSchema(coachProposals);
export type CoachProposalRow = typeof coachProposals.$inferSelect;

/**
 * coach_state and coach_runs — the coach's working state and its runs (ADR 0096, migration 0175). Only the server's service role writes them; the athlete can read and erase their own
 * rows. `intake` is what the athlete has told the coach, `roadmap` the accepted roadmap it carries forward each week, and `shared` the one choice to share their training data with the
 * coach's model provider. A run's `error` is a short code that names the failure, never what was sent or answered.
 */
export const COACH_RUN_KINDS = ["week_note"] as const;
export type CoachRunKind = (typeof COACH_RUN_KINDS)[number];
export const COACH_RUN_STATUSES = ["running", "done", "failed"] as const;
export type CoachRunStatus = (typeof COACH_RUN_STATUSES)[number];

export const coachState = pgTable("coach_state", {
  userId: uuid("user_id").primaryKey(),
  intake: jsonb("intake").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  roadmap: jsonb("roadmap").$type<Record<string, unknown> | null>(),
  revisionArchive: jsonb("revision_archive").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
  shared: boolean("shared").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).default(sql`now()`).notNull(),
});

export const headCoachJournals = pgTable("head_coach_journals", {
  userId: uuid("user_id").primaryKey().references(() => coachState.userId, { onDelete: "cascade" }),
  version: uuid("version").notNull().defaultRandom(),
  definition: jsonb("definition").$type<Record<string, unknown>>().notNull(),
});

export const coachReviews = pgTable("coach_reviews", {
  userId: uuid("user_id").primaryKey().references(() => coachState.userId, { onDelete: "cascade" }),
  id: uuid("id").notNull().unique().defaultRandom(),
  status: text("status").$type<"queued" | "running" | "paused" | "failed">().notNull(),
  checkpoint: jsonb("checkpoint").$type<Record<string, unknown>>(),
  outcome: jsonb("outcome").$type<Record<string, unknown>>(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).default(sql`now()`).notNull(),
});

export const coachRuns = pgTable(
  "coach_runs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull(),
    kind: text("kind").$type<CoachRunKind>().notNull(),
    /** The athlete's own calendar day the run is as of. */
    forDay: date("for_day").notNull(),
    status: text("status").$type<CoachRunStatus>().notNull().default("running"),
    output: jsonb("output").$type<Record<string, unknown> | null>(),
    costUsd: numeric("cost_usd", { precision: 8, scale: 4 }).notNull().default("0"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`now()`).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => ({
    userCreatedIdx: index("coach_runs_user_created_idx").on(t.userId, t.createdAt),
  }),
);

export const coachStateInsert = createInsertSchema(coachState);
export const coachStateSelect = createSelectSchema(coachState);
export type CoachStateRow = typeof coachState.$inferSelect;

export const coachRunInsert = createInsertSchema(coachRuns);
export const coachRunSelect = createSelectSchema(coachRuns);
export type CoachRunRow = typeof coachRuns.$inferSelect;