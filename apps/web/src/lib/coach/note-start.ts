import { addDaysToYmd, mondayOfYmd } from "../dates";
import { headOf, type AcceptedRoadmap } from "./accepted-roadmap";

/**
 * Where the weeks ahead start when a note is written on `today`: the Monday of the week in progress, so that the week is in the plan and can be laid out, and on the Sunday that ends it the Monday after.
 * A note written on the Monday carries the same weeks as the one written the evening before.
 */
export function weekAheadStart(today: string): string {
  const monday = mondayOfYmd(today);
  return today === addDaysToYmd(monday, 6) ? addDaysToYmd(monday, 7) : monday;
}

/**
 * The roadmap a note is carried forward from on `today`. A plan whose last revision is a carry-forward that starts after the week in progress was moved there by a note written before the week ended, which left this
 * week out of it: it is taken back to the revision before, so that the note carries it forward again from the week in progress.
 */
export function roadmapForNote(roadmap: AcceptedRoadmap, today: string): AcceptedRoadmap {
  const head = headOf(roadmap);
  if (head.cause.kind !== "rebase" || head.facts.start <= weekAheadStart(today)) return roadmap;
  return { revisions: roadmap.revisions.slice(0, -1) };
}
