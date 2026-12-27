import type { Day, Intensity, Modality } from "@/lib/coach/plan-eval";
import { addDaysToYmd } from "@/lib/dates";
import { withDays } from "@/lib/coach/labels";
import { withoutLiftRamps, readableSlug } from "@/lib/coach/layout-detail";
import { LOG_WINDOW_DAYS } from "@/lib/coach/log-bounds";
import type { LastDoneMap } from "@/lib/coach/last-done";
import type { DoneBefore, DoneSession } from "@/lib/coach/done-before";
import { WEEK_GONE_BY } from "@/lib/coach/reply-text";
import type { SavedWatch, StoredSwimPlan } from "@/lib/coach/reply-store";
import type { SwimResultCandidate } from "@/lib/coach/swim-result-match";
import type { SwimProgressionFacts } from "@/lib/coach/swim-progression";
import type { EffortAsk } from "@/lib/coach/effort-ask";
import { SWIM_FIELD_OF, type SwimField } from "@/lib/coach/swim-questions";
import { poolLabel, type PlanMoved } from "@/lib/coach/swim-facts";
import { KIT_LABEL } from "@/lib/settings/swim-profile";
import type { Block } from "@/lib/coach/block";
import { formatSwimTime } from "@/lib/swim/time";
import type { SkeletonKind } from "@/lib/coach/progression-skeleton";
import type { KeptWhy } from "@/lib/coach/week-account";
import type { CoachPart, PartMovement } from "@/lib/coach/session-parts";
import { toldRunOn, type ToldRun } from "@/lib/coach/told-runs";
import type { WeekLayout } from "@/lib/coach/week-layout";
import { movementReviewView, type MovementReviewView } from "@/lib/coach/movement-review";
import type { LoggedSet, WorkoutLog } from "@/lib/coach/workout-log";
import type { EditedSet } from "@/lib/coach/workout-edit";

/**
 * What the coach page shows, and the pure functions that work it out from the weeks, phases and events the coach holds. Nothing here reads the database or the date: the page is given
 * what it shows, so every state of it can be rendered from fixtures.
 */

export const MODALITIES: readonly { key: Modality; label: string }[] = [
  { key: "strength", label: "Strength" },
  { key: "run", label: "Running" },
  { key: "hyrox", label: "HYROX" },
  { key: "swim", label: "Swimming" },
  { key: "mobility", label: "Classes" },
  { key: "bike", label: "Cycling" },
];

export const PHASE_LABEL: Record<SkeletonKind, string> = { build: "Build", deload: "Deload", taper: "Taper", recovery: "Recovery", return: "Return" };

const MODALITY_LABEL = Object.fromEntries(MODALITIES.map((m) => [m.key, m.label])) as Record<Modality, string>;
const MINUS = "\u2212";
const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

/** A calendar day (YYYY-MM-DD) as the label the athlete reads, in their own date format. */
export type DayLabel = (ymd: string) => string;

