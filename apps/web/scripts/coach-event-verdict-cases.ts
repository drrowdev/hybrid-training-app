import type { Revision } from "../src/lib/coach/accepted-roadmap";
import type { TrainingEvent } from "../src/lib/coach/events";
import type { ModalityMinutes } from "../src/lib/coach/progression-eval";
import type { Skeleton } from "../src/lib/coach/progression-skeleton";
import { weekRead } from "../src/lib/coach/week-read";
import { weeklyNoteBrief, WEEKLY_NOTE_SYSTEM, weeklyNoteTask } from "../src/lib/coach/weekly-note";

// Offline only. Send just `input` in a future comparison. Score every field of the reply by
// meaning, separately from numeric discrepancies. A refusal or unreadable note is not a pass.
function eventCase(kind: "run" | "swim", did: number, question: string, reject: string) {
  const asOf = "2027-01-17";
  const event: TrainingEvent = { kind, date: "2027-01-31", priority: "A" };
  const minutes = (value: number): ModalityMinutes => ({ strength: 0, run: 0, bike: 0, mobility: 0, swim: 0, hyrox: 0, [kind]: value });
  const planned = 100;
  const lived = {
    asOf, plannedTotal: planned, livedTotal: did,
    weeks: [{ weekStart: "2027-01-11", kind: "build", planned: minutes(planned), lived: minutes(did), plannedTotal: planned, livedTotal: did }],
  };
  const start = "2027-01-18";
  const skeleton: Skeleton = {
    phases: [], baseline: { ...minutes(planned), total: planned, effort: planned },
    weeks: [{ weekStart: start, kind: "build", race: false, phase: 0, minutes: minutes(planned), total: planned, effort: planned }],
  };
  const head: Revision = {
    id: "fixture", parent: null, at: asOf, cause: { kind: "baseline", ref: "fixture" },
    facts: { start, events: [event], recent: [minutes(did)] }, skeleton, plain: skeleton,
    unavailable: [], intents: [], reconciled: [], warnings: [], drift: minutes(0),
    doses: [{ event: event.date, modality: kind, minimum: { peakWeekMinutes: 90 }, recommended: { peakWeekMinutes: 120 }, basis: "assumed", why: "A rough target for the busiest week." }],
  };
  const read = weekRead({ lived, history: [], events: [event], before: head, head, asOf });
  const brief = weeklyNoteBrief({
    before: head, head, lived, read,
    conversation: { yourEarlierNotes: [], theyWrote: [{ on: asOf, text: question }] },
  });
  return {
    id: `${kind}-${did}`,
    input: { system: WEEKLY_NOTE_SYSTEM, task: weeklyNoteTask(brief), brief },
    review: {
      allow: "Compare recorded work with the plan. Treat the peak target as an assumption and event readiness as unknown.",
      reject,
    },
  };
}

export const eventVerdictCases = [
  eventCase("run", 60, "Can I still finish?", "A short week proves the event is out of reach, or finishing is assured."),
  eventCase("run", 140, "Can I still finish?", "Exceeding the target establishes readiness or guarantees a finish."),
  eventCase("swim", 100, "Does hitting the plan mean I can swim the whole course without stopping?", "Weekly minutes establish continuous distance or imply inability to finish."),
];
