import { isISODate } from "@hta/domain";
import { z } from "zod";
import { addDaysToYmd } from "../dates";
import { commitment, decisionFields, decisionModalities, decisionsFor, decisionTarget, dueInWeek, fullBodyMetrics, isFrequency, isFullBody, redundantFrequency, type Commitment, type DecisionCheck } from "./coach-decisions";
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

const words = z.string().trim().min(1);
const rationale = z.object({ why: words, expected: words, review: words, tradeoff: words.nullable() }).strict();
const strengthFrequency = z.union([
  z.object({ coverage: z.enum(["fullBody", "unrestricted"]), metric: z.enum(["trainingDays", "sessions"]) }).passthrough(),
  z.object({ defer: words }).strict(),
]);
const group = z.object({
  ...dates, modality: z.enum(decisionModalities),
  rationale, frequency: strengthFrequency.optional(),
  checks: z.array(z.record(z.string(), z.unknown())),
}).strict();

// Expand once at the boundary. Every measurement still passes the same
// metric, timing, slot and date checks as an individually written promise.
export const groupedPrescriptions = z.array(z.union([group, exception])).transform((groups, ctx) => {
  const rows: unknown[] = [];
  for (const entry of groups) {
    if ("mode" in entry) {
      rows.push(entry);
      continue;
    }
    const { from, until, modality, frequency } = entry;
    // Older groups carried frequency inside checks. New strength groups
    // decide it independently, even when the main change is time.
    const known = frequency && "metric" in frequency;
    const inline = entry.checks.some(({ metric }) => typeof metric === "string" && isFrequency(metric));
    const missing = modality === "strength" && !frequency && !inline && entry.checks.some(({ metric }) => metric === "minutes");
    if (missing || (!known && !entry.checks.length) || (frequency && (modality !== "strength" || inline))) {
      ctx.addIssue({ code: "custom", message: "Invalid frequency or empty prescription" });
      return z.NEVER;
    }
    const rationale = frequency && "defer" in frequency
      ? { ...entry.rationale, why: `${entry.rationale.why} ${frequency.defer}` } : entry.rationale;
    for (const { slotMinutes = null, ...check } of known ? [frequency, ...entry.checks] : entry.checks) {
      if (["modality", "from", "until", "rationale"].some((key) => Object.hasOwn(check, key))) {
        ctx.addIssue({ code: "custom", message: "Invalid grouped check" });
        return z.NEVER;
      }
      rows.push({ from, until, slotMinutes, check: { ...check, modality, rationale } });
    }
  }
  return rows;
}).pipe(prescriptions);

/** Preserve measurement order and share identical explanations across phases. */
export function sharedReasons() {
  const reasons: z.infer<typeof rationale>[] = [];
  const refs = new Map<string, number>();
  const encode = ({ why, expected, review, tradeoff, ...measure }: Commitment) => {
    const reason = { why, expected, review, tradeoff: tradeoff ?? null };
    const key = JSON.stringify(reason);
    let reasonRef = refs.get(key);
    if (reasonRef === undefined) {
      reasonRef = reasons.push(reason) - 1;
      refs.set(key, reasonRef);
    }
    return { ...measure, reasonRef };
  };
  return { reasons, encode };
}

export function restoreReasons(phases: unknown[], value: unknown) {
  const reasons = z.array(rationale).safeParse(value);
  if (!reasons.success) return null;
  const phase = z.object({ commitments: z.array(z.object({ reasonRef: z.number().int().nonnegative() }).passthrough()).optional() }).passthrough();
  const parsed = z.array(phase).safeParse(phases);
  if (!parsed.success) return null;
  const restored = [];
  for (const entry of parsed.data) {
    if (!entry.commitments) { restored.push(entry); continue; }
    const checks: Commitment[] = [];
    for (const { reasonRef, ...measure } of entry.commitments) {
      const reason = reasons.data[reasonRef];
      if (!reason || ["why", "expected", "review", "tradeoff", "rationale"].some((key) => Object.hasOwn(measure, key))) return null;
      const check = wireCommitment.safeParse({ ...measure, rationale: reason });
      if (!check.success) return null;
      checks.push(check.data);
    }
    restored.push({ ...entry, commitments: checks });
  }
  return restored;
}