const dayMs = (ymd: string): number => {
  const [y = NaN, m = NaN, d = NaN] = ymd.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
const addDays = (ymd: string, days: number): string => new Date(dayMs(ymd) + days * DAY_MS).toISOString().slice(0, 10);
const round = (value: number): number => Math.round(value * 100) / 100;
const round3 = (value: number): number => Math.round(value * 1000) / 1000;

/* ─────────── last week ─────────── */

export type LastWeekInput = { modality: Modality; did: number; planned: number }[];
export type LastWeekRowView = { modality: Modality; label: string; did: number; planned: number; didPct: number; plannedPct: number };
export type LastWeekView = { rows: LastWeekRowView[]; did: number; planned: number };

/** What they did against what was planned, per modality, on one scale. Modalities with no minutes either way are left out; null when there is nothing to show. */
export function lastWeekView(input: LastWeekInput): LastWeekView | null {
  const rows = MODALITIES.flatMap(({ key }) => {
    const found = input.find((row) => row.modality === key);
    return found && (found.did > 0 || found.planned > 0) ? [found] : [];
  });
  if (rows.length === 0) return null;
  const scale = Math.max(1, ...rows.flatMap((row) => [row.did, row.planned]));
  return {
    rows: rows.map((row) => ({ ...row, label: MODALITY_LABEL[row.modality], didPct: round((row.did / scale) * 100), plannedPct: round((row.planned / scale) * 100) })),
    did: rows.reduce((sum, row) => sum + row.did, 0),
    planned: rows.reduce((sum, row) => sum + row.planned, 0),
  };
}

/* ─────────── the weeks ahead ─────────── */

export type AheadWeekInput = { weekStart: string; kind: SkeletonKind; total: number; was: number | null; minutes: Partial<Record<Modality, number>>; /** A week beyond the next block: only what kind of week it is is drawn of it, since it is set again from what they have done when it comes up. */ outline?: true };
export type DeltaView = { label: string; tone: "up" | "down" | "same" };
export type AheadWeekView = {
  key: string;
  kind: SkeletonKind;
  kindLabel: string;
  dateLabel: string;
  total: number;
  was: number | null;
  heightPct: number;
  wasPct: number | null;
  delta: DeltaView | null;
  segments: { modality: Modality; label: string; minutes: number; sharePct: number }[];
};
/** Weeks beyond the next block, as the kinds of week they come to, each as long as the weeks it holds: no minutes are drawn of them. */
export type OutlineBandView = { key: string; kind: SkeletonKind; kindLabel: string; weeks: number; fromLabel: string };
export type OutlineView = { bands: OutlineBandView[]; /** The kinds of week there are in it, in the order they come. */ kinds: { kind: SkeletonKind; label: string }[]; weeks: number; fromLabel: string; untilLabel: string };
/** The weeks of a change: the next block as bars, and what lies beyond it as an outline. */
export type AheadView = { weeks: AheadWeekView[]; legend: { modality: Modality; label: string }[]; outline: OutlineView | null };

export function trainingTime(minutes: number): string {
  const rounded = Math.round(minutes);
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return hours === 0 ? `${rest} min` : rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** The change from what the week was before, as it is written: +95, −40, ±0. */
export function deltaOf(total: number, was: number | null): DeltaView | null {
  if (was === null) return null;
  const diff = Math.round(total - was);
  if (diff === 0) return { label: "±0", tone: "same" };
  return diff > 0 ? { label: `+${diff}`, tone: "up" } : { label: `${MINUS}${Math.abs(diff)}`, tone: "down" };
}

/** The weeks of an outline as bands of the same kind of week, in order. */
function outlineOf(weeks: readonly AheadWeekInput[], day: DayLabel): OutlineView | null {
  if (weeks.length === 0) return null;
  const bands: OutlineBandView[] = [];
  for (const week of weeks) {
    const last = bands.at(-1);
    if (last && last.kind === week.kind) last.weeks += 1;
    else bands.push({ key: week.weekStart, kind: week.kind, kindLabel: PHASE_LABEL[week.kind], weeks: 1, fromLabel: day(week.weekStart) });
  }
  return { bands, kinds: [...new Set(bands.map((band) => band.kind))].map((kind) => ({ kind, label: PHASE_LABEL[kind] })), weeks: weeks.length, fromLabel: day(weeks[0]!.weekStart), untilLabel: day(addDays(weeks.at(-1)!.weekStart, 6)) };
}

/** The weeks as stacked bars on one scale, with the week before drawn as an outline, and the weeks marked as an outline as bands. Null when there are no weeks. */
export function aheadView(weeks: AheadWeekInput[], day: DayLabel): AheadView | null {
  if (weeks.length === 0) return null;
  const near = weeks.filter((week) => !week.outline);
  const scale = Math.max(1, ...near.flatMap((week) => (week.was === null ? [week.total] : [week.total, week.was])));
  const used = new Set<Modality>();
  const views = near.map((week): AheadWeekView => {
    const parts = MODALITIES.flatMap(({ key }) => ((week.minutes[key] ?? 0) > 0 ? [{ modality: key, minutes: week.minutes[key] ?? 0 }] : []));
    const sum = parts.reduce((total, part) => total + part.minutes, 0) || 1;
    parts.forEach((part) => used.add(part.modality));
    return {
      key: week.weekStart,
      kind: week.kind,
      kindLabel: PHASE_LABEL[week.kind],
      dateLabel: day(week.weekStart),
      total: week.total,
      was: week.was,
      heightPct: round((week.total / scale) * 100),
      wasPct: week.was === null ? null : round((week.was / scale) * 100),
      delta: deltaOf(week.total, week.was),
      segments: parts.map((part) => ({ ...part, label: MODALITY_LABEL[part.modality], sharePct: round((part.minutes / sum) * 100) })),
    };
  });
  return {
    weeks: views,
    legend: MODALITIES.filter(({ key }) => used.has(key)).map(({ key, label }) => ({ modality: key, label })),
    outline: outlineOf(weeks.filter((week) => week.outline), day),
  };
}

/** "Next four weeks", for however many weeks the note carries. */
export function aheadCaption(count: number): string {
  const words = ["", "Next week", "Next two weeks", "Next three weeks", "Next four weeks", "Next five weeks", "Next six weeks"];
  return words[count] || `Next ${count} weeks`;
}

/** What the bars of a change are: "Four weeks from 14 Dec", since a change can move weeks that are not the next ones. */
export function changeCaption(view: AheadView): string {
  const words = ["", "Week of", "Two weeks from", "Three weeks from", "Four weeks from", "Five weeks from", "Six weeks from"];
  return `${words[view.weeks.length] ?? `${view.weeks.length} weeks from`} ${view.weeks[0]!.dateLabel}`;
}

/** What an outline is: "Outline, 5 Jul to 12 Sep". */
export const outlineCaption = (outline: OutlineView): string => `Outline, ${outline.fromLabel} to ${outline.untilLabel}`;

/* ─────────── the season ─────────── */

export type SeasonInput = {
  weeks: { weekStart: string; total: number }[];
  phases: { role: SkeletonKind; from: string; until: string; objective: string }[];
  events: { name: string; date: string }[];
  /** The athlete's own day. */
  today: string;
};
export type SeasonBandView = {
  key: string;
  /** Null for weeks no phase holds: shown as a gap, not as a phase. */
  kind: SkeletonKind | null;
  kindLabel: string;
  weeks: number;
  fromLabel: string;
  untilLabel: string;
  objective: string;
  /** "Now" when today is inside the phase, "Next" when it is the first one after today. */
  lead: "Now" | "Next" | null;
};
export type SeasonEventView = { key: string; name: string; dateLabel: string; at: number; align: "start" | "center" | "end"; lane: number };
export type SeasonView = {
  totals: number[];
  bands: SeasonBandView[];
  events: SeasonEventView[];
  /** Where today falls along the season, 0 to 1. */
  nowAt: number;
  /** The band the info line starts on. */
  firstBand: number;
  legend: SkeletonKind[];
  weekCount: number;
};

const MAX_EVENT_ROWS = 3;
/** What an event label takes along the season: the width of the card's chart, a monospace character at the label's size, and the space kept between two labels. */
const CHART_PX = 308;
const LABEL_CHAR_PX = 6.3;
const LABEL_GAP_PX = 10;

/** Where a day falls along the weeks, as a number of weeks from the first one's start; null when it is outside them. */
function positionOf(weeks: SeasonInput["weeks"], ymd: string): number | null {
  const at = dayMs(ymd);
  for (let i = 0; i < weeks.length; i++) {
    const start = dayMs(weeks[i]!.weekStart);
    if (at >= start && at < start + WEEK_MS) return i + (at - start) / WEEK_MS;
  }
  return null;
}

/** The season as the page draws it: the weekly area, the phases as bands, the events along it, and where today is. Null when there are no weeks. */
export function seasonView(input: SeasonInput, day: DayLabel): SeasonView | null {
  const { weeks } = input;
  if (weeks.length === 0) return null;
  const phaseOf = weeks.map((week) => input.phases.findIndex((phase) => week.weekStart >= phase.from && week.weekStart <= phase.until));

  const bands: SeasonBandView[] = [];
  for (let i = 0; i < weeks.length; ) {
    let j = i;
    while (j + 1 < weeks.length && phaseOf[j + 1] === phaseOf[i]) j++;
    const phase = phaseOf[i]! >= 0 ? input.phases[phaseOf[i]!]! : null;
    const from = weeks[i]!.weekStart;
    const until = addDays(weeks[j]!.weekStart, 6);
    bands.push({
      key: `${from}:${phase?.role ?? "gap"}`,
      kind: phase?.role ?? null,
      kindLabel: phase ? PHASE_LABEL[phase.role] : "",
      weeks: j - i + 1,
      fromLabel: day(from),
      untilLabel: day(until),
      objective: withDays(phase?.objective ?? "", day),
      lead: input.today >= from && input.today <= until ? "Now" : null,
    });
    i = j + 1;
  }
  const current = bands.findIndex((band) => band.lead === "Now");
  const firstBand = current >= 0 ? current : Math.max(0, bands.findIndex((band) => band.kind !== null));
  if (current < 0 && input.today < weeks[0]!.weekStart && bands[firstBand]) bands[firstBand] = { ...bands[firstBand]!, lead: "Next" };

  const placed = input.events.flatMap((event) => {
    const where = positionOf(weeks, event.date);
    return where === null ? [] : [{ event, at: round3(where / weeks.length), dateLabel: day(event.date) }];
  }).sort((a, b) => a.at - b.at);
  // A label goes on the first row where the one before it has ended, so labels never sit on top of each other; when every row is taken it goes where the overlap is least.
  const rows: number[] = [];
  const events = placed.map(({ event, at, dateLabel }, i): SeasonEventView => {
    const align = i === 0 && at < 0.15 ? "start" : i === placed.length - 1 && at > 0.85 ? "end" : "center";
    const width = (Math.max(event.name.length, dateLabel.length) * LABEL_CHAR_PX + LABEL_GAP_PX) / CHART_PX;
    const left = align === "start" ? Math.max(0, at - 0.04) : align === "end" ? 1 - width : at - width / 2;
    let lane = rows.findIndex((end) => end <= left);
    if (lane < 0) lane = rows.length < MAX_EVENT_ROWS ? rows.length : rows.indexOf(Math.min(...rows));
    rows[lane] = left + width;
    return { key: `${event.date}:${event.name}`, name: event.name, dateLabel, at, lane, align };
  });

  const todayAt = positionOf(weeks, input.today);
  const nowAt = todayAt !== null ? round3(todayAt / weeks.length) : input.today < weeks[0]!.weekStart ? 0 : 1;
  const kinds = bands.flatMap((band) => (band.kind ? [band.kind] : []));
  return {
    totals: weeks.map((week) => week.total),
    bands,
    events,
    nowAt,
    firstBand,
    legend: (Object.keys(PHASE_LABEL) as SkeletonKind[]).filter((kind) => kinds.includes(kind)),
    weekCount: weeks.length,
  };
}

/* ─────────── the thread ─────────── */

export type NoteView = {
  /** "Week of 16 Nov". */
  eyebrow: string;
  /** The coach changed the plan in this note. */
  planUpdated: boolean;
  paragraphs: string[];
  last: LastWeekView | null;
  ahead: AheadView | null;
  questions: { id: string; text: string; answered: boolean }[];
  suggestion: { text: string; dismissed: boolean; unapplied?: true } | null;
  /** Figures the note states that are not in what the coach was given. */
  unmatched: string[];
};

export type PreviewView = {
  review?: {
    lead?: string;
    reason?: string;
    checkpoint?: string;
    analysis?: { label: string; text: string }[];
    findings?: { label: string; text: string }[];
    content?: { label: string; text: string }[];
    period?: string;
    weekly?: Record<string, { label: string; before: number; after: number; amount: string }[]>;
    changes: { label: string; amount: string; before?: number; after?: number }[];
  };
  differences?: { label: string; lines: string[] }[];
  phaseChanges?: { label: string; objective: string; targets: string[] }[];
  activity?: { details: { label: string; value: string }[]; splits: { label: string; time: string }[] };
  title: string;
  /** ok: understood; ask: what the coach still needs to know; warn: not taken, or worth looking at before applying. */
  lines: { tone: "ok" | "ask" | "warn"; text: string; material?: true }[];
  /** Why the change cannot be applied, when it cannot. */
  blocked: string | null;
  ahead: AheadView | null;
  build?: { weeklyHours: number | null; weeks?: number };
  phases?: { label: string; objective: string }[];
  /** One figure worth stating, as a label and its value: "Week of 7 Dec", "445 → 295 min". */
  fact: { label: string; value: string } | null;
  status: "open" | "applied" | "undone" | "dismissed" | "stale";
  retry?: true;
  reviewAgain?: true;
  /** An applied change that can be put back. */
  undoable?: true;
};

/* ─────────── the week laid out ─────────── */

/** What a movement of a session shows: its dose, its load and rest when the coach gave them, and what the athlete's record shows they last did of it. */
export type MovementRowView = {
  kind: "movement";
  name: string;
  /** "3 × 8", "3 × 30 s", "2 × 40 m"; in a circuit, "10 reps", "30 s" or "40 m". */
  dose: string;
  /** "35 kg" or "RIR 2"; none for bodyweight work. */
  load: string | null;
  /** "2 min", "90 s". */
  rest: string | null;
  role: "warmup" | "main" | "accessory" | "tendon";
  note: string | null;
  /** "3 × 8 at 32.5 kg, 23 Nov". */
  last: string | null;
};
export type CircuitRowView = { kind: "circuit"; name: string; rounds: number; rows: MovementRowView[] };
export type CardioRowView = { kind: "cardio"; name: string; intensity: string; intervals: { label: string; effort: string; length: string }[]; repeats: number; note: string | null };
export type PartRowView = MovementRowView | CircuitRowView | CardioRowView;
/** What a session is, as it is drawn: its exercises, or the lines of what to do; none for a session someone else sets. */
export type SessionDetailView = { kind: "parts"; rows: PartRowView[] } | { kind: "steps"; lines: string[] } | null;

/** The name of a movement to read, from its slug, when the catalog has one. */
export type MovementName = (slug: string) => string | undefined;

/** `told` is what the athlete said of a run that someone else sets, on the day of it. `setBy` is the swimming plan, for a swim it sets. */
export type LayoutSessionView = { modality: Modality; label: string; title: string; minutes: number | null; intensity: Intensity; held: boolean; setBy: "swim_plan" | null; note: string | null; told: string | null; detail: SessionDetailView };
export type LayoutDayView = {
  day: Day; /** The day's date, as the server holds it. */ date: string; dateLabel: string; sessions: LayoutSessionView[];
  /** What the athlete had done on the day, for a day that was gone when the layout was made: none when nothing is logged. Null for a day the layout covers. */
  done: DoneSessionView[] | null;
};
/** A session the athlete had done on a day gone by when the layout was made, with what the record holds of it when it holds any. */
export type DoneSessionView = { modality: Modality; label: string; minutes: number; detail: SessionDetailView };
/** What accepting a week asks first: a program it would replace, and the sessions already planned on the days it adds to, with the schedule they were read from. */
export type WeekReviewView = { replaces: string | null; replacesBlockId: string | null; overlaps: { date: string; title: string }[]; revision: string };
/** What accepting a week did to the plan: the sessions added to it, none when the page was not told which, and what of the week is not in it, by kind. */
export type WeekWrittenView = { added: { date: string; title: string }[] | null; notAdded: { modality: Modality; count: number }[] };
/** What the card says of the event the week is before or has in it: "HYROX Mens Doubles Open is this week, Sun 20 Dec" or "HYROX Mens Doubles Open is in 12 days, Sun 20 Dec". */
export type WeekWhyView = {
  event: string | null;
};

/** How far an event is, in words: "today", "tomorrow", "in 12 days" or, from a month, "in 5 weeks". */
function awayText(days: number): string {
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  return days < 28 ? `in ${days} days` : `in ${Math.round(days / 7)} weeks`;
}

/** The kind of week as the card says it: what the week is before or has in it. `today`, when known, says how far the event is. */
export function weekWhyOf(why: KeptWhy, day: DayLabel, today?: string): WeekWhyView {
  if (why.event === null) return { event: null };
  const on = `${weekdayOf(why.event.date)} ${day(why.event.date)}`;
  const name = why.event.name ?? "Event";
  if (why.event.inWeek) return { event: `${name} is this week, ${on}` };
  if (today !== undefined && why.event.date >= today) return { event: `${name} is ${awayText(Math.round((dayMs(why.event.date) - dayMs(today)) / DAY_MS))}, ${on}` };
  return { event: `${name}, ${on}` };
}

export type WeekLayoutView = {
  movementReview?: MovementReviewView[];
  /** "Week of 25 Jan". */
  title: string;
  /** The event the week is before or has in it. Absent for a week kept before it was recorded. */
  why?: WeekWhyView;
  days: LayoutDayView[];
  /** Some session of the week says what it is. */
  hasDetail: boolean;
  reasons: string[];
  /** What the conventions said of the layout, each with a note that it has no source. */
  warnings: string[];
  /** Figures the reasons state that are not in what the coach was given. */
  unmatched: string[];
  status: "open" | "accepted" | "dismissed";
  /** The block the week is one of, when it is. */
  block?: BlockView;
  /** Set while the athlete is asked to confirm before the week is added to their plan. */
  review?: WeekReviewView;
  /** Set once the week was added to their plan. */
  written?: WeekWrittenView;
  /** The accepted week can be taken back out of their plan: some session that acceptance wrote has not been touched. */
  undoable?: true;
  /** The swimming plan the week's swims are the plan's of, open to look at while it is to be accepted with the week and as accepted after: the weeks of swims and how they are made, which the athlete can open. */
  swim?: SwimPlanView;
};

/** The block a week is one of, as the card draws it: its weeks by kind, what the coach said rises across them, and the lifts of its strength sessions. */
export type BlockView = {
  /** "Block of 4 weeks from 25 Jan". */
  title: string;
  /** Which of the block's weeks this one is: "Week 2 of 4". */
  position: string | null;
  weeks: { label: string; current: boolean }[];
  levers: { label: string; text: string }[];
  /** The block's main lifts, by name, none when the block has none. */
  lifts: string | null;
};

const KIND_LABEL: Record<Block["weeks"][number]["kind"], string> = { build: "Build", deload: "Lighter", taper: "Taper", recovery: "Recovery", return: "Return" };

/** A block as the card draws it for the week of `weekStart`. */
export function blockView(block: Block, weekStart: string, day: DayLabel, name?: MovementName): BlockView {
  const at = block.weeks.findIndex((week) => week.weekStart === weekStart);
  return {
    title: `Block of ${block.weeks.length} weeks from ${day(block.weeks[0]!.weekStart)}`,
    position: at < 0 ? null : `Week ${at + 1} of ${block.weeks.length}`,
    weeks: block.weeks.map((week, index) => ({ label: KIND_LABEL[week.kind], current: index === at })),
    levers: block.levers.map((entry) => ({ label: MODALITY_LABEL[entry.modality], text: entry.lever })),
    lifts: block.lifts.length > 0 ? block.lifts.map((slug) => name?.(slug) ?? readableSlug(slug)).join(", ") : null,
  };
}

const WEEK_DAYS: readonly Day[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** A length of time as it is read: "45 s", "90 s", "2 min", "2 min 30 s". */
export function durationText(seconds: number): string {
  const whole = Math.round(seconds);
  if (whole % 60 === 0) return `${whole / 60} min`;
  return whole < 120 ? `${whole} s` : `${Math.floor(whole / 60)} min ${whole % 60} s`;
}
/** A distance as it is read: "400 m", "1.5 km". */
export const distanceText = (metres: number): string => (metres >= 1000 && metres % 100 === 0 ? `${metres / 1000} km` : `${metres} m`);
const countText = (value: number | string | undefined): string => String(value ?? "").trim().replace(/\s*[-–]\s*/, "–");
const kgText = (kg: number): string => String(Math.round(kg * 100) / 100);

/** A load as it is read: kilograms or RIR; nothing for bodyweight, and nothing for words that are neither. */
function loadText(load: string | undefined): string | null {
  const text = load?.trim() ?? "";
  const rir = /^RIR\s+(\d+(?:[.,]\d+)?(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?)$/i.exec(text);
  if (rir) return `RIR ${rir[1]!.replace(/,/g, ".").replace(/\s*[-–]\s*/, "–")}`;
  const kg = /^(\d+(?:[.,]\d+)?)\s*kg$/i.exec(text);
  return kg ? `${kg[1]!.replace(",", ".")} kg` : null;
}

const INTENSITY_LABEL: Record<string, string> = { z2: "Zone 2", threshold: "Threshold", vo2: "VO2", alactic: "Alactic" };

/** What the page draws of a session's exercises: display-ready rows, with the names of the movements and what the athlete last did of each. */
export function partRowsOf(parts: readonly CoachPart[], context: { name?: MovementName; lastDone?: LastDoneMap; day: DayLabel }): PartRowView[] {
  const nameOf = (slug: string): string => context.name?.(slug) ?? readableSlug(slug);
  const lastOf = (slug: string): string | null => {
    const done = context.lastDone !== undefined && Object.prototype.hasOwnProperty.call(context.lastDone, slug) ? context.lastDone[slug] : undefined;
    if (!done) return null;
    const did = done.reps !== undefined ? `${done.sets} × ${done.reps}` : `${done.sets} ${done.sets === 1 ? "set" : "sets"}`;
    return `${did} at ${kgText(done.topKg)} kg, ${context.day(done.on)}`;
  };
  const row = (part: PartMovement, circuit: boolean): MovementRowView => {
    const amount = part.seconds ? durationText(part.seconds) : part.metres ? distanceText(part.metres) : circuit ? `${countText(part.reps)} ${countText(part.reps) === "1" ? "rep" : "reps"}` : countText(part.reps);
    // What they last did of a movement is what they did at the weight of its working sets, so a warm-up set of it does not carry that.
    return {
      kind: "movement", name: nameOf(part.slug), dose: circuit ? amount : `${countText(part.sets)} × ${amount}`, load: loadText(part.load),
      rest: part.restSeconds ? durationText(part.restSeconds) : null, role: part.role ?? "accessory", note: part.notes?.trim() || null, last: part.role === "warmup" ? null : lastOf(part.slug),
    };
  };
  return withoutLiftRamps(parts).map((part): PartRowView => {
    if (part.kind === "movement") return row(part, false);
    if (part.kind === "circuit") return { kind: "circuit", name: part.name, rounds: part.rounds, rows: part.movements.map((station) => row(station, true)) };
    return {
      kind: "cardio", name: nameOf(part.slug), intensity: INTENSITY_LABEL[part.intensity] ?? part.intensity, repeats: part.repeats ?? 1, note: part.notes?.trim() || null,
      intervals: part.intervals.map((interval) => ({ label: interval.label, effort: interval.effort, length: interval.seconds ? durationText(interval.seconds) : distanceText(interval.metres ?? 0) })),
    };
  });
}

/** A set of a session's exercises under one heading. */
export type PartSectionView = { label: string | null; rows: PartRowView[] };

/**
 * A session's exercises as the app shows a workout elsewhere: warm-up, main lifts and accessories, each under its heading and in the order the coach wrote them. The headings are for a session that has more than one of them: a session
 * of one kind is its exercises in the coach's order and no headings. A station circuit or a cardio part has no role, so it stays with the exercise before it (or, at the start, the one after it): a row-erg warm-up opens the warm-up.
 */
export function sectionsOf(rows: readonly PartRowView[]): PartSectionView[] {
  const groups: Record<"warmup" | "main" | "accessories", PartRowView[]> = { warmup: [], main: [], accessories: [] };
  const present = new Set<keyof typeof groups>();
  let current: keyof typeof groups | null = null;
  const pending: PartRowView[] = [];
  for (const row of rows) {
    if (row.kind === "movement") {
      current = row.role === "warmup" ? "warmup" : row.role === "main" ? "main" : "accessories";
      present.add(current);
      groups[current].push(...pending.splice(0), row);
    } else if (current) groups[current].push(row);
    else pending.push(row);
  }
  if (present.size < 2) return rows.length > 0 ? [{ label: null, rows: [...rows] }] : [];
  return ([["Warm-up", groups.warmup], ["Main lifts", groups.main], ["Accessories", groups.accessories]] as const)
    .filter(([, list]) => list.length > 0).map(([label, list]) => ({ label, rows: [...list] }));
}

/** A pace as it is read: "6:12", from the seconds a kilometre or a hundred metres took. */
const paceText = (seconds: number): string => `${Math.floor(Math.round(seconds) / 60)}:${String(Math.round(seconds) % 60).padStart(2, "0")}`;

/** What the record holds of a session the athlete did, as the lines the card shows when it is opened: each exercise with its sets, or the distance, pace and heart rate of a run, a ride or a swim. */
function doneLinesOf(session: DoneSession, name?: MovementName): string[] {
  const detail = session.detail;
  if (!detail) return [];
  const lines = (detail.exercises ?? []).map((exercise) => {
    const sets = exercise.sets.map((set) => {
      const dose = set.reps ?? (set.metres !== undefined ? distanceText(set.metres) : set.seconds !== undefined ? durationText(set.seconds) : null);
      const amount = dose === null ? `${set.n ?? 1} ${(set.n ?? 1) === 1 ? "set" : "sets"}` : `${set.n ?? 1} × ${dose}`;
      return `${amount}${set.kg !== undefined ? ` at ${kgText(set.kg)} kg` : ""}`;
    });
    return `${name?.(exercise.slug) ?? readableSlug(exercise.slug)}: ${sets.join(", ")}`;
  });
  const cardio = detail.cardio;
  if (cardio) {
    const swim = session.modality === "swim";
    const metres = cardio.distanceM;
    const distance = metres === undefined ? null : swim || metres < 1000 ? `${metres} m` : `${Math.round(metres / 100) / 10} km`;
    const paced = metres !== undefined && cardio.seconds !== undefined && (swim || session.modality === "run") ? `${paceText(cardio.seconds / (swim ? metres / 100 : metres / 1000))} ${swim ? "/100 m" : "/km"}` : null;
    if (distance) lines.push(paced ? `${distance} at ${paced}` : distance);
    if (cardio.avgHr !== undefined) lines.push(`Average heart rate ${cardio.avgHr} bpm`);
  }
  return lines;
}

function doneViewOf(session: DoneSession, name?: MovementName): DoneSessionView {
  const lines = doneLinesOf(session, name);
  return { modality: session.modality, label: MODALITY_LABEL[session.modality], minutes: session.minutes, detail: lines.length > 0 ? { kind: "steps", lines } : null };
}

/** The coach's layout of a week as the card draws it: the seven days in order with their sessions and what each is, the reasons the coach gave (the layout keeps three at most, and all of them are shown), and what the conventions said. `today` is the athlete's own day, which says how far an event is. */
export function weekLayoutView(
  layout: WeekLayout, extra: { warnings: readonly string[]; unmatched: readonly string[]; lastDone?: LastDoneMap; toldRuns?: readonly ToldRun[]; done?: DoneBefore; block?: Block; undoable?: boolean; swim?: SwimPlanView; why?: KeptWhy; today?: string; written?: WeekWrittenView }, status: WeekLayoutView["status"], day: DayLabel, name?: MovementName,
): WeekLayoutView {
  const context = { ...(name ? { name } : {}), ...(extra.lastDone ? { lastDone: extra.lastDone } : {}), day };
  const days = WEEK_DAYS.map((entry, index): LayoutDayView => {
    const date = addDays(layout.weekStart, index);
    return {
      day: entry,
      date,
      dateLabel: day(date),
      done: extra.done && date < extra.done.from
        ? (extra.done.days.find((one) => one.date === date)?.sessions ?? []).map((session) => doneViewOf(session, name))
        : null,
      sessions: layout.days[entry].map((session) => ({
        modality: session.modality, label: MODALITY_LABEL[session.modality], title: withDays(session.title, day), minutes: session.swimTimeUnknown ? null : session.minutes, intensity: session.intensity, held: session.held === true, setBy: session.setBy ?? null, note: session.note ? withDays(session.note, day) : null,
        told: session.held === true && session.modality === "run" ? toldRunOn(extra.toldRuns ?? [], date) : null,
        detail: session.parts && session.parts.length > 0 ? { kind: "parts" as const, rows: partRowsOf(session.parts, context) } : session.steps && session.steps.length > 0 ? { kind: "steps" as const, lines: [...session.steps] } : null,
      })),
    };
  });
  return {
    title: `Week of ${day(layout.weekStart)}`,
    ...(status === "open" && layout.movementReview && { movementReview: movementReviewView(layout, name) }),
    ...(extra.why ? { why: weekWhyOf(extra.why, day, extra.today) } : {}),
    days,
    hasDetail: days.some((entry) => entry.sessions.some((session) => session.detail !== null) || (entry.done ?? []).some((session) => session.detail !== null)),
    reasons: layout.reasons.map((text) => withDays(text, day)),
    warnings: extra.warnings.map((text) => withDays(text, day)),
    unmatched: [...extra.unmatched],
    status,
    ...(extra.block ? { block: blockView(extra.block, layout.weekStart, day, name) } : {}),
    ...(extra.written && status === "accepted" ? { written: extra.written } : {}),
    ...(extra.undoable && status === "accepted" ? { undoable: true as const } : {}),
    ...(extra.swim ? { swim: extra.swim } : {}),
  };
}

/** The sessions of a layout that say what they are, and the sessions the athlete did that the record says what was in, each by its day and place in the day: what the card can open. */
export function detailKeysOf(week: WeekLayoutView): string[] {
  return week.days.flatMap((entry) => [
    ...(entry.done ?? []).flatMap((session, index) => (session.detail ? [`${entry.day}-done-${index}`] : [])),
    ...entry.sessions.flatMap((session, index) => (session.detail ? [`${entry.day}-${index}`] : [])),
  ]);
}
/** One session opened, or closed when it was open. */
export function toggleKey(open: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(open);
  if (!next.delete(key)) next.add(key);
  return next;
}
/** Every session opened, or all closed when they were all open. */
export const toggleAll = (open: ReadonlySet<string>, keys: readonly string[]): Set<string> => (keys.length > 0 && keys.every((key) => open.has(key)) ? new Set() : new Set(keys));

/* ─────────── a workout the athlete told the coach ─────────── */

export type LogExerciseRowView = { kind: "exercise"; name: string; sets: string; rpe: string | null };
export type LogCardioRowView = { kind: "cardio"; name: string; text: string };
export type WorkoutLogView = {
  title: string;
  /** "Today", or the day as the athlete reads it. */
  dateLabel: string;
  rows: (LogExerciseRowView | LogCardioRowView)[];
  /** What they said of what is not a movement of the library, each with its figures. */
  notInLibrary: string[];
  /** What is a movement of the library and has no sets, reps or minutes. */
  incomplete: string[];
  warnings: string[];
  /** The watch activity the saved workout was taken to be: "strength 17:32, 58 min". */
  watch: string | null;
  status: "open" | "saved" | "removed" | "dismissed";
  /** A saved workout that can be removed again. */
  undoable?: true;
  /** What the card's fields start from when the athlete changes a workout that is still open. */
  edit?: EditableLog;
};

/** An open workout as the card's fields take it: each exercise and cardio entry in the order of the stored workout, under the name the app gives it, and the days the workout can be moved to. */
export type EditableLog = {
  date: string;
  earliest: string;
  latest: string;
  exercises: { name: string; sets: EditedSet[] }[];
  cardio: { name: string; minutes: number; km: number | null }[];
};

const doseText = (set: LoggedSet): string => (set.reps !== null ? String(set.reps) : set.seconds !== null ? durationText(set.seconds) : set.metres !== null ? distanceText(set.metres) : "");
const setLoadText = (set: LoggedSet): string | null => (set.kg !== null ? `${kgText(set.kg)} kg` : null);

/** The sets of an exercise as a line: "3 × 5 · 100 kg" for equal sets, "2 × 5, 4 · 100 kg" for sets of one load that differ, and each load with its sets when the loads differ. */
export function setsText(sets: readonly LoggedSet[]): string {
  const runs: { count: number; dose: string; load: string | null }[] = [];
  for (const set of sets) {
    const dose = doseText(set);
    const load = setLoadText(set);
    const last = runs.at(-1);
    if (last && last.dose === dose && last.load === load) last.count++;
    else runs.push({ count: 1, dose, load });
  }
  const times = (run: { count: number; dose: string }): string => (run.count > 1 ? `${run.count} \u00d7 ${run.dose}` : run.dose);
  const loads = new Set(runs.map((run) => run.load));
  if (loads.size <= 1) {
    const [load] = [...loads];
    return `${runs.map(times).join(", ")}${load ? ` \u00b7 ${load}` : ""}`;
  }
  return runs.map((run) => `${times(run)}${run.load ? ` \u00b7 ${run.load}` : ""}`).join(", ");
}

/** The effort they gave of an exercise: "RPE 8", or the range when the sets differ; none when they gave none. */
export function rpeText(sets: readonly LoggedSet[]): string | null {
  const given = sets.flatMap((set) => (set.rpe === null ? [] : [set.rpe]));
  if (given.length === 0) return null;
  const [low, high] = [Math.min(...given), Math.max(...given)];
  return low === high ? `RPE ${low}` : `RPE ${low}\u2013${high}`;
}

const WATCH_KIND: Record<string, string> = { strength: "strength", run: "run", bike: "ride", row: "row" };
const SWIM_NAME = "Swim";
const minutesText = (minutes: number): string => String(Math.round(minutes * 10) / 10);

/**
 * A workout the athlete told the coach as the card draws it: what each exercise is called in the app, its sets, the cardio, what is not saved, and what the checks said. `time` is the athlete's own clock for the watch activity's start.
 */
export function workoutLogView(
  log: WorkoutLog, extra: { unmatched: readonly string[]; incomplete: readonly string[]; warnings: readonly string[] }, status: WorkoutLogView["status"],
  context: { today: string; day: DayLabel; name?: MovementName; time?: (iso: string) => string; watch?: SavedWatch | null; undoable?: boolean },
): WorkoutLogView {
  const nameOf = (slug: string): string => context.name?.(slug) ?? readableSlug(slug);
  const watch = context.watch ?? null;
  return {
    title: log.title,
    dateLabel: log.date === context.today ? "Today" : context.day(log.date),
    rows: [
      ...log.exercises.map((exercise): LogExerciseRowView => ({ kind: "exercise", name: nameOf(exercise.slug), sets: setsText(exercise.sets), rpe: rpeText(exercise.sets) })),
      ...log.cardio.map((entry): LogCardioRowView => ({ kind: "cardio", name: entry.slug === null ? SWIM_NAME : nameOf(entry.slug), text: [`${minutesText(entry.minutes)} min`, ...(entry.km !== null ? [`${entry.km} km`] : [])].join(" \u00b7 ") })),
    ],
    notInLibrary: [...extra.unmatched],
    incomplete: [...extra.incomplete],
    warnings: [...extra.warnings],
    watch: watch ? `${WATCH_KIND[watch.modality] ?? watch.modality} ${context.time?.(watch.startedAt) ?? watch.startedAt.slice(11, 16)}, ${watch.minutes} min` : null,
    status,
    ...(context.undoable && status === "saved" ? { undoable: true as const } : {}),
    ...(status === "open" ? { edit: {
      date: log.date, earliest: addDaysToYmd(context.today, -LOG_WINDOW_DAYS), latest: context.today,
      exercises: log.exercises.map((exercise) => ({ name: nameOf(exercise.slug), sets: exercise.sets.map((set): EditedSet => ({ reps: set.reps, kg: set.kg, seconds: set.seconds, metres: set.metres, rpe: set.rpe })) })),
      cardio: log.cardio.map((entry) => ({ name: entry.slug === null ? SWIM_NAME : nameOf(entry.slug), minutes: entry.minutes, km: entry.km })),
    } } : {}),
  };
}

export type ThreadItem =
  | { kind: "divider"; id: string; label: string; tone?: "accent" }
  | { kind: "earlier"; id: string; eyebrow: string; answered: number; text: string }
  | { kind: "note"; id: string; note: NoteView; reveal: boolean; unread: boolean }
  | { kind: "athlete"; id: string; text: string; quote: string | null; day?: string }
  | { kind: "typing"; id: string }
  | { kind: "preview"; id: string; preview: PreviewView }
  | { kind: "week"; id: string; week: WeekLayoutView }
  | { kind: "swim"; id: string; swim: SwimPlanView }
  | { kind: "swim-ask"; id: string; ask: SwimAskView }
  | { kind: "swim-offer"; id: string; offer: SwimOfferView }
  | { kind: "swim-result"; id: string; result: SwimResultView }
  | { kind: "swim-progression"; id: string; progression: SwimProgressionView }
  | { kind: "effort"; id: string; effort: EffortView }
  | { kind: "log"; id: string; log: WorkoutLogView }
  | { kind: "notice"; id: string; tone: "plain" | "warn"; text: string; sections?: { label: string; text: string }[]; retryJob?: "note" | "week" | "review"; /** The coach's own words in answer to the athlete: shown with the coach beside them. */ coach?: true }
  | { kind: "off"; id: string };

/* ─────────── the swimming plan the coach proposes ─────────── */

/** One fact the swimming plan rests on, as the card says it: what it is, and what it rests on (`from` is the athlete's own words when they said it). */
export type SwimFactView = { label: string; value: string; basis: "stated" | "record" | "profile"; from: string | null };
export type SwimDayView = { date: string; dateLabel: string; title: string; total: string; lines: string[]; /** About how long the swim takes, where the coach put a time to it. */ about: string | null };
export type SwimWeekView = { startLabel: string; swims: SwimDayView[] };
/** The coach's swimming plan as the card draws it: what it is in a line, what it rests on, the module's own preview of its weeks, and what it is said to meet. */
export type SwimPlanView = {
  /** Recurring days or the total swim count for a variable schedule. */
  summary: string;
  facts: SwimFactView[];
  weeks: SwimWeekView[];
  /** What the athlete has planned on the days the plan swims on: the card says so, and accepting means both. */
  sameDay: { dateLabel: string; title: string }[];
  /** Said when accepting the plan replaces the athlete's swimming plan: one that is over and was never finished, or one that is running and was written for another pool. */
  replaces: string | null;
  reasons: string[];
  /** Where the plan differs from what the athlete said or the season holds, each a line with its figures; the plan is not refused for them. */
  notes: string[];
  unmatched: string[];
  status: "open" | "accepted" | "dismissed";
  /** The accepted plan can be taken back out of the athlete's calendar: it is active and none of its swims has been started. */
  undoable?: true;
};
/** What the coach asked the athlete instead of proposing a plan: the questions about how they swim are answered in one form, and any other is answered in their own words. */
export type SwimAskView = { questions: { id: string; text: string; field?: SwimField }[]; status: "open" };
/** The offer to write the swims again, when what the athlete holds true of their swimming now is not what their running swim plan was written for: `was` is what it is written for and `now` what they hold, each as it is said ("a 50 m pool", "fins and a pull buoy"). */
export type SwimOfferView = { was: string; now: string };
/** The id of the offer in the thread: it is made by the page and is no proposal that was kept. */
export const SWIM_OFFER_ID = "swim-offer";

const wordsOf = (items: readonly string[]): string => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)!}`);

/** What a running swim plan is written for against what they hold now, in the words the card says it in. */
export function swimOfferOf(moved: PlanMoved): SwimOfferView {
  const was: string[] = [];
  const now: string[] = [];
  if (moved.pool) { was.push(`a ${poolLabel(moved.pool.was)} pool`); now.push(poolLabel(moved.pool.now)); }
  if (moved.strokes) { was.push(wordsOf(moved.strokes.was.map((stroke) => stroke))); now.push(wordsOf(moved.strokes.now.map((stroke) => stroke))); }
  if (moved.equipment) {
    const kit = (items: readonly string[]) => (items.length === 0 ? "no equipment" : wordsOf(items.map((item) => KIT_LABEL[item as keyof typeof KIT_LABEL].toLowerCase())));
    was.push(kit(moved.equipment.was));
    now.push(kit(moved.equipment.now));
  }
  return { was: wordsOf(was), now: wordsOf(now) };
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const FACT_QUOTE_CHARS = 90;
const MAX_NOTE_DATES = 4;
const clipQuote = (quote: string): string => (quote.length > FACT_QUOTE_CHARS ? `${quote.slice(0, FACT_QUOTE_CHARS - 1).trimEnd()}…` : quote);
const weekdayOf = (date: string): string => DAY_NAMES[new Date(`${date}T00:00:00Z`).getUTCDay()]!;

/** The swimming plan of a proposal as the card draws it. */
export function swimPlanView(plan: StoredSwimPlan, status: SwimPlanView["status"], day: DayLabel, undoable = false): SwimPlanView {
  const days = [...plan.weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((value) => DAY_NAMES[value]!).join(", ");
  const recurring = plan.preview.weeks.every((week) => week.swims.map((swim) => weekdayOf(swim.date)).join(", ") === days);
  const count = plan.preview.weeks.reduce((sum, week) => sum + week.swims.length, 0);
  const notes: string[] = [];
  if (plan.notes.absentDates.length > 0) {
    const shown = plan.notes.absentDates.slice(0, MAX_NOTE_DATES).map((date) => `${weekdayOf(date)} ${day(date)}`);
    const more = plan.notes.absentDates.length - MAX_NOTE_DATES;
    notes.push(plan.notes.absentDates.length === 1 ? `You said you can't train on ${shown[0]}, and there's a swim then.` : `You said you can't train on ${shown.join(", ")}${more > 0 ? ` and ${more} more` : ""}, and there are swims then.`);
  }
  if (plan.notes.firstWeek) notes.push(`The first week is ${plan.notes.firstWeek.metres} m of swimming. In your last full weeks you swam up to ${plan.notes.firstWeek.recentMetres} m.`);
  for (const shortfall of plan.notes.roadmapSwimTargetShortfalls ?? []) notes.push(`Week of ${day(shortfall.weekStart)}: longest swim is ${shortfall.proposedMetres} m; season target is ${shortfall.targetMetres} m.`);
  if (plan.notes.repeats) notes.push("Several of these swims are the same.");
  if (plan.smaller) notes.push(`These swims are about ${plan.smaller.plannedMetres} m. Your last swims were about ${plan.smaller.recentMetres} m.`);
  return {
    summary: `${plan.weeks} ${plan.weeks === 1 ? "week" : "weeks"} · ${recurring ? days : `${count} ${count === 1 ? "swim" : "swims"}`}`,
    facts: plan.setup.map((fact) => ({ label: fact.label, value: fact.value, basis: fact.basis, from: fact.from ? clipQuote(fact.from) : null })),
    weeks: plan.preview.weeks.map((week) => ({
      startLabel: `Week of ${day(week.startDate)}`,
      swims: week.swims.map((swim) => ({ date: swim.date, dateLabel: `${weekdayOf(swim.date)} ${day(swim.date)}`, title: swim.title, total: swim.total, lines: [...swim.lines],
        about: swim.minutes ? `about ${swim.elapsedBasis ? swim.minutes : Math.max(5, Math.round(swim.minutes / 5) * 5)} min` : null })),
    })),
    sameDay: plan.preview.sameDay.map((entry) => ({ dateLabel: `${weekdayOf(entry.date)} ${day(entry.date)}`, title: entry.title })),
    replaces: plan.replaces ? (plan.replaces.poolM !== undefined ? `Replaces your swim plan for a ${poolLabel(plan.replaces.poolM)} pool.` : `Replaces your swim plan that ended ${day(plan.replaces.endedOn)}.`) : null,
    reasons: plan.reasons.map((text) => withDays(text, day)),
    notes,
    unmatched: [...plan.unmatched],
    status,
    ...(undoable && status === "accepted" ? { undoable: true as const } : {}),
  };
}

