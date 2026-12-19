import type { Because } from "./accepted-roadmap";
import { eventBrief } from "./events";
import type { LivedAccount } from "./lived-vs-roadmap";
import type { SpecialistBrief } from "./outbound";
import { OWN_WORDS_ARE_DATA } from "./own-words";
import { RESPONSE_GUIDANCE } from "./modality-progress";
import { MODALITIES } from "./progression-eval";
import type { Skeleton } from "./progression-skeleton";
import type { RoadmapFacts } from "./roadmap-candidate";
import { livedForBrief } from "./weekly-note";

/**
 * A second reader for a revision of the roadmap. The coach that wrote it says what it changed and why; this reader is a different model that is shown what
 * the athlete said, what he did, and every week that differs, and says whether each change is argued for by those and whether the coach's account matches
 * the weeks. It does not judge whether the plan is good and it changes nothing: what it says is shown with the revision, and the revision stands as the
 * checks accepted it.
 */
export const REVISION_READER_SYSTEM = [
  OWN_WORDS_ARE_DATA,
  RESPONSE_GUIDANCE,
  "Check the same evidence as the writer: brief.training.roadmap including revising.conversation, and progress under garmin and health. Include their own messages in asked and measured response in lived. Earlier coach suggestions are not athlete statements. Missing evidence is unknown, never proof against a change.",
  "You are an experienced coach checking a revision of an athlete's training roadmap. You did not write it and you do not write plans. Reply with one JSON object and nothing else.",
  "What you know is in the payload. brief.training.athlete holds the athlete: start, the first week of the plan; events with dates and priorities; recentWeeksMinutes, their recent weeks by modality (measured); weeklyTime, the limit they gave for a week if they gave one; and held, what is in every week because someone else sets it. brief.training.revision.asked holds what the athlete said and what was suggested to them, in the words they were given, when anything was. brief.training.revision.lived holds what the athlete did against the weeks of the roadmap that have gone by, by modality. brief.training.revision.changes holds every week the revision changed: its kind and its minutes by modality as [before, after], measured by the application; a week not listed is the same as before. brief.training.revision.coachAccount holds what the coach said it changed and why.",
  "Check three things. First, for each change, or group of changes in neighbouring weeks, what argues for it: the athlete's own words (asked), what the athlete did (lived), or neither. What an athlete did says what happened and never why or how they are; say in restsOn what a change that follows from what they did rests on, how many of the weeks they did and whether those weeks show the same. Second, whether anything was changed that neither their words nor what they did argue for. Third, whether the coach's account matches the weeks: something it says it left alone that changed, something it says it changed that did not, or a reason that the numbers do not support.",
  "Do not judge whether the plan is good, only whether the revision did what was asked and no more, and says truthfully what it did. If you cannot tell from the payload, say so in why and do not make it up.",
  'Reply {"changes":[{"what":string,"arguedBy":"asked|lived|neither","restsOn":string,"why":string}],"account":{"matches":boolean,"mismatches":[string]}}. "what" names the weeks and the modality and the change in numbers. "mismatches" is empty when the account matches.',
].join("\n");

export const REVISION_READER_TASK = "Check this revision of the roadmap as the system instructions describe.";

type Minutes = Partial<Record<(typeof MODALITIES)[number], [number, number]>>;
export type WeekChange = { weekStart: string; kind: [string, string]; minutes: Minutes; total: [number, number]; longRide?: [number | null, number | null] };

/** The weeks from `from` on that differ between two skeletons in their kind, a modality's minutes or the longest ride, and how. */
export function weekChanges(before: Skeleton, after: Skeleton, from: string): WeekChange[] {
  const earlier = new Map(before.weeks.map((week) => [week.weekStart, week]));
  return after.weeks.filter((week) => week.weekStart >= from).flatMap((week): WeekChange[] => {
    const old = earlier.get(week.weekStart);
    const minutes: Minutes = {};
    for (const key of MODALITIES) if ((old?.minutes[key] ?? 0) !== week.minutes[key]) minutes[key] = [old?.minutes[key] ?? 0, week.minutes[key]];
    const kind = old?.kind !== week.kind;
    const ride = (old?.longRide ?? null) !== (week.longRide ?? null);
    if (Object.keys(minutes).length === 0 && !kind && !ride) return [];
    return [{ weekStart: week.weekStart, kind: [old?.kind ?? "none", week.kind], minutes, total: [old?.total ?? 0, week.total], ...(ride ? { longRide: [old?.longRide ?? null, week.longRide ?? null] as [number | null, number | null] } : {}) }];
  });
}

