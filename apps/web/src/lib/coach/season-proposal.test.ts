import { describe, expect, it, vi } from "vitest";
import { addDaysToYmd } from "../dates";
import { headOf, phasesFrom } from "./accepted-roadmap";
import type { CoachState, RoadmapState } from "./coach-state";
import { coachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import { CoachProviderError, type CoachResult } from "./provider";
import { applyRequest, tellRequest, type ReplyDeps } from "./reply-request";
import { replyContextOf } from "./reply-context";
import { aheadOf, basisOf } from "./reply";
import { intake, intakeOf, roadmap, roadmapFor, withResponse } from "./reply-fixtures";
import { OWN_WORDS_ARE_DATA } from "./own-words";
import { parseSeasonProposal, replyStore } from "./reply-store";
import { weekChanges, REVISION_READER_SYSTEM } from "./revision-reader";
import { CHECK_REASON, DOSES_STAY, PROPOSAL_TASK_ADDENDUM, proposeSeason, refusalText, refusedProposal, reviseFromProposal, stateWith, type SeasonProposal } from "./season-proposal";
import { syntheticExport } from "./synthetic-athlete";
import { undoRequest } from "./undo-request";
import { writeWeekNote, type Ask } from "./week-run";
import { weekLayoutBrief } from "./week-layout";
import { keySessionBrief } from "./roadmap-candidate";
import { riseWarnings } from "./season-state";
import { raceDateConflict } from "./post-race";

const A = "user-a";
const SUNDAY = "2027-01-24";
const raw = syntheticExport({ asOf: SUNDAY });
const answer = (text: string, costUsd = 0.1): CoachResult => ({ text, inputTokens: 1, outputTokens: 1, costUsd, requestId: null, manifest: {} as CoachResult["manifest"] });
const CHANGE = "Ease the first phase.";

/** The season as the week's note leaves it: carried forward by the application, and the athlete not yet asked. */
async function carried(): Promise<CoachState> {
  const note = JSON.stringify({ summary: "Summary.", questions: [], suggestion: null, change: CHANGE });
  const done = await writeWeekNote({ raw, state: { intake, roadmap, shared: true }, ask: async () => answer(note, 0.04) });
  if (done.status !== "done") throw new Error(`the note was not written: ${done.status}`);
  return { intake, roadmap: done.roadmap, shared: true };
}

/** What the coach writes when it changes the first phase: whole phases, as the instructions ask. */
function reply(state: CoachState, extra: Record<string, unknown> = {}, change: (phase: ReturnType<typeof phasesFrom>[number]) => Record<string, unknown> = (phase) => ({ ...phase, objective: "Ease in.", targets: { ...phase.targets, strength: Math.round((phase.targets.strength ?? 0) / 2), run: Math.round((phase.targets.run ?? 0) / 2), swim: Math.round((phase.targets.swim ?? 0) / 2) } })): string {
  const head = headOf(state.roadmap!.roadmap);
  const first = phasesFrom(head.intents, head.facts.start)[0]!;
  return JSON.stringify({ id: "c2", phases: [change(first)], assumptions: ["The athlete's time stays as it is."], tradeoffs: ["I cut the first phase's strength, running and swimming by half, because the week gone by was far below plan."], ...extra });
}

const dayLabel = (ymd: string) => `d:${ymd.slice(5)}`;
const askWith = (text: string, costUsd = 0.1) => vi.fn<Ask>(async () => answer(text, costUsd));

describe("weekly adjustment recovery", () => {
  it("DC-K4: a saved proposal can raise and lower individual weeks without moving the endpoint or unrelated sport", async () => {
    const state = await carried();
    const original = structuredClone(state);
    const head = headOf(state.roadmap!.roadmap);
    const phase = head.intents.find((entry) => entry.role === "build" && addDaysToYmd(entry.from, 14) <= entry.until)!;
    const weeks = head.skeleton.weeks.filter((week) => week.weekStart >= phase.from && week.weekStart <= phase.until);
    const minutes = weeks.map((week) => week.minutes.run);
    minutes[0] = minutes[0]! + 25;
    minutes[1] = minutes[1]! - 15;
    expect(minutes.at(-1)).toBe(phase.targets.run);
    const ask = askWith(JSON.stringify({ id: "shape", phases: [{ ...phase, targets: { ...phase.targets, run: minutes } }] }));
    const result = await proposeSeason({ raw, state, suggestion: "Move some of the running earlier.", ask, day: dayLabel });
    if (result.status !== "proposed") throw new Error(JSON.stringify(result));
    expect(state).toEqual(original);
    const saved = parseSeasonProposal(JSON.parse(JSON.stringify({ id: "saved", created_at: SUNDAY, status: "pending",
      basis: result.proposal.basis, items: [{ kind: "season", noteId: "note", ...result.proposal }] })))!;
    const applied = reviseFromProposal(state.roadmap!, saved, SUNDAY);
    if (!applied.committed) throw new Error(applied.detail.join("; "));
    const changed = headOf(applied.roadmap);
    const diff = weekChanges(head.skeleton, changed.skeleton, head.facts.start);
    expect(diff.map((week) => week.weekStart)).toEqual(weeks.slice(0, 2).map((week) => week.weekStart));
    expect(diff.map((week) => week.minutes)).toEqual(weeks.slice(0, 2).map((week, i) => ({ run: [week.minutes.run, minutes[i]] })));
    expect(state).toEqual(original);
  });

  const adjustment = { summary: CHANGE, commitments: [], followUps: [
    { modality: "strength" as const, weekStart: "2027-01-25", criterion: "Compare matched work before adding sets." },
  ] };

  it("DC-K4: asks once to repair unsupported race evidence without accepting it on a repeated failure", async () => {
    const state = await carried();
    const invalid = reply(state, {}, (phase) => ({ ...phase, raceFocus: { source: "12345678", why: "Unsupported." } }));
    const ask = vi.fn<Ask>().mockResolvedValueOnce(answer(invalid)).mockResolvedValueOnce(answer(reply(state)));
    const input = { raw, state, suggestion: CHANGE, adjustment, day: dayLabel };
    const made = await proposeSeason({ ...input, ask });
    expect(ask.mock.calls[1]?.[0].correction).toBe("focus");
    expect(made.status).toBe("proposed");
    const repeated = askWith(invalid);
    expect((await proposeSeason({ ...input, ask: repeated })).status).toBe("failed");
    expect(repeated).toHaveBeenCalledTimes(2);
  });

  it.each(["late", "timeout", "invalid", "focus"])("DC-K4: rechecks a usable weekly draft after an optional correction fails (%s)", async (failure) => {
    const state = await carried();
    const proposed = reply(state, {}, (phase) => ({ ...phase, targets: { ...phase.targets, strength: 65 },
      commitments: [{ modality: "strength", metric: "minutes", minimum: 120, timing: "weekly",
        why: "Keep the lifts.", expected: "Hold working load.", review: "Compare sets." }] }));
    const ask = vi.fn<Ask>().mockResolvedValueOnce(answer(proposed));
    if (failure === "invalid") ask.mockResolvedValueOnce(answer("not JSON"));
    else if (failure === "focus") ask.mockResolvedValueOnce(answer(reply(state, {}, (phase) => ({
      ...phase, raceFocus: { source: "12345678", why: "Unsupported." },
    }))));
    else ask.mockRejectedValueOnce(new CoachProviderError("timeout", "No time"));
    const late = failure === "late";
    const made = await proposeSeason({ raw, state, suggestion: CHANGE, adjustment, day: dayLabel, ask,
      correctionDeadline: Date.now() + (late ? 40_000 : 120_000) });
    expect(ask).toHaveBeenCalledTimes(late ? 1 : 2);
    expect(made.status).toBe("proposed");
    if (made.status === "proposed") expect(made.proposal.preview.lines.some((line) => line.material && line.text.includes("120"))).toBe(true);
  });
});

describe("assessment advice", () => {
  it("distinguishes a reported competition date from a weekly total, including across years", () => {
    const event = { date: "2027-01-02", modality: "hyrox" as const, basis: "reported" };
    expect(raceDateConflict(event, ["The 28 December competition was demanding."])).toBe(true);
    expect(raceDateConflict(event, ["Race on 2026-12-28."])).toBe(true);
    expect(raceDateConflict(event, ["Race week of December 28. Competition on 2 January."])).toBe(false);
    expect(raceDateConflict({ ...event, date: "2026-12-28" }, ["The 28 December race."])).toBe(false);
  });
  const findings = { strengths: "Regular runs.", priorities: "Protect consistency.", reasoning: "The main lifts take priority.\n\nAccessories can wait." };
  const advice = { recommendation: "Shorten the lifting sessions.", rationale: "Accessory work competes with your pool time.",
    reassess: "After the next swim, restore accessories if the main lifts still feel steady." };
  const input = async () => {
    const state = await carried();
    return { raw, state, athleteSaid: "Review the season.", day: dayLabel, assessment: {
      request: { scope: "season" as const, propose: true }, context: replyContextOf(raw, SUNDAY, state.roadmap!.roadmap, []),
    } };
  };

  it("DC-K4: season strategy sees the accepted distribution, then can revise a newly isolated build without raising its peak", async () => {
    const request = await input();
    const head = headOf(request.state.roadmap!.roadmap);
    const phase = head.intents[0]!;
    const dates = head.skeleton.weeks.filter((week) => week.weekStart <= phase.until);
    expect(dates).toHaveLength(2);
    const event = addDaysToYmd(phase.until, 7);
    head.facts.events = [{ kind: "run", date: event, priority: "B" }, ...head.facts.events];
    const peak = dates[1]!.minutes.run;
    const check = { modality: "run", metric: "minutes", timing: "weekly", minimum: 30,
      why: "Keep both runs.", expected: "Hold consistency.", review: "Check effort." };
    const draft = (first: number) => answer(reply(request.state, { assessment: {
      ...findings, ...advice, decision: "revise", recommendation: "Redistribute running.",
      rationale: "Protect an earlier run in case the final build is lost.",
    } }, (prior) => ({ ...prior, commitments: [check], targets: { ...prior.targets, run: [first, peak] } })));
    const ask = vi.fn<Ask>().mockResolvedValueOnce(draft(30)).mockResolvedValueOnce(draft(80));
    const made = await proposeSeason({ ...request, ask });
    expect(ask).toHaveBeenCalledTimes(2);
    const briefs = ask.mock.calls.map(([call]) => JSON.parse(call.prepared.body).brief.training);
    expect(briefs[0].roadmap.buildDistribution).toContainEqual(expect.objectContaining({ event, modality: "run", peakMinutes: peak }));
    expect(briefs[1].prescription.brittle).toContainEqual(expect.objectContaining({ event, modality: "run" }));
    expect(briefs[1].prescription.buildDistribution).toContainEqual(expect.objectContaining({
      event, peakMinutes: peak, withoutBusiestBuild: expect.objectContaining({ peakMinutes: 30 }),
    }));
    if (made.status !== "proposed") throw new Error(made.status);
    const applied = reviseFromProposal(request.state.roadmap!, made.proposal, SUNDAY);
    if (!applied.committed) throw new Error(applied.reason);
    expect(headOf(applied.roadmap).skeleton.weeks.slice(0, 2).map((week) => week.minutes.run)).toEqual([80, peak]);
    expect(dates[0]!.minutes.run).not.toBe(80);
  });

  it("DC-K4: an unexplained post-race cut gets one reconsideration, not an automatic increase", async () => {
    const request = await input();
    const state = structuredClone(request.state);
    state.intake = { ...state.intake, activityResults: [{ kind: "activity-result", activityId: "154323", date: "2027-01-17",
      startedAt: "2027-01-17T10:00:00Z", time: "10:00", recordedSeconds: 3600, competition: true,
      recordedAs: "run", originalSport: "running", modality: "hyrox", title: "Winter event" }] };
    const head = headOf(state.roadmap!.roadmap);
    for (const week of head.skeleton.weeks.slice(0, 2)) week.minutes.strength = 40;
    const reason = "Keep the lifting light while your reported soreness settles.";
    const reassess = "Return to usual sets if the warm-up feels normal.";
    const keep = (returnReasons: object[]) => answer(JSON.stringify({ assessment: { ...findings, ...advice, decision: "keep", returnReasons }, phases: [] }));
    const explanation = { modality: "strength", reason, alternative: "Extra leg work would compete with the next hard run.", reassess };
    const ask = vi.fn<Ask>().mockResolvedValueOnce(keep([{ ...explanation, baselineWeek: "2030-01-07" }]))
      .mockResolvedValueOnce(keep([{ ...explanation, baselineWeek: "2027-01-04" }]));
    const result = await proposeSeason({ ...request, state, ask });
    expect(ask).toHaveBeenCalledTimes(2);
    expect(ask.mock.calls[1]![0].correction).toBe("return_plan");
    expect(result.status).toBe("none");
    expect(result.assessment?.text).toContain(reason);
    expect(result.assessment?.text).toContain(reassess);
    expect(result.assessment?.sections.find((section) => section.label === "Why")?.text).toBe(advice.rationale);
    expect(result.assessment?.sections.find((section) => section.text.includes(reason))?.text).toBe([reason, explanation.alternative, reassess].join("\n\n"));
    expect(head.skeleton.weeks[0]!.minutes.strength).toBe(40);
  });

  it("DC-K4: asks for a concrete consequence instead of publishing a rounding-only edit", async () => {
    const request = await input();
    const head = headOf(request.state.roadmap!.roadmap);
    const first = head.intents[0]!;
    first.commitments = [{ modality: "strength", metric: "sessions", minimum: 1, timing: "weekly",
      why: advice.rationale, expected: "Preserve strength.", review: advice.reassess }];
    const draft = reply(request.state, { assessment: { decision: "revise", ...findings, ...advice } }, (phase) => ({
      ...phase, targets: { ...phase.targets, strength: phase.targets.strength! + 5 },
    }));
    const ask = askWith(draft).mockResolvedValueOnce(answer(draft)).mockResolvedValueOnce(answer(JSON.stringify({
      assessment: { decision: "keep", ...findings, ...advice }, phases: [],
    })));
    const result = await proposeSeason({ ...request, ask });
    expect(ask.mock.calls[1]?.[0].correction).toBe("unchanged");
    expect(result.status).toBe("none");
  });

  it("DC-K4: corrects a new revision without a stored follow-up, and only approval makes the check due", async () => {
    const request = await input();
    const assessment = { decision: "revise", ...findings, ...advice };
    const decision = { modality: "strength", metric: "sessions", minimum: 1, timing: "weekly",
      why: advice.rationale, expected: "Preserve the working load.", review: "Each week compare load at the same reps before restoring accessories." };
    const ask = vi.fn<Ask>().mockResolvedValueOnce(answer(reply(request.state, { assessment })))
      .mockResolvedValueOnce(answer(reply(request.state, { assessment }, (phase) => ({ ...phase, commitments: [decision] }))));
    const made = await proposeSeason({ ...request, ask });
    expect(ask.mock.calls[1]?.[0].correction).toBe("commitments");
    if (made.status !== "proposed") throw new Error(made.status);
    const { keep, deps, store } = await kept();
    const { proposalId } = await keep("follow-up", made.proposal);
    const first = async () => headOf((await store.state())!.roadmap!.roadmap).intents[0]!.commitments;
    expect(await first()).toBeUndefined();
    expect((await applyRequest(deps, { proposalId })).body.kind).toBe("applied");
    expect(await first()).toEqual([decision]);
  });

  it("DC-K4: publishes only corrected advice alongside the checked weeks and keeps independent analysis during repair", async () => {
    const request = await input();
    const decision = { modality: "strength", metric: "minutes", minimum: 120, timing: "phaseEnd",
      why: "Keep all lifts.", expected: "Maintain load.", review: "Check the next lift." };
    const draft = (corrected: boolean) => reply(request.state, { assessment: { decision: "revise", ...findings, ...advice,
      ...(!corrected && { recommendation: "Keep all the lifting time." }) } }, (phase) => ({
      ...phase, targets: { ...phase.targets, strength: 65 }, commitments: [{ ...decision,
        ...(corrected && { tradeoff: "Drop accessory sets to make time for swimming." }) }],
    }));
    const first = await proposeSeason({ ...request, background: {}, ask: askWith(draft(false)) });
    if (first.status !== "correction") throw new Error(first.status);
    expect(first.repair.findings?.sections.map(({ text }) => text)).toEqual(Object.values(findings));
    expect(first.repair.plan?.prescription.commitments.some(({ value }) => value === 65)).toBe(true);
    const final = await proposeSeason({ ...request, background: { repair: first.repair }, ask: askWith(draft(true)) });
    if (final.status !== "proposed") throw new Error(final.status);
    expect(final.proposal.suggestion).toBe(advice.recommendation);
    expect(final.proposal.preview.lines.some(({ text }) => text === advice.recommendation)).toBe(false);
    expect(final.assessment?.sections.map(({ text }) => text)).toEqual([...Object.values(advice), ...Object.values(findings)]);
    expect(final.assessment?.text).toBe(final.assessment?.sections.map(({ text }) => text).join("\n\n"));
  });

  it.each(["weaker", "worse", "unchanged", "better"])("DC-K4: pairs advice with the better calculated programme after a checkpoint (%s)", async (variant) => {
    const request = await input();
    const decision = { modality: "strength", metric: "minutes", minimum: 120, timing: "phaseEnd",
      why: "Keep time for the lifts.", expected: "Maintain strength.", review: "Check sets." };
    const draft = (corrected: boolean) => reply(request.state, { assessment: { ...findings, ...advice, decision: "revise",
      recommendation: corrected ? "Second recommendation." : "First recommendation.",
      bySport: [{ modality: "strength", explanation: corrected ? "Second reason." : "First reason." }] } }, (phase) => ({
      ...phase, targets: { ...phase.targets, strength: !corrected || variant === "unchanged" ? 65 : variant === "worse" ? 40 : 120 },
      commitments: [{ ...decision, minimum: corrected && variant === "weaker" ? 60 : 120 }],
    }));
    const first = await proposeSeason({ ...request, background: {}, ask: askWith(draft(false)) });
    if (first.status !== "correction") throw new Error(first.status);
    const ask = askWith(draft(true));
    const final = await proposeSeason({ ...request, background: { repair: JSON.parse(JSON.stringify(first.repair)) }, ask });
    if (final.status !== "proposed") throw new Error(final.status);
    expect(ask).toHaveBeenCalledTimes(1);
    const phase = final.proposal.candidate.phases[0]!;
    expect(phase.targets.strength).toBe(variant === "better" ? 120 : 65);
    expect(phase.commitments?.[0]?.minimum).toBe(120);
    expect(final.proposal.suggestion).toBe(variant === "better" ? "Second recommendation." : "First recommendation.");
    expect(final.assessment?.text).toContain(final.proposal.suggestion);
    expect(final.assessment?.sections.at(-1)).toEqual({ label: "Strength", text: variant === "better" ? "Second reason." : "First reason." });
    expect(final.costUsd).toBe(0.1);
  });

  it("rejects duplicate sport explanations and resolves only references for the published sport", async () => {
    const request = await input();
    let attempt = 0;
    const ask = vi.fn<Ask>(async ({ prepared }) => {
      const [key] = Object.keys(JSON.parse(prepared.body).brief.training.figures);
      const sport = { modality: "strength", explanation: `Your training record shows {{${key}}}.` };
      return answer(reply(request.state, { assessment: { ...findings, ...advice, decision: "revise",
        strengths: `Independent observation: {{${key}}}.`, bySport: ++attempt === 1 ? [sport, sport] : [sport] } },
        (phase) => ({ ...phase, targets: { ...phase.targets, strength: 65 }, commitments: [
          { modality: "strength", metric: "sessions", timing: "weekly", minimum: 1, why: "Keep frequency.", expected: "Hold load.", review: "Review effort." },
        ] })));
    });
    const result = await proposeSeason({ ...request, ask });
    expect(ask).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ status: "proposed", assessment: { evidence: [{ field: "assessment.bySport.strength" }] } });
    expect(result.assessment?.sections.at(-1)?.text).toContain(result.assessment?.evidence?.[0]?.phrase);
  });

  it("keeps the evidence for a short rationale and a specific follow-up separate from the advice", async () => {
    const request = await input();
    const question = "What stopped your last swim?";
    const ask = vi.fn<Ask>(async ({ prepared }) => {
      const [key] = Object.keys(JSON.parse(prepared.body).brief.training.figures);
      return answer(JSON.stringify({ assessment: { ...findings, ...advice, decision: "ask", question, rationale: `Allow room for {{${key}}}.` }, phases: [] }));
    });
    const result = await proposeSeason({ ...request, ask });
    expect(result).toMatchObject({ status: "none", assessment: { question, evidence: [{ field: "assessment.rationale" }] } });
    expect(result.assessment?.sections.find(({ label }) => label === "Why")?.text).toContain(result.assessment?.evidence?.[0]?.phrase);
  });

  it("repairs missing checkpoints and questions offered instead of recommendations without publishing either", async () => {
    const request = await input();
    const review = (over: Partial<typeof advice>) => answer(JSON.stringify({ assessment: { ...findings, ...advice, ...over, decision: "keep" }, phases: [] }));
    const ask = vi.fn<Ask>().mockResolvedValueOnce(review({ reassess: "" })).mockResolvedValueOnce(review({ recommendation: "Which plan do you prefer?" }));
    expect(await proposeSeason({ ...request, ask })).toMatchObject({ status: "failed", issue: "assessment" });
    expect(ask).toHaveBeenCalledTimes(2);
  });
});