/** The questions of a swimming proposal as the card draws them. */
export function swimAskView(ask: readonly string[]): SwimAskView {
  return { questions: ask.map((text, index) => ({ id: `q${index}`, text, ...(SWIM_FIELD_OF[text] ? { field: SWIM_FIELD_OF[text] } : {}) })), status: "open" };
}

/** What the page does with the server's answer to the form about how they swim: the answers are kept and the planning goes on, or one line says what came of it. */
export function swimAnswerOutcomeOf(status: number, body: unknown): { kept: boolean; notice: { tone: "plain" | "warn"; text: string } | null } {
  const answer = record(body);
  const warn = (text: string) => ({ kept: false, notice: { tone: "warn" as const, text } });
  if (status === 401) return warn("Sign in again.");
  switch (answer["kind"]) {
    case "kept": return { kept: true, notice: null };
    case "no_coach": return warn("There's no coach here.");
    default: return warn("Couldn't save that. Try again.");
  }
}

/** What the page says when the swimming plan could not be set up, and a way forward. */
const SWIM_FAILED = "Couldn't plan the swims. Try again.";

/** What the page does with the server's answer to a request for a swimming plan: show what it kept, or say in one line what came of it. */
export function swimOutcomeOf(status: number, body: unknown, resumes: string): NoteOutcome {
  const answer = record(body);
  const warn = (text: string): NoteOutcome => ({ refresh: false, notice: { tone: "warn", text } });
  if (status === 401) return warn("Sign in again.");
  switch (answer["kind"]) {
    case "made":
    case "asked":
    case "already": return { refresh: true, notice: null };
    case "stopped":
      switch (answer["reason"]) {
        case "not_shared": return { refresh: true, notice: null };
        case "no_roadmap": return warn("There's no season to plan from yet.");
        case "no_season": return warn("There aren't enough weeks left in your season for a swim plan.");
        case "no_swim": return warn("Your season has no swimming in it.");
        case "no_pool": return warn("There's no pool swim on your watch to take the pool from.");
        case "too_short": return warn("A pool plan needs at least one length without stopping.");
        case "not_available": return warn("Swim plans from the coach aren't available yet.");
        case "yard_pool": return warn("The coach can't write swims for a yard pool yet.");
        case "has_plan": return { refresh: true, notice: { tone: "plain", text: "You already have a swim plan." } };
        case "data_not_fresh": return warn("Couldn't update from Garmin. Try again later.");
        default: return warn(SWIM_FAILED);
      }
    case "failed":
      switch (answer["code"]) {
        case "over_budget": return warn(`Monthly limit reached. Plans resume ${resumes}.`);
        case "timeout": return warn("That took too long. Try again.");
        default: return warn(SWIM_FAILED);
      }
    case "refused": return warn(SWIM_FAILED);
    case "not_set_up": return warn("The coach isn't connected.");
    case "no_coach": return warn("There's no coach here.");
    default: return warn(SWIM_FAILED);
  }
}

