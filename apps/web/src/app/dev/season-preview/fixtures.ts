import { seasonView, type SeasonInput } from "@/components/coach/coach-view";
import { outcomeOf, sportPlanOf, type Stance } from "@/lib/coach/focus";
import type { Skeleton, SkeletonKind } from "@/lib/coach/progression-skeleton";
import { blockOutlook, buildingOf } from "@/lib/coach/season-page";
import { planningHorizon } from "@/lib/coach/planning-horizon";
import { SEASON_LABEL, type DetailEdit, type SeasonBlockView, type SeasonDayView, type SeasonModality, type SeasonPageModel, type SeasonSportView, type SeasonWeekView } from "@/lib/coach/season-view";

/** Sample data for the season page: a made-up athlete, with the weeks and blocks as the coach's roadmap holds them. */

const DAY_MS = 86_400_000;
const FIRST = Date.UTC(2026, 11, 7);
export const TODAY = "2026-12-08";
const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const weekdayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const day = (date: string): string => dayFormat.format(Date.parse(`${date}T00:00:00Z`));
const weekStartOf = (index: number): string => ymd(FIRST + index * 7 * DAY_MS);
const horizon = planningHorizon(weekStartOf(0));

const KINDS: SkeletonKind[] = [
  "build", "taper", "recovery", "return",
  "build", "build", "build", "deload",
  "build", "build", "build", "deload",
  "build", "build", "build", "deload",
  "build", "taper", "taper",
  "recovery", "return",
  "build", "build", "build", "deload",
  "build", "build", "build", "deload",
  "taper", "taper",
];
const MINUTES: Record<Exclude<SeasonModality, "mobility">, number[]> = {
  strength: [110, 70, 35, 60, 100, 100, 105, 80, 100, 100, 105, 80, 100, 105, 105, 80, 100, 70, 50, 35, 60, 100, 100, 105, 80, 100, 100, 100, 80, 70, 40],
  run: [90, 70, 45, 70, 90, 90, 95, 70, 95, 95, 100, 75, 100, 100, 100, 75, 100, 70, 55, 45, 70, 95, 95, 100, 75, 100, 100, 100, 75, 70, 50],
  hyrox: [70, 45, 0, 20, 30, 35, 40, 30, 40, 45, 50, 35, 55, 60, 70, 50, 80, 55, 30, 0, 20, 20, 20, 25, 20, 25, 25, 30, 20, 20, 0],
  swim: [45, 30, 20, 40, 60, 65, 70, 50, 75, 80, 85, 60, 90, 90, 95, 70, 70, 45, 40, 30, 45, 60, 60, 65, 50, 60, 60, 65, 50, 45, 30],
  bike: [45, 30, 30, 60, 90, 100, 110, 80, 110, 120, 130, 90, 120, 130, 140, 100, 90, 60, 40, 60, 90, 150, 180, 210, 150, 240, 280, 330, 200, 180, 120],
};

const weeks: SeasonWeekView[] = KINDS.map((kind, i) => {
  const minutes = { strength: MINUTES.strength[i]!, run: MINUTES.run[i]!, hyrox: MINUTES.hyrox[i]!, swim: MINUTES.swim[i]!, bike: MINUTES.bike[i]!, mobility: 0 };
  const outline = weekStartOf(i) > horizon.detailUntil;
  return { start: weekStartOf(i), startLabel: day(weekStartOf(i)), kind, minutes, total: Object.values(minutes).reduce((sum, value) => sum + value, 0), outline, longestSwimMetres: outline ? null : 1700 + i * 50 };
});

