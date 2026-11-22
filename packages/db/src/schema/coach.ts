/**
 * coach_memory + coach_proposals — storage for the AI coach (ADR 0088, migration 0171).
 *
 * coach_memory is an append-only ledger: what the athlete said, what the app recorded and what the
 * coach proposed. coach_proposals records each proposal once by digest so an approval is bound to
 * exactly one of them. Nothing reads or writes either table yet.
 */
import { sql } from "drizzle-orm";
import { boolean, date, index, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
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