/** What the page does after asking for the swimming plan as the first step of planning the week. */
export type SwimFirst =
  /** Questions are in the thread: the week is not laid out until the athlete has answered them. */
  | { next: "wait"; notice: { tone: "plain" | "warn"; text: string } }
  /** The plan is made and is the week's, or none could be made: the week is laid out, around the plan when there is one. */
  | { next: "week" }
  /** The request cannot go on, and the week is not asked for. */
  | { next: "stop"; notice: { tone: "plain" | "warn"; text: string } };

/**
 * What comes of asking for the swimming plan before the week. A plan made, or one already there, is the week's: it is laid out around it and accepted with it, and the athlete sees it in the week. Questions the coach cannot plan without wait for the
 * athlete. A plan that cannot be made (no pool swim, no swimming in the weeks ahead, a plan the module would not write, a call that failed) does not hold the week back, which is laid out with the swims the coach writes itself. What stops every request
 * (not signed in, no coach, the month's limit) stops this one.
 */
export function swimFirstOf(status: number, body: unknown, resumes: string): SwimFirst {
  const answer = record(body);
  const stop = (): SwimFirst => ({ next: "stop", notice: swimOutcomeOf(status, body, resumes).notice ?? { tone: "warn", text: SWIM_FAILED } });
  if (status === 401) return stop();
  switch (answer["kind"]) {
    case "asked": return { next: "wait", notice: { tone: "plain", text: "Answer the swim questions to plan the week." } };
    case "not_set_up":
    case "no_coach": return stop();
    case "failed": return answer["code"] === "over_budget" ? stop() : { next: "week" };
    default: return { next: "week" };
  }
}

