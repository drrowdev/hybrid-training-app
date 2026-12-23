import { deltaOf, type DayLabel, type PreviewView } from "@/components/coach/coach-view";
import { addDaysToYmd } from "@/lib/dates";
import type { Revision } from "./accepted-roadmap";
import { SPORT, sportLabel } from "./focus";
import { shortDay, withDays } from "./labels";
import { phaseDirection, planningHorizon } from "./planning-horizon";
import { decisionWarning } from "./coach-decisions";
import { prescriptionSummary } from "./prescriptions";
import { MODALITIES } from "./progression-eval";
import type { StoredSeasonProposal } from "./reply-store";
import type { PreviewRecord } from "./reply-view";
import { readDoses, type PhaseIntent } from "./roadmap-candidate";
import { seasonAccount } from "./season-account";
import { phasesOf } from "./season-state";

type Review = NonNullable<PreviewView["review"]>;

function comparison(record: PreviewRecord, head: Revision | null, day: DayLabel, phases: PhaseIntent[]): Omit<Review, "decisions"> {
  const weeks = (record.ahead ?? []).filter((week) => !week.outline);
  const first = weeks[0];
  if (!first) return { changes: [] };
  const period = `${shortDay(first.weekStart)} – ${shortDay(addDaysToYmd(weeks.at(-1)!.weekStart, 6))}`;
  const weekly: NonNullable<Review["weekly"]> = {};
  const changes: Review["changes"] = [];
  const pairs = weeks.flatMap((week) => {
    const old = head?.skeleton.weeks.find((entry) => entry.weekStart === week.weekStart);
    if (!old || old.total !== week.was) return [];
    weekly[week.weekStart] = MODALITIES.flatMap((key) => {
      const before = old.minutes[key];
      const after = week.minutes[key] ?? 0;
      return before === after ? [] : [{ label: sportLabel(key), before, after, amount: deltaOf(after, before)!.label }];
    });
    return [{ old, week }];
  });

  // Historical proposals retain weekly totals but not the original sport breakdown.
  const sports = pairs.length === weeks.length ? MODALITIES.flatMap((key) => {
    const label = sportLabel(key);
    const dates = pairs.filter(({ old, week }) => old.minutes[key] !== (week.minutes[key] ?? 0)).map(({ week }) => week.weekStart);
    if (!dates.length) return [];
    const before = pairs.reduce((sum, { old }) => sum + old.minutes[key], 0);
    const after = pairs.reduce((sum, { week }) => sum + (week.minutes[key] ?? 0), 0);
    changes.push({ label, before, after, amount: `${deltaOf(after, before)!.label} min` });
    return [{ key, dates, delta: after - before }];
  }).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)) : [];
  if (weeks.every((week) => week.was !== null)) {
    const before = weeks.reduce((sum, week) => sum + week.was!, 0);
    const after = weeks.reduce((sum, week) => sum + week.total, 0);
    changes.push({ label: "Total", before, after, amount: `${deltaOf(after, before)!.label} min` });
  }
  const focus = sports.find(({ delta }) => delta > 0) ?? sports[0];
  if (!focus) return { period, weekly, changes };
  const sport = SPORT[focus.key];
  const lead = focus.delta > 0 ? `More time for ${sport}` : focus.delta < 0 ? `Less time for ${sport}` : `A different weekly split for ${sport}`;
  const matching = phases.flatMap((phase) => focus.dates.some((date) => date >= phase.from && date <= phase.until)
    ? phase.commitments?.filter((item) => item.modality === focus.key) ?? [] : []);
  const firstCheck = matching[0];
  // Legacy drafts have no athlete-facing rationale. Only describe a recurring
  // session target if the same one applies throughout the changed weeks.
  const frequency = matching.find((check) => check.metric === "sessions" && check.timing === "weekly" && !check.day &&
    focus.dates.every((date) => phases.some((phase) => phase.from <= date && phase.until >= date &&
      phase.commitments?.some((item) => item.modality === focus.key && item.metric === "sessions" &&
        item.timing === "weekly" && !item.day && item.minimum === check.minimum))));
  if (focus.delta > 0 && frequency) {
    const reduced = sports.find(({ key, delta }) => delta < 0 && pairs.some(({ old, week }) =>
      (week.minutes[key] ?? 0) < old.minutes[key] && (week.minutes[focus.key] ?? 0) > old.minutes[focus.key]));
    const sessions = `${frequency.minimum} ${sport} ${frequency.minimum === 1 ? "session" : "sessions"}`;
    const budgets = pairs.filter(({ week }) => focus.dates.includes(week.weekStart)).map(({ old }) => old.minutes[focus.key]);
    const low = Math.min(...budgets);
    const high = Math.max(...budgets);
    const observation = `Your plan allows ${low === high ? low : `${low}–${high}`} min a week for ${sessions}.`;
    return {
      period, weekly, changes, lead,
      reason: `${observation} ${reduced ? `I’d trim ${SPORT[reduced.key]} so you don’t have to rush those sessions.` : "I’d give each session more time."}`,
      checkpoint: `After ${shortDay(addDaysToYmd(focus.dates[0]!, 6))}, I’ll check whether you completed ${sessions} and how your performance changed.`,
    };
  }

  return {
    period, weekly, changes, lead,
    ...(firstCheck ? { reason: withDays(firstCheck.why, day) } : {}),
  };
}

