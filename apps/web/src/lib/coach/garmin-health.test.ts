import { describe, expect, it } from "vitest";
import { fakeClient } from "./fake-client";
import { garminLine, garminNotice, readGarminHealth, syncTry, watchRecordEnds, type GarminHealth } from "./garmin-health";

const day = (ymd: string) => `D${ymd.slice(5)}`;
const TODAY = "2026-12-05";
const health = (over: Partial<GarminHealth> = {}): GarminHealth => ({ status: "unavailable", savedOn: "2026-12-03", ...over });

describe("what the athlete is told when Garmin has not synced", () => {
  it("is that it has not synced since the day the watch was last stored, and why, for each way the sync fails", () => {
    expect(garminNotice(health(), TODAY, day)).toBe("Garmin hasn't synced since D12-03. Garmin couldn't be reached.");
    expect(garminNotice(health({ status: "key_rejected" }), TODAY, day)).toBe("Garmin hasn't synced since D12-03. Garmin rejected the key.");
    expect(garminNotice(health({ status: "key_missing" }), TODAY, day)).toBe("Garmin hasn't synced since D12-03. No Garmin key is set.");
    expect(garminNotice(health({ status: "rate_limited" }), TODAY, day)).toBe("Garmin hasn't synced since D12-03. Garmin is limiting requests.");
    expect(garminNotice(health({ status: "error" }), TODAY, day)).toBe("Garmin hasn't synced since D12-03. Garmin sent a reply the app couldn't read.");
  });

  it("is nothing when the last sync went through, or when there has been none", () => {
    expect(garminNotice(health({ status: "ok" }), TODAY, day)).toBeNull();
    expect(garminNotice(health({ status: null }), TODAY, day)).toBeNull();
  });

  it("is nothing when the watch was last stored today or later, however the last run ended, and is said from the day before", () => {
    expect(garminNotice(health({ savedOn: TODAY }), TODAY, day)).toBeNull();
    expect(garminNotice(health({ savedOn: "2026-12-06" }), TODAY, day)).toBeNull();
    expect(garminNotice(health({ savedOn: "2026-12-04" }), TODAY, day)).toBe("Garmin hasn't synced since D12-04. Garmin couldn't be reached.");
  });

  it("does not name a day when the watch has never been stored", () => {
    expect(garminNotice(health({ savedOn: null }), TODAY, day)).toBe("Garmin hasn't synced. Garmin couldn't be reached.");
  });

  it("says when it last tried, on the athlete's own day and clock, before why it failed, and says nothing of a try it cannot place", () => {
    const time = (iso: string) => iso.slice(11, 16);
    const tried = { triedAt: "2026-12-05T07:36:00Z", triedOn: "2026-12-05" };
    expect(garminNotice(health(tried), TODAY, day, time)).toBe("Garmin hasn't synced since D12-03. Last tried D12-05, 07:36: Garmin couldn't be reached.");
    expect(garminNotice(health({ ...tried, status: "rate_limited", savedOn: null }), TODAY, day, time)).toBe("Garmin hasn't synced. Last tried D12-05, 07:36: Garmin is limiting requests.");
    expect(garminNotice(health(tried), TODAY, day)).toBe("Garmin hasn't synced since D12-03. Garmin couldn't be reached.");
    expect(garminNotice(health(), TODAY, day, time)).toBe("Garmin hasn't synced since D12-03. Garmin couldn't be reached.");
    expect(garminNotice(health({ ...tried, status: "ok" }), TODAY, day, time)).toBeNull();
  });
});