/** What planning the week comes to for the page: what to show. */
export type PlanOutcome = NoteOutcome;

type CoachResponse = { status: number; body: unknown };
type CoachPost = (url: string, body?: unknown) => Promise<CoachResponse>;

async function reviewBeforePlanning(post: CoachPost, resumes: string) {
  const response = await post("/api/coach/note");
  const { kind, status } = record(response.body);
  if (response.status === 200 && (kind === "written" || kind === "nothing_new" || (kind === "already" && status === "done"))) return null;
  if (kind === "already" && status === "running") return "The weekly review is in progress. Try again shortly.";
  return outcomeOf(response.status, response.body, resumes).notice?.text ?? "Couldn't finish the weekly review. Try again.";
}

/** Only the server knows whether a message changes training. Review once
 * on its explicit pre-write stop, never on a transport error or stale approval. */
export async function sendCoachCommand(post: CoachPost, url: "/api/coach/tell" | "/api/coach/change", body: unknown, resumes: string): Promise<CoachResponse> {
  const response = await post(url, body);
  const answer = record(response.body);
  if (response.status !== 200 || answer.kind !== "stopped" || answer.reason !== "week_gone_by") return response;
  const message = await reviewBeforePlanning(post, resumes);
  if (message) return { status: 409, body: { kind: "review_failed", message } };
  return post(url, body);
}

