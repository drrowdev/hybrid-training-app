import type { Revision } from "./accepted-roadmap";
import type { EventKind, TrainingEvent } from "./events";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import type { Reconciliation } from "./roadmap-candidate";

/** How far a plan has to fall short of what was asked before it is said: the same ten minutes the reconciliation itself records. */
const SHORT_BY = 10;

type Cause = Reconciliation["because"];
/** Where a plan peaks against what the coach asked for it, and what held it back. */
export type Shortfall = { asked: number; reaches: number; week: string; because: Cause };
export type EventTakes = { name?: string; date: string; kind: EventKind; minutes: number; basis: NonNullable<TrainingEvent["minutesBasis"]> | "unknown" };

/**
 * What a season reaches, set against what the coach asked of it and against what its events ask: the busiest week of each modality, the longest
 * ride, and the time each event is estimated to take. Counted from the revision, never from what the coach said about it, so that the athlete is
 * told what the plan is and not what it was meant to be.
 */
export type SeasonAccount = {
  weeks: ({ modality: keyof ModalityMinutes } & Shortfall)[];
  longRide?: Shortfall;
  /** The longest ride the plan has in it, in minutes, when it has one. */
  longestRide: number | null;
  events: EventTakes[];
};

const LABEL: Record<keyof ModalityMinutes, string> = { strength: "Strength", run: "Running", hyrox: "HYROX", swim: "Swimming", mobility: "Mobility", bike: "Riding" };
const BECAUSE: Record<Cause, string> = {
  ramp: "a week can only build so much on the weeks before it.",
  "weekly time": "there is not that much time in a week.",
  held: "what is fixed in the week already takes the room.",
  "session limit": "it is longer than the longest ride that fits.",
  "riding share": "a long ride can only be part of the week's riding.",
  easier: "an easier week stays lighter than the one before it.",
  readiness: "of how recovered you are.",
};
const BASIS = { stated: "as you said", rides: "at the pace of your own long rides", assumed: "at an assumed pace", unknown: "with no basis for it" } as const;

/**
 * What kept the plan from the peak asked: the week proposed highest above where the plan peaks is the one that was meant to be the peak, and the
 * largest of the cuts made to it is what held it back.
 */
function holdBack(reconciled: readonly Reconciliation[], pick: (entry: Reconciliation) => boolean, reaches: number): Cause | undefined {
  const above = reconciled.filter((entry) => pick(entry) && entry.proposed > reaches);
  const peak = above.reduce<Reconciliation | undefined>((best, entry) => (!best || entry.proposed > best.proposed ? entry : best), undefined);
  if (!peak) return undefined;
  const cuts = above.filter((entry) => entry.weekStart === peak.weekStart && entry.modality === peak.modality && entry.of === peak.of && entry.proposed > entry.used);
  if (cuts.length === 0) return undefined;
  const largest = cuts.reduce((best, entry) => (entry.proposed - entry.used > best.proposed - best.used ? entry : best));
  return largest.because;
}
export function seasonAccount(revision: Pick<Revision, "intents" | "skeleton" | "reconciled" | "facts">): SeasonAccount {
  const { intents, skeleton, reconciled, facts } = revision;
  const weeks: SeasonAccount["weeks"] = [];
  for (const modality of MODALITIES) {
    const asks = intents.map((intent) => intent.targets[modality]).filter((value): value is number => value !== undefined);
    if (asks.length === 0) continue;
    const asked = Math.max(...asks);
    const peak = skeleton.weeks.reduce((best, week) => (week.minutes[modality] > best.minutes[modality] ? week : best), skeleton.weeks[0]!);
    const reaches = peak.minutes[modality];
    if (asked - reaches < SHORT_BY) continue;
    const held = holdBack(reconciled, (entry) => entry.modality === modality && entry.of === undefined, reaches);
    if (held) weeks.push({ modality, asked, reaches, week: peak.weekStart, because: held });
  }
  const longest = skeleton.weeks.reduce<{ minutes: number; week: string } | undefined>((best, week) => (week.longRide !== undefined && week.longRide > (best?.minutes ?? 0) ? { minutes: week.longRide, week: week.weekStart } : best), undefined);
  const asks = intents.map((intent) => intent.longRide).filter((value): value is number => value !== undefined);
  const reaches = longest?.minutes ?? 0;
  const asked = asks.length > 0 ? Math.max(...asks) : 0;
  const held = asked - reaches >= SHORT_BY ? holdBack(reconciled, (entry) => entry.of === "long ride", reaches) : undefined;
  const events = facts.events.filter((event) => event.priority !== "C" && event.date >= skeleton.weeks[0]!.weekStart).map((event) => ({
    ...(event.name !== undefined ? { name: event.name } : {}), date: event.date, kind: event.kind, minutes: event.minutes ?? 0, basis: event.minutesBasis ?? ("unknown" as const),
  })).filter((event) => event.minutes > 0);
  return { weeks, ...(held ? { longRide: { asked, reaches, week: longest?.week ?? "", because: held } } : {}), longestRide: longest?.minutes ?? null, events };
}

/** The account in the athlete's words, one line each: what the plan peaks at against what was asked, and the length of the events against its longest ride. */
export function describeAccount(account: SeasonAccount): string[] {
  const lines = account.weeks.map((entry) => `${LABEL[entry.modality]} peaks at ${entry.reaches} min a week (week of ${entry.week}). The coach asked for ${entry.asked}: ${BECAUSE[entry.because]}`);
  if (account.longRide) lines.push(`The longest ride is ${account.longRide.reaches} min (week of ${account.longRide.week}). The coach asked for ${account.longRide.asked}: ${BECAUSE[account.longRide.because]}`);
  for (const event of account.events.filter((entry) => entry.kind === "ride")) {
    const label = event.name ?? "The ride";
    const against = account.longestRide === null ? "The plan has no long ride in it." : `The plan's longest ride is ${account.longestRide} min, ${Math.round((account.longestRide / event.minutes) * 100)}% of that.`;
    lines.push(`${label} on ${event.date} is estimated at ${event.minutes} min, ${BASIS[event.basis]}. ${against}`);
  }
  return lines;
}