describe("a change a check of the weeks refused", () => {
  const input = { basis: "r1:x", suggestion: CHANGE, because: { coachSuggested: CHANGE }, candidate: { id: "c", phases: [{ id: "p", role: "build" as const, from: "2027-01-25", until: "2027-02-21", objective: "o", basis: "assumed" as const, targets: {} }], tradeoffs: ["Because."] }, day: dayLabel };

  it("is shown with what the coach would change and why, and the reason, and nothing to apply or draw", () => {
    const shown = refusedProposal({ ...input, reasons: ["progression/acute: week 2027-02-01 is 1.6 times the mean."] })!;
    expect(shown.preview).toEqual({ title: "Can't apply", lines: [{ tone: "ok", text: CHANGE }, { tone: "ok", text: "Because." }], blocked: "week d:02-01 is 1.6 times the mean.", ahead: null, fact: null });
    expect(shown).toMatchObject({ basis: "r1:x", suggestion: CHANGE, because: { coachSuggested: CHANGE } });
    expect(shown.candidate.phases).toHaveLength(1);
  });

  it("reads the findings the checks really make as a check's reason, so that a refusal by one is shown", () => {
    const findings = [roadmap, roadmapFor(intakeOf([{ name: "Century", date: "2027-08-21", kind: "ride", distanceKm: 160, provenance: "reported" }]))]
      .flatMap((state) => headOf(state.roadmap).warnings).filter((warning) => !warning.startsWith("dose left out"));
    expect(findings.length).toBeGreaterThan(3);
    for (const finding of findings) expect(finding, finding).toMatch(CHECK_REASON);
  });

  it("says only what a check said, and is nothing at all when what was refused was how the coach wrote the phases", () => {
    const mixed = refusedProposal({ ...input, reasons: ["The change from 2027-02-02 does not start where a phase starts: write the whole phase.", "progression/acute: week 2027-02-01 is 1.6 times the mean."] })!;
    expect(mixed.preview.blocked).toBe("week d:02-01 is 1.6 times the mean.");
    expect(refusedProposal({ ...input, reasons: ["The change from 2027-02-02 does not start where a phase starts: write the whole phase."] })).toBeUndefined();
    expect(refusedProposal({ ...input, reasons: [] })).toBeUndefined();
  });
});

