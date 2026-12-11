"use client";

import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { CommandPaletteProvider } from "@/components/cmd-k/CommandPaletteProvider";
import { TodayDashboard, type TodayWeekWatch, type TodayWeekWorkout, type TodayWorkout } from "@/components/today/TodayDashboard";
import type { PlanSessionInput } from "@/components/plan/PlanRedesign";
import { QuickWorkoutCard } from "@/components/today/QuickWorkoutCard";
import { TrainingMonth, ScheduleViewToggle } from "@/components/program/TrainingMonth";
import { TrainingWeek } from "@/components/program/TrainingWeek";
import { ProgramSwitcher } from "@/components/program/ProgramSwitcher";
import { PageHeader } from "@/components/ui/PageHeader";
import { garminLine } from "@/lib/coach/garmin-health";

const today = "2026-09-25";
const workouts: TodayWorkout[] = [
  {
    id: "lower", date: today, title: "Lower B", program: "Upper / lower", programId: "strength",
    kind: "strength", week: 3, weeks: 8, done: false, href: "/app/sessions/start/lower", minutes: 52,
    action: "Start workout", state: "not_started",
    options: { kind: "primary", id: "lower", date: today, startedOn: "2026-09-07", weeks: 8, swapDates: [] },
    items: [
      { kind: "main", movementId: "squat", movementName: "Back squat", sets: 4, reps: 5, targetWeightKg: 90 },
      { kind: "back_off", movementId: "rdl", movementName: "Romanian deadlift", sets: 3, reps: 8, targetWeightKg: 60 },
      { kind: "accessory", movementId: "calf", movementName: "Standing calf raise", sets: 3, reps: 12 },
    ],
  },
  {
    id: "upper", date: "2026-09-26", title: "Upper A", program: "Upper / lower", programId: "strength",
    kind: "strength", week: 3, weeks: 8, done: false, href: "/app/sessions/start/upper", minutes: 45,
    action: "Start workout", state: "not_started",
    items: [{ kind: "main", movementId: "bench", movementName: "Bench press", sets: 4, reps: 6, targetWeightKg: 60 }],
  },
  {
    id: "run", date: "2026-09-26", title: "Easy run", program: "Running base", programId: "running",
    kind: "running", week: 2, weeks: 6, done: false, href: "/app/sessions/start/run", minutes: 30,
    action: "Start workout", state: "not_started",
    items: [{ kind: "cardio_z2", movementId: "run", movementName: "Easy run", durationMin: 30 }],
  },
  {
    id: "swim", date: "2026-09-27", title: "Endurance swim", program: "Swimming", programId: "swimming",
    kind: "swimming", done: false, href: "/app/swim/swim?from=today", minutes: 35,
    action: "View swim", state: "scheduled", swimSteps: [],
  },
];
const sessions: PlanSessionInput[] = workouts.filter((workout) => workout.kind !== "swimming").map((workout) => ({
  id: workout.id, weekIndex: 2, dayIndex: workout.date === today ? 4 : 5, date: workout.date,
  title: workout.title, isCardio: workout.kind === "running", isStrength: workout.kind === "strength",
  done: false, skipped: false, slot: workout.id === "run" ? "pm" : workout.id === "upper" ? "am" : "single",
  items: workout.items!, estDurationMin: workout.minutes, notes: null,
}));

function unavailable(): never { throw new Error("Actions are unavailable in this fixture."); }
const actions = {
  moveAction: unavailable, skipAction: unavailable, unskipAction: unavailable,
  updateNotesAction: async () => ({ error: "Actions are unavailable in this fixture." }),
};

