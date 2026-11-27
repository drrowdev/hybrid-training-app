import type { SkeletonKind } from "@/lib/coach/progression-skeleton";
import { aheadView, lastWeekView, seasonView, weekLayoutView, type AheadWeekInput, type NoteView, type PreviewView, type SeasonInput, type ThreadItem, type WeekLayoutView } from "@/components/coach/coach-view";
import type { WeekLayout } from "@/lib/coach/week-layout";

/** Sample data for the coach page: a made-up athlete, so every state of the page can be seen without a database. */

export const SCENARIOS = ["ready", "arriving", "thinking", "reply", "blocked", "off", "nothing", "limit", "week", "week-runs", "plan", "settings", "today"] as const;
export type Scenario = (typeof SCENARIOS)[number];

export const TODAY = "2026-11-24";
const FIRST_WEEK = Date.UTC(2026, 10, 30);

const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const day = (ymd: string): string => {
  const [y = 0, m = 1, d = 1] = ymd.split("-").map(Number);
  return dayFormat.format(Date.UTC(y, m - 1, d));
};
const ymdOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const BASE_TOTALS = [450, 480, 360, 255, 325, 385, 435, 485, 345, 405, 475, 535, 595, 420, 495, 575, 645, 715, 420, 400, 300, 370, 435, 505, 565, 450, 550, 660, 760, 860, 490, 350];
const KINDS: SkeletonKind[] = ["build", "build", "taper", "recovery", "return", "return", "return", "return", "deload", "build", "build", "build", "build", "deload", "build", "build", "build", "build", "taper", "taper", "recovery", "return", "return", "build", "build", "deload", "build", "build", "build", "build", "taper", "taper"];
const OBJECTIVE: Record<SkeletonKind, string> = {
  build: "Raise weekly time, adding the long sessions gradually.",
  taper: "Cut volume, keep intensity.",
  recovery: "Easy sessions and mobility.",
  return: "Rebuild the routine with two strength sessions a week.",
  deload: "A lighter week.",
};

export function seasonInput(totals: number[] = BASE_TOTALS): SeasonInput {
  const weeks = totals.map((total, i) => ({ weekStart: ymdOf(FIRST_WEEK + i * 7 * 86_400_000), total }));
  const phases: SeasonInput["phases"] = [];
  for (let i = 0; i < KINDS.length; ) {
    let j = i;
    while (j + 1 < KINDS.length && KINDS[j + 1] === KINDS[i]) j++;
    phases.push({ role: KINDS[i]!, from: weeks[i]!.weekStart, until: weeks[j]!.weekStart, objective: OBJECTIVE[KINDS[i]!] });
    i = j + 1;
  }
  return {
    weeks,
    phases,
    events: [
      { name: "10K race", date: "2026-12-20" },
      { name: "Hybrid race", date: "2027-04-16" },
      { name: "Century ride", date: "2027-07-09" },
    ],
    today: TODAY,
  };
}
export const season = (totals?: number[]) => seasonView(seasonInput(totals), day);

const WEEKS = [
  { kind: "build", was: 400, minutes: { strength: 150, run: 65, hyrox: 60, swim: 45, mobility: 75, bike: 55 } },
  { kind: "build", was: 480, minutes: { strength: 110, run: 70, hyrox: 80, swim: 50, mobility: 75, bike: 95 } },
  { kind: "taper", was: 360, minutes: { strength: 70, run: 60, hyrox: 60, swim: 35, mobility: 75, bike: 60 } },
  { kind: "recovery", was: 255, minutes: { strength: 35, run: 50, hyrox: 25, swim: 20, mobility: 75, bike: 50 } },
] as const;
const sum = (minutes: Record<string, number>) => Object.values(minutes).reduce((total, value) => total + value, 0);
const weekInput = (i: number, minutes: Record<string, number>, was: number): AheadWeekInput => ({
  weekStart: ymdOf(FIRST_WEEK + i * 7 * 86_400_000),
  kind: WEEKS[i]!.kind,
  total: sum(minutes),
  was,
  minutes,
});

export const ahead = () => aheadView(WEEKS.map((week, i) => weekInput(i, week.minutes, week.was)), day);
/** The weeks with no strength or swimming in the second one, as a trip would make them, against the weeks as they stand. */
export const aheadWhileAway = () =>
  aheadView(WEEKS.map((week, i) => weekInput(i, i === 1 ? { ...week.minutes, strength: 0, swim: 0 } : week.minutes, sum(week.minutes))), day);
export const NORMAL_TOTAL = sum(WEEKS[1].minutes);
export const AWAY_TOTAL = NORMAL_TOTAL - WEEKS[1].minutes.strength - WEEKS[1].minutes.swim;

