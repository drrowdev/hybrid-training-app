import { isISODate } from "@hta/domain";
import { z } from "zod";
import { addDaysToYmd } from "../dates";
import { commitment, decisionModalities, dueInWeek, type Commitment } from "./coach-decisions";
import { sportLabel } from "./focus";
import { wireCommitment } from "./commitment-repair";
import type { PhaseIntent } from "./roadmap-candidate";

const dates = { from: z.string().refine(isISODate), until: z.string().refine(isISODate) };
const strategyCheck = z.preprocess((value) => {
  if (value && typeof value === "object" && "metric" in value && value.metric === "splitSessions" &&
    "modality" in value && value.modality === "strength") return { ...value, metric: "sessions" };
  return value;
}, wireCommitment);
const work = z.object({ ...dates, check: strategyCheck, slotMinutes: z.number().int().positive().safe().nullable() }).strict();
const exception = z.object({ ...dates, mode: z.enum(["pause", "optional"]), modality: z.enum(decisionModalities),
  why: z.string().trim().min(1), review: z.string().trim().min(1) }).strict();

// Bind the decision where it is made, before the programme writer chooses
// phase boundaries. Zero is an explicit absence, never a fulfilled minimum.
export const prescriptions = z.array(z.union([work, exception]).transform((entry) => {
  const { from, until } = entry;
  return "check" in entry
    ? { ...entry.check, from, until, ...(entry.slotMinutes ? { slotMinutes: entry.slotMinutes } : {}) }
    : { from, until, modality: entry.modality, metric: entry.mode, timing: "weekly" as const, minimum: 0,
      why: entry.why, expected: entry.why, review: entry.review };
}).pipe(commitment));

function sameMeasure(a: Commitment, b: Commitment) {
  return a.modality === b.modality && a.metric === b.metric && a.day === b.day && a.slug === b.slug && a.then === b.then;
}

function conflicts(a: Commitment, b: Commitment) {
  return a.modality === b.modality && (!a.minimum || !b.minimum || (sameMeasure(a, b) && a.timing === b.timing));
}

export function overlappingWeeks(items: readonly Commitment[], weeks: readonly string[], end: string) {
  return weeks.flatMap((week) => {
    const due = items.flatMap((item, ref) => dueInWeek(item, week, end) ? [ref] : []);
    const refs = due.filter((a) => due.some((b) => a !== b && conflicts(items[a]!, items[b]!)));
    return refs.length ? [{ week, refs }] : [];
  });
}

const resolution = z.object({ omit: z.array(z.object({
  ref: z.number().int().nonnegative(), ...dates,
}).strict()).nonempty() }).strict();

// A correction can select between competing rows, never invent a dose,
// remove uncontested work or leave a disputed week without a decision.
export function resolveOverlap(items: readonly Commitment[], weeks: readonly string[], end: string, value: unknown) {
  const parsed = resolution.safeParse(value);
  if (!parsed.success) return null;
  const disputed = overlappingWeeks(items, weeks, end);
  const omitted = new Map<string, Set<number>>();
  for (const { ref, from, until } of parsed.data.omit) {
    const range = weeks.filter((week) => week >= from && week <= until);
    if (!range.length || range[0] !== from || (until !== end && addDaysToYmd(range.at(-1)!, 6) !== until) || until > end) return null;
    for (const week of range) {
      const removed = omitted.get(week) ?? new Set<number>();
      if (removed.has(ref) || !disputed.some((entry) => entry.week === week && entry.refs.includes(ref))) return null;
      removed.add(ref);
      omitted.set(week, removed);
    }
  }
  for (const { week, refs } of disputed) {
    const removed = omitted.get(week);
    const kept = refs.filter((ref) => !removed?.has(ref));
    if (!removed || [...removed].some((ref) => !kept.some((other) => conflicts(items[ref]!, items[other]!)))) return null;
  }
  return items.flatMap((item, ref) => {
    if (![...omitted.values()].some((refs) => refs.has(ref))) return [item];
    const spans: Commitment[] = [];
    for (const week of weeks) {
      if (!dueInWeek(item, week, end) || omitted.get(week)?.has(ref)) continue;
      const until = addDaysToYmd(week, 6) < end ? addDaysToYmd(week, 6) : end;
      const last = spans.at(-1);
      if (last?.until && addDaysToYmd(last.until, 1) === week) last.until = until;
      else spans.push({ ...item, from: week, until });
    }
    return spans;
  });
}

