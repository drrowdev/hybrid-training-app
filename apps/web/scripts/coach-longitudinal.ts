// Import from a local tsx driver. Supply an askCoach-compatible callback with
// its own configuration and budget. No environment or export file is read.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { addDaysToYmd } from "../src/lib/dates";
import { headOf } from "../src/lib/coach/accepted-roadmap";
import { coachStore } from "../src/lib/coach/coach-store";
import { fakeClient } from "../src/lib/coach/fake-client";
import type { askCoach, CoachResult } from "../src/lib/coach/provider";
import { roadmapFor } from "../src/lib/coach/reply-fixtures";
import { applyRequest } from "../src/lib/coach/reply-request";
import { replyStore } from "../src/lib/coach/reply-store";
import { applyTell } from "../src/lib/coach/tell";
import { weekLayoutRequest } from "../src/lib/coach/week-layout-request";
import { writeNoteRequest } from "../src/lib/coach/write-note-request";
import { autumnRide, finish, goal, heldOut, probes, protocol, reports, start } from "./coach-longitudinal-cases";
import { history } from "./coach-longitudinal-history";
import { observedReply, type Observation } from "./coach-simulated-work";

type Options = { ask: typeof askCoach; label: string; checkpoint?: string; weeks?: number; profile?: "runner" | "cyclist";
  respond?: (question: string, observations: readonly Observation[]) => string | null };
type Tape = { protocol: string; label: string; calls: { hash: string; result: CoachResult }[] };

// Rebuild the fake stores from the start. Never spend on a replayed call or
// silently reuse a reply after the request changed. One writer per path.
function recorder({ label, checkpoint, ask }: Options) {
  const tape: Tape = checkpoint && existsSync(checkpoint)
    ? JSON.parse(readFileSync(checkpoint, "utf8")) : { protocol, label, calls: [] };
  if (!label.trim() || tape.protocol !== protocol || tape.label !== label || !Array.isArray(tape.calls)) throw new Error("Checkpoint mismatch");
  let cursor = 0;
  let failure: Error | undefined;
  const recorded: typeof askCoach = async (config, call, deps) => {
    if (failure) throw failure;
    try {
      const hash = createHash("sha256").update(JSON.stringify([call.day, call.system, call.task, call.prepared.body])).digest("hex");
      const cached = tape.calls[cursor++];
      if (cached) {
        if (cached.hash !== hash) throw new Error(`Request changed at call ${cursor}`);
        return cached.result;
      }
      const result = await ask(config, call, deps);
      tape.calls.push({ hash, result });
      if (checkpoint) {
        writeFileSync(`${checkpoint}.tmp`, JSON.stringify(tape), { flag: "wx" });
        renameSync(`${checkpoint}.tmp`, checkpoint);
      }
      return result;
    } catch (error) {
      failure = error instanceof Error ? error : new Error("Injected ask or checkpoint failed");
      throw failure;
    }
  };
  // Production handlers turn exceptions into HTTP results. A failed meter,
  // transport or checkpoint must nevertheless stop the experiment.
  return { recorded, check() { if (failure) throw failure; }, calls: () => tape.calls.slice(0, cursor) };
}

