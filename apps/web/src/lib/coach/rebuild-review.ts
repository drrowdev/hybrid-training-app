import { addDaysToYmd, daysBetweenYmd } from "../dates";
import { headOf, type AcceptedRoadmap, type Revision } from "./accepted-roadmap";
import { decisionsFor, discretionarySports } from "./coach-decisions";
import type { Conversation } from "./conversation";
import { demandChanged, eventIdOf } from "./events";
import { OFF_MIN_WEEKS } from "./interruption";
import { unavailableShare } from "./limits";
import { revisionForWeek } from "./lived-vs-roadmap";
import type { LoadWeek } from "./load-fusion";
import { DETAIL_WEEKS } from "./planning-horizon";
import { MODALITIES } from "./progression-eval";
import { datedWeeksByModality, SUSTAINED_WINDOW_WEEKS } from "./skeleton-plan";
import { materialWeekGap } from "./week-read";

// A comparison window, not a minimum dose or a restoration schedule.
const PERSISTENT_WEEKS = 2;
const build = (kind: string) => kind === "build" || kind === "return";
const weeklyLimit = (revision: Revision) => revision.statedWeeklyMinutes ?? revision.facts.maxWeeklyMinutes ?? null;

// Keep the pre-break reference through short return weeks. Retire it only
// after a full window back at comparable volume, not on the first session.
function priorWindow(covered: ReturnType<typeof datedWeeksByModality>, modality: typeof MODALITIES[number], short: boolean) {
  const mean = (rows: typeof covered) => Math.round(rows.reduce((sum, row) => sum + row.minutes[modality], 0) / rows.length);
  const window = (end: number) => covered.slice(Math.max(0, end - SUSTAINED_WINDOW_WEEKS), end);
  let anchor: typeof covered | undefined;
  for (let i = 0; i < covered.length; i++) {
    if (!covered[i]!.minutes[modality]) {
      if (!anchor && i && covered[i - 1]!.minutes[modality]) anchor = window(i);
    } else if (anchor) {
      const resumed = window(i + 1);
      if (resumed.length === SUSTAINED_WINDOW_WEEKS && resumed.every((row) => row.minutes[modality] > 0) &&
        (mean(resumed) >= mean(anchor) || !materialWeekGap(mean(resumed), mean(anchor)))) {
        anchor = undefined;
      }
    }
  }
  const before = anchor ?? window(covered.length - Number(short));
  if (before.length !== SUSTAINED_WINDOW_WEEKS || !mean(before)) return null;
  return { from: before[0]!.weekStart, through: addDaysToYmd(before.at(-1)!.weekStart, 6), meanMinutes: mean(before) };
}

function sameGoals(previous: Revision, current: Revision) {
  const pending = (revision: Revision) => revision.facts.events.filter((event) =>
    event.date >= current.facts.start && event.priority !== "C");
  const earlier = pending(previous);
  const now = pending(current);
  return now.length === earlier.length && now.every((event) => earlier.some((prior) =>
    eventIdOf(prior) === eventIdOf(event) && prior.date === event.date && prior.priority === event.priority && prior.goal === event.goal &&
    prior.from === event.from && prior.buildTo === event.buildTo && !demandChanged(prior, event)));
}

/** Compare the same calendar weeks, not a recovery week with an old peak.
 * Keep history as evidence only: a later decision may have been deliberate. */