/**
 * Plans the week: with swimming in it and no swimming plan, the plan is asked for first (`swimFirstOf`), and the week is asked for unless the coach has questions for the athlete; otherwise the week is asked for at once.
 * `post` is how the page asks the server.
 */
export async function planTheWeek(input: { swimFirst: boolean; reviewDue?: boolean; resumes: string; post: (url: string) => Promise<{ status: number; body: unknown }> }): Promise<PlanOutcome> {
  if (input.reviewDue) {
    const failure = await reviewBeforePlanning(input.post, input.resumes);
    if (failure) return { refresh: true, notice: { tone: "warn", text: failure } };
  }
  if (input.swimFirst) {
    const answer = await input.post("/api/coach/swim");
    const step = swimFirstOf(answer.status, answer.body, input.resumes);
    if (step.next !== "week") return { refresh: step.next === "wait", notice: step.notice };
  }
  const answer = await input.post("/api/coach/week");
  return weekOutcomeOf(answer.status, answer.body, input.resumes);
}

/** What the athlete is shown of a swim of the watch they can record as a swim of their plan: which swims they are, and what the watch recorded. */
export type SwimResultView = {
  activityId: string;
  workoutId: string;
  /** The day it was swum: "Tue 8 Dec". */
  dayLabel: string;
  /** What the watch recorded: "16 lengths · 400 m · 8:40". */
  done: string;
  /** The swim of the plan it is recorded as: "Planned 18 lengths", with the day when it is not the day it was swum. */
  planned: string;
};

/** The time as minutes and seconds, whole seconds. */
const swimClock = (timeMs: number): string => formatSwimTime(Math.round(timeMs / 1000) * 1000);

/** A swim of the watch taken for a swim of the plan, as the card draws it. */
export function swimResultView(candidate: SwimResultCandidate, day: DayLabel): SwimResultView {
  const dayOf = (date: string) => `${weekdayOf(date)} ${day(date)}`;
  return {
    activityId: candidate.activityId,
    workoutId: candidate.workoutId,
    dayLabel: dayOf(candidate.swumOn),
    done: `${candidate.lengths} lengths · ${Math.round(candidate.metres)} m · ${swimClock(candidate.timeMs)}`,
    planned: `Planned ${candidate.plannedOn === candidate.swumOn ? "" : `${dayOf(candidate.plannedOn)}, `}${candidate.plannedLengths} lengths`,
  };
}

/** What the page does with the server's answer to recording a watch swim, or putting it aside: the thread is read again, and one line says what came of it when it is not plain from the thread. */
export function swimResultOutcomeOf(status: number, body: unknown): NoteOutcome {
  const answer = record(body);
  const warn = (text: string): NoteOutcome => ({ refresh: false, notice: { tone: "warn", text } });
  if (status === 401) return warn("Sign in again.");
  switch (answer["kind"]) {
    case "recorded": return { refresh: true, notice: { tone: "plain", text: "Swim recorded." } };
    case "declined": return { refresh: true, notice: null };
    case "changed": return { refresh: true, notice: { tone: "warn", text: "That swim changed." } };
    case "refused": return warn(typeof answer["message"] === "string" && answer["message"].length > 0 ? answer["message"] : SWIM_RESULT_FAILED);
    case "not_set_up": return warn("The coach isn't connected.");
    default: return warn(SWIM_RESULT_FAILED);
  }
}
const SWIM_RESULT_FAILED = "Couldn't record that swim. Try again.";

/* ─────────── the week of swims just ended ─────────── */

/** One thing the swimming module's recommendation rests on, and where it comes from: the athlete's record, what they rated, or a default of the module's. */
export type SwimProgressionFactView = { label: string; value: string; basis: "record" | "stated" | "default" };

/** What the athlete is shown of the week of swims just ended: the question about its effort, or the module's recommendation for the week ahead and what it rests on. */
export type SwimProgressionView =
  | { kind: "effort"; planId: string; week: number; weekLabel: string; swims: string[] }
  | {
    kind: "proposal"; planId: string; proposalId: string; weekLabel: string; verdict: string; facts: SwimProgressionFactView[];
    changes: { dayLabel: string; before: string; after: string }[];
    /** The button that applies it, or for a week that stays as planned, confirms it. */
    apply: string;
    /** The button that keeps the week as planned; absent when the recommendation is that. */
    keep: string | null;
  };

const percentOf = (value: number): string => `${Math.round(value * 100)}%`;
/** A distance that is not broken across lines between its figure and its unit. */
const unbroken = (distance: string): string => distance.replace(" ", "\u00a0");

/** The module's rule that applied to the week, in a line, with the thresholds it read the week with. */
function swimRuleOf(facts: Extract<SwimProgressionFacts, { kind: "proposal" }>): string | null {
  const { reasons, rules } = facts;
  if (reasons.includes("missed_sessions")) return `Two missed swims, or one with effort ${rules.highRpe} or higher, ease the next week.`;
  if (reasons.includes("effort_high")) return `Effort of ${rules.highRpe} or higher eases the next week.`;
  if (reasons.includes("partial_completion")) return `Under ${percentOf(rules.strongCompletion)} of the planned lengths keeps the next week as planned.`;
  if (reasons.includes("minimum_increment_exceeds_cap")) return `The smallest step is over ${percentOf(rules.capFraction)} of a swim, so the next week stays as planned.`;
  if (reasons.includes("already_at_minimum")) return "The main set is already as short as it goes.";
  if (reasons.includes("no_settled_work")) return "No swim of the week counts toward the next.";
  if (reasons.includes("effort_comfortable")) return `A completed week at effort ${rules.easyRpe} or lower adds one step.`;
  if (reasons.includes("completed_as_prescribed")) return `A completed week above effort ${rules.easyRpe} stays as planned.`;
  return null;
}

/** The week of swims just ended as the card draws it. */
export function swimProgressionView(facts: SwimProgressionFacts, day: DayLabel): SwimProgressionView {
  const dayOf = (date: string) => `${weekdayOf(date)} ${day(date)}`;
  const weekLabel = `Week of ${day(facts.weekStart)}`;
  if (facts.kind === "effort") return { kind: "effort", planId: facts.planId, week: facts.week, weekLabel, swims: facts.swims.map((swim) => `${dayOf(swim.date)} · ${swim.distance}`) };
  const next = day(facts.nextStart);
  const verdict = facts.decision === "progress" ? `Add to the week of ${next}` : facts.decision === "reduce" ? `Ease the week of ${next}` : `Keep the week of ${next} as planned`;
  const rule = swimRuleOf(facts);
  const mean = facts.effort ? Math.round(facts.effort.mean * 10) / 10 : null;
  return {
    kind: "proposal", planId: facts.planId, proposalId: facts.proposalId, weekLabel, verdict,
    facts: [
      { label: "Done", value: `${facts.done.swims} of ${facts.done.planned} ${facts.done.planned === 1 ? "swim" : "swims"} \u00b7 ${unbroken(facts.done.doneDistance)} of ${unbroken(facts.done.plannedDistance)}`, basis: "record" },
      ...(facts.effort && mean !== null ? [{ label: "Effort", value: `${mean} of 10${facts.effort.swims > 1 ? ` across ${facts.effort.swims} swims` : ""}`, basis: "stated" as const }] : []),
      ...(rule ? [{ label: "Rule", value: rule, basis: "default" as const }] : []),
    ],
    changes: facts.changes.map((change) => ({ dayLabel: dayOf(change.date), before: change.before, after: change.after })),
    apply: facts.decision === "hold" ? "Keep as planned" : "Apply",
    keep: facts.decision === "hold" ? null : "Keep as planned",
  };
}

/** What the page sends for the week of swims just ended: an effort for its swims, the question put aside, or a decision on the recommendation. */
export function swimProgressionRequestOf(ask: { action: "effort"; planId: string; week: number; rpe: number } | { action: "skip"; planId: string; week: number } | { action: "apply" | "keep"; planId: string; proposalId: string }): Record<string, unknown> {
  return { ...ask };
}

/** What the page does with the server's answer: the thread is read again, and one line says what came of it when it is not plain from the thread. */
export function swimProgressionOutcomeOf(status: number, body: unknown): NoteOutcome {
  const answer = record(body);
  const warn = (text: string): NoteOutcome => ({ refresh: false, notice: { tone: "warn", text } });
  if (status === 401) return warn("Sign in again.");
  switch (answer["kind"]) {
    case "effort":
    case "skipped":
    case "kept": return { refresh: true, notice: null };
    case "applied": return { refresh: true, notice: { tone: "plain", text: "Next week's swims updated." } };
    case "changed": return { refresh: true, notice: { tone: "warn", text: "That week changed." } };
    case "refused": return warn(typeof answer["message"] === "string" && answer["message"].length > 0 ? answer["message"] : SWIM_PROGRESSION_FAILED);
    case "not_set_up": return warn("The coach isn't connected.");
    default: return warn(SWIM_PROGRESSION_FAILED);
  }
}
const SWIM_PROGRESSION_FAILED = "Couldn't save that. Try again.";

