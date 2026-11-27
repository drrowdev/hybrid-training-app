import type { Day, Intensity, Modality } from "@/lib/coach/plan-eval";
import { WEEK_GONE_BY } from "@/lib/coach/reply-text";
import type { SkeletonKind } from "@/lib/coach/progression-skeleton";
import type { WeekLayout } from "@/lib/coach/week-layout";

/**
 * What the coach page shows, and the pure functions that work it out from the weeks, phases and events the coach holds. Nothing here reads the database or the date: the page is given
 * what it shows, so every state of it can be rendered from fixtures.
 */

export const MODALITIES: readonly { key: Modality; label: string }[] = [
  { key: "strength", label: "Strength" },
  { key: "run", label: "Running" },
  { key: "hyrox", label: "HYROX" },
  { key: "swim", label: "Swimming" },
  { key: "mobility", label: "Mobility" },
  { key: "bike", label: "Riding" },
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

export type AheadWeekInput = { weekStart: string; kind: SkeletonKind; total: number; was: number | null; minutes: Partial<Record<Modality, number>> };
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
export type AheadView = { weeks: AheadWeekView[]; legend: { modality: Modality; label: string }[] };

/** The change from what the week was before, as it is written: +95, −40, ±0. */
export function deltaOf(total: number, was: number | null): DeltaView | null {
  if (was === null) return null;
  const diff = Math.round(total - was);
  if (diff === 0) return { label: "±0", tone: "same" };
  return diff > 0 ? { label: `+${diff}`, tone: "up" } : { label: `${MINUS}${Math.abs(diff)}`, tone: "down" };
}

/** The weeks as stacked bars on one scale, with the week before drawn as an outline. Null when there are no weeks. */
export function aheadView(weeks: AheadWeekInput[], day: DayLabel): AheadView | null {
  if (weeks.length === 0) return null;
  const scale = Math.max(1, ...weeks.flatMap((week) => (week.was === null ? [week.total] : [week.total, week.was])));
  const used = new Set<Modality>();
  const views = weeks.map((week): AheadWeekView => {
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
  return { weeks: views, legend: MODALITIES.filter(({ key }) => used.has(key)).map(({ key, label }) => ({ modality: key, label })) };
}

/** "Next four weeks", for however many weeks the note carries. */
export function aheadCaption(count: number): string {
  const words = ["", "Next week", "Next two weeks", "Next three weeks", "Next four weeks", "Next five weeks", "Next six weeks"];
  return words[count] || `Next ${count} weeks`;
}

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

const CHART_W = 320;
const CHART_H = 92;
/** What an event label takes along the season: the width of the card's chart, a monospace character at the label's size, and the space kept between two labels. */
const CHART_PX = 308;
const LABEL_CHAR_PX = 6.3;
const LABEL_GAP_PX = 10;
const MAX_EVENT_ROWS = 3;

/** The weekly total as a smooth area: the line, and the same line closed to the base. A week sits at the middle of its own width so it lines up with the phase bands below. */
export function seasonPath(totals: number[]): { line: string; fill: string } {
  const n = totals.length;
  if (n === 0) return { line: "", fill: "" };
  const top = Math.max(1, ...totals) * 1.05;
  const y = (total: number) => round(CHART_H - 6 - (Math.max(0, total) / top) * (CHART_H - 18));
  const points: [number, number][] = [[0, y(totals[0] ?? 0)], ...totals.map((total, i): [number, number] => [round(((i + 0.5) / n) * CHART_W), y(total)]), [CHART_W, y(totals[n - 1] ?? 0)]];
  let line = `M${points[0]![0]},${points[0]![1]}`;
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1]!;
    const [x1, y1] = points[i]!;
    const mid = round((x0 + x1) / 2);
    line += ` C${mid},${y0} ${mid},${y1} ${x1},${y1}`;
  }
  return { line, fill: `${line} L${CHART_W},${CHART_H} L0,${CHART_H} Z` };
}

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
      objective: phase?.objective ?? "",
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
  suggestion: { text: string; dismissed: boolean } | null;
  /** Figures the note states that are not in what the coach was given. */
  unmatched: string[];
};

