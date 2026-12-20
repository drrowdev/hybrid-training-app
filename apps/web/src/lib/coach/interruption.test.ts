import { describe, expect, it } from "vitest";
import { athleteSkeleton, roadmapFactsOf } from "./athlete-skeleton";
import { interruptionForBrief, OFF_MIN_WEEKS, recentAsRead, returnShare, RETURN_SHARES, withInterruptions } from "./interruption";
import type { ModalityMinutes } from "./progression-eval";
import { syntheticExport, SYNTHETIC_RACE } from "./synthetic-athlete";

const week = (minutes: Partial<ModalityMinutes>): ModalityMinutes => ({ strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0, ...minutes });
const usual = week({ strength: 90, run: 60, bike: 90, swim: 40 });
const off = week({});
const sum = (minutes: ModalityMinutes) => Object.values(minutes).reduce((total, value) => total + value, 0);
const series = (...parts: [number, ModalityMinutes][]) => parts.flatMap(([count, minutes]) => Array.from({ length: count }, () => minutes));

describe("weeks the athlete did not train, read for the plan that follows them", () => {
  it("is no stretch for one light week, which is an easy week, an illness or a trip", () => {
    const light = week({ strength: 30, run: 10 });
    const weeks = [...series([6, usual]), light, ...series([2, usual])];
    expect(withInterruptions(weeks)).toEqual({ bounded: weeks, trailing: null });
    expect(withInterruptions([...series([6, usual]), off]).trailing).toBeNull();
  });

  it("estimates a restart from consecutive empty weeks", () => {
    const [two, four, nine] = [2, 4, 9].map((weeks) => withInterruptions(series([8, usual], [weeks, off])));
    expect(two!.trailing).toMatchObject({ weeks: 2, share: 0.6 });
    expect(four!.trailing).toMatchObject({ weeks: 4, share: 0.5 });
    expect(nine!.trailing).toMatchObject({ weeks: 9, share: 0.4 });
    for (const result of [two!, four!, nine!]) {
      expect(result.trailing!.typical).toEqual(usual);
      for (const key of Object.keys(usual) as (keyof ModalityMinutes)[]) expect(result.trailing!.level[key]).toBe(Math.round((usual[key] * result.trailing!.share) / 5) * 5);
      expect(result.bounded.slice(-result.trailing!.weeks).every((entry) => sum(entry) === sum(result.trailing!.level))).toBe(true);
    }
    // The weeks before the stretch are as they were.
    expect(nine!.bounded.slice(0, 8)).toEqual(series([8, usual]));
  });

  it("reads the stretch against the athlete's own weeks, so an athlete who builds up from little, or has always trained little, has none", () => {
    const building = [10, 20, 30, 45, 60, 80, 100, 120].map((minutes) => week({ run: minutes }));
    expect(withInterruptions(building).trailing).toBeNull();
    const little = series([8, week({ run: 20 })], [2, week({ run: 10 })]);
    expect(withInterruptions(little).trailing).toBeNull();
    const reduced = series([8, week({ run: 60 })], [2, week({ run: 10 })]);
    expect(withInterruptions(reduced)).toEqual({ bounded: reduced, trailing: null });
  });

  it("DC-P4: a different sport breaks the gap and invalidates a legacy restart estimate", () => {
    const gap = withInterruptions(series([8, usual], [3, off])).trailing!;
    const mixed = [off, week({ swim: 8 }), off];
    expect(recentAsRead(mixed, gap)).toEqual(mixed);
    expect(withInterruptions([...series([8, usual]), ...mixed]).trailing).toBeNull();
  });

  it("is no stretch when too few weeks come before it to say what a typical week was", () => {
    expect(withInterruptions([usual, usual, off, off]).trailing).toBeNull();
    expect(withInterruptions([usual, usual, usual, off, off]).trailing).toMatchObject({ weeks: 2 });
  });

  it("takes a stretch earlier in the record as the same, and leaves the weeks since as they were", () => {
    const weeks = [...series([6, usual], [3, off], [4, week({ strength: 70, run: 50 })])];
    const { bounded, trailing } = withInterruptions(weeks);
    expect(trailing).toBeNull();
    expect(bounded.slice(6, 9).every((entry) => sum(entry) === Math.round((sum(usual) * 0.6) / 5) * 5)).toBe(true);
    expect(bounded.slice(9)).toEqual(weeks.slice(9));
  });

  it("reads the stretch from what is told of it when the weeks kept are too few to hold the weeks before it", () => {
    const { trailing } = withInterruptions(series([8, usual], [15, off]));
    expect(trailing!.weeks).toBe(15);
    const kept = series([12, off]);
    expect(recentAsRead(kept).every((entry) => sum(entry) === 0)).toBe(true);
    expect(recentAsRead(kept, trailing!).every((entry) => sum(entry) === sum(trailing!.level))).toBe(true);
  });

  it("is a named convention for the share, longer and lower for longer weeks off, and said so where the coach is told of it", () => {
    expect(returnShare(OFF_MIN_WEEKS)).toBe(RETURN_SHARES[0]!.share);
    const shares = [1, 3, 4, 7, 8, 30].map(returnShare);
    expect(shares).toEqual([...shares].sort((a, b) => b - a));
    const told = interruptionForBrief(withInterruptions(series([8, usual], [3, off])).trailing!);
    expect(told).toMatchObject({ weeksWithoutLoggedWork: 3, typicalWeekBeforeMinutes: { minutes: sum(usual), basis: "derived" }, returnWeekMinutes: { share: 0.6, basis: "assumed" } });
  });
});

