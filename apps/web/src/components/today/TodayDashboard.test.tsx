import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TodayDashboard, TodayWeek, type TodayWorkout } from "./TodayDashboard";
import { WorkoutExercises, workoutDose } from "./WorkoutExercises";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/planner/actions", () => ({ movePlannedSession: vi.fn(), previewPlannedMove: vi.fn(), skipPlannedSession: vi.fn() }));
vi.mock("@/lib/swim/actions", () => ({ applySwimDateEdit: vi.fn(), previewSwimDateEdit: vi.fn(), skipSwimWorkout: vi.fn() }));
vi.mock("@/components/plan/ThisWeekRail", () => ({ ThisWeekRail: () => null }));

const lift: TodayWorkout = {
  id: "lift", date: "2026-09-25", title: "Lower B", program: "Upper / lower", programId: "strength",
  kind: "strength", week: 3, weeks: 8, done: false, href: "/app/sessions/start/lift", minutes: 52,
  action: "Start workout", state: "not_started", items: [{ kind: "main", movementId: "squat", movementName: "Squat", sets: 4, reps: 5 }],
};
const swim: TodayWorkout = { ...lift, id: "swim", programId: "pool", kind: "swimming", title: "Endurance swim",
  href: "/app/swim/workouts/swim", action: "View swim", items: undefined, swimSteps: [] };
