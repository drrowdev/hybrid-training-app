import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { assembleCoachContext } from "./context";
import type { GarminSummary } from "./garmin-summary";
import type { MemoryEntry } from "./memory";
import { EFFORT_RATED_TOPIC, isHealthTopic, prepareModelPayload, type ModelInput } from "./outbound";
import { trainingSummaryFromExport } from "./training-summary";

const context = assembleCoachContext({
  today: "2026-11-21",
  limitations: { read: "ok", active: 1 },
  goals: { priorityEvents: 1, seasons: 1, unstructuredNotes: false },
  programs: [{ endsOn: "2027-01-10" }],
  upcoming: [],
  sessions: [{ id: "a", date: "2026-11-18", completed: true }],
  sessionsWithLoggedWork: new Set(["a"]),
  loggedRows: 40,
  rowCap: 1000,
  swim: { plans: 1 },
});

function entry(overrides: Partial<MemoryEntry> & { id: string }): MemoryEntry {
  return { kind: "statement", topic: "pool", source: "athlete", recordedAt: "2026-11-21", data: {}, ...overrides };
}

const base: ModelInput = {
  today: "2026-11-21",
  context,
  memory: [
    entry({ id: "pool-1", topic: "pool", data: { closed: "2026-11-23" } }),
    entry({ id: "injury-1", topic: "limitation", standing: true, data: { note: "groin pain on deep squats" } }),
  ],
  limitations: [{ label: "deep squat", patterns: ["squat"], slugs: ["sumo"] }],
};

