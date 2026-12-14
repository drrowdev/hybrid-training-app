import { SWIM_COURSE_VERSION, type SwimCourse, type SwimCourseItem, type SwimCourseSection, type SwimCourseWorkout } from "@hta/domain";
import { COACH_SWIM_WRITER } from "./swim-block";
import type { StoredSwimPlan } from "./reply-store";
import { completeSwimFacts, previewDigestOf, setupFactsOf, storedPreviewOf, swimFactsOf, swimFormOf, type SwimChoice } from "./swim-choice";
import { offlinePreview } from "./swim-offline";

export const SWIM_WORDS = "I can swim 400 m without stopping.";

/** Mimic JSONB's object-key reordering without changing array order. */
export function jsonbReordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(jsonbReordered);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.length - b.length || a.localeCompare(b)).map(([key, item]) => [key, jsonbReordered(item)]));
}

type Item = Omit<SwimCourseItem, "equipment"> & { equipment?: SwimCourseItem["equipment"] };
const item = (repeats: number, distanceMetres: number, stroke: SwimCourseItem["stroke"], effort: SwimCourseItem["effort"], extra: Partial<Item> = {}): SwimCourseItem => ({ repeats, distanceMetres, stroke, effort, equipment: [], ...extra });
const section = (kind: SwimCourseSection["kind"], label: string, ...items: SwimCourseItem[]): SwimCourseSection => ({ kind, label, rounds: 1, items });
const swim = (title: string, ...sections: SwimCourseSection[]): SwimCourseWorkout => ({ title, sections });

/** Three weeks of swims as a coach writes them: each swim its own, the second week longer and the third lighter, in a 25 m pool, with freestyle and backstroke, fins and a pull buoy. */
export const COACH_WEEKS: readonly (readonly SwimCourseWorkout[])[] = [
  [
    swim("Easy technique with drills",
      section("warmup", "Warm-up", item(1, 200, "freestyle", "easy")),
      section("preparation", "Drills", item(4, 50, "freestyle", "easy", { drill: "catch-up", restSeconds: 15 })),
      section("main", "Main set", item(6, 100, "freestyle", "steady", { restSeconds: 20 })),
      section("cooldown", "Cool-down", item(1, 100, "choice", "easy"))),
    swim("Steady swim with the pull buoy",
      section("warmup", "Warm-up", item(1, 200, "choice", "easy")),
      section("preparation", "Kick", item(4, 25, "kick", "easy", { restSeconds: 15 })),
      section("main", "Main set", item(4, 200, "freestyle", "steady", { equipment: ["pull_buoy"], restSeconds: 30 })),
      section("cooldown", "Cool-down", item(1, 100, "backstroke", "easy"))),
  ],
  [
    swim("Longer repeats",
      section("warmup", "Warm-up", item(1, 300, "freestyle", "easy")),
      section("preparation", "Drills", item(4, 50, "freestyle", "easy", { drill: "fingertip drag", restSeconds: 15 })),
      section("main", "Main set", item(5, 150, "freestyle", "steady", { restSeconds: 25 })),
      section("cooldown", "Cool-down", item(1, 100, "choice", "easy"))),
    swim("Backstroke with fins",
      section("warmup", "Warm-up", item(1, 200, "freestyle", "easy")),
      section("main", "Main set", item(8, 50, "backstroke", "brisk", { equipment: ["fins"], restSeconds: 20 }), item(4, 100, "freestyle", "steady", { restSeconds: 20 })),
      section("cooldown", "Cool-down", item(1, 100, "choice", "easy"))),
  ],
  [
    swim("Light and smooth",
      section("warmup", "Warm-up", item(1, 200, "freestyle", "easy")),
      section("main", "Main set", item(4, 100, "freestyle", "easy", { restSeconds: 20 })),
      section("cooldown", "Cool-down", item(1, 100, "choice", "easy"))),
    swim("Short and sharp",
      section("warmup", "Warm-up", item(1, 200, "choice", "easy")),
      section("preparation", "Drills", item(4, 25, "freestyle", "easy", { drill: "single arm", restSeconds: 15 })),
      section("main", "Main set", item(6, 50, "freestyle", "brisk", { restSeconds: 30 })),
      section("cooldown", "Cool-down", item(1, 100, "backstroke", "easy"))),
  ],
];

/** The swims of the fixture's weeks, the first `perWeek` of each week's, as the course the coach writes. */
export function fixtureCourse(weeks = 3, perWeek = 2): SwimCourse {
  return {
    version: SWIM_COURSE_VERSION, title: "Swim block", source: { reference: "Your coach", edition: "2027-01-18" },
    weeks: COACH_WEEKS.slice(0, weeks).map((week) => ({ workouts: week.slice(0, perWeek) })),
  };
}

/**
 * A swimming plan as the coach keeps it for the athlete to accept: the swims it wrote for two days a week, as the module's own preview of them has them, with the digest of what it came to.
 */
export async function storedSwimPlan(over: Partial<StoredSwimPlan> = {}, options: { sameDay?: readonly { date: string; title: string }[]; choice?: Partial<SwimChoice>; start?: string; replaces?: { id: string; endedOn: string; poolM?: number } } = {}): Promise<StoredSwimPlan> {
  const start = options.start ?? "2027-01-18";
  const choice: SwimChoice = { weekdays: [2, 5], sessionMinutes: 45, weeks: 3, goal: "technique", reasons: ["The first week is easy swimming with drills to get the stroke right. The second week is longer repeats, and the third is lighter."], ...options.choice };
  const stated = {
    comfortableMetres: { value: 400, from: SWIM_WORDS },
    strokes: { value: ["freestyle" as const, "backstroke" as const], from: "I swim freestyle and backstroke." },
    equipment: { value: ["pull_buoy" as const, "fins" as const], from: "Fins and a pull buoy." },
    experience: { value: "regular" as const, from: "I'm a regular swimmer." },
  };
  const complete = completeSwimFacts(swimFactsOf(stated, 25));
  if (!("facts" in complete)) throw new Error("the fixture's facts are not complete");
  const facts = complete.facts;
  const course = fixtureCourse(choice.weeks, choice.weekdays.length);
  const form = swimFormOf(choice, facts, start, course, options.replaces?.id);
  const previewed = await offlinePreview(options.sameDay ?? [])(form);
  if (!previewed.ok) throw new Error(`not previewed: ${previewed.reason}`);
  const preview = storedPreviewOf(previewed.preview);
  return {
    form, start, weekdays: choice.weekdays, sessionMinutes: choice.sessionMinutes, weeks: choice.weeks, goal: choice.goal, setup: setupFactsOf(facts, (metres) => `${metres} m`),
    preview, digest: previewDigestOf(preview), reasons: choice.reasons, unmatched: [], notes: { absentDates: [], firstWeek: null, roadmapSwimTargetShortfalls: [], repeats: false }, smaller: null, generator: COACH_SWIM_WRITER,
    ...(options.replaces ? { replaces: { endedOn: options.replaces.endedOn, ...(options.replaces.poolM !== undefined ? { poolM: options.replaces.poolM } : {}) } } : {}), ...over,
  };
}