describe("a season built for an athlete who has been off for weeks", () => {
  const asOf = "2027-01-17";
  const base = syntheticExport({ asOf });
  const intake = { goals: { main: "keep fit", events: [{ name: SYNTHETIC_RACE.name, date: SYNTHETIC_RACE.date, kind: "hyrox", provenance: "reported" }] } };
  const day = (iso: string, weeks: number) => new Date(Date.parse(iso) - weeks * 7 * 86_400_000).toISOString().replace(".000Z", "Z");
  /** The record with the twelve weeks it holds repeated twelve weeks earlier, so that it has twenty-four. */
  const longer = (() => {
    const [sessions, activities] = [base["sessions"] as Record<string, string>[], base["garmin_activities"] as Record<string, unknown>[]];
    return {
      ...base,
      sessions: [...sessions, ...sessions.map((entry) => ({ ...entry, id: `old-${entry["id"]}`, performed_at: day(entry["performed_at"]!, 12), completed_at: day(entry["completed_at"]!, 12) }))],
      garmin_activities: [...activities, ...activities.map((entry) => ({ ...entry, garmin_activity_id: Number(entry["garmin_activity_id"]) + 10_000, started_at: day(entry["started_at"] as string, 12) }))],
    } as Record<string, unknown>;
  })();
  const monday = (weeksBefore: number) => day("2027-01-11T00:00:00Z", weeksBefore).slice(0, 10);
  /** The record with everything the athlete did in the last `weeks` complete weeks taken out of it. */
  const rested = (weeks: number) => {
    const from = monday(weeks - 1);
    return {
      ...longer,
      sessions: (longer["sessions"] as { performed_at: string }[]).filter((entry) => entry.performed_at.slice(0, 10) < from),
      garmin_activities: (longer["garmin_activities"] as { started_at: string }[]).filter((entry) => entry.started_at.slice(0, 10) < from),
    };
  };
  const start = "2027-01-18";

  it("does not report an earlier empty stretch as current when the latest weeks are missing", () => {
    const record = rested(5);
    const stale = { ...record, garmin_sync_state: [{ last_status: "unavailable" }],
      garmin_activities: record.garmin_activities.map((entry) => ({ ...entry, fetched_at: "2027-01-04T12:00:00Z" })) };
    expect(athleteSkeleton(record, intake, { asOf, start }).returning?.weeks).toBe(5);
    expect(athleteSkeleton(stale, intake, { asOf, start }).returning).toBeNull();
  });

  it("starts from the week they return from, with what they did kept as it was, for a break of any length including one longer than the weeks kept", () => {
    const starts: number[] = [];
    for (const weeks of [1, 2, 3, 5, 14, 18]) {
      const built = athleteSkeleton(rested(weeks), intake, { asOf, start });
      if (weeks === 1) {
        expect(built.returning, "one week").toBeNull();
        continue;
      }
      expect(built.returning, `${weeks} weeks`).toMatchObject({ weeks });
      expect(built.recent.slice(-Math.min(weeks, 12)).every((entry) => sum(entry) === 0), `${weeks} weeks`).toBe(true);
      expect(roadmapFactsOf(built).returning, `${weeks} weeks`).toEqual(built.returning);
      expect(built.skeleton.weeks.every((entry) => entry.total > 0), `${weeks} weeks`).toBe(true);
      starts.push(built.skeleton.weeks[0]!.total);
    }
    // The longer the break, the lower the week they start from.
    expect(starts).toEqual([...starts].sort((a, b) => b - a));
    expect(starts[0]!).toBeGreaterThan(starts.at(-1)!);
  });

  it("has nothing to return to when the record holds no training at all, and says so as it always did", () => {
    const none = { ...base, sessions: [], garmin_activities: [] };
    expect(() => athleteSkeleton(none, intake, { asOf, start })).toThrow(/needs some recent training/);
  });
});