// A week as the athlete lived it: sessions logged in the app (one still going) and what the watch recorded that no session of the app has.
const earlier: TodayWeekWorkout[] = [
  { id: "upper-done", date: "2026-09-21", title: "Upper A", program: "Upper / lower", programId: "strength", kind: "strength", done: true, href: "/app/sessions/upper-done" },
  { id: "quick", date: "2026-09-22", title: "Quick strength", program: "Quick workout", programId: null, kind: null, done: true, href: "/app/sessions/quick" },
  { id: "going", date: "2026-09-24", title: "Mobility", program: "Quick workout", programId: null, kind: null, done: false, started: true, href: "/app/sessions/going" },
];
const recorded: TodayWeekWatch[] = [
  { id: "w1", date: "2026-09-21", label: "Run", minutes: 42, kind: "running" },
  { id: "w2", date: "2026-09-22", label: "Cycling", minutes: 95, kind: null },
  { id: "w3", date: "2026-09-23", label: "Gymnastics", minutes: 60, kind: null },
  { id: "w4", date: "2026-09-24", label: "Swim", minutes: 40, kind: "swimming" },
  { id: "w5", date: "2026-09-24", label: "Padel", minutes: 75, kind: null },
  { id: "w6", date: today, label: "Run", minutes: 30, kind: "running" },
];
const calendar = {
  day: (ymd: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${ymd}T00:00:00Z`)),
  time: (iso: string) => iso.slice(11, 16),
};
const syncLines = {
  ok: garminLine({ status: "ok", savedOn: today, triedAt: `${today}T13:04:00Z`, triedOn: today }, today, calendar),
  warn: garminLine({ status: "unavailable", savedOn: "2026-09-18", triedAt: `${today}T07:02:00Z`, triedOn: today }, today, calendar),
};

export function TodayPreview({ month, prompt = null, garmin = null, week = false, plan = false }: {
  month: boolean; prompt?: ReactNode; garmin?: keyof typeof syncLines | null; week?: boolean; plan?: boolean;
}) {
  const preview = { sessions, today, currentWeekIndex: 2, weeks: 8, logHrefBase: "/app/sessions/start",
    ...actions, startSessionAction: unavailable };
  return <CommandPaletteProvider indices={{ pages: [], movements: [], blocks: [], sessions: [], events: [] }}>
    <AppShell signOutAction={unavailable} displayName="Preview" email="preview@example.com" hapticsEnabled={false}>
      {plan ? <div style={{ display: "grid", gap: 24 }}>
        <PageHeader title="Schedule" back={{ href: "/app/programs", label: "Programs" }} />
        <TrainingWeek today={today} watch={recorded} entries={[
          { id: "upper-done", source: "session", programId: null, date: "2026-09-21", title: "Upper A", state: "completed" },
          { id: "going", source: "session", programId: null, date: "2026-09-24", title: "Mobility", state: "started" },
          { id: "lower", source: "primary", programId: "strength", date: today, title: "Lower B", state: "scheduled" },
          { id: "easy", source: "primary", programId: "running", date: "2026-09-26", title: "Easy run", state: "scheduled" },
          { id: "rest", source: "primary", programId: "strength", date: "2026-09-27", title: "Planned rest", state: "rest" },
        ]} />
      </div> : month ? <div style={{ display: "grid", gap: 24 }}>
        <PageHeader title="Schedule" back={{ href: "/app/programs", label: "Programs" }} />
        <ProgramSwitcher programs={[
          { id: "strength", name: "Upper / lower", kind: "strength", href: "/app/plan?block=strength" },
          { id: "running", name: "Running base", kind: "running", href: "/app/plan?block=running" },
          { id: "swimming", name: "Swimming", kind: "swimming", href: "/app/swim?plan=swimming" },
        ]} />
        <ScheduleViewToggle month />
        <TrainingMonth today={today} workouts={workouts} preview={preview} />
      </div>
        : <TodayDashboard today={today} workouts={workouts.filter((workout) => workout.date === today)}
          weekWorkouts={week ? [...earlier, ...workouts] : workouts} weekWatch={week ? recorded : []}
          garmin={garmin ? syncLines[garmin] : null} hasProgram multiplePrograms prompt={prompt} promptPlacement="after-workouts"
          quickWorkout={<QuickWorkoutCard variant="planned" recent={[]} startStrength={unavailable}
            repeatRecent={unavailable} previewStrength={unavailable} generateStrength={unavailable}
            previewHyrox={unavailable} generateHyrox={unavailable} hyroxStationDefaults={[]} />}
          weekPreview={preview} />}
    </AppShell>
  </CommandPaletteProvider>;
}
