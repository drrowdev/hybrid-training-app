import { addDaysToYmd, daysBetweenYmd, mondayOfYmd } from "../dates";
import { headOf } from "./accepted-roadmap";
import type { RoadmapState } from "./coach-state";
import { eventName, isEventKind, TRI_DISTANCES, type EventKind, type TrainingEvent } from "./events";
import type { GarminHealth } from "./garmin-health";
import { usualSessionsOf, usualTrainingDays } from "./layout-lived";
import type { FusedSource } from "./load-fusion";
import { SUMMARY_WEEKS } from "./training-summary";
import type { Day } from "./plan-eval";
import type { SkeletonKind, SkeletonWeek } from "./progression-skeleton";
import { watchRulesFromIntake, runSourceFromIntake } from "./intake";
import type { SeasonPageModel, SeasonRaceView } from "./season-view";
import type { Tell } from "./tell";
import type { KeptLayout } from "./week-layout";
import {
  layoutOfWeek, matrixOf, plannedFor, recordEndsOf, SPORTS, sportShort, standingsOf, standoutsOf, lastDoneOf, TREND_WEEKS, trendsOf, usualTiles, verdictOf, weekFacts, weekStanding, weekTiles, weeksEndingAt,
  type DayTile, type MatrixRow, type PillState, type SportKey, type Standout, type TrendView, type UsualTile, type Verdict, type WeekFacts,
} from "./overview";

/**
 * The Coach view: what the coach holds of the athlete, drawn from what they did against the plan, with every date already said in their own format. The card on the Coach page and the four sections of the dialog are made from this;
 * nothing here is worked out again by a component. Pure: the page reads the record, the plan and the note, and this says what they come to.
 */

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
type DayLabel = (ymd: string) => string;

export const PHASE_NAME: Record<SkeletonKind, string> = { build: "Build", deload: "Deload", taper: "Taper", recovery: "Recovery", return: "Return" };

/** How many weeks of the record the season ribbon colours by what was done: older weeks are drawn as plan only. The weeks the coach's own summary of the record reaches back, which is as far as the app's own sessions are read. */
export const RECORD_WEEKS = SUMMARY_WEEKS;
/** The weeks the card's ribbon shows: some behind the week the athlete is in and the rest ahead of it. */
export const CARD_WEEKS_BEHIND = 4;
export const CARD_WEEKS_AHEAD = 7;
/** How many weeks the Next section shows, the week the athlete is in first. */
export const NEXT_WEEKS = 5;
/** An event this far away or nearer is said to stand out. */
export const EVENT_NEAR_DAYS = 84;

/* ─────────── the ribbon ─────────── */

export type RibbonWeekState = "on" | "short" | "unknown" | "past" | "current" | "ahead";
export type RibbonWeek = { weekStart: string; kind: SkeletonKind; /** 0 to 1, the plan's size that week against the largest shown. */ height: number; state: RibbonWeekState; head: string; body: string | null };
export type RibbonEvent = { key: string; name: string; dateLabel: string; /** Where the day falls along the ribbon, 0 to 1. */ at: number };
export type RibbonMonth = { at: number; label: string; year: string | null };
export type RibbonView = { weeks: RibbonWeek[]; events: RibbonEvent[]; months: RibbonMonth[]; /** Where today falls along the ribbon, 0 to 1. */ nowAt: number; current: number; kinds: SkeletonKind[] };

const monthName = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });
const monthOf = (ymd: string): string => monthName.format(Date.parse(`${ymd}T00:00:00Z`));

/** The months along a ribbon of `weeks` weeks from `from`: the first, and each that begins inside it, the year with the first and with every January. A month that begins within two weeks of the first one's label replaces it. */
export function monthsOf(from: string, weeks: number): RibbonMonth[] {
  const span = weeks * 7;
  const starts: { ymd: string; at: number }[] = [{ ymd: from, at: 0 }];
  const first = new Date(`${from}T00:00:00Z`);
  let year = first.getUTCFullYear();
  let month = first.getUTCMonth();
  for (;;) {
    month++;
    if (month > 11) { month = 0; year++; }
    const ymd = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
    const offset = daysBetweenYmd(from, ymd);
    if (offset >= span) break;
    starts.push({ ymd, at: offset / span });
  }
  if (starts.length > 1 && starts[1]!.at * span < 14) starts.shift();
  return starts.map((entry, index) => ({ at: entry.at, label: monthOf(entry.ymd), year: index === 0 || entry.ymd.slice(5, 7) === "01" ? entry.ymd.slice(0, 4) : null }));
}

