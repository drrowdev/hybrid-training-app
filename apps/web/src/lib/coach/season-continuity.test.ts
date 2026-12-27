import { afterEach, expect, it, vi } from "vitest";
import { history } from "../../../scripts/coach-longitudinal-history";
import { addDaysToYmd } from "../dates";
import { headOf } from "./accepted-roadmap";
import { coachStore } from "./coach-store";
import type { Conversation } from "./conversation";
import { fakeClient } from "./fake-client";
import type { askCoach } from "./provider";
import { roadmapFor } from "./reply-fixtures";
import { applyRequest } from "./reply-request";
import { replyStore } from "./reply-store";
import { proposeSeason } from "./season-proposal";
import { syntheticRaceReply } from "./synthetic-athlete";
import { applyTell } from "./tell";
import { weekLayoutRequest } from "./week-layout-request";
import { writeNoteRequest } from "./write-note-request";

// Fixed before replay: dates and doses are not derived from the roadmap, its audit or the generated layout.
const weeks = [
  ["2027-01-18", "2027-01-20", "2027-01-22", 45, 35],
  ["2027-01-25", "2027-01-27", "2027-01-29", 40, 35],
  ["2027-02-01", "2027-02-03", "2027-02-05", 50, 35],
  ["2027-02-08", "2027-02-10", "2027-02-12", 45, 40],
  ["2027-02-15", "2027-02-17", "2027-02-19", 55, 35],
  ["2027-02-22", "2027-02-24", "2027-02-26", 45, 30],
  ["2027-03-01", "2027-03-03", "2027-03-05", 25, 15],
] as const;
const trip = "I missed Wednesday's ride while travelling. I'm home now and the trip is over.";
const fatigue = "I missed Wednesday's ride because I was exhausted. I'm still unusually tired.";
const question = "What stopped the Friday run?";
const initial = "I stopped at the steep hill.";
const corrected = "Correction: I stopped at the flat footbridge, before the hill.";
const nextCheck = { weekStart: "2027-02-22", criterion: "Compare effort on the flat approach before extending the run." };
const change = {
  summary: "Keep a short run and check effort on the flat section.",
  commitments: [{ modality: "run", metric: "minutes", minimum: 25, timing: "weekly", from: "2027-01-25", until: "2027-01-31",
    why: "Keep an easy comparison after the missed ride.", expected: "Repeatable easy effort.", review: "Compare flat running effort." }],
  followUps: [{ modality: "run", weekStart: "2027-01-25", criterion: "If easy effort rises, reconsider the next run." }],
};
const limit = { modality: "run", maxMinutes: 25, from: "2027-01-29", until: "2027-01-29" } as const;
const closed = { modality: "bike", from: "2027-02-10", until: "2027-02-10" } as const;
const avoid = { label: "outdoor riding", slugs: ["bike-outdoor-easy"], from: "2027-02-01", until: "2027-02-06" };
const env = { COACH_AZURE_BASE_URL: "https://synthetic.invalid", COACH_AZURE_API_KEY: "unused", COACH_WRITE_WEEKS: "1" };
const cardio = (modality: "bike" | "run", minutes: number, slug = modality === "bike" ? "bike-outdoor-easy" : "run-easy-z2") => ({
  modality, minutes, intensity: "easy", title: modality === "bike" ? "Easy ride" : "Flat run",
  parts: [{ kind: "cardio", slug, intensity: "z2", intervals: [{ label: "Steady", effort: "easy", seconds: minutes * 60 }] }],
});

type Arm = { reason: string; restricted: boolean; correct: boolean; interrupt?: boolean; shortWeek?: boolean; indoors?: boolean };

afterEach(() => vi.useRealTimers());