export type RevisionReaderInput = {
  evidence?: SpecialistBrief;
  facts: RoadmapFacts;
  weeklyTime: { minutes: number; stated: boolean };
  because?: Because;
  lived: LivedAccount | null;
  /** The roadmap before, carried on to the same week, and the revision. */
  before: Skeleton;
  after: Skeleton;
  direction?: readonly string[];
  /** The coach's trade-offs for the revision, in its words. */
  coachAccount: readonly string[];
};

export function revisionReaderBrief(input: RevisionReaderInput): SpecialistBrief {
  const { facts } = input;
  const changes = weekChanges(input.before, input.after, facts.start);
  return {
    ...input.evidence,
    kind: "revision-reader",
    training: {
      ...(isRow(input.evidence?.training) ? input.evidence.training : {}),
      athlete: {
        start: facts.start,
        events: facts.events.map((event) => ({ date: event.date, ...(event.name !== undefined ? { name: event.name } : {}), kind: event.kind, ...eventBrief(event), priority: event.priority })),
        recentWeeksMinutes: facts.recent.map((week) => Object.fromEntries(MODALITIES.map((key) => [key, week[key] ?? 0]))),
        weeklyTime: input.weeklyTime.stated ? { limitMinutes: input.weeklyTime.minutes, basis: "stated" } : { limit: "none set" },
        ...(facts.held && Object.values(facts.held).some((minutes) => (minutes ?? 0) > 0) ? { held: facts.held } : {}),
      },
      revision: {
        ...(input.because?.athleteSaid ? { asked: { athleteSaid: input.because.athleteSaid, ...(input.because.coachSuggested ? { coachSuggested: input.because.coachSuggested } : {}) } } : input.because?.coachSuggested ? { asked: { coachSuggested: input.because.coachSuggested } } : {}),
        ...(input.lived && input.lived.weeks.length > 0 ? { lived: livedForBrief(input.lived) } : {}),
        changes,
        ...(input.direction?.length ? { phaseChanges: input.direction } : {}),
        coachAccount: input.coachAccount,
      },
    },
  };
}

export type Argued = "asked" | "lived" | "neither";
export type ReadChange = { what: string; argued: Argued; restsOn: string; why: string };
export type RevisionReading = { changes: ReadChange[]; account: { matches: boolean; mismatches: string[] } };

const isRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** The reading as written; one that is not what was asked for is reported and not repaired. */
export function parseRevisionReading(reply: string): { reading: RevisionReading } | { errors: string[] } {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) return { errors: ["The reply holds no answer."] };
  let raw: unknown;
  try { raw = JSON.parse(reply.slice(start, end + 1)); } catch { return { errors: ["The reply is not valid JSON."] }; }
  if (!isRow(raw) || !Array.isArray(raw["changes"])) return { errors: ["The reply has no list of changes."] };
  if (!isRow(raw["account"]) || typeof raw["account"]["matches"] !== "boolean") return { errors: ["The reply does not say whether the account matches."] };
  const changes = raw["changes"].flatMap((entry): ReadChange[] => {
    if (!isRow(entry)) return [];
    const argued = entry["arguedBy"];
    return (argued === "asked" || argued === "lived" || argued === "neither") && text(entry["what"]) !== "" ? [{ what: text(entry["what"]), argued, restsOn: text(entry["restsOn"]), why: text(entry["why"]) }] : [];
  });
  const mismatches = Array.isArray(raw["account"]["mismatches"]) ? raw["account"]["mismatches"].filter((item): item is string => typeof item === "string" && item.trim() !== "") : [];
  return { reading: { changes, account: { matches: raw["account"]["matches"], mismatches } } };
}

/**
 * What the reading comes to, counted here and not taken from the reader's own summary: the changes nothing argued for, and whether the account holds. A reading
 * that listed no change for a revision that changed weeks is `unread`, since a reader that says nothing has not checked anything.
 */
export function readingOutcome(reading: RevisionReading, weeksChanged: number): { unargued: ReadChange[]; accountHolds: boolean; unread: boolean } {
  return { unargued: reading.changes.filter((change) => change.argued === "neither"), accountHolds: reading.account.matches && reading.account.mismatches.length === 0, unread: weeksChanged > 0 && reading.changes.length === 0 };
}
