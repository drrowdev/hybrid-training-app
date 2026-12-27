import {
  SWIM_COURSE_VERSION, addDaysISO, formatPoolCourse, formatExactDistance, swimCourseWorkoutKey, swimCourseWorkoutTitle,
  type SwimCourse, type SwimCourseWorkoutChoice, type SwimSetup,
} from "@hta/domain";
import { compileSwimCourseWorkout } from "@hta/engine";
import { mondayOfYmd } from "../dates";
import { courseWeekRequests, type StandalonePlanDefinition, type StandaloneWorkoutDefinition } from "./model";
import { SwimInputError } from "./input-error";
import { workoutPresentation } from "./presentation";
import type { SwimPlanPreview } from "./view-types";

export function planPrivateSwimCourse(input: {
  source: SwimCourse; setup: SwimSetup<null>; startDate: string; weekdays: number[];
  poolChoices: readonly SwimCourseWorkoutChoice[];
}) {
  const { source, setup, startDate, weekdays, poolChoices } = input;
  const { weekdaysByWeek } = source;
  if (weekdaysByWeek) {
    const selected = new Set(weekdaysByWeek.flat());
    if (weekdaysByWeek.length !== source.weeks.length || selected.size !== weekdays.length || weekdays.some((day) => !selected.has(day)) ||
      weekdaysByWeek.some((days, i) => days.length !== source.weeks[i]!.workouts.length || days.length !== new Set(days).size)) {
      throw new SwimInputError("Review the swim days for each week.");
    }
  } else {
    const daysNeeded = Math.max(...source.weeks.map((week) => week.workouts.length));
    if (weekdays.length !== daysNeeded) throw new SwimInputError(`Choose ${daysNeeded} swim days for this plan.`);
  }
  const firstWeek = source.calendarWeeks ? mondayOfYmd(startDate) : startDate;
  const requested = courseWeekRequests(firstWeek, source.weeks.length, weekdays, weekdaysByWeek);
  if (source.calendarWeeks && requested[0]!.slots.some((slot) => slot.dateISO <= startDate)) {
    throw new SwimInputError("Choose future dates for the remaining swims.");
  }
  const choices = new Map<string, SwimCourseWorkoutChoice>();
  for (const choice of poolChoices) {
    const key = swimCourseWorkoutKey(choice.weekIndex, choice.workoutIndex);
    if (!source.weeks[choice.weekIndex]?.workouts[choice.workoutIndex] || choices.has(key)) {
      throw new SwimInputError("Review the pool choices again.");
    }
    choices.set(key, choice);
  }
  const totals: { key: string; week: number; workout: number; reported: number; calculated: number }[] = [];
  const preview: SwimPlanPreview = {
    course: formatPoolCourse(setup.course),
    workoutCount: source.weeks.reduce((sum, week) => sum + week.workouts.length, 0),
    weeks: [],
  };
  const workouts = source.weeks.flatMap((week, weekIndex) => {
    const scheduled = requested[weekIndex]!;
    const weekPreview: SwimPlanPreview["weeks"][number] = {
      week: weekIndex + 1, startDate: scheduled.startDateISO, provisional: false, total: "", workouts: [],
    };
    let metres = 0;
    const rows = week.workouts.map((workout, workoutIndex) => {
      const key = swimCourseWorkoutKey(weekIndex, workoutIndex);
      const choice = choices.get(key);
      const course = choice?.course ?? setup.course;
      const compiled = compileSwimCourseWorkout(workout, course, setup);
      if (!compiled.ok) {
        throw new SwimInputError(`Week ${weekIndex + 1}, swim ${workoutIndex + 1}: ${compiled.error.message}`);
      }
      const issued = compiled.value.workout;
      if (workout.elapsed && workout.elapsed.minutes * 60_000 <= issued.budget.accountedMs) {
        throw new SwimInputError(`Week ${weekIndex + 1}, swim ${workoutIndex + 1}: allow time to swim as well as the listed rests and send-offs.`);
      }
      const slot = scheduled.slots[workoutIndex];
      if (!slot) throw new SwimInputError("The plan needs more swim days.");
      if (compiled.value.sourceTotalDiffers && compiled.value.reportedDistanceMetres !== null) {
        totals.push({
          key, week: weekIndex + 1, workout: workoutIndex + 1,
          reported: compiled.value.reportedDistanceMetres, calculated: compiled.value.distanceMetres,
        });
      }
      const definition: StandaloneWorkoutDefinition = {
        version: 1, original: issued, issued, modifications: [], courseSource: workout,
        ...(choice ? { poolCourse: issued.snapshot.course } : {}),
        weekIndex, slotId: key, intent: "moderate", provisional: false,
      };
      weekPreview.workouts.push({
        ...workoutPresentation(issued), title: swimCourseWorkoutTitle(workout.title, key), slotId: key,
        ...(workout.elapsed && { elapsed: workout.elapsed }),
        date: slot.dateISO, course: formatPoolCourse(course),
      });
      metres += compiled.value.distanceMetres;
      return { scheduled_date: slot.dateISO, slot: "single" as const, definition };
    });
    weekPreview.total = formatExactDistance({ numerator: metres, denominator: 1, unit: "m" });
    preview.weeks.push(weekPreview);
    return rows;
  });
  const definition: StandalonePlanDefinition = {
    version: 1, setup, generatorVersion: SWIM_COURSE_VERSION,
    privateCourse: { version: source.version, title: source.title, source: source.source },
    // Private course storage (0152) requires a two-week window. The empty
    // tail is outside the active dates and never creates a calendar row.
    schedule: { startDate, weeks: Math.max(2, source.weeks.length), weekdays,
      ...(source.calendarWeeks && { calendarWeeks: true }),
      ...(source.weeks.length === 1 ? { activeWeeks: 1, weekdaysByWeek: [weekdaysByWeek?.[0] ?? weekdays, []] } : weekdaysByWeek ? { weekdaysByWeek } : {}) },
  };
  return { definition, workouts, totals, preview, endsOn: addDaysISO(firstWeek, source.weeks.length * 7 - 1) };
}
