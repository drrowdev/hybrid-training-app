import { addDaysToYmd, mondayOfYmd } from "@/lib/dates";
import type { RoadmapState } from "@/lib/coach/coach-state";
import type { TrainingEvent } from "@/lib/coach/events";
import type { FusedSource } from "@/lib/coach/load-fusion";
import { overviewOf, type OverviewModel } from "@/lib/coach/overview-model";
import { DAYS, type Day } from "@/lib/coach/plan-eval";
import type { SkeletonKind } from "@/lib/coach/progression-skeleton";
import type { SeasonBlockView, SeasonPageModel, SeasonRaceView } from "@/lib/coach/season-view";
import type { KeptLayout, LayoutSession, WeekLayout } from "@/lib/coach/week-layout";
import { seasonFixture } from "../season-preview/fixtures";
import { BASE_TOTALS, day, noteView, TODAY } from "./fixtures";

/** Sample data for the Coach view: a made-up athlete with eight weeks of sessions behind them, a season ahead, and a watch that is up to date or has stopped syncing. */

export type OverviewVariant = "synced" | "garmin" | "empty";

const SPORT_SHARE = { strength: 0.32, swim: 0.16, run: 0.18, hyrox: 0.2, bike: 0.14 } as const;
const HISTORY_KINDS: SkeletonKind[] = ["build", "build", "build", "deload", "build", "build", "build", "build"];
const FUTURE_KINDS: SkeletonKind[] = ["build", "taper", "recovery", "return", "return", "return", "return", "deload", "build", "build", "build", "build", "deload", "build", "build", "build", "build", "taper", "taper", "recovery", "return", "return", "build", "build", "deload", "build", "build", "build", "build", "taper", "taper"];
const OBJECTIVE: Record<SkeletonKind, string> = {
  build: "Raise weekly time, adding the long sessions gradually.",
  taper: "Cut volume, keep intensity.",
  recovery: "Easy sessions and mobility.",
  return: "Rebuild the routine with two strength sessions a week.",
  deload: "A lighter week.",
};

/** The week the athlete is in is the one of 23 November: eight weeks of history before the season's first planned week. */
const FIRST = "2026-10-05";
const weekAt = (index: number): string => addDaysToYmd(FIRST, index * 7);
const HISTORY = HISTORY_KINDS.length;

const minutesOf = (total: number, kind: SkeletonKind) => {
  const scale = kind === "deload" ? 0.7 : 1;
  return Object.fromEntries(Object.entries(SPORT_SHARE).map(([sport, share]) => [sport, Math.round((total * share * scale) / 5) * 5])) as Record<keyof typeof SPORT_SHARE, number>;
};

const skeletonWeeks = [
  ...HISTORY_KINDS.map((kind, index) => ({ weekStart: weekAt(index), kind, race: false, phase: 0, minutes: { ...minutesOf(560, kind), mobility: 0 }, total: 0, effort: 0 })),
  ...FUTURE_KINDS.map((kind, index) => ({ weekStart: weekAt(HISTORY + index), kind, race: false, phase: 0, minutes: { ...minutesOf(BASE_TOTALS[index]!, kind), mobility: 0 }, total: 0, effort: 0 })),
].map((week) => ({ ...week, total: Object.values(week.minutes).reduce((sum, value) => sum + value, 0), effort: Object.values(week.minutes).reduce((sum, value) => sum + value, 0) }));

const EVENTS: (TrainingEvent & { name: string })[] = [
  { date: "2026-12-20", name: "HYROX Doubles", kind: "hyrox", priority: "B" },
  { date: "2027-04-16", name: "HYROX Open", kind: "hyrox", priority: "A" },
  { date: "2027-07-09", name: "300 km ride", kind: "ride", priority: "A" },
];