function validRange(item: Commitment, weeks: readonly string[], end: string) {
  return !!item.from && !!item.until && weeks.includes(item.from) && item.until <= end &&
    (item.until === end || weeks.includes(addDaysToYmd(item.until, -6)));
}

/** Merge only overlapping ranges with the same dose, qualifiers and rationale.
 * JSONB reorders keys; parse into schema order before comparing. */
export function distinctPrescriptions(items: readonly Commitment[], weeks: readonly string[], end: string) {
  const merged: Commitment[] = [];
  const ranges = new Map<string, (Commitment & { from: string; until: string })[]>();
  for (const item of items) {
    const { from, until, ...fields } = commitment.parse(item);
    // Never let a valid range absorb an invalid boundary before validation.
    if (!from || !until || !validRange(item, weeks, end)) { merged.push(item); continue; }
    const { why, ...dose } = fields;
    const key = JSON.stringify([dose, fields.timing === "phaseEnd" ? until : null]);
    const peers = ranges.get(key) ?? [];
    const matches = peers.filter((peer) => peer.from <= until && peer.until >= from &&
      (peer.why === why || (peer.from === from && peer.until === until)));
    const first = matches[0];
    if (!first) {
      const copy = { ...item, from, until };
      merged.push(copy);
      ranges.set(key, [...peers, copy]);
      continue;
    }
    if (first.why !== why) first.why = `${first.why} ${why}`;
    first.from = [from, ...matches.map((peer) => peer.from)].sort()[0]!;
    first.until = [until, ...matches.map((peer) => peer.until)].sort().at(-1)!;
    for (const duplicate of matches.slice(1)) {
      merged.splice(merged.indexOf(duplicate), 1);
      peers.splice(peers.indexOf(duplicate), 1);
    }
  }
  return merged;
}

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
  return omitWeeks(items, weeks, end, (_, week, ref) => !!omitted.get(week)?.has(ref));
}

function omitWeeks(items: readonly Commitment[], weeks: readonly string[], end: string,
  omit: (item: Commitment, week: string, ref: number) => boolean) {
  return items.flatMap((item, ref) => {
    if (!weeks.some((week) => dueInWeek(item, week, end) && omit(item, week, ref))) return [item];
    const spans: Commitment[] = [];
    for (const week of weeks) {
      if (!dueInWeek(item, week, end) || omit(item, week, ref)) continue;
      const until = addDaysToYmd(week, 6) < end ? addDaysToYmd(week, 6) : end;
      const last = spans.at(-1);
      if (last?.until && addDaysToYmd(last.until, 1) === week) last.until = until;
      else spans.push({ ...item, from: week, until });
    }
    return spans;
  });
}

const weekMetrics = ["sessions", "trainingDays", ...fullBodyMetrics, "minutes", "longestMetres", "longRide", "supportMinutes", "optional", "pause"] as const;
export const weekDecision = z.object({
  modality: z.enum(decisionModalities), weekStart: z.string().date(), metric: z.enum(weekMetrics),
  minimum: z.number().int().nonnegative().safe(),
  day: decisionFields.shape.day,
}).strict().refine(({ modality, metric, minimum }) => {
  if ((metric === "optional" || metric === "pause") !== (minimum === 0)) return false;
  if (isFullBody(metric)) return modality === "strength" && (metric !== "fullBodyDays" || minimum <= 7);
  if (metric === "longestMetres") return modality === "swim";
  if (metric === "supportMinutes" || metric === "longRide") return modality === "bike";
  if (metric === "trainingDays") return minimum <= 7;
  return true;
});
type WeekDecision = z.infer<typeof weekDecision>;
type Coverage = { modality: string; weekStart: string } | WeekDecision;

