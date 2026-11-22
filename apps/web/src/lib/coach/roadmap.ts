import { addDaysISO } from "@hta/domain";
import { buildHyroxGrid, hyroxEngine, type HyroxExperience, type HyroxPhaseId } from "@hta/hyrox";
import type { PlatformContext } from "@hta/program-core";
import { placeSwims, weekOf, type DayLoad, type SwimPlacementWarning } from "./swim-week";

export type RoadmapInput = {
  /** A Monday. */
  start: string;
  races: readonly string[];
  experience?: HyroxExperience;
  sessionsPerWeek?: number;
  /** 0 = Monday. Sessions are seated onto these days in order. */
  trainingWeekdays?: readonly number[];
  swimsPerWeek?: number;
  /** Weeks between a race and the next block. */
  recoveryWeeks?: number;
};

export type RoadmapWeek = {
  start: string;
  blockIndex: number;
  phase: HyroxPhaseId | "recovery";
  deload: boolean;
  raceWeek: boolean;
  sessions: number;
  swims: string[];
  warnings: SwimPlacementWarning[];
};

export type RoadmapBlock = {
  race: string;
  requestedWeeks: number;
  weeks: number;
  clampedByEngine: boolean;
};

// heuristic, no calibration data: zones the engine tags as high-intensity count as hard days.
const HARD_ZONES = new Set(["anaerobic", "threshold", "mixed"]);

function loadOf(tags: readonly string[]): DayLoad {
  if (tags.includes("simulation") || tags.some((tag) => HARD_ZONES.has(tag.replace("zone:", "")) && tag.startsWith("zone:"))) {
    return "hard";
  }
  if (tags.includes("zone:recovery") || tags.includes("deload")) return "easy";
  return "moderate";
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Same rounding the app uses to turn a race date into a block length. */
function weeksToRace(start: string, race: string): number {
  return Math.max(1, Math.ceil(daysBetween(start, race) / 7));
}

/**
 * Lays consecutive HYROX blocks, one per race, with recovery weeks between them, and places swims
 * in the days the engine leaves free. Block structure comes from the HYROX engine itself.
 */
export function draftRoadmap(input: RoadmapInput) {
  const experience = input.experience ?? "intermediate";
  const sessionsPerWeek = input.sessionsPerWeek ?? 5;
  const seats = (input.trainingWeekdays ?? [0, 1, 2, 4, 5]).slice(0, sessionsPerWeek);
  const wanted = input.swimsPerWeek ?? 2;
  const recoveryWeeks = input.recoveryWeeks ?? 1;
  const races = [...input.races].sort();
  const weeks: RoadmapWeek[] = [];
  const blocks: RoadmapBlock[] = [];

  let blockStart = input.start;
  races.forEach((race, blockIndex) => {
    const requestedWeeks = weeksToRace(blockStart, race);
    const instance = hyroxEngine.setup(
      { values: { experience, division: "open", sessionsPerWeek, weeks: requestedWeeks, twoADay: false, hasRace: true } },
      {} as PlatformContext,
    );
    blocks.push({ race, requestedWeeks, weeks: instance.weeks, clampedByEngine: instance.weeks !== requestedWeeks });
    const grid = buildHyroxGrid({
      weeks: instance.weeks, sessionsPerWeek: instance.sessionsPerWeek, experience: instance.experience, hasRace: true,
    });
    const specs = hyroxEngine.timeline(instance);
    grid.forEach((plan) => {
      const start = addDaysISO(blockStart, (plan.week - 1) * 7);
      const days = weekOf(start, 7).map((date) => ({ date, load: "rest" as DayLoad }));
      const mine = specs.filter((spec) => spec.tags?.includes(`week:${plan.week}`));
      mine.forEach((spec, index) => {
        const seat = seats[index] ?? seats[seats.length - 1] ?? index;
        days[seat]!.load = loadOf(spec.tags ?? []);
      });
      const raceWeek = plan.taperKind === "race";
      const placed = placeSwims({
        days, wanted: raceWeek ? Math.min(1, wanted) : wanted, raceDate: race,
      });
      weeks.push({
        start, blockIndex, phase: plan.phase, deload: plan.isDeload, raceWeek,
        sessions: mine.length, swims: placed.dates, warnings: placed.warnings,
      });
    });
    blockStart = addDaysISO(blockStart, instance.weeks * 7);
    for (let rest = 0; rest < recoveryWeeks && blockIndex < races.length - 1; rest++) {
      const days = weekOf(blockStart, 7).map((date) => ({ date, load: "rest" as DayLoad }));
      const placed = placeSwims({ days, wanted });
      weeks.push({
        start: blockStart, blockIndex, phase: "recovery", deload: false, raceWeek: false,
        sessions: 0, swims: placed.dates, warnings: placed.warnings,
      });
      blockStart = addDaysISO(blockStart, 7);
    }
  });
  return { blocks, weeks };
}