/** Sessions done in each of the eight weeks before the one the athlete is in: lifting, swimming, running, HYROX and riding. The ride stops in the fourth week and HYROX falls to one a week. */
const DONE: Record<"strength" | "swim" | "run" | "hyrox" | "bike", number[]> = {
  strength: [3, 3, 3, 2, 4, 3, 3, 3],
  swim: [1, 2, 2, 2, 3, 3, 3, 3],
  run: [2, 2, 2, 2, 2, 2, 2, 2],
  hyrox: [2, 2, 2, 2, 1, 1, 1, 1],
  bike: [1, 1, 1, 0, 0, 0, 0, 0],
};
const KM: Record<"swim" | "run" | "bike", number[]> = {
  swim: [1.2, 1.4, 1.3, 2.1, 2.6, 3.6, 3.4, 3.6],
  run: [17, 18, 16, 19, 18, 19, 18, 19],
  bike: [42, 38, 45, 0, 0, 0, 0, 0],
};
const SETS = [38, 36, 40, 34, 29, 46, 41, 40];
const DAY_OF: Record<keyof typeof DONE, number[]> = { strength: [0, 2, 4, 5], swim: [1, 4, 6], run: [2, 5], hyrox: [3, 6], bike: [5] };
const LENGTH: Record<keyof typeof DONE, number> = { strength: 60, swim: 45, run: 50, hyrox: 45, bike: 90 };
const MODALITY = { strength: "strength", swim: "swim", run: "run", hyrox: "hyrox", bike: "bike" } as const;

function history(): { sessions: FusedSource[]; setLogs: Record<string, unknown>[] } {
  const sessions: FusedSource[] = [];
  const setLogs: Record<string, unknown>[] = [];
  for (let week = 0; week < HISTORY - 1; week++) {
    for (const sport of Object.keys(DONE) as (keyof typeof DONE)[]) {
      const count = DONE[sport][week]!;
      for (let index = 0; index < count; index++) {
        const on = addDaysToYmd(weekAt(week), DAY_OF[sport][index]!);
        const id = `${sport}-${week}-${index}`;
        if (sport === "strength") {
          const sets = Math.round(SETS[week]! / count);
          for (let set = 0; set < sets; set++) setLogs.push({ session_id: id, set_kind: "main" });
          setLogs.push({ session_id: id, set_kind: "warmup" });
          sessions.push({ date: on, day: on, modality: MODALITY[sport], minutes: LENGTH[sport], session: { id } });
        } else if (sport === "hyrox") {
          sessions.push({ date: on, day: on, modality: MODALITY[sport], minutes: LENGTH[sport], session: { id } });
        } else {
          const metres = Math.round(((KM[sport][week] ?? 0) * 1000) / count);
          sessions.push({ date: on, day: on, modality: MODALITY[sport], minutes: LENGTH[sport], activity: { distance_m: metres, duration_s: LENGTH[sport] * 60 } });
        }
      }
    }
  }
  return { sessions, setLogs };
}

const THIS_WEEK: { on: Day; modality: LayoutSession["modality"]; title: string; held?: true; setBy?: "swim_plan"; minutes: number }[] = [
  { on: "Mon", modality: "strength", title: "Upper body", minutes: 55 },
  { on: "Tue", modality: "swim", title: "Technique swim", minutes: 45, setBy: "swim_plan", held: true },
  { on: "Wed", modality: "run", title: "Quality run", minutes: 45, held: true },
  { on: "Thu", modality: "strength", title: "Lower body", minutes: 55 },
  { on: "Thu", modality: "hyrox", title: "HYROX stations", minutes: 45 },
  { on: "Fri", modality: "swim", title: "Endurance swim", minutes: 45, setBy: "swim_plan", held: true },
  { on: "Sat", modality: "run", title: "Long run", minutes: 50, held: true },
  { on: "Sat", modality: "bike", title: "Easy ride", minutes: 60 },
  { on: "Sun", modality: "hyrox", title: "HYROX stations", minutes: 45 },
];
const currentLayout = (): WeekLayout => ({
  weekStart: mondayOfYmd(TODAY),
  reasons: [],
  days: Object.fromEntries(DAYS.map((name) => [name, THIS_WEEK.filter((entry) => entry.on === name).map((entry): LayoutSession => ({ modality: entry.modality, title: entry.title, minutes: entry.minutes, intensity: "moderate", ...(entry.held ? { held: true as const } : {}), ...(entry.setBy ? { setBy: entry.setBy } : {}) }))])) as WeekLayout["days"],
});

/** The season page's own model, as the Coach view's details and events read it. */
function pageOf(enabled: boolean): SeasonPageModel {
  const base = seasonFixture({ enabled });
  const weeks = skeletonWeeks.map((week) => ({ start: week.weekStart, startLabel: day(week.weekStart), kind: week.kind, minutes: week.minutes, total: week.total, longestSwimMetres: null }));
  const blocks: SeasonBlockView[] = [];
  for (let from = 0; from < weeks.length; ) {
    let to = from;
    while (to + 1 < weeks.length && weeks[to + 1]!.kind === weeks[from]!.kind) to++;
    const kind = weeks[from]!.kind;
    blocks.push({ id: `block-${from}`, title: kind[0]!.toUpperCase() + kind.slice(1), from, to, rangeLabel: `${day(weeks[from]!.start)} – ${day(addDaysToYmd(weeks[to]!.start, 6))}`, purpose: OBJECTIVE[kind], building: [], protects: [] });
    from = to + 1;
  }
  const races: SeasonRaceView[] = EVENTS.map((event, index) => ({ id: `race-${index}`, name: event.name, date: event.date, dateLabel: day(event.date), priority: event.priority, goal: false, course: null, becomes: null }));
  return { ...base, weeks, swimMilestones: [], blocks, races, thisWeek: null, now: HISTORY - 1 };
}

