import { describe, expect, it, vi } from "vitest";
import { example, sampleOutlook, walkthrough } from "../../../../coach/src/sample";
import { answerAction, journal, respond } from "../../../../coach/src/training";
import { headCoachConfig, liveConsult, liveRecord } from "./head-coach-live";
import { updateProposal } from "../../../../coach/src/live";
import { adaptationMeters, comparisonMeters, trialMeter, TrialLimit } from "./head-coach-trial";
import { INVESTIGATE } from "./performance";
import type { Send } from "./provider";

const active = { paused: [], restReason: null };
const explanation = { basedOn: [], why: "The last longer effort was demanding.", tradeoff: "Hold the duration steady rather than extending it." };
const milestones = example.goals.flatMap(g => g.date ? [{
  through: g.date, focus: g.title, rationale: "Event", outlook: { ...sampleOutlook, ...active, bridge: null },
}] : []);

function fixture() {
  const record = liveRecord(example, "synthetic");
  const env = { HEAD_COACH_AZURE_ENABLED: "1", COACH_MONTHLY_CAP_USD: "2",
    COACH_AZURE_API_KEY: "unused-test-only", COACH_AZURE_BASE_URL: "https://hta-coach-eu.openai.azure.com/openai/v1" };
  const send = vi.fn<Send>(async () => ({
    status: 200, headers: {}, text: JSON.stringify({
      status: "completed", usage: { input_tokens: 1000, output_tokens: 500 },
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ message: "Review", followUp: null }) }] }],
    }),
  }));
  const keepCost = vi.fn<(amount: number) => Promise<void>>(async () => {});
  const deps = { record, env, send, identity: ["Synthetic Name"], deadline: Date.now() + 285_000,
    intake: { restrictions: { provenance: "reported", none: true, reportedOn: "2027-01-31" } },
    store: { spentInMonth: async () => 0 }, replies: { keepCost } };
  const body = { revision: record.revision, state: walkthrough(), action: "discuss", mode: "manual",
    question: "Synthetic Name, example@example.com asks about the ride." };
  return { deps, body, keepCost, send };
}

