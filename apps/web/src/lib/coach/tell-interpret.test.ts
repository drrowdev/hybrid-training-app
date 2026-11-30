import { describe, expect, it } from "vitest";
import { parseTells, TELL_SYSTEM } from "./tell-interpret";

const reply = (over: Record<string, unknown> = {}) => JSON.stringify({ changes: [], unclear: [], ...over });

describe("a workout the athlete says they did, as the interpreter reads it", () => {
  it("is read as one only when the reply says so, and is not one when the reply says nothing of it or says anything else", () => {
    expect(parseTells(reply({ did: true }))).toEqual({ tells: [], unclear: [], did: true });
    expect(parseTells(reply())).toEqual({ tells: [], unclear: [], did: false });
    for (const did of [false, "true", 1, null, "yes"]) expect(parseTells(reply({ did })), String(did)).toMatchObject({ did: false });
  });

  it("is kept beside the changes the same words hold", () => {
    expect(parseTells(reply({ did: true, changes: [{ kind: "clear-weekly-hours" }] }))).toEqual({ tells: [{ kind: "clear-weekly-hours" }], unclear: [], did: true });
  });

  it("tells the interpreter what a workout they did is and what it is not", () => {
    expect(TELL_SYSTEM).toContain('"did": true');
    expect(TELL_SYSTEM).toMatch(/specific workout or activity they did, today or in the last 14 days/);
    expect(TELL_SYSTEM).toMatch(/Never set it for how they feel, a plan, a question, or an answer about why something happened/);
  });
});