function matches(item: Commitment, decision: WeekDecision) {
  return item.metric === decision.metric && item.minimum === decision.minimum && (!decision.day || decision.day === item.day);
}

/** Select a summary only after resolving conflicts. All measures still bind. */
export function primaryDecisions(items: readonly Commitment[], weeks: readonly string[], end: string) {
  return weeks.flatMap((weekStart) => {
    const primary = new Map<string, WeekDecision>();
    for (const item of items) {
      if (!dueInWeek(item, weekStart, end)) continue;
      const { modality, metric, minimum, day } = item;
      const prior = primary.get(modality);
      if (prior && (!prior.day || day)) continue;
      const row = weekDecision.safeParse({ modality, metric, minimum, weekStart, ...(day ? { day } : {}) });
      if (row.success) primary.set(modality, row.data);
    }
    return [...primary.values()];
  });
}

/** Read back the selected programme, including any compromise introduced
 * during correction. Never reconstruct a dose from the strategy's prose. */
export function decisionSections(phases: readonly PhaseIntent[], entries: readonly WeekDecision[], gaps: readonly DecisionCheck[] = [],
  weeks: readonly string[] = [], external: readonly string[] = []) {
  // The strategy is a contract; programme-only detail is not another gate.
  for (const entry of entries) {
    const due = decisionsFor(phases, entry.weekStart).filter((item) => item.modality === entry.modality);
    const required = due.find((item) => matches(item, entry));
    if (!required || due.some((item) => item !== required && conflicts(item, required))) return null;
  }
  const groups = new Map<Commitment["modality"], {
    rows: Map<string, string[]>; reasons: Set<string>; triggers: Set<string>; tradeoffs: Map<string, Set<string>>;
  }>();
  const dates = [...new Set([...weeks, ...entries.map((entry) => entry.weekStart)])].sort();
  for (const weekStart of dates) {
    const due = decisionsFor(phases, weekStart);
    for (const decision of due) {
      if (external.includes(decision.modality) || decision.metric === "sequence" || decision.metric === "movement") continue;
      if (!weeks.length && !entries.some((entry) => entry.weekStart === weekStart && entry.modality === decision.modality && matches(decision, entry))) continue;
      const group = groups.get(decision.modality) ?? { rows: new Map<string, string[]>(), reasons: new Set<string>(),
        triggers: new Set<string>(), tradeoffs: new Map<string, Set<string>>() };
      groups.set(decision.modality, group);
      group.reasons.add(decision.why);
      if (decision.tradeoff) {
        const dates = group.tradeoffs.get(decision.tradeoff) ?? new Set<string>();
        group.tradeoffs.set(decision.tradeoff, dates.add(weekStart));
      }
      if (decision.metric === "optional") group.triggers.add(decision.review);
      if (redundantFrequency(decision, due)) continue;
      if (decision.metric === "minutes" && !decision.day && decision.timing === "weekly" &&
        due.some((other) => sameMeasure(other, decision) && other.timing === "weekly" && other.minimum > decision.minimum)) continue;
      const short = gaps.some((gap) => gap.basis === "calculated" && gap.weekStart === weekStart && sameMeasure(gap.decision, decision) &&
        gap.decision.minimum === decision.minimum);
      const milestone = decision.timing === "phaseEnd" ? "Milestone: " : "";
      const target = `${short ? "Target not met: " : ""}${milestone}${decisionTarget(decision)}.${decision.metric === "optional" ? ` ${decision.review}` : ""}`;
      group.rows.set(target, [...new Set([...(group.rows.get(target) ?? []), weekStart])]);
    }
  }
  return [...groups].map(([modality, { rows, reasons, triggers, tradeoffs }]) => ({
    modality, label: sportLabel(modality), reason: [[...reasons].join(" "),
      ...[...tradeoffs].map(([text, dates]) => `${[...dates].join(", ")}: ${text}`)].join("\n\n"), triggers: [...triggers],
    targets: [...rows].map(([target, dates]) =>
      `${dates.length === 1 ? "Week" : "Weeks"} of ${dates.join(", ")}: ${target}`).join("\n"),
  }));
}