describe("the line Today shows of the sync", () => {
  const time = (iso: string) => iso.slice(11, 16);
  const labels = { day, time };
  const ran = { triedAt: "2026-12-05T13:04:00Z", triedOn: "2026-12-05" };

  it("is the time of the last sync when it went through today, and its day when it went through earlier", () => {
    expect(garminLine(health({ status: "ok", ...ran }), TODAY, labels)).toEqual({ text: "Garmin synced 13:04", tone: "ok" });
    expect(garminLine(health({ status: "ok", triedAt: "2026-12-04T22:10:00Z", triedOn: "2026-12-04" }), TODAY, labels)).toEqual({ text: "Garmin synced D12-04", tone: "ok" });
  });

  it("is that Garmin has not synced since the day the watch was last stored when the last run failed, for each way it fails, and does not say why", () => {
    for (const status of ["unavailable", "key_rejected", "key_missing", "rate_limited", "error"] as const) {
      expect(garminLine(health({ status, ...ran }), TODAY, labels), status).toEqual({ text: "Garmin hasn't synced since D12-03", tone: "warn" });
    }
    expect(garminLine(health({ savedOn: "2026-12-04" }), TODAY, labels)).toEqual({ text: "Garmin hasn't synced since D12-04", tone: "warn" });
  });

  it("does not name a day when the watch has never been stored", () => {
    expect(garminLine(health({ savedOn: null }), TODAY, labels)).toEqual({ text: "Garmin hasn't synced", tone: "warn" });
  });

  it("is nothing when there is no sync state, or the last run is not known", () => {
    expect(garminLine(null, TODAY, labels)).toBeNull();
    expect(garminLine(health({ status: null }), TODAY, labels)).toBeNull();
  });

  it("is nothing for a failed run when the watch was already stored today or later, as the Coach page says nothing then", () => {
    expect(garminLine(health({ savedOn: TODAY }), TODAY, labels)).toBeNull();
    expect(garminLine(health({ savedOn: "2026-12-06" }), TODAY, labels)).toBeNull();
    expect(garminLine(health({ savedOn: "2026-12-04" }), TODAY, labels)).not.toBeNull();
    expect(garminNotice(health({ savedOn: TODAY }), TODAY, day)).toBeNull();
  });

  it("is nothing for a sync that went through when when it ran is not known", () => {
    expect(garminLine(health({ status: "ok" }), TODAY, labels)).toBeNull();
    expect(garminLine(health({ status: "ok", triedAt: ran.triedAt }), TODAY, labels)).toBeNull();
    expect(garminLine(health({ status: "ok", triedOn: ran.triedOn }), TODAY, labels)).toBeNull();
  });

  it("takes today as the athlete's own day: a run that was late in the evening in UTC is today's, with its time, where they live", async () => {
    const { client } = fakeClient({ garmin_sync_state: [{ user_id: "u", last_status: "ok", last_run_at: "2026-12-10T22:30:00Z" }], garmin_activities: [] });
    const helsinki = await readGarminHealth(client, "u", "Europe/Helsinki");
    expect(garminLine(helsinki, "2026-12-11", { day, time: () => "00:30" })).toEqual({ text: "Garmin synced 00:30", tone: "ok" });
    const utc = await readGarminHealth(client, "u", "UTC");
    expect(garminLine(utc, "2026-12-11", { day, time: () => "22:30" })).toEqual({ text: "Garmin synced D12-10", tone: "ok" });
  });
});

describe("a try at Garmin, as the coach is told it", () => {
  const at = new Date("2026-12-10T07:36:20Z");

  it("is the day and the time on the athlete's own clock, and why it failed", () => {
    expect(syncTry(at, "unavailable", "UTC")).toEqual({ on: "2026-12-10", time: "07:36", why: "Garmin couldn't be reached." });
    expect(syncTry(at, "unavailable", "Europe/Helsinki")).toEqual({ on: "2026-12-10", time: "09:36", why: "Garmin couldn't be reached." });
    expect(syncTry(new Date("2026-12-10T22:05:00Z"), "key_rejected", "Europe/Helsinki")).toEqual({ on: "2026-12-11", time: "00:05", why: "Garmin rejected the key." });
  });

  it("gives no reason for a code it does not know, and the clock in UTC for a zone it cannot read", () => {
    expect(syncTry(at, "surprise", "UTC")).toEqual({ on: "2026-12-10", time: "07:36" });
    expect(syncTry(at, "unavailable", "Not/AZone")).toEqual({ on: "2026-12-10", time: "07:36", why: "Garmin couldn't be reached." });
  });
});