export function rebuildReview(roadmap: AcceptedRoadmap, history: readonly LoadWeek[], asOf: string, conversation?: Conversation | null) {
  const head = headOf(roadmap);
  const start = head.facts.start;
  const next = head.skeleton.weeks.slice(0, DETAIL_WEEKS);
  if (!next.length) return;
  const earlier = roadmap.revisions.slice(0, -1);
  const comparable = earlier.slice(earlier.findLastIndex((revision) => !sameGoals(revision, head)) + 1);
  const original = comparable[0] ?? head;
  const limit = weeklyLimit(head);
  const rows = datedWeeksByModality(history, asOf).filter((row) => row.weekStart < start);
  // Never bridge missing coverage or count a partial week as a missed week.
  const covered = rows.slice(rows.findLastIndex((row, index) =>
    addDaysToYmd(row.weekStart, 7) !== (rows[index + 1]?.weekStart ?? start)) + 1);
  if (!covered.length) return;
  const recent = covered.slice(-SUSTAINED_WINDOW_WEEKS).map(({ weekStart, minutes }) => {
    const revision = revisionForWeek(roadmap, weekStart);
    const planned = revision?.skeleton.weeks.find((week) => week.weekStart === weekStart);
    return { weekStart, minutes, planned, unavailable: revision?.unavailable ?? [],
      discretionary: discretionarySports(decisionsFor(revision?.intents ?? [], weekStart)) };
  });
  const sports = MODALITIES.flatMap((modality) => {
    if (head.facts.externalPrograms?.some((program) => program.modality === modality)) return [];
    const compare = (revision: Revision) => revision.skeleton.weeks.slice(0, DETAIL_WEEKS).map((week) => {
      const date = week.weekStart;
      const until = revision.facts.focusUntil?.[modality];
      const focus = !until || until >= date ? revision.facts.focus?.[modality] : undefined;
      const due = decisionsFor(revision.intents, date);
      if (focus === "pause" || focus === "maintain" || week.race || unavailableShare(revision.unavailable, modality, date) ||
        discretionarySports(due).has(modality) || due.some((d) => d.modality === modality && d.metric === "pause")) return null;
      const first = original.skeleton.weeks.find((entry) => entry.weekStart === date);
      const planned = week.minutes[modality];
      const initial = first?.minutes[modality];
      const reduced = !!first && !first.race && build(first.kind) && build(week.kind) &&
        (limit === null || first.total <= limit) &&
        planned < first.minutes[modality] && materialWeekGap(planned, first.minutes[modality]);
      return { weekStart: date, kind: week.kind, earlierMinutes: initial ?? null, plannedMinutes: planned, reduced };
    });
    const weeks = compare(head);
    const sustained = (rows: typeof weeks) => rows.some((_, i) => i + PERSISTENT_WEEKS <= rows.length &&
      rows.slice(i, i + PERSISTENT_WEEKS).every((week) => week?.reduced));
    const persistent = sustained(weeks);
    const last = recent.at(-1)!;
    const previous = covered.findLastIndex((row) => row.minutes[modality] > 0);
    const gap = previous < 0 ? 0 : covered.length - previous - 1;
    const expected = last.discretionary.has(modality) ? 0 : last.planned?.minutes[modality] ?? 0;
    const short = last.minutes[modality] < expected && materialWeekGap(last.minutes[modality], expected);
    const absence = unavailableShare(last.unavailable, modality, last.weekStart) > 0;
    const returning = !!weeks[0]?.plannedMinutes && (short || gap >= OFF_MIN_WEEKS || (gap > 0 && (expected > 0 || absence)));
    if (!persistent && !returning) return [];
    // A deload can briefly hide a reduction from the rolling window. Look
    // back across it, but not through a change in the athlete's time limit.
    const prior = comparable.slice(comparable.findLastIndex((revision) => weeklyLimit(revision) !== limit) + 1)
      .findLast((revision) => revision.facts.start < start && revision.facts.start >= recent[0]!.weekStart && sustained(compare(revision)));
    const ongoing = prior && weeks.every((week) => {
        if (!week?.reduced) return true;
        const was = prior.skeleton.weeks.find((item) => item.weekStart === week.weekStart);
        return was && !materialWeekGap(week.plannedMinutes, was.minutes[modality]);
      });
    const check = conversation?.yourEarlierNotes.flatMap((note) => note.decisionReviews ?? [])
      .filter((review) => review.decision.modality === modality && review.action !== "unknown" && review.nextCheck &&
        review.nextCheck.weekStart >= last.weekStart)
      .map((review) => review.nextCheck!.weekStart).sort()[0];
    const due = check === last.weekStart;
    const agreed = decisionsFor(head.intents, start).some((item) => item.modality === modality && item.tradeoff);
    const changed = expected > 0 && (last.minutes[modality] === 0 || materialWeekGap(last.minutes[modality], expected));
    const monitor = !changed && !due && (agreed || check || (persistent && ongoing && !returning));
    return [{
      modality, persistentReduction: persistent, weeksWithoutSportLogged: previous < 0 ? null : gap,
      mode: monitor ? "monitor" : "review", ...(check ? { checkWeek: check } : {}),
      priorWindow: priorWindow(covered, modality, short),
      recent: recent.map(({ weekStart, minutes, planned, unavailable, discretionary }) => ({
        weekStart, plannedMinutes: planned?.minutes[modality] ?? null, loggedMinutes: minutes[modality],
        ...(discretionary.has(modality) ? { optional: true } : {}),
        ...(unavailableShare(unavailable, modality, weekStart) ? { statedAbsence: true } : {}),
      })),
      upcoming: weeks.filter((week) => week !== null),
    }];
  });
  if (!sports.length) return;
  const phase = head.intents.find((item) => item.from <= start && item.until >= start);
  const lower = comparable.findLast((revision) => {
    const cap = weeklyLimit(revision);
    return cap !== null && (limit === null || cap < limit);
  });
  return {
    basis: "derived from dated plans and logged minutes; recovery and tolerance unknown",
    earlierPlanAt: original.at, currentWeeklyLimit: limit,
    ...(lower ? { earlierLowerLimit: { at: lower.at, minutes: weeklyLimit(lower) } } : {}),
    ...(phase ? { phaseEnd: phase.until, remainingWeeks: Math.ceil((daysBetweenYmd(start, phase.until) + 1) / 7) } : {}),
    sports,
  };
}

export const REBUILD_GUIDANCE = "When present, rebuildReview is a comparison, not a target. For monitor, leave a settled decision alone until the check is due unless new feedback, performance or constraints materially change it. Do not repeat the question or proposal. For review, check dated feedback, completed sessions, performance, limits and upcoming events. Missing logs do not establish inactivity; lifting time does not prove stimulus. Neither a past plan nor a phase deadline justifies an immediate return. Decide what to resume or hold and when to reassess. Respect ongoing restrictions, trade-offs and external work. Never make up missed volume. Keep successful progression unchanged; propose changes for approval only when justified.";