const BLOCKS: { title: string; from: number; to: number; purpose: string; protects?: SeasonModality[] }[] = [
  { title: "Build 1", from: 0, to: 0, purpose: "Keep the HYROX work sharp ahead of the Doubles.", protects: ["strength", "run"] },
  { title: "Taper 1", from: 1, to: 1, purpose: "Cut volume for the Doubles on Sun 20 Dec." },
  { title: "Recovery", from: 2, to: 2, purpose: "A light week after the Doubles." },
  { title: "Return", from: 3, to: 3, purpose: "Back to two lifts and two runs a week." },
  { title: "Build 2", from: 4, to: 7, purpose: "Build the swim and the ride. HYROX work starts back up, and lifting stays at two sessions.", protects: ["strength", "run"] },
  { title: "Build 3", from: 8, to: 11, purpose: "Swim and ride keep building. HYROX work comes back up.", protects: ["strength", "run"] },
  { title: "Build 4", from: 12, to: 15, purpose: "The biggest swim and ride weeks before HYROX turns specific.", protects: ["strength", "run"] },
  { title: "Build 5", from: 16, to: 16, purpose: "Race-specific work for the Open on Fri 16 Apr.", protects: ["strength"] },
  { title: "Taper 2", from: 17, to: 18, purpose: "Fewer, shorter sessions into the Open." },
  { title: "Recovery", from: 19, to: 19, purpose: "A light week after the Open." },
  { title: "Return", from: 20, to: 20, purpose: "The ride takes over." },
  { title: "Build 6", from: 21, to: 24, purpose: "Long rides start and grow. Swim, running and lifting held.", protects: ["strength", "run", "swim"] },
  { title: "Build 7", from: 25, to: 28, purpose: "The longest rides of the plan. Swim, running and lifting held.", protects: ["strength", "run", "swim"] },
  { title: "Taper 3", from: 29, to: 30, purpose: "Fewer, shorter rides ahead of the 300 km on Fri 9 Jul." },
];
const blocks: SeasonBlockView[] = BLOCKS.map((block, i) => ({
  id: `block-${i}`, title: block.title, from: block.from, to: block.to, purpose: block.purpose, protects: block.protects ?? [],
  rangeLabel: `${day(weeks[block.from]!.start)} – ${day(ymd(Date.parse(`${weeks[block.to]!.start}T00:00:00Z`) + 6 * DAY_MS))}`,
  building: buildingOf(weeks.slice(block.from, block.to + 1)),
}));

const RACES: { name: string; date: string; priority: "A" | "B" | "C"; course?: string; goal?: boolean }[] = [
  { name: "HYROX Doubles", date: "2026-12-20", priority: "B" },
  { name: "70.3 fitness", date: "2027-03-28", priority: "B", course: "Half (70.3): 1.9 km swim, 90 km ride, 21.1 km run", goal: true },
  { name: "HYROX Open", date: "2027-04-16", priority: "A" },
  { name: "Aix triathlon", date: "2027-06-06", priority: "B", course: "Half (70.3): 1.9 km swim, 90 km ride, 21.1 km run" },
  { name: "300 km ride", date: "2027-07-09", priority: "A" },
];

const THIS_WEEK: { modality: SeasonModality; title: string; minutes: number; on: number; held?: string }[] = [
  { modality: "strength", title: "Upper body", minutes: 55, on: 0 },
  { modality: "swim", title: "Technique swim", minutes: 45, on: 1, held: "Swim plan" },
  { modality: "run", title: "Quality run", minutes: 45, on: 2, held: "Runna" },
  { modality: "strength", title: "Lower body", minutes: 55, on: 3 },
  { modality: "hyrox", title: "HYROX stations", minutes: 70, on: 4 },
  { modality: "run", title: "Long run", minutes: 45, on: 5, held: "Runna" },
  { modality: "bike", title: "Easy ride", minutes: 45, on: 6 },
];
const days: SeasonDayView[] = Array.from({ length: 7 }, (_, i) => {
  const date = ymd(FIRST + i * DAY_MS);
  return { date, weekday: weekdayFormat.format(Date.parse(`${date}T00:00:00Z`)), dateLabel: day(date), today: date === TODAY, sessions: THIS_WEEK.filter((session) => session.on === i).map((session) => ({ modality: session.modality, title: session.title, minutes: session.minutes, held: session.held ?? null })) };
});

const placed = (() => {
  const input: SeasonInput = {
    weeks: weeks.map((week) => ({ weekStart: week.start, total: week.total })),
    phases: [], events: RACES.map((race) => ({ name: race.name, date: race.date })), today: TODAY,
  };
  return seasonView(input, day)!;
})();