export type PreviewView = {
  title: string;
  /** ok: understood; ask: what the coach still needs to know; warn: not taken, or worth looking at before applying. */
  lines: { tone: "ok" | "ask" | "warn"; text: string }[];
  /** Why the change cannot be applied, when it cannot. */
  blocked: string | null;
  ahead: AheadView | null;
  /** One figure worth stating, as a label and its value: "Week of 7 Dec", "445 → 295 min". */
  fact: { label: string; value: string } | null;
  status: "open" | "applied" | "dismissed";
};

/* ─────────── the week laid out ─────────── */

export type LayoutSessionView = { modality: Modality; label: string; title: string; minutes: number; intensity: Intensity; held: boolean; note: string | null };
export type LayoutDayView = { day: Day; dateLabel: string; sessions: LayoutSessionView[] };
export type WeekLayoutView = {
  /** "Week of 25 Jan". */
  title: string;
  /** The minutes of all the sessions of the week. */
  total: number;
  days: LayoutDayView[];
  reasons: string[];
  /** What the conventions said of the layout, each with a note that it has no source. */
  warnings: string[];
  /** Figures the reasons state that are not in what the coach was given. */
  unmatched: string[];
  status: "open" | "accepted" | "dismissed";
};

const WEEK_DAYS: readonly Day[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** The coach's layout of a week as the card draws it: the seven days in order with their sessions, the reasons the coach gave (the layout keeps three at most, and all of them are shown), and what the conventions said. */
export function weekLayoutView(layout: WeekLayout, extra: { warnings: readonly string[]; unmatched: readonly string[] }, status: WeekLayoutView["status"], day: DayLabel): WeekLayoutView {
  const days = WEEK_DAYS.map((name, index): LayoutDayView => ({
    day: name,
    dateLabel: day(addDays(layout.weekStart, index)),
    sessions: layout.days[name].map((session) => ({
      modality: session.modality, label: MODALITY_LABEL[session.modality], title: session.title, minutes: session.minutes, intensity: session.intensity, held: session.held === true, note: session.note ?? null,
    })),
  }));
  return {
    title: `Week of ${day(layout.weekStart)}`,
    total: days.reduce((sum, entry) => sum + entry.sessions.reduce((inDay, session) => inDay + session.minutes, 0), 0),
    days,
    reasons: [...layout.reasons],
    warnings: [...extra.warnings],
    unmatched: [...extra.unmatched],
    status,
  };
}

export type ThreadItem =
  | { kind: "divider"; id: string; label: string; tone?: "accent" }
  | { kind: "earlier"; id: string; eyebrow: string; answered: number; text: string }
  | { kind: "note"; id: string; note: NoteView; reveal: boolean; unread: boolean }
  | { kind: "athlete"; id: string; text: string; quote: string | null }
  | { kind: "typing"; id: string }
  | { kind: "preview"; id: string; preview: PreviewView }
  | { kind: "week"; id: string; week: WeekLayoutView }
  | { kind: "notice"; id: string; tone: "plain" | "warn"; text: string }
  | { kind: "off"; id: string };

export type StatusTone = "ok" | "busy" | "off" | "limit";

/* ─────────── what the page says of a run ─────────── */

/** What a failed run is told to the athlete as: one line, and a way forward. */
export function failureText(code: string | null, resumes: string): string {
  switch (code) {
    case "over_budget": return `Monthly limit reached. Notes resume ${resumes}.`;
    case "timeout": return "That took too long. Try again.";
    case "not_read": return "Couldn't read the reply. Try again.";
    case "not_kept": return "Couldn't save the note. Try again.";
    case "state_changed": return "The plan changed while the note was being written. Try again.";
    default: return "Couldn't write the note. Try again.";
  }
}

export type NoteOutcome = { refresh: boolean; notice: { tone: "plain" | "warn"; text: string } | null };

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});

