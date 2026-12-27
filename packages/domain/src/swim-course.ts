import type { PoolCourse, SwimEquipment, SwimEffort, SwimSectionKind, SwimStroke } from "./swimming";

export const SWIM_COURSE_VERSION = "swim-course-1";
export const MAX_SWIM_COURSE_BYTES = 256 * 1024;

export interface SwimCourseItem {
  readonly repeats: number;
  readonly distanceMetres: number;
  readonly stroke: SwimStroke;
  readonly effort: SwimEffort;
  readonly equipment: readonly SwimEquipment[];
  readonly restSeconds?: number;
  readonly sendoffSeconds?: number;
  readonly drill?: string;
  readonly note?: string;
}

export interface SwimCourseSection {
  readonly kind: SwimSectionKind;
  readonly label: string;
  readonly rounds: number;
  readonly items: readonly SwimCourseItem[];
}

export interface SwimCourseWorkout {
  readonly title: string;
  /** Reviewed calendar estimate, not a calibrated prescription time or a measured result. */
  readonly elapsed?: { readonly minutes: number; readonly basis: "pace" | "coach" };
  readonly sourcePage?: number;
  readonly reportedDistanceMetres?: number;
  readonly sections: readonly SwimCourseSection[];
}

/** Private user-supplied prescriptions, not a catalogue or an adaptive model. */
export interface SwimCourse {
  readonly version: typeof SWIM_COURSE_VERSION;
  readonly title: string;
  readonly source: { readonly reference: string; readonly edition: string };
  readonly weeks: readonly { readonly workouts: readonly SwimCourseWorkout[] }[];
  /** When specified, each week's workouts follow its own calendar days, including weeks off. */
  readonly weekdaysByWeek?: readonly (readonly number[])[];
  /** For a partial first week, the source week still runs Monday to Sunday. */
  readonly calendarWeeks?: true;
}

export interface SwimCourseWorkoutChoice {
  readonly weekIndex: number;
  readonly workoutIndex: number;
  readonly course: PoolCourse;
}

export function swimCourseWorkoutKey(weekIndex: number, workoutIndex: number): string {
  return `course-${weekIndex}-${workoutIndex}`;
}

export function swimCourseWorkoutTitle(title: string, slotId: string): string {
  const match = /^course-(\d+)-([0-6])$/.exec(slotId);
  if (!match || Number(match[1]) > 15) throw new Error("Invalid imported workout slot.");
  const label = `Week ${Number(match[1]) + 1} ${String.fromCharCode(65 + Number(match[2]))}`;
  return /^Week\s+\d+$/i.test(title.trim()) ? label : `${label} · ${title}`;
}
