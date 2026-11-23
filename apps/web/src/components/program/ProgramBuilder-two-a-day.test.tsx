import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AuthoredProgramDefinitionV2, AuthoredWorkout } from "@hta/domain";
import { ProgramBuilder } from "./ProgramBuilder";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/programs/authored/actions", () => ({
  previewAuthoredProgram: vi.fn(), saveAuthoredProgram: vi.fn(), reloadAuthoredProgram: vi.fn(),
}));

const workout = (id: string, name: string, slot?: "am" | "pm"): AuthoredWorkout => ({ id, name, weekday: 0, parts: [], ...(slot ? { slot } : {}) });
const program = (...workouts: AuthoredWorkout[]): AuthoredProgramDefinitionV2 => ({
  version: 2, activity: "strength", name: "Saved program", weeks: [{ type: "Build", sets: "3", reps: "5", pct: 75 }], workouts,
});
const render = (initial: AuthoredProgramDefinitionV2) =>
  renderToStaticMarkup(<ProgramBuilder catalog={[]} today="2026-10-07" commitments={[]} initial={initial} />);

describe("DC-K4 program builder two-a-days", () => {
  it("shows both workouts of a day with their time, and no way to add a third", () => {
    const html = render(program(workout("a", "Upper body", "am"), workout("b", "Easy run", "pm")));
    expect(html).toContain('aria-label="AM workout"');
    expect(html).toContain('aria-label="PM workout"');
    expect(html.match(/aria-label="Time"/g)).toHaveLength(2);
    expect(html.match(/>Remove</g)).toHaveLength(2);
    expect(html).not.toContain("Add second workout");
  });
  it("offers a second workout on a day that has one, without a time to choose", () => {
    const html = render(program(workout("a", "Upper body")));
    expect(html).toContain("Add second workout");
    expect(html).not.toContain('aria-label="Time"');
    expect(html).not.toContain('aria-label="AM workout"');
    expect(html).toContain(">Rest<");
  });
});
