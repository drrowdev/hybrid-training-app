import { deltaOf, type DayLabel, type PreviewView } from "@/components/coach/coach-view";
import { addDaysToYmd, mondayOfYmd } from "@/lib/dates";
import type { Revision } from "./accepted-roadmap";
import { SPORT, sportLabel } from "./focus";
import { shortDay, withDays } from "./labels";
import { accountedWeek, detailPhases, phaseDirection, planningHorizon } from "./planning-horizon";
import { decisionsFor, decisionTarget, isFrequency, isFullBody, type Commitment } from "./coach-decisions";
import { sharedSeedCatalog } from "./seed-catalog";
import { readableSlug } from "./layout-detail";
import { loggedMinutesByModality } from "./skeleton-plan";
import type { LoadWeek } from "./load-fusion";
import { MODALITIES } from "./progression-eval";
import type { StoredSeasonProposal } from "./reply-store";
import type { PreviewRecord } from "./reply-view";
import type { PhaseIntent } from "./roadmap-candidate";
import { phasesOf } from "./season-state";

type Review = NonNullable<PreviewView["review"]>;

export function allocationSummary(budgets: readonly { sport: string; delta: number }[]) {
  const list = new Intl.ListFormat("en-GB");
  const more = list.format(budgets.filter((item) => item.delta > 0).map((item) => item.sport));
  const less = list.format(budgets.filter((item) => item.delta < 0).map((item) => item.sport));
  if (more && less) return `Set aside more time for ${more} and less for ${less}.`;
  if (more) return `Set aside more time for ${more}.`;
  if (less) return `Reduce the time set aside for ${less}.`;
  if (budgets.length) return `Redistribute ${list.format(budgets.map((item) => item.sport))} across the weeks.`;
  return null;
}

export function savedAllocationLead(review: Review, head: Revision) {
  return allocationSummary(MODALITIES.flatMap((key) => {
    const row = review.changes.find((entry) => entry.label === sportLabel(key));
    if (!row || row.before === undefined || row.after === undefined || head.facts.externalPrograms?.some((entry) => entry.modality === key)) return [];
    return [{ sport: SPORT[key], delta: row.after - row.before }];
  }));
}

