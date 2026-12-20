import { describe, expect, it } from "vitest";
import type { TrainingEvent } from "./events";
import { buildSkeleton } from "./progression-skeleton";
import { parseRevisionReading, readingOutcome, REVISION_READER_SYSTEM, revisionReaderBrief, weekChanges, type RevisionReading } from "./revision-reader";

const EVENTS: TrainingEvent[] = [{ date: "2027-04-16", kind: "hyrox", priority: "A", name: "race" }];
const RECENT = Array.from({ length: 12 }, () => ({ strength: 85, run: 45, hyrox: 35, swim: 55, mobility: 75, bike: 20 }));
const season = (maxWeeklyMinutes: number) => buildSkeleton({ start: "2027-01-18", events: EVENTS, recent: RECENT, held: { mobility: 75 }, maxWeeklyMinutes });
const FACTS = { start: "2027-01-18", events: EVENTS, recent: RECENT, held: { mobility: 75 } };

describe("a second reader for a revision of the roadmap", () => {
  it("lists the weeks from the start that differ, by kind, modality and longest ride, as before and after, and none that are the same", () => {
    const first = season(480);
    expect(weekChanges(first, first, FACTS.start)).toEqual([]);
    const changed = structuredClone(first);
    changed.weeks[2]!.minutes.swim += 20;
    changed.weeks[2]!.total += 20;
    const kind = first.weeks[3]!.kind === "deload" ? "build" : "deload";
    changed.weeks[3]!.kind = kind;
    changed.weeks[4]!.longRide = (changed.weeks[4]!.longRide ?? 0) + 15;
    const found = weekChanges(first, changed, FACTS.start);
    expect(found.map((week) => week.weekStart)).toEqual([2, 3, 4].map((index) => first.weeks[index]!.weekStart));
    expect(found[0]).toMatchObject({ minutes: { swim: [first.weeks[2]!.minutes.swim, first.weeks[2]!.minutes.swim + 20] }, total: [first.weeks[2]!.total, first.weeks[2]!.total + 20] });
    expect(Object.keys(found[0]!.minutes)).toEqual(["swim"]);
    expect(found[1]).toMatchObject({ kind: [first.weeks[3]!.kind, kind], minutes: {} });
    expect(found[2]!.longRide).toEqual([first.weeks[4]!.longRide ?? null, (first.weeks[4]!.longRide ?? 0) + 15]);
    // Weeks before the start are not the revision's to change.
    expect(weekChanges(first, changed, first.weeks[3]!.weekStart).map((week) => week.weekStart)).toEqual([3, 4].map((index) => first.weeks[index]!.weekStart));
  });

  it("shows the reader what was said, what was done, the weeks that changed and the coach's account, with no limit that nobody gave", () => {
    const before = season(480);
    const after = structuredClone(before);
    after.weeks[1]!.minutes.bike += 30;
    const lived = { asOf: "2027-01-17", plannedTotal: 100, livedTotal: 60, weeks: [{ weekStart: "2027-01-11", kind: "build", planned: { strength: 50, bike: 50, run: 0, hyrox: 0, swim: 0, mobility: 0 }, lived: { strength: 60, bike: 0, run: 0, hyrox: 0, swim: 0, mobility: 0 }, plannedTotal: 100, livedTotal: 60 }] };
    const brief = revisionReaderBrief({ facts: FACTS, weeklyTime: { minutes: 480, stated: false }, because: { athleteSaid: "More riding." }, lived, before, after, coachAccount: ["Added riding."] });
    const training = brief.training as { athlete: Record<string, unknown>; revision: Record<string, unknown> };
    expect(training.athlete).toMatchObject({ weeklyTime: { limit: "none set" }, held: { mobility: 75 } });
    expect(training.revision).toMatchObject({ asked: { athleteSaid: "More riding." }, coachAccount: ["Added riding."], lived: [{ weekStart: "2027-01-11", did: { strength: 60 } }] });
    expect((training.revision["changes"] as unknown[]).length).toBe(1);
    expect(Object.keys(training.revision)).not.toContain("objectives");
    // Nothing asked and nothing gone by is left out, not shown empty.
    const quiet = revisionReaderBrief({ facts: FACTS, weeklyTime: { minutes: 480, stated: false }, lived: null, before, after, coachAccount: [] }).training as { revision: Record<string, unknown> };
    expect(quiet.revision).not.toHaveProperty("asked");
    expect(quiet.revision).not.toHaveProperty("lived");
    for (const key of Object.keys(training.revision)) expect(REVISION_READER_SYSTEM, key).toContain(key);
    for (const key of Object.keys(training.athlete)) expect(REVISION_READER_SYSTEM, key).toContain(key);
  });

  it("reads a reading as written and reports one that is not what was asked for, repairing nothing", () => {
    const brief = { kind: "revision-reader", training: { revision: { changes: [{ ref: "w0", weekStart: "2027-01-18" }], lived: [{ weekStart: "2027-01-11" }] } } };
    const reply = JSON.stringify({ changes: [{ refs: ["w0"], what: "Less swimming", arguedBy: "lived", restsOn: "2027-01-11", why: "he did less" }, { what: "x", arguedBy: "hunch", restsOn: "", why: "" }, { what: "", arguedBy: "asked" }, "no"], account: { matches: false, mismatches: ["says swim unchanged", 4] } });
    expect(parseRevisionReading(`Here:\n${reply}`, brief)).toEqual({ reading: { incomplete: true, changes: [{ refs: ["w0"], what: "2027-01-18: Less swimming", argued: "lived", restsOn: "2027-01-11", why: "he did less" }], account: { matches: false, mismatches: ["says swim unchanged"] } } });
    expect(parseRevisionReading("nothing")).toEqual({ errors: ["The reply holds no answer."] });
    expect(parseRevisionReading("{ nope }")).toEqual({ errors: ["The reply is not valid JSON."] });
    expect(parseRevisionReading('{"account":{"matches":true}}')).toEqual({ errors: ["The reply has no list of changes."] });
    expect(parseRevisionReading('{"changes":[]}')).toEqual({ errors: ["The reply does not say whether the account matches."] });
  });

  it("checks both coverage and support for direction-only revisions; a suggestion is not a request", () => {
    const before = season(480);
    const brief = revisionReaderBrief({ facts: FACTS, before, after: before, lived: null, weeklyTime: { stated: false, minutes: 480 },
      because: { athleteSaid: "Keep riding.", coachSuggested: "More distance." }, coachAccount: ["More distance."],
      direction: ["2027-03-01 to 2027-03-28 — Longest swim: 2350 m."] });
    const change = { refs: ["p0"], what: "More swimming", arguedBy: "neither", restsOn: "", why: "Only riding was requested." };
    const read = (changes: unknown[], mismatches: string[] = []) => {
      const parsed = parseRevisionReading(JSON.stringify({ changes, account: { matches: !mismatches.length, mismatches } }), brief);
      if ("errors" in parsed) throw new Error(parsed.errors.join());
      return readingOutcome(parsed.reading, 0);
    };
    expect(read([change])).toMatchObject({ unread: false, unargued: [{ what: "2027-03-01 to 2027-03-28: More swimming" }] });
    expect(read([{ ...change, arguedBy: "asked", restsOn: "Keep riding." }]).unread).toBe(false);
    expect(read([]).unread).toBe(true);
    for (const edit of [{ refs: ["w0"] }, { what: "More swimming by 2350 m" }, { why: "Over by 25%" },
      { arguedBy: "asked", restsOn: "More distance." }, { arguedBy: "lived", restsOn: "2027-03-01" }]) {
      expect(read([{ ...change, ...edit }])).toMatchObject({ unread: true, unargued: [] });
    }
    expect(read([change], ["Oops, 2350 minutes"]).unread).toBe(true);
  });

  it("counts what nothing argued for and whether the account holds itself, and calls a reader that listed nothing for changed weeks unread", () => {
    const reading = (arguedBy: ("asked" | "lived" | "neither")[], matches = true, mismatches: string[] = []): RevisionReading => ({ changes: arguedBy.map((argued) => ({ what: "w", argued, restsOn: "", why: "" })), account: { matches, mismatches } });
    expect(readingOutcome(reading(["asked", "lived"]), 3)).toEqual({ unargued: [], accountHolds: true, unread: false });
    expect(readingOutcome(reading(["asked", "neither", "neither"]), 3).unargued).toHaveLength(2);
    // The reader says the account matches and also lists a mismatch: it does not hold.
    expect(readingOutcome(reading([], true, ["says swim unchanged"]), 0).accountHolds).toBe(false);
    expect(readingOutcome(reading([], false), 0).accountHolds).toBe(false);
    expect(readingOutcome(reading([]), 3).unread).toBe(true);
    expect(readingOutcome(reading([]), 0).unread).toBe(false);
  });
});
