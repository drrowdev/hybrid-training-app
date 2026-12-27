import { describe, expect, it } from "vitest";
import { headOf } from "./accepted-roadmap";
import { commitments, loggedSessions, missingDecisions, phaseChecks, readDecisionReviews, sessionCheck, type Commitment, type DecisionSession } from "./coach-decisions";
import { fusedSessionsWithSources } from "./load-fusion";
import { livedSoFar } from "./layout-lived";
import { doneBeforeOf, readDoneBefore } from "./done-before";
import { decisionHistory } from "./planning-checks";
import { parseWeeklyNote } from "./weekly-note";
import { roadmap } from "./reply-fixtures";
import { scheduleKey } from "./prescription-review";
import { sharedSeedCatalog } from "./seed-catalog";
import { applyCommitmentRepair, splitCommitments, type RepairItem } from "./commitment-repair";

const decision: Commitment = { modality: "bike", metric: "supportMinutes", minimum: 60, timing: "weekly",
  why: "Spread the rides.", expected: "Hold pace at the same effort.", review: "Compare similar rides." };
const week = "2027-01-18";
const ride = (minutes: number): DecisionSession => ({ day: "Wed", modality: "bike", minutes });

describe("commitment verification", () => {
  it("DC-K4: compares each promised week even when the new checks split the same phase", () => {
    const phase = { ...headOf(roadmap.roadmap).intents[0]!, from: week, until: "2027-02-07", commitments: [decision] };
    const early = { ...decision, from: week, until: "2027-01-24" };
    const late = { ...decision, from: "2027-01-25", until: phase.until };
    const compare = (...checks: Commitment[]) => missingDecisions([phase], [{ ...phase, commitments: checks }]);
    expect(compare(early, late)).toEqual([]);
    expect(compare(early, { ...late, from: "2027-02-01" })).toEqual([decision]);
    expect(compare(early, { ...late, minimum: 45 })).toEqual([decision]);
    expect(compare(early, { ...late, timing: "phaseEnd" })).toEqual([decision]);
  });

  it("DC-K4: accepts redundant summaries only when they describe the entire ordered prescription", () => {
    const exact = { ...decision, modality: "strength", metric: "movement", minimum: 1, slug: "bench-press-flat",
      setPlan: [4, 4, 4].map((reps) => ({ reps, loadKg: 82.5 })), trainingDay: 1, restSeconds: 180 };
    const invalid: RepairItem[] = [];
    const read = splitCommitments([{ ...exact, sets: 3, reps: "4", loadKg: 82.5 }], 0, invalid);
    expect(invalid).toEqual([]);
    expect(read).toEqual([exact]);
    expect(commitments.parse([{ ...exact, sets: 3 }])).toEqual(read);
    for (const mismatch of [{ sets: 2 }, { reps: 5 }, { loadKg: 80 }, { reps: 4, setPlan: [{ reps: 4 }, { reps: 3 }] },
      { loadKg: 82.5, setPlan: [{ reps: 4, loadKg: 82.5 }, { reps: 5 }] }]) {
      expect(commitments.safeParse([{ ...exact, ...mismatch }]).success).toBe(false);
    }
    const varied = { ...exact, setPlan: [{ reps: 3, loadKg: 70 }, { reps: 6, loadKg: 60 }] };
    expect(commitments.parse([{ ...varied, sets: 2 }])).toEqual([varied]);
  });

  it("DC-K4: the last set alone cannot satisfy a full progression, including a held-out back-off set", () => {
    const change: Commitment = { ...decision, metric: "movement", modality: "strength", slug: "bench-press-flat", minimum: 1,
      setPlan: [4, 4, 5].map((reps) => ({ reps, loadKg: 80 })) };
    const check = (reps: number[]) => sessionCheck(change, week, [{ day: "Mon", modality: "strength", minutes: 30,
      parts: reps.map((n) => ({ kind: "movement", slug: change.slug!, sets: 1, reps: n, load: "80 kg" })) }], "scheduled").status;
    expect(check([5])).toBe("compromised");
    expect(check([5, 4, 4])).toBe("compromised");
    expect(check([4, 4, 5])).toBe("fulfilled");
    const logged = (kg?: number) => sessionCheck({ ...change, setPlan: [...change.setPlan!.slice(0, 2), { reps: 8, loadKg: 65 }] }, week,
      [{ day: "Wed", modality: "strength", minutes: 40, logged: true, exercises: [{ slug: change.slug!,
        sets: [{ reps: 4, n: 2, kg: 80 }, { reps: 8, kg }] }] }], "logged").status;
    expect(logged()).toBe("unknown");
    expect(logged(60)).toBe("compromised");
    expect(logged(65)).toBe("fulfilled");
    expect(commitments.safeParse([{ ...change, sets: 1 }]).success).toBe(false);
  });
  it("DC-K4: ordered sets follow the rounds, not all sets of the first station before the next", () => {
    const slug = "front-squat";
    const session: DecisionSession = { day: "Mon", modality: "strength", minutes: 25, parts: [
      { kind: "circuit", name: "Practice", rounds: 2, movements: [
        { slug, reps: 3 }, { slug: "plank", seconds: 30 }, { slug, reps: 5 },
      ] },
    ] };
    const status = (order: number[]) => sessionCheck({ ...decision, modality: "strength", metric: "movement",
      minimum: 1, slug, setPlan: order.map((reps) => ({ reps })) }, week, [session], "scheduled").status;
    expect(status([3, 5, 3, 5])).toBe("fulfilled");
    expect(status([3, 3, 5, 5])).toBe("compromised");
  });

  it("DC-K4: a relative effort cannot verify kilograms or hide a different dose", () => {
    for (const dose of [{ sets: 2, reps: 4, loadKg: 5 }, { setPlan: [{ reps: 4, loadKg: 5 }, { reps: 4, loadKg: 5 }] }]) {
      const move: Commitment = { ...decision, modality: "strength", metric: "movement", minimum: 1,
        slug: "weighted-pull-up", restSeconds: 120, ...dose };
      const check = (load?: string, reps = 4, restSeconds = 120) => sessionCheck(move, week, [{
        day: "Mon", modality: "strength", minutes: 30, parts: [
          { kind: "movement", slug: move.slug!, role: "warmup", sets: 2, reps: 4, load: "5 kg", restSeconds: 120 },
          { kind: "movement", slug: move.slug!, sets: 2, reps, load, restSeconds },
        ],
      }], "scheduled").status;
      expect(check("RIR 3")).toBe("unknown");
      expect(check("RIR 3", 3)).toBe("compromised");
      expect(check("RIR 3", 4, 90)).toBe("compromised");
      expect(check()).toBe("compromised");
      expect(check("10 kg")).toBe("compromised");
      expect(check("5 kg")).toBe("fulfilled");
    }
  });
  it("DC-K4: unmeasured rest leaves matching work usable but does not conceal known shortfalls", () => {
    const slug = "front-squat";
    for (const dose of [{ sets: 3, reps: 4, loadKg: 70 }, { setPlan: [4, 4, 4].map((reps) => ({ reps, loadKg: 70 })) }]) {
      const head = structuredClone(headOf(roadmap.roadmap));
      head.intents[0]!.commitments = [{ ...decision, modality: "strength", metric: "movement", minimum: 1, slug, restSeconds: 90, ...dose }];
      const read = (count: number, kg = 70) => decisionHistory({ revisions: [head] }, "2027-01-25", "2027-01-24", [],
        [{ day: week, date: week, minutes: 25, modality: "strength", session: { id: "a" } }],
        { set_logs: Array.from({ length: count }, () => ({ session_id: "a", movement: { slug }, reps: 4, weight_kg: kg })) })[0]!;
      expect(read(1).logged.status).toBe("compromised");
      expect(read(3, 60).logged.status).toBe("compromised");
      const complete = read(3);
      expect(complete.logged).toMatchObject({ status: "unknown", value: null, matchedWithoutRest: 1 });
      const action = (action: string) => readDecisionReviews([{ ref: "d0", action, reason: "Check rest.", evidenceIndexes: [0] }],
        [{ ...complete, ref: "d0" }], true)[0]?.action;
      expect(action("adjust")).toBe("adjust");
      expect(action("progress")).toBe("unknown");
    }
  });
  it("DC-K4: a linked station day counts once across planning and review, without inferring unrecorded loads", () => {
    const head = structuredClone(headOf(roadmap.roadmap));
    const slug = "sled-pull";
    const work: Commitment = { ...decision, modality: "hyrox", metric: "movement", slug, minimum: 1, sets: 2 };
    head.intents[0]!.commitments = [work, { ...work, slug: "burpee-broad-jump", restSeconds: 30 },
      { ...decision, metric: "sessions", modality: "strength", minimum: 1 }];
    const station = { session_id: "a", movement: { slug }, distance_m: 15, weight_kg: 90 };
    const at = `${week}T08:00:00Z`;
    const prescription = { meta: { coachSession: { modality: "hyrox" } } };
    for (const sport of [null, "strength_training", "hiit"]) {
      const raw = { exported_at: "2027-01-25T08:00:00Z",
        sessions: [{ id: "a", performed_at: at, completed_at: at, duration_min: 25, prescription: sport ? prescription : null }],
        planned_sessions: [{ completed_session_id: "a", prescription }],
        garmin_activities: sport ? [{ sport, started_at: at, duration_s: 1500, garmin_activity_id: 42 }] : [],
        set_logs: [station, { ...station, skipped: true }, { ...station, set_kind: "warmup" }, station],
        cardio_logs: [{ session_id: "a", movement: { slug: "burpee-broad-jump" }, block_index: 2, duration_sec: 1 }],
      };
      const sources = fusedSessionsWithSources(raw);
      expect(sources.map((s) => s.modality)).toEqual(["hyrox"]);
      const done = livedSoFar(sources, week, "2027-01-20", raw);
      expect(sessionCheck(work, week, loggedSessions(done), "mixed").status).toBe("fulfilled");
      const kept = doneBeforeOf(done, week, "2027-01-20");
      expect(readDoneBefore(kept)).toEqual(kept);
      const [actual, marker, strength] = decisionHistory({ revisions: [head] }, "2027-01-25", "2027-01-24", [], sources, raw);
      expect(actual?.logged.status).toBe("fulfilled");
      expect(actual?.evidence).toMatchObject([{ lift: slug, metres: 15, kg: 90, n: 2 }]);
      expect(marker?.logged.status).toBe("unknown");
      expect(marker?.evidence).toEqual([]);
      expect(strength?.delivery).toBe("none logged");
      if (sport) expect(fusedSessionsWithSources(raw, [{ sport, activityId: "42", otherwise: "strength", classes: [] }])[0]?.modality).toBe("strength");
    }
  });
  it("counts distinct training days, not just sessions, and checks full-body coverage within each lift", () => {
    const rides = [ride(60), ride(25)];
    expect(sessionCheck({ ...decision, metric: "trainingDays", minimum: 2 }, week, rides, "scheduled").value).toBe(1);
    const catalog = sharedSeedCatalog();
    const exercise = (pattern: string) => ({ kind: "movement" as const, slug: catalog.find((move) => move.pattern === pattern)!.slug });
    const upper: DecisionSession = { day: "Mon", modality: "strength", minutes: 45, parts: [exercise("press"), exercise("pull")] };
    const lower: DecisionSession = { day: "Thu", modality: "strength", minutes: 45, parts: [exercise("hinge")] };
    const check: Commitment = { ...decision, modality: "strength", metric: "fullBodySessions", minimum: 2 };
    expect(sessionCheck(check, week, [upper, lower], "scheduled", catalog).value).toBe(0);
    const parts = [...upper.parts!, ...lower.parts!];
    expect(sessionCheck(check, week, [{ ...upper, parts }, { ...lower, parts }], "scheduled", catalog).status).toBe("fulfilled");
  });

  it("DC-K4: a full-body day requires complete work on that day, not two sessions together or an unrelated second day", () => {
    const catalog = sharedSeedCatalog();
    const parts = ["hinge", "press", "pull"].map((pattern) => ({ kind: "movement" as const,
      slug: catalog.find((entry) => entry.pattern === pattern)!.slug }));
    const lift: DecisionSession = { modality: "strength", day: "Tue", minutes: 40, parts };
    const check: Commitment = { ...decision, modality: "strength", metric: "fullBodyDays", minimum: 2 };
    const sessions = [lift, lift, { ...lift, day: "Fri" as const, parts: parts.slice(1) }];
    expect(sessionCheck(check, week, sessions, "scheduled", catalog)).toMatchObject({ value: 1, status: "partial" });
    expect(sessionCheck({ ...check, metric: "trainingDays" }, week, sessions, "scheduled", catalog).status).toBe("fulfilled");
    expect(sessionCheck({ ...check, metric: "fullBodySessions" }, week, sessions, "scheduled", catalog).status).toBe("fulfilled");
    expect(sessionCheck(check, week, [...sessions, { ...lift, day: "Fri" }], "scheduled", catalog).status).toBe("fulfilled");
    expect(sessionCheck(check, week, [lift, { ...lift, day: "Fri", logged: true, parts: undefined }], "mixed", catalog).status).toBe("unknown");
    expect(commitments.safeParse([{ ...check, modality: "swim" }]).success).toBe(false);
    expect(commitments.safeParse([{ ...check, day: "Mon" }]).success).toBe(false);
  });

  it("DC-K4: each full-body lift must deliver its own working sets, excluding warm-ups", () => {
    const catalog = sharedSeedCatalog();
    const slugs = ["squat", "press", "pull"].map((pattern) => catalog.find((move) => move.pattern === pattern)!.slug);
    const check = commitments.parse([{ ...decision, modality: "strength", metric: "fullBodySessions", minimum: 1, sets: 6 }])[0]!;
    const assess = (sets?: number) => sessionCheck(check, week, [{ day: "Fri", modality: "strength", minutes: 45,
      parts: [{ kind: "movement", slug: slugs[0]!, role: "warmup", sets: 4 },
        ...slugs.map((slug) => ({ kind: "movement" as const, slug, sets }))] }], "scheduled", catalog);
    expect(assess(1).value).toBe(0);
    expect(assess(2).value).toBe(1);
    expect(assess().value).toBeNull();
    expect(sessionCheck(check, week, [{ day: "Mon", modality: "strength", minutes: 35, logged: true,
      exercises: slugs.map((slug) => ({ slug, sets: [{ n: 2, reps: 5 }] })) }], "logged", catalog).value).toBe(1);
  });

  it("requires an ordered pair for transitions and keeps both bounds of prescribed repetitions", () => {
    const move: Commitment = { ...decision, modality: "strength", metric: "movement", minimum: 1, slug: "lift", sets: 3, reps: "8–12" };
    const scheduled = (reps: string) => sessionCheck(move, week, [{ day: "Fri", modality: "strength", minutes: 25,
      parts: [{ kind: "movement", slug: "lift", sets: 3, reps }] }], "scheduled");
    expect(scheduled("8-12").status).toBe("fulfilled");
    expect(scheduled("8-15").status).toBe("compromised");
    expect(commitments.safeParse([{ ...move, metric: "sequence" }]).success).toBe(false);
    expect(commitments.safeParse([{ ...move, metric: "sequence", then: "row" }]).success).toBe(true);
    expect(sessionCheck(move, week, [{ day: "Fri", modality: "strength", minutes: 25, logged: true,
      exercises: [{ slug: "lift", sets: [{ reps: 10, n: 2 }, { reps: 13 }] }] }], "logged").value).toBe(0);
  });
  it("DC-K4: a field repair keeps the exact ordered dose even with redundant summaries", () => {
    const exact = { ...decision, modality: "strength", metric: "movement", minimum: 1, slug: "front-squat",
      setPlan: [{ reps: 3, loadKg: 70 }, { reps: 6, loadKg: 60 }] };
    const repair = (broken: object, patch: object) => {
      const invalid: RepairItem[] = [];
      const phase = headOf(roadmap.roadmap).intents[0]!;
      const checks = splitCommitments([{ ...exact, sets: 2, ...broken }], 0, invalid);
      return applyCommitmentRepair({ id: "test", phases: [{ ...phase, commitments: checks }] }, invalid,
        JSON.stringify({ repairs: [{ ref: "c0", ...patch }] }));
    };
    expect(repair({ minimum: 0 }, { minimum: 1 })?.phases[0]?.commitments).toEqual([exact]);
    expect(repair({ minimum: 0 }, { minimum: null })).toBeNull();
    const broken = { timing: "week" };
    expect(repair(broken, { commitment: { ...exact, sets: 2 } })?.phases[0]?.commitments).toEqual([exact]);
    expect(repair(broken, { commitment: { ...exact, setPlan: undefined, sets: 2 } })).toBeNull();
    expect(repair(broken, { commitment: { ...exact, setPlan: [...exact.setPlan].reverse() } })).toBeNull();
    expect(repair({ ...broken, loadKg: 70 }, { commitment: exact })).toBeNull();
    expect(repair({ setPlan: [{ reps: -1 }] }, { commitment: { ...exact, setPlan: undefined, sets: 2 } })).toBeNull();
  });
  it("binds repairs by reference across phases and rejects omissions, duplicates, new fields and phase edits", () => {
    const invalid: RepairItem[] = [];
    const phases = headOf(roadmap.roadmap).intents.slice(0, 2).map((phase, index) => ({
      ...phase, commitments: splitCommitments([{ ...decision, minimum: index ? 75 : 60, timing: "week" }, decision], index, invalid),
    }));
    const candidate = { id: "draft", phases };
    const apply = (repairs: unknown[], extra = {}) => applyCommitmentRepair(candidate, invalid, JSON.stringify({ repairs, ...extra }));
    const first = { ref: "c0", commitment: decision };
    const second = { ref: "c1", commitment: { ...decision, minimum: 75 } };
    const fixed = apply([second, first])!;
    expect(fixed.phases.map((phase) => phase.commitments?.map((item) => item.minimum))).toEqual([[60, 60], [75, 60]]);
    expect(apply([first])).toBeNull();
    expect(apply([first, first])).toBeNull();
    expect(apply([first, { ...second, ref: "c2" }])).toBeNull();
    expect(apply([first, second], { phases: [] })).toBeNull();
    expect(apply([first, { ...second, commitment: { ...second.commitment, tradeoff: "Drop the target." } }])).toBeNull();
    expect(candidate.phases.map((phase) => phase.commitments)).toEqual([[decision], [decision]]);
  });
  it("DC-K4: minimum-only repairs cannot rewrite a metric, invent a zero check or lose neighbours", () => {
    const invalid: RepairItem[] = [];
    const phase = headOf(roadmap.roadmap).intents[0]!;
    const optional = { ...decision, minimum: 0, why: "Supporting rides are optional during recovery." };
    const swim = { ...decision, metric: "sessions", modality: "swim", minimum: 0, why: "Keep two swims." };
    const candidate = { id: "d", phases: [{ ...phase, commitments: splitCommitments([optional, swim, decision], 0, invalid) }] };
    const apply = (repairs: object[]) => applyCommitmentRepair(candidate, invalid, JSON.stringify({ repairs }));
    const a = { ref: "c0", minimum: null };
    const b = { ref: "c1", minimum: 2 };
    const repaired = apply([b, a])!;
    expect(repaired.phases[0]!.commitments).toEqual([{ ...swim, minimum: 2 }, decision]);
    expect(repaired.tradeoffs?.[0]).toContain(optional.why);
    expect(apply([a, { ...b, metric: "minutes" }])).toBeNull();
    expect(apply([a, { ...b, minimum: 0 }])).toBeNull();
    expect(apply([a, a])).toBeNull();
    expect(apply([a])).toBeNull();
    expect(candidate.phases[0]!.commitments).toEqual([decision]);
  });

  it("distinguishes equal totals with different supporting work and never counts a long ride twice", () => {
    const check = (minutes: number[]) => sessionCheck(decision, week, minutes.map(ride), "scheduled");
    expect(check([60, 120])).toMatchObject({ value: 60, status: "fulfilled" });
    expect(check([150, 30])).toMatchObject({ value: 30, status: "partial" });
    expect(check([180])).toMatchObject({ value: 0, status: "compromised" });
    expect(sessionCheck(decision, week, [], "logged").status).toBe("unknown");
  });

  it("checks exercise order, dose and rest from parts, not titles or missing log fields", () => {
    const practice: Commitment = { ...decision, modality: "hyrox", metric: "movement", slug: "carry", then: "row", sets: 3, restSeconds: 75, minimum: 1 };
    const session: DecisionSession = { day: "Fri", modality: "hyrox", minutes: 30, parts: [
      { kind: "movement", slug: "carry", sets: 3, restSeconds: 75 },
      { kind: "cardio", slug: "row", intensity: "z2", intervals: [] },
    ] };
    expect(sessionCheck(practice, week, [session], "scheduled").status).toBe("fulfilled");
    expect(sessionCheck({ ...practice, restSeconds: 90 }, week, [session], "scheduled").status).toBe("compromised");
    expect(sessionCheck(practice, week, [{ ...session, parts: [...session.parts!].reverse() }], "scheduled").status).toBe("compromised");
    expect(sessionCheck(practice, week, [{ ...session, logged: true, exercises: [{ slug: "carry", sets: [{ reps: 5, n: 3 }] }] }], "logged").status).toBe("unknown");
    expect(commitments.safeParse([{ ...practice, slug: undefined }]).success).toBe(false);
  });

  it("DC-K4: the lighter second lifting day is checked against that day's load, not a matching first session", () => {
    const change: Commitment = { ...decision, modality: "strength", metric: "movement", slug: "bench-press-flat",
      minimum: 1, trainingDay: 2, loadKg: 77.5, reps: 4, sets: 1 };
    const lift = (day: DecisionSession["day"], load: string): DecisionSession => ({ day, modality: "strength", minutes: 30,
      parts: [{ kind: "movement", slug: change.slug!, load, sets: 1, reps: "4" }] });
    const first = lift("Mon", "77.5 kg");
    const check = (load: string) => sessionCheck(change, week, [lift("Sat", load), first, first], "scheduled");
    expect(check("80 kg").status).toBe("compromised");
    expect(check("77,5 kg").status).toBe("fulfilled");
    const logged = (kg?: number) => sessionCheck(change, week, [first, { day: "Sat", modality: "strength", minutes: 30,
      logged: true, exercises: [{ slug: change.slug!, sets: [{ reps: 4, kg }] }] }], "mixed");
    expect(logged().status).toBe("unknown");
    expect(logged(80).status).toBe("compromised");
    expect(logged(77.5).status).toBe("fulfilled");
    expect(commitments.safeParse([{ ...change, day: "Sat" }]).success).toBe(false);
    expect(commitments.safeParse([{ ...change, modality: "run" }]).success).toBe(false);
  });

  it("defers phase-end work, includes it in the approval fingerprint and distinguishes missing swim distances", () => {
    const head = structuredClone(headOf(roadmap.roadmap));
    const before = scheduleKey(head);
    const swim: Commitment = { ...decision, metric: "longestMetres", modality: "swim", timing: "phaseEnd", minimum: 1800 };
    head.intents[0]!.commitments = [swim];
    expect(scheduleKey(head)).not.toBe(before);
    expect(phaseChecks(head, head.skeleton.weeks[0]!, 1200)[0]?.status).toBe("deferred");
    const scheduled = { day: "Wed", modality: "swim", minutes: 50 } as const;
    expect(sessionCheck(swim, week, [scheduled], "scheduled").status).toBe("unknown");
    expect(sessionCheck(swim, week, [{ ...scheduled, metres: 1600 }], "scheduled").status).toBe("partial");
  });

  it("DC-K4: marks overlapping time as shared without discarding the milestone's separate question or the weekly deficit", () => {
    const head = structuredClone(headOf(roadmap.roadmap));
    const minimum = { ...decision, metric: "minutes" as const, minimum: 90 };
    head.intents[0]!.commitments = [minimum, { ...minimum, minimum: 40, timing: "phaseEnd", from: week,
      until: "2027-01-24", review: "Check comfort late in the ride." }];
    const rows = decisionHistory({ revisions: [head] }, "2027-01-25", "2027-01-24", [],
      [{ day: week, date: week, modality: "bike", minutes: 65 }], {});
    expect(rows).toMatchObject([{ logged: { status: "partial" } },
      { includedInWeeklyMinimum: true, decision: { review: "Check comfort late in the ride." }, logged: { value: 65 } }]);
    expect(rows[0]).not.toHaveProperty("includedInWeeklyMinimum");
  });

  it("DC-K4: returns actual session frequency without assuming unobserved weeks were missed", () => {
    const head = structuredClone(headOf(roadmap.roadmap));
    head.intents[0]!.commitments = [{ ...decision, modality: "strength", metric: "minutes", minimum: 60 }];
    const history = (covered: string) => decisionHistory({ revisions: [head] }, "2027-01-25", covered, [],
      [25, 35].map((minutes) => ({ day: week, date: week, modality: "strength" as const, minutes })), {});
    expect(history("2027-01-24")[0]).toMatchObject({ strengthSessions: { scheduled: null, logged: 2 }, logged: { status: "fulfilled" } });
    expect(history(week)[0]).toMatchObject({ strengthSessions: { logged: null }, logged: { status: "unknown" } });
  });

  it("uses the decision in force for each week, separates delivery from exposure and respects sync gaps", () => {
    const before = structuredClone(headOf(roadmap.roadmap));
    before.intents[0]!.commitments = [decision];
    const after = structuredClone(before);
    after.at = "2027-01-25";
    after.intents[0]!.commitments = [{ ...decision, minimum: 100 }];
    const history = (covered: string) => decisionHistory({ revisions: [before, after] }, "2027-02-01", covered, [],
      ["2027-01-18", "2027-01-25"].flatMap((day) => [120, 65].map((minutes) => ({ day, date: day, modality: "bike" as const, minutes }))), {});
    expect(history("2027-01-31").map((row) => [row.weekStart, row.scheduled, row.logged.status])).toEqual([
      [week, null, "fulfilled"], ["2027-01-25", null, "partial"],
    ]);
    expect(history("2027-01-29").at(-1)?.logged.status).toBe("unknown");
    expect(readDecisionReviews([{ ref: "d0", action: "progress", reason: "Assume improvement." }],
      [{ ...history("2027-01-29").at(-1), ref: "d0" }])).toEqual([]);
  });

  it("DC-K4: the same completed dose needs matching feedback, not an unrelated rating or the model's own evidence", () => {
    const head = structuredClone(headOf(roadmap.roadmap));
    head.intents[0]!.commitments = [{ ...decision, expected: "Comfortable supporting rides.", review: "Each week adjust if supporting rides feel harder than usual." }];
    const mark = { activityId: "12", date: week, modality: "bike" as const, minutes: 60, recordedAt: week, rpe: 8 };
    const review = (activityId: string, covered = "2027-01-24", index = 0) => {
      const rows = decisionHistory({ revisions: [head] }, "2027-01-25", covered, [], [
        { date: week, day: week, modality: "bike", minutes: 120, activity: { summary: { directWorkoutRpe: 30 } } },
        { date: week, day: week, modality: "bike", minutes: 60, activity: { garmin_activity_id: 12 } },
      ], {}, [{ ...mark, activityId }]);
      const parsed = parseWeeklyNote(JSON.stringify({ summary: "Review.", questions: [], decisionReviews: [
        { ref: "d0", action: "adjust", reason: "The shorter ride felt hard.", evidenceIndexes: [index], evidence: [{ rpe: 1 }] },
      ] }), { kind: "weekly-note", training: { weekly: { decisionHistory: [{ ...rows[0], ref: "d0" }] } } });
      if (!("note" in parsed)) throw new Error(parsed.errors.join());
      return parsed.note.decisionReviews?.[0];
    };
    expect(review("11")).toMatchObject({ logged: { status: "fulfilled" }, action: "unknown" });
    expect(review("12")).toMatchObject({ logged: { status: "fulfilled" }, action: "adjust",
      evidence: [{ date: week, basis: "stated", source: "tapped", rpe: 8 }] });
    expect(review("12", "2027-01-23")).toMatchObject({ logged: { status: "unknown" }, action: "unknown" });
    expect(review("12", undefined, 5)?.action).toBe("unknown");
  });

  it("DC-K4: observed optional training informs adjustment, not a promise or a progression", () => {
    const head = structuredClone(headOf(roadmap.roadmap));
    head.intents[0]!.commitments = [{ ...decision, metric: "optional", minimum: 0, from: week, until: "2027-01-24" }];
    head.unavailable = [{ from: "2027-01-20", until: "2027-01-24" }];
    const history = (logged: boolean) => decisionHistory({ revisions: [head] }, "2027-01-25", "2027-01-24", [], logged ?
      [{ date: week, day: week, modality: "bike", minutes: 30, session: { session_rpe: 9 } }] : [], {})[0]!;
    expect(history(false)).toMatchObject({ delivery: "none logged", logged: { status: "unknown" } });
    const review = (action: string) => readDecisionReviews([{ ref: "d0", action, reason: "Effort increased.", evidenceIndexes: [0] }],
      [{ ...history(true), ref: "d0" }], true)[0];
    expect(review("adjust")).toMatchObject({ action: "adjust", delivery: "logged", logged: { status: "unknown" } });
    expect(review("progress")?.action).toBe("unknown");
    head.unavailable[0]!.from = week;
    expect(history(false).delivery).toBe("stated absence");
  });

  it("DC-K4: a new dose supersedes an older week, not another rep range due alongside it", () => {
    const lift = { ...decision, modality: "strength", metric: "movement", slug: "back-squat-high-bar", sets: 3, minimum: 2 };
    const first = { ref: "a", weekStart: week, decision: { ...lift, reps: 5 }, logged: { status: "fulfilled", value: 2 } };
    const second = { ref: "b", weekStart: week, decision: { ...lift, reps: "8-10" }, logged: { status: "partial", value: 1 },
      evidence: [{ date: week, basis: "measured", lift: lift.slug, kg: 75, reps: 8 }] };
    const prior = { ...first, ref: "old", weekStart: "2027-01-11", decision: { ...lift, reps: 4 } };
    const advice = { ref: "b", action: "adjust", reason: "Repeat the longer sets.", evidenceIndexes: [0] };
    for (const history of [[prior, first, second], [second, first, prior]]) {
      expect(readDecisionReviews([advice], history, true)).toMatchObject([
        { decision: { reps: "8-10" }, action: "adjust", logged: { status: "partial" } },
        { decision: { reps: 5 }, action: "unknown" },
      ]);
    }
  });

  it.each(["run", "bike"] as const)("DC-K4: keeps each %s effort with its own clock when reviewing two sessions on the same day", (modality) => {
    const head = structuredClone(headOf(roadmap.roadmap));
    head.intents[0]!.commitments = [{ ...decision, modality, metric: "sessions", minimum: 2 }];
    const sport = modality === "run" ? "running" : "cycling";
    const activities = [
      { garmin_activity_id: 53431, sport, started_at: `${week}T08:00:00Z`, distance_m: 5000, duration_s: 2100, summary: { movingDuration: 1800, directWorkoutRpe: 40 } },
      { garmin_activity_id: 53432, sport, started_at: `${week}T17:00:00Z`, distance_m: 5000, duration_s: 2100, summary: { directWorkoutRpe: 90 } },
    ];
    for (const garmin_activities of [activities, activities.toReversed()]) {
      const raw = { exported_at: "2027-01-24T22:00:00Z", garmin_activities };
      const history = decisionHistory({ revisions: [head] }, "2027-01-25", "2027-01-24", [], fusedSessionsWithSources(raw), raw);
      const [review] = readDecisionReviews([{ ref: "d0", action: "adjust", reason: "Repeat with comparable timing.", evidenceIndexes: [3, 0, 2, 1] }],
        [{ ...history[0], ref: "d0" }]);
      const evidence = review?.evidence ?? [];
      const pair = (rpe: number) => {
        const ref = evidence.find((item) => item.basis === "stated" && item.rpe === rpe)?.sessionRef;
        expect(ref).toBeDefined();
        return evidence.filter((item) => item.sessionRef === ref && item.basis === "measured");
      };
      expect(pair(4)).toMatchObject([{ seconds: 1800, timeBasis: "moving" }]);
      expect(pair(9)).toMatchObject([{ seconds: 2100, timeBasis: "recorded" }]);
      expect(JSON.stringify(evidence)).not.toMatch(/53431|53432/);
    }
  });

  it("keeps fractional measurements from completed activities when resolving a review", () => {
    const measured = { date: week, basis: "measured", distanceM: 1512.5, seconds: 1250.3 };
    const history = [{ ref: "swim", weekStart: week, decision: { ...decision, modality: "swim", metric: "longestMetres" },
      logged: { status: "fulfilled", value: measured.distanceM }, evidence: [measured] }];
    expect(readDecisionReviews([{ ref: "swim", action: "continue", reason: "Comparable distance.", evidenceIndexes: [0] }], history))
      .toMatchObject([{ action: "continue", evidence: [measured] }]);
    const progress = [{ ref: "swim", action: "progress", reason: "Pace improved.", evidenceIndexes: [0] }];
    expect(readDecisionReviews(progress, history, true)[0]?.action).toBe("progress");
    expect(readDecisionReviews(progress, [{ ...history[0], logged: { status: "partial", value: 45 } }], true)[0]?.action).toBe("unknown");
    expect(readDecisionReviews(progress, [{ ...history[0], evidence: [{ date: week, basis: "stated", source: "session", rpe: 4 }] }], true)[0]?.action).toBe("unknown");
  });

  it("held out: isolates the named lift and day and keeps the latest unanswered review unknown", () => {
    const head = structuredClone(headOf(roadmap.roadmap));
    head.intents[0]!.commitments = [{ ...decision, modality: "strength", metric: "movement", slug: "press", day: "Mon", minimum: 1 }];
    const sessions = [week, "2027-01-19", "2027-01-25"].map((day) =>
      ({ day, date: day, modality: "strength" as const, minutes: 25, session: { id: day, session_rpe: day === week ? "6" : null } }));
    const history = decisionHistory({ revisions: [head] }, "2027-02-01", "2027-01-31", [], sessions, {
      set_logs: ["press", "row"].map((slug) => ({ session_id: week, movement: { slug }, reps: 7, weight_kg: 32 })),
    }).map((row, i) => ({ ...row, ref: `d${i}` }));
    expect(history[0]?.evidence).toEqual([{ date: week, basis: "stated", source: "session", rpe: 6 },
      { date: week, basis: "measured", lift: "press", reps: 7, kg: 32 }]);
    expect(readDecisionReviews([{ ref: "d0", action: "progress", reason: "Earlier work.", evidenceIndexes: [1] }], history, true))
      .toMatchObject([{ weekStart: "2027-01-25", action: "unknown", logged: { status: "unknown" } }]);
  });
});