describe("live Head Coach provider boundary", () => {
  it("DC-K4: shares only supplied profile context through the identity scrubber", async () => {
    const { deps, body, send } = fixture();
    const profile = { equipment: ["Trap bar: 24 kg"], experience: "Intermediate", trainingYears: 6,
      background: "Synthetic Name trained outdoors", backgroundReportedOn: "2027-01-03" };
    await liveConsult({ ...deps, profile }, body);
    const wire = JSON.parse(send.mock.calls[0]![0].body);
    const brief = JSON.parse(wire.input.split("Athlete context:\n")[1]).brief.garmin;
    expect(brief.athleteProfile).toMatchObject({ equipment: profile.equipment, experience: "Intermediate", trainingYears: 6 });
    expect(JSON.stringify(brief.athleteProfile)).not.toContain("Synthetic Name");
    expect(brief.athleteProfile.background).toContain("trained outdoors");
    await liveConsult({ ...deps, profile: { equipment: ["Rower"] } }, body);
    const changed = JSON.parse(JSON.parse(send.mock.calls[1]![0].body).input.split("Athlete context:\n")[1]).brief.garmin;
    expect(changed.athleteProfile).toEqual({ equipment: ["Rower"] });
    await liveConsult({ ...deps, profile: { equipment: [] } }, body);
    const unknown = JSON.parse(JSON.parse(send.mock.calls[2]![0].body).input.split("Athlete context:\n")[1]).brief.garmin;
    expect(unknown.athleteProfile).toEqual({ equipment: "not recorded" });
  });

  it("DC-K4: identifies unconfirmed regular days and week-specific days in the serialized brief, including follow-ups", async () => {
    const { deps, body, send } = fixture();
    send.mockResolvedValue({ status: 400, headers: {}, text: "{}" });
    const all = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
    const initial = { ...body.state, accepted: null, pending: null, available: [...all], regularDays: [...all] };
    const cases = [
      { state: initial, available: [...all], mode: "manual" as const, expected: ["unconfirmed default", "unconfirmed default"] },
      { state: { ...initial, daysConfirmed: true as const }, available: [...all], mode: "manual" as const,
        expected: ["confirmed", "confirmed regular days"] },
      { state: initial, available: ["Tue" as const, "Thu" as const], mode: "manual" as const,
        expected: ["unconfirmed default", "week override"] },
      { state: { ...initial, question: { text: "Which pool?", week: initial.week, action: "plan" as const,
        available: ["Tue" as const, "Thu" as const] } }, available: [...all], mode: "answer" as const,
        expected: ["unconfirmed default", "week override"] },
      { state: initial, available: [...all], daysEdited: true as const, mode: "manual" as const,
        expected: ["unconfirmed default", "week override"] },
      { state: respond(deps.record.athlete, initial, "Plan", { message: "Check", proposal: null, followUp: "Which pool?" },
        "plan", [...all], "manual", false, true), available: [...all], mode: "answer" as const,
        expected: ["unconfirmed default", "week override"] },
    ];
    for (const [i, test] of cases.entries()) {
      const { expected, ...input } = test;
      await expect(liveConsult(deps, { ...body, action: "plan", ...input })).rejects.toMatchObject({ code: "http" });
      const wire = JSON.parse(send.mock.calls[i]![0].body);
      const brief = JSON.parse(wire.input.split("Athlete context:\n")[1]).brief.garmin;
      expect([brief.regularDaysBasis, brief.availableDaysBasis]).toEqual(expected);
      if (i === 2 || i === 3) expect(brief.availableDays).toEqual(["Tue", "Thu"]);
      else expect(brief.availableDays).toEqual(all);
    }
  });

  it.each(["unsupported_parameter", "unsupported_value", "invalid_json_schema"])(
    "never downgrades or resends Head Coach after %s", async code => {
      const { deps, body, send, keepCost } = fixture();
      send.mockResolvedValue({ status: 400, headers: {}, text: JSON.stringify({ error: { code, param: "text.format" } }) });
      await expect(liveConsult(deps, body)).rejects.toMatchObject({ code: "http" });
      expect(send).toHaveBeenCalledOnce();
      expect(keepCost).not.toHaveBeenCalled();
    });

  it("uses a closed strict Responses format with shared definitions across modes, not a second schema in instructions", async () => {
    const { deps, body, send } = fixture();
    const state = { ...body.state, available: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] };
    const initial = { ...state, accepted: null };
    const loaded = liveRecord({ ...example, maxes: [{ exercise: "Épaulé", kg: 100, loadable: true }] }, "synthetic");
    const review = { ...state, reviewDue: true };
    const cases = [
      { action: "discuss", state }, { action: "plan", state: initial }, { action: "adjust", state },
      { action: "next", state }, { action: "adjust", state: review, mode: "automatic" },
      { action: "plan", state: { ...initial, question: { text: "Access?", week: state.week, action: "plan" } }, mode: "answer" },
      { action: "adjust", state: { ...state, approvedGoals: [] } },
      { action: "plan", state: { ...initial, available: [] } },
      { action: "discuss", state: initial, suggestActions: true },
      { action: "discuss", state: initial, suggestActions: true, suggestGoal: true },
      { action: "adjust", state, record: liveRecord({ ...example,
        maxes: [{ exercise: "Épaulé", kg: 100, loadable: true }],
        // A different set of permitted sports on every day.
        absences: [[], ["run"], ["bike"], ["swim"], ["strength"], ["hyrox"], ["run", "strength"]].flatMap((away, offset) => {
          const date = new Date(Date.parse(`${state.week}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
          return away.map(modality => ({ modality: modality as "run", from: date, until: date }));
        }) }, "synthetic") },
    ];
    send.mockResolvedValue({ status: 400, headers: {}, text: "{}" });
    for (const [i, { record: own, ...test }] of cases.entries()) {
      const record = own ?? (i % 2 ? loaded : deps.record);
      await expect(liveConsult({ ...deps, record }, { ...body, revision: record.revision, ...test })).rejects.toMatchObject({ code: "http" });
      const wire = JSON.parse(send.mock.calls[i]![0].body);
      expect(wire.instructions).not.toMatch(/additionalProperties|\$defs|JSON schema|Épaulé/);
      expect(wire.text.format).toMatchObject({ type: "json_schema", name: "head_coach", strict: true, schema: { type: "object" } });
      const { schema } = wire.text.format;
      expect(schema.anyOf).toBeUndefined();
      const fields = schema.properties;
      const question = fields.followUp.anyOf[0];
      expect((question.$ref ? schema.$defs[question.$ref.split("/").at(-1)] : question).description).toContain("360 characters");
      if (fields.seasonReview) {
        for (const field of ["comparison", "path"]) expect(fields.seasonReview.properties[field].description).toContain("360 characters");
      }
      if (fields.proposal) {
        const branch = fields.proposal.anyOf[0];
        expect((branch.anyOf?.[0] ?? branch).properties.progression.description).toContain("320 characters");
        for (const field of ["why", "tradeoff"]) expect(fields.message.anyOf[0].properties[field].description).toContain("320 characters");
      }
      type Node = { type?: string; properties?: Record<string, Node>; additionalProperties?: boolean; required?: string[];
        anyOf?: Node[]; items?: Node; $ref?: string };
      const seen = new Set<Node>();
      let count = 0;
      function visit(node: Node, depth: number) {
        expect(Object.keys(node).filter(key => !["type", "enum", "description", "properties", "required",
          "additionalProperties", "items", "anyOf", "$ref", "$defs"].includes(key))).toEqual([]);
        if (node.$ref) return visit(schema.$defs[node.$ref.split("/").at(-1)!], depth);
        if (node.type === "object") {
          expect(depth).toBeLessThan(5);
          expect(node.additionalProperties).toBe(false);
          const keys = Object.keys(node.properties!);
          expect(node.required).toEqual(keys);
          if (!seen.has(node)) count += keys.length;
          seen.add(node);
          Object.values(node.properties!).forEach(child => visit(child, depth + 1));
        }
        if (node.items) visit(node.items, depth);
        node.anyOf?.forEach(child => visit(child, depth));
      }
      visit(schema, 0);
      expect(count).toBeLessThanOrEqual(100);
      console.log("COUNT", i, count);
      if (test.mode === "automatic") expect(JSON.stringify(schema.properties.decision.enum)).toContain("keep");
      if (i === 1) expect(JSON.stringify(schema).match(/Épaulé/g)).toHaveLength(1);
      if (i === 6) expect(schema.properties).not.toHaveProperty("seasonReview");
    }
    expect(send).toHaveBeenCalledTimes(cases.length);
  });

  it("DC-K4: considers only adjusting a pending proposal, never replaces it on a discussion or an ambiguous request", async () => {
    const { deps, body, send, keepCost } = fixture();
    const state = { ...body.state, pending: body.state.accepted,
      draft: { week: body.state.week, available: body.state.available, reason: "Existing draft" } };
    const inquire = async (question: string, output: unknown) => {
      send.mockResolvedValueOnce({ status: 200, headers: {}, text: JSON.stringify({
        status: "completed", usage: { input_tokens: 1000, output_tokens: 500 },
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }],
      }) });
      return (await liveConsult(deps, { ...body, state, question, suggestActions: true })).reply!;
    };
    const question = "If I swapped the trail series for a long cycling event, what might I lose?";
    const answer = { message: "More time on the bike would leave less room for trail work.", followUp: null };
    const hypothetical = await inquire(question, { ...answer, suggestedAction: null });
    expect(hypothetical).toEqual({ ...answer, proposal: null });
    expect(respond(deps.record.athlete, state, question, hypothetical, "discuss")).toMatchObject({
      accepted: state.accepted, pending: state.pending, draft: state.draft, decisions: [],
    });
    const followUp = "Which session do you want to move?";
    const unclear = await inquire("Move that one.", { message: "I see two runs.", followUp, suggestedAction: "adjust" });
    expect(unclear).toEqual({ message: "I see two runs.", followUp, proposal: null });
    await expect(inquire("Go ahead.", { ...answer, suggestedAction: "next" })).rejects.toThrow();
    await expect(inquire("Go ahead.", { ...answer, suggestedAction: "accept" })).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(4);
    expect(keepCost).toHaveBeenCalledTimes(4);
    const wire = JSON.parse(send.mock.calls[0]![0].body);
    expect(wire.instructions).toMatch(/hypothetical/);
    expect(wire.text.format.schema.properties.suggestedAction.anyOf[0].enum).toEqual(["adjust"]);
    expect(JSON.parse(wire.input.split("Athlete context:\n")[1]).brief.garmin).toMatchObject({
      question, actionWeeks: { adjust: state.week }, proposedNotAccepted: state.pending,
    });
  });

  it("DC-K4: a new plan over an open draft sends the athlete's words, not the earlier advice", async () => {
    const { deps, body, send } = fixture();
    const correction = "I had a cold that week.";
    const talked = respond(deps.record.athlete, body.state, correction,
      { message: "Cap every week at 311 minutes.", proposal: null });
    const state = { ...talked, pending: talked.accepted,
      draft: { week: talked.week, available: talked.available, reason: "Existing draft" } };
    send.mockResolvedValue({ status: 400, headers: {}, text: "{}" });
    for (const [i, action] of (["plan", "adjust"] as const).entries()) {
      await expect(liveConsult(deps, { ...body, state, action, question: "Plan my season." })).rejects.toMatchObject({ code: "http" });
      const input: string = JSON.parse(send.mock.calls[i]![0].body).input;
      expect(input).toContain(correction);
      expect(input.includes("311 minutes")).toBe(action === "adjust");
    }
  });

  it("DC-D5, DC-K4: keeps ordinary answers available when there is no eligible draft and checks the actual target week", async () => {
    const { deps, body, send } = fixture();
    const booking = { date: "2027-02-16", sport: "swim", title: "Booked", minutes: null };
    const ask = async (record: typeof deps.record, state = body.state) => {
      await liveConsult({ ...deps, record }, { ...body, revision: record.revision, state, suggestActions: true });
      return JSON.parse(send.mock.calls.at(-1)![0].body).text.format.schema.properties;
    };
    expect(await ask(liveRecord({ ...example, limitations: ["Active"] }, "synthetic"))).not.toHaveProperty("suggestedAction");
    const partial = liveRecord({ ...example, bookings: [booking] }, "synthetic");
    const quiet = { status: 200, headers: {}, text: JSON.stringify({
      status: "completed", usage: { input_tokens: 1000, output_tokens: 500 },
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({
        message: "That workout is booked.", followUp: null, suggestedAction: null,
      }) }] }],
    }) };
    // A question asked in place of this week's plan leaves next week open.
    send.mockResolvedValueOnce(quiet);
    expect((await ask(deps.record, { ...body.state, question: { action: "adjust", week: body.state.week, text: "Which race?" } }))
      .suggestedAction.anyOf[0].enum).toEqual(["next"]);
    send.mockResolvedValueOnce(quiet);
    expect((await ask(partial)).suggestedAction.anyOf[0].enum).toEqual(["plan", "adjust"]);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("DC-K4: asks once before adjusting an approved week and uses the selected days for the draft after an answer", async () => {
    const { deps, body, send, keepCost } = fixture();
    const record = liveRecord({ ...example, asOf: "2027-02-10", history: [
      { date: "2027-02-04", sport: "run", minutes: 30, effort: 9 },
      { date: "2027-02-08", sport: "run", minutes: 20, effort: 9 },
    ] }, "synthetic");
    const question = "Both runs felt unusually hard even after backing off. Adjust the rest of this week.";
    const followUp = "What effort were you aiming for on those runs?";
    const available = ["Thu" as const];
    const answer = "Both were meant to be easy.";
    const seasonReview = { decision: "uncertain", comparison: "High effort on both runs.", path: "Hold progression." };
    const proposal = { ...active, changes: { refs: ["S3", "S4"], reason: "Use the remaining day." },
      intent: ["run"], revision: null, milestones: null, progression: "Hold", reassess: "Compare effort", week: {
      Thu: [{ sport: "run", purpose: "Easy", minutes: 15, steps: ["Conversational effort"], stepMinutes: null }],
    } };
    send.mockImplementation(async request => {
      const { input } = JSON.parse(request.body);
      const brief = JSON.parse(input.split("Athlete context:\n")[1]).brief.garmin;
      const output = brief.answerToOpenQuestion
        ? { seasonReview, decision: "revise", message: { basedOn: [{ date: "2027-02-08", sport: "run" }],
          why: "Easy work has felt harder than intended.", tradeoff: "Shorten the next effort instead of adding more time." }, followUp: null, proposal }
        : { seasonReview, message: "Check intent before changing Thursday.", followUp, proposal: null };
      return { status: 200, headers: {}, text: JSON.stringify({
        status: "completed", usage: { input_tokens: 1000, output_tokens: 500 },
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }],
      }) };
    });
    const first = await liveConsult({ ...deps, record }, { ...body, revision: record.revision, action: "adjust", question, available });
    expect(send).toHaveBeenCalledOnce();
    expect(first.reply).toMatchObject({ followUp, proposal: null });
    const open = journal.parse(respond(record.athlete, body.state, question, first.reply!, "adjust", available));
    expect(open).toMatchObject({ accepted: body.state.accepted, pending: null, available: body.state.available,
      question: { action: "adjust", week: body.state.week, text: followUp, available } });
    const action = answerAction(open, record.athlete);
    const second = await liveConsult({ ...deps, record }, { revision: record.revision, state: open, action,
      mode: "answer", question: answer, available: body.state.available });
    expect(send).toHaveBeenCalledTimes(2);
    expect(keepCost).toHaveBeenCalledTimes(2);
    const [request, reply] = send.mock.calls.map(([r]) => JSON.parse(r.body));
    expect(request.instructions).toContain(INVESTIGATE);
    expect(reply.instructions).toContain(INVESTIGATE);
    expect(JSON.parse(reply.input.split("Athlete context:\n")[1]).brief.garmin).toMatchObject({
      availableDays: available, openQuestion: { text: followUp }, answerToOpenQuestion: answer,
    });
    const draft = respond(record.athlete, open, answer, second.reply!, action, body.state.available, "answer");
    expect(draft.question).toBeUndefined();
    expect(draft.accepted).toEqual(walkthrough().accepted);
    expect(draft).toMatchObject({ available: body.state.available, draft: { available },
      pending: { sessions: [...body.state.accepted!.sessions.slice(0, 2), { day: "Thu", minutes: 15 }] },
      answers: [{ text: followUp, answer }] });
  });

  it.each([true, false])("DC-K4: offers date-only edits to the first draft without approving or regenerating its season (from discussion: %s)", async fromDiscussion => {
    const { deps, body, send, keepCost } = fixture();
    const original = body.state.accepted!;
    const first = respond(deps.record.athlete, { ...body.state, accepted: null }, "Draft my season.",
      { message: "First draft.", proposal: original }, "plan");
    const question = fromDiscussion ? "Put the shorter run on Tuesday instead." : "Swap the ride and the strength workout.";
    const state = fromDiscussion ? respond(deps.record.athlete, first, question,
      { message: "That would free up the afternoon.", proposal: null, suggestedAction: "adjust" }) : first;
    const moves = fromDiscussion ? [{ ref: "S3", day: "Tue" }] : [{ ref: "S4", day: "Tue" }, { ref: "S2", day: "Sat" }];
    const reassess = "Check how the new pairing felt before repeating it.";
    send.mockResolvedValueOnce({ status: 200, headers: {}, text: JSON.stringify({
      status: "completed", usage: { input_tokens: 1000, output_tokens: 500 },
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({
        proposal: { moves, reassess }, message: explanation, followUp: null,
      }) }] }],
    }) });
    const { reply } = await liveConsult(deps, { ...body, state, action: "adjust", question, available: first.draft!.available,
      ...(fromDiscussion && { fromDiscussion }) });
    expect(send).toHaveBeenCalledOnce();
    expect(keepCost).toHaveBeenCalledOnce();
    const wire = JSON.parse(send.mock.calls[0]![0].body);
    const brief = JSON.parse(wire.input.split("Athlete context:\n")[1]).brief.garmin;
    expect(brief).toMatchObject({ question, accepted: null, proposedNotAccepted: original });
    expect(brief).not.toHaveProperty("approvedPhases");
    const { schema, strict } = wire.text.format;
    expect(strict).toBe(true);
    expect(schema.properties).not.toHaveProperty("seasonReview");
    expect(schema.properties.proposal.anyOf).toContainEqual(expect.objectContaining({
      required: ["moves", "reassess"], additionalProperties: false,
    }));
    const [long, strength, short, ride] = original.sessions;
    const next = respond(deps.record.athlete, state, question, reply!, "adjust", first.draft!.available, "manual", fromDiscussion);
    expect(next.accepted).toBeNull();
    expect(next.pending).toEqual({ ...original, reassess, sessions: fromDiscussion
      ? [long, strength, { ...short, day: "Tue" }, ride]
      : [long, { ...ride, day: "Tue" }, short, { ...strength, day: "Sat" }] });
    expect(next.decisions).toMatchObject([{ outcome: "superseded", proposal: original }]);
  });

  it.each([
    { linked: [] },
    { linked: ["bike"] },
    { linked: ["run"] },
  ])("DC-K4: a pending-plan refresh gives a Coach target only to confirmed matches ($linked)", async ({ linked }) => {
    const { deps, body, send } = fixture();
    send.mockResolvedValue({ status: 400, headers: {}, text: "{}" });
    const worked = { bike: "2027-02-06", run: "2027-02-01" } as const;
    const athlete = { ...example, history: example.history.map(s => ({ ...s, refs: [`${s.sport}-${s.date}`] })) };
    const record = liveRecord(athlete, "synthetic");
    const sample = walkthrough();
    const sessions = sample.accepted!.sessions.map(s => ({ ...s, id: crypto.randomUUID() }));
    const links = (linked as ("bike" | "run")[]).map(sport => ({
      sessionId: sessions.find(s => s.sport === sport)!.id, refs: [`${sport}-${worked[sport]}`],
    }));
    const accepted = { ...sample.accepted!, sessions };
    const statement = "Those sessions came from somewhere else and were meant to be hard.";
    const state = journal.parse(respond(record.athlete, { ...sample, week: "2027-02-01", accepted, pending: accepted, links },
      statement, { message: "Noted.", proposal: null }));
    const { kind: _kind, ...command } = updateProposal(state, record.athlete);
    await liveConsult({ ...deps, record }, { ...body, ...command, revision: record.revision, state }).catch(() => {});
    const wire = JSON.parse(send.mock.calls[0]![0].body);
    expect(wire.instructions).toContain("coachPurpose");
    expect(wire.input).toContain(statement);
    const brief = JSON.parse(wire.input.split("Athlete context:\n")[1]).brief.garmin;
    for (const sport of ["bike", "run"] as const) {
      const entries = [...brief.observedThisWeek, ...brief.recent.flatMap((w: { sessions: object[] }) => w.sessions)]
        .filter(s => s.date === worked[sport] && s.sport === sport);
      expect(entries.length).toBeGreaterThan(0);
      const purpose = (linked as string[]).includes(sport) ? sessions.find(s => s.sport === sport)!.purpose : undefined;
      for (const entry of entries) expect(entry.coachPurpose).toBe(purpose);
    }
  });

  it("does not start a full rewrite with only seconds left, but accounts for the initial response", async () => {
    const { deps, body, send, keepCost } = fixture();
    await expect(liveConsult({ ...deps, deadline: Date.now() + 10_000 }, { ...body, action: "adjust" }))
      .rejects.toMatchObject({ code: "timeout" });
    expect(send).toHaveBeenCalledOnce();
    expect(keepCost).toHaveBeenCalledOnce();
  });

  it("fits a full-evidence correction after a large rejected draft without resending the draft", async () => {
    const { deps, body, send, keepCost } = fixture();
    const env = { ...deps.env, HEAD_COACH_AZURE_ENABLED: "0", HEAD_COACH_TRIAL_BINDING: "fixture" };
    const maxes = Array.from({ length: 13 }, (_, i) => ({ exercise: `Développé variation ${i + 1}`, kg: 100, loadable: true }));
    const record = liveRecord({ ...example, maxes, history: Array.from({ length: 14 }, (_, i) => ({
      date: example.asOf, sport: "strength", minutes: 15, sets: Array.from({ length: 24 }, (_, j) => ({
        exercise: `Développé ${i + 1} variation ${j + 1}`, reps: 5, kg: 75, rpe: 8,
      })),
    })) }, "synthetic");
    const plan = { ...body, revision: record.revision, state: { ...body.state, accepted: null,
      available: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] }, action: "plan" };
    const valid = { message: explanation, followUp: null, proposal: { ...active, intent: ["bike"], milestones, progression: "Build", reassess: "Review",
      week: Object.fromEntries(plan.state.available.map(day => [day, []])) } };
    const invalid = { ...valid, proposal: { ...valid.proposal, week: {
      ...valid.proposal.week, Tue: [{ sport: "bike", minutes: 30, purpose: "Endurance",
        steps: Array(13).fill("DO NOT ECHO".repeat(210)), stepMinutes: [50] }],
    } } };
    const timing = [6, ...Array(12).fill(2)];
    for (const output of [invalid, { stepMinutes: timing }]) send.mockResolvedValueOnce({ status: 200, headers: {}, text: JSON.stringify({
      model: "gpt-6-2-sol", status: "completed", usage: { input_tokens: 16109, output_tokens: 10172 },
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }],
    }) });
    const result = await liveConsult({ ...deps, env, trial: true, record }, plan);
    expect(result.reply?.proposal?.sessions).toMatchObject([{ sport: "bike", stepMinutes: timing, steps: invalid.proposal.week.Tue[0]!.steps }]);
    expect(result.trial).toEqual({ attempts: 2, upperMicros: 340782 });
    expect(keepCost).toHaveBeenCalledTimes(2);
    const [first, second] = send.mock.calls.map(([r]) => r.body);
    expect(JSON.parse(second!).text.format.schema.required).toEqual(["stepMinutes"]);
    const brief = (wire: string) => JSON.parse(JSON.parse(wire).input.split("Athlete context:\n")[1]).brief.garmin;
    expect(second).not.toMatch(/DO NOT ECHO|Synthetic Name|example@example\.com/);
    const { problem, repairContext, ...retained } = brief(second!);
    expect(problem).toBeTruthy();
    expect(repairContext).toMatchObject({ day: "Tue", sport: "bike", minutes: 30 });
    expect(repairContext.steps).toHaveLength(13);
    expect(retained).toEqual(brief(first!));
    expect(retained.strengthChoices.continue).toHaveLength(maxes.length);
    expect(retained.last.at(-1).sets).toHaveLength(24);
    expect(Buffer.byteLength(second!) - Buffer.byteLength(first!)).toBeLessThanOrEqual(1024);
  });

  it("holds the full UTF-8 request and correction against each share of the $1.50 pair", async () => {
    const config = headCoachConfig(fixture().deps.env)!;
    const transport = vi.fn<Send>(async () => ({ status: 200, headers: {}, text: JSON.stringify({
      model: config.deployment, status: "completed", usage: { input_tokens: 50_000, output_tokens: 10_000 },
    }) }));
    const packet = (size: number, max: number) => ({ url: `${config.baseUrl}/responses`, headers: {}, timeoutMs: 1000,
      body: JSON.stringify({ store: false, model: config.deployment, input: "ä".repeat(size), instructions: "Plan", max_output_tokens: max }) });
    const { head, legacy } = comparisonMeters(config, [], transport);
    await Promise.all([head.send(packet(26000, 12000)), legacy.send(packet(26000, 16000))]);
    await legacy.send(packet(26000, 24000));
    await expect(head.send(packet(20000, 12000))).rejects.toThrow(TrialLimit);
    await expect(legacy.send(packet(30000, 24000))).rejects.toThrow(TrialLimit);
    expect(head.summary()).toEqual({ attempts: 1, upperMicros: 270000 });
    expect(legacy.summary()).toEqual({ attempts: 2, upperMicros: 540000 });
    expect(transport).toHaveBeenCalledTimes(3);
  });

  it.each(["historical", "revision"] as const)("fits %s corrections at 120k per send but never exceeds $1.10 + $1.90 or the send counts", async mode => {
    const config = headCoachConfig(fixture().deps.env)!;
    const transport = vi.fn<Send>(async request => ({ status: 200, headers: {}, text: JSON.stringify({
      model: config.deployment, status: "completed",
      usage: { input_tokens: Buffer.byteLength(request.body) + 1024, output_tokens: JSON.parse(request.body).max_output_tokens },
    }) }));
    const packet = (max: number, input = 120_000) => {
      const body = JSON.stringify({ store: false, model: config.deployment, input: "", instructions: "Plan", max_output_tokens: max });
      return { url: `${config.baseUrl}/responses`, headers: {}, timeoutMs: 1000,
        body: body.replace('""', `"${" ".repeat(input - 1024 - Buffer.byteLength(body))}"`) };
    };
    const { head, legacy } = comparisonMeters(config, [], transport, mode);
    for (const max of [12000, 12000]) await head.send(packet(max));
    for (const max of [16000, 24000, 24000]) await legacy.send(packet(max));
    expect(head.summary()).toEqual({ attempts: 2, upperMicros: 1_008_000 });
    expect(legacy.summary()).toEqual({ attempts: 3, upperMicros: 1_848_000 });
    await expect(head.send(packet(12000))).rejects.toThrow(TrialLimit);
    await expect(legacy.send(packet(24000))).rejects.toThrow(TrialLimit);
    const over = comparisonMeters(config, [], transport, mode);
    await expect(over.head.send(packet(12000, 120_001))).rejects.toThrow(TrialLimit);
    expect(over.head.refusal()).toBe("input_limit");
    // With higher configured prices these packets land exactly on each arm's ceiling.
    const priced = { ...config, price: { ...config.price, inputPerMTok: 4, outputPerMTok: 16 } };
    for (const extra of [0, 1]) {
      const pair = comparisonMeters(priced, [], transport, mode);
      await pair.head.send(packet(12000, 89_500));
      await pair.legacy.send(packet(16000, 73_000));
      await pair.legacy.send(packet(24000, 73_000));
      if (extra) {
        await expect(pair.head.send(packet(12000, 89_501))).rejects.toThrow(TrialLimit);
        await expect(pair.legacy.send(packet(24000, 73_001))).rejects.toThrow(TrialLimit);
        expect([pair.head.refusal(), pair.legacy.refusal()]).toEqual(["cost_limit", "cost_limit"]);
      } else {
        await pair.head.send(packet(12000, 89_500));
        await pair.legacy.send(packet(24000, 73_000));
        expect(pair.head.summary().upperMicros).toBe(1_100_000);
        expect(pair.legacy.summary().upperMicros).toBe(1_900_000);
      }
    }
    expect(transport).toHaveBeenCalledTimes(13);
  });

  it("reserves the five adaptation sends and corrections up to exactly $3, refusing even one extra UTF-8 byte", async () => {
    const config = headCoachConfig(fixture().deps.env)!;
    const transport = vi.fn<Send>(async request => ({ status: 200, headers: {}, text: JSON.stringify({
      model: config.deployment, status: "completed",
      usage: { input_tokens: Buffer.byteLength(request.body) + 1024, output_tokens: 12000 },
    }) }));
    const packet = (bytes: number) => {
      const body = JSON.stringify({ store: false, model: config.deployment, input: "ä", instructions: "Plan", max_output_tokens: 12000 });
      return { url: `${config.baseUrl}/responses`, headers: {}, timeoutMs: 1000,
        body: body.replace("ä", "ä" + " ".repeat(bytes - Buffer.byteLength(body) - 1024)) };
    };
    const meters = [...adaptationMeters(config, [], transport).values()];
    await Promise.all(meters.map(m => m.send(packet(52000))));
    await Promise.all(meters.map(m => m.send(packet(52000))));
    expect(meters.reduce((sum, m) => sum + m.summary().upperMicros!, 0)).toBe(3000000);
    const excess = adaptationMeters(config, [], transport).get("normal")!;
    await excess.send(packet(52000));
    await expect(excess.send(packet(52001))).rejects.toThrow(TrialLimit);
    expect(excess.refusal()).toBe("cost_limit");
    expect(transport).toHaveBeenCalledTimes(11);
  });

  it("stops both arms after an ambiguous send and counts only actual attempts", async () => {
    const config = headCoachConfig(fixture().deps.env)!;
    const transport = vi.fn<Send>().mockRejectedValue(new Error("Dropped"));
    const packet = { url: `${config.baseUrl}/responses`, headers: {}, timeoutMs: 1000,
      body: JSON.stringify({ store: false, model: config.deployment, input: "Week", instructions: "Plan", max_output_tokens: 12000 }) };
    const { head, legacy } = comparisonMeters(config, [], transport);
    await expect(head.send(packet)).rejects.toThrow("Dropped");
    await expect(head.send(packet)).rejects.toThrow(TrialLimit);
    await expect(legacy.send(packet)).rejects.toThrow(TrialLimit);
    expect(head.summary()).toEqual({ attempts: 1, upperMicros: null });
    expect(legacy.summary()).toEqual({ attempts: 0, upperMicros: 0 });
    expect(transport).toHaveBeenCalledOnce();
  });

  it("allows both verified EU resource endpoints and binds the trial to the configured one", async () => {
    const { deps } = fixture();
    const service = "https://hta-coach-eu.cognitiveservices.azure.com/openai/v1";
    const env = { ...deps.env, COACH_AZURE_BASE_URL: `${service}/`, HEAD_COACH_AZURE_ENABLED: "0", HEAD_COACH_TRIAL_BINDING: "fixture" };
    const config = headCoachConfig(env, true);
    expect(config?.baseUrl).toBe(service);
    expect(headCoachConfig({ ...env, COACH_AZURE_BASE_URL: service.replace("hta-coach-eu", "other") }, true)).toBeNull();
    const send = vi.fn<Send>(async () => ({ status: 200, headers: {}, text: "{}" }));
    const request = {
      url: `${service}/responses`, headers: {}, timeoutMs: 1000,
      body: JSON.stringify({ model: "gpt-6-2-sol", store: false, instructions: "Plan", input: "Week", max_output_tokens: 12000 }),
    };
    await trialMeter(config!, send).send(request);
    await expect(trialMeter(config!, send).send({ ...request, url: `${deps.env.COACH_AZURE_BASE_URL}/responses` })).rejects.toThrow(TrialLimit);
    expect(send).toHaveBeenCalledOnce();
  });

  it("holds the full output and input byte bound for the correction against the same $0.50", async () => {
    const { deps } = fixture();
    const config = headCoachConfig(deps.env)!;
    const transport = vi.fn<Send>(async () => ({
      status: 200, headers: {}, text: JSON.stringify({ model: config.deployment, status: "completed",
        usage: { input_tokens: 10000, output_tokens: 10000, total_tokens: 20000 } }),
    }));
    const request = (length: number) => ({
      url: `${config.baseUrl}/responses`, headers: {}, timeoutMs: 1000,
      body: JSON.stringify({ model: config.deployment, store: false, instructions: "Plan", input: "x".repeat(length), max_output_tokens: 12000 }),
    });
    const capped = trialMeter(config, transport);
    await capped.send(request(40000));
    await expect(capped.send(request(70000))).rejects.toThrow(TrialLimit);
    expect(transport).toHaveBeenCalledOnce();
    const fitting = trialMeter(config, transport);
    await fitting.send(request(40000));
    await fitting.send(request(50000));
    expect(fitting.summary()).toEqual({ attempts: 2, upperMicros: 300000 });
    await expect(fitting.send(request(100))).rejects.toThrow(TrialLimit);
    const unknown = trialMeter(config, transport);
    transport.mockResolvedValueOnce({ status: 200, headers: {}, text: "{}" });
    await unknown.send(request(40000));
    expect(unknown.summary()).toEqual({ attempts: 1, upperMicros: null });
    await expect(unknown.send(request(100))).rejects.toThrow(TrialLimit);
    expect(transport).toHaveBeenCalledTimes(4);
  });

  it.each([
    { http: 200, status: "completed", usage: { input_tokens: 0, output_tokens: 500 } },
    { http: 200, status: "completed", usage: { input_tokens: 1000, output_tokens: 0 } },
    { http: 200, status: "completed", usage: { input_tokens: 1000, output_tokens: 500, total_tokens: 1900 } },
    { http: 200, status: "in_progress", usage: { input_tokens: 1000, output_tokens: 500 } },
    { http: 202, status: "completed", usage: { input_tokens: 1000, output_tokens: 500 } },
  ])("refuses a trial correction when the response cannot confirm usage: %j", async ({ http, ...response }) => {
    const { deps, body, send } = fixture();
    const env = { ...deps.env, HEAD_COACH_AZURE_ENABLED: "0", HEAD_COACH_TRIAL_BINDING: "fixture" };
    send.mockResolvedValue({ status: http, headers: {}, text: JSON.stringify({
      model: "gpt-6-2-sol", ...response, output: [{ type: "message", content: [{ type: "output_text",
        text: JSON.stringify({ message: "Clarify", followUp: "Which day?", proposal: null }) }] }],
    }) });
    await expect(liveConsult({ ...deps, env, trial: true }, { ...body, action: "plan", state: { ...body.state, accepted: null } }))
      .rejects.toThrow(TrialLimit);
    expect(send).toHaveBeenCalledOnce();
  });

  it("meters a one-time plan and the model's correction without turning on routine coaching", async () => {
    const { deps, body, send, keepCost } = fixture();
    const env = { ...deps.env, HEAD_COACH_AZURE_ENABLED: "0", HEAD_COACH_TRIAL_BINDING: "fixture" };
    expect(headCoachConfig(env)).toBeNull();
    const plan = { ...body, state: { ...body.state, accepted: null }, action: "plan" };
    expect(await liveConsult({ ...deps, env }, plan)).toEqual({ disabled: true });
    expect(await liveConsult({ ...deps, env, trial: true }, body)).toEqual({ disabled: true });
    expect(send).not.toHaveBeenCalled();
    const proposal = { intent: [], paused: [], restReason: "Recover after travel.", milestones, progression: "Steady", reassess: "Compare",
      week: { Mon: [], Tue: [], Thu: [], Sat: [] } };
    for (const output of [{ message: "Check priorities", followUp: "Which event?", proposal: null }, { proposal, message: explanation, followUp: null }]) {
      send.mockResolvedValueOnce({ status: 200, headers: {}, text: JSON.stringify({
        model: "gpt-6-2-sol", status: "completed", usage: { input_tokens: 1000, output_tokens: 500 },
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }],
      }) });
    }
    const result = await liveConsult({ ...deps, env, trial: true }, plan);
    expect(result.reply?.proposal).toMatchObject({ sessions: [] });
    expect(result.trial).toEqual({ attempts: 2, upperMicros: 18000 });
    expect(keepCost).toHaveBeenCalledTimes(2);
    for (const [request] of send.mock.calls) {
      expect(request.body).not.toMatch(/Synthetic Name|example@example\.com|private-watch-ref/);
      expect(JSON.parse(request.body).instructions).not.toContain(INVESTIGATE);
      expect(JSON.parse(request.body).text.format.schema.properties.proposal.type).toBe("object");
    }
  });

  it("keeps personal lift labels out of both the plan contract and correction while applying the right saved max", async () => {
    const { deps, body, send } = fixture();
    const exercise = "Synthetic Name front squat";
    const record = liveRecord({ ...example, maxes: [{ exercise, kg: 100, loadable: true }] }, "synthetic", true);
    const workout = { sport: "strength", minutes: 40, purpose: "Lift", stepMinutes: null };
    send.mockImplementation(async request => {
      const { input } = JSON.parse(request.body);
      const data = JSON.parse(input.split("Athlete context:\n")[1]).brief.garmin;
      const label = data.strengthChoices.continue[0].exercise;
      const step = { exercise: data.problem ? label : "Unavailable lift", cue: "consistent_range", restSeconds: 120, choice: "continue" };
      const proposal = { ...active, changes: { refs: ["S1", "S2", "S3", "S4"], reason: "Replace the week." },
        intent: ["strength"], revision: null, milestones: null, progression: "Build", reassess: "Check the sets",
        week: { Mon: [], Tue: [{ ...workout, steps: [step] }], Thu: [], Sat: [] } };
      return { status: 200, headers: {}, text: JSON.stringify({
        status: "completed", usage: { input_tokens: 1000, output_tokens: 500 },
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(data.problem ? { step } : { proposal, message: explanation, followUp: null,
          seasonReview: { decision: "retain", comparison: "No new measurements.", path: "Review after the next lift." } }) }] }],
      }) };
    });
    const result = await liveConsult({ ...deps, record }, { ...body, action: "adjust", revision: record.revision });
    expect(send).toHaveBeenCalledTimes(2);
    for (const [request] of send.mock.calls) expect(request.body).not.toContain("Synthetic Name");
    expect(result.reply?.proposal?.sessions[0]?.lifts).toMatchObject([{ exercise, kg: 75 }]);
    expect(result.reply?.proposal?.sessions[0]?.steps[0]).toContain(`${exercise}:`);
  });

  it("does not offer a bar weight when two names become identical after sharing", async () => {
    const { deps, body, send } = fixture();
    const record = liveRecord({ ...example, maxes: [
      { exercise: "one@example.com press", kg: 80, loadable: true },
      { exercise: "two@example.com press", kg: 55, loadable: true },
      { exercise: "Back squat", kg: 100, loadable: true },
    ] }, "synthetic", true);
    await liveConsult({ ...deps, record }, { ...body, revision: record.revision });
    const { input } = JSON.parse(send.mock.calls[0]![0].body);
    const brief = JSON.parse(input.split("Athlete context:\n")[1]).brief.garmin;
    expect(brief.strengthChoices.continue).toMatchObject([{ exercise: "Back squat", kg: 75 }]);
    expect(brief.maxes).toHaveLength(3);
    expect(input).not.toContain("@example.com");
  });

  it("DC-K4: holds an untimed outside sport until delegated, then sends cross-sport evidence without source IDs", async () => {
    const { deps, body, send } = fixture();
    const pastRide = { date: "2026-08-15", sport: "bike", minutes: 205, metres: 69000, watch: { ascentM: 720, averageWatts: 160 } };
    const pool = { date: "2027-01-03", sport: "swim", minutes: 35, metres: 1250, effort: 5,
      watch: { recordedSeconds: 2100, movingSeconds: 1725, poolLengthM: 25 } };
    const history = [
      { ...pool, refs: ["private-watch-ref"] },
      ...Array.from({ length: 16 }, (_, i) => ({ date: `2027-01-${10 + i}`, sport: "run", minutes: 25 })),
      ...example.history,
    ];
    const goals = [...example.goals, { title: "Base fitness", sport: "bike", date: null, startsOn: "2027-01-11", blockThrough: "2027-03-28" }];
    const record = liveRecord({ ...example, goals, history: [{ ...pastRide, refs: ["old-watch-ref"] }, ...history],
      external: [{ sport: "run", days: ["Tue"], minutes: null }] }, "synthetic", true);
    const state = { ...body.state, accepted: null };
    const plan = { ...body, action: "plan", revision: record.revision, question: "Plan the season", state };
    await expect(liveConsult({ ...deps, record }, plan)).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
    const proposal = {
      milestones, intent: [], paused: [], restReason: "Recovery after the ride.",
      progression: "Hold", reassess: "Review effort", week: { Mon: [], Tue: [], Thu: [], Sat: [] },
    };
    send.mockResolvedValueOnce({ status: 200, headers: {}, text: JSON.stringify({
      status: "completed", usage: { input_tokens: 1000, output_tokens: 500 },
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ message: explanation, followUp: null, proposal }) }] }],
    }) });
    await liveConsult({ ...deps, record }, { ...plan, state: { ...state, delegated: ["run"] } });
    expect(send).toHaveBeenCalledOnce();
    const { input } = JSON.parse(send.mock.calls[0]![0].body);
    const brief = JSON.parse(input.split("Athlete context:\n")[1]).brief.garmin;
    expect(brief.last).toContainEqual(pool);
    expect(brief.recent.find((w: { week: string }) => w.week === "2026-12-28").minutes.swim).toBe(35);
    expect(brief.recent.flatMap((w: { sessions: unknown[] }) => w.sessions)).toHaveLength(history.length);
    expect(brief.goals).toEqual(goals);
    expect(brief.pastEndurance).toEqual([pastRide]);
    expect(brief.externallyProgrammed).toEqual([]);
    expect(input).not.toMatch(/private-watch-ref|old-watch-ref/);
  });

  it("does not flag a complete thousand-session history as a truncated export", async () => {
    const { deps, body, send } = fixture();
    const history = Array.from({ length: 1000 }, (_, i) => ({
      date: new Date(Date.UTC(2027, 1, 7 - i)).toISOString().slice(0, 10), sport: "walk", minutes: 30,
    }));
    const record = liveRecord({ ...example, history }, "synthetic", true);
    await liveConsult({ ...deps, record }, { ...body, revision: record.revision });
    const { input } = JSON.parse(send.mock.calls[0]![0].body);
    const { context } = JSON.parse(input.split("Athlete context:\n")[1]);
    expect(context.history).toMatchObject({ status: "known", value: { loggedRows: 1000, completedLast28Days: 28 } });
    expect(context.questions).not.toContainEqual(expect.objectContaining({ code: "history_incomplete" }));
  });

  it("counts a dated fitness target and an ongoing block as goals, not competitions", async () => {
    const { deps, body, send } = fixture();
    const goals = [{ title: "Steady swim", sport: "swim", date: "2027-04-18", targetOnly: true },
      { title: "Strength", sport: "strength", date: null, blockThrough: "2027-06-20" }];
    const record = liveRecord({ ...example, goals }, "synthetic", true);
    await liveConsult({ ...deps, record }, { ...body, revision: record.revision });
    const { input } = JSON.parse(send.mock.calls[0]![0].body);
    const { context, brief } = JSON.parse(input.split("Athlete context:\n")[1]);
    expect(context.goals).toMatchObject({ status: "known", value: { events: 0, fitnessTargets: 2 } });
    expect(context.questions).not.toContainEqual(expect.objectContaining({ code: "set_goal" }));
    expect(brief.garmin.goals).toEqual(goals);
  });

  it("keeps a prior competition's ordered station times apart from weekly load and private labels", async () => {
    const { deps, body, send } = fixture();
    const record = liveRecord({ ...example, history: [
      { date: "2026-07-15", sport: "hyrox", minutes: 65, refs: ["private-watch-ref"],
        reportedResult: { competition: true, finishSeconds: 3870,
          splits: [{ label: "Synthetic Name", seconds: 260 }, { label: "Run", seconds: 370 }] } },
      ...Array.from({ length: 20 }, (_, i) => ({ date: `2027-01-${10 + i}`, sport: "bike", minutes: 40 })),
    ] }, "synthetic", true);
    await liveConsult({ ...deps, record }, { ...body, revision: record.revision });
    const { input } = JSON.parse(send.mock.calls[0]![0].body);
    const brief = JSON.parse(input.split("Athlete context:\n")[1]).brief.garmin;
    expect(brief.last[0]).toMatchObject({ date: "2026-07-15", sport: "hyrox", minutes: 65, reportedResult: {
      competition: true, finishSeconds: 3870, splits: [{ seconds: 260 }, { label: "Run", seconds: 370 }],
    } });
    expect(JSON.stringify(brief.recent)).not.toContain("hyrox");
    expect(input).not.toMatch(/private-watch-ref|Synthetic Name/);
  });

  it("counts only identical consecutive sets in the outbound brief without changing the underlying work", async () => {
    const { deps, body, send } = fixture();
    const set = { exercise: "Front squat", kg: 65, reps: 5, rpe: 7 };
    const hold = { exercise: "Carry", seconds: 45, metres: 20, kg: 30 };
    const sets = [set, set, set, { ...set, rpe: 8 }, set, { exercise: set.exercise, reps: 5 }, hold, hold, { ...hold, metres: 15 }];
    const record = liveRecord({ ...example, history: [
      { date: example.asOf, sport: "hyrox", minutes: 35, sets, refs: ["private-workout"] },
    ] }, "synthetic", true);
    await liveConsult({ ...deps, record }, { ...body, revision: record.revision });
    const { input } = JSON.parse(send.mock.calls[0]![0].body);
    const data = JSON.parse(input.split("Athlete context:\n")[1]).brief.garmin;
    expect(data.last[0].sets).toEqual([
      { ...set, n: 3 }, { ...set, rpe: 8 }, set, { exercise: set.exercise, reps: 5 }, { ...hold, n: 2 }, { ...hold, metres: 15 },
    ]);
    expect(record.athlete.history[0]?.sets).toEqual(sets);
    expect(input).not.toContain("private-workout");
  });

  it("sends server training only, scrubs identity and records the cost once", async () => {
    const { deps, body, send, keepCost } = fixture();
    const id = "00000000-0000-4000-8000-000000000021";
    const booking = { date: body.state.week, sport: "swim", title: "Pool swim", minutes: 30 };
    const record = liveRecord({ ...example, bookings: [{ ...booking, id }] }, "synthetic");
    expect(await liveConsult({ ...deps, record }, { ...body, revision: record.revision })).toMatchObject({ reply: { proposal: null } });
    expect(send).toHaveBeenCalledTimes(1);
    const request = JSON.parse(send.mock.calls[0]![0].body);
    expect(request).toMatchObject({ store: false, model: "gpt-6-2-sol" });
    expect(request.input).toContain("Spring 10 km");
    expect(request.input).toContain(booking.title);
    expect(request.input).not.toContain(id);
    expect(request.input).not.toContain("confirm_limitations");
    expect(request.input).not.toMatch(/Synthetic Name|example@example\.com|unused-test-only/);
    expect(keepCost).toHaveBeenCalledTimes(1);
    expect(keepCost.mock.calls[0]![0]).toBeCloseTo(0.0084);
  });
  it("sends a workout note only with its matched activity and scrubs it like the athlete's other words", async () => {
    const { deps, body, send } = fixture();
    const state = body.state;
    const sessionId = crypto.randomUUID();
    state.accepted!.sessions[0]!.id = sessionId;
    state.links = [{ sessionId, refs: ["private-ref"], feedback: "Heavy legs despite an easy pace. Synthetic Name" }];
    const logged = { date: state.week, sport: "run", minutes: 38, refs: ["private-ref"] };
    for (const history of [[logged], []]) {
      const record = liveRecord({ ...example, history, asOf: state.week }, "synthetic", true);
      await liveConsult({ ...deps, record }, { ...body, revision: record.revision });
      const { input } = JSON.parse(send.mock.calls.at(-1)![0].body);
      expect(input).not.toMatch(/Synthetic Name|private-ref/);
      expect(input).not.toContain(sessionId);
      const data = JSON.parse(input.split("Athlete context:\n")[1]).brief.garmin;
      if (history.length) {
        expect(data.confirmedResults[0].feedback).toContain("Heavy legs");
        expect(data.confirmedResults[0].actual).toEqual({ date: state.week, sport: "run", minutes: 38 });
      } else expect(input).not.toContain("Heavy legs");
    }
  });
  it("does not send a client-supplied record, stale revision, disabled integration or over-budget request", async () => {
    const { deps, body, send } = fixture();
    await expect(liveConsult(deps, { ...body, athlete: example })).rejects.toThrow();
    expect(await liveConsult(deps, { ...body, revision: "x".repeat(64) })).toEqual({ stale: true });
    expect(await liveConsult({ ...deps, env: {} }, body)).toEqual({ disabled: true });
    await expect(liveConsult({ ...deps, store: { spentInMonth: async () => 2 } }, body)).rejects.toMatchObject({ code: "over_budget" });
    expect(send).not.toHaveBeenCalled();
  });
  it("still accounts for a billed response that cannot be used", async () => {
    const { deps, body, send, keepCost } = fixture();
    send.mockResolvedValueOnce({ status: 200, headers: {}, text: JSON.stringify({
      status: "incomplete", usage: { input_tokens: 100, output_tokens: 200 },
    }) });
    await expect(liveConsult(deps, body)).rejects.toMatchObject({ code: "bad_response" });
    expect(keepCost).toHaveBeenCalledTimes(1);
  });
});
