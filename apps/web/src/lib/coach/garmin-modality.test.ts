import { describe, expect, it } from "vitest";
import { classifyActivity, classSlotOf, type WatchRule } from "./garmin-modality";
import { watchRulesFromIntake } from "./intake";

const GYMNASTICS: WatchRule[] = [{ sport: "indoor_cardio", otherwise: "hyrox", classes: [{ name: "gymnastics", weekday: "Wed", from: "17:00", to: "23:00" }] }];
const HELSINKI = "Europe/Helsinki";

describe("what a watch activity was", () => {
  it("counts a sport the coach does not plan as other, even in a class slot", () => {
    for (const sport of ["resort_skiing", "paddelball", "hiit"]) expect(classifyActivity(sport, "2026-11-18T17:05:00Z", GYMNASTICS, HELSINKI)).toBe("other");
  });

  it("is the sport's usual modality when the athlete has said nothing about it", () => {
    expect(classifyActivity("running", "2026-11-18T17:05:00Z", GYMNASTICS, HELSINKI)).toBe("run");
    expect(classifyActivity("indoor_cardio", "2026-11-18T17:05:00Z", undefined, HELSINKI)).toBe("other");
    expect(classifyActivity("INDOOR_CARDIO", "2026-11-17T12:36:00Z", [], HELSINKI)).toBe("other");
  });

  it("is a class inside the slot the athlete named, by their own weekday and clock, and HYROX-style work outside it", () => {
    // 17:05 UTC is 19:05 in Helsinki in November: Wednesday evening, a class.
    expect(classifyActivity("indoor_cardio", "2026-11-18T17:05:00Z", GYMNASTICS, HELSINKI)).toBe("class");
    expect(classifyActivity("indoor_cardio", "2026-11-17T17:05:00Z", GYMNASTICS, HELSINKI)).toBe("hyrox");
    expect(classifyActivity("indoor_cardio", "2026-11-18T08:00:00Z", GYMNASTICS, HELSINKI)).toBe("hyrox");
    // The same instant is a different weekday and hour elsewhere.
    expect(classifyActivity("indoor_cardio", "2026-11-18T22:30:00Z", GYMNASTICS, HELSINKI)).toBe("hyrox");
    expect(classifyActivity("indoor_cardio", "2026-11-18T22:30:00Z", GYMNASTICS, "UTC")).toBe("class");
  });

  it("includes the slot's edges and falls back to the other reading when the time cannot be read", () => {
    expect(classifyActivity("indoor_cardio", "2026-11-18T15:00:00Z", GYMNASTICS, HELSINKI)).toBe("class");
    expect(classifyActivity("indoor_cardio", "2026-11-18T14:59:00Z", GYMNASTICS, HELSINKI)).toBe("hyrox");
    expect(classifyActivity("indoor_cardio", "not a date", GYMNASTICS, HELSINKI)).toBe("hyrox");
    expect(classifyActivity("indoor_cardio", "2026-11-18T17:05:00Z", GYMNASTICS, "Not/AZone")).toBe("hyrox");
  });

  it("is a sport the coach does not plan, and not the rule's other reading, inside a class the athlete leaves out of their plan", () => {
    const left: WatchRule[] = [{ ...GYMNASTICS[0]!, classes: [{ ...GYMNASTICS[0]!.classes[0]!, ignored: true }] }];
    // The same sport, day and hour: a class in the slot, other when the slot is left out, and HYROX-style work outside it either way.
    expect(classifyActivity("indoor_cardio", "2026-11-18T17:05:00Z", GYMNASTICS, HELSINKI)).toBe("class");
    expect(classifyActivity("indoor_cardio", "2026-11-18T17:05:00Z", left, HELSINKI)).toBe("other");
    expect(classifyActivity("indoor_cardio", "2026-11-17T17:05:00Z", left, HELSINKI)).toBe("hyrox");
    expect(classifyActivity("indoor_cardio", "2026-11-18T08:00:00Z", left, HELSINKI)).toBe("hyrox");
    expect(classSlotOf("indoor_cardio", "2026-11-18T17:05:00Z", left, HELSINKI)).toMatchObject({ name: "gymnastics", ignored: true });
  });
});

describe("watch rules from an intake", () => {
  const entry = { sport: "Indoor_Cardio", otherwise: "hyrox", provenance: "reported", classes: [{ name: "gymnastics", weekday: "Wed", from: "17:00", to: "23:00" }] };

  it("reads what the athlete reported and nothing else", () => {
    expect(watchRulesFromIntake({ watchClassification: [entry, { ...entry, provenance: "suggested" }, { ...entry, otherwise: "unicorn" }] })).toEqual(GYMNASTICS);
    expect(watchRulesFromIntake({})).toEqual([]);
  });

  it("leaves out a class slot that does not parse instead of guessing at it", () => {
    const rules = watchRulesFromIntake({ watchClassification: [{ ...entry, classes: [entry.classes[0], { name: "x", weekday: "Someday", from: "17:00", to: "23:00" }, { name: "y", weekday: "Wed", from: "5pm", to: "23:00" }] }] });
    expect(rules[0]!.classes).toHaveLength(1);
  });

  it("keeps a class left out of the plan only when it is true that it is", () => {
    const slot = entry.classes[0]!;
    const read = (ignored: unknown) => watchRulesFromIntake({ watchClassification: [{ ...entry, classes: [{ ...slot, ignored }] }] })[0]!.classes[0]!;
    expect(read(true)).toEqual({ ...slot, ignored: true });
    for (const other of [false, "true", 1, null]) expect(read(other)).toEqual(slot);
  });
});
