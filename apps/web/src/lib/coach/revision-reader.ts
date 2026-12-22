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
import { planningHorizon } from "./planning-horizon";

/**
 * A second reader for a revision of the roadmap. The coach that wrote it says what it changed and why; this reader is a different model that is shown what
 * the athlete said, what he did, and every week that differs, and says whether each change is argued for by those and whether the coach's account matches
 * the weeks. It does not judge whether the plan is good and it changes nothing: what it says is shown with the revision, and the revision stands as the
 * checks accepted it.
 */
export const REVISION_READER_SYSTEM = [
  OWN_WORDS_ARE_DATA,
  RESPONSE_GUIDANCE,
  "Independently check the revision, not the quality of the plan. brief.training.athlete gives start, events, recentWeeksMinutes, weeklyTime and held. Check roadmap including revising.conversation and progress under garmin and health. A coach suggestion is not an athlete statement. Missing evidence is unknown.",
  "Cover every ref in brief.training.revision.changes (weeks, [before, after]) and phaseChanges (direction, even without changed weeks). Group related refs. Compare coachAccount both ways: changes omitted or denied, claims of changes not made, reasons contradicted by the record. Check the same sport, period, units and direction. Do not infer why a session went as it did.",
  'Reply only {"changes":[{"refs":[string],"what":string,"arguedBy":"asked|lived|neither","restsOn":string,"why":string}],"account":{"matches":boolean,"mismatches":[string]}}. For asked, restsOn is an exact athlete quote from asked.athleteSaid or their conversation. For lived use a lived weekStart or a measured or derived performance key from a figures table. For neither use "". Explain uncertainty in why. Keep what, why and mismatches qualitative: name sport and change, no figures, dates, IDs or calculations. List mismatches only when matches is false.',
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
  const { detailUntil } = planningHorizon(facts.start);
  const changes = weekChanges(input.before, input.after, facts.start).filter((week) => week.weekStart <= detailUntil);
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
        changes: changes.map((change, i) => ({ ref: `w${i}`, ...change })),
        ...(input.direction?.length ? { phaseChanges: input.direction.map((change, i) => ({ ref: `p${i}`, change })) } : {}),
        coachAccount: input.coachAccount,
      },
    },
  };
}

export type Argued = "asked" | "lived" | "neither";
export type ReadChange = { what: string; argued: Argued; restsOn: string; why: string; refs?: string[] };
export type RevisionReading = { changes: ReadChange[]; account: { matches: boolean; mismatches: string[] }; incomplete?: true };

const isRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** The reading as written; one that is not what was asked for is reported and not repaired. */
export function parseRevisionReading(reply: string, brief?: SpecialistBrief): { reading: RevisionReading } | { errors: string[] } {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) return { errors: ["The reply holds no answer."] };
  let raw: unknown;
  try { raw = JSON.parse(reply.slice(start, end + 1)); } catch { return { errors: ["The reply is not valid JSON."] }; }
  if (!isRow(raw) || !Array.isArray(raw["changes"])) return { errors: ["The reply has no list of changes."] };
  if (!isRow(raw["account"]) || typeof raw["account"]["matches"] !== "boolean") return { errors: ["The reply does not say whether the account matches."] };
  if (!isRow(brief?.training) || !isRow(brief.training.revision)) return { errors: ["The revision to check is missing."] };
  const training = brief.training;
  const revision = isRow(training.revision) ? training.revision : {};
  const rows = (value: unknown) => Array.isArray(value) ? value.filter(isRow) : [];
  const periods = new Map<string, string>();
  for (const week of rows(revision.changes)) periods.set(text(week.ref), text(week.weekStart));
  for (const phase of rows(revision.phaseChanges)) periods.set(text(phase.ref), text(phase.change).split(" — ")[0]!);
  const revising = isRow(training.roadmap) && isRow(training.roadmap.revising) ? training.roadmap.revising : {};
  const conversation = isRow(revising.conversation) ? revising.conversation : {};
  const statements = [
    isRow(revision.asked) ? text(revision.asked.athleteSaid) : "",
    ...rows(conversation.theyWrote).map((message) => text(message.text)),
    ...rows(conversation.yourEarlierNotes).flatMap((note) => rows(note.asked).flatMap((question) => rows(question.theyAnswered).map((answer) => text(answer.text)))),
  ];
  const measured = new Set(rows(revision.lived).map((week) => text(week.weekStart)));
  for (const tier of [training, brief?.garmin, brief?.health]) {
    if (!isRow(tier) || !isRow(tier.figures)) continue;
    for (const [key, value] of Object.entries(tier.figures)) {
      if (isRow(value) && (value.basis === "measured" || (value.basis === "derived" && (value.unit === "%" || value.unit === "kg")))) measured.add(key);
    }
  }
  const covered = new Set<string>();
  const prose = (value: unknown) => typeof value === "string" && !!value.trim() && !/[\p{N}{}%]/u.test(value);
  const changes = raw["changes"].flatMap((entry): ReadChange[] => {
    if (!isRow(entry)) return [];
    const argued = entry["arguedBy"];
    if (argued !== "asked" && argued !== "lived" && argued !== "neither") return [];
    const what = text(entry.what);
    const restsOn = text(entry.restsOn).trim();
    const why = text(entry.why);
    const refs = Array.isArray(entry.refs) ? entry.refs.map(text) : [];
    if (!refs.length || refs.some((ref) => !periods.has(ref)) || !prose(what) || !prose(why)) return [];
    if (argued === "asked" ? !restsOn || !statements.some((statement) => statement.includes(restsOn))
      : argued === "lived" ? !measured.has(restsOn) : entry.restsOn !== "") return [];
    refs.forEach((ref) => covered.add(ref));
    const dates = [...new Set(refs.map((ref) => periods.get(ref)!))].sort();
    const period = dates.length > 3 ? `${dates[0]} through ${dates.at(-1)}` : dates.join(", ");
    return [{ what: `${period}: ${what}`, argued, restsOn, why, refs }];
  });
  const said = raw.account.mismatches;
  const mismatches = Array.isArray(said) ? said.filter((item): item is string => prose(item)) : [];
  const matches = raw.account.matches;
  const incomplete = covered.size !== periods.size || changes.length !== raw.changes.length ||
    !Array.isArray(said) || mismatches.length !== said.length || matches !== !mismatches.length;
  return { reading: { changes, account: { matches, mismatches }, ...(incomplete ? { incomplete: true } : {}) } };
}

/**
 * What the reading comes to, counted here and not taken from the reader's own summary: the changes nothing argued for, and whether the account holds. A reading
 * that listed no change for a revision that changed weeks is `unread`, since a reader that says nothing has not checked anything.
 */
export function readingOutcome(reading: RevisionReading, weeksChanged: number): { unargued: ReadChange[]; accountHolds: boolean; unread: boolean } {
  return { unargued: reading.changes.filter((change) => change.argued === "neither"), accountHolds: reading.account.matches && reading.account.mismatches.length === 0, unread: !!reading.incomplete || (weeksChanged > 0 && reading.changes.length === 0) };
}