describe("coach outbound policy", () => {
  it("strips legacy directives from restored memory and embedded history without losing exposure or safety evidence", () => {
    const data = { mustKeep: "Thursday 5 sets of bridges", aggravators: ["hill sprints"], tolerated: ["cycling"] };
    const memory = [entry({ id: "old", topic: "limitation", data })];
    const { body, payload } = prepareModelPayload({
      ...base, memory, brief: { kind: "review", training: { previous: [{ ...data, minutes: 42 }] } },
    }, { granted: true });
    expect(body).not.toMatch(/mustKeep|Thursday|bridges/);
    expect(payload.memory[0]?.data).toEqual({ aggravators: ["hill sprints"], tolerated: ["cycling"] });
    expect(payload.brief?.training).toMatchObject({ previous: [{ minutes: 42 }] });
    expect(data.mustKeep).toContain("bridges");
  });

  it("withholds health information without consent and keeps the coach from acting on limitations", () => {
    const { payload, body, manifest } = prepareModelPayload(base, { granted: false });
    expect(payload.limitations).toEqual({ shared: false });
    expect(payload.memory.map((item) => item.id)).toEqual(["pool-1"]);
    expect(payload.context.limitations).toEqual({ status: "missing", why: "not_shared" });
    expect(payload.context.questions[0]).toEqual({ code: "limitations_unreadable", blocks: "safety" });
    expect(body).not.toMatch(/squat|sumo|groin/);
    expect(manifest.tiers).toEqual(["training"]);
    expect(manifest.withheld).toEqual({ limitations: true, memoryEntries: 1, biometrics: false, garmin: false });
  });

  it("sends limitations and health memory once the athlete has consented", () => {
    const { payload, manifest } = prepareModelPayload(base, { granted: true });
    expect(payload.limitations).toEqual({ shared: true, items: [{ label: "deep squat", patterns: ["squat"], slugs: ["sumo"] }] });
    expect(payload.memory.map((item) => item.id)).toEqual(["pool-1", "injury-1"]);
    expect(payload.context.limitations.status).toBe("known");
    expect(manifest.tiers).toEqual(["training", "health"]);
    expect(manifest.withheld).toEqual({ limitations: false, memoryEntries: 0, biometrics: false, garmin: false });
  });

  it("treats a topic it does not recognise as health information", () => {
    const input = { ...base, memory: [entry({ id: "x-1", topic: "mri-results", data: { finding: "synthetic finding" } })] };
    expect(prepareModelPayload(input, { granted: false }).body).not.toContain("synthetic finding");
    expect(prepareModelPayload(input, { granted: true }).body).toContain("synthetic finding");
  });

  it("sends which sports someone else programs without consent, since that is plan logistics, and keeps what the athlete said of their body back", () => {
    const external = entry({ id: "own-1", topic: "program_ownership", standing: true, data: { modality: "run", source: "a running app", days: ["Wed", "Sat"] } });
    const body = entry({ id: "athlete-1", topic: "athlete", standing: true, data: { heightCm: 183, trainingYears: 20 } });
    const withheld = prepareModelPayload({ ...base, memory: [external, body] }, { granted: false });
    expect(withheld.payload.memory.map((item) => item.id)).toEqual(["own-1"]);
    expect(withheld.body).toContain("a running app");
    expect(withheld.body).not.toContain("183");
    expect(withheld.manifest.withheld.memoryEntries).toBe(1);
    expect(prepareModelPayload({ ...base, memory: [external, body] }, { granted: true }).payload.memory.map((item) => item.id)).toEqual(["own-1", "athlete-1"]);
  });

  it("removes contact details, links and the athlete's own names from typed text, keys included", () => {
    const input: ModelInput = {
      ...base,
      identity: ["Sam Example", "sam"],
      memory: [entry({
        id: "pool-2",
        data: {
          note: "Sam Example, sam@example.com, +358 40 123 4567, https://maps.example/pool, 040 123 4567",
          "sam@example.com": 1,
          nested: { plan: ["call 0401234567"] },
        },
      })],
    };
    const { body } = prepareModelPayload(input, { granted: false });
    expect(body).not.toMatch(/Sam|sam@|358|maps\.example|123 4567|0401234567/i);
  });

  it("leaves dates and training numbers in typed text alone", () => {
    const input: ModelInput = { ...base, memory: [entry({ id: "goal-1", topic: "goal", data: { note: "race 2026-12-20, 5x5 @ 100kg, 1:30:00" } })] };
    expect(prepareModelPayload(input, { granted: false }).payload.memory[0]?.data).toEqual({ note: "race 2026-12-20, 5x5 @ 100kg, 1:30:00" });
  });

  it("copies only the fields it names, so an identifier added to the input never leaves", () => {
    const input = { ...base, userId: "11111111-2222-3333-4444-555555555555", email: "sam@example.com", displayName: "Sam" };
    const { payload, body, manifest } = prepareModelPayload(input, { granted: true });
    expect(Object.keys(payload)).toEqual(["today", "context", "memory", "limitations", "training", "biometrics", "garmin"]);
    expect(body).not.toMatch(/11111111|sam@example|Sam/);
    expect(manifest.fields).toEqual(["today", "context", "memory", "limitations", "training", "biometrics", "garmin"]);
  });

  it("carries the plan under review in full, scrubbed, and only when there is one", () => {
    const plan = { phases: [{ name: "Build for sam@example.com" }], detailedWeeks: [{ weekStart: "2027-01-18", days: { Mon: [{ title: "Lift", parts: [{ kind: "circuit", movements: [{ slug: "farmer-carry-db", metres: 30 }] }] }] } }] };
    const { payload } = prepareModelPayload({ ...base, currentPlan: plan }, { granted: false });
    const shared = payload.currentPlan as typeof plan;
    expect(shared.detailedWeeks[0]!.days.Mon[0]!.parts[0]!.movements[0]!.slug).toBe("farmer-carry-db");
    expect(JSON.stringify(shared)).not.toContain("sam@example.com");
    expect(prepareModelPayload(base, { granted: false }).payload).not.toHaveProperty("currentPlan");
  });

  it("sends each tier of a specialist brief only with the consent it needs, and scrubs its text", () => {
    const brief = { kind: "run", training: { note: "mail sam@example.com" }, garmin: { weeklyMinutes: 60 }, health: { maxBpm: 189 } };
    const shared = (consent: Parameters<typeof prepareModelPayload>[1]) => prepareModelPayload({ ...base, brief }, consent).payload.brief;
    expect(shared({ granted: false })).toEqual({ kind: "run", training: { note: "mail [removed]" } });
    expect(shared({ granted: true })).toEqual({ kind: "run", training: { note: "mail [removed]" } });
    expect(shared({ granted: false, garmin: true })).toEqual({ kind: "run", training: { note: "mail [removed]" }, garmin: { weeklyMinutes: 60 } });
    expect(shared({ granted: true, garmin: true })).toMatchObject({ garmin: { weeklyMinutes: 60 }, health: { maxBpm: 189 } });
    expect(prepareModelPayload(base, { granted: true, garmin: true }).payload).not.toHaveProperty("brief");
  });

  it("counts Garmin facts a brief carries on its own as Garmin data sent or withheld in the manifest", () => {
    const brief = { kind: "run", training: { note: "x" }, garmin: { weeklyMinutes: 60 } };
    const withheld = prepareModelPayload({ ...base, brief }, { granted: false }).manifest;
    expect(withheld.tiers).toEqual(["training"]);
    expect(withheld.withheld.garmin).toBe(true);
    const sent = prepareModelPayload({ ...base, brief }, { granted: false, garmin: true }).manifest;
    expect(sent.tiers).toEqual(["training", "garmin"]);
    expect(sent.withheld.garmin).toBe(false);
    // A brief with no Garmin facts of its own and no Garmin summary withholds and sends nothing of Garmin.
    const none = prepareModelPayload({ ...base, brief: { kind: "run", training: { note: "x" } } }, { granted: false, garmin: true }).manifest;
    expect(none.tiers).toEqual(["training"]);
    expect(none.withheld.garmin).toBe(false);
  });

  it("carries the movement catalog only when the task needs it, as reference data without consent", () => {
    const lines = ["run-easy-z2|cardio|shoes|run", "leg-press-45|squat|machine-leg-press|"];
    const withCatalog = prepareModelPayload({ ...base, catalog: lines }, { granted: false });
    expect(withCatalog.payload.catalog).toEqual(lines);
    expect(withCatalog.manifest.fields.at(-1)).toBe("catalog");
    expect(prepareModelPayload(base, { granted: false }).payload).not.toHaveProperty("catalog");
  });

  describe("Garmin data (ADR 0090)", () => {
    const garmin: GarminSummary = {
      asOf: "2026-11-21",
      activities: [{
        date: "2026-11-20", modality: "run", minutes: 50, km: 10, paceSecPerKm: 300, swimPaceSecPer100m: null,
        laps: [{ durationS: 300, distanceM: 1000 }], inApp: false,
        heart: { avgBpm: 148, maxBpm: 171, aerobicEffect: 3.2, anaerobicEffect: 0.4 },
      }],
      weeks: [{ weekStart: "2026-11-16", sessions: 1, minutes: { run: 50, bike: 0, swim: 0, row: 0, strength: 0, walk: 0, hyrox: 0, class: 0, other: 0 } }],
      baselineWeeklyMinutes: 300,
    };
    const input: ModelInput = { ...base, garmin };

    it("sends nothing from Garmin without its own consent, even with health consent, and says it held it back", () => {
      for (const granted of [false, true]) {
        const { payload, body, manifest } = prepareModelPayload(input, { granted });
        expect(payload.garmin).toBeNull();
        expect(body).not.toMatch(/paceSecPerKm":300|171/);
        expect(manifest.tiers).not.toContain("garmin");
        expect(manifest.withheld.garmin).toBe(true);
      }
    });

    it("sends training figures with Garmin consent alone and keeps heart figures back", () => {
      const { payload, body, manifest } = prepareModelPayload(input, { granted: false, garmin: true });
      expect(payload.garmin?.activities[0]).toMatchObject({ modality: "run", minutes: 50, km: 10, paceSecPerKm: 300, heart: null });
      expect(payload.garmin?.activities[0]?.laps).toEqual([{ durationS: 300, distanceM: 1000 }]);
      expect(payload.garmin?.weeks[0]?.minutes.run).toBe(50);
      expect(body).not.toMatch(/avgBpm":148|171|aerobicEffect":3/);
      expect(manifest.tiers).toEqual(["training", "garmin"]);
      expect(manifest.withheld.garmin).toBe(false);
    });

    it("sends heart figures only when both consents are given", () => {
      const { payload, manifest } = prepareModelPayload(input, { granted: true, garmin: true });
      expect(payload.garmin).toEqual(garmin);
      expect(manifest.tiers).toEqual(["training", "health", "garmin"]);
    });

    it("sends the name of a workout with Garmin consent alone, and what the run was, which is read from the heart, only with both", () => {
      const named: ModelInput = { ...base, garmin: { ...garmin, activities: [{ ...garmin.activities[0]!, kind: { kind: "intervals", hard: true, source: "workout" }, workout: "Intervals 6 x 800 m" }] } };
      const garminOnly = prepareModelPayload(named, { granted: false, garmin: true });
      expect(garminOnly.payload.garmin?.activities[0]).toMatchObject({ workout: "Intervals 6 x 800 m", heart: null });
      expect(garminOnly.payload.garmin?.activities[0]).not.toHaveProperty("kind");
      expect(garminOnly.body).not.toContain("intervals");
      expect(prepareModelPayload(named, { granted: true, garmin: true }).payload.garmin?.activities[0]).toMatchObject({ kind: { kind: "intervals", hard: true, source: "workout" }, workout: "Intervals 6 x 800 m" });
    });

    it("sends no Garmin field when the athlete has none, and does not call that withheld", () => {
      const { payload, manifest } = prepareModelPayload(base, { granted: true, garmin: true });
      expect(payload.garmin).toBeNull();
      expect(manifest.withheld.garmin).toBe(false);
    });

    it("scrubs typed-looking text in the Garmin section like any other", () => {
      const odd = { ...garmin, activities: [{ ...garmin.activities[0]!, modality: "sam@example.com" as never }] };
      expect(prepareModelPayload({ ...base, garmin: odd }, { granted: true, garmin: true }).body).not.toContain("sam@example.com");
    });
  });

  it("sends training numbers always and body measurements only with consent, and says what it held back", () => {
    const training = trainingSummaryFromExport({ exported_at: "2026-11-21T10:00:00Z", profile: { training_days_per_week: 5 } });
    const biometrics = { bodyweightKg: 83.5, avgHeartRateBpm: [{ modality: "run" as const, bpm: 150 }] };
    const input: ModelInput = { ...base, training, biometrics };
    const without = prepareModelPayload(input, { granted: false });
    expect(without.payload.training).toMatchObject({ asOf: "2026-11-21", schedule: { twoADays: null } });
    expect(without.payload.biometrics).toBeNull();
    expect(without.body).not.toMatch(/83\.5|bpm/);
    expect(without.manifest.withheld.biometrics).toBe(true);
    const withConsent = prepareModelPayload(input, { granted: true });
    expect(withConsent.payload.biometrics).toEqual(biometrics);
    expect(withConsent.manifest.withheld.biometrics).toBe(false);
    expect(prepareModelPayload(base, { granted: true }).payload).toMatchObject({ training: null, biometrics: null });
  });

  it("gives the coach the two-a-days the athlete said, and unknown when they said nothing, whatever the export's settings hold", () => {
    const training = trainingSummaryFromExport({ exported_at: "2026-11-21T10:00:00Z", profile: { training_days_per_week: 5, allows_two_a_days: false } });
    expect(training.schedule).toEqual({ twoADays: null });
    const said = entry({ id: "same", topic: "schedule", standing: true, data: { allowsTwoADays: true } });
    expect(prepareModelPayload({ ...base, training, memory: [...base.memory, said] }, { granted: false }).payload.training?.schedule.twoADays).toBe(true);
    expect(prepareModelPayload({ ...base, training }, { granted: false }).payload.training?.schedule.twoADays).toBeNull();
  });

  it("sends neither corrected nor expired entries", () => {
    const input: ModelInput = {
      ...base,
      memory: [
        entry({ id: "old", topic: "schedule", data: { days: 4 } }),
        entry({ id: "new", topic: "schedule", data: { days: 5 }, supersedes: "old" }),
        entry({ id: "gone", topic: "pool", validUntil: "2026-11-01" }),
      ],
    };
    expect(prepareModelPayload(input, { granted: false }).payload.memory.map((item) => item.id)).toEqual(["new"]);
  });

  it("never sends what the app keeps of a run or ride the athlete rated as memory or as health information, with consent or without it: the ratings reach the coach only in the weekly note's own block", () => {
    const rated = entry({ id: "rated", kind: "observation", topic: EFFORT_RATED_TOPIC, source: "app", data: { activityId: "20111222333", rpe: 9, date: "2026-11-20", modality: "run", minutes: 48 } });
    const input: ModelInput = { ...base, memory: [...base.memory, rated] };
    for (const consent of [{ granted: false }, { granted: true, garmin: true }]) {
      const { payload, body } = prepareModelPayload(input, consent);
      expect(payload.memory.map((item) => item.id), JSON.stringify(consent)).not.toContain("rated");
      expect(body).not.toContain("20111222333");
    }
    expect(isHealthTopic(EFFORT_RATED_TOPIC)).toBe(false);
  });

  it("records a manifest that matches the body and carries no content", () => {
    const { body, manifest } = prepareModelPayload(base, { granted: true });
    expect(manifest.sha256).toBe(createHash("sha256").update(body).digest("hex"));
    expect(manifest.bytes).toBe(Buffer.byteLength(body));
    expect(JSON.stringify(manifest)).not.toMatch(/squat|groin|closed/);
  });
});
