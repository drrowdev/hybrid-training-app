import { deltaOf, type DayLabel, type PreviewView } from "@/components/coach/coach-view";
import { addDaysToYmd } from "@/lib/dates";
import type { Revision } from "./accepted-roadmap";
import { SPORT, sportLabel } from "./focus";
import { withDays } from "./labels";
import { phaseDirection, planningHorizon } from "./planning-horizon";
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
  const period = `${day(first.weekStart)}–${day(addDaysToYmd(weeks.at(-1)!.weekStart, 6))}`;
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
  const summary = sports.slice(0, 2).map(({ key, delta }) => delta === 0
    ? `redistribute ${SPORT[key]} between weeks`
    : `${delta > 0 ? "add" : "cut"} ${Math.abs(delta)} min of ${SPORT[key]}`).join(" and ");
  const matching = sports.slice(0, 2).flatMap(({ key, dates }) => phases.flatMap((phase) =>
    dates.some((date) => date >= phase.from && date <= phase.until)
      ? phase.commitments?.filter((item) => item.modality === key) ?? [] : []))[0];
  return {
    period, weekly, changes,
    ...(summary ? { lead: `${summary[0]!.toUpperCase()}${summary.slice(1)}.` } : {}),
    ...(matching ? { reason: withDays(`${matching.why} Aim: ${matching.expected}`, day), checkpoint: withDays(matching.review, day) } : {}),
  };
}

/** Old cards flattened each decision into both a warning and a phase line.
 * Only remove exact, attributable copies; preserve unrelated and dated warnings. */
export function seasonSummary(proposal: StoredSeasonProposal, record: PreviewRecord, head: Revision | null, day: DayLabel) {
  const phases = phasesOf(proposal.candidate.phases);
  if (!phases || (!proposal.assessment && !phases.some((phase) => phase.commitments?.length))) return { record };
  const notes = new Set<string>();
  const dated = (value: string) => withDays(value, day);
  const lines = record.lines.map((line) => ({ ...line }));
  const data = comparison(record, head, day, phases);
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
  const cleaned = { ...record, lines: lines.filter((line) => line.tone !== "warn" || !notes.has(dated(line.text))) };
  const limit = head?.statedWeeklyMinutes;
  const outlook = head && planningHorizon(head.facts.start).outlookUntil;
  const decisions = head && limit !== undefined && !record.blocked
    ? seasonAccount({ ...head, doses: readDoses(proposal.candidate.doses ?? head.doses, head.facts).doses }).doses.flatMap(({ time, event, modality }) =>
      time?.minimum !== undefined && time.minimum > limit
        ? [`${event.name ?? sportLabel(modality)} · ${day(event.date)}: ${outlook && event.date > outlook
          ? "Preparation alongside your other training may exceed your weekly limit."
          : `Estimated preparation and fixed training total ${time.minimum} min a week, above your ${limit} min limit.`}`] : [])
    : [];
  return { record: cleaned, review: { ...data, decisions: [...new Set(decisions)] } satisfies Review };
}