describe("the day the watch's record ends", () => {
  const activity = (fetchedAt: unknown) => ({ garmin_activity_id: 1, fetched_at: fetchedAt });

  it("is the day the newest activity was last stored, in the athlete's time zone", () => {
    const raw = { garmin_activities: [activity("2026-12-02T10:00:00Z"), activity("2026-12-03T22:30:00Z"), activity("2026-12-01T09:00:00Z")] };
    expect(watchRecordEnds(raw, "UTC")).toBe("2026-12-03");
    expect(watchRecordEnds(raw, "Europe/Helsinki")).toBe("2026-12-04");
    expect(watchRecordEnds(raw, "Not/AZone")).toBe("2026-12-03");
  });

  it("is nothing when nothing was stored, or when no activity has a time stored", () => {
    expect(watchRecordEnds({}, "UTC")).toBeNull();
    expect(watchRecordEnds({ garmin_activities: [] }, "UTC")).toBeNull();
    expect(watchRecordEnds({ garmin_activities: "none" }, "UTC")).toBeNull();
    expect(watchRecordEnds({ garmin_activities: [activity(undefined), activity(null), activity("sometime"), activity(7), null, "x"] }, "UTC")).toBeNull();
  });

  it("goes by the activities that have a time stored, whatever the others hold", () => {
    expect(watchRecordEnds({ garmin_activities: [activity("sometime"), activity("2026-12-02T10:00:00Z"), activity(null)] }, "UTC")).toBe("2026-12-02");
  });
});

describe("reading how the sync stands", () => {
  const USER = "user-1";
  const given = (state: Record<string, unknown>[], activities: Record<string, unknown>[]) => fakeClient({ garmin_sync_state: state, garmin_activities: activities });

  it("is the last status, when it last ran, and the day, in the athlete's own time zone, of the newest activity stored", async () => {
    const { client } = given(
      [{ user_id: USER, last_status: "unavailable", last_run_at: "2026-12-05T22:22:07Z" }, { user_id: "other", last_status: "ok" }],
      [
        { user_id: USER, garmin_activity_id: 1, fetched_at: "2026-12-02T10:00:00Z" },
        { user_id: USER, garmin_activity_id: 2, fetched_at: "2026-12-03T22:30:00Z" },
        { user_id: "other", garmin_activity_id: 3, fetched_at: "2026-12-05T10:00:00Z" },
      ],
    );
    expect(await readGarminHealth(client, USER, "UTC")).toEqual({ status: "unavailable", savedOn: "2026-12-03", triedAt: "2026-12-05T22:22:07Z", triedOn: "2026-12-05" });
    expect(await readGarminHealth(client, USER, "Europe/Helsinki")).toEqual({ status: "unavailable", savedOn: "2026-12-04", triedAt: "2026-12-05T22:22:07Z", triedOn: "2026-12-06" });
  });

  it("has no day when nothing is stored, and no status it does not know", async () => {
    expect(await readGarminHealth(given([{ user_id: USER, last_status: "ok" }], []).client, USER, "UTC")).toEqual({ status: "ok", savedOn: null });
    expect(await readGarminHealth(given([{ user_id: USER, last_status: "surprise" }], []).client, USER, "UTC")).toEqual({ status: null, savedOn: null });
    expect(await readGarminHealth(given([{ user_id: USER, last_status: null }], []).client, USER, "UTC")).toEqual({ status: null, savedOn: null });
  });

  it("is nothing for an athlete with no sync state, and when the state cannot be read", async () => {
    expect(await readGarminHealth(given([{ user_id: "other", last_status: "ok" }], []).client, USER, "UTC")).toBeNull();
    const broken = given([{ user_id: USER, last_status: "unavailable" }], []);
    broken.failing.add("garmin_sync_state");
    expect(await readGarminHealth(broken.client, USER, "UTC")).toBeNull();
  });

  it("is the status with no day when the activities cannot be read", async () => {
    const broken = given([{ user_id: USER, last_status: "unavailable" }], [{ user_id: USER, fetched_at: "2026-12-03T10:00:00Z" }]);
    broken.failing.add("garmin_activities");
    expect(await readGarminHealth(broken.client, USER, "UTC")).toEqual({ status: "unavailable", savedOn: null });
  });
});