function render(workouts: TodayWorkout[], hasProgram = true) {
  return renderToStaticMarkup(<TodayDashboard today="2026-09-25" workouts={workouts} weekWorkouts={workouts}
    hasProgram={hasProgram} multiplePrograms={workouts.length > 1} prompt={null} quickWorkout={<button data-testid="quick">Quick workout</button>} />);
}
describe("Today presentation", () => {
  it("links the planned-day trace to the actual session, with completion counted only on the performed day", () => {
    const logged = { ...lift, date: "2026-09-26", done: true, href: "/app/sessions/logged" };
    const html = renderToStaticMarkup(<TodayWeek today="2026-09-26" multiplePrograms={false}
      previewIds={[lift.id]} workouts={[logged, { ...logged, id: "trace", date: "2026-09-25", done: false, completedOn: logged.date }]} />);
    const friday = html.split('dateTime="2026-09-25"')[1]!.split("</li>")[0]!;
    expect(friday).toContain(lift.title);
    expect(friday).not.toContain(">Rest<");
    expect(friday).toContain('href="/app/sessions/logged"');
    expect(friday).not.toContain("Completed");
    expect(html.match(/>Completed</g)).toHaveLength(1);
    expect(html).not.toContain("#session=");
  });
  it("expands only the first pending workout and places logged workouts last", () => {
    const html = render([{ ...lift, done: true, href: "/app/sessions/logged", summary: "52 min" }, swim]);
    expect(html.indexOf('data-testid="today-card-swim"')).toBeLessThan(html.indexOf('data-testid="today-card-lift"'));
    expect(html.match(/data-testid="today-cta"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="View logged Lower B"');
    expect(html).toContain('href="/app/sessions/logged"');
    expect(html).not.toContain('data-testid="today-mobile-cta"');
  });
  it("pins the same start destination only for a pending startable first workout", () => {
    const html = render([lift, swim]);
    expect(html.match(/<a[^>]+data-testid="today-mobile-cta"[^>]*>/)?.[0]).toContain('href="/app/sessions/start/lift"');
    expect(html.match(/data-testid="today-hero-preview"/g)).toHaveLength(1);
    expect(render([{ ...lift, done: true }])).not.toContain('data-testid="today-mobile-cta"');
    expect(render([{ ...lift, action: "Restore workout", state: "deleted_completed" }])).not.toContain('data-testid="today-mobile-cta"');
  });
  it("keeps a to-do card when an unrelated workout has been completed", () => {
    const html = render([lift, { ...swim, done: true }]);
    expect(html).toContain('data-testid="today-workouts"');
    expect(html).toContain('data-session-state="not_started"');
  });
  it("shows all logged workout links without a start action", () => {
    const html = render([{ ...lift, done: true }, { ...swim, done: true }]);
    expect(html).toContain('data-testid="today-logged"');
    expect(html).not.toContain('data-testid="today-cta"');
    expect(html.match(/data-state="done"/g)).toHaveLength(2);
  });
  it("distinguishes no program from a rest day", () => {
    expect(render([], false)).toContain('href="/app/programs"');
    expect(render([], false)).not.toContain('data-testid="today-week-strip"');
    expect(render([])).toContain('data-testid="today-rest"');
  });
  it("renders seven dates with one current-date marker and accessible completion", () => {
    const html = renderToStaticMarkup(<TodayWeek today="2026-09-25" workouts={[{ ...lift, done: true }]} multiplePrograms />);
    expect(html.match(/<time /g)).toHaveLength(7);
    expect(html.match(/aria-current="date"/g)).toHaveLength(1);
    expect(html).toContain("Completed");
    expect(html).toContain("strength: ");
    const single = renderToStaticMarkup(<TodayWeek today="2026-09-25" workouts={[lift]} multiplePrograms={false} />);
    expect(single).not.toContain("strength: ");
  });
  it("lists the watch's workouts on their days after the planned ones, as done rows that open their details, and a day with only those is not a rest day", () => {
    const watch = [
      { id: "w1", date: "2026-09-25", label: "Run", minutes: 30, kind: "running" as const },
      { id: "w2", date: "2026-09-23", label: "Gymnastics", minutes: 60, kind: null },
      { id: "w3", date: "2026-09-23", label: "Cycling", minutes: 95, kind: null },
    ];
    const html = renderToStaticMarkup(<TodayWeek today="2026-09-25" workouts={[{ ...lift, done: true, href: "/app/sessions/logged" }]} watch={watch} multiplePrograms />);
    const day = (date: string) => html.split(`dateTime="${date}"`)[1]!.split("</li>")[0]!;
    const friday = day("2026-09-25");
    expect(friday).toContain("Lower B");
    expect(friday).toContain("Run");
    expect(friday.indexOf("Lower B")).toBeLessThan(friday.indexOf(">Run<"));
    expect(friday).toContain(">30 min<");
    expect(html.match(/data-testid="today-week-watch"/g)).toHaveLength(3);
    const wednesday = day("2026-09-23");
    expect(wednesday).not.toContain(">Rest<");
    expect(wednesday.indexOf(">Gymnastics<")).toBeLessThan(wednesday.indexOf(">Cycling<"));
    // Each is a link to its details.
    const link = (id: string) => html.match(new RegExp(`<a [^>]*href="/app/activity/${id}"[^>]*>`))?.[0] ?? "";
    for (const id of ["w1", "w2", "w3"]) expect(link(id)).toContain('data-testid="today-week-watch"');
    expect(link("w2")).toContain('aria-label="Open Gymnastics, Wednesday ');
    expect(wednesday.match(/href="\/app\/activity\/w\d"/g)).toEqual(['href="/app/activity/w2"', 'href="/app/activity/w3"']);
    expect(wednesday.match(/>Completed</g)).toHaveLength(2);
    // A day with nothing is still a rest day, and the current day is still the one marker.
    expect(day("2026-09-24")).toContain(">Rest<");
    expect(html.match(/aria-current="date"/g)).toHaveLength(1);
    expect(html.split('aria-current="date"')[1]!.split("</li>")[0]).toContain(">Run<");
  });
  it("changes nothing for a week with no watch workouts", () => {
    const workouts = [{ ...lift, done: true }, swim];
    const without = renderToStaticMarkup(<TodayWeek today="2026-09-25" workouts={workouts} multiplePrograms />);
    expect(renderToStaticMarkup(<TodayWeek today="2026-09-25" workouts={workouts} watch={[]} multiplePrograms />)).toBe(without);
    expect(without).not.toContain("today-week-watch");
  });
  it("shows a workout that was begun and not finished as in progress, without a check, and a finished one with a check only", () => {
    const html = renderToStaticMarkup(<TodayWeek today="2026-09-25" multiplePrograms={false} workouts={[
      { ...lift, id: "going", href: "/app/sessions/going", started: true },
      { ...lift, id: "finished", date: "2026-09-24", href: "/app/sessions/finished", done: true, started: true },
      { ...lift, id: "planned", date: "2026-09-26", href: "/app/sessions/start/planned" },
    ]} />);
    expect(html.match(/>In progress</g)).toHaveLength(1);
    expect(html.split('dateTime="2026-09-25"')[1]!.split("</li>")[0]).toContain(">In progress<");
    expect(html.split('dateTime="2026-09-25"')[1]!.split("</li>")[0]).not.toContain(">Completed<");
    expect(html.match(/>Completed</g)).toHaveLength(1);
  });
  it("lists a workout the athlete logged themselves once, and it opens its session", () => {
    const quick = { ...lift, id: "quick", date: "2026-09-24", title: "Quick strength", program: "Quick workout", href: "/app/sessions/quick", done: true };
    const html = renderToStaticMarkup(<TodayWeek today="2026-09-25" workouts={[quick]} multiplePrograms={false} />);
    expect(html.match(/>Quick strength</g)).toHaveLength(1);
    expect(html).toContain('href="/app/sessions/quick"');
  });
  it("shows the week to an athlete with no program when something was done in it, and not when nothing was", () => {
    const render = (weekWorkouts: TodayWorkout[], weekWatch: { id: string; date: string; label: string; minutes: number; kind: null }[]) => renderToStaticMarkup(
      <TodayDashboard today="2026-09-25" workouts={[]} weekWorkouts={weekWorkouts} weekWatch={weekWatch} hasProgram={false} multiplePrograms={false} prompt={null} quickWorkout={null} />);
    expect(render([], [])).not.toContain('data-testid="today-week-strip"');
    expect(render([{ ...lift, done: true }], [])).toContain('data-testid="today-week-strip"');
    expect(render([], [{ id: "w", date: "2026-09-24", label: "Run", minutes: 30, kind: null }])).toContain('data-testid="today-week-strip"');
  });
  it("says how the Garmin sync stands in the header, in the tone of how it stands, and nothing when there is nothing to say", () => {
    const header = (garmin: { text: string; tone: "ok" | "warn" } | null) => renderToStaticMarkup(
      <TodayDashboard today="2026-09-25" workouts={[lift]} weekWorkouts={[lift]} garmin={garmin} hasProgram multiplePrograms={false} prompt={null} quickWorkout={null} />);
    const ok = header({ text: "Garmin synced 13:04", tone: "ok" });
    expect(ok).toContain('data-testid="today-garmin-status"');
    expect(ok).toContain('data-tone="ok"');
    expect(ok).toContain("Garmin synced 13:04");
    const warn = header({ text: "Garmin hasn't synced since 3 Dec", tone: "warn" });
    expect(warn).toContain('data-tone="warn"');
    expect(warn).toContain("Garmin hasn&#x27;t synced since 3 Dec");
    expect(warn).toContain("Friday 25 September");
    for (const none of [header(null), render([lift])]) expect(none).not.toContain("today-garmin-status");
    // The line is plain text: it is not a link or a button.
    expect(ok.split('data-testid="today-garmin-status"')[1]!.split("</p>")[0]).not.toMatch(/<(a|button)\b/);
  });
  it("places a selected prompt above or below the workout list without duplication", () => {
    for (const placement of ["before-workouts", "after-workouts"] as const) {
      const html = renderToStaticMarkup(<TodayDashboard today="2026-09-25" workouts={[lift]} weekWorkouts={[lift]}
        hasProgram multiplePrograms={false} prompt={<div data-testid="decision" />} promptPlacement={placement} quickWorkout={null} />);
      expect(html.match(/data-testid="decision"/g)).toHaveLength(1);
      expect(html.indexOf('data-testid="decision"') < html.indexOf('data-testid="today-card-lift"')).toBe(placement === "before-workouts");
    }
  });
  it("opens each planned workout in its own preview, including two workouts on one day", () => {
    const html = renderToStaticMarkup(<TodayWeek today="2026-09-25"
      workouts={[lift, { ...lift, id: "evening", title: "Upper A" }, { ...lift, id: "single", date: "2026-09-26" }]}
      previewIds={["lift", "evening", "single"]} multiplePrograms={false} />);
    expect(html.match(/href="#session=/g)).toHaveLength(3);
    for (const id of ["lift", "evening", "single"]) expect(html).toContain(`href="#session=${id}"`);
    expect(html).toContain('aria-label="Open Upper A, Friday 25 Sept"');
    expect(html).not.toContain('href="/app/sessions/start/');
    expect(html.match(/<a /g)).toHaveLength(4);
    expect(html).toContain('href="/app/plan?view=month"');
  });
  it("preserves overview and logged destinations for workouts without a planned drawer", () => {
    const html = renderToStaticMarkup(<TodayWeek today="2026-09-25"
      workouts={[swim, { ...lift, id: "quick", href: "/app/sessions/quick", done: true }]} multiplePrograms />);
    expect(html).toContain(`href="${swim.href}"`);
    expect(html).toContain('href="/app/sessions/quick"');
    expect(html).not.toContain('href="#session=');
  });
  it("preserves range doses and spoken reps without presenting a fixed count", () => {
    expect(workoutDose([{ movementId: "lift", kind: "back_off", sets: 5, reps: 8, setRange: { min: 3, max: 5 }, repRange: { min: 8, max: 10 } }]))
      .toEqual({ text: "3–5 × 8–10", spoken: "3 to 5 sets of 8 to 10 reps" });
  });
  it("counts aggregated and per-set prescriptions identically in the card and shared drawer", () => {
    for (const items of [
      [{ movementId: "squat", movementName: "Squat", kind: "main" as const, sets: 4, reps: 5 }],
      Array.from({ length: 4 }, () => ({ movementId: "squat", movementName: "Squat", kind: "main" as const, sets: 1, reps: 5 })),
    ]) {
      for (const detailed of [false, true]) {
        const html = renderToStaticMarkup(<WorkoutExercises items={items} detailed={detailed} />);
        expect(html).toContain('aria-label="4 sets of 5 reps"');
        expect(html.match(/data-testid="prescription-value"/g)).toHaveLength(1);
      }
    }
  });
  it("shows a warm-up-only movement once in both card and drawer", () => {
    const items = [{ movementId: "squat", movementName: "Squat", kind: "warmup" as const, sets: 1, reps: 5 }];
    for (const detailed of [false, true]) {
      const html = renderToStaticMarkup(<WorkoutExercises items={items} detailed={detailed} />);
      expect(html.match(/data-testid="prescription-value"/g)).toHaveLength(1);
    }
  });
  it("retains warm-ups and each differing set load in drawer rows", () => {
    const items = [
      { movementId: "squat", movementName: "Squat", kind: "warmup" as const, sets: 1, reps: 5, targetWeightKg: 40 },
      { movementId: "squat", movementName: "Squat", kind: "main" as const, sets: 2, reps: 5, percentTm: 70 },
      { movementId: "squat", movementName: "Squat", kind: "main" as const, sets: 1, reps: 5, percentTm: 80 },
    ];
    const html = renderToStaticMarkup(<WorkoutExercises items={items} detailed />);
    expect(html).toContain('aria-label="1 set of 5 reps, 40 kg"');
    expect(html).toContain('aria-label="2 sets of 5 reps, 70% TM"');
    expect(html).toContain('aria-label="1 set of 5 reps, 80% TM"');
    expect(renderToStaticMarkup(<WorkoutExercises items={items} />)).toContain('aria-label="3 sets of 5 reps"');
  });
  it("DC-A1 keeps live authored loads alongside quick-workout removal controls", () => {
    const items = [{ movementId: "bench", movementSlug: "bench-press-flat", movementName: "Bench press",
      kind: "main" as const, sets: 3, reps: 5, percentTm: 75, intensityLabel: "75% 1RM",
      meta: { authoredLoadRoundingKg: 2.5, programLoadBasis: { version: 1, kind: "one-rm", percent: 100, roundingKg: null } } }];
    const loadContext = { oneRmByMovementId: { bench: 102.5 } };
    const summary = renderToStaticMarkup(<WorkoutExercises items={items} loadContext={loadContext} onRemove={() => {}} />);
    expect(summary).toContain("77.5 kg");
    expect(summary).toContain('aria-label="Remove Bench press"');
    const detailed = renderToStaticMarkup(<WorkoutExercises items={items} loadContext={loadContext} onRemove={() => {}} detailed />);
    expect(detailed).toContain("77.5 kg");
    expect(detailed).not.toContain('aria-label="Remove Bench press"');
  });
  it("keeps every rehab variant and its cue, alongside labelled supersets", () => {
    const circuit = { id: "pair", name: "Superset", size: 2, rounds: 3, position: 0 };
    const html = renderToStaticMarkup(<WorkoutExercises items={[
      { kind: "tendon", movementId: "copenhagen", movementName: "Copenhagen plank", sets: 3, reps: 8, notes: "Dynamic", meta: { rehab: true } },
      { kind: "tendon", movementId: "copenhagen", movementName: "Copenhagen plank", sets: 3, holdSec: { min: 20, max: 20 }, notes: "Keep the pelvis level", meta: { rehab: true } },
      { kind: "back_off", movementId: "split", movementName: "Split squat", sets: 3, reps: 8, circuit },
      { kind: "back_off", movementId: "calf", movementName: "Calf raise", sets: 3, reps: 10, circuit: { ...circuit, position: 1 } },
    ]} />);
    expect(html).toContain("Keep the pelvis level");
    expect(html).toContain("20");
    expect(html).toContain('role="group" aria-label="Superset"');
    expect(html.match(/<h3/g)?.length).toBe(2);
  });
  it("retains structured cardio segments, station loads and effort", () => {
    const html = renderToStaticMarkup(<WorkoutExercises items={[{
      movementId: "cardio", kind: "cardio_z2", durationMin: 40,
      cardioPlan: { summary: "Mixed intervals", effort: "Steady",
        segments: [{ label: "Run", detail: "4 × 800 m" }],
        stations: [{ name: "Sled push", load: "100 kg", target: "4 × 25 m" }] },
    }]} />);
    expect(html).toContain("800 m");
    expect(html).toContain("100 kg");
    expect(html).toContain("25 m");
    expect(html).toContain("Steady");
  });
  it("retains AMRAP and timed or distance prescriptions", () => {
    expect(workoutDose([{ movementId: "squat", kind: "main", sets: 1, reps: 5, isAmrap: true }]).text).toContain("5+");
    expect(workoutDose([{ movementId: "carry", kind: "accessory", sets: 3, distanceM: { min: 20, max: 30 } }]).text).toContain("20–30 m");
    expect(workoutDose([{ movementId: "plank", kind: "accessory", sets: 3, holdSec: { min: 20, max: 30 } }]).text).toContain("20–30s");
  });
});
