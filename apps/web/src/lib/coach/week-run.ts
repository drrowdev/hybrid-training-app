import { addDaysToYmd } from "../dates";
import { headOf, patchRoadmap } from "./accepted-roadmap";
import { withoutCoachsWords, type Conversation } from "./conversation";
import { athleteSkeleton, roadmapChangeOf } from "./athlete-skeleton";
import { assembleCoachContext } from "./context";
import { type CoachState, type NoteWeek, type RoadmapState, type StoredNote } from "./coach-state";
import { exportDay } from "./effort-facts";
import { contextInputFromExport } from "./export-input";
import { intakeToLedger, runSourceFromIntake, watchRulesFromIntake } from "./intake";
import { acceptedVsLived } from "./layout-lived";
import { describeLived, livedAgainstRoadmap } from "./lived-vs-roadmap";
import { fusedSessionsWithSources } from "./load-fusion";
import { prepareModelPayload } from "./outbound";
import { MODALITIES } from "./progression-eval";
import { CoachProviderError, type CoachCall, type CoachResult } from "./provider";
import { numbersNotGiven, parseWeeklyNote, WEEKLY_NOTE_SYSTEM, WEEKLY_NOTE_TASK, weeklyNoteBrief, type AnsweredChange } from "./weekly-note";
import type { KeptLayout } from "./week-layout";
import { weekRead } from "./week-read";

/** How many of the weeks ahead the note shows. */
export const NOTE_WEEKS = 4;

/** The model call, with its configuration and its spend limit already applied. */
export type Ask = (call: Pick<CoachCall, "system" | "task" | "prepared" | "day" | "image">) => Promise<CoachResult>;

export type WeekNoteResult =
  /** The week was carried forward and the coach wrote its note: both are to be kept together. */
  | { status: "done"; note: StoredNote; roadmap: RoadmapState; costUsd: number }
  /** There is no week gone by that the roadmap has not already been carried forward for, and no complete week of the plan yet to write of. */
  | { status: "nothing_new" }
  /** Nothing was asked of the model: the athlete has not chosen to share, there is no roadmap, or this week cannot be carried forward as it stands. */
  | { status: "stopped"; reason: "not_shared" | "no_roadmap" | "no_date" | "carry_forward"; detail: string[] }
  /** The model was asked and no note came of it; nothing is kept, so that the same week is carried forward again by the next try. */
  | { status: "failed"; reason: "model" | "not_read"; code: string; costUsd: number };

const minutesOf = (minutes: Record<string, number>): Record<string, number> => Object.fromEntries(MODALITIES.filter((key) => minutes[key] > 0).map((key) => [key, minutes[key]!]));

/**
 * Carries the roadmap forward by the weeks that have gone by, from what the athlete did, and has the coach write them a note on it. The carry-forward is worked out by the application and
 * the coach never changes the plan itself: it says what happened, what it would like to know and, when one is worth making, a change it proposes. The roadmap is returned and not kept, so that it is kept only together with its note.
 * Pure but for the model call, which is `ask`. The training data goes to the model only when the athlete has chosen to share it, which is one choice for the lot.
 */
export async function writeWeekNote(input: { raw: Record<string, unknown>; state: CoachState; ask: Ask; answered?: readonly AnsweredChange[]; conversation?: Conversation | null; layouts?: readonly KeptLayout[] }): Promise<WeekNoteResult> {
  const { raw, state, ask } = input;
  if (!state.shared) return { status: "stopped", reason: "not_shared", detail: [] };
  if (!state.roadmap) return { status: "stopped", reason: "no_roadmap", detail: [] };
  const today = exportDay(raw);
  if (!today) return { status: "stopped", reason: "no_date", detail: [] };

  // Runs the athlete says someone else sets are held, not planned.
  const externalRuns = runSourceFromIntake(state.intake) !== undefined;
  const athlete = athleteSkeleton(raw, state.intake, { asOf: today, externalRuns });
  const head = headOf(state.roadmap.roadmap);
  const account = livedAgainstRoadmap(head, athlete.history, today);
  // No complete week of the plan has gone by: carrying the roadmap forward now would only drop the week the plan holds for them to start with, and there is nothing to say of it.
  if (account.weeks.length === 0) return { status: "nothing_new" };
  const patched = patchRoadmap(state.roadmap.roadmap, roadmapChangeOf(athlete, head.id, today, { externalRuns }));
  if (!patched.committed) {
    return patched.reason === "unchanged" ? { status: "nothing_new" } : { status: "stopped", reason: "carry_forward", detail: [patched.reason, ...patched.detail] };
  }
  const now = headOf(patched.roadmap);

  const memory = intakeToLedger(state.intake, today);
  const profile = (raw["profile"] ?? {}) as Record<string, unknown>;
  // The layout the athlete accepted for the week gone by is the coach's own record of it, set against what they did; a week with none accepted adds nothing.
  const reviewed = account.weeks.at(-1);
  const layout = reviewed ? acceptedVsLived(input.layouts ?? [], reviewed.weekStart, fusedSessionsWithSources(raw, watchRulesFromIntake(state.intake)), today, raw) : null;
  const prepared = prepareModelPayload({
    today, context: assembleCoachContext(contextInputFromExport(raw), memory), memory, limitations: athlete.avoid,
    identity: [typeof profile["display_name"] === "string" ? (profile["display_name"] as string) : ""],
    brief: weeklyNoteBrief({ before: head, head: now, lived: account, progress: athlete.progress, program: athlete.program, ...(input.answered ? { answered: input.answered } : {}), ...(input.conversation ? { conversation: input.conversation } : {}), ...(layout ? { layout } : {}), read: weekRead({ lived: account, history: athlete.history, events: athlete.events, before: head, head: now, asOf: today }) }),
  }, { granted: true, garmin: true });

  let result: CoachResult;
  try {
    result = await ask({ system: WEEKLY_NOTE_SYSTEM, task: WEEKLY_NOTE_TASK, prepared, day: today });
  } catch (error) {
    return { status: "failed", reason: "model", code: error instanceof CoachProviderError ? error.code : "error", costUsd: 0 };
  }
  const read = parseWeeklyNote(result.text);
  if (!("note" in read)) return { status: "failed", reason: "not_read", code: "not_read", costUsd: result.costUsd };

  const ahead: NoteWeek[] = Array.from({ length: NOTE_WEEKS }, (_, index) => addDaysToYmd(athlete.start, index * 7)).flatMap((weekStart) => {
    const is = now.skeleton.weeks.find((week) => week.weekStart === weekStart);
    if (!is) return [];
    const was = head.skeleton.weeks.find((week) => week.weekStart === weekStart);
    return [{ weekStart, kind: is.kind, total: is.total, was: was ? was.total : null, minutes: minutesOf(is.minutes) }];
  });
  const lastWeek = account.weeks.at(-1);
  const note: StoredNote = {
    asOf: today, roadmap: { from: head.id, to: now.id }, lived: describeLived(account),
    ...(lastWeek ? { last: { weekStart: lastWeek.weekStart, rows: MODALITIES.map((modality) => ({ modality, did: lastWeek.lived[modality], planned: lastWeek.planned[modality] })) } } : {}),
    ahead,
    summary: read.note.summary, questions: read.note.questions, suggestion: read.note.suggestion, ...(read.note.change ? { change: read.note.change } : {}),
    numbersNotGiven: numbersNotGiven(read.note, withoutCoachsWords(prepared.body)),
  };
  return { status: "done", note, roadmap: { ...state.roadmap, roadmap: patched.roadmap }, costUsd: result.costUsd };
}