const roadmapOf = (): RoadmapState => ({
  roadmap: { revisions: [{ id: "rev-1", parent: null, at: "2026-10-05T00:00:00.000Z", cause: { kind: "baseline", ref: "" }, facts: { start: mondayOfYmd(TODAY), events: EVENTS, held: {}, recent: [] }, skeleton: { weeks: skeletonWeeks, phases: [], baseline: {} }, plain: { weeks: skeletonWeeks, phases: [], baseline: {} }, unavailable: [], intents: [], reconciled: [], warnings: [], drift: {} }] },
  assumptions: [],
  tradeoffs: [],
} as unknown as RoadmapState);

/** The Coach view for one state of the sample athlete: the watch up to date, the watch stopped syncing three days ago, or a season with nothing recorded yet. */
export function overviewFixture(variant: OverviewVariant, options: { enabled?: boolean; answered?: boolean; grouped?: boolean; earlierAnswer?: boolean } = {}): OverviewModel {
  const enabled = options.enabled ?? true;
  const { sessions, setLogs } = history();
  const monday = mondayOfYmd(TODAY);
  const lastLogged = variant === "garmin" ? addDaysToYmd(TODAY, -3) : TODAY;
  const thisWeek: FusedSource[] = [
    { date: monday, day: monday, modality: "strength", minutes: 55, session: { id: "strength-now-0" } },
    { date: monday, day: monday, modality: "bike", minutes: 28, activity: { distance_m: 12_000, duration_s: 1680 } },
    { date: TODAY, day: TODAY, modality: "bike", minutes: 60, activity: { distance_m: 25_500, duration_s: 3600 } },
  ];
  const all = variant === "empty" ? [] : [...sessions, ...thisWeek].filter((session) => session.day <= lastLogged);
  const note = noteView();
  const layout: KeptLayout = { status: "approved", weekStart: monday, layout: currentLayout() };
  return overviewOf({
    roadmap: roadmapOf(),
    intake: { watchClassification: [{ sport: "cardio", provenance: "reported", otherwise: "hyrox", classes: [{ name: "Gymnastics", weekday: "Wed", from: "18:00", to: "20:00" }] }], runSchedule: { provenance: "reported", source: "Runna", days: [{ day: "Wed", kind: "quality" }, { day: "Sat", kind: "long" }] }, goals: { events: EVENTS.map((event) => ({ ...event, provenance: "reported" })) } },
    today: TODAY,
    labels: { day, weekday: (ymd) => `${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][(new Date(`${ymd}T00:00:00Z`).getUTCDay() + 6) % 7]} ${day(ymd)}` },
    health: variant === "garmin" ? { status: "unavailable", savedOn: addDaysToYmd(TODAY, -3), triedAt: `${TODAY}T09:36:00.000Z`, triedOn: TODAY } : { status: "ok", savedOn: TODAY, triedAt: `${TODAY}T09:36:00.000Z`, triedOn: TODAY },
    garmin: variant === "garmin" ? `Garmin hasn't synced since ${day(addDaysToYmd(TODAY, -3))}. Last tried ${day(TODAY)}, 09:36: Garmin couldn't be reached.` : null,
    record: { raw: { set_logs: setLogs }, sessions: all },
    layouts: variant === "empty" ? [] : [layout],
    note: variant === "empty" ? null : { id: "note-1", asOf: TODAY, questions: note.questions.map(({ id, text }) => ({ id, text, answered: options.earlierAnswer && id === "q1" })), suggestion: note.suggestion },
    replies: options.grouped ? [{ noteId: "note-1", questionId: null, text: "Both answers",
      answers: [{ questionId: "q1", text: "One-off" }, { questionId: "q2", text: "Normal hours" }] }]
      : options.answered ? [{ noteId: "note-1", questionId: "q1", text: "One-off" }] : [],
    page: pageOf(enabled),
  });
}