const STANCES_TOLD: Partial<Record<SeasonModality, Stance>> = { swim: "build", strength: "maintain" };
const SWIM_EDIT = { kind: "swim", strokes: ["freestyle", "backstroke"], equipment: ["kickboard", "pull_buoy"], experience: null, comfortableMetres: 400 } as const satisfies DetailEdit;
const sports: SeasonSportView[] = (["swim", "strength", "bike", "run", "hyrox"] as const).map((modality) => {
  const told = STANCES_TOLD[modality];
  const plan = sportPlanOf({ weeks: weeks.map((week) => ({ weekStart: week.start, minutes: week.minutes })) } as unknown as Skeleton, modality, weeks[0]!.start);
  const outcome = outcomeOf(told ?? null, plan, 0, day);
  return { modality, label: SEASON_LABEL[modality], stance: told ?? null, plan: outcome.text, misses: outcome.misses };
});

export function seasonFixture(over: Partial<SeasonPageModel> = {}): SeasonPageModel {
  return {
    rangeLabel: `${day(weeks[0]!.start)} – ${day(ymd(Date.parse(`${weeks.at(-1)!.start}T00:00:00Z`) + 6 * DAY_MS))}`,
    weeks, now: 0, nowAt: placed.nowAt, swimMilestones: [
      { id: "swim-build-1", label: "Build 1", dateLabel: day(weekStartOf(7)), metres: 2000 },
    ], blocks: blocks.map((block) => blockOutlook(weeks, block, horizon.outlookUntil, day)), events: placed.events,
    races: RACES.map((race, i) => ({ id: `race-${i}`, name: race.name, date: race.date, priority: race.priority, goal: race.goal === true, course: race.course ?? null, becomes: race.goal === true ? { eventKind: "triathlon" as const, triathlon: { distance: "half" as const } } : null, dateLabel: day(race.date) })),
    thisWeek: { startLabel: day(weeks[0]!.start), days },
    said: { text: "HYROX first until April, then the ride for the 300 km. Keep lifting twice a week and build up the swimming.", on: "24 Nov" },
    sports,
    details: [
      { title: "Swimming", rows: [
        { id: "pool", label: "Pool", value: "25 m", basis: "You told it · 4 Dec", edit: { kind: "pool", lengthM: 25 } },
        { id: "strokes", label: "Strokes", value: "Freestyle, Backstroke", basis: "You told it · 4 Dec", edit: SWIM_EDIT },
        { id: "equipment", label: "Equipment", value: "Kickboard, Pull buoy", basis: "You told it · 4 Dec", edit: SWIM_EDIT },
        { id: "level", label: "Level", value: null, basis: null, edit: SWIM_EDIT },
        { id: "distance", label: "Without stopping", value: "400 m", basis: "You told it · 4 Dec", edit: SWIM_EDIT },
        { id: "swim-days", label: "Swim days", value: "Tue and Fri, up to 45 min", basis: "From your swim plan" },
      ] },
      { title: "Time", rows: [
        { id: "weekly", label: "Weekly time", value: null, basis: "Planned at 8 h", edit: { kind: "weekly", hours: null } },
        { id: "limit-run-MonTueWedThuFri", label: "Session length", value: "Running up to 60 min on Mon, Tue, Wed, Thu, Fri", basis: "You told it", edit: { kind: "limit", modality: "run", maxMinutes: 60, days: ["Mon", "Tue", "Wed", "Thu", "Fri"] }, remove: { label: "Remove", tells: [{ kind: "clear-limit", modality: "run", days: ["Mon", "Tue", "Wed", "Thu", "Fri"] }] } },
        { id: "away-0", label: "Away", value: "24 Dec – 31 Dec", basis: "You told it", edit: { kind: "away", modality: null, from: "2026-12-24", until: "2026-12-31" }, remove: { label: "Remove", tells: [{ kind: "clear-unavailable", from: "2026-12-24", until: "2026-12-31" }] } },
      ], adds: [{ id: "add-limit", label: "Add a session limit", form: { kind: "limit" } }, { id: "add-away", label: "Add days away", form: { kind: "away" } }] },
      { title: "In your week", rows: [
        { id: "runs", label: "Runs", value: "Runna · Wed (quality) and Sat (long)", basis: "You told it", edit: { kind: "runs", external: true, source: "Runna", days: [{ day: "Wed", kind: "quality" }, { day: "Sat", kind: "long" }] }, remove: { label: "Remove", tells: [{ kind: "clear-run-schedule" }] } },
        { id: "commitment-mobility", label: "Classes", value: "75 min a week", basis: "Gymnastics class, Wednesday evening · Every week · You told it", edit: { kind: "commitment", modality: "mobility", minutesPerWeek: 75, what: "gymnastics class, Wednesday evening", held: true }, remove: { label: "Remove", tells: [{ kind: "clear-commitment", modality: "mobility", what: "gymnastics class, Wednesday evening" }] } },
        { id: "class-gymnastics-Wed", label: "Gymnastics", value: "Wed 17:00–23:00", basis: "You told it", edit: { kind: "class", name: "gymnastics", weekday: "Wed", from: "17:00", to: "23:00", sport: "indoor_cardio", sports: [{ key: "indoor_cardio", label: "Indoor cardio" }], ignored: false }, remove: { label: "Remove", tells: [{ kind: "clear-class", name: "gymnastics", weekday: "Wed" }] } },
        { id: "class-yoga-Mon", label: "Yoga", value: "Mon 18:00–19:00", basis: "Left out of your plan · You told it", edit: { kind: "class", name: "yoga", weekday: "Mon", from: "18:00", to: "19:00", sport: "indoor_cardio", sports: [{ key: "indoor_cardio", label: "Indoor cardio" }], ignored: true }, remove: { label: "Remove", tells: [{ kind: "clear-class", name: "yoga", weekday: "Mon" }] } },
      ], adds: [{ id: "add-commitment", label: "Add a regular session", form: { kind: "commitment" } }, { id: "add-class", label: "Add a class", form: { kind: "class", sports: [{ key: "indoor_cardio", label: "Indoor cardio" }] } }] },
      { title: "What you want", rows: [
        { id: "stance-swim", label: "Swimming", value: "Keep where it is until 1 Mar", basis: "You told it · 4 Dec", edit: { kind: "stance", modality: "swim", stance: "maintain", until: "2027-03-01" }, remove: { label: "Remove", tells: [{ kind: "clear-focus", modality: "swim" }] } },
      ], adds: [{ id: "add-stance", label: "Add a sport", form: { kind: "stance", modalities: ["strength", "run", "hyrox", "mobility", "bike"] } }] },
      { title: "Cannot do", rows: [
        { id: "avoid-overhead-pressing", label: "Overhead pressing", value: "No end date", basis: "You told it", remove: { label: "Remove", tells: [{ kind: "clear-avoid", label: "overhead pressing" }] } },
      ] },
      { title: "Injuries", rows: [{ id: "injury-1", label: "Left knee strain", value: "Moderate", basis: "You told it · 6 Dec", edit: { kind: "injury", id: "1", name: "left knee strain", severity: "moderate" }, remove: { label: "Healed", tells: [{ kind: "injury-resolved", id: "1", area: "left knee strain" }] } }] },
      { title: "You", rows: [
        { id: "you", label: "Basics", value: "Male, born 1988, 185 cm", basis: "You told it · 24 Nov", edit: { kind: "you", sex: "male", birthYear: 1988, heightCm: 185, trainingYears: 20, trainingBackground: "weight lifting and CrossFit" } },
        { id: "history", label: "Training background", value: "20 years, Weight lifting and CrossFit", basis: "You told it · 24 Nov", edit: { kind: "you", sex: "male", birthYear: 1988, heightCm: 185, trainingYears: 20, trainingBackground: "weight lifting and CrossFit" } },
      ] },
      { title: "Notes", rows: [{ id: "note-0", label: "Note", value: "Nothing before 7 on weekdays", basis: "You told it · 11 Dec", remove: { label: "Remove", tells: [{ kind: "clear-note", text: "Nothing before 7 on weekdays" }] } }], adds: [{ id: "add-note", label: "Add a note", form: { kind: "note" } }] },
    ],
    resumes: "1 Jan", enabled: true, ...over,
  };
}
