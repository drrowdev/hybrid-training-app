import { describe, expect, it } from "vitest";
import { chooseAlternative, triggeredBy, type MovementFacts, type Trigger } from "./triggers";

const m = (slug: string, pattern: string, extra: Partial<MovementFacts> = {}): MovementFacts => ({ slug, pattern, ...extra });
const deep: Trigger = { label: "synthetic depth trigger", patterns: ["squat"], except: ["box-squat"] };
const named: Trigger = { label: "synthetic named trigger", slugs: ["sumo"] };

describe("coach trigger guard", () => {
  it("DC-K4 treats any movement of a triggering pattern as a trigger, since depth is unknown", () => {
    expect(triggeredBy(m("thruster-bb", "squat"), [deep])?.label).toBe("synthetic depth trigger");
    expect(triggeredBy(m("back-squat-high-bar", "squat"), [deep])).not.toBeNull();
    expect(triggeredBy(m("side-plank", "isolation"), [deep])).toBeNull();
  });

  it("honours an explicit exception, and matches by slug part or muscle", () => {
    expect(triggeredBy(m("box-squat", "squat"), [deep])).toBeNull();
    expect(triggeredBy(m("sumo-deadlift", "hinge"), [named])?.label).toBe("synthetic named trigger");
    const muscle: Trigger = { label: "synthetic muscle trigger", muscles: ["adductors"] };
    expect(triggeredBy(m("x", "isolation", { secondaryMuscles: ["adductors"] }), [muscle])).not.toBeNull();
  });

  it("keeps the app's ranking and skips only the candidates that match", () => {
    const result = chooseAlternative(
      [m("thruster-bb", "squat"), m("goblet-squat", "squat"), m("side-plank", "isolation"), m("plank", "isolation")],
      [deep],
    );
    expect(result.chosen?.slug).toBe("side-plank");
    expect(result.rejected).toEqual([
      { slug: "thruster-bb", trigger: "synthetic depth trigger" },
      { slug: "goblet-squat", trigger: "synthetic depth trigger" },
    ]);
  });

  it("chooses nothing, rather than a triggering movement, when every candidate matches", () => {
    const result = chooseAlternative([m("thruster-bb", "squat"), m("sumo-deadlift", "hinge")], [deep, named]);
    expect(result.chosen).toBeNull();
    expect(result.rejected).toHaveLength(2);
  });

  it("accepts the first candidate when nothing is reported", () => {
    expect(chooseAlternative([m("thruster-bb", "squat")], []).chosen?.slug).toBe("thruster-bb");
  });
});
