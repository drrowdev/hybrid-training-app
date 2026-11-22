/**
 * garmin_activities, garmin_daily_health and garmin_sync_state — the owner's Garmin Connect data
 * (ADR 0090, migration 0172). Only the server's service role writes them; the athlete can read and
 * erase their own rows. Summaries only: no GPS tracks, activity files, names or notes.
 */
import { sql } from "drizzle-orm";
import { bigint, date, index, integer, jsonb, pgTable, primaryKey, real, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";

export const GARMIN_SYNC_STATUSES = ["ok", "key_missing", "key_rejected", "rate_limited", "unavailable", "error"] as const;
export type GarminSyncStatus = (typeof GARMIN_SYNC_STATUSES)[number];

export const garminActivities = pgTable(
  "garmin_activities",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull(),
    /** Garmin's own identifier; a repeated pull updates the row it names. */
    garminActivityId: bigint("garmin_activity_id", { mode: "number" }).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    /** Garmin's activity type key, for example `running` or `lap_swimming`. */
    sport: text("sport").notNull(),
    durationS: integer("duration_s"),
    distanceM: real("distance_m"),
    /** Numbers and short keys only, at most 64 KB. */
    summary: jsonb("summary").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).default(sql`now()`).notNull(),
  },
  (t) => ({
    ownerActivityUnq: unique("garmin_activities_owner_activity_unq").on(t.userId, t.garminActivityId),
    userStartedIdx: index("garmin_activities_user_started_idx").on(t.userId, t.startedAt),
  }),
);

export const garminDailyHealth = pgTable(
  "garmin_daily_health",
  {
    userId: uuid("user_id").notNull(),
    day: date("day").notNull(),
    /** Sleep, resting heart rate, overnight HRV and stress as numbers, at most 16 KB. */
    summary: jsonb("summary").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).default(sql`now()`).notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.userId, t.day] }) }),
);

export const garminSyncState = pgTable("garmin_sync_state", {
  userId: uuid("user_id").primaryKey(),
  lastActivityAt: timestamp("last_activity_at", { withTimezone: true }),
  lastHealthDay: date("last_health_day"),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  lastStatus: text("last_status").$type<GarminSyncStatus>(),
});

export const garminActivityInsert = createInsertSchema(garminActivities);
export const garminActivitySelect = createSelectSchema(garminActivities);
export type GarminActivityRow = typeof garminActivities.$inferSelect;

export const garminDailyHealthInsert = createInsertSchema(garminDailyHealth);
export const garminDailyHealthSelect = createSelectSchema(garminDailyHealth);
export type GarminDailyHealthRow = typeof garminDailyHealth.$inferSelect;

export const garminSyncStateInsert = createInsertSchema(garminSyncState);
export const garminSyncStateSelect = createSelectSchema(garminSyncState);
export type GarminSyncStateRow = typeof garminSyncState.$inferSelect;