/** A time comparison cannot show a change of workout content. Use the
 * checked weeks for distances, and the accepted intent for phase comparisons. */
function trainingChanges(record: PreviewRecord, head: Revision, phases: PhaseIntent[], day: DayLabel, raceSports?: ReadonlyMap<string, string>) {
  const changes = new Map<string, string>();
  const swim = record.differences?.flatMap(({ lines }) => lines.filter((line) => line.startsWith("Longest swim: "))) ?? [];
  if (swim.length) {
    const distances = swim.map((line) => /^Longest swim: .+ → (\d+) m$/.exec(line)?.[1]);
    changes.set("Swimming", distances.every(Boolean)
      ? `Longest swim${swim.length === 1 ? "" : "s"}: ${distances.map((m) => Number(m).toLocaleString("en-GB")).join(" → ")} m.`
      : "The longest swim targets change.");
  }
  const ride = record.differences?.find(({ lines }) => lines.some((line) => line.startsWith("Long ride: ")));
  if (ride) changes.set("Cycling", `Long ride duration changes from ${shortDay(ride.weekStart)}.`);
  const races = new Set<string>();
  for (const phase of phases) {
    const prior = head.intents.filter((old) => old.from <= phase.until && old.until >= phase.from);
    if (!prior.length) continue;
    const focus = phase.raceFocus;
    const from = `From ${shortDay(phase.from)}`;
    if (focus && !races.has(focus.source) && !prior.every((old) => old.raceFocus?.source === focus.source && old.raceFocus.why === focus.why)) {
      const practice = phase.commitments?.filter((item) => item.modality === raceSports?.get(focus.source));
      changes.set(from, withDays(practice?.length === 1 ? practice[0]!.why : focus.why, day));
      races.add(focus.source);
    } else if (!focus && prior.some((old) => old.raceFocus)) {
      changes.set(from, `Race practice changes. ${withDays(phase.objective, day)}`);
    }
    const old = prior.find((entry) => entry.from === phase.from && entry.until === phase.until);
    if (!old) continue;
    if (old.role !== phase.role && !changes.has(from)) changes.set(from, withDays(phase.objective, day));
    if (!changes.has("Swimming") && old.longestSwimMetres !== phase.longestSwimMetres) {
      changes.set("Swimming", `The longest swim target changes from ${shortDay(phase.from)}.`);
    }
    if (!changes.has("Cycling") && old.longRide !== phase.longRide) {
      changes.set("Cycling", `Long ride duration changes from ${shortDay(phase.from)}.`);
    }
    for (const item of phase.commitments ?? []) {
      if (!["sequence", "movement", "fullBodySessions", "trainingDays", "sessions"].includes(item.metric)) continue;
      const label = sportLabel(item.modality);
      // A newly recorded check alone cannot establish a change in an older workout.
      if (changes.has(label) || !old.commitments?.length || old.commitments.some((other) =>
        other.metric === item.metric && other.modality === item.modality && other.slug === item.slug && other.then === item.then &&
        other.day === item.day && other.minimum === item.minimum && other.sets === item.sets && other.reps === item.reps &&
        other.restSeconds === item.restSeconds && other.timing === item.timing)) continue;
      changes.set(label, withDays(item.why, day));
    }
  }
  return [...changes].map(([label, text]) => ({ label, text }));
}

/** Several commitments can describe the same measured shortfall. Keep the
 * amount visible once and retain each explanation in the assessment. */
function groupShortfalls(lines: PreviewRecord["lines"], phases: PhaseIntent[], day: DayLabel) {
  const groups = new Map<string, { line: PreviewRecord["lines"][number]; detail: string }[]>();
  for (const line of lines) {
    if (line.tone !== "warn") continue;
    const match = /^([\d., ]+): (.+?) (Planned: (\d+) of \d+ [^.]+\.) (.+)$/.exec(line.text);
    if (!match) continue;
    const [, when, , amount, value] = match;
    for (const phase of phases) {
      const decision = phase.commitments?.find((item) => {
        const warning = decisionWarning({ decision: item, weekStart: phase.from, value: Number(value), basis: "calculated", status: "partial" });
        return line.text === `${when}: ${withDays(warning, day)}`;
      });
      if (!decision || decision.day || decision.slug || decision.tradeoff) continue;
      const key = `${when} · ${sportLabel(decision.modality)} · ${amount}`;
      const group = groups.get(key) ?? [];
      group.push({ line, detail: withDays(`${decision.why} ${decision.review}`, day) });
      groups.set(key, group);
      break;
    }
  }
  const findings: { label: string; text: string }[] = [];
  const redundant = new Set<PreviewRecord["lines"][number]>();
  for (const [label, group] of groups) {
    if (group.length < 2) continue;
    group[0]!.line.text = label;
    for (const { line } of group.slice(1)) redundant.add(line);
    findings.push({ label, text: [...new Set(group.map(({ detail }) => detail))].join("\n\n") });
  }
  return { lines: lines.filter((line) => !redundant.has(line)), findings };
}

