import { describe, expect, it, vi } from "vitest";
import type { PlannedCardio } from "./watch-match";
import { MATCH_LOOKBACK_DAYS, runMatch, watchCompleteIdOf, watchSessionIdOf } from "./watch-match-run";
import { fakeMatchWriter, type MatchStep } from "./watch-match-fake";

const TODAY = "2026-12-02";
const NOW = new Date("2026-12-02T10:00:00Z");
const plan = (over: Partial<PlannedCardio> = {}): PlannedCardio => ({ id: "p1", title: "Easy ride", date: "2026-12-01", minutes: 60, kind: "bike", modality: "bike", movementId: "m-bike", partIndex: 0, ...over });
const ride = (id: number, startedAt: string, minutes: number) => ({ garmin_activity_id: id, started_at: startedAt, sport: "cycling", duration_s: minutes * 60, distance_m: 20_480, summary: { averageHR: 131, maxHR: 158 } });
const base = (activities: unknown[], extra: Record<string, unknown> = {}) => ({ exported_at: "2026-12-02T10:00:00Z", profile: { timezone: "UTC" }, garmin_activities: activities, ...extra });
const go = (fake: ReturnType<typeof fakeMatchWriter>) => runMatch({ writer: fake.writer, today: TODAY, now: NOW });

describe("marking a session of the coach's done by the watch activity that did it", () => {
  it("reads nothing of the athlete's when no planned session is waiting", async () => {
    const fake = fakeMatchWriter({ planned: [], base: base([ride(11, "2026-12-01T16:00:00Z", 64)]) });
    expect(await go(fake)).toEqual({ status: "none" });
    expect(fake.db.calls).toEqual(["planned"]);
  });

  it("makes the ride the activity was, with its figures, and marks the planned session done by it", async () => {
    const fake = fakeMatchWriter({ planned: [plan()], base: base([ride(11, "2026-12-01T16:00:00Z", 64.3)]) });
    expect(await go(fake)).toEqual({ status: "matched", linked: [{ plannedId: "p1", title: "Easy ride" }], failed: 0 });
    const id = watchSessionIdOf(11);
    expect(fake.db.sessions.get(id)).toMatchObject({ title: "Easy ride", performedAt: "2026-12-01T16:00:00.000Z", completed: true, durationMin: 64, entryId: watchCompleteIdOf(11) });
    expect([...fake.db.cardio.values()]).toEqual([expect.objectContaining({ sessionId: id, blockIndex: 1, movementId: "m-bike", modality: "bike", durationSec: 3858, distanceKm: 20.48, avgHrBpm: 131, maxHrBpm: 158 })]);
    expect(fake.db.rows.get("p1")!.sessionId).toBe(id);
  });

  it("does nothing the second time: the planned session is done and the activity is a session", async () => {
    const fake = fakeMatchWriter({ planned: [plan()], base: base([ride(11, "2026-12-01T16:00:00Z", 64)]) });
    await go(fake);
    expect(await go(fake)).toEqual({ status: "none" });
    expect(fake.sessionIds()).toHaveLength(1);
    expect(fake.db.cardio.size).toBe(1);
  });

  it.each<MatchStep>(["startSession", "addCardio", "complete", "setDuration", "link"])("is finished by the next pass when %s failed, and writes nothing twice", async (step) => {
    const fake = fakeMatchWriter({ planned: [plan()], base: base([ride(11, "2026-12-01T16:00:00Z", 64)]) });
    fake.fail(step);
    expect(await go(fake)).toEqual({ status: "matched", linked: [], failed: 1 });
    expect(fake.db.rows.get("p1")!.sessionId).toBeNull();
    // A session that could not be made has no cardio written to it.
    if (step === "startSession") expect(fake.db.cardio.size).toBe(0);
    expect(await go(fake)).toEqual({ status: "matched", linked: [{ plannedId: "p1", title: "Easy ride" }], failed: 0 });
    expect(fake.sessionIds()).toEqual([watchSessionIdOf(11)]);
    expect(fake.db.cardio.size).toBeLessThanOrEqual(1);
    expect(fake.db.sessions.get(watchSessionIdOf(11))).toMatchObject({ completed: true, durationMin: 64 });
  });

  it("marks done by a session the athlete logged in the app, and makes none", async () => {
    const logged = base([ride(11, "2026-12-01T16:00:00Z", 62)], {
      sessions: [{ id: "s1", performed_at: "2026-12-01T16:05:00Z", completed_at: "2026-12-01T17:00:00Z", deleted_at: null, duration_min: 60 }],
      cardio_logs: [{ session_id: "s1", modality: "bike", duration_sec: 3600 }],
    });
    const fake = fakeMatchWriter({ planned: [plan()], base: logged });
    expect(await go(fake)).toMatchObject({ status: "matched", linked: [{ plannedId: "p1" }] });
    expect(fake.db.rows.get("p1")!.sessionId).toBe("s1");
    expect(fake.db.calls).not.toContain("startSession");
  });

  it("does not make a session again that the athlete put in Trash, and does not match its activity again", async () => {
    const fake = fakeMatchWriter({ planned: [plan()], base: base([ride(11, "2026-12-01T16:00:00Z", 64)]) });
    fake.fail("link");
    await go(fake);
    fake.trash(watchSessionIdOf(11));
    expect(await go(fake)).toEqual({ status: "matched", linked: [], failed: 0 });
    expect(fake.sessionIds()).toEqual([watchSessionIdOf(11)]);
    expect(fake.db.rows.get("p1")!.sessionId).toBeNull();
  });

  it("leaves a session alone that the athlete put in Trash while the pass ran", async () => {
    const fake = fakeMatchWriter({ planned: [plan()], base: base([ride(11, "2026-12-01T16:00:00Z", 64)]) });
    fake.db.sessions.set(watchSessionIdOf(11), { title: "Easy ride", performedAt: "2026-12-01T16:00:00.000Z", deleted: true, completed: false, durationMin: null, entryId: null });
    const read = fake.writer.facts.bind(fake.writer);
    fake.writer.facts = async (from, now) => ({ ...(await read(from, now))!, rejected: new Set() });
    expect(await go(fake)).toEqual({ status: "matched", linked: [], failed: 0 });
    expect(fake.db.cardio.size).toBe(0);
    expect(fake.db.rows.get("p1")!.sessionId).toBeNull();
  });

  it("counts a step that threw as failed, and goes on", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const fake = fakeMatchWriter({ planned: [plan()], base: base([ride(11, "2026-12-01T16:00:00Z", 64)]) });
      fake.writer.addCardio = async () => { throw new Error("network"); };
      expect(await go(fake)).toEqual({ status: "matched", linked: [], failed: 1 });
      expect(fake.db.rows.get("p1")!.sessionId).toBeNull();
      expect(quiet).toHaveBeenCalledTimes(1);
    } finally {
      quiet.mockRestore();
    }
  });

  it("goes on with the other planned sessions when one fails", async () => {
    const fake = fakeMatchWriter({
      planned: [plan({ id: "a", date: "2026-11-30" }), plan({ id: "b", date: "2026-12-01" })],
      base: base([ride(1, "2026-11-30T07:00:00Z", 60), ride(2, "2026-12-01T07:00:00Z", 60)]),
    });
    fake.fail("addCardio");
    expect(await go(fake)).toEqual({ status: "matched", linked: [{ plannedId: "b", title: "Easy ride" }], failed: 1 });
    expect(await go(fake)).toMatchObject({ linked: [{ plannedId: "a" }], failed: 0 });
  });

  it("leaves a planned session the athlete skipped meanwhile as it is", async () => {
    const fake = fakeMatchWriter({ planned: [plan()], base: base([ride(11, "2026-12-01T16:00:00Z", 64)]) });
    const planned = fake.writer.planned.bind(fake.writer);
    fake.writer.planned = async (from, to) => { const rows = await planned(from, to); fake.skip("p1"); return rows; };
    expect(await go(fake)).toEqual({ status: "matched", linked: [], failed: 0 });
    expect(fake.db.rows.get("p1")!.sessionId).toBeNull();
  });

  it("only looks as far back as the lookback, up to today", async () => {
    const old = plan({ id: "old", date: "2026-11-10" });
    const future = plan({ id: "future", date: "2026-12-03" });
    const fake = fakeMatchWriter({ planned: [old, future], base: base([ride(1, "2026-11-10T07:00:00Z", 60), ride(2, "2026-12-03T07:00:00Z", 60)]) });
    expect(await go(fake)).toEqual({ status: "none" });
    expect(MATCH_LOOKBACK_DAYS).toBeGreaterThan(0);
  });

  it("reads a watch sport the athlete has said what it is", async () => {
    const raw = base([{ ...ride(11, "2026-12-01T16:00:00Z", 60), sport: "indoor_cardio" }]);
    const without = fakeMatchWriter({ planned: [plan()], base: raw });
    expect(await go(without)).toEqual({ status: "matched", linked: [], failed: 0 });
    const withRule = fakeMatchWriter({ planned: [plan()], base: raw });
    expect(await runMatch({ writer: withRule.writer, today: TODAY, now: NOW, rules: async () => [{ sport: "indoor_cardio", otherwise: "bike", classes: [] }] })).toMatchObject({ status: "matched", linked: [{ plannedId: "p1" }] });
  });

  it("says it failed when the plan or the athlete's records could not be read", async () => {
    const unread = (step: MatchStep) => { const fake = fakeMatchWriter({ planned: [plan()], base: base([]) }); fake.fail(step); return go(fake); };
    expect(await unread("planned")).toEqual({ status: "failed" });
    expect(await unread("facts")).toEqual({ status: "failed" });
  });
});