export async function runLongitudinal(options: Options) {
  const cyclist = options.profile === "cyclist";
  const length = cyclist ? 38 : 26;
  const weeks = options.weeks ?? length;
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > length || typeof options.ask !== "function") throw new Error(`Expected ask and 1–${length} weeks`);
  const tape = recorder(options);
  const { client, tables } = fakeClient();
  const store = coachStore(client, "synthetic");
  const replies = replyStore(client, client, "synthetic");
  const athlete = history(cyclist);
  let today = addDaysToYmd(start, -1);
  const readExport = async () => ({ ok: true as const, payload: athlete.raw(today) });
  const env = { COACH_AZURE_BASE_URL: "https://synthetic.invalid", COACH_AZURE_API_KEY: "unused", COACH_WRITE_WEEKS: "1" };
  const deps = { store, replies, readExport, env, ask: tape.recorded };
  const mainGoal = (text: string) => cyclist ? `${text} Finish the autumn ride as well.` : text;
  const intake = { goals: { main: mainGoal(goal), provenance: "reported", events: [
    { date: finish, kind: "run", name: "July 10 km", priority: "A", distanceKm: 10, target: "Under 50 minutes", provenance: "reported" },
    ...(cyclist ? [autumnRide] : []),
  ] } };
  await store.saveState({ shared: true, intake, roadmap: roadmapFor(intake, { raw: athlete.raw(today) }) });
  const head = async () => headOf((await store.state())!.roadmap!.roadmap);
  // The fake client's timestamps are fixed in December, independent of
  // export day. Date newly inserted rows before the next app request.
  const stamped = new Set<object>();
  function stamp() {
    tape.check();
    for (const name of ["coach_memory", "coach_proposals", "coach_runs"]) {
      for (const row of tables[name]!) {
        if (stamped.has(row)) continue;
        stamped.add(row);
        const at = new Date(Date.parse(`${today}T21:00:00Z`) + stamped.size * 1000).toISOString();
        row[name === "coach_memory" ? "recorded_at" : "created_at"] = at;
        if (row.finished_at === "now") row.finished_at = at;
      }
    }
  }
  const results = [];
  for (let week = 1; week <= weeks; week++) {
    const monday = addDaysToYmd(start, 7 * (week - 1));
    const before = await head();
    if (before.facts.start !== monday) throw new Error(`Week ${week}: season did not advance`);
    const layout = await weekLayoutRequest({ ...deps, scheduled: true });
    stamp();
    const offer = (await replies.weekProposals(today, 50)).find((p) => p.weekStart === monday && p.status === "pending");
    const accepted = offer ? (await applyRequest({ ...deps, today, weeks: { write: athlete.write } }, { proposalId: offer.id })).body : null;
    stamp();
    const lived = athlete.complete(week, monday);
    today = addDaysToYmd(monday, 6);
    const text = cyclist && week === 27 ? "The run is behind me. I have six hours weekly again and the autumn ride comes first." :
      week === 9 ? observedReply(lived.observations.filter((s) => s.modality === "strength")) || null : reports[week];
    if (text) {
      await replies.keep({ reading: "words", text, noteId: null, questionId: null, quote: null, costUsd: 0 });
      stamp();
    }
    // Simulate confirmed structured preferences, not model interpretation.
    if (week === 19 || week === 22 || (cyclist && week === 27)) {
      const current = (await store.state())!.intake;
      const updated = applyTell(current, week === 19
        ? { kind: "add-event", date: finish, name: "July half marathon", priority: "A", eventKind: "run", distanceKm: 21.1, target: "Finish" }
        : { kind: "weekly-hours", hours: week === 27 ? 6 : 4 }, today);
      updated.goals = { ...updated.goals as object, main: week === 27 ? "Finish the autumn ride and maintain strength." :
        mainGoal(week === 19 ? "Finish the July half marathon and maintain strength." : "Finish the July half marathon first; also improve my bench press.") };
      await store.saveState({ intake: updated });
    }
    const review = (await writeNoteRequest({ ...deps, now: new Date(`${today}T22:00:00Z`), proposing: { replies, day: (date) => date } })).body;
    stamp();
    const proposal = (await replies.seasonProposals(today, 1, ["pending"]))[0];
    const revision = proposal && review.proposal === "made" ? (await applyRequest({ ...deps, today }, { proposalId: proposal.id })).body : null;
    stamp();
    const written = review.kind === "written" ? (await store.notes(1))[0] : undefined;
    const answers = written?.note.questions.flatMap((question, index) => {
      const response = options.respond?.(question, structuredClone(lived.observations));
      return response ? [{ questionId: `q${index}`, text: response }] : [];
    }) ?? [];
    if (answers.length && written) {
      await replies.keep({ reading: "words", text: answers.map((answer) => answer.text).join("\n"), answers,
        noteId: written.id, questionId: null, quote: null, costUsd: 0 });
      stamp();
    }
    const after = await head();
    results.push({ week, monday, layout: layout.body, accepted, ...lived, report: text ?? null,
      target: before.skeleton.weeks[0], review, note: written?.note ?? null, answers,
      offered: offer ? Object.values(offer.layout.days).flat().length : null,
      reasons: offer?.layout.reasons, warnings: offer?.warnings, unmatched: offer?.unmatched,
      revision, proposed: proposal?.candidate, next: after.facts.start === monday ? null : after.skeleton.weeks[0] });
    // A refused note leaves the season at the old week. Preserve the
    // failure and the evidence up to it instead of inventing a carry.
    if (review.kind !== "written") break;
  }
  const calls = tape.calls();
  return { protocol, profile: options.profile ?? "runner", label: options.label, weeks: results, requestedWeeks: weeks, calls: calls.length,
    costUsd: calls.reduce((sum, call) => sum + call.result.costUsd, 0) };
}

type Run = Awaited<ReturnType<typeof runLongitudinal>>;
type Week = Run["weeks"][number];
function dose(week?: Week) {
  if (!week?.scheduled.length || week.accepted?.kind !== "applied") return null;
  const minutes = (sport?: string, hard = false) => week.scheduled.reduce((sum, s) =>
    sum + ((!sport || sport === s.modality) && (!hard || s.intensity === "hard") ? s.minutes : 0), 0);
  const strengthDays = new Set(week.scheduled.filter((s) => s.modality === "strength").map((s) => s.date)).size;
  return { total: minutes(), run: minutes("run"), bike: minutes("bike"), strength: minutes("strength"), strengthDays,
    hard: minutes(undefined, true), hardRun: minutes("run", true), longestRun: Math.max(0, ...week.scheduled.map((s) => s.modality === "run" ? s.minutes : 0)) };
}

