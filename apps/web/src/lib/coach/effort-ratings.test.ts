import { describe, expect, it } from "vitest";
import { EFFORT_DIFFERENCE, EFFORT_MIN_SESSIONS, EFFORT_RATINGS_PROMPT, effortRatingsOf } from "./effort-ratings";
import type { WatchRule } from "./garmin-modality";
import type { StoredEffort } from "./reply-store";

// Exported on Monday 25 January 2027: the complete weeks are 2 November to 24 January, and the latest four begin on 28 December.
const raw = (activities: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ exported_at: "2027-01-25T10:00:00Z", profile: { timezone: "UTC" }, garmin_activities: activities, ...extra });
const watched = (id: number, date: string, tens: unknown, over: Record<string, unknown> = {}) => ({ garmin_activity_id: id, started_at: `${date}T07:00:00Z`, sport: "running", duration_s: 3000, summary: { directWorkoutRpe: tens }, ...over });
const tapped = (id: number, date: string, rpe: number | null, over: Partial<StoredEffort> = {}): StoredEffort => ({ activityId: String(id), rpe, date, modality: "run", minutes: 50, recordedAt: `${date}T20:00:00.000Z`, ...over });

describe("the efforts the athlete rated, as the coach reads them", () => {
  it("keeps a reclassified race out of the original sport's effort history even without watch RPE", () => {
    const mark = tapped(1, "2027-01-05", 9);
    expect(effortRatingsOf(raw([]), [mark], [{ activityId: "1", sport: "running", classes: [], otherwise: "hyrox" }])).toBeNull();
    expect(effortRatingsOf(raw([]), [mark], [{ activityId: "2", sport: "running", classes: [], otherwise: "hyrox" }])?.sessions[0]?.modality).toBe("run");
  });
  it("draws on the watch alone: its rating in tens as out of 10, each with its date, sport, minutes and where it came from", () => {
    const ratings = effortRatingsOf(raw([watched(1, "2027-01-05", 50), watched(2, "2027-01-12", 70, { sport: "cycling", duration_s: 5400 })]), []);
    expect(ratings!.sessions).toEqual([
      { date: "2027-01-05", modality: "run", minutes: 50, rpe: 5, source: "watch" },
      { date: "2027-01-12", modality: "bike", minutes: 90, rpe: 7, source: "watch" },
    ]);
  });

  it("draws on the athlete's taps alone, and a run or ride put aside is no rating", () => {
    const ratings = effortRatingsOf(raw([]), [tapped(1, "2027-01-05", 6), tapped(2, "2027-01-07", null), tapped(3, "2027-01-12", 8, { modality: "bike", minutes: 95 })]);
    expect(ratings!.sessions).toEqual([
      { date: "2027-01-05", modality: "run", minutes: 50, rpe: 6, source: "tapped" },
      { date: "2027-01-12", modality: "bike", minutes: 95, rpe: 8, source: "tapped" },
    ]);
    expect(effortRatingsOf(raw([]), [tapped(2, "2027-01-07", null)])).toBeNull();
  });

  it("draws on both when they are of different sessions, each with its own source, and the medians are over both", () => {
    const ratings = effortRatingsOf(raw([watched(1, "2027-01-05", 50), watched(2, "2027-01-19", 90)]), [tapped(3, "2027-01-07", 6), tapped(4, "2027-01-14", 8)]);
    expect(ratings!.sessions.map((session) => [session.date, session.rpe, session.source])).toEqual([["2027-01-05", 5, "watch"], ["2027-01-07", 6, "tapped"], ["2027-01-14", 8, "tapped"], ["2027-01-19", 9, "watch"]]);
    expect(ratings!.byModality).toEqual([{ modality: "run", recent: { sessions: 4, median: 7 }, before: { sessions: 0, median: null } }]);
  });

  it("counts a session once when it has both, and takes the watch's: whatever the tap said, and whichever is newer", () => {
    const ratings = effortRatingsOf(raw([watched(1, "2027-01-05", 50)]), [tapped(1, "2027-01-05", 9, { recordedAt: "2027-01-06T10:00:00.000Z" })]);
    expect(ratings!.sessions).toEqual([{ date: "2027-01-05", modality: "run", minutes: 50, rpe: 5, source: "watch" }]);
    expect(ratings!.byModality[0]!.recent).toEqual({ sessions: 1, median: 5 });
  });

  it("counts a session once when it was tapped twice, and takes the newer tap", () => {
    const ratings = effortRatingsOf(raw([]), [tapped(1, "2027-01-05", 4, { recordedAt: "2027-01-05T20:00:00.000Z" }), tapped(1, "2027-01-05", 7, { recordedAt: "2027-01-06T08:00:00.000Z" })]);
    expect(ratings!.sessions.map((session) => session.rpe)).toEqual([7]);
  });

  it("ignores a watch rating that is not a whole ten from 0 to 100, and reads only that figure from the watch: not its feel", () => {
    const rated = (tens: unknown) => effortRatingsOf(raw([watched(1, "2027-01-05", tens)]), []);
    for (const bad of [55, 5, 105, 110, -10, 7.5, "50", null]) expect(rated(bad), String(bad)).toBeNull();
    expect(rated(100)!.sessions[0]!.rpe).toBe(10);
    expect(rated(0)!.sessions[0]!.rpe).toBe(0);
    expect(effortRatingsOf(raw([{ ...watched(1, "2027-01-05", undefined), summary: { directWorkoutFeel: 50 } }]), [])).toBeNull();
    // A watch figure that is not a rating leaves the tap as it was.
    expect(effortRatingsOf(raw([watched(1, "2027-01-05", 55)]), [tapped(1, "2027-01-05", 6)])!.sessions).toEqual([{ date: "2027-01-05", modality: "run", minutes: 50, rpe: 6, source: "tapped" }]);
  });

  it("is of the complete weeks and no others: each at its own edge, for both sources", () => {
    const days = ["2026-11-01", "2026-11-02", "2027-01-24", "2027-01-25"];
    const watch = effortRatingsOf(raw(days.map((date, index) => watched(index + 1, date, 50))), []);
    expect(watch!.sessions.map((session) => session.date)).toEqual(["2026-11-02", "2027-01-24"]);
    const taps = effortRatingsOf(raw([]), days.map((date, index) => tapped(index + 1, date, 5)));
    expect(taps!.sessions.map((session) => session.date)).toEqual(["2026-11-02", "2027-01-24"]);
  });

  it("is of runs and rides only, as the athlete's watch rules take them, and the day is the one where they live", () => {
    const rules: WatchRule[] = [{ sport: "running", classes: [{ name: "Class", weekday: "Wed", from: "18:00", to: "20:00" }], otherwise: "run" }];
    // 6 January 2027 is a Wednesday.
    const rows = [watched(1, "2027-01-06", 50, { started_at: "2027-01-06T18:30:00Z" }), watched(2, "2027-01-07", 50, { sport: "lap_swimming" }), watched(3, "2027-01-08", 50, { sport: "strength_training" }), watched(4, "2027-01-09", 50)];
    expect(effortRatingsOf(raw(rows), [], rules)!.sessions.map((session) => session.date)).toEqual(["2027-01-09"]);
    expect(effortRatingsOf(raw(rows), [])!.sessions.map((session) => session.date)).toEqual(["2027-01-06", "2027-01-09"]);
    const late = [watched(1, "2027-01-24", 50, { started_at: "2027-01-24T22:30:00Z" })];
    expect(effortRatingsOf(raw(late), [])!.sessions[0]!.date).toBe("2027-01-24");
    expect(effortRatingsOf({ ...raw(late), profile: { timezone: "Europe/Helsinki" } }, [])).toBeNull();
  });

  it("is the median of the latest four weeks against the weeks before, for each modality apart: a modality is never read against another", () => {
    const rows = [
      watched(1, "2026-11-10", 50), watched(2, "2026-11-20", 50), watched(3, "2026-12-05", 60), watched(4, "2026-12-20", 60),
      watched(5, "2026-12-27", 70), watched(6, "2026-12-28", 80), watched(7, "2027-01-10", 80), watched(8, "2027-01-20", 90),
      watched(9, "2026-12-01", 30, { sport: "cycling" }), watched(10, "2027-01-02", 40, { sport: "cycling" }),
    ];
    expect(effortRatingsOf(raw(rows), [])!.byModality).toEqual([
      { modality: "run", recent: { sessions: 3, median: 8 }, before: { sessions: 5, median: 6 } },
      { modality: "bike", recent: { sessions: 1, median: 4 }, before: { sessions: 1, median: 3 } },
    ]);
  });

  it("tells a window with no sessions as none, and not as a flat line", () => {
    const only = effortRatingsOf(raw([watched(1, "2027-01-10", 80)]), []);
    expect(only!.byModality).toEqual([{ modality: "run", recent: { sessions: 1, median: 8 }, before: { sessions: 0, median: null } }]);
    expect(effortRatingsOf(raw([watched(1, "2026-11-10", 80)]), [])!.byModality[0]).toEqual({ modality: "run", recent: { sessions: 0, median: null }, before: { sessions: 1, median: 8 } });
  });

  it("is nothing when no session of the weeks is rated, or the export has no day", () => {
    expect(effortRatingsOf(raw([watched(1, "2027-01-10", null)]), [])).toBeNull();
    expect(effortRatingsOf(raw([]), [])).toBeNull();
    expect(effortRatingsOf({ garmin_activities: [watched(1, "2027-01-10", 50)] }, [])).toBeNull();
  });

  it("changes with a rating and with nothing else: one rating moved moves the median of its modality alone", () => {
    const base = [watched(1, "2027-01-04", 40), watched(2, "2027-01-11", 50), watched(3, "2027-01-18", 60), watched(4, "2027-01-05", 40, { sport: "cycling" })];
    const was = effortRatingsOf(raw(base), [])!;
    expect(effortRatingsOf(raw(base), [])).toEqual(was);
    expect(was.byModality[0]!.recent.median).toBe(5);
    const moved = effortRatingsOf(raw(base.map((row, index) => (index === 1 ? watched(2, "2027-01-11", 90) : row))), [])!;
    expect(moved.byModality[0]!.recent.median).toBe(6);
    expect(moved.sessions.map((session) => session.rpe)).toEqual([4, 4, 9, 6]);
    expect(moved.byModality[1]).toEqual(was.byModality[1]);
  });

  it("tells the coach that the ratings are the athlete's own, compared within a modality, what the sources are, and that a higher rating beside a falling efficiency is a question and not a verdict", () => {
    expect(EFFORT_RATINGS_PROMPT).toContain("brief.training.weekly.effortRatings");
    for (const word of ["stated by the athlete", "source", "watch", "tapped", "rpe", "byModality", "recent", "before", "sessions", "Compare only within a modality"]) expect(EFFORT_RATINGS_PROMPT, word).toContain(word);
    expect(EFFORT_RATINGS_PROMPT).toContain(`at least ${EFFORT_MIN_SESSIONS} sessions`);
    expect(EFFORT_RATINGS_PROMPT).toContain(`${EFFORT_DIFFERENCE} or more above`);
    expect(EFFORT_RATINGS_PROMPT).toMatch(/falling in the same modality is the strain to ask about/);
    expect(EFFORT_RATINGS_PROMPT).toMatch(/never say how they are/);
    expect(EFFORT_RATINGS_PROMPT).toMatch(/nothing to compare it to is not mentioned/);
    expect(EFFORT_RATINGS_PROMPT).not.toMatch(/sleep|hrv|resting|stress|readiness|feel/i);
    expect(EFFORT_RATINGS_PROMPT.split(/\s+/).length).toBeLessThan(220);
  });
});