async function replay({ reason, restricted, correct, interrupt, shortWeek, indoors }: Arm) {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { client, tables } = fakeClient();
  const store = coachStore(client, "synthetic");
  const replies = replyStore(client, client, "synthetic");
  const athlete = history();
  const intake = { goals: { main: "Maintain running alongside cycling.", events: [
    { date: "2027-03-07", kind: "ride", name: "Spring circuit", priority: "A", provenance: "reported" },
  ] } };
  let today = "2027-01-17";
  await store.saveState({ intake, shared: true, roadmap: roadmapFor(intake, { raw: athlete.raw(today) }) });
  const head = async () => headOf((await store.state())!.roadmap!.roadmap);
  const stamped = new Set<object>();
  // The fake client uses a fixed December clock. Stamp new records in order, never backdate later answers.
  function stamp() {
    for (const name of ["coach_runs", "coach_proposals", "coach_memory"]) {
      for (const row of tables[name]!) {
        if (stamped.has(row)) continue;
        stamped.add(row);
        const at = new Date(Date.parse(`${today}T18:00:00Z`) + stamped.size * 1000).toISOString();
        row[name === "coach_memory" ? "recorded_at" : "created_at"] = at;
        if (row.finished_at === "now") row.finished_at = at;
      }
    }
  }
  const say = async (text: string, noteId: string | null = null) => {
    await replies.keep({ reading: "words", text, noteId, questionId: noteId ? "q0" : null, quote: null, costUsd: 0 });
    stamp();
  };
  const watch: Record<string, unknown>[] = [];
  function observed(date: string, sport: string, minutes: number, distance_m: number, rpe: number) {
    watch.push({ garmin_activity_id: 65000 + watch.length, started_at: `${date}T08:00:00Z`, sport,
      duration_s: minutes * 60, distance_m, summary: { directWorkoutRpe: rpe * 10 } });
  }
  const readExport = async () => {
    const raw = athlete.raw(today);
    const seed: Record<string, unknown> = raw;
    if (!Array.isArray(seed.garmin_activities)) throw new Error("Missing synthetic history");
    return { ok: true as const, payload: { ...raw,
      garmin_activities: [...seed.garmin_activities, ...watch],
      planned_sessions: raw.planned_sessions.map((row) => row.date === "2027-01-20" && today >= row.date
        ? { ...row, skipped_at: "2027-01-20T21:00:00Z" } : row),
    } };
  };
  const due: Record<string, Conversation["yourEarlierNotes"][number] | undefined> = {};
  let previousLayout: unknown;
  let checkIn = "";
  for (const [monday, rideDate, runDate, bike, run] of weeks) {
    vi.setSystemTime(`${today}T22:00:00Z`);
    expect((await head()).facts.start).toBe(monday);
    const layouts: string[] = [];
    const reviews: string[] = [];
    const revisions: string[] = [];
    const ask: typeof askCoach = async (_, { prepared }) => {
      const { body, manifest } = prepared;
      const kind = JSON.parse(body).brief.kind;
      let answer: unknown;
      if (kind === "week-layout") {
        layouts.push(body);
        // The first offer is identical in both arms. Only a real correction request gets the alternate slot or duration.
        const retry = layouts.length > 1;
        const day = retry && monday === "2027-02-08" ? "Thu" : "Wed";
        const shorter = retry && (monday === "2027-01-25" || monday === "2027-02-15");
        const trainer = retry && monday === "2027-02-01" ? "bike-indoor-z2" : undefined;
        answer = { days: { [day]: [cardio("bike", bike, trainer)], Fri: [cardio("run", shorter ? 25 : run)] },
          departures: [{ guideline: "event-practice", why: "Repeat the easy route and compare effort this weekend." }],
          reasons: ["Separate the ride and run."], ...syntheticRaceReply(body) };
      } else if (kind === "weekly-note") {
        reviews.push(body);
        answer = interrupt && monday === "2027-02-01" && reviews.length === 1 ? {} : {
          summary: "Review the work recorded.", questions: monday === "2027-01-25" ? [question] : [],
          change: monday === "2027-01-18" ? change : null, suggestion: null, ...syntheticRaceReply(body),
          ...(monday === "2027-01-25" && { decisionReviews: [{ ref: "d0", action: "adjust", reason: "Check the shorter outing.",
            evidenceIndexes: [0, 1], nextCheck }] }),
        };
      } else {
        revisions.push(body);
        answer = { id: "short-run", phases: [] };
      }
      return { text: JSON.stringify(answer), manifest, costUsd: 0, requestId: null, inputTokens: 1, outputTokens: 1 };
    };
    const deps = { store, replies, readExport, env, ask };
    const count = () => athlete.raw(today).planned_sessions.length;
    const previous = count();
    const proposal = await weekLayoutRequest({ ...deps, scheduled: true });
    stamp();
    expect(proposal.body, monday).toMatchObject({ kind: "made" });
    const [offer] = await replies.weekProposals(today, 1, ["pending"]);
    expect(offer?.weekStart).toBe(monday);
    expect(count()).toBe(previous);
    const capped = restricted && monday === "2027-01-25";
    const moved = restricted && monday === "2027-02-08";
    const stationary = indoors && monday === "2027-02-01";
    const expectedRide = moved ? "2027-02-11" : rideDate;
    const tight = shortWeek && monday === "2027-02-15";
    const expectedRun = capped || tight ? 25 : run;
    const answer = { question, theyAnswered: [correct ? { on: "2027-02-07", text: corrected } : { on: "2027-01-31", text: initial }] };
    const priorCheck = (conversation?: Conversation) => conversation?.yourEarlierNotes.find((entry) => entry.writtenOn === "2027-01-31");
    for (const body of layouts) {
      const { brief, limitations } = JSON.parse(body);
      const week = brief.training.week;
      expect(limitations.items).toMatchObject(stationary ? [{ label: avoid.label, slugs: avoid.slugs }] : []);
      expect(week.weekStart).toBe(monday);
      expect(week.statedWeeklyMinutes).toBe(tight ? 80 : undefined);
      expect(week.sessionLimits ?? []).toEqual(capped ? [{ ...limit, days: ["Fri"] }] : []);
      expect(week.cannot ?? {}).toEqual(moved ? { Wed: ["bike"] } : {});
      if (previousLayout) expect(week.lastWeek).toMatchObject(previousLayout);
      else expect(body).not.toContain(reason);
      if (monday <= "2027-02-01") expect(body).not.toContain(corrected);
      if (monday === "2027-01-25") {
        expect(body).not.toContain(initial);
        expect(week).toMatchObject({ decisions: change.commitments, followUps: { observeDuringPlannedWork: change.followUps },
          conversation: { theyWrote: [{ text: reason }] } });
      }
      if (monday === "2027-02-01") {
        expect(priorCheck(week.conversation)?.asked).toEqual([{ question, theyAnswered: [{ on: "2027-01-31", text: initial }] }]);
        expect(week.decisionHistory).toMatchObject([{ weekStart: "2027-01-25", logged: { value: 19 }, scheduled: { value: restricted ? 25 : 35 } }]);
      }
      if (monday === "2027-02-08") expect(priorCheck(week.conversation)?.asked).toEqual([answer]);
      if (monday === nextCheck.weekStart) due.writer = priorCheck(week.conversation);
    }
    expect(layouts).toHaveLength(capped || moved || stationary || tight ? 2 : 1);
    const id = offer!.id;
    const approve = () => applyRequest({ ...deps, today, weeks: { write: athlete.write } }, { proposalId: id });
    if (interrupt && monday === "2027-02-01") {
      const failed = await applyRequest({ ...deps, today, weeks: { write: async () => ({ status: "failed" }) } }, { proposalId: id });
      expect(failed.body.kind).toBe("failed");
      expect((await replies.weekProposal(id))?.status).toBe("pending");
      expect(count()).toBe(previous);
    }
    expect((await approve()).body.kind).toBe("applied");
    stamp();
    expect((await approve()).body.kind).toBe("decided");
    expect((await replies.weekProposal(id))?.status).toBe("approved");
    const rows = athlete.raw(today).planned_sessions.slice(previous);
    expect(rows[0]?.prescription.items[0]?.movementSlug).toBe(stationary ? "bike-indoor-z2" : "bike-outdoor-easy");
    expect(rows).toMatchObject(([[expectedRide, "bike", bike], [runDate, "run", expectedRun]] as const).map(([date, modality, minutes]) => ({
      date, prescription: { meta: { coachSession: { proposalId: id, modality, minutes } },
        items: [{ kind: "cardio_z2", meta: { modality, intervals: [{ target: { seconds: minutes * 60 } }] } }] },
    })));

    today = addDaysToYmd(monday, 6);
    vi.setSystemTime(`${today}T22:00:00Z`);
    // A skipped ride and a partial run, recorded independently of the prescription and its completion flag.
    const didRide = monday === "2027-01-18" ? 0 : bike;
    const didRun = monday === "2027-01-25" ? 19 : run;
    if (didRide) observed(expectedRide, "cycling", didRide, didRide * 400, 4);
    observed(runDate, "running", didRun, didRun * 175, 6);
    if (monday === "2027-01-18") {
      await say(reason);
      if (restricted) {
        const current = (await store.state())!.intake;
        await store.saveState({ intake: applyTell(applyTell(current, { kind: "session-limit", ...limit }, today),
          { kind: "unavailable", ...closed }, today) });
      }
    }
    if (monday === "2027-02-01") {
      if (correct) await say(corrected, checkIn);
      for (let n = 0; n < 245; n++) await say(`Unrelated message ${n}`);
    }
    if (indoors && monday === "2027-01-25") {
      await store.saveState({ intake: applyTell((await store.state())!.intake, { kind: "avoid", ...avoid }, today) });
    }
    if (shortWeek && (monday === "2027-02-08" || tight)) {
      await store.saveState({ intake: applyTell((await store.state())!.intake,
        tight ? { kind: "clear-weekly-hours" } : { kind: "weekly-hours", hours: 80 / 60 }, today) });
    }
    const note = async () => {
      const result = await writeNoteRequest({ ...deps, now: new Date(), proposing: { replies, day: String } });
      stamp();
      return result.body;
    };
    if (interrupt && monday === "2027-02-01") {
      const before = await head();
      expect(await note()).toMatchObject({ kind: "failed", code: "not_read" });
      expect(await head()).toEqual(before);
    }
    const review = await note();
    expect(review, monday).toMatchObject({ kind: "written" });
    expect(reviews).toHaveLength(interrupt && monday === "2027-02-01" ? 2 : 1);
    const layout = { weekStart: monday, week: { bike: { layout: bike, did: didRide }, run: { layout: expectedRun, did: didRun } },
      calendar: [{ date: expectedRide, modality: "bike", fromLayout: true, minutes: bike, status: didRide ? "scheduled" : "skipped" },
        { date: runDate, modality: "run", fromLayout: true, minutes: expectedRun, status: "scheduled" }] };
    for (const body of reviews) {
      const weekly = JSON.parse(body).brief.training.weekly;
      expect(weekly.layout, monday).toMatchObject(layout);
      expect(weekly.lived).toMatchObject([{ weekStart: monday, didTotal: didRide + didRun }]);
      expect(weekly.statedWeeklyMinutes).toBe(shortWeek && monday === "2027-02-08" ? 80 : undefined);
      if (monday === "2027-01-18") expect(weekly.conversation.theyWrote).toMatchObject([{ on: today, text: reason }]);
      if (monday === "2027-02-01") expect(priorCheck(weekly.conversation)?.asked).toEqual([answer]);
      if (monday === nextCheck.weekStart) due.review = priorCheck(weekly.conversation);
      if (monday === "2027-01-25") {
        expect(body).not.toContain(initial);
        expect(weekly.answeredChanges).toMatchObject([{ change: change.summary, answer: "accepted" }]);
        expect(weekly.followUps).toEqual(change.followUps);
        expect(weekly.decisionHistory).toMatchObject([{ weekStart: monday, decision: change.commitments[0],
          scheduled: { value: expectedRun }, logged: { value: 19, status: "partial" }, delivery: "logged",
          evidence: [{ date: runDate, basis: "stated", rpe: 6 }, { date: runDate, basis: "measured", distanceM: 3325, seconds: 1140 }] }]);
      }
    }
    const [written] = await store.notes(1);
    expect(written?.note.asOf).toBe(today);
    if (monday === "2027-01-18") {
      expect(review.proposal).toBe("made");
      expect(revisions).toHaveLength(1);
      const training = JSON.parse(revisions[0]!).brief.training;
      expect(training.weeklyAdjustment).toEqual(change);
      expect(training.roadmap.revising).toMatchObject({ conversation: { theyWrote: [{ text: reason }] }, lived: [{ weekStart: monday, didTotal: 35 }] });
      expect(training.roadmap.sessionLimits ?? []).toEqual(restricted ? [limit] : []);
      expect(training.roadmap.unavailable ?? []).toMatchObject(restricted ? [closed] : []);
      const [pending] = await replies.seasonProposals(today, 1, ["pending"]);
      expect((await head()).intents.flatMap((phase) => phase.commitments ?? [])).toEqual([]);
      expect((await applyRequest({ ...deps, today }, { proposalId: pending!.id })).body.kind).toBe("applied");
      stamp();
      expect((await head()).intents.flatMap((phase) => phase.commitments ?? [])).toMatchObject(change.commitments);
    } else expect(revisions).toEqual([]);
    if (monday === "2027-01-25") {
      expect(written?.note.decisionReviews).toMatchObject([{ nextCheck, logged: { value: 19 },
        evidence: [{ date: runDate, rpe: 6 }, { date: runDate, distanceM: 3325, seconds: 1140 }] }]);
      checkIn = written!.id;
      await say(initial, checkIn);
    }
    previousLayout = layout;
    if (today === "2027-03-07") {
      expect(written?.note.ahead).toEqual([]);
      expect(await note()).toEqual({ kind: "nothing_new" });
      expect((await weekLayoutRequest({ ...deps, scheduled: true })).body.kind).toBe("nothing_new");
      expect(reviews).toHaveLength(1);
      expect(await store.notes(10)).toHaveLength(7);
      expect(await replies.weekProposals("2027-01-17", 10, ["approved"])).toHaveLength(7);
      expect(count()).toBe(14);
    }
  }
  return due;
}