function comparison(record: PreviewRecord, head: Revision | null, phases: PhaseIntent[]): Review {
  const weeks = (record.ahead ?? []).filter((week) => !week.outline);
  const first = weeks[0];
  if (!first) return { changes: [] };
  const period = `${shortDay(first.weekStart)} – ${shortDay(addDaysToYmd(weeks.at(-1)!.weekStart, 6))}`;
  const weekly: NonNullable<Review["weekly"]> = {};
  const changes: Review["changes"] = [];
  const pairs = weeks.flatMap((week) => {
    const snapshot = record.completed?.weekStart === week.weekStart ? record.completed : undefined;
    const accepted = head?.skeleton.weeks.find((entry) => entry.weekStart === week.weekStart);
    if (!accepted) return [];
    const old = snapshot ? accountedWeek(accepted.minutes, snapshot.minutes) : accepted;
    if (old.total !== week.was) return [];
    weekly[week.weekStart] = MODALITIES.flatMap((key) => {
      const before = old.minutes[key];
      const after = week.minutes[key] ?? 0;
      return before === after ? [] : [{ label: sportLabel(key), before, after, amount: deltaOf(after, before)!.label }];
    });
    return [{ old, week, accepted }];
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
  const date = focus.dates[0]!;
  const change = pairs.find(({ week }) => week.weekStart === date);
  const matching = decisionsFor(phases, date).filter((item) => item.modality === focus.key && !item.day);
  const fullBody = matching.find((item) => isFullBody(item.metric));
  if (change && fullBody?.slotMinutes && change.accepted.minutes[focus.key] < fullBody.minimum * fullBody.slotMinutes && (change.week.minutes[focus.key] ?? 0) >= fullBody.minimum * fullBody.slotMinutes) {
    const sessions = fullBody.minimum === 1 ? "session" : "sessions";
    return { period, weekly, changes, lead, reason: `Your current plan allows ${change.accepted.minutes[focus.key]} min for ${sport} in the week of ${shortDay(date)}. The proposal makes room for ${fullBody.minimum} full-body ${sessions} at an estimated ${fullBody.slotMinutes} min${fullBody.minimum > 1 ? " each" : ""}.` };
  }
  // Legacy drafts have no athlete-facing rationale. Only describe a recurring
  // session target if the same one applies throughout the changed weeks.
  const frequency = matching.find((check) => check.metric === "sessions" && check.timing === "weekly" &&
    focus.dates.every((date) => decisionsFor(phases, date).some((item) => item.modality === focus.key && item.metric === "sessions" &&
      item.timing === "weekly" && !item.day && item.minimum === check.minimum)));
  if (focus.delta > 0 && frequency) {
    const reduced = sports.find(({ key, delta }) => delta < 0 && pairs.some(({ old, week }) =>
      (week.minutes[key] ?? 0) < old.minutes[key] && (week.minutes[focus.key] ?? 0) > old.minutes[focus.key]));
    const sessions = `${frequency.minimum} ${sport} ${frequency.minimum === 1 ? "session" : "sessions"}`;
    const budgets = pairs.filter(({ week }) => focus.dates.includes(week.weekStart)).map(({ accepted }) => accepted.minutes[focus.key]);
    const low = Math.min(...budgets);
    const high = Math.max(...budgets);
    const observation = `Your plan allows ${low === high ? low : `${low}–${high}`} min a week for ${sessions}.`;
    return {
      period, weekly, changes, lead,
      reason: `${observation} ${reduced ? `I’d trim ${SPORT[reduced.key]} so you don’t have to rush those sessions.` : "I’d give each session more time."}`,
      checkpoint: `After ${shortDay(addDaysToYmd(focus.dates[0]!, 6))}, I’ll check whether you completed ${sessions} and how your performance changed.`,
    };
  }

  return { period, weekly, changes, lead };
}

/** Older proposals have no sport explanations. Compare the first changed
 * week with the record rather than inventing coach intent from exercise checks. */
export function savedComparisons(review: Review, load: readonly LoadWeek[], today: string) {
  const history = load.filter((week) => !week.unavailable).map((week) => ({ weekStart: week.weekStart, minutes: loggedMinutesByModality(week) }));
  return MODALITIES.flatMap((key) => {
    const label = sportLabel(key);
    const first = Object.entries(review.weekly ?? {}).find(([, rows]) => rows.some((row) => row.label === label));
    if (!first) return [];
    const [date, rows] = first;
    const row = rows.find((entry) => entry.label === label)!;
    const logged = history.findLast((week) => week.minutes[key] > 0 && week.weekStart <= date &&
      (week.weekStart === date || addDaysToYmd(week.weekStart, 6) < today));
    const when = `the week of ${shortDay(date)}`;
    if (logged?.weekStart === date && logged.minutes[key] === row.after) {
      return [{ label, text: `You’ve already logged ${row.after} min for ${when}. That covers the proposed total.` }];
    }
    if (logged && logged.minutes[key] === row.after) {
      return [{ label, text: `The proposed ${row.after} min for ${when} matches what you logged in the week of ${shortDay(logged.weekStart)}.` }];
    }
    const previous = logged ? ` You logged ${logged.minutes[key]} min in the week of ${shortDay(logged.weekStart)}.` : "";
    return [{ label, text: `For ${when}, the proposal changes ${row.before} min to ${row.after} min.${previous}` }];
  });
}

/** A time comparison cannot show a change of workout content. Use the
 * checked weeks for distances, and the accepted intent for phase comparisons. */
function trainingChanges(record: PreviewRecord, head: Revision, phases: PhaseIntent[], day: DayLabel) {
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
      changes.set(from, withDays(focus.why, day));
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
      if (!isFrequency(item.metric) && item.metric !== "sequence" && item.metric !== "movement") continue;
      const label = sportLabel(item.modality);
      // A newly recorded check alone cannot establish a change in an older workout.
      if (changes.has(label) || !old.commitments?.length || old.commitments.some((other) =>
        other.metric === item.metric && other.modality === item.modality && other.slug === item.slug && other.then === item.then &&
        other.day === item.day && other.minimum === item.minimum && other.sets === item.sets && other.reps === item.reps &&
        other.restSeconds === item.restSeconds && other.timing === item.timing &&
        other.trainingDay === item.trainingDay && other.loadKg === item.loadKg &&
        JSON.stringify(other.setPlan) === JSON.stringify(item.setPlan))) continue;
      changes.set(label, withDays(phase.objective, day));
    }
  }
  // A positive allocation is not a commitment. Include unchanged weeks,
  // not just the weeks whose totals moved in the comparison.
  const { detailUntil } = planningHorizon(head.facts.start);
  const optional = new Map<string, Set<string>>();
  for (const week of head.skeleton.weeks) {
    if (week.weekStart < head.facts.start || week.weekStart > detailUntil) continue;
    const proposed = record.ahead?.find((item) => item.weekStart === week.weekStart && !item.outline);
    for (const { modality, metric } of decisionsFor(phases, week.weekStart)) {
      if (metric !== "optional" || head.facts.externalPrograms?.some((entry) => entry.modality === modality)) continue;
      const minutes = (proposed ?? week).minutes[modality] ?? 0;
      if (minutes <= (record.completed?.weekStart === week.weekStart ? record.completed.minutes[modality] ?? 0 : 0)) continue;
      const label = sportLabel(modality);
      const weeks = optional.get(label) ?? new Set<string>();
      weeks.add(week.weekStart);
      optional.set(label, weeks);
    }
  }
  for (const [label, weeks] of optional) {
    const note = `Optional in the ${weeks.size === 1 ? "week" : "weeks"} of ${[...weeks].map(day).join(", ")}.`;
    changes.set(label, [changes.get(label), note].filter(Boolean).join(" "));
  }
  return [...changes].map(([label, text]) => ({ label, text }));
}