/** Old cards flattened each decision into both a warning and a phase line.
 * Only remove exact, attributable copies; preserve unrelated and dated warnings. */
export function seasonSummary(proposal: StoredSeasonProposal, record: PreviewRecord, head: Revision | null, day: DayLabel, raceSports?: ReadonlyMap<string, string>) {
  const phases = phasesOf(proposal.candidate.phases);
  if (!phases || (!proposal.assessment && !phases.some((phase) => phase.commitments?.length))) return { record };
  const notes = new Set<string>();
  const dated = (value: string) => withDays(value, day);
  const lines = record.lines.map((line) => ({ ...line }));
  const data = comparison(record, head, day, phases);
  // Optional work is part of the rationale, not a scheduling conflict.
  const optional = new Map<string, string[]>();
  for (const note of proposal.candidate.tradeoffs ?? []) {
    const match = /^(\d{4}-\d{2}-\d{2}) · ([^:]+): ([\s\S]+)$/.exec(note);
    if (!match || !phases.some((phase) => phase.from === match[1]) ||
      !MODALITIES.some((key) => sportLabel(key) === match[2])) continue;
    const label = `${match[2]} · ${dated(match[1]!)}`;
    optional.set(label, [...(optional.get(label) ?? []), dated(match[3]!)]);
    notes.add(dated(note));
  }
  for (const phase of phases) {
    const description = lines.find((line) => line.tone === "ok" && dated(line.text).startsWith(`${day(phase.from)} to ${day(phase.until)} — `));
    if (!data.reason) {
      const old = head?.intents.find((item) => item.from === phase.from && item.until === phase.until);
      if (description || (head && phaseDirection(old, phase, head.facts.start))) data.reason = dated(phase.objective);
    }
    for (const item of phase.commitments ?? []) {
      if (item.tradeoff) notes.add(dated(`${item.why} ${item.tradeoff} ${item.review}`));
      if (description) {
        const repeated = dated(`${item.why} ${item.expected} ${item.review}`);
        description.text = dated(description.text).replace(repeated, "").replace(/ {2,}/g, " ").trimEnd();
      }
    }
    if (description?.text.endsWith(" —")) description.text += ` ${dated(phase.objective)}`;
  }
  const grouped = groupShortfalls(lines.filter((line) => line.tone !== "warn" || !notes.has(dated(line.text))), phases, day);
  const promises = [...new Map(phases.flatMap((phase) => phase.commitments ?? [])
    .filter((item) => item.from).map((item) => [JSON.stringify(item), item])).values()];
  grouped.findings.unshift(...prescriptionSummary(promises, day));
  for (const [label, entries] of optional) grouped.findings.push({ label, text: [...new Set(entries)].join("\n\n") });
  const cleaned = { ...record, lines: grouped.lines };
  const limit = head?.statedWeeklyMinutes;
  const outlook = head && planningHorizon(head.facts.start).outlookUntil;
  const decisions: string[] = [];
  if (head && limit !== undefined && !record.blocked) {
    const accepted = seasonAccount(head).doses;
    const doses = readDoses(proposal.candidate.doses ?? head.doses, head.facts).doses;
    for (const { time, event, modality } of seasonAccount({ ...head, doses }).doses) {
      if (time?.minimum === undefined || time.minimum <= limit) continue;
      const previous = accepted.find((entry) => entry.event.date === event.date && entry.modality === modality)?.time?.minimum;
      const reduced = data.changes.some((row) => row.label === sportLabel(modality) && row.before !== undefined && row.after !== undefined && row.after < row.before);
      if (!reduced && previous !== undefined && previous >= time.minimum) continue;
      decisions.push(`${event.name ?? sportLabel(modality)} · ${day(event.date)}: ${outlook && event.date > outlook
        ? "Preparation alongside your other training may exceed your weekly limit."
        : `Estimated preparation and fixed training total ${time.minimum} min a week, above your ${limit} min limit.`}`);
    }
  }
  const content = head ? trainingChanges(record, head, phases, day, raceSports).filter(({ text }) => text !== data.reason) : [];
  return { record: cleaned, review: { ...data, content, findings: grouped.findings, decisions: [...new Set(decisions)] } satisfies Review };
}
