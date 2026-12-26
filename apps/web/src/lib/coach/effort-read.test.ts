import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { askedEfforts } from "./effort-read";
import { fakeClient } from "./fake-client";
import { replyStore } from "./reply-store";

const USER = "user-a";
const TODAY = "2026-12-10";
const activity = (over: Record<string, unknown> = {}) => ({ user_id: USER, garmin_activity_id: 20_111_222_333, started_at: "2026-12-09T07:00:00Z", sport: "running", duration_s: 2880, summary: {}, ...over });
const setup = (tables: Record<string, Record<string, unknown>[]> = {}) => {
  const fake = fakeClient({ garmin_activities: [activity()], sessions: [], cardio_logs: [], set_logs: [], planned_sessions: [], ...tables });
  return { ...fake, own: fake.client as SupabaseClient, replies: replyStore(fake.client, fake.client, USER) };
};
const read = (s: ReturnType<typeof setup>, limit?: number) => askedEfforts(s.own, USER, TODAY, "UTC", undefined, s.replies, limit);

describe("what the athlete can rate now", () => {
  it("is their own runs and rides of the last days, read with their own client", async () => {
    const s = setup({ garmin_activities: [activity(), activity({ user_id: "user-b", garmin_activity_id: 5 }), activity({ garmin_activity_id: 6, started_at: "2026-11-01T07:00:00Z" })] });
    expect(await read(s)).toEqual([{ activityId: "20111222333", date: "2026-12-09", modality: "run", minutes: 48, startedAt: "2026-12-09T07:00:00Z" }]);
  });

  it("leaves out what they rated or put aside, and not what another athlete did", async () => {
    const s = setup();
    // The fake stamps a row with a day of its own; a rating is made after the activity it is of.
    const later = () => s.tables["coach_memory"]!.forEach((row) => { row["recorded_at"] = "2026-12-09T20:00:00.000Z"; });
    await replyStore(s.client, s.client, "user-b").keepEffort({ activityId: "20111222333", rpe: 5, date: "2026-12-09", modality: "run", minutes: 48 });
    later();
    expect(await read(s)).toHaveLength(1);
    await s.replies.keepEffort({ activityId: "20111222333", rpe: null, date: "2026-12-09", modality: "run", minutes: 48 });
    later();
    expect(await read(s)).toEqual([]);
  });

  it("leaves out a run the athlete has a session with an effort of its own for, and takes the sets of the session into account", async () => {
    const session = { id: "s1", user_id: USER, performed_at: "2026-12-09T07:10:00Z", completed_at: "2026-12-09T08:00:00Z", deleted_at: null, duration_min: 48, session_rpe: 6 };
    expect(await read(setup({ sessions: [session] }))).toEqual([]);
    expect(await read(setup({ sessions: [{ ...session, session_rpe: null }] }))).toHaveLength(1);
    expect(await read(setup({ sessions: [{ ...session, user_id: "user-b" }] }))).toHaveLength(1);
    const byHand = { ...session, performed_at: "2026-12-09T20:00:00Z" };
    const cardio = [{ session_id: "s1", modality: "run", duration_sec: 2700 }];
    expect(await read(setup({ sessions: [byHand], cardio_logs: cardio }))).toEqual([]);
    expect(await read(setup({ sessions: [byHand], cardio_logs: cardio, set_logs: [{ session_id: "s1" }] }))).toHaveLength(1);
  });

  it("is as many as asked for, newest first", async () => {
    const rows = [1, 2, 3, 4, 5].map((day) => activity({ garmin_activity_id: day, started_at: `2026-12-0${day + 3}T07:00:00Z` }));
    const s = setup({ garmin_activities: rows });
    expect((await read(s))!.map((ask) => ask.date)).toEqual(["2026-12-08", "2026-12-07", "2026-12-06"]);
    expect(await read(s, Infinity)).toHaveLength(5);
    expect(await read(s, 1)).toHaveLength(1);
  });

  it.each([true, false])("DC-K4: the app rating belongs only to its own run (morning app log: %s)", async (morning) => {
    const start = morning ? "07:00" : "18:00";
    const watch = morning ? "18:00" : "07:00";
    const at = `2026-12-09T${start}:00Z`;
    const confirmed = "2026-12-09T12:00:00Z";
    const s = setup({
      sessions: [{ id: "s1", user_id: USER, performed_at: at, completed_at: at, deleted_at: null, duration_min: 48, session_rpe: 6 }],
      cardio_logs: [{ session_id: "s1", modality: "run", duration_sec: 2880 }],
      garmin_activities: [activity({ started_at: `2026-12-09T${watch}:00Z` })],
      planned_sessions: [{ user_id: USER, created_at: confirmed, skipped_at: null, completed_session_id: morning ? null : "s1",
        prescription: { meta: { coachSession: { modality: "run", matchAfter: confirmed } } } }],
    });
    expect(await read(s)).toMatchObject([{ startedAt: `2026-12-09T${watch}:00Z` }]);
    s.tables.planned_sessions![0]!.skipped_at = "2026-12-09T13:00:00Z";
    expect(await read(s)).toEqual([]);
  });

  it("is nothing when any of it cannot be read, and not a part of it", async () => {
    const reads = { sessions: [{ id: "s1", user_id: USER, performed_at: "2026-12-09T07:10:00Z", completed_at: "2026-12-09T08:00:00Z", deleted_at: null }] };
    for (const table of ["garmin_activities", "sessions", "cardio_logs", "set_logs", "planned_sessions", "coach_memory"]) {
      const s = setup(reads);
      s.failing.add(table);
      expect(await read(s), table).toBeNull();
    }
    const s = setup();
    expect(await askedEfforts(s.own, USER, TODAY, "UTC", undefined, { effortMarks: async () => { throw new Error("down"); } })).toBeNull();
  });
});