function workoutTarget(item: Commitment) {
  if (!item.slug) return decisionTarget(item);
  const name = (slug: string) => sharedSeedCatalog().find((entry) => entry.slug === slug)?.displayName ?? readableSlug(slug);
  const movement = item.then ? `${name(item.slug)} then ${name(item.then)}` : name(item.slug);
  return [movement, item.trainingDay ? `training day ${item.trainingDay}` : item.day,
    item.minimum > 1 ? `${item.minimum} sessions` : null,
    item.setPlan?.map(({ reps, loadKg }) => `${reps} ${reps === 1 ? "rep" : "reps"}${loadKg ? ` at ${loadKg} kg` : ""}`).join(", "),
    item.sets ? `${item.sets} ${item.sets === 1 ? "set" : "sets"}` : null,
    item.reps ? `${item.reps} ${item.reps === 1 ? "rep" : "reps"}` : null, item.loadKg ? `${item.loadKg} kg` : null,
    item.restSeconds !== undefined ? `${item.restSeconds} s rest` : null].filter(Boolean).join(" · ");
}

/** Keep planning checks in the saved proposal, not in the athlete's review. */
export function seasonSummary(proposal: StoredSeasonProposal, record: PreviewRecord, head: Revision | null, day: DayLabel) {
  // Material checks belong to the stored approval record, not the conversation.
  const lines = record.lines.filter((line) => line.tone !== "warn").map((line) => ({ ...line }));
  const cleaned = { ...record, lines };
  const parsed = phasesOf(proposal.candidate.phases);
  if (!parsed || (!proposal.adjustment && !proposal.assessment && !parsed.some((phase) => phase.commitments?.length))) return { record: cleaned };
  const start = head?.facts.start ?? mondayOfYmd(proposal.createdAt.slice(0, 10));
  const phases = detailPhases(parsed, start);
  const dated = (value: string) => withDays(value, day);
  const data = comparison(record, head, phases);
  for (const phase of phases) {
    const description = lines.find((line) => line.tone === "ok" && dated(line.text).startsWith(`${day(phase.from)} to ${day(phase.until)} — `));
    if (!data.reason) {
      const old = head?.intents.find((item) => item.from === phase.from && item.until === phase.until);
      if (description || (head && phaseDirection(old, phase, head.facts.start))) data.reason = dated(phase.objective);
    }
    for (const item of phase.commitments ?? []) {
      if (description) {
        const repeated = dated(`${item.why} ${item.expected} ${item.review}`);
        description.text = dated(description.text).replace(repeated, "").replace(/ {2,}/g, " ").trimEnd();
      }
    }
    if (description?.text.endsWith(" —")) description.text += ` ${dated(phase.objective)}`;
  }
  const content = head ? trainingChanges(record, head, phases, day).filter(({ text }) => text !== data.reason) : [];
  if (proposal.adjustment) {
    if (!proposal.because.athleteSaid) data.lead = dated(proposal.adjustment.summary);
    const targets = new Map<string, string[]>();
    for (const item of proposal.adjustment.commitments) {
      const label = `${sportLabel(item.modality)} · ${shortDay(item.from!)} – ${shortDay(item.until!)}`;
      const target = `${item.timing === "phaseEnd" ? "By the end: " : ""}${workoutTarget(item)}`;
      targets.set(label, [...(targets.get(label) ?? []), target]);
    }
    for (const [label, rows] of targets) content.push({ label, text: rows.join("; ") });
    data.checkpoint = proposal.adjustment.followUps.map(({ weekStart, modality, criterion }) =>
      `${sportLabel(modality)} · Week of ${day(weekStart)}: ${dated(criterion)}`).join("\n\n");
  }
  return { record: cleaned, review: { ...data, content } satisfies Review };
}