const SHORT_LABEL: Record<SportKey, string> = { strength: "lifting", swim: "swimming", run: "running", hyrox: "HYROX", bike: "cycling" };
const listOf = (items: readonly string[]): string => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const sentence = (value: string): string => (value === "" ? value : `${value[0]!.toUpperCase()}${value.slice(1)}`);

function ribbonOf(input: {
  weeks: readonly SkeletonWeek[]; facts: ReadonlyMap<string, WeekFacts>; today: string; recordEnds: string | null; day: DayLabel; events: readonly { key: string; name: string; date: string }[]; purposeOf: (weekStart: string) => string;
}): RibbonView {
  const { weeks, today } = input;
  const currentWeek = mondayOfYmd(today);
  const largest = Math.max(1, ...weeks.map((week) => week.total));
  const out = weeks.map((week): RibbonWeek => {
    const facts = input.facts.get(week.weekStart);
    const height = Math.round((0.16 + (0.84 * week.total) / largest) * 1000) / 1000;
    if (week.weekStart === currentWeek) {
      const partial = input.recordEnds === null || input.recordEnds < today;
      return { weekStart: week.weekStart, kind: week.kind, height, state: "current", head: `${PHASE_NAME[week.kind]}, week of ${input.day(week.weekStart)} (this week)`, body: partial ? (input.recordEnds === null ? "Nothing from the record this week." : `The record ends ${input.day(input.recordEnds)}, so this week is partly unknown.`) : input.purposeOf(week.weekStart) || null };
    }
    if (week.weekStart > currentWeek) return { weekStart: week.weekStart, kind: week.kind, height, state: "ahead", head: `${PHASE_NAME[week.kind]}, week of ${input.day(week.weekStart)}`, body: input.purposeOf(week.weekStart) || null };
    if (!facts) return { weekStart: week.weekStart, kind: week.kind, height, state: "past", head: `Week of ${input.day(week.weekStart)}`, body: null };
    const standing = weekStanding(facts);
    if (standing === null) {
      return { weekStart: week.weekStart, kind: week.kind, height, state: "unknown", head: `Week of ${input.day(week.weekStart)}`, body: facts.coverage === "full" ? null : facts.coverage === "partial" ? `The record ends ${input.day(input.recordEnds!)}, partway through.` : "Not in the record." };
    }
    const short = SPORTS.filter((sport) => sportShort(facts.sports[sport]) === true).map((sport) => SHORT_LABEL[sport]);
    return { weekStart: week.weekStart, kind: week.kind, height, state: standing, head: `Week of ${input.day(week.weekStart)}`, body: standing === "on" ? "Sessions on plan." : `${sentence(listOf(short))} short of plan.` };
  });
  const from = weeks[0]!.weekStart;
  const span = weeks.length * 7;
  const clamp = (value: number): number => Math.min(1, Math.max(0, value));
  return {
    weeks: out,
    events: input.events.flatMap((event): RibbonEvent[] => {
      const offset = daysBetweenYmd(from, event.date);
      return offset < 0 || offset >= span ? [] : [{ key: event.key, name: event.name, dateLabel: input.day(event.date), at: Math.round((offset / span) * 1000) / 1000 }];
    }),
    months: monthsOf(from, weeks.length),
    nowAt: Math.round(clamp(daysBetweenYmd(from, today) / span) * 1000) / 1000,
    current: out.findIndex((week) => week.state === "current"),
    kinds: [...new Set(weeks.map((week) => week.kind))],
  };
}

/* ─────────── the whole ─────────── */

export type QuestionView = { id: string; text: string; /** What the athlete answered, when they have. */ answer: string | null };
export type NextWeek = { weekStart: string; label: string; kind: SkeletonKind; kindLabel: string; current: boolean; counts: Record<SportKey, number | null>; flag: string | null };
export type PhaseView = { id: string; title: string; kind: SkeletonKind; rangeLabel: string; purpose: string; current: boolean };
/** What an edit of an event keeps of the event it replaces, so that changing its date or priority loses nothing the athlete told. */
export type EventKeeps = Partial<Pick<Extract<Tell, { kind: "add-event" }>, "eventKind" | "distanceKm" | "expectedHours" | "target" | "triathlon" | "goal">> & { buildTo?: "minimum" | "recommended" };
export type EventCard = {
  id: string; name: string; date: string; dateLabel: string; month: string; dayOfMonth: number;
  /** Days to go, when the event is still to come. */
  away: number | null;
  priority: "A" | "B" | "C"; goal: boolean;
  lines: { label: string; value: string }[];
  keeps: EventKeeps;
};
export type MiniDay = { weekday: Day; letter: string; today: boolean; dots: { sport: SportKey | "class"; state: PillState }[] };

