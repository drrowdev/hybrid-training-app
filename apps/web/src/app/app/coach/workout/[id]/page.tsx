import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient, getAuthUser } from "@/lib/supabase/server";
import { HeadWorkout } from "@/components/coach/HeadWorkout";
import styles from "@/components/coach/HeadWorkout.module.css";
import { BackLink } from "@/components/ui/BackLink";
import { headWorkouts } from "@/lib/coach/head-coach-workouts";
import { workoutErrors } from "@/lib/coach/head-coach-prescription";
import { journalStore } from "@/lib/coach/head-coach-journal";
import { startWorkout } from "@/lib/coach/start-workout";
import { todayYmd } from "@/lib/dates";
import { duration } from "../../../../../../../coach/src/record";
import { changeableWorkout } from "../../../../../../../coach/src/training";
import { coachStore } from "@/lib/coach/coach-store";
import { readHeadCoachRecord } from "@/lib/coach/head-coach-record";

export default async function WorkoutPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; from?: string }>;
}) {
  const { data: { user } } = await getAuthUser();
  if (!user) redirect("/login");
  const own = await createClient();
  const profile = await own.from("profiles").select("timezone").eq("id", user.id).single();
  if (profile.error) throw Error("Couldn’t read your time zone.");
  const today = todayYmd(profile.data.timezone ?? "UTC");
  const { id } = await params;
  const { error, from } = await searchParams;
  let message = Object.entries(workoutErrors).find(([code]) => code === error)?.[1];
  // One read, so the page and its Change link describe the same plan.
  const saved = await journalStore(own, () => own, user.id).read();
  const workout = (await headWorkouts(own, user.id, today, saved)).find(w => w.id === id);
  let booked = false;
  if (workout?.headCoach && !workout.done && !workout.sessionId && workout.date === today) {
    const coachState = await coachStore(own, user.id).state();
    if (coachState?.shared) {
      const { athlete } = await readHeadCoachRecord(own, user.id, coachState.intake, new Date());
      booked = athlete.bookings.some(b => b.date === workout.date && b.sport === workout.headCoach!.sport);
      if (booked && !message) message = workoutErrors.booking;
    }
  }
  const back = from === "coach" || from === "training" || from === "today" ? from : "plan";
  const coach = (action: string) => `/app/coach?view=training&workout=${id}&action=${action}`;
  const options = !!workout?.headCoach && !workout.done && !workout.sessionId;
  const changeable = options && !!saved && changeableWorkout(saved.definition.state, id, today);
  return <div className={styles.preview}>
    <BackLink href={back === "training" ? "/app/coach?view=training" : back === "coach" ? "/app/coach?view=results" : back === "today" ? "/app" : "/app/plan"}
      label={back === "training" ? "My plan" : back === "coach" ? "Progress" : back === "today" ? "Today" : "Plan"} />
    {workout?.headCoach ? <article className="cp-card">
      <div><h1>{workout.title}</h1>
        <time dateTime={workout.date}>{new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(workout.date))}</time>
        {" · "}{duration(workout.headCoach.minutes)}</div>
      {message && <p role="alert">{message}</p>}
      {/* Above the steps, so a long workout on a sideways phone doesn't bury it. */}
      {workout.done ? <a className="cp-btn primary" href={`${workout.href}?from=${back}`}>View result</a> :
        (workout.date === today || workout.sessionId) && <form action={startWorkout.bind(null, id, back)}>
          <button className="cp-btn primary" disabled={booked}>{workout.action}</button>
        </form>}
      <HeadWorkout item={workout.headCoach} />
      {options && <nav className={styles.actions} aria-label="Workout options">
        <Link className="cp-btn" href={coach("ask")}>Ask Coach</Link>
        {changeable && <Link className="cp-btn" href={coach("change")}>Change workout</Link>}
        {workout.date <= today && <Link className="cp-btn" href={coach("skip")}>Mark as skipped</Link>}
      </nav>}
    </article> : <p role="alert">This workout is no longer in your plan.</p>}
  </div>;
}
