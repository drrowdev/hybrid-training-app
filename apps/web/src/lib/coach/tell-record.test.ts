import { describe, expect, it } from "vitest";
import { activeInjuriesOf } from "./injuries";
import { applyTell, describeTell, isRecordTell, TellError, type Tell } from "./tell";
import { parseTells, tellBrief, TELL_SYSTEM } from "./tell-interpret";

const TODAY = "2026-12-08";
const ID = "6f1c2a40-5d9e-4a51-9c7e-0b8a1f2d3c4e";
const INTAKE = { goals: { main: "keep fit", events: [] }, swimming: { pool: { value: "25 m", provenance: "inferred", basis: "four lengths for 100 m" }, frequency: { value: "2 to 3 per week", provenance: "reported" }, notes: ["working on flip turns"] } };
const list = activeInjuriesOf({ limitations: [{ id: ID, region: "knee", kind: "Knee strain", severity: "moderate", affected_side: "left", affected_muscles: ["quads"], started_at: "2026-12-07T10:00:00Z", resolved_at: null }] });
const knee: Tell = { kind: "injury", what: "tendinopathy", region: "knee", muscles: ["quads"], severity: "mild", side: "right" };
const refused = (tell: Tell, world = { injuries: list }) => { try { applyTell(INTAKE, tell, TODAY, undefined, world); return null; } catch (error) { if (error instanceof TellError) return error.message; throw error; } };

describe("the pool the athlete says they swim in", () => {
  it("is kept as their own report with the day it holds from, next to the rest of what they said of swimming, and replaces what was inferred", () => {
    const told = applyTell(INTAKE, { kind: "pool", lengthM: 50, from: "2027-01-04" }, TODAY) as { swimming: Record<string, unknown> };
    expect(told.swimming["pool"]).toEqual({ value: "50 m", lengthM: 50, from: "2027-01-04", provenance: "reported", reportedOn: TODAY });
    expect(told.swimming["frequency"]).toEqual(INTAKE.swimming.frequency);
    expect(told.swimming["notes"]).toEqual(INTAKE.swimming.notes);
    expect(INTAKE.swimming.pool.provenance).toBe("inferred");
    expect((applyTell({ goals: {} }, { kind: "pool", lengthM: 25 }, TODAY) as { swimming: { pool: Row } }).swimming.pool).toEqual({ value: "25 m", lengthM: 25, provenance: "reported", reportedOn: TODAY });
  });

  it("is a length from 10 to 100 metres that is whole lengths for the swims, a day that is a day, and not a pool in yards", () => {
    expect(refused({ kind: "pool", lengthM: 9 })).toBe("A pool is from 10 to 100 metres long.");
    expect(refused({ kind: "pool", lengthM: 101 })).toBe("A pool is from 10 to 100 metres long.");
    expect(refused({ kind: "pool", lengthM: Number.NaN })).toBe("A pool is from 10 to 100 metres long.");
    expect(refused({ kind: "pool", lengthM: 22.86 })).toBe("The coach can't write swims for a yard pool yet.");
    expect(refused({ kind: "pool", lengthM: 25, from: "2027-02-30" })).toBe("The day you start swimming in it is given as YYYY-MM-DD.");
    expect(refused({ kind: "pool", lengthM: 33.333333333333336 })).toBe("A pool's length is given to one decimal at most, such as 33.3 m.");
    expect(refused({ kind: "pool", lengthM: 33.3 })).toBeNull();
  });

  it("is read from the interpreter's reply, and is described in plain words", () => {
    const read = parseTells(JSON.stringify({ changes: [{ kind: "pool", lengthM: 25, from: "2027-01-04" }, { kind: "pool" }], unclear: [] }));
    expect(read).toEqual({ tells: [{ kind: "pool", lengthM: 25, from: "2027-01-04" }], unclear: ["Could not take a change: a pool needs its length in metres."], did: false });
    expect(describeTell({ kind: "pool", lengthM: 25 })).toBe("swims in a 25 m pool");
  });
});