export function strategyErrors(items: readonly Commitment[], weeks: readonly string[], end: string, external: readonly string[],
  returns: readonly { modality: string; weekStart: string }[] = []) {
  const errors = new Set<string>();
  for (const { modality, weekStart } of returns) {
    if (!external.includes(modality) && !items.some((item) => item.modality === modality && item.from && item.until &&
      dueInWeek(item, weekStart, end) && (modality !== "strength" || item.metric !== "minutes"))) errors.add(`return:${modality}`);
  }
  for (const item of items) {
    if (!item.from || !item.until || !weeks.includes(item.from) || item.until > end ||
      (item.until !== end && !weeks.includes(addDaysToYmd(item.until, -6)))) errors.add("dates");
    if (external.includes(item.modality)) errors.add("external");
    if (item.modality === "strength" && ["fullBodySessions", "sessions", "trainingDays"].includes(item.metric) && !item.slotMinutes) errors.add("slot");
    if (JSON.stringify(item).includes("{{")) errors.add("reference");
    if (item.metric === "longestMetres" && item.modality !== "swim") errors.add("distance");
    if (item.metric === "longestMetres" && item.day) errors.add("distanceDay");
    if (item.metric === "minutes" && item.modality === "strength" &&
      !items.some((other) => other.modality === item.modality && other.minimum > 0 && other.metric !== "minutes" &&
        other.from === item.from && other.until === item.until)) errors.add("strengthWork");
  }
  if (overlappingWeeks(items, weeks, end).length) errors.add("overlap");
  return [...errors];
}

/** The programme may add detail but cannot replace a strategy decision with
 * a weaker check or count the same prescription twice. */
export function bindPrescriptions(phases: readonly PhaseIntent[], items: readonly Commitment[]) {
  return phases.map((phase) => {
    const required = items.filter((item) => item.from && item.until && item.from <= phase.until && item.until >= phase.from &&
      (item.timing === "weekly" || item.until <= phase.until));
    if (!items.length) return phase;
    const checks = [...required];
    for (const extra of phase.commitments ?? []) {
      const match = checks.find((item) => sameMeasure(item, extra) && item.timing === extra.timing &&
        item.minimum === extra.minimum && item.sets === extra.sets && item.reps === extra.reps &&
        item.restSeconds === extra.restSeconds &&
        (!extra.slotMinutes || item.slotMinutes === extra.slotMinutes) &&
        (item.from ?? phase.from) <= (extra.from ?? phase.from) && (item.until ?? phase.until) >= (extra.until ?? phase.until));
      if (match) {
        if (extra.tradeoff && !match.tradeoff) checks[checks.indexOf(match)] = { ...match, tradeoff: extra.tradeoff };
        continue;
      }

      checks.push(extra);
    }
    return checks.length ? { ...phase, commitments: checks } : phase;
  });
}

export function prescriptionSummary(items: readonly Commitment[], day: (date: string) => string) {
  return items.flatMap((item) => {
    if (!item.from || !item.until) return [];
    const date = item.timing === "phaseEnd" ? `By ${day(item.until)}` : `${day(item.from)}–${day(item.until)}`;
    const label = `${sportLabel(item.modality)} · ${date}`;
    const n = item.minimum;
    const sessions = n === 1 ? "session" : "sessions";
    const dose = {
      pause: "Pause", optional: "Optional", minutes: `${n} min`, sessions: `${n} ${sessions}`,
      trainingDays: `${n} training ${n === 1 ? "day" : "days"}`, fullBodySessions: `${n} full-body ${sessions}`,
      supportMinutes: `${n} min outside the longest ride`, longRide: `${n} min long ride`,
      longestMetres: `${n.toLocaleString("en-GB")} m longest swim`, movement: `${n} ${sessions}`, sequence: `${n} ${sessions}`,
    }[item.metric];
    const perWeek = item.minimum && item.timing === "weekly" ? " per week" : "";
    const slot = item.slotMinutes ? ` (about ${item.slotMinutes} min each)` : "";
    const work = item.metric === "fullBodySessions" && item.sets ? `, at least ${item.sets} working sets each` : "";
    return [{ label, text: [`${dose}${perWeek}${slot}${work}${item.day ? ` · ${item.day}` : ""}.`, item.why, item.tradeoff, item.review].filter(Boolean).join(" ") }];
  });
}