/** The writer cannot downgrade a prescribed week. Leave a gap for the
 * coverage repair, preserving optional weeks either side of it. */
export function alignWeeklyDecisions(items: readonly Commitment[], weeks: readonly string[], end: string, required: readonly WeekDecision[]) {
  if (!required.length) return items;
  return omitWeeks(items, weeks, end, (item, week) => validRange(item, weeks, end) &&
    required.some((entry) => entry.modality === item.modality && entry.weekStart === week &&
      (!item.minimum || !entry.minimum || (entry.metric === item.metric && !item.day)) && !matches(item, entry)));
}

export function missingCoverage(items: readonly Commitment[], end: string, external: readonly string[],
  returns: readonly Coverage[] = []) {
  const missing: { modality: string; weekStart: string; issue: string }[] = [];
  for (const entry of returns) {
    const { modality, weekStart } = entry;
    if (!external.includes(modality) && !items.some((item) => item.modality === modality && item.from && item.until &&
      dueInWeek(item, weekStart, end) && (!("metric" in entry) || matches(item, entry)))) {
      if (!missing.some((gap) => gap.modality === modality && gap.weekStart === weekStart))
        missing.push({ modality, weekStart, issue: `return:${modality}` });
    }
  }
  return missing;
}

export function strategyErrors(items: readonly Commitment[], weeks: readonly string[], end: string, external: readonly string[],
  returns: readonly Coverage[] = []) {
  const errors = new Set(missingCoverage(items, end, external, returns).map((gap) => gap.issue));
  for (const item of items) {
    if (!validRange(item, weeks, end)) errors.add("dates");
    if (external.includes(item.modality)) errors.add("external");
    if (JSON.stringify(item).includes("{{")) errors.add("reference");
    if (item.metric === "longestMetres" && item.modality !== "swim") errors.add("distance");
    if (item.metric === "longestMetres" && item.day) errors.add("distanceDay");
  }
  if (overlappingWeeks(items, weeks, end).length) errors.add("overlap");
  return [...errors];
}

/** The programme may add detail but cannot replace a strategy decision with
 * a weaker check or count the same prescription twice. */
export function bindPrescriptions(phases: readonly PhaseIntent[], items: readonly Commitment[], inherited: readonly PhaseIntent[] = []) {
  return phases.map((phase) => {
    const required = items.filter((item) => item.from && item.until && item.from <= phase.until && item.until >= phase.from &&
      (item.timing === "weekly" || item.until <= phase.until));
    if (!items.length) return phase;
    const checks = [...required];
    let extras = phase.commitments ?? [];
    if (required.length && extras.length) {
      const kept = inherited.includes(phase);
      const weeks: string[] = [];
      for (let week = phase.from; week <= phase.until; week = addDaysToYmd(week, 7)) weeks.push(week);
      const superseded = (extra: Commitment, week: string) => required.some((item) =>
        dueInWeek(item, week, phase.until) && item.modality === extra.modality &&
        (!item.minimum || (kept && (conflicts(item, extra) || sameMeasure(item, extra)))));
      // A broad programme check may span an exception. Never erase a new
      // promise entirely: a direct contradiction still needs correction.
      extras = extras.flatMap((extra) => {
        if (!kept && !weeks.some((week) => dueInWeek(extra, week, phase.until) && !superseded(extra, week))) return [extra];
        return omitWeeks([extra], weeks, phase.until, superseded);
      });
    }
    for (const extra of extras) {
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
