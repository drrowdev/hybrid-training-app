import { describe, expect, it } from "vitest";
import { commitmentWeekday } from "@hta/domain";
import { draftRoadmap } from "./roadmap";

const input = { start: "2026-11-23", races: ["2026-12-20", "2027-04-16"] };

describe("two-race roadmap", () => {
  const { blocks, weeks } = draftRoadmap(input);

  it("builds one engine-sized block per race with a recovery week between them", () => {
    expect(blocks).toEqual([
      { race: "2026-12-20", requestedWeeks: 4, weeks: 4, clampedByEngine: false },
      { race: "2027-04-16", requestedWeeks: 16, weeks: 16, clampedByEngine: false },
    ]);
    expect(weeks).toHaveLength(4 + 1 + 16);
    expect(weeks.filter((week) => week.phase === "recovery").map((week) => week.start)).toEqual(["2026-12-21"]);
    expect(weeks.at(-1)).toMatchObject({ raceWeek: true, phase: "taper" });
    expect(weeks[3]).toMatchObject({ raceWeek: true });
    expect(weeks[5]!.start).toBe("2026-12-28");
  });

  it("DC-J4 ends each block in a taper and keeps deloads out of it", () => {
    for (const index of [0, 1]) {
      const block = weeks.filter((week) => week.blockIndex === index && week.phase !== "recovery");
      expect(block.at(-1)!.phase).toBe("taper");
      expect(block.filter((week) => week.phase === "taper").every((week) => !week.deload)).toBe(true);
    }
  });

  it("never puts a swim in the last three days before a race, and caps race week at one", () => {
    for (const [index, race] of ["2026-12-20", "2027-04-16"].entries()) {
      const raceWeek = weeks.find((week) => week.blockIndex === index && week.raceWeek)!;
      expect(raceWeek.swims.length).toBeLessThanOrEqual(1);
      for (const week of weeks.filter((entry) => entry.blockIndex === index && entry.phase !== "recovery")) {
        for (const date of week.swims) {
          expect(Date.parse(race) - Date.parse(date)).toBeGreaterThanOrEqual(3 * 86_400_000);
        }
      }
    }
  });

  it("never exceeds the requested swims per week", () => {
    expect(weeks.every((week) => week.swims.length <= 2)).toBe(true);
    expect(draftRoadmap({ ...input, swimsPerWeek: 3 }).weeks.every((week) => week.swims.length <= 3)).toBe(true);
  });

  it("keeps swims on days of the week they belong to", () => {
    for (const week of weeks) {
      for (const date of week.swims) {
        const offset = (Date.parse(date) - Date.parse(week.start)) / 86_400_000;
        expect(offset).toBeGreaterThanOrEqual(0);
        expect(offset).toBeLessThan(7);
        expect(commitmentWeekday(date)).toBe(offset);
      }
    }
  });

  it("reports when the engine had to lengthen a block that is too short", () => {
    const short = draftRoadmap({ start: "2026-11-30", races: ["2026-12-20"] });
    expect(short.blocks[0]).toMatchObject({ requestedWeeks: 3, weeks: 4, clampedByEngine: true });
  });
});