export type OverviewModel = {
  /** The athlete's own day. */
  today: string;
  /** "As of 3 Dec": the last day the record reaches, or that it holds nothing. */
  asOf: string;
  /** The Garmin line, when the sync has failed and nothing has been stored since an earlier day. */
  garmin: string | null;
  card: { lead: string | null; sub: string | null; ribbon: RibbonView; week: MiniDay[]; questions: number };
  now: {
    verdict: Verdict;
    week: DayTile[];
    matrix: { weeks: { weekStart: string; label: string; current: boolean }[]; rows: MatrixRow[] };
    trends: TrendView[];
    stands: Standout[];
    suggestion: { text: string; on: string } | null;
  };
  next: { weeks: NextWeek[]; questions: QuestionView[]; noteId: string | null };
  season: { ribbon: RibbonView; phases: PhaseView[]; events: EventCard[]; /** The races the season page holds, for the form that adds one. */ canEdit: boolean };
  you: { usual: UsualTile[] | null };
  /** The season page's own model, whose details the About you section shows and changes. */
  page: SeasonPageModel;
};

export type OverviewInput = {
  roadmap: RoadmapState;
  intake: Row;
  today: string;
  labels: { day: DayLabel; weekday: DayLabel };
  health: GarminHealth | null;
  garmin: string | null;
  /** The athlete's record: the sessions of the watch and the app together, and the rows they were made from. Null when it could not be read: nothing of it is then known. */
  record: { raw: Row; sessions: readonly FusedSource[] } | null;
  layouts: readonly KeptLayout[];
  /** The newest note: the day it is as of, its questions, and its suggestion. */
  note: { id: string; asOf: string; questions: { id: string; text: string }[]; suggestion: { text: string; dismissed: boolean } | null } | null;
  replies: readonly { noteId: string | null; questionId: string | null; text: string; answers?: readonly { questionId: string; text: string }[] }[];
  page: SeasonPageModel;
};

const eventKeeps = (entry: Row | undefined): EventKeeps => {
  if (!entry) return {};
  const kind = entry["kind"];
  const eventKind: EventKind | undefined = isEventKind(kind) ? kind : undefined;
  const positive = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined);
  const distance = TRI_DISTANCES.find((candidate) => candidate === entry["triDistance"]);
  const [swimM, bikeKm, runKm] = [positive(entry["swimM"]), positive(entry["bikeKm"]), positive(entry["runKm"])];
  const level = entry["buildTo"] === "minimum" || entry["buildTo"] === "recommended" ? entry["buildTo"] : undefined;
  return {
    ...(eventKind ? { eventKind } : {}),
    ...(entry["goal"] === true ? { goal: true as const } : {}),
    ...(positive(entry["distanceKm"]) !== undefined ? { distanceKm: positive(entry["distanceKm"])! } : {}),
    ...(positive(entry["expectedHours"]) !== undefined ? { expectedHours: positive(entry["expectedHours"])! } : {}),
    ...(typeof entry["target"] === "string" && entry["target"].trim() !== "" ? { target: entry["target"].trim() } : {}),
    ...(eventKind === "triathlon" && distance ? { triathlon: { distance, ...(swimM !== undefined ? { swimM } : {}), ...(bikeKm !== undefined ? { bikeKm } : {}), ...(runKm !== undefined ? { runKm } : {}) } } : {}),
    ...(level ? { buildTo: level } : {}),
  };
};

/** What the plan does around an event, from the weeks it holds: when its taper begins, or the kind of week it falls in. */
export function planNowOf(weeks: readonly Pick<SkeletonWeek, "weekStart" | "kind">[], date: string, day: DayLabel): string | null {
  const at = weeks.findIndex((week) => week.weekStart <= date && date <= addDaysToYmd(week.weekStart, 6));
  if (at < 0) return null;
  let first = at;
  while (first > 0 && weeks[first - 1]!.kind === "taper") first--;
  if (weeks[at]!.kind === "taper" || first < at) return `Taper from ${day(weeks[first]!.weekStart)}`;
  return `${PHASE_NAME[weeks[at]!.kind]} week`;
}