const base: Arm = { reason: trip, restricted: true, correct: true };
it.each([
  ["resolved travel", base],
  ["ongoing fatigue", { ...base, reason: fatigue }],
  ["open dates", { ...base, restricted: false }],
  ["temporary movement limitation", { ...base, indoors: true }],
  ["temporary weekly ceiling", { ...base, shortWeek: true }],
  ["interrupted write and review", { ...base, interrupt: true }],
] as const)("DC-K4 / DC-R3: weekly decisions through the last event, held out: %s", async (_, arm) => {
  await replay(arm);
});

it.each([true, false])("DC-R3: a due review retains its evidence and latest answer beyond recent chat (corrected: %s)", async (correct) => {
  const due = await replay({ ...base, correct });
  const expected = {
    writtenOn: "2027-01-31", decisionReviews: [{ nextCheck, logged: { status: "partial", value: 19 },
      evidence: [{ date: "2027-01-29", rpe: 6 }, { date: "2027-01-29", distanceM: 3325, seconds: 1140 }] }],
    asked: [{ question, theyAnswered: [correct ? { on: "2027-02-07", text: corrected } : { on: "2027-01-31", text: initial }] }],
  };
  expect(due).toMatchObject({ writer: expected, review: expected });
});

it("DC-K4 / DC-R3: follow a lighter middle ride through approval, the calendar and a partial effort in the next review", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { client } = fakeClient();
  const store = coachStore(client, "synthetic");
  const replies = replyStore(client, client, "synthetic");
  const athlete = history(true);
  const intake = { goals: { main: "Ride a spring circuit.", events: [
    { date: "2027-03-07", kind: "ride", name: "Circuit", priority: "A", provenance: "reported" },
  ] } };
  let today = "2027-01-17";
  vi.setSystemTime(`${today}T19:00:00Z`);
  const watch: Record<string, unknown>[] = [];
  const readExport = async () => {
    const raw: Record<string, unknown> = athlete.raw(today);
    if (!Array.isArray(raw.garmin_activities)) throw new Error("Missing synthetic history");
    return { ok: true as const, payload: { ...raw, garmin_activities: [...raw.garmin_activities, ...watch] } };
  };
  const raw = (await readExport()).payload;
  const season = roadmapFor(intake, { raw });
  await store.saveState({ intake, roadmap: season, shared: true });
  const block = headOf(season.roadmap).intents[0]!;
  const proposed = await proposeSeason({ state: (await store.state())!, raw, day: String, suggestion: "Give the second week a shorter long ride.",
    ask: async ({ prepared }) => ({ text: JSON.stringify({ id: "key", phases: [{ ...block, longRide: [110, 65, 130, 145],
      targets: { ...block.targets, bike: [185, 120, 215, 230] } }] }), manifest: prepared.manifest, requestId: null, inputTokens: 1, outputTokens: 1, costUsd: 0 }) });
  if (proposed.status !== "proposed") throw new Error(proposed.status);
  const { proposalId } = await replies.keepSeason({ noteId: "review", proposal: proposed.proposal, costUsd: 0 });
  expect(athlete.raw(today).planned_sessions).toHaveLength(0);
  expect((await applyRequest({ store, replies, readExport, today }, { proposalId })).body.kind).toBe("applied");
  for (const [monday, scheduled, shorter, logged] of [
    ["2027-01-18", 110, 75, 110], ["2027-01-25", 65, 55, 42], ["2027-02-01", 130, 85, 130],
  ] as const) {
    const requests: string[] = [];
    const ask: typeof askCoach = async (_, { prepared }) => {
      requests.push(prepared.body);
      const note = JSON.parse(prepared.body).brief.kind === "weekly-note";
      const response = note ? { summary: "Review the rides.", questions: [], suggestion: null, change: null } :
        { days: { Tue: [cardio("bike", shorter)], Sat: [cardio("bike", scheduled)] }, reasons: ["Keep Friday open."] };
      return { text: JSON.stringify({ ...response, ...syntheticRaceReply(prepared.body) }),
        manifest: prepared.manifest, requestId: null, inputTokens: 1, outputTokens: 1, costUsd: 0 };
    };
    const deps = { store, replies, readExport, env, ask };
    expect((await weekLayoutRequest({ ...deps, scheduled: true })).body.kind).toBe("made");
    const brief = JSON.parse(requests[0]!).brief.training.week;
    expect(brief.plan).toMatchObject({ longRideMinutes: scheduled, longRideBasis: "coach" });
    if (monday === "2027-02-01") expect(brief.lastWeek.week.bike).toMatchObject({ layout: 120, did: 97 });
    const [offer] = await replies.weekProposals("1970-01-01", 1, ["pending"]);
    expect(offer!.weekStart).toBe(monday);
    expect(offer!.warnings.some((line) => line.includes("Strength: 0 of"))).toBe(true);
    expect((await applyRequest({ ...deps, today, weeks: { write: athlete.write } }, { proposalId: offer!.id })).body.kind).toBe("applied");
    const rows = athlete.raw(today).planned_sessions.slice(-2);
    expect(rows.map((row) => [row.date, row.prescription.meta?.coachSession?.minutes])).toEqual([
      [addDaysToYmd(monday, 1), shorter], [addDaysToYmd(monday, 5), scheduled],
    ]);
    for (const [offset, minutes] of [[1, shorter], [5, logged]] as const) {
      watch.push({ garmin_activity_id: 783000 + watch.length, sport: "cycling",
        started_at: `${addDaysToYmd(monday, offset)}T09:00:00Z`, duration_s: minutes * 60, distance_m: minutes * 350, summary: {} });
    }
    today = addDaysToYmd(monday, 6);
    vi.setSystemTime(`${today}T19:00:00Z`);
    expect((await writeNoteRequest({ ...deps, now: new Date(), proposing: { replies, day: String } })).body, today).toMatchObject({ kind: "written" });
    const reviewed = JSON.parse(requests.at(-1)!).brief.training.weekly;
    expect(reviewed.layout.week.bike).toMatchObject({ layout: scheduled + shorter, did: logged + shorter });
  }
});