/** What the page sends to record a watch swim as a swim of the plan, or to put it aside: the effort is left out when none was given. */
export function swimResultRequestOf(ask: { action: "record"; activityId: string; workoutId: string; rpe: number | null } | { action: "decline"; activityId: string }): Record<string, unknown> {
  return ask.action === "record"
    ? { action: "record", activityId: ask.activityId, workoutId: ask.workoutId, ...(ask.rpe === null ? {} : { rpe: ask.rpe }) }
    : { action: "decline", activityId: ask.activityId };
}

export type StatusTone = "ok" | "busy" | "off" | "limit";

/* ─────────── the effort of a run or ride ─────────── */

/** A run or ride to rate, as the card draws it: what it is in a line, and what a chip's name says the effort is for. */
export type EffortRowView = { activityId: string; /** "Thu 10 Dec · Run · 48 min". */ label: string; /** "Thursday's run". */ name: string };
export type EffortView = { rows: EffortRowView[] };

const LONG_DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const EFFORT_KIND: Record<EffortAsk["modality"], string> = { run: "run", bike: "ride" };

/** The runs and rides to rate, in the order given, as the card draws them. Two of one kind on one day are told apart by their length. */
export function effortView(asks: readonly EffortAsk[], day: DayLabel): EffortView {
  const named = (ask: EffortAsk) => `${LONG_DAY_NAMES[new Date(`${ask.date}T00:00:00Z`).getUTCDay()]!}'s ${EFFORT_KIND[ask.modality]}`;
  return {
    rows: asks.map((ask) => {
      const same = asks.filter((other) => named(other) === named(ask)).length > 1;
      const kind = EFFORT_KIND[ask.modality];
      return {
        activityId: ask.activityId,
        label: `${weekdayOf(ask.date)} ${day(ask.date)} \u00b7 ${kind[0]!.toUpperCase()}${kind.slice(1)} \u00b7 ${ask.minutes} min`,
        name: same ? `${named(ask)} of ${ask.minutes} min` : named(ask),
      };
    }),
  };
}

/** What the page sends for a run or ride: the effort given it, or the ones shown put aside. */
export function effortRequestOf(ask: { action: "rate"; activityId: string; rpe: number } | { action: "skip"; activityIds: string[] }): Record<string, unknown> {
  return { ...ask };
}

const EFFORT_FAILED = "Couldn't save that. Try again.";

/** What the page does with the server's answer: a rating is shown on its row and the thread is not read again; the ones put aside leave it. */
export function effortOutcomeOf(status: number, body: unknown): NoteOutcome & { saved: boolean } {
  const answer = record(body);
  const warn = (text: string): NoteOutcome & { saved: boolean } => ({ saved: false, refresh: false, notice: { tone: "warn", text } });
  if (status === 401) return warn("Sign in again.");
  switch (answer["kind"]) {
    case "rated": return { saved: true, refresh: false, notice: null };
    case "skipped": return { saved: true, refresh: true, notice: null };
    case "changed": return { saved: false, refresh: true, notice: { tone: "warn", text: "That session changed." } };
    case "not_set_up": return warn("The coach isn't connected.");
    default: return warn(EFFORT_FAILED);
  }
}

/* ─────────── what the page says of a run ─────────── */

/** What a failed run is told to the athlete as: one line, and a way forward. */
export function failureText(code: string | null, resumes: string): string {
  switch (code) {
    case "over_budget": return `Monthly limit reached. Reviews resume ${resumes}.`;
    case "timeout": return "That took too long. Try again.";
    case "not_read": return "Couldn't read the reply. Try again.";
    case "not_kept": return "Couldn't save the review. Try again.";
    case "state_changed": return "The plan changed during the review. Try again.";
    default: return "Couldn't review this week. Try again.";
  }
}

export type NoteOutcome = { refresh: boolean; notice: { tone: "plain" | "warn"; text: string } | null };

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});

/** A scheduled review may have completed while a retry was in flight. */
export function outcomeOf(status: number, body: unknown, resumes: string): NoteOutcome {
  const answer = record(body);
  const warn = (text: string): NoteOutcome => ({ refresh: false, notice: { tone: "warn", text } });
  if (status === 401) return warn("Sign in again.");
  switch (answer["kind"]) {
    case "written":
    case "already":
    case "nothing_new": return { refresh: true, notice: null };
    case "stopped":
      switch (answer["reason"]) {
        case "not_shared": return { refresh: true, notice: null };
        case "no_roadmap": return warn("There's no season to write from yet.");
        case "carry_forward": return warn("The season needs to be redrawn first.");
        case "season_over": return warn("There's no event ahead to plan towards.");
        case "data_not_fresh": return warn("Couldn't update from Garmin. Try again later.");
        default: return warn(failureText(null, resumes));
      }
    case "failed": return warn(failureText(typeof answer["code"] === "string" ? answer["code"] : null, resumes));
    case "not_set_up": return warn("The coach isn't connected.");
    case "no_coach": return warn("There's no coach here.");
    default: return warn(failureText(null, resumes));
  }
}

/** What the page says when the week could not be laid out, and a way forward. */
const PLAN_FAILED = "Couldn't plan the week. Try again.";

/** What the page does with the server's answer to a request to lay out the week: show what it kept, or say in one line what came of it. */
export function weekOutcomeOf(status: number, body: unknown, resumes: string): NoteOutcome {
  const answer = record(body);
  const warn = (text: string): NoteOutcome => ({ refresh: false, notice: { tone: "warn", text } });
  if (status === 401) return warn("Sign in again.");
  switch (answer["kind"]) {
    case "made":
    case "already": return { refresh: true, notice: null };
    case "swim_questions": return { refresh: true, notice: { tone: "plain", text: "Answer the swim questions to plan the week." } };
    case "nothing_new": return { refresh: true, notice: { tone: "plain", text: "There's no week to plan yet." } };
    case "stopped":
      switch (answer["reason"]) {
        case "not_shared": return { refresh: true, notice: null };
        case "no_roadmap": return warn("There's no season to plan from yet.");
        case "data_not_fresh": return warn("Couldn't update from Garmin. Try again later.");
        default: return warn(PLAN_FAILED);
      }
    case "failed":
      switch (answer["code"]) {
        case "over_budget": return warn(`Monthly limit reached. Plans resume ${resumes}.`);
        case "timeout": return warn("That took too long. Try again.");
        default: return warn(PLAN_FAILED);
      }
    case "not_set_up": return warn("The coach isn't connected.");
    case "no_coach": return warn("There's no coach here.");
    default: return warn(PLAN_FAILED);
  }
}

/* ─────────── what the page says of a reply ─────────── */

/** What happened to a reply that was not read, in one line and with a way forward. */
function replyFailureText(code: string | null, resumes: string): string {
  switch (code) {
    case "review_interrupted": return "The plan review was interrupted.";
    case "strategy_incomplete": return "The Coach couldn’t finish the season plan.";
    case "rate_limited": return "The Coach service is busy. Try again in a few minutes.";
    case "context_limit": return "The Coach couldn’t fit the training data into one review.";
    case "output_limit": return "The review reached the response length limit before it was complete.";
    case "filtered": return "The service declined the request. Try rephrasing it.";
    case "connection": return "The Coach couldn’t reach the model service. Try again later.";
    case "unavailable": return "The Coach service is temporarily unavailable. Try again later.";
    case "rejected": return "The service rejected the review request.";
    case "empty": return "The service returned an empty review.";
    case "malformed":
    case "bad_response":
    case "incomplete": return "The service didn’t return a complete review.";
    case "over_budget": return `Monthly limit reached. Replies resume ${resumes}.`;
    case "timeout": return "That took too long. Try again.";
    case "not_read": return "Couldn't read that. Try again.";
    case "not_kept": return "Couldn't save that. Try again.";
    case "export": return "Couldn't read your training. Try again.";
    default: return "Couldn't send that. Try again.";
  }
}

export type ReplyOutcome = { sent: boolean; notice: { tone: "plain" | "warn"; text: string } | null };

function assessmentFailureText(issue: unknown): string {
  switch (issue) {
    case "focus":
    case "race": return "The race advice didn’t match the proposed training.";
    case "boundaries": return "The proposed dates don’t fit your current training phases.";
    case "phases":
    case "constraints": return "The proposed training phases couldn’t be verified.";
    case "unchanged": return "The Coach suggested a change, but the resulting plan was identical.";
    case "decision": return "The recommendation didn’t match the proposed changes.";
    case "commitments": return "The Coach couldn’t verify its recommendations against the plan.";
    case "question": return "The Coach’s follow-up question was incomplete or unexpected.";
    case "length": return "The assessment was too long to save.";
    case "read_only": return "The Coach proposed changes when you asked only for a review.";
    case "evidence": return "The Coach couldn’t verify the figures in the assessment.";
    default: return "The Coach returned an incomplete assessment.";
  }
}

/** What the page does with the server's answer to a reply: it is shown from where it is kept, or it was not sent and the words go back in the field. */
export function replyOutcomeOf(status: number, body: unknown, resumes: string): ReplyOutcome {
  const answer = record(body);
  const warn = (text: string): ReplyOutcome => ({ sent: false, notice: { tone: "warn", text } });
  if (status === 401) return warn("Sign in again.");
  switch (answer["kind"]) {
    case "review_failed": return warn(typeof answer.message === "string" ? answer.message : WEEK_GONE_BY);
    case "review_busy": return warn("A plan review is already in progress.");
    case "review_missing": return warn("Couldn’t find the original request. Send the Coach what you’d like reviewed.");
    case "review_paused":
    case "review_queued": return { sent: true, notice: null };
    case "previewed":
    case "nothing": return { sent: true, notice: null };
    case "build_stale": return warn("This proposal can't be updated. Open the latest proposal.");
    case "build_hours": return warn("Enter a weekly limit between 1 minute and 40 hours, or leave it blank.");
    case "build_failed": return warn("Couldn't build the plan. Try again.");
    case "log": return { sent: true, notice: answer["already"] === true ? { tone: "plain", text: answer["status"] === "approved" ? "That workout is already saved." : "That workout is already above." } : null };
    case "stopped":
      if (answer["reason"] === "not_shared") return { sent: true, notice: null };
      if (answer["reason"] === "week_gone_by") return warn(WEEK_GONE_BY);
      return warn(answer["reason"] === "no_history" ? "There isn't enough training recorded to reply from yet." : "There's no season to reply to yet.");
    case "failed": {
      const saved = answer.assessmentSaved === true;
      const message = saved && answer.code === "timeout" ? "The plan revision timed out." :
        answer.issue ? assessmentFailureText(answer.issue) :
        answer.repairExhausted && answer.code === "not_read" ? "The Coach couldn’t complete the review." :
        saved && answer.code === "error" ? "The Coach couldn’t finish revising the plan." :
          replyFailureText(typeof answer.code === "string" ? answer.code : null, resumes);
      return saved ? { sent: true, notice: { tone: "warn", text: `${message} Only the assessment findings were saved.` } } : warn(message);
    }
    case "not_set_up": return warn("The coach isn't connected.");
    case "no_coach": return warn("There's no coach here.");
    default: return warn(replyFailureText(null, resumes));
  }
}