/** What the card leads with: when the kind of week the athlete is in next changes, or when the plan ends. Null when the weeks the plan holds do not include this one. */
export function leadOf(weeks: readonly Pick<SkeletonWeek, "weekStart" | "kind">[], today: string, day: DayLabel): string | null {
  const at = weeks.findIndex((week) => week.weekStart <= today && today <= addDaysToYmd(week.weekStart, 6));
  if (at < 0) return null;
  const change = weeks.slice(at + 1).find((week) => week.kind !== weeks[at]!.kind);
  if (change) return `${PHASE_NAME[change.kind]} starts ${day(change.weekStart)}`;
  return `${PHASE_NAME[weeks[at]!.kind]} until ${day(addDaysToYmd(weeks.at(-1)!.weekStart, 6))}`;
}

const timeText = (minutes: number): string => (minutes % 60 === 0 ? `${minutes / 60} h` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`);

export function overviewOf(input: OverviewInput): OverviewModel {
  const { today, labels, intake } = input;
  const day = labels.day;
  const head = headOf(input.roadmap.roadmap);
  const skeleton = head.skeleton.weeks;
  const currentWeek = mondayOfYmd(today);
  const sessions = input.record?.sessions ?? [];
  const raw = input.record?.raw ?? {};
  // A record with nothing in it is not one that reaches today: there is nothing to say the athlete did nothing from.
  const recordEnds = input.record && sessions.length > 0 ? recordEndsOf(input.health, today) : null;
  const usual = usualSessionsOf(sessions, currentWeek, { recordEnds });
  const plan = { skeleton, layouts: input.layouts, usual, currentWeek };
  const facts = weekFacts({ raw, sessions, weeks: weeksEndingAt(today, RECORD_WEEKS), today, recordEnds, plan });
  const trendWeeks = facts.slice(-TREND_WEEKS);
  const verdict = verdictOf(trendWeeks, day);
  const standing = standingsOf(trendWeeks);
  const events = [...head.facts.events].sort((a, b) => a.date.localeCompare(b.date));
  const upcoming = events.filter((event) => event.date >= today && !event.horizon);
  const nextEvent: TrainingEvent | undefined = upcoming.find((event) => event.priority !== "C") ?? upcoming[0];
  const eventAway = nextEvent ? daysBetweenYmd(today, nextEvent.date) : null;

  const standouts = standoutsOf({ weeks: trendWeeks, lastDone: lastDoneOf(sessions), day });
  if (nextEvent && eventAway !== null && eventAway <= EVENT_NEAR_DAYS) {
    standouts.push({ sport: null, head: `${eventName(nextEvent)} is ${eventAway === 0 ? "today" : eventAway === 1 ? "tomorrow" : `${eventAway} days away`}.`, detail: planNowOf(skeleton, nextEvent.date, day) });
  }
  const stands = standouts.slice(0, 4);

  const behind = SPORTS.filter((sport) => standing[sport] === "behind");
  const lead = leadOf(skeleton, today, day);
  const away = nextEvent && eventAway !== null ? `${eventName(nextEvent)} ${eventAway === 0 ? "is today" : eventAway === 1 ? "is tomorrow" : `in ${eventAway} days`}.` : null;
  const sub = [away, behind.length > 0 ? `Behind on ${listOf(behind.map((sport) => SHORT_LABEL[sport]))}.` : null].filter((part): part is string => part !== null).join(" ") || null;

  const classes = watchRulesFromIntake(intake).flatMap((rule) => rule.classes.filter((slot) => slot.ignored !== true).map((slot) => ({ name: slot.name, weekday: slot.weekday })));
  const layout = layoutOfWeek(input.layouts, currentWeek, currentWeek);
  const week = weekTiles({ weekStart: currentWeek, today, recordEnds, sessions, layout, weekdayLabel: labels.weekday, heldTag: runSourceFromIntake(intake) ?? null, classes });

  const purposeOf = (weekStart: string): string => input.page.blocks.find((block) => block.from <= skeleton.findIndex((entry) => entry.weekStart === weekStart) && skeleton.findIndex((entry) => entry.weekStart === weekStart) <= block.to)?.purpose ?? "";
  const factsByWeek = new Map(facts.map((entry) => [entry.weekStart, entry]));
  const ribbonEvents = events.map((event, index) => ({ key: `${event.date}:${index}`, name: eventName(event), date: event.date }));
  const nowIndex = skeleton.findIndex((entry) => entry.weekStart === currentWeek);
  const around = nowIndex >= 0 ? skeleton.slice(Math.max(0, nowIndex - CARD_WEEKS_BEHIND), Math.max(0, nowIndex - CARD_WEEKS_BEHIND) + CARD_WEEKS_BEHIND + CARD_WEEKS_AHEAD + 1) : skeleton.slice(0, CARD_WEEKS_BEHIND + CARD_WEEKS_AHEAD + 1);
  const cardEvents = nextEvent ? ribbonEvents.filter((event) => event.date === nextEvent.date) : [];
  const shown = (list: readonly SkeletonWeek[], among: typeof ribbonEvents) => ribbonOf({ weeks: list, facts: factsByWeek, today, recordEnds, day, events: among, purposeOf });

  const questions = (input.note?.questions ?? []).map((question): QuestionView => ({
    id: question.id, text: question.text,
    answer: input.replies.flatMap((reply) => reply.noteId !== input.note!.id ? [] : reply.questionId === question.id
      ? [reply.text] : reply.answers?.filter((answer) => answer.questionId === question.id).map((answer) => answer.text) ?? []).at(-1) ?? null,
  }));
  const open = questions.filter((question) => question.answer === null).length;

  const nextWeeks = skeleton.filter((entry) => entry.weekStart >= currentWeek).slice(0, NEXT_WEEKS).map((entry): NextWeek => {
    const flagged = events.filter((event) => entry.weekStart <= event.date && event.date <= addDaysToYmd(entry.weekStart, 6)).map((event) => `${eventName(event)} ${labels.weekday(event.date)}`);
    return {
      weekStart: entry.weekStart, label: day(entry.weekStart), kind: entry.kind, kindLabel: PHASE_NAME[entry.kind], current: entry.weekStart === currentWeek,
      counts: Object.fromEntries(SPORTS.map((sport) => [sport, plannedFor(sport, entry.weekStart, plan).sessions])) as Record<SportKey, number | null>,
      flag: flagged.length > 0 ? flagged.join(", ") : null,
    };
  });

  const intakeEvents = isRow(intake["goals"]) && Array.isArray(intake["goals"]["events"]) ? intake["goals"]["events"].filter(isRow) : [];
  const cards = input.page.races.map((race: SeasonRaceView): EventCard => {
    const entry = head.facts.events.find((event) => event.date === race.date);
    const lines: EventCard["lines"] = [];
    if (race.course) lines.push({ label: "Course", value: race.course });
    const keeps = eventKeeps(intakeEvents.find((row) => row["date"] === race.date));
    lines.push({ label: "Target", value: keeps.target ?? (entry?.minutesBasis === "stated" && entry.minutes ? `About ${timeText(Math.round(entry.minutes))}` : "Not told") });
    const planNow = planNowOf(skeleton, race.date, day);
    if (planNow) lines.push({ label: "Plan now", value: planNow });
    const gap = daysBetweenYmd(today, race.date);
    return {
      id: race.id, name: race.name, date: race.date, dateLabel: race.dateLabel, month: monthOf(race.date), dayOfMonth: Number(race.date.slice(8, 10)),
      away: gap >= 0 && !race.horizon ? gap : null, priority: race.priority, goal: race.goal, lines,
      keeps,
    };
  });

  const phases = input.page.blocks.filter((block) => block.to >= nowIndex).map((block): PhaseView => ({
    id: block.id, title: block.title, kind: skeleton[block.from]!.kind, rangeLabel: block.rangeLabel, purpose: block.purpose,
    current: nowIndex >= block.from && nowIndex <= block.to,
  }));

  const asOfDay = recordEnds === null ? null : recordEnds < today ? recordEnds : today;
  return {
    today,
    asOf: asOfDay === null ? "No record yet" : `As of ${day(asOfDay)}`,
    garmin: input.garmin,
    card: {
      lead, sub,
      ribbon: shown(around, cardEvents),
      week: week.map((entry): MiniDay => ({ weekday: entry.weekday, letter: entry.weekday[0]!, today: entry.today, dots: entry.pills.map((pill) => ({ sport: pill.sport, state: pill.state })) })),
      questions: open,
    },
    now: {
      verdict,
      week,
      matrix: { weeks: trendWeeks.map((entry) => ({ weekStart: entry.weekStart, label: day(entry.weekStart), current: entry.current })), rows: matrixOf(trendWeeks, day) },
      trends: trendsOf(trendWeeks, day),
      stands,
      suggestion: input.note?.suggestion && !input.note.suggestion.dismissed ? { text: input.note.suggestion.text, on: day(input.note.asOf) } : null,
    },
    next: { weeks: nextWeeks, questions, noteId: input.note?.id ?? null },
    season: { ribbon: shown(skeleton, ribbonEvents), phases, events: cards, canEdit: input.page.enabled },
    you: { usual: usualTiles(usualTrainingDays(sessions, currentWeek), classes) },
    page: input.page,
  };
}