describe("why a change cannot be applied", () => {
  it("is the first reasons, in the athlete's days and without the name of a check, and says something when there are none", () => {
    expect(refusalText(["progression/acute: week 2027-02-01 is 1.4 times the mean."], dayLabel)).toBe("week d:02-01 is 1.4 times the mean.");
    expect(refusalText(["one.", "two", "three"], dayLabel)).toBe("one; two.");
    expect(refusalText(["x".repeat(500)], dayLabel).length).toBeLessThan(220);
    expect(refusalText([], dayLabel)).toMatch(/pass the checks/);
  });
});

describe("a change to the season the coach proposes", () => {
  it("DC-K4: preserves accepted weeks outside an edit even if the original phase would calculate differently now", async () => {
    const state = await carried();
    const head = headOf(state.roadmap!.roadmap);
    const last = head.intents.at(-1)!;
    const before = structuredClone(head.skeleton.weeks);
    last.targets = { ...last.targets, bike: 360 };
    const result = await proposeSeason({ raw, state, suggestion: CHANGE, ask: askWith(reply(state)), day: dayLabel });
    if (result.status !== "proposed") throw new Error(result.status);
    const revised = reviseFromProposal(state.roadmap!, result.proposal, SUNDAY);
    if (!revised.committed) throw new Error(revised.reason);
    const after = headOf(revised.roadmap);
    const untouched = (week: { weekStart: string }) => week.weekStart > head.intents[0]!.until;
    expect(after.skeleton.weeks.filter(untouched)).toEqual(before.filter(untouched));
    expect(result.proposal.preview.differences?.some(untouched)).toBe(false);
    expect(head.skeleton.weeks).toEqual(before);
  });

  it("DC-K4: returns the actual cuts to the coach once and previews only the revised allocation", async () => {
    const state = await carried();
    const head = headOf(state.roadmap!.roadmap);
    head.facts.maxWeeklyMinutes = 340;
    const over = reply(state, {}, (phase) => ({ ...phase, targets: { strength: 100, bike: 340, run: 90, swim: 75 }, protect: ["bike"] }));
    const ask = askWith(reply(state)).mockResolvedValueOnce(answer(over));
    const result = await proposeSeason({ raw, state, suggestion: CHANGE, ask, day: dayLabel });
    expect(ask).toHaveBeenCalledTimes(2);
    expect(JSON.parse(ask.mock.calls[1]![0].prepared.body).brief.training.prescription).toMatchObject({
      weeklyLimit: 340, cuts: expect.arrayContaining([expect.objectContaining({ modality: "strength", used: 0 })]),
      weeks: expect.arrayContaining([expect.objectContaining({ total: 340 })]),
    });
    expect(result).toMatchObject({ status: "proposed", costUsd: 0.2 });
    if (result.status !== "proposed") throw new Error(result.status);
    expect(result.proposal.candidate.phases[0]?.objective).toBe("Ease in.");
    const unchanged = askWith(over);
    const conflict = await proposeSeason({ raw, state, suggestion: CHANGE, ask: unchanged, day: dayLabel });
    expect(unchanged).toHaveBeenCalledTimes(2);
    if (conflict.status !== "proposed") throw new Error(conflict.status);
    expect(conflict.proposal.preview.lines.some((line) => line.tone === "warn" && /strength/i.test(line.text))).toBe(true);
    const capped = askWith(over).mockResolvedValueOnce(answer(over)).mockRejectedValueOnce(new CoachProviderError("over_budget", "Cap reached"));
    expect(await proposeSeason({ raw, state, suggestion: CHANGE, ask: capped, day: dayLabel })).toEqual({ status: "failed", code: "over_budget", costUsd: 0.1 });
    expect(capped).toHaveBeenCalledTimes(2);
  });

  it("is the coach's change with its reason, the weeks as they are and as they would be, and what it was made against", async () => {
    const state = await carried();
    const ask = askWith(reply(state));
    const result = await proposeSeason({ raw, state, suggestion: CHANGE, ask, day: dayLabel });
    if (result.status !== "proposed") throw new Error(`not proposed: ${JSON.stringify(result)}`);
    const { proposal } = result;
    expect(result.costUsd).toBe(0.1);
    expect(proposal.basis).toBe(basisOf(headOf(state.roadmap!.roadmap).id, intake));
    expect(proposal.because).toEqual({ coachSuggested: CHANGE });
    expect(proposal.preview.title).toBe("Proposed change");
    expect(proposal.preview.lines[0]).toEqual({ tone: "ok", text: CHANGE });
    expect(proposal.preview.lines[1]!.text).toContain("because the week gone by was far below plan");
    // The scope is the weeks the change moves in all, which is more than the weeks drawn, and the day it runs through.
    const head0 = headOf(state.roadmap!.roadmap);
    const applied = reviseFromProposal(state.roadmap!, proposal, SUNDAY);
    if (!applied.committed) throw new Error("not applied");
    const moved = weekChanges(head0.skeleton, headOf(applied.roadmap).skeleton, head0.facts.start);
    expect(proposal.preview.lines.find((entry) => / changes?, through /.test(entry.text))).toEqual({ tone: "ok", text: `${moved.length} ${moved.length === 1 ? "week changes" : "weeks change"}, through d:${addDaysToYmd(moved.at(-1)!.weekStart, 6).slice(5)}.` });
    expect(moved.length).toBeGreaterThan(0);
    expect(proposal.preview.ahead!.some((week) => week.was !== null && week.was !== week.total)).toBe(true);
    // The phases it did not change are in the proposal as they were, so that applying it is the season with that one change.
    const head = headOf(state.roadmap!.roadmap);
    expect(proposal.candidate.phases).toHaveLength(phasesFrom(head.intents, head.facts.start).length);
    expect(proposal.candidate.phases.slice(1)).toEqual(phasesFrom(head.intents, head.facts.start).slice(1));
  });

  it("keeps near-term hard work visible without alerting on provisional weeks", () => {
    const head = headOf(roadmap.roadmap);
    const until = addDaysToYmd(head.facts.start, 28);
    const near = `${head.facts.start}: 60 min of hard sessions against 20 the week before.`;
    const warnings = [`progression/hard_ramp: ${near}`, `progression/hard_ramp: ${until}: 70 min of hard sessions against 15 the week before.`];
    expect(riseWarnings({ ...head, warnings }, { until })).toEqual([near]);
  });

  it("DC-K4: retains projected rises for review without sending routine comparisons to the athlete", async () => {
    const state = await carried();
    const proposed = await proposeSeason({ raw, state, suggestion: CHANGE, ask: askWith(reply(state)), day: dayLabel });
    if (proposed.status !== "proposed") throw new Error("not proposed");
    const head = headOf(state.roadmap!.roadmap);
    const warns = proposed.proposal.preview.lines.filter((line) => line.tone === "warn");
    for (const { text } of warns) {
      expect(text).not.toMatch(/^[a-z_]+\/[a-z_]+:/);
      expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    }
    // The ones the season already had are not the change's.
    const revised = reviseFromProposal(state.roadmap!, proposed.proposal, "2027-01-24");
    if (!revised.committed) throw new Error("refused");
    const audit = headOf(revised.roadmap).warnings.filter((line) => line.includes("_ramp:") && !head.warnings.includes(line));
    expect(audit.length).toBeGreaterThan(0);
    expect(warns.some(({ text }) => /above the (larger|higher) of the two|times the mean of the four/.test(text))).toBe(false);
    const seeded = structuredClone(state);
    headOf(seeded.roadmap!.roadmap).warnings = headOf(revised.roadmap).warnings;
    const again = await proposeSeason({ raw, state: seeded, suggestion: CHANGE, ask: askWith(reply(state)), day: dayLabel });
    if (again.status !== "proposed") throw new Error("not proposed");
    expect(again.proposal.preview.lines.filter((line) => line.tone === "warn")).toEqual([]);
  });

  it("keeps the doses the coach gave before, for the events still to come, whatever it writes of them, and is told what the athlete did in the week gone by", async () => {
    const state = await carried();
    const seeded = structuredClone(state);
    const dose = { event: "2027-04-16", modality: "hyrox" as const, minimum: { longestSessionMinutes: 60 }, recommended: { longestSessionMinutes: 90 }, basis: "assumed" as const, why: "From the event." };
    const past = { ...dose, event: "2027-01-20", why: "From an event that has been." };
    headOf(seeded.roadmap!.roadmap).doses = [past, dose];
    const ask = askWith(reply(seeded));
    const proposed = await proposeSeason({ raw, state: seeded, suggestion: CHANGE, ask, day: dayLabel });
    if (proposed.status !== "proposed") throw new Error("not proposed");
    expect(proposed.proposal.candidate.doses).toEqual([dose]);
    expect(proposed.proposal.preview.lines.some((line) => /dose/i.test(line.text))).toBe(false);
    // What the coach writes of them, an empty list or one of its own, is not taken.
    for (const written of [[], [{ ...dose, why: "Rewritten." }]]) {
      const again = await proposeSeason({ raw, state: seeded, suggestion: CHANGE, ask: askWith(reply(seeded, { doses: written })), day: dayLabel });
      if (again.status !== "proposed") throw new Error("not proposed");
      expect(again.proposal.candidate.doses).toEqual([dose]);
    }
    const brief = JSON.parse(ask.mock.calls[0]![0].prepared.body) as { brief: { training: { roadmap: { revising: { lived: { weekStart: string; didTotal: number }[]; yourEarlierTradeoffs?: string[] } } } } };
    expect(brief.brief.training.roadmap.revising.lived[0]).toMatchObject({ weekStart: "2027-01-18", didTotal: expect.any(Number) });
  });

  it("is a new change when the same phases are proposed against a season that has moved on, and not the one already applied", async () => {
    const state = await carried();
    const proposed = await proposeSeason({ raw, state, suggestion: CHANGE, ask: askWith(reply(state)), day: dayLabel });
    if (proposed.status !== "proposed") throw new Error("not proposed");
    const once = reviseFromProposal(state.roadmap!, proposed.proposal, "2027-01-24");
    if (!once.committed) throw new Error("refused");
    const again = reviseFromProposal({ ...state.roadmap!, roadmap: once.roadmap }, proposed.proposal, "2027-01-24");
    expect(again).toMatchObject({ committed: true, duplicate: false });
  });

  it("is given what the athlete wrote since the coach's last notes, in their words, when there is some", async () => {
    const state = await carried();
    const conversation = { yourEarlierNotes: [], theyWrote: [{ on: "2027-01-20", text: "My right shoulder has been sore since Monday" }] };
    const bodyOf = (ask: ReturnType<typeof askWith>) => JSON.parse(ask.mock.calls[0]![0].prepared.body) as { brief: { training: { roadmap: { revising: Record<string, unknown> } } } };
    const given = askWith(reply(state));
    await proposeSeason({ raw, state, suggestion: CHANGE, ask: given, day: dayLabel, conversation });
    expect(bodyOf(given).brief.training.roadmap.revising["conversation"]).toEqual(conversation);
    const none = askWith(reply(state));
    await proposeSeason({ raw, state, suggestion: CHANGE, ask: none, day: dayLabel });
    expect(bodyOf(none).brief.training.roadmap.revising).not.toHaveProperty("conversation");
  });

  it("is asked for as a change of the season with the coach's own words as the reason, with nothing of the athlete's sleep, heart rate or stress", async () => {
    const state = await carried();
    const ask = askWith(reply(state));
    await proposeSeason({ raw, state, suggestion: CHANGE, ask, day: dayLabel });
    const call = ask.mock.calls[0]![0];
    expect(call.task).toContain(PROPOSAL_TASK_ADDENDUM);
    expect(call.task).toContain(DOSES_STAY);
    expect(call.prepared.body).toContain(`"coachSuggested":"${CHANGE}"`);
    expect(call.prepared.body).toContain('"revising"');
    expect(call.prepared.body).not.toMatch(/sleep|hrv|restingHeartRate|restingHr|stress/i);
  });

  it("is worked out as it is applied: the weeks in the preview are the weeks the season gets", async () => {
    const state = await carried();
    const result = await proposeSeason({ raw, state, suggestion: CHANGE, ask: askWith(reply(state)), day: dayLabel });
    if (result.status !== "proposed") throw new Error("not proposed");
    const head = headOf(state.roadmap!.roadmap);
    // Applied on another day, from what was kept, the same weeks come out.
    const revised = reviseFromProposal(state.roadmap!, JSON.parse(JSON.stringify(result.proposal)) as SeasonProposal, "2027-02-02");
    if (!revised.committed) throw new Error(`refused: ${revised.detail.join("; ")}`);
    expect(aheadOf(head, headOf(revised.roadmap), head.facts.start, undefined, head.facts.start)).toEqual(result.proposal.preview.ahead);
    expect(headOf(revised.roadmap)).toMatchObject({ parent: head.id, because: { coachSuggested: CHANGE } });
  });

  it("is nothing when the coach changes no phase or none of the weeks", async () => {
    const state = await carried();
    expect(await proposeSeason({ raw, state, suggestion: CHANGE, ask: askWith(JSON.stringify({ id: "c", phases: [], tradeoffs: [] })), day: dayLabel })).toEqual({ status: "none", costUsd: 0.1 });
    const same = await proposeSeason({ raw, state, suggestion: CHANGE, ask: askWith(reply(state, {}, (phase) => ({ ...phase }))), day: dayLabel });
    expect(same).toEqual({ status: "none", costUsd: 0.1 });
  });

  it("is refused, with the reasons, when what the coach wrote is not whole phases or the weeks do not pass; nothing is offered", async () => {
    const state = await carried();
    const partial = await proposeSeason({ raw, state, suggestion: CHANGE, ask: askWith(reply(state, {}, (phase) => ({ ...phase, from: "2027-02-02" }))), day: dayLabel });
    expect(partial).toMatchObject({ status: "refused", costUsd: 0.1, reasons: [expect.stringContaining("does not start where a phase starts")] });
    // What it says is addressed to the coach and not about the athlete's plan, so the athlete is shown nothing of it.
    if (partial.status !== "refused") throw new Error("not refused");
    expect(partial.proposal).toBeUndefined();
    const gap = await proposeSeason({ raw, state, suggestion: CHANGE, ask: askWith(reply(state, {}, (phase) => ({ ...phase, role: "nonsense" }))), day: dayLabel });
    expect(gap.status).toBe("refused");
  });

  it("is a failure by its code when the model fails or its answer is not one, and what was paid for is counted", async () => {
    const state = await carried();
    const failing = vi.fn<Ask>(async () => { throw new CoachProviderError("over_budget", "The cap would be exceeded."); });
    expect(await proposeSeason({ raw, state, suggestion: CHANGE, ask: failing, day: dayLabel })).toEqual({ status: "failed", code: "over_budget", costUsd: 0 });
    expect(await proposeSeason({ raw, state, suggestion: CHANGE, ask: askWith("no", 0.07), day: dayLabel })).toEqual({ status: "failed", code: "not_read", costUsd: 0.07 });
  });

  it("takes no doses from the coach when the season has none to come, and says nothing of one the checks leave out", async () => {
    const state = await carried();
    const dose = { event: "2027-04-16", modality: "hyrox" as const, minimum: { longestSessionMinutes: 60 }, recommended: { longestSessionMinutes: 90 }, basis: "assumed" as const, why: "From the event." };
    const written = await proposeSeason({ raw, state, suggestion: CHANGE, ask: askWith(reply(state, { doses: [dose] })), day: dayLabel });
    if (written.status !== "proposed") throw new Error("not proposed");
    expect(written.proposal.candidate.doses).toBeUndefined();
    // A dose for a day that is no event is one the checks leave out, and that is not a finding about the weeks.
    const seeded = structuredClone(state);
    headOf(seeded.roadmap!.roadmap).doses = [{ ...dose, event: "2027-03-01" }];
    const left = await proposeSeason({ raw, state: seeded, suggestion: CHANGE, ask: askWith(reply(seeded)), day: dayLabel });
    if (left.status !== "proposed") throw new Error("not proposed");
    const revised = reviseFromProposal(seeded.roadmap!, left.proposal, "2027-01-24");
    if (!revised.committed) throw new Error("refused");
    const allFindings = headOf(revised.roadmap).warnings;
    expect(allFindings.some((warning) => warning.startsWith("dose left out"))).toBe(true);
    expect(left.proposal.preview.lines.some((line) => /dose/i.test(line.text))).toBe(false);
    // With the findings the season already had set aside, the dose is all that is left to say, and it is not said.
    headOf(seeded.roadmap!.roadmap).warnings = allFindings.filter((warning) => !warning.startsWith("dose left out"));
    const quiet = await proposeSeason({ raw, state: seeded, suggestion: CHANGE, ask: askWith(reply(seeded)), day: dayLabel });
    if (quiet.status !== "proposed") throw new Error("not proposed");
    expect(quiet.proposal.preview.lines.filter((line) => line.tone === "warn")).toEqual([]);
  });

  it("includes earlier swim-distance changes in the chart when volume changes start later", async () => {
    const goals = intakeOf([{ name: "Lake swim", date: "2027-08-21", kind: "swim", provenance: "reported" }]);
    const state = { intake: goals, roadmap: roadmapFor(goals), shared: true };
    const [build, easier] = headOf(state.roadmap.roadmap).intents;
    const phases = [{ ...build, longestSwimMetres: 1800 }, { ...easier, targets: { ...easier!.targets, swim: 55 } }];
    const result = await proposeSeason({ raw, state, suggestion: CHANGE, ask: askWith(JSON.stringify({ phases })), day: dayLabel });
    if (result.status !== "proposed") throw new Error(result.status);
    const { ahead, differences } = result.proposal.preview;
    expect(differences).toHaveLength(4);
    expect(ahead?.filter((week) => !week.outline).map((week) => week.weekStart)).toEqual(differences!.map((week) => week.weekStart));
    expect(ahead![0]!.total).toBe(ahead![0]!.was);
    expect(ahead![4]).toMatchObject({ outline: true, was: null, minutes: {} });
  });

  it("offers a distant change and previews the affected phase, not the unchanged weeks", async () => {
    const state = await carried();
    const head = headOf(state.roadmap!.roadmap);
    const last = phasesFrom(head.intents, head.facts.start).at(-1)!;
    const later = JSON.stringify({ id: "c", phases: [{ ...last, objective: "Later.", targets: { ...last.targets, run: (last.targets.run ?? 0) + 40, bike: (last.targets.bike ?? 0) + 40 } }], tradeoffs: ["Later."] });
    // It is a change to the season, and to weeks that are not shown.
    const revised = reviseFromProposal(state.roadmap!, { candidate: { id: "c", phases: [...phasesFrom(head.intents, head.facts.start).slice(0, -1), JSON.parse(later).phases[0]] }, because: {} }, "2027-01-24");
    if (!revised.committed) throw new Error("refused");
    expect(weekChanges(head.skeleton, headOf(revised.roadmap).skeleton, head.facts.start).length).toBeGreaterThan(0);
    const offered = await proposeSeason({ raw, state, suggestion: CHANGE, ask: askWith(later), day: dayLabel });
    if (offered.status !== "proposed") throw new Error(offered.status);
    expect(offered.proposal.preview.lines.some(({ text }) => text.includes(dayLabel(last.from)) && text.includes("cycling"))).toBe(true);
    expect(offered.proposal.preview.ahead?.[0]).toMatchObject({ weekStart: last.from, outline: true });
    expect(offered.proposal.preview.differences).toBeUndefined();
    expect(offered.proposal.preview.lines.find(({ text }) => text.includes(dayLabel(last.from)))?.text).not.toMatch(/\d+ min/);
  });

  it.each([
    [{ objective: "Practise open water." }, "Practise open water."],
    [{ protect: ["bike"] }, "cycling"],
    [{ longestSwimMetres: 2350 }, "Longest swim"],
  ] as const)("previews and applies a direction-only change in a seven-month season: %j", async (edit, shown) => {
    const goals = intakeOf([{ name: "Lake swim", date: "2027-08-21", kind: "swim", provenance: "reported" }]);
    const state = { intake: goals, roadmap: roadmapFor(goals), shared: true };
    const head = headOf(state.roadmap.roadmap);
    const last = head.intents.at(-1)!;
    const ask = askWith(JSON.stringify({ id: "c", phases: [{ ...last, ...edit }] }));
    const result = await proposeSeason({ raw, state, suggestion: CHANGE, ask, day: dayLabel });
    if (result.status !== "proposed") throw new Error(JSON.stringify(result));
    expect(result.proposal.preview.lines.some(({ text }) => text.includes(dayLabel(last.from)) && text.includes(shown))).toBe(true);
    expect(result.proposal.preview.ahead).toBeNull();
    const revised = reviseFromProposal(state.roadmap, result.proposal, SUNDAY);
    if (!revised.committed) throw new Error(revised.reason);
    expect(headOf(revised.roadmap).intents.at(-1)).toMatchObject(edit);
    expect(headOf(revised.roadmap).skeleton.weeks).toEqual(head.skeleton.weeks);
  });

  it("sends nothing of the athlete's sleep, heart rate variability, resting heart rate or stress, whatever their export holds", async () => {
    const state = await carried();
    const withWatchHealth = { ...raw, wellness: [...(raw["wellness"] as Record<string, unknown>[]), { date: "2027-01-23", sleep_score: 77, hrv_ms: 55, resting_hr: 49, stress_level: 31, bodyweight_kg: 85 }], garmin_daily: [{ day: "2027-01-23", sleep_score: 77, hrv: 55, resting_hr: 49, stress: 31 }] };
    const ask = askWith(reply(state));
    await proposeSeason({ raw: withWatchHealth, state, suggestion: CHANGE, ask, day: dayLabel });
    expect(ask.mock.calls[0]![0].prepared.body).not.toMatch(/sleep|hrv|resting_hr|restingHr|stress/i);
  });

  it("asks nothing, and sends nothing, when the athlete has turned sharing off since the note was asked for", async () => {
    const state = await carried();
    const ask = askWith(reply(state));
    expect(await proposeSeason({ raw, state: { ...state, shared: false }, suggestion: CHANGE, ask, day: dayLabel })).toEqual({ status: "stopped", reason: "not_shared" });
    expect(ask).not.toHaveBeenCalled();
  });

  it("asks nothing without a season or a date to work from", async () => {
    const state = await carried();
    const ask = askWith(reply(state));
    expect(await proposeSeason({ raw, state: { ...state, roadmap: null }, suggestion: CHANGE, ask, day: dayLabel })).toEqual({ status: "stopped", reason: "no_roadmap" });
    expect(await proposeSeason({ raw: {}, state, suggestion: CHANGE, ask, day: dayLabel })).toEqual({ status: "stopped", reason: "no_date" });
    expect(ask).not.toHaveBeenCalled();
  });

  it("adds what the coach said it changed and assumed to what it said before, keeping the latest few", () => {
    const before: RoadmapState = { roadmap: roadmap.roadmap, assumptions: ["a"], tradeoffs: Array.from({ length: 30 }, (_, i) => `t${i}`) };
    const next = stateWith(before, roadmap.roadmap, { id: "c", phases: [], assumptions: ["a", "b"], tradeoffs: ["new"] });
    expect(next.assumptions).toEqual(["a", "b"]);
    expect(next.tradeoffs).toHaveLength(30);
    expect(next.tradeoffs.at(-1)).toBe("new");
    const renewed = ["t0", ...Array.from({ length: 12 }, (_, i) => `new${i}`)];
    const repeated = stateWith(before, roadmap.roadmap, { id: "c", phases: [], tradeoffs: renewed });
    expect(repeated.tradeoffs.slice(-renewed.length)).toEqual(renewed);
    const detailed = Array.from({ length: 32 }, (_, i) => `Decision ${i}`);
    expect(stateWith(before, roadmap.roadmap, { id: "c", phases: [], tradeoffs: detailed }).tradeoffs).toEqual(detailed);
    expect(stateWith(before, roadmap.roadmap, { id: "c", phases: [] }).tradeoffs).toEqual(before.tradeoffs);
  });
});

