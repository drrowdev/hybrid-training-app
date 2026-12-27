import { addDaysToYmd } from "../dates";
import type { AcceptedRoadmap, Revision } from "./accepted-roadmap";
import type { RoadmapState } from "./coach-state";
import { weekChanges } from "./revision-reader";
import { validKeySessions, weeklyAllocations, type PhaseIntent, type RoadmapCandidate, type RoadmapFacts } from "./roadmap-candidate";
import { isCalendarDay } from "./tell";
import { seasonOver, weekAheadStart } from "./note-start";
import { relevantFrom } from "./events";
import { SPORT } from "./focus";
import { MODALITIES } from "./progression-eval";
import { planningHorizon } from "./planning-horizon";
import { commitments, followUps } from "./coach-decisions";
import { EXPLANATION_CHARS } from "./figure";

/** Bound older context, not the reasoning for the proposal being accepted. */
const KEPT_SAYINGS = 30;
function latest(earlier: readonly string[], added: readonly string[] | undefined): string[] {
  const current = new Set(added);
  const history = earlier.filter((line) => !current.has(line));
  return [...history, ...current].slice(-Math.max(KEPT_SAYINGS, current.size));
}

/** The season state once a change is in: the revised roadmap, with what the coach said it changed and assumed added to what it said before. */
export const stateWith = (state: RoadmapState, roadmap: AcceptedRoadmap, candidate: RoadmapCandidate): RoadmapState => ({
  ...state, roadmap, assumptions: latest(state.assumptions, candidate.assumptions), tradeoffs: latest(state.tradeoffs, candidate.tradeoffs),
});

/** Count only detailed weeks, not every difference between two simulations. */
export function scopeLine(head: Revision, now: Revision, moved: readonly { weekStart: string }[] = weekChanges(head.skeleton, now.skeleton, head.facts.start)): string | null {
  return changeScope(now.facts.start, moved);
}

export function changeScope(start: string, moved: readonly { weekStart: string }[]) {
  const { detailUntil } = planningHorizon(start);
  const near = moved.filter((week) => week.weekStart >= start && week.weekStart <= detailUntil);
  const last = near.at(-1);
  const later = moved.some((week) => week.weekStart > detailUntil);
  if (!last) return later ? "Only the longer-term outlook changes." : null;
  return `${near.length} ${near.length === 1 ? "week changes" : "weeks change"}, through ${addDaysToYmd(last.weekStart, 6)}.${later ? " Later phases are provisional." : ""}`;
}

/** What a check of the weeks says begins with its name, as `progression/acute: `; what is said of phases that are not whole does not, and is addressed to the coach. */
export const CHECK_REASON = /^[a-z_]+\/[a-z_]+: /;

export const isRiseWarning = (finding: string): boolean => /\/(?:[a-z_]+_ramp|acute_chronic|load_jump_from_baseline): /.test(finding);

/** Older cards store only text. Match routine comparisons, never a restriction or a reviewer's warning. */
export const routineLoadComparison = (text: string): boolean =>
  /^deload is [\d.]+ h against [\d.]+ h before it, only \d+% lighter; the \d+% guideline is a convention with no source\.$/.test(text)
  || /^First week \d+ min against (?:the last weeks|a recent) \d+ min a week \(\d+%\)\. The 70% guideline is a convention with no source\.$/.test(text)
  || /\d+ min, \d+% above the (?:larger|higher) of the two weeks before(?: \(\d+\))?; the \d+% guideline is a convention with no source\.$/.test(text)
  || /\d+ min is \d+\.\d+ times the mean of the four weeks before \(\d+\); the [\d.]+ guideline reads the four weeks before it, more strictly than the team-sport studies it comes from, which put the week in the four\.$/.test(text);

