import { describe, expect, it } from "vitest";
import type { SwimActualResult } from "@hta/db";
import { parseActualForm } from "@/lib/swim/forms";
import { swimFixture } from "@/lib/swim/__tests__/fixtures";
import type { SwimEffortRow } from "./swim-progression";
import { effortFormOf, writeDecision, writeEffort } from "./swim-progression-write";

const SESSION = "11111111-1111-4111-8111-111111111111";
const WORKOUT = "22222222-2222-4222-8222-222222222222";

function row(over: Partial<SwimActualResult> = {}, id: string = WORKOUT): SwimEffortRow {
  const { history } = swimFixture();
  const result = history[0]!.result!;
  return { workoutId: id, sessionId: SESSION, revision: 4, result: { ...result, rpe: null, ...over } };
}

describe("the form that gives a saved swim an effort", () => {
  it("is the swim as it was saved with the effort, read by the module's own form: the lengths, the time, the equipment and the splits are what they were", () => {
    const saved = row({ lengths: 14, timeMs: 1_385_005, splits: [{ lengths: 6, timeMs: 540_000 }, { lengths: 8, timeMs: 845_005 }] });
    saved.result = { ...saved.result, snapshot: { ...saved.result.snapshot, equipment: ["fins", "pull_buoy"] } };
    const fields = parseActualForm(effortFormOf(saved, 6));
    expect(fields).toMatchObject({
      workoutId: WORKOUT, sessionId: SESSION, expectedRevision: 4, lengths: 14, timeMs: 1_385_005, rpe: 6, reason: "", stroke: "planned", pool: "planned", course: null,
      splits: [{ lengths: 6, timeMs: 540_000 }, { lengths: 8, timeMs: 845_005 }],
    });
    expect([...fields.equipment].sort()).toEqual(["fins", "pull_buoy"]);
  });

  it("keeps the reason a swim was recorded as partial, and says nothing of the note, so that the note is the one it has", () => {
    const form = effortFormOf(row({ provenance: { source: "manual", recordedAt: "2026-09-07T12:00:00Z", deviationReason: "Pool was closed" } }), 3);
    expect(parseActualForm(form).reason).toBe("Pool was closed");
    expect(form.has("notes")).toBe(false);
    expect(parseActualForm(form).notesSupplied).toBe(false);
  });

  it("gives the effort as it was chosen, from 0 to 10, and no other field changes with it", () => {
    const a = effortFormOf(row(), 2);
    const b = effortFormOf(row(), 9);
    const entries = (form: FormData) => Object.fromEntries([...form.entries()].filter(([key]) => key !== "rpe"));
    expect(entries(a)).toEqual(entries(b));
    expect(parseActualForm(a).rpe).toBe(2);
    expect(parseActualForm(b).rpe).toBe(9);
  });
});

describe("writing the effort and the decision with the module's own actions", () => {
  const rows = [row({}, WORKOUT), row({}, "33333333-3333-4333-8333-333333333333")];

  it("edits each swim in turn with the effort, and is written when all are", async () => {
    const seen: FormData[] = [];
    expect(await writeEffort(rows, 5, { edit: async (form) => { seen.push(form); return { ok: true }; } })).toEqual({ status: "written" });
    expect(seen.map((form) => [form.get("workoutId"), form.get("rpe")])).toEqual([[WORKOUT, "5"], ["33333333-3333-4333-8333-333333333333", "5"]]);
  });

  it("stops at the first swim the module does not take, and says what the module says: the swims before it keep their effort", async () => {
    let calls = 0;
    const answers = [{ ok: true }, { error: "Swimming: Your swim changed. Reload and try again.", errorCode: "validation" }];
    expect(await writeEffort(rows, 5, { edit: async () => answers[calls++]! })).toEqual({ status: "changed" });
    expect(calls).toBe(2);
    calls = 0;
    expect(await writeEffort(rows, 5, { edit: async () => { calls++; return { error: "Swimming: Add a reason for the different pool.", errorCode: "validation" }; } })).toEqual({ status: "refused", message: "Add a reason for the different pool." });
    expect(calls).toBe(1);
  });

  it("is off where the module is not available, and failed for what is neither, including a call that throws", async () => {
    expect(await writeEffort(rows, 5, { edit: async () => ({ error: "Swimming is not available yet.", errorCode: "validation" }) })).toEqual({ status: "off" });
    expect(await writeEffort(rows, 5, { edit: async () => ({ error: "boom", errorCode: "transient" }) })).toEqual({ status: "failed" });
    expect(await writeEffort(rows, 5, { edit: async () => ({ ok: false }) })).toEqual({ status: "failed" });
    expect(await writeEffort(rows, 5, { edit: async () => { throw new Error("down"); } })).toEqual({ status: "failed" });
  });

  it("decides the recommendation with the module's own decision, accepted or rejected, and tells what the module refused", async () => {
    const seen: unknown[][] = [];
    const decide = async (...args: unknown[]) => { seen.push(args); return { ok: true }; };
    expect(await writeDecision("p", 3, "abc", "accepted", { decide })).toEqual({ status: "written" });
    expect(await writeDecision("p", 3, "abc", "rejected", { decide })).toEqual({ status: "written" });
    expect(seen).toEqual([["p", 3, "abc", "accepted"], ["p", 3, "abc", "rejected"]]);
    expect(await writeDecision("p", 3, "abc", "accepted", { decide: async () => ({ error: "This recommendation changed. Reload and review it again.", errorCode: "validation" }) })).toEqual({ status: "changed" });
    expect(await writeDecision("p", 3, "abc", "accepted", { decide: async () => { throw new Error("down"); } })).toEqual({ status: "failed" });
    expect(await writeDecision("p", 3, "abc", "accepted", { decide: async () => ({ ok: false }) })).toEqual({ status: "failed" });
  });
});