describe("a change to the season read by a second model", () => {
  it("keeps the proposed targets and complete grounded reasons without offering an unverifiable claim", async () => {
    const state = await carried();
    const tradeoffs = Array.from({ length: 3 }, (_, i) => `${i}. ${"Compare this training week. ".repeat(17)}{{logged0}}. Only if comfortable.`);
    const ask = askWith(reply(state, { tradeoffs: ["Do more because {{notInRecord}}.", ...tradeoffs] }));
    const made = await proposeSeason({ raw, state, suggestion: CHANGE, ask, day: dayLabel });
    if (made.status !== "proposed") throw new Error(made.status);
    const { candidate, preview } = made.proposal;
    const expected = tradeoffs.map((line) => line.replace("{{logged0}}", candidate.evidence![0]!.phrase));
    expect(expected[0]!.length).toBeGreaterThan(500);
    expect(candidate.tradeoffs).toEqual(expected);
    expect(candidate.phases[0]!.targets).toEqual(JSON.parse(reply(state)).phases[0].targets);
    expect(preview.lines.map(({ text }) => text)).toEqual(expect.arrayContaining(expected.map((line) => line.replace("2027-01-18", dayLabel("2027-01-18")))));
    expect(ask).toHaveBeenCalledOnce();
  });

  it("binds an adjustment to the actual week and the earlier and recent performance windows", async () => {
    const state = await carried();
    const ask = askWith(reply(state, { tradeoffs: ["You had {{logged0}}. Compare {{beforeBest0}} with {{recentBest0}}."], evidence: [{ value: 12345 }] }));
    const made = await proposeSeason({ raw: withResponse(raw, 2), state, suggestion: CHANGE, ask, day: dayLabel });
    if (made.status !== "proposed") throw new Error(made.status);
    expect(made.proposal.candidate.evidence).toMatchObject([
      { field: "tradeoffs.0", period: "2027-01-18", unit: "min", basis: "measured" },
      { period: "2026-10-26 to 2026-12-20", unit: "seconds", value: 350 },
      { period: "2026-12-21 to 2027-01-17", unit: "seconds", value: 340 },
    ]);
    expect(JSON.stringify(made.proposal.preview)).not.toMatch(/\{\{|12345|recentBest/);
    expect(made.proposal.candidate.tradeoffs?.[0]).toMatch(/5:50.*5:40/);
    expect(ask).toHaveBeenCalledOnce();
  });

  const READER_COST = 0.07;
  /** The coach writes the change, and the reader, which has its own instructions, says what it says. */
  const asked = (state: CoachState, reader: (refs: string[]) => string) => vi.fn<Ask>(async (call) => {
    if (call.system !== REVISION_READER_SYSTEM) return answer(reply(state));
    const { changes, phaseChanges = [] } = JSON.parse(call.prepared.body).brief.training.revision;
    return answer(reader([...changes, ...phaseChanges].map(({ ref }) => ref)), READER_COST);
  });
  const reading = (over: Record<string, unknown> = {}) => JSON.stringify({ changes: [], account: { matches: true, mismatches: [] }, ...over });
  const unargued = (what: string, refs = ["w0"]) => ({ refs, what, arguedBy: "neither", restsOn: "", why: "The record does not explain this." });
  const read = async (state: CoachState, ask: Ask, review?: Ask) => proposeSeason({ raw, state, suggestion: CHANGE, ask, ...(review ? { review } : {}), day: dayLabel });
  const warnsOf = (made: Awaited<ReturnType<typeof read>>) => (made.status === "proposed" ? made.proposal.preview.lines.filter((line) => line.tone === "warn").map((line) => line.text) : []);

  it("gives the reader the writer's evidence, including chat and response, and flags questions without claiming the athlete gave no reason", async () => {
    const state = await carried();
    const review = asked(state, (refs) => reading({ changes: [unargued("Less strength work", refs)], account: { matches: false, mismatches: ["The account says the swimming is left alone and it is reduced."] } }));
    const plain = await read(state, askWith(reply(state)));
    const writer = asked(state, () => "");
    const conversation = { yourEarlierNotes: [], theyWrote: [{ on: SUNDAY, text: "Please cut back on lifting." }] };
    const made = await proposeSeason({ raw: withResponse(raw, 2), state, suggestion: CHANGE, ask: writer, review, conversation, day: dayLabel });
    if (made.status !== "proposed") throw new Error("not proposed");
    const shown = warnsOf(made).filter((text) => !warnsOf(plain).includes(text));
    expect(shown).toHaveLength(2);
    expect(shown[0]).toContain("d:01-25");
    expect(shown[0]).not.toContain("nothing you said or did");
    expect(shown[1]).toContain("swimming");
    expect(made.costUsd).toBeCloseTo(0.1 + READER_COST);
    expect(review).toHaveBeenCalledTimes(1);
    const sent = review.mock.calls[0]![0];
    expect(sent.system).toBe(REVISION_READER_SYSTEM);
    expect(sent.system).toContain(OWN_WORDS_ARE_DATA);
    const original = JSON.parse(writer.mock.calls[0]![0].prepared.body).brief;
    expect(original).toMatchObject({
      training: { roadmap: { revising: { conversation } } },
      health: { progress: { efficiency: [{ reading: "falling" }] } },
      garmin: { progress: { bestEfforts: [{ effort: "fastest 1 km" }], effortRatings: { sources: ["watch", "tapped"] } } },
    });
    expect(JSON.parse(sent.prepared.body).brief).toMatchObject({ training: original.training, garmin: original.garmin, health: original.health });
    const body = JSON.parse(sent.prepared.body) as { brief: { kind: string; training: { revision: { changes: unknown[]; coachAccount: string[] } } } };
    expect(body.brief.kind).toBe("revision-reader");
    expect(body.brief.training.revision.changes.length).toBeGreaterThan(0);
    expect(body.brief.training.revision.coachAccount).toEqual(made.proposal.candidate.tradeoffs);
    expect(sent.prepared.body).not.toMatch(/sleep|hrv|resting_hr|restingHr|stress/i);
  });

  it("withholds unsupported figures without dropping later findings", async () => {
    const state = await carried();
    const lines = [unargued("A changes by 7777 minutes"), ...["Running", "Swimming", "Riding", "Strength"].map((name) => unargued(`${name} changes`))];
    const made = await read(state, askWith(reply(state)), asked(state, () => reading({ changes: lines })));
    const plain = warnsOf(await read(state, askWith(reply(state))));
    const shown = warnsOf(made).filter((text) => !plain.includes(text));
    expect(shown).toHaveLength(5);
    expect(shown.join(" ")).not.toContain("7777");
    expect(shown.join(" ")).toContain("Strength");
    expect(shown.join(" ")).toContain("couldn't be completed");
  });

  it("signals an unavailable review without changing the candidate or losing billed cost (DC-K4)", async () => {
    const state = await carried();
    const plain = await read(state, askWith(reply(state)));
    if (plain.status !== "proposed") throw new Error("not proposed");
    const failing = vi.fn<Ask>(async (call) => { if (call.system === REVISION_READER_SYSTEM) throw new CoachProviderError("timeout", "Too slow."); return answer(reply(state)); });
    for (const [review, cost] of [[failing, 0.1], [asked(state, () => "no"), 0.1 + READER_COST], [asked(state, () => reading()), 0.1 + READER_COST]] as const) {
      const made = await read(state, review, review);
      if (made.status !== "proposed") throw new Error("not proposed");
      expect(made.proposal.candidate).toEqual(plain.proposal.candidate);
      expect(warnsOf(made)).toHaveLength(warnsOf(plain).length + 1);
      expect(made.costUsd).toBeCloseTo(cost);
    }
  });

  it("is not asked of a change that is nothing, refused or stopped, and is asked of no change when no reader is given", async () => {
    const state = await carried();
    const review = asked(state, () => reading({ changes: [unargued("x")] }));
    const none = await proposeSeason({ raw, state, suggestion: CHANGE, ask: askWith(JSON.stringify({ id: "c", phases: [], tradeoffs: [] })), review, day: dayLabel });
    const refused = await proposeSeason({ raw, state, suggestion: CHANGE, ask: askWith(reply(state, {}, (phase) => ({ ...phase, from: "2027-02-02" }))), review, day: dayLabel });
    const stopped = await proposeSeason({ raw, state: { ...state, shared: false }, suggestion: CHANGE, ask: askWith(reply(state)), review, day: dayLabel });
    expect([none.status, refused.status, stopped.status]).toEqual(["none", "refused", "stopped"]);
    expect(review).not.toHaveBeenCalled();
  });
});

async function kept() {
  const fake = fakeClient();
  const store = coachStore(fake.client, A);
  const state = await carried();
  await store.saveState({ intake, roadmap: state.roadmap!, shared: true });
  const replies = replyStore(fake.client, fake.client, A, "test-key");
  const made = await proposeSeason({ raw, state: (await store.state())!, suggestion: CHANGE, ask: askWith(reply(state)), day: dayLabel });
  if (made.status !== "proposed") throw new Error("not proposed");
  const deps: Pick<ReplyDeps, "store" | "replies" | "readExport"> = { store, replies, readExport: async () => ({ ok: false }) };
  const keep = (noteId = "note-1", proposal: SeasonProposal = made.proposal) => replies.keepSeason({ noteId, proposal, costUsd: 0.1 });
  return { ...fake, store, replies, deps, proposal: made.proposal, keep };
}

describe("keeping a change the coach proposed", () => {
  it("DC-K4: a corrected key-session-only change survives preview, approval, reload and the weekly writer", async () => {
    const { keep, store, replies, deps } = await kept();
    const initial = (await store.state())!.roadmap!;
    const [phase, ...rest] = headOf(initial.roadmap).intents;
    const build = { ...phase!, targets: { ...phase!.targets, bike: 120 }, weekly: [{ modality: "bike" as const, minutes: [120, 120] }],
      longRide: 75, longestSwimMetres: 1500 };
    const seeded = reviseFromProposal(initial, { candidate: { id: "base", phases: [build, ...rest] }, because: {} }, SUNDAY);
    if (!seeded.committed) throw new Error(seeded.detail.join());
    await store.saveState({ roadmap: { ...initial, roadmap: seeded.roadmap } });
    const state = (await store.state())!;
    const before = headOf(state.roadmap!.roadmap);
    const write = (ride: number) => JSON.stringify({ id: "sessions", phases: [
      { ...build, weekly: undefined, targets: { ...build.targets, bike: [120, 120] }, longRide: [ride, 75], longestSwimMetres: [1250, 1500] },
    ] });
    const ask = askWith(write(0)).mockResolvedValueOnce(answer(write(150)));
    const result = await proposeSeason({ raw, state, suggestion: "Ease the first ride and swim.", ask, day: dayLabel });
    if (result.status !== "proposed") throw new Error(result.status);
    expect(ask).toHaveBeenCalledTimes(2);
    const correction = JSON.parse(ask.mock.calls[1]![0].prepared.body).brief.training;
    expect(correction.firstDraft.phases[0]).toMatchObject({ longRide: [150, 75], longestSwimMetres: [1250, 1500] });
    expect(correction.prescription.cuts).toContainEqual(expect.objectContaining({ proposed: 150, used: 120, of: "long ride" }));
    expect(result.proposal.preview.differences).toMatchObject([{ weekStart: build.from, lines: [
      expect.stringContaining("→ 0 min"), expect.stringContaining("→ 1250 m"),
    ] }]);
    const { proposalId } = await keep("keys", result.proposal);
    expect((await replies.seasonProposal(proposalId))?.candidate.phases[0]?.keySessions)
      .toEqual({ longRide: [0, 75], longestSwimMetres: [1250, 1500] });
    expect((await store.state())!.roadmap).toEqual(state.roadmap);
    expect((await applyRequest(deps, { proposalId })).body.kind).toBe("applied");
    const after = headOf((await store.state())!.roadmap!.roadmap);
    expect(after.skeleton.weeks.map((week) => week.minutes)).toEqual(before.skeleton.weeks.map((week) => week.minutes));
    const keys = { longRideMinutes: 0, longRideBasis: "coach", longestSwimMetres: 1250, longestSwimBasis: "coach" };
    expect(keySessionBrief(after).get(build.from)).toEqual(keys);
    expect(weekLayoutBrief({ head: after, today: SUNDAY, weekStart: build.from, unavailable: [], sessionLimits: [] }).training)
      .toMatchObject({ week: { plan: keys } });
  });

  it("held out: a swim-only change to the middle of a phase is offered independently and a failed revision cannot replace it", async () => {
    const { keep, store, deps } = await kept();
    await store.saveState({ roadmap: structuredClone(roadmap) });
    const state = (await store.state())!;
    const head = headOf(state.roadmap!.roadmap);
    const phase = head.intents[0]!;
    const write = (metres: number[]) => JSON.stringify({ phases: [{ ...phase, longestSwimMetres: metres }] });
    const request = { raw: syntheticExport({ asOf: "2027-01-17" }), state, suggestion: "Shorten the middle swim.", day: dayLabel };
    const result = await proposeSeason({ ...request, ask: askWith(write([1500, 1100, 1500])) });
    if (result.status !== "proposed") throw new Error(result.status);
    expect(result.proposal.preview.differences).toEqual([{ weekStart: "2027-01-25", lines: ["Longest swim: 1500 → 1100 m"] }]);
    const { proposalId } = await keep("pool", result.proposal);
    const malformed = await proposeSeason({ ...request, ask: askWith(write([1500, 1100])) });
    expect(malformed.status).not.toBe("proposed");
    expect((await store.state())!.roadmap).toEqual(state.roadmap);
    expect((await applyRequest(deps, { proposalId })).body.kind).toBe("applied");
    const applied = headOf((await store.state())!.roadmap!.roadmap);
    expect(applied.skeleton.weeks).toEqual(head.skeleton.weeks);
    expect(keySessionBrief(applied).get("2027-01-25")).toMatchObject({ longestSwimMetres: 1100, longestSwimBasis: "coach" });
  });

  it("requires a fresh preview if an old draft does not identify the weeks it displayed", async () => {
    const { deps, keep, tables } = await kept();
    const { proposalId } = await keep();
    const [item] = tables.coach_proposals![0]!.items as Record<string, unknown>[];
    delete item!.scheduleKey;
    expect((await deps.replies.seasonProposal(proposalId))?.needsRefresh).toBe(true);
    expect((await applyRequest(deps, { proposalId })).body.kind).toBe("stale");
  });

  it("rejects a changed prescription even when the base revision still matches", async () => {
    const { deps, keep, store, proposal } = await kept();
    const before = await store.state();
    const { proposalId } = await keep("n1", { ...proposal, scheduleKey: "different" });
    expect((await applyRequest(deps, { proposalId })).body.kind).toBe("stale");
    expect(await store.state()).toEqual(before);
  });
  it("uses the selected draft and the athlete's edits together, without saving the plan", async () => {
    const { keep, deps, store, replies, proposal } = await kept();
    const { proposalId } = await keep();
    await replies.decide(proposalId, "stale");
    const before = (await store.state())!;
    const ask = vi.fn<NonNullable<ReplyDeps["ask"]>>(async () => answer(reply(before, {}, (phase) => ({
      ...phase, objective: "Make room for easy riding.", targets: { ...phase.targets, strength: Math.round((phase.targets.strength ?? 0) / 2) },
    }))));
    const retryDeps: ReplyDeps = { ...deps, readExport: async () => ({ ok: true, payload: raw }), env: { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "test-key" }, day: dayLabel, ask };
    const revision = "Keep some time for cycling in the first phase.";
    const next = await tellRequest(retryDeps, { retryId: proposalId, revision });
    expect(next.body.kind).toBe("previewed");
    expect(JSON.parse(ask.mock.calls[0]![1].prepared.body).brief.training.roadmap.revising)
      .toMatchObject({ athleteSaid: revision, coachSuggested: CHANGE, previousProposal: proposal.candidate.phases });
    expect(await replies.seasonProposal(String(next.body.proposalId))).toMatchObject({ status: "pending", noteId: "note-1", replaces: proposalId, because: { athleteSaid: revision, coachSuggested: CHANGE } });
    expect((await replies.seasonProposal(proposalId))?.status).toBe("stale");
    expect(await store.state()).toEqual(before);
  });

  it("is read by a second model, from another deployment, when the athlete asks for it again and the environment turns that on, and the cost of both is counted", async () => {
    const { keep, deps, store, replies } = await kept();
    const { proposalId } = await keep();
    await replies.decide(proposalId, "stale");
    const before = (await store.state())!;
    const ask = vi.fn<NonNullable<ReplyDeps["ask"]>>(async (_config, call) => call.system === REVISION_READER_SYSTEM
      ? answer(JSON.stringify({ changes: [{ refs: ["w0"], what: "Less strength work", arguedBy: "neither", restsOn: "", why: "The request concerns riding." }], account: { matches: true, mismatches: [] } }), 0.2)
      : answer(reply(before, {}, (phase) => ({ ...phase, objective: "Make room for easy riding.", targets: { ...phase.targets, strength: Math.round((phase.targets.strength ?? 0) / 2) } }))));
    const env = { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "test-key", COACH_REVIEW: "1" };
    const next = await tellRequest({ ...deps, readExport: async () => ({ ok: true, payload: raw }), env, day: dayLabel, ask }, { retryId: proposalId, revision: "Keep some time for cycling in the first phase." });
    expect(next.body).toMatchObject({ kind: "previewed" });
    expect(ask.mock.calls.map(([config, call]) => [call.system === REVISION_READER_SYSTEM ? "reader" : "season", config.deployment])).toEqual([["season", "gpt-6-2-sol"], ["reader", "gpt-6-3-astra"]]);
    expect((await replies.seasonProposal(String(next.body.proposalId)))?.preview.lines).toContainEqual({ tone: "warn", text: expect.stringContaining("Less strength work") });
  });

  it("regenerates an old note's proposal against current context and preserves the old preview if generation fails", async () => {
    const { keep, deps, store, replies } = await kept();
    const first = await keep("old-note");
    const state = (await store.state())!;
    const ask = vi.fn<NonNullable<ReplyDeps["ask"]>>(async () => answer("not a plan"));
    const retryDeps: ReplyDeps = { ...deps, readExport: async () => ({ ok: true, payload: raw }), env: { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "test-key" }, day: dayLabel, ask };
    await tellRequest(retryDeps, { tells: [{ kind: "note", text: "Skipped class this week." }] });
    const updatedState = (await store.state())!;
    expect(updatedState.intake).not.toEqual(state.intake);
    const before = await replies.seasonProposal(first.proposalId);
    expect((await tellRequest(retryDeps, { retryId: first.proposalId })).body.kind).toBe("build_failed");
    expect(await replies.seasonProposal(first.proposalId)).toEqual(before);
    ask.mockResolvedValueOnce(answer(reply(updatedState)));
    const next = await tellRequest(retryDeps, { retryId: first.proposalId });
    expect(next.body.kind).toBe("previewed");
    expect(await store.state()).toEqual(updatedState);
    expect(await replies.seasonProposal(String(next.body.proposalId))).toMatchObject({ noteId: "old-note", basis: basisOf(headOf(updatedState.roadmap!.roadmap).id, updatedState.intake), because: { coachSuggested: CHANGE } });
    expect((await replies.seasonProposal(first.proposalId))?.status).toBe("superseded");
    expect(JSON.stringify(ask.mock.calls.at(-1)![1].prepared)).toContain("Skipped class this week.");
  });

  it("keeps it with the note it answers, in the proposals table with no new column, and counts what asking cost as a season call", async () => {
    const { keep, tables, replies, proposal } = await kept();
    const { proposalId } = await keep();
    const row = tables["coach_proposals"]![0]!;
    expect(row).toMatchObject({ id: proposalId, user_id: A, status: "pending", basis: proposal.basis });
    expect((row["items"] as { kind: string; noteId: string }[])[0]).toMatchObject({ kind: "season", noteId: "note-1", suggestion: CHANGE });
    expect(tables["coach_memory"]!.map((entry) => entry["data"])).toEqual([{ costUsd: 0.1, for: "season" }]);
    const [read] = await replies.seasonProposals("1970-01-01T00:00:00Z", 10);
    expect(read).toMatchObject({ id: proposalId, noteId: "note-1", suggestion: CHANGE, because: { coachSuggested: CHANGE }, status: "pending" });
    expect(await replies.seasonProposal(proposalId)).toEqual(read);
    // A reply's own proposals are not season proposals, and the other way round.
    expect(await replies.proposals("1970-01-01T00:00:00Z", 10)).toEqual([]);
  });

  it("replaces a change that was never answered with the newer one, and leaves a decided one as it was", async () => {
    const { keep, tables, replies } = await kept();
    const first = await keep("note-1");
    await replies.decide(first.proposalId, "rejected");
    const second = await keep("note-2");
    const third = await keep("note-3", { ...(await kept()).proposal, suggestion: "Another change." });
    const statuses = Object.fromEntries(tables["coach_proposals"]!.map((row) => [row["id"], row["status"]]));
    expect(statuses[first.proposalId]).toBe("rejected");
    expect(statuses[second.proposalId]).toBe("superseded");
    expect(statuses[third.proposalId]).toBe("pending");
  });

  it("finds a change the athlete answered however many replies they have written since", async () => {
    const { keep, replies, tables } = await kept();
    const { proposalId } = await keep("note-1");
    await replies.decide(proposalId, "rejected");
    // The athlete's replies are kept in the same table, and are many more than the limit asked for.
    for (let i = 0; i < 25; i++) {
      await replies.keep({ text: `words ${i}`, noteId: null, questionId: null, quote: null, costUsd: 0, reading: "proposal", basis: "r1:x", tells: [{ kind: "note", text: "x" }], preview: { title: "Plan change", lines: [], blocked: null, ahead: null, fact: null } });
    }
    expect(tables["coach_proposals"]!.length).toBe(26);
    expect((await replies.seasonProposals("1970-01-01T00:00:00Z", 3, ["approved", "rejected"])).map((entry) => entry.id)).toEqual([proposalId]);
    expect((await replies.seasonProposals("1970-01-01T00:00:00Z", 3)).map((entry) => entry.id)).toEqual([proposalId]);
    expect(await replies.seasonProposals("1970-01-01T00:00:00Z", 3, ["pending"])).toEqual([]);
  });

  it("refuses one too large for the table and reads back only what is a proposal", async () => {
    const { keep, proposal, tables, replies } = await kept();
    await expect(keep("note-1", { ...proposal, suggestion: "x".repeat(70_000) })).rejects.toThrow(/could not be read or kept/);
    expect(tables["coach_proposals"]).toHaveLength(0);
    const { proposalId } = await keep();
    const row = tables["coach_proposals"]![0]!;
    expect(parseSeasonProposal({ ...row, items: [{ kind: "season", noteId: "n", candidate: { phases: [] }, suggestion: "x", preview: {} }] })).toBeNull();
    expect(parseSeasonProposal({ ...row, items: [{ tells: [] }] })).toBeNull();
    const item = (row["items"] as Record<string, unknown>[])[0]!;
    const { kind: _dropped, ...withoutKind } = item;
    void _dropped;
    expect(parseSeasonProposal({ ...row, items: [withoutKind] })).toBeNull();
    expect(parseSeasonProposal({ ...row, items: [item] })).not.toBeNull();
    expect(parseSeasonProposal({ ...row, status: "nonsense" })).toBeNull();
    expect((await replies.seasonProposal(proposalId))!.id).toBe(proposalId);
  });
});

describe("accepting a change the coach proposed", () => {
  it("keeps the season with the change as its next revision, the athlete's intake as it was, and the proposal as approved", async () => {
    const { keep, deps, store, tables } = await kept();
    const before = (await store.state())!;
    const { proposalId } = await keep();
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "applied", undoable: true } });
    const after = (await store.state())!;
    expect(after.roadmap!.roadmap.revisions).toHaveLength(before.roadmap!.roadmap.revisions.length + 1);
    // Kept as of the day it was proposed, not the day it was accepted.
    expect(headOf(after.roadmap!.roadmap)).toMatchObject({ parent: headOf(before.roadmap!.roadmap).id, because: { coachSuggested: CHANGE }, at: "2026-12-01" });
    expect(after.roadmap!.tradeoffs.at(-1)).toContain("far below plan");
    expect(after.intake).toEqual(before.intake);
    expect(after.shared).toBe(true);
    expect(tables["coach_proposals"]![0]).toMatchObject({ status: "approved", decided_at: expect.any(String) });
  });

  it("is applied once: asked again it is decided, and nothing more is kept", async () => {
    const { keep, deps, store } = await kept();
    const { proposalId } = await keep();
    await applyRequest(deps, { proposalId });
    const once = JSON.stringify(await store.state());
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "decided", status: "approved" } });
    expect(JSON.stringify(await store.state())).toBe(once);
  });

  it("asks no model and reads no export", async () => {
    const { keep, deps } = await kept();
    const { proposalId } = await keep();
    const readExport = vi.fn(async () => ({ ok: true as const, payload: raw }));
    await applyRequest({ ...deps, readExport }, { proposalId });
    expect(readExport).not.toHaveBeenCalled();
  });

  it("is stale, and keeps nothing, when what the athlete told the coach has changed since it was proposed", async () => {
    const { keep, deps, store, tables } = await kept();
    const { proposalId } = await keep();
    await store.saveState({ intake: { ...intake, availability: { maxWeeklyMinutes: 900 } } });
    const before = JSON.stringify(tables["coach_state"]);
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "stale" } });
    expect(JSON.stringify(tables["coach_state"])).toBe(before);
    expect(tables["coach_proposals"]![0]!["status"]).toBe("stale");
  });

  it("is stale, and keeps nothing, once another week was carried forward", async () => {
    const { keep, deps, store, tables } = await kept();
    const { proposalId } = await keep();
    const state = (await store.state())!;
    const head = headOf(state.roadmap!.roadmap);
    // A season at a later revision: the athlete's own reply was applied, say.
    const moved = { ...state.roadmap!, roadmap: { revisions: [...state.roadmap!.roadmap.revisions, { ...head, id: "r99", parent: head.id }] } };
    await store.saveState({ roadmap: moved });
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "stale" } });
    expect(headOf((await store.state())!.roadmap!.roadmap).id).toBe("r99");
    expect(tables["coach_proposals"]![0]!["status"]).toBe("stale");
  });

  it("keeps nothing, and says it is stale, when the state changes between being read and being written; the proposal is left for the other write to decide", async () => {
    const { keep, deps, store, tables } = await kept();
    const { proposalId } = await keep();
    const racing = { ...store, state: async () => { const read = await store.state(); tables["coach_state"]![0]!["updated_at"] = "2099-01-01T00:00:00.000Z"; return read; } };
    const roadmapBefore = JSON.stringify(tables["coach_state"]![0]!["roadmap"]);
    expect(await applyRequest({ ...deps, store: racing }, { proposalId })).toEqual({ status: 200, body: { kind: "stale" } });
    expect(JSON.stringify(tables["coach_state"]![0]!["roadmap"])).toBe(roadmapBefore);
    expect(tables["coach_proposals"]![0]!["status"]).toBe("pending");
  });

  it("is stale, and keeps nothing, once the first week of the season is over, and applies until then", async () => {
    const { keep, deps, store, tables } = await kept();
    const { proposalId } = await keep();
    const start = headOf((await store.state())!.roadmap!.roadmap).facts.start;
    const roadmapBefore = JSON.stringify(tables["coach_state"]![0]!["roadmap"]);
    expect(await applyRequest({ ...deps, today: addDaysToYmd(start, 6) }, { proposalId })).toEqual({ status: 200, body: { kind: "stale" } });
    expect(JSON.stringify(tables["coach_state"]![0]!["roadmap"])).toBe(roadmapBefore);
    expect(tables["coach_proposals"]![0]!["status"]).toBe("stale");
    const second = await keep("note-2", { ...(await kept()).proposal });
    expect(await applyRequest({ ...deps, today: addDaysToYmd(start, 5) }, { proposalId: second.proposalId })).toEqual({ status: 200, body: { kind: "applied", undoable: true } });
  });

  it("is stale, and keeps nothing, when the state cannot say when it was last changed", async () => {
    const { keep, deps, store, tables } = await kept();
    const { proposalId } = await keep();
    const unstamped = { ...store, state: async () => { const { updatedAt: _dropped, ...rest } = (await store.state())!; void _dropped; return rest; } };
    const roadmapBefore = JSON.stringify(tables["coach_state"]![0]!["roadmap"]);
    expect(await applyRequest({ ...deps, store: unstamped }, { proposalId })).toEqual({ status: 200, body: { kind: "stale" } });
    expect(JSON.stringify(tables["coach_state"]![0]!["roadmap"])).toBe(roadmapBefore);
  });

  it("is not applied when the season no longer takes it, and stays open", async () => {
    const { keep, deps, tables, proposal } = await kept();
    const { proposalId } = await keep("note-1", { ...proposal, candidate: { ...proposal.candidate, phases: proposal.candidate.phases.slice(1) } });
    const result = await applyRequest(deps, { proposalId });
    expect(result.body).toMatchObject({ kind: "blocked" });
    expect(tables["coach_proposals"]![0]!["status"]).toBe("pending");
  });

  it("is never applied when it was refused as proposed: it is shown with the reason, and stays as it is", async () => {
    const { keep, deps, tables, proposal } = await kept();
    const { proposalId } = await keep("note-1", { ...proposal, preview: { ...proposal.preview, title: "Can't apply", blocked: "A week is too large.", ahead: null, fact: null } });
    const result = await applyRequest(deps, { proposalId });
    expect(result.body).toEqual({ kind: "blocked", reason: "A week is too large." });
    expect(tables["coach_proposals"]![0]!["status"]).toBe("pending");
  });

  it("commits the approval alongside the revised season without a separate decision call", async () => {
    const { keep, deps, store } = await kept();
    const { proposalId } = await keep();
    const undecided = { ...deps, replies: { ...deps.replies, decide: async () => { throw new Error("database is down"); } } };
    expect(await applyRequest(undecided, { proposalId })).toEqual({ status: 200, body: { kind: "applied", undoable: true } });
    expect(headOf((await store.state())!.roadmap!.roadmap).because).toEqual({ coachSuggested: CHANGE });
    expect((await deps.replies.seasonProposal(proposalId))?.status).toBe("approved");
  });

  it("is put back to the season as it was, with what was said of it, while nothing has changed since, and is not once something has", async () => {
    const { keep, deps, store, tables } = await kept();
    const { proposalId } = await keep();
    const before = (await store.state())!;
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "applied", undoable: true } });
    expect(tables["coach_memory"]!.filter((row) => row["topic"] === "coach-undo").map((row) => row["data"])).toEqual([expect.objectContaining({ proposalId, statementId: null, set: {}, remove: [], season: { head: headOf(before.roadmap!.roadmap).id, assumptions: before.roadmap!.assumptions, tradeoffs: before.roadmap!.tradeoffs } })]);
    const undoDeps = { store: deps.store, replies: deps.replies, removeSession: async () => true };
    const applied = (await store.state())!;
    await store.saveState({ intake: { ...applied.intake, toldRuns: [{ date: "2026-12-02", text: "5 km", provenance: "reported" }] } });
    expect(await undoRequest(undoDeps, { proposalId })).toEqual({ status: 200, body: { kind: "changed" } });
    await store.saveState({ intake: applied.intake });
    expect(await undoRequest(undoDeps, { proposalId })).toEqual({ status: 200, body: { kind: "undone" } });
    const after = (await store.state())!;
    expect(JSON.stringify(after.roadmap)).toBe(JSON.stringify(before.roadmap));
    expect(after.intake).toEqual(before.intake);
    expect(tables["coach_proposals"]![0]).toMatchObject({ status: "approved" });
  });
});