/** Keep routine volume comparisons in the revision audit, not the athlete's messages. */
export function riseWarnings(now: Revision, options: { before?: Revision; until: string; includeRamps?: boolean }): string[] {
  return now.warnings.flatMap((finding) => {
    if (!isRiseWarning(finding) || options.before?.warnings.includes(finding)) return [];
    if (/^(?:progression\/acute_chronic|audit\/week_ramp): /.test(finding)) return [];
    if (!options.includeRamps && /^progression\/(?:total|strength|run|hyrox|swim|bike)_ramp: /.test(finding)) return [];
    const day = finding.match(/\d{4}-\d{2}-\d{2}/)?.[0];
    if (day ? day < now.facts.start || day >= options.until : !finding.startsWith("audit/load_jump_from_baseline:")) return [];
    let text = finding.replace(CHECK_REASON, "");
    for (const key of MODALITIES) text = text.replace(`: ${key} `, `: ${SPORT[key]} `);
    return [text];
  });
}

/** A redraw keeps an active season's baseline. A successor starts with current training and future events. */
export function seasonContext(head: Revision, today: string) {
  const fresh = seasonOver(head, today);
  const start = fresh ? weekAheadStart(today) : head.facts.start;
  const events = (rows: RoadmapFacts["events"]) => rows.filter((event) => relevantFrom(event, start) && (!fresh || relevantFrom(event, today)));
  return { fresh, start, events, facts: (now: RoadmapFacts): RoadmapFacts => ({
    ...(fresh ? now : redrawFacts(now, head.facts)), start, events: events(now.events),
  }) };
}

export const redrawFacts = (now: RoadmapFacts, head: RoadmapFacts): RoadmapFacts => ({
  ...now,
  // The weeks the season was worked out from, with no more classes in them than the athlete has now.
  recent: now.classes === undefined ? head.recent : head.recent.map((week) => ((week.mobility ?? 0) > now.classes! ? { ...week, mobility: now.classes } : week)),
  ...(head.level ? { level: head.level } : {}),
});

const MAX_ID_CHARS = 80;

/** Use the same budget when reading the writer and the saved proposal.
 * Never cut off a qualification, or cite an explanation we did not keep. */
export function sayingsOf(value: unknown, render: (text: string, index: number) => string | undefined = (text) => text): string[] {
  const kept: string[] = [];
  if (!Array.isArray(value)) return kept;
  for (const line of value) {
    if (typeof line !== "string" || !line.trim()) continue;
    const text = render(line, kept.length);
    if (text && text.length <= EXPLANATION_CHARS && !/[{}]/.test(text)) kept.push(text);
  }
  return kept;
}

const isRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The phases of a season the model wrote or that were kept, when every one of them is a phase in shape: text for what is text, days that are on the calendar, and minutes that are numbers. Whether they are a
 * season is for the checks of a revision. Keep the objective intact: a condition at the end can change what the athlete is agreeing to.
 */
export function phasesOf(value: unknown): PhaseIntent[] | null {
  if (!Array.isArray(value)) return null;
  const phases: PhaseIntent[] = [];
  for (const phase of value) {
    if (!isRow(phase) || typeof phase["id"] !== "string" || typeof phase["role"] !== "string" || typeof phase["objective"] !== "string") return null;
    if (typeof phase["from"] !== "string" || !isCalendarDay(phase["from"]) || typeof phase["until"] !== "string" || !isCalendarDay(phase["until"])) return null;
    if (!validKeySessions({ ...phase, from: phase.from, until: phase.until })) return null;
    if (!isRow(phase["targets"]) || !Object.values(phase["targets"]).every((minutes) => typeof minutes === "number" && Number.isFinite(minutes))) return null;
    const checks = commitments.optional().safeParse(phase.commitments);
    const reviews = followUps.optional().safeParse(phase.followUps);
    if (!checks.success || !reviews.success || !weeklyAllocations.optional().safeParse(phase.weekly).success) return null;
    phases.push({ ...phase, ...(checks.data ? { commitments: checks.data } : {}), ...(reviews.data ? { followUps: reviews.data } : {}),
      id: phase["id"].slice(0, MAX_ID_CHARS) } as unknown as PhaseIntent);
  }
  return phases;
}