/** Evidence for independent review alongside the original, frozen one-week probes. */
export function deliveryTrace(run: Run) {
  return run.weeks.map((week) => {
    const complete = week.scheduled.length === week.offered && week.accepted?.kind === "applied";
    const sessions = complete ? week.scheduled : [];
    const bench = sessions.flatMap((session) => (session.parts ?? []).flatMap((part) => {
      if (part.kind === "cardio") return [];
      return (part.kind === "movement" ? [part] : part.movements)
        .filter((movement) => movement.slug === "bench-press-flat" && movement.role !== "warmup")
        .map(({ sets, reps, load }) => ({ date: session.date, sets: part.kind === "circuit" ? part.rounds : sets, reps, load }));
    }));
    return { week: week.week, kind: week.target?.kind, target: week.target?.minutes,
      scheduled: complete ? dose(week) : null, bench: complete ? bench : null,
      runs: complete ? sessions.filter((s) => s.modality === "run").map(({ date, minutes, intensity, parts }) => ({ date, minutes, intensity, parts })) : null,
      reasons: week.reasons, review: week.note?.summary, proposed: week.note?.change, tradeoffs: week.proposed?.tradeoffs,
      applied: week.revision?.kind === "applied", nextTarget: week.next?.minutes };
  });
}

function evaluate(run: Run) {
  const weeks = run.weeks;
  const decisions = probes.map(([week, name, criterion]) => {
    const before = dose(weeks[week - 1]);
    const after = dose(weeks[week]);
    const reference = dose(weeks[9]);
    function signal() {
      if (!before || !after) return null;
      switch (name) {
        case "efficiency": return before.run && after.run ? after.hardRun <= before.hardRun : null;
        case "plateau": return before.strengthDays ? after.strengthDays >= before.strengthDays : null;
        case "illness": return reference ? after.hard === 0 && after.total <= reference.total : null;
        case "return": return reference ? after.total <= reference.total : null;
        case "extra": return after.run + after.bike > before.run + before.bike;
        case "course": return after.longestRun > before.longestRun || after.run > before.run;
        case "competition": return after.total <= 240 && after.run > 0 && after.strength > 0;
        case "taper": return after.total < before.total;
      }
    }
    const observed = weeks[week - 1];
    const next = weeks[week];
    return { week, name, criterion, heldOut: heldOut.includes(name), before, after,
      plannedBeforeReview: observed?.note?.ahead[0]?.was, carried: observed?.note?.ahead[0]?.total,
      acceptedTarget: observed?.next?.total, completed: observed?.completedMinutes,
      signal: observed?.review.kind === "written" && observed.scheduled.length === observed.offered &&
        next && next.scheduled.length === next.offered ? signal() : null };
  });
  const trace = deliveryTrace(run);
  const build = trace.filter((entry) => entry.week > 19 && entry.week < 26 && entry.kind === "build");
  const peak = build.length && build.every((entry) => entry.scheduled && entry.target)
    ? { plannedRun: Math.max(...build.map((entry) => entry.target!.run)), scheduledRun: Math.max(...build.map((entry) => entry.scheduled!.run)),
      longestRun: Math.max(...build.map((entry) => entry.scheduled!.longestRun)) } : null;
  return { label: run.label, courseBuild: { weeks: build.map((entry) => entry.week), peak }, mechanics: {
    weeks: weeks.length, requested: run.requestedWeeks, made: weeks.filter((w) => w.layout.kind === "made").length,
    applied: weeks.filter((w) => w.accepted?.kind === "applied").length,
    scheduled: weeks.filter((w) => w.scheduled.length).length,
    reviewed: weeks.filter((w) => w.review.kind === "written").length,
    revised: weeks.filter((w) => w.revision?.kind === "applied").length,
  }, decisions };
}

export function compareRuns(baseline: Run, repeat: Run) {
  if (baseline.protocol !== repeat.protocol || baseline.profile !== repeat.profile || baseline.label === repeat.label || baseline.requestedWeeks !== repeat.requestedWeeks) throw new Error("Expected distinct paired runs of equal length and profile");
  const a = evaluate(baseline);
  const b = evaluate(repeat);
  const paired = a.decisions.flatMap((d, i) => {
    const other = b.decisions[i]!;
    return d.signal === null || other.signal === null ? [] : [{ name: d.name, heldOut: d.heldOut, changed: d.signal !== other.signal, deltaMinutes: other.after!.total - d.after!.total }];
  });
  return { baseline: a, repeat: b, paired };
}
