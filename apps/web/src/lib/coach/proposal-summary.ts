import { deltaOf, type DayLabel, type PreviewView } from "@/components/coach/coach-view";
import type { Revision } from "./accepted-roadmap";
import type { Commitment } from "./coach-decisions";
import { sportLabel } from "./focus";
import { withDays } from "./labels";
import { MODALITIES } from "./progression-eval";
import type { StoredSeasonProposal } from "./reply-store";
import type { PreviewRecord } from "./reply-view";
import { seasonAccount } from "./season-account";
import { readDoses } from "./roadmap-candidate";
import { phasesOf } from "./season-state";

type Review = NonNullable<PreviewView["review"]>;

function changeTotals(record: PreviewRecord, head: Revision) {
  const weeks = (record.ahead ?? []).filter((week) => !week.outline && week.was !== null);
  if (!weeks.length) return [];
  const totals = new Map<string, number>();
  for (const week of weeks) {
    const old = head.skeleton.weeks.find((entry) => entry.weekStart === week.weekStart);
    if (!old || old.total !== week.was) return [];
    for (const key of MODALITIES) {
      const label = sportLabel(key);
      totals.set(label, (totals.get(label) ?? 0) + (week.minutes[key] ?? 0) - old.minutes[key]);
    }
    totals.set("Total", (totals.get("Total") ?? 0) + week.total - old.total);
  }
  return [...totals].flatMap(([label, value]) => value || label === "Total" ?
    [{ label, amount: `${deltaOf(value, 0)!.label} min` }] : []);
}

function target(item: Commitment, name?: (slug: string) => string | undefined) {
  const count = `${item.minimum} ${item.minimum === 1 ? "session" : "sessions"}`;
  switch (item.metric) {
    case "sequence":
    case "movement": {
      const movement = name?.(item.slug!) ?? "Exercise prescription";
      const sequence = item.then ? `${movement} → ${name?.(item.then) ?? "next exercise"}` : movement;
      return `${sequence} · ${count}`;
    }
    case "fullBodySessions": return `${item.minimum} full-body ${item.minimum === 1 ? "session" : "sessions"}`;
    case "trainingDays": return `${item.minimum} training ${item.minimum === 1 ? "day" : "days"}`;
    case "minutes": return `${item.minimum} min`;
    case "supportMinutes": return `${item.minimum} min outside the long ride`;
    case "longestMetres": return `${item.minimum.toLocaleString("en")} m workout`;
    case "sessions": return count;
  }
}

/** Old cards flattened each decision into both a warning and a phase line.
 * Only remove exact, attributable copies; preserve unrelated and dated warnings. */
export function seasonSummary(proposal: StoredSeasonProposal, record: PreviewRecord, head: Revision | null, day: DayLabel,
  name?: (slug: string) => string | undefined) {
  const phases = phasesOf(proposal.candidate.phases);
  if (!phases) return { record };
  const notes = new Set<string>();
  const groups = new Map<string, Review["commitments"][number]>();
  const dated = (value: string) => withDays(value, day);
  const lines = record.lines.map((line) => ({ ...line }));
  for (const phase of phases) {
    const dates = `${day(phase.from)}–${day(phase.until)}`;
    const description = lines.find((line) => line.tone === "ok" && dated(line.text).startsWith(`${day(phase.from)} to ${day(phase.until)} — `));
    for (const item of phase.commitments ?? []) {
      if (item.tradeoff) notes.add(dated(`${item.why} ${item.tradeoff} ${item.review}`));
      if (description) {
        const repeated = dated(`${item.why} ${item.expected} ${item.review}`);
        description.text = dated(description.text).replace(repeated, "").replace(/ {2,}/g, " ").trimEnd();
      }
      const { why, expected, tradeoff, review, ...check } = item;
      const progression = item.metric === "longestMetres" || item.metric === "supportMinutes";
      const key = JSON.stringify(progression ? { ...check, minimum: undefined } : check);
      const goal = `${target(item, name)} ${item.timing === "weekly" ? "per week" : "by phase end"}${item.day ? ` · ${item.day}` : ""}`;
      const label = `${sportLabel(item.modality)} · ${item.metric === "longestMetres" ? "Longest workout" : item.metric === "supportMinutes" ? "Supporting rides" : goal}`;
      const group = groups.get(key) ?? { label, periods: [] };
      group.periods.push({ dates: progression ? `${dates} · ${goal}` : dates, why: dated(why), expected: dated(expected), ...(tradeoff ? { tradeoff: dated(tradeoff) } : {}), review: dated(review) });
      groups.set(key, group);
    }
    if (description?.text.endsWith(" —")) description.text += ` ${dated(phase.objective)}`;
  }
  const cleaned = { ...record, lines: lines.filter((line) => line.tone !== "warn" || !notes.has(dated(line.text))) };
  if (!proposal.assessment && !groups.size) return { record: cleaned };
  const limit = head?.statedWeeklyMinutes;
  const decisions = head && limit !== undefined && !record.blocked
    ? seasonAccount({ ...head, doses: readDoses(proposal.candidate.doses ?? head.doses, head.facts).doses }).doses.flatMap(({ time, event, modality }) =>
      time?.minimum !== undefined && time.minimum > limit
        ? [`${event.name ?? sportLabel(modality)} · ${day(event.date)}: Estimated preparation and fixed training exceed your ${limit} min weekly limit. What should take priority?`] : [])
    : [];
  return { record: cleaned, review: { changes: head ? changeTotals(record, head) : [], decisions, commitments: [...groups.values()] } satisfies Review };
}