export type ApplyOutcome = { applied: boolean; undoable?: boolean; review?: WeekReviewView; written?: WeekWrittenView; notice: { tone: "plain" | "warn"; text: string } | null };

const isRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const datedTitles = (value: unknown): { date: string; title: string }[] =>
  (Array.isArray(value) ? value : []).flatMap((entry) => (isRow(entry) && typeof entry["date"] === "string" && typeof entry["title"] === "string" ? [{ date: entry["date"], title: entry["title"] }] : []));

/** What the server says of a week it asks the athlete to confirm; null when it does not say enough to confirm against. */
function reviewOf(answer: Record<string, unknown>): WeekReviewView | null {
  if (typeof answer["revision"] !== "string") return null;
  return {
    revision: answer["revision"], replaces: typeof answer["replaces"] === "string" ? answer["replaces"] : null,
    replacesBlockId: typeof answer["replacesBlockId"] === "string" ? answer["replacesBlockId"] : null, overlaps: datedTitles(answer["overlaps"]),
  };
}

const KINDS: readonly Modality[] = ["strength", "run", "hyrox", "swim", "mobility", "bike"];
/** What the server says a week added to the plan. */
function writtenOf(value: unknown): WeekWrittenView | undefined {
  if (!isRow(value)) return undefined;
  const notAdded = (Array.isArray(value["notAdded"]) ? value["notAdded"] : []).flatMap((entry) =>
    isRow(entry) && KINDS.includes(entry["modality"] as Modality) && typeof entry["count"] === "number" ? [{ modality: entry["modality"] as Modality, count: entry["count"] }] : []);
  return { added: Array.isArray(value["added"]) ? datedTitles(value["added"]) : null, notAdded };
}

/** What the page does with the server's answer to applying a change: it says Applied only when it was, and otherwise shows what the server kept, or says it could not read the training. */
export function applyOutcomeOf(status: number, body: unknown): ApplyOutcome {
  const answer = record(body);
  const warn = (text: string): ApplyOutcome => ({ applied: false, notice: { tone: "warn", text } });
  if (status === 401) return warn("Sign in again.");
  switch (answer["kind"]) {
    case "applied": { const written = writtenOf(answer["written"]); return { applied: true, notice: null, undoable: answer["undoable"] === true, ...(written ? { written } : {}) }; }
    case "review": { const review = reviewOf(answer); return review ? { applied: false, review, notice: null } : warn("Couldn't add that to your schedule. Try again."); }
    case "revised": return { applied: false, notice: null };
    case "blocked": return typeof answer["reason"] === "string" ? warn(answer["reason"]) : { applied: false, notice: null };
    case "stale":
    case "decided":
    case "gone": return { applied: false, notice: null };
    case "failed": return answer["code"] === "not_written" ? warn("Couldn't add that to your schedule. Try again.") : warn(replyFailureText(typeof answer["code"] === "string" ? answer["code"] : null, ""));
    default: return warn("Couldn't apply that. Try again.");
  }
}

export type UndoOutcome = { undone: boolean; /** The workout came back as a card of its own, which the page shows in place of the one put back. */ returned?: true; notice: { tone: "plain" | "warn"; text: string } | null };

/** How an edit of a workout card came out: it was replaced by a new card, it changed nothing, or it was not made and the athlete is still editing. */
export type EditOutcome = { result: "replaced" | "unchanged" | "failed"; notice: { tone: "plain" | "warn"; text: string } | null };

/** What the page does with the server's answer to a change of a workout card: the new card takes the place of the old, or one line says why it did not. Only a figure the checks refuse is told to the athlete, since only that blocks them. */
export function editOutcomeOf(status: number, body: unknown): EditOutcome {
  const answer = record(body);
  const warn = (text: string): EditOutcome => ({ result: "failed", notice: { tone: "warn", text } });
  if (status === 401) return warn("Sign in again.");
  switch (answer["kind"]) {
    case "edited": return { result: "replaced", notice: answer["already"] === true ? { tone: "plain", text: answer["status"] === "approved" ? "That workout is already saved." : "That workout is already above." } : null };
    case "unchanged":
    case "decided":
    case "gone": return { result: "unchanged", notice: null };
    case "refused": return warn("Check the figures and try again.");
    default: return warn("Couldn't update that. Try again.");
  }
}

/** What the page does with the server's answer to putting a change back: it says it is undone only when it was, and otherwise says in one line why it was not. */
export function undoOutcomeOf(status: number, body: unknown): UndoOutcome {
  const answer = record(body);
  const warn = (text: string): UndoOutcome => ({ undone: false, notice: { tone: "warn", text } });
  if (status === 401) return warn("Sign in again.");
  switch (answer["kind"]) {
    case "undone": return { undone: true, notice: null, ...(typeof answer["returned"] === "string" ? { returned: true as const } : {}) };
    case "changed": return warn("The plan has changed since, so this can't be undone.");
    case "cannot": return warn("This can't be undone.");
    default: return warn("Couldn't undo that. Try again.");
  }
}

export type ImageOutcome = { ok: true; text: string } | { ok: false; notice: string };

/** One line of what came of a change made with a form. */
export type ChangeLine = { tone: "ok" | "warn"; text: string };
/** What came of a change made with a form, as the page tells the athlete: it was applied (and can be put back with `undoId`), or it was not and why. */
export type ChangeResult = { done: boolean; lines: ChangeLine[]; undoId: string | null };

const linesOfAnswer = (value: unknown): ChangeLine[] =>
  (Array.isArray(value) ? value : []).flatMap((entry) => (isRow(entry) && (entry["tone"] === "ok" || entry["tone"] === "warn") && typeof entry["text"] === "string" ? [{ tone: entry["tone"], text: entry["text"] } as ChangeLine] : []));

/**
 * What the page does with the server's answer to a change made with a form: Saved when it was, with the week that moves most and anything the athlete is warned of, and otherwise the reason it was not.
 */
export function changeOutcomeOf(status: number, body: unknown, resumes: string): ChangeResult {
  const answer = record(body);
  const failed = (text: string): ChangeResult => ({ done: false, lines: [{ tone: "warn", text }], undoId: null });
  if (status === 401) return failed("Sign in again.");
  switch (answer["kind"]) {
    case "review_failed": return failed(typeof answer.message === "string" ? answer.message : WEEK_GONE_BY);
    case "applied": {
      const fact = isRow(answer["fact"]) && typeof answer["fact"]["label"] === "string" && typeof answer["fact"]["value"] === "string" ? [{ tone: "ok" as const, text: `${answer["fact"]["label"]}: ${answer["fact"]["value"]}` }] : [];
      return { done: true, lines: [{ tone: "ok", text: "Saved" }, ...fact, ...linesOfAnswer(answer["lines"])], undoId: answer["undoable"] === true && typeof answer["proposalId"] === "string" ? answer["proposalId"] : null };
    }
    case "refused": {
      const lines = linesOfAnswer(answer["lines"]).map((line): ChangeLine => ({ tone: "warn", text: line.text }));
      return lines.length > 0 ? { done: false, lines, undoId: null } : failed("That doesn't change anything.");
    }
    case "blocked": return failed(typeof answer["reason"] === "string" ? answer["reason"] : "That can't be saved yet.");
    case "stale":
    case "decided":
    case "gone": return failed("The plan changed while saving. Try again.");
    case "stopped":
      if (answer["reason"] === "not_shared") return failed("The coach is off.");
      if (answer["reason"] === "week_gone_by") return failed(WEEK_GONE_BY);
      return failed(answer["reason"] === "no_history" ? "There isn't enough training recorded to work from yet." : "There's no season to change yet.");
    case "failed": return failed(replyFailureText(typeof answer["code"] === "string" ? answer["code"] : null, resumes));
    case "not_set_up": return failed("The coach isn't connected.");
    case "no_coach": return failed("There's no coach here.");
    default: return failed("Couldn't save that. Try again.");
  }
}

/** What the page does with the server's answer to an image: the words read from it go in the field, or one line says why they did not. */
export function imageOutcomeOf(status: number, body: unknown, resumes: string): ImageOutcome {
  const answer = record(body);
  const fail = (notice: string): ImageOutcome => ({ ok: false, notice });
  if (status === 401) return fail("Sign in again.");
  switch (answer["kind"]) {
    case "read": return typeof answer["text"] === "string" && answer["text"].trim() !== "" ? { ok: true, text: answer["text"] } : fail("There's no workout in that image.");
    case "nothing": return fail("There's no workout in that image.");
    case "too_long": return fail("That's too much to read at once. Crop it to part of the plan.");
    case "too_large": return fail("That image is too large.");
    case "invalid": return fail("Couldn't read that image.");
    case "failed":
      switch (answer["code"]) {
        case "over_budget": return fail(`Monthly limit reached. Replies resume ${resumes}.`);
        case "timeout": return fail("That took too long. Try again.");
        default: return fail("Couldn't read that image. Try again.");
      }
    case "not_set_up": return fail("The coach isn't connected.");
    case "no_coach": return fail("There's no coach here.");
    default: return fail("Couldn't read that image. Try again.");
  }
}

/* ─────────── small helpers the components share ─────────── */

export const splitWords = (text: string): string[] => text.split(/\s+/).filter(Boolean);
/** How long a note takes to appear word by word, for the number of words in it. */
export const revealMs = (words: number): number => Math.min(2800, words * 26) + 400;
export const wordDelayMs = (words: number): number => Math.min(26, 2800 / Math.max(1, words));

/** "$0.64 of $5". */
export function formatSpend(spentUsd: number, capUsd: number): string {
  const cap = Number.isInteger(capUsd) ? String(capUsd) : capUsd.toFixed(2);
  return `$${spentUsd.toFixed(2)} of $${cap}`;
}
/** How much of the monthly limit is used, 0 to 100. */
export const spendPct = (spentUsd: number, capUsd: number): number => (capUsd > 0 ? Math.max(0, Math.min(100, (spentUsd / capUsd) * 100)) : 100);

/** "1 question", "3 questions". */
export const questionCount = (count: number): string => `${count} ${count === 1 ? "question" : "questions"}`;