describe("an injury the athlete tells the coach of", () => {
  it("changes nothing the coach holds, since it goes on the list in the app, and is taken only where the list can be read", () => {
    expect(applyTell(INTAKE, knee, TODAY, undefined, { injuries: list })).toEqual(INTAKE);
    expect(() => applyTell(INTAKE, knee, TODAY)).toThrow("An injury can't be put on your list from here.");
  });

  it("is refused for what the list does not take, and for one that is already on it", () => {
    expect(refused({ ...knee, what: "" })).toBe("Say what the injury is, such as a strain.");
    expect(refused({ ...knee, muscles: [] })).toBeNull();
    expect(refused({ kind: "injury", what: "strain", region: "knee", muscles: ["quads"], severity: "moderate", side: "left" })).toBe("left knee strain is already on your list.");
  });

  it("is better or worse only for an injury that is on the list and not already that bad, and healed only for one that is on it", () => {
    expect(refused({ kind: "injury-change", id: ID, severity: "mild" })).toBeNull();
    expect(refused({ kind: "injury-change", id: ID, severity: "moderate" })).toBe("left knee strain is already moderate.");
    expect(refused({ kind: "injury-change", id: ID, severity: "bad" as never })).toBe("Say whether it is mild, moderate or severe.");
    expect(refused({ kind: "injury-change", id: "0a9b8c7d-1e2f-4a3b-8c4d-5e6f7a8b9c0d", severity: "mild" })).toBe("That injury isn't on your list.");
    expect(refused({ kind: "injury-resolved", id: ID })).toBeNull();
    expect(refused({ kind: "injury-resolved", id: ID }, { injuries: [] })).toBe("That injury isn't on your list.");
  });

  it("is a record tell, as the pool is, and a tell that moves the season is not", () => {
    expect([knee, { kind: "pool", lengthM: 25 } as Tell, { kind: "injury-resolved", id: ID } as Tell].every(isRecordTell)).toBe(true);
    expect(isRecordTell({ kind: "unavailable", from: TODAY, until: TODAY })).toBe(false);
    expect(isRecordTell({ kind: "replace-note", previous: "x", text: "y" })).toBe(true);
  });

  it("is read from the interpreter's reply strictly: what is missing or not on the lists is reported and not repaired", () => {
    const good = { kind: "injury", what: "strain", region: "knee", muscles: ["quads", "quads"], severity: "moderate", side: "left", notes: "football" };
    const read = parseTells(JSON.stringify({ changes: [good, { ...good, severity: "bad" }, { ...good, region: "ankle" }, { ...good, muscles: ["wings"] }, { ...good, muscles: undefined }, { ...good, side: "front" }, { ...good, what: "" },
      { kind: "injury-change", id: ID, severity: "mild" }, { kind: "injury-change", id: ID }, { kind: "injury-resolved", id: ID }, { kind: "injury-resolved" }], unclear: [] }));
    expect(read).toMatchObject({ tells: [
      { kind: "injury", what: "strain", region: "knee", muscles: ["quads"], severity: "moderate", side: "left", notes: "football" },
      { kind: "injury", what: "strain", region: "knee", muscles: [], severity: "moderate", side: "left", notes: "football" },
      { kind: "injury-change", id: ID, severity: "mild" }, { kind: "injury-resolved", id: ID },
    ], unclear: [
      "Could not take a change: an injury needs mild, moderate or severe.", "Could not take a change: an injury needs what it is and where it is.", "Could not take a change: an injury's muscle groups are from the list.",
      "Could not take a change: the side of an injury is left, right or bilateral.", "Could not take a change: an injury needs what it is and where it is.",
      "Could not take a change: a change to an injury needs the injury and mild, moderate or severe.", "Could not take a change: an injury that has healed needs the injury.",
    ] });
  });

  it("is told to the interpreter with the regions and muscles of the injuries list, and what is on the list is given as data", () => {
    for (const word of ["- injury:", "- injury-change:", "- injury-resolved:", "foot_ankle_calf", "adductor_groin", "quads", "adductors", "- pool:"]) expect(TELL_SYSTEM).toContain(word);
    const state = { events: [], sessionLimits: [], avoid: [], injuries: list, pool: { poolM: 25, from: "2026-12-07" } };
    const body = tellBrief("my knee is better", TODAY, state).training as { state: Record<string, unknown> };
    expect(body.state["injuries"]).toEqual([{ ref: "L1", name: "left knee strain", severity: "moderate" }]);
    // What the model is given of the list is a ref, a name and a severity: not the row's id, and not when it started.
    expect(JSON.stringify(body)).not.toContain(ID);
    expect(JSON.stringify(body)).not.toContain("2026-12-07T");
    expect(body.state["swimPool"]).toEqual({ lengthM: 25, from: "2026-12-07" });
    const bare = tellBrief("my knee is better", TODAY, { events: [], sessionLimits: [], avoid: [] }).training as { state: Record<string, unknown> };
    expect(bare.state).not.toHaveProperty("injuries");
    expect(bare.state).not.toHaveProperty("swimPool");
  });
});

type Row = Record<string, unknown>;
