import { redirect } from "next/navigation";
import { createClient, getAuthUser } from "@/lib/supabase/server";
import { HeadWorkout } from "@/components/coach/HeadWorkout";
import styles from "@/components/coach/HeadWorkout.module.css";
import { BackLink } from "@/components/ui/BackLink";
import { headWorkouts } from "@/lib/coach/head-coach-workouts";
import { workoutErrors } from "@/lib/coach/head-coach-prescription";
import { startWorkout } from "@/lib/coach/start-workout";
import { todayYmd } from "@/lib/dates";
import { duration } from "../../../../../../../coach/src/record";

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
  const message = Object.entries(workoutErrors).find(([code]) => code === error)?.[1];
  const workout = (await headWorkouts(own, user.id, today)).find(w => w.id === id);
  const back = from === "coach" || from === "training" || from === "today" ? from : "plan";
  return <div className={styles.preview}>
    <BackLink href={back === "training" ? "/app/coach?view=training" : back === "coach" ? "/app/coach?view=results" : back === "today" ? "/app" : "/app/plan"}
      label={back === "training" ? "My plan" : back === "coach" ? "Progress" : back === "today" ? "Today" : "Plan"} />
    {workout?.headCoach ? <article className="cp-card">
      <div><h1>{workout.title}</h1>
        <time dateTime={workout.date}>{new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(workout.date))}</time>
        {" · "}{duration(workout.headCoach.minutes)}</div>
      <HeadWorkout item={workout.headCoach} />
      {message && <p role="alert">{message}</p>}
      {workout.done ? <a className="cp-btn primary" href={`${workout.href}?from=${back}`}>View result</a> :
        (workout.date === today || workout.sessionId) && <form action={startWorkout.bind(null, id, back)}>
          <button className="cp-btn primary">{workout.action}</button>
        </form>}
    </article> : <p role="alert">This workout is no longer in your plan.</p>}
  </div>;
}
