import { addDaysToYmd } from "../dates";
import { headOf, patchRoadmap } from "./accepted-roadmap";
import { athleteSkeleton, roadmapChangeOf } from "./athlete-skeleton";
import type { CoachState } from "./coach-state";
import type { CoachStore } from "./coach-store";
import { watchRecordEnds } from "./garmin-health";
import { runSourceFromIntake } from "./intake";
import { roadmapForNote, weekAheadStart } from "./note-start";
import type { NoteRequestDeps } from "./write-note-request";

type Row = Record<string, unknown>;

/** Whether a note written before the week ended moved the plan past the week in progress, which leaves that week with nothing to lay out and no swims to plan around. */
export const planIsPastThisWeek = (state: CoachState, today: string): boolean => !!state.roadmap && roadmapForNote(state.roadmap.roadmap, today) !== state.roadmap.roadmap;

/**
 * Brings a plan that was moved past the week in progress back to that week, as the week's note does, without the note: the revision that moved it is taken back and the plan is carried forward from the week in progress again, from the same
 * data and with the same rule as the note's, and kept. A week of the plan is not over, so no verdict is given on it and nothing is asked of the model. The data is brought up to date first, and when Garmin cannot be reached the plan is carried from the last week the
 * watch's record covers, as the note does. Returns the plan the request goes on with, or nothing when there is nothing to bring back or it could not be done, and the request goes on with the plan as it is.
 */
export async function carriedToThisWeek(input: {
  store: CoachStore;
  state: CoachState;
  raw: Row;
  today: string;
  readExport: NoteRequestDeps["readExport"];
  freshen?: NoteRequestDeps["freshen"];
  timezone?: string;
}): Promise<CoachState | null> {
  const { state, today } = input;
  if (!state.roadmap || !planIsPastThisWeek(state, today)) return null;
  let raw = input.raw;
  let endsOn: string | null = null;
  if (input.freshen) {
    const fresh = await input.freshen().catch((): { ok: false; code: string } => ({ ok: false, code: "error" }));
    if (fresh.ok) {
      const again = await input.readExport();
      if (!again.ok) return null;
      raw = again.payload;
    } else {
      endsOn = watchRecordEnds(raw, input.timezone ?? "UTC");
    }
  }
  try {
    const externalRuns = runSourceFromIntake(state.intake) !== undefined;
    const start = weekAheadStart(today);
    const roadmap = roadmapForNote(state.roadmap.roadmap, today);
    const head = headOf(roadmap);
    const covered = endsOn === null ? null : addDaysToYmd(endsOn, -1);
    const basis = athleteSkeleton(raw, state.intake, { asOf: covered ?? today, start, externalRuns });
    const patched = patchRoadmap(roadmap, roadmapChangeOf(basis, head.id, today, { externalRuns }));
    if (!patched.committed) return null;
    const next = { ...state.roadmap, roadmap: patched.roadmap };
    await input.store.saveState({ roadmap: next });
    return { ...state, roadmap: next };
  } catch {
    return null;
  }
}
