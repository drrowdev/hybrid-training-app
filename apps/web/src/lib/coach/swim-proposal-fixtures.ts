import { SWIM_GENERATOR_VERSION } from "@hta/engine";
import type { StoredSwimPlan } from "./reply-store";
import { completeSwimFacts, previewDigestOf, setupFactsOf, storedPreviewOf, swimFactsOf, swimFormOf, type SwimChoice } from "./swim-choice";
import { offlinePreview } from "./swim-offline";

export const SWIM_WORDS = "I can swim 400 m without stopping.";

/**
 * A swimming plan as the coach keeps it for the athlete to accept: the module's own preview of two swims a week, from the module's own generator, with the digest of what it came to.
 */
export async function storedSwimPlan(over: Partial<StoredSwimPlan> = {}, options: { sameDay?: readonly { date: string; title: string }[]; choice?: Partial<SwimChoice>; start?: string; replaces?: { id: string; endedOn: string } } = {}): Promise<StoredSwimPlan> {
  const start = options.start ?? "2027-01-18";
  const choice: SwimChoice = { weekdays: [2, 5], sessionMinutes: 45, weeks: 3, goal: "technique", reasons: ["Two swims of 45 minutes against the season's 90 minutes a week."], ...options.choice };
  const stated = {
    comfortableMetres: { value: 400, from: SWIM_WORDS },
    strokes: { value: ["freestyle" as const], from: "I swim freestyle." },
    equipment: { value: [], from: "None" },
    experience: { value: "regular" as const, from: "I'm a regular swimmer." },
  };
  const complete = completeSwimFacts(swimFactsOf(stated, 25));
  if (!("facts" in complete)) throw new Error("the fixture's facts are not complete");
  const facts = complete.facts;
  const form = swimFormOf(choice, facts, start, options.replaces?.id);
  const previewed = await offlinePreview(options.sameDay ?? [])(form);
  if (!previewed.ok) throw new Error(`not previewed: ${previewed.reason}`);
  const preview = storedPreviewOf(previewed.preview);
  return {
    form, start, weekdays: choice.weekdays, sessionMinutes: choice.sessionMinutes, weeks: choice.weeks, goal: choice.goal, setup: setupFactsOf(facts, (metres) => `${metres} m`),
    preview, digest: previewDigestOf(preview), reasons: choice.reasons, unmatched: [], notes: { absentDates: [], weeksOff: [] }, smaller: null, generator: SWIM_GENERATOR_VERSION,
    ...(options.replaces ? { replaces: { endedOn: options.replaces.endedOn } } : {}), ...over,
  };
}