const QUESTIONS = [
  { id: "q1", text: "Was the extra lifting a one-off, or something you want to keep?" },
  { id: "q2", text: "What kept the ride from happening: time, a swap, or work that wasn't recorded?" },
];

export function noteView(over: Partial<NoteView> = {}): NoteView {
  return {
    eyebrow: "Week of 16 Nov",
    planUpdated: true,
    paragraphs: [
      "You did 345 of the 400 planned minutes. Lifting ran ahead of plan; the ride and most of the HYROX work didn't happen.",
      "Running held a steady pace at the same effort. Overhead press is up from 60 to 62.5 kg over six weeks.",
      "The week of 30 November goes to 450 minutes from 400, with the ride back at 55.",
    ],
    last: lastWeekView([
      { modality: "strength", did: 150, planned: 120 },
      { modality: "run", did: 60, planned: 45 },
      { modality: "hyrox", did: 20, planned: 60 },
      { modality: "swim", did: 40, planned: 40 },
      { modality: "mobility", did: 75, planned: 75 },
      { modality: "bike", did: 0, planned: 60 },
    ]),
    ahead: ahead(),
    questions: QUESTIONS.map((question) => ({ ...question, answered: false })),
    suggestion: { text: "Hold off on a hard bench test until after the race.", dismissed: false },
    unmatched: [],
    ...over,
  };
}

export const earlier = (): ThreadItem[] => [
  { kind: "divider", id: "d-earlier", label: "Earlier" },
  { kind: "earlier", id: "e1", eyebrow: "Week of 2 Nov", answered: 2, text: "You did 405 of 380 planned minutes, mostly lifting and one swim. The rides were easy and too few to judge." },
  { kind: "earlier", id: "e2", eyebrow: "Week of 9 Nov", answered: 2, text: "A lighter week at 298 of 340 planned minutes. Running was 25 minutes and HYROX 72." },
];

export function previewView(kind: "travel" | "answer" | "blocked"): PreviewView {
  if (kind === "travel") {
    return {
      title: "Plan change",
      lines: [{ tone: "ok", text: "No strength or swimming 7–13 Dec" }, { tone: "ask", text: "Can you still run or ride while you're away?" }],
      blocked: null,
      ahead: aheadWhileAway(),
      fact: { label: "Week of 7 Dec", value: `${NORMAL_TOTAL} → ${AWAY_TOTAL} min` },
      status: "open",
    };
  }
  if (kind === "answer") {
    return { title: "Note", lines: [{ tone: "ok", text: "The extra lifting in the week of 16 Nov was a one-off" }], blocked: null, ahead: null, fact: null, status: "open" };
  }
  return {
    title: "Can't apply yet",
    lines: [{ tone: "ok", text: "Move the hybrid race from 16 Apr to 23 Apr" }],
    blocked: "The season couldn't be redrawn for this change.",
    ahead: null,
    fact: null,
    status: "open",
  };
}

/** The week of 30 November laid out by day; with `held`, the runs are the ones someone else sets. */
export const weekLayout = (held = false): WeekLayout => ({
  weekStart: "2026-11-30",
  reasons: held
    ? ["The two runs are on the days they are set for."]
    : ["Thursday and Saturday are the hard days, with Friday free between them.", "The ride is on Sunday, the one day without another session."],
  days: {
    Mon: [{ modality: "strength", title: "Upper body strength", minutes: 60, intensity: "moderate", note: "Same lifts as last week." }],
    Tue: [{ modality: "swim", title: "Easy swim", minutes: 40, intensity: "easy" }, { modality: "mobility", title: "Mobility", minutes: 20, intensity: "easy" }],
    Wed: [{ modality: "run", title: held ? "Run" : "Steady run", minutes: 45, intensity: "moderate", ...(held ? { held: true as const } : {}) }],
    Thu: [{ modality: "strength", title: "Lower body strength", minutes: 60, intensity: "hard" }],
    Fri: [],
    Sat: [{ modality: "hyrox", title: "HYROX stations", minutes: 60, intensity: "hard" }, ...(held ? [{ modality: "run" as const, title: "Run", minutes: 40, intensity: "easy" as const, held: true as const }] : [])],
    Sun: [{ modality: "bike", title: "Long ride", minutes: 70, intensity: "easy" }],
  },
});

export const weekLayoutFixture = (status: WeekLayoutView["status"] = "open", held = false): WeekLayoutView =>
  weekLayoutView(weekLayout(held), { warnings: held ? [] : ["Strength is 120 min in the layout against 150 in the plan week (a convention with no source)."], unmatched: [] }, status, day);