/** What the page does with the server's answer to a request for a note: show what it kept, or say in one line what came of it. When no week of the plan is over, the answer says the day a note can be written. */
export function outcomeOf(status: number, body: unknown, resumes: string): NoteOutcome {
  const answer = record(body);
  const warn = (text: string): NoteOutcome => ({ refresh: false, notice: { tone: "warn", text } });
  if (status === 401) return warn("Sign in again.");
  switch (answer["kind"]) {
    case "written": return { refresh: true, notice: null };
    case "already": return answer["status"] === "running" ? { refresh: true, notice: null } : { refresh: false, notice: { tone: "plain", text: "Nothing new since the last note." } };
    case "nothing_new": return { refresh: false, notice: { tone: "plain", text: typeof answer["readyOn"] === "string" ? `The week isn't over yet. The next note is ready ${answer["readyOn"]}.` : "Nothing new since the last note." } };
    case "stopped":
      switch (answer["reason"]) {
        case "not_shared": return { refresh: true, notice: null };
        case "no_roadmap": return warn("There's no season to write from yet.");
        case "carry_forward": return warn("The season needs to be redrawn first.");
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
    case "over_budget": return `Monthly limit reached. Replies resume ${resumes}.`;
    case "timeout": return "That took too long. Try again.";
    case "not_read": return "Couldn't read that. Try again.";
    case "not_kept": return "Couldn't save that. Try again.";
    case "export": return "Couldn't read your training. Try again.";
    default: return "Couldn't send that. Try again.";
  }
}

export type ReplyOutcome = { sent: boolean; notice: { tone: "plain" | "warn"; text: string } | null };

/** What the page does with the server's answer to a reply: it is shown from where it is kept, or it was not sent and the words go back in the field. */
export function replyOutcomeOf(status: number, body: unknown, resumes: string): ReplyOutcome {
  const answer = record(body);
  const warn = (text: string): ReplyOutcome => ({ sent: false, notice: { tone: "warn", text } });
  if (status === 401) return warn("Sign in again.");
  switch (answer["kind"]) {
    case "previewed":
    case "nothing": return { sent: true, notice: null };
    case "stopped":
      if (answer["reason"] === "not_shared") return { sent: true, notice: null };
      if (answer["reason"] === "week_gone_by") return warn(WEEK_GONE_BY);
      return warn(answer["reason"] === "no_history" ? "There isn't enough training recorded to reply from yet." : "There's no season to reply to yet.");
    case "failed": return warn(replyFailureText(typeof answer["code"] === "string" ? answer["code"] : null, resumes));
    case "not_set_up": return warn("The coach isn't connected.");
    case "no_coach": return warn("There's no coach here.");
    default: return warn(replyFailureText(null, resumes));
  }
}

export type ApplyOutcome = { applied: boolean; notice: { tone: "plain" | "warn"; text: string } | null };

/** What the page does with the server's answer to applying a change: it says Applied only when it was, and otherwise shows what the server kept, or says it could not read the training. */
export function applyOutcomeOf(status: number, body: unknown): ApplyOutcome {
  const answer = record(body);
  const warn = (text: string): ApplyOutcome => ({ applied: false, notice: { tone: "warn", text } });
  if (status === 401) return warn("Sign in again.");
  switch (answer["kind"]) {
    case "applied": return { applied: true, notice: null };
    case "blocked": return typeof answer["reason"] === "string" ? warn(answer["reason"]) : { applied: false, notice: null };
    case "stale":
    case "decided":
    case "gone": return { applied: false, notice: null };
    case "failed": return warn(replyFailureText(typeof answer["code"] === "string" ? answer["code"] : null, ""));
    default: return warn("Couldn't apply that. Try again.");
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
