import Link from "next/link";
import type { TrainingCommitment, StandaloneSwimTrainingStatus } from "@hta/domain";
import { addDaysToYmd, mondayOfYmd } from "@/lib/dates";
import { SWIM_TRAINING_LABEL } from "@/lib/swim/activity-presentation";
import { swimWorkoutHref } from "@/lib/swim/return-context";
import { programWorkoutTitle } from "@/lib/programs/presentation";
import type { WeekWatchRow } from "@/lib/today/week-watch";
import styles from "./ProgramBuilder.module.css";
import type { TodayWorkout } from "@/components/today/TodayDashboard";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function TrainingWeek({ entries, today, heading = "This week", authoredBlockId, authoredBlockIds = [], programLabels = {}, primaryPreviewIds = [], swimStatuses = {}, sessionLinks = {}, templateBlockIds = [], showWorkoutEditing = true, watch = [], headWorkouts = [] }: {
  headWorkouts?: TodayWorkout[];
  entries: TrainingCommitment[]; today: string; heading?: string; authoredBlockId?: string;
  authoredBlockIds?: readonly string[];
  programLabels?: Readonly<Record<string, string>>;
  primaryPreviewIds?: readonly string[];
  swimStatuses?: Readonly<Record<string, StandaloneSwimTrainingStatus>>;
  sessionLinks?: Readonly<Record<string, string>>;
  templateBlockIds?: readonly string[];
  showWorkoutEditing?: boolean;
  /** The watch's workouts of the week that no entry is. */
  watch?: readonly Pick<WeekWatchRow, "id" | "date" | "label" | "minutes">[];
}) {
  const monday = mondayOfYmd(today);
  const previewIds = new Set(primaryPreviewIds);
  const editableBlocks = new Set([...authoredBlockIds, ...(authoredBlockId ? [authoredBlockId] : [])]);
  const showProgramLabels = Object.keys(programLabels).length > 0;
  return <section className={styles.panel} aria-label={heading}>
    <div className={styles.row}><h2>{heading}</h2><Link className={styles.button} href="/app/plan">Schedule</Link></div>
    <div className={styles.week}>{DAYS.map((day, index) => {
      const date = addDaysToYmd(monday, index);
      const workouts = entries.filter((entry) => entry.date === date && entry.state !== "rest");
      const recorded = watch.filter((row) => row.date === date);
      const rest = entries.some((entry) => entry.date === date && entry.state === "rest");
      return <div key={date} className={styles.day}>
        <div><strong>{day}</strong><time className={styles.muted} dateTime={date}>{date.slice(8)}</time></div>
        <div className={styles.week}>{workouts.length === 0 && recorded.length === 0 ? <span className={styles.muted}>{rest ? "Planned rest" : "No workout scheduled"}</span>
          : <>{workouts.map((entry) => {
            const head = headWorkouts.find(w => w.id === entry.id);
            if (head) return <Link key={entry.id} href={head.href} className={`${styles.weekWorkout} ${styles.headWorkout}`}
              style={{ textDecoration: "none", color: "var(--cp-text)", padding: "8px 0" }}>
              <div><strong>{head.title}</strong><div className={styles.muted}>{head.program} · {head.minutes} min</div></div>
              <span className={styles.muted}>{head.done ? "Completed" : head.sessionId ? "Resume" : "View workout"}</span>
            </Link>;
            const preview = entry.source === "primary" && entry.state === "scheduled" && previewIds.has(entry.id);
            // Native hash navigation reaches the existing drawer's hashchange listener.
            const WorkoutLink = preview ? "a" : Link;
            const href = preview ? `#session=${entry.id}` : entry.source === "swim" ? swimWorkoutHref(entry.id, "today")
              : entry.source === "session" ? `/app/sessions/${entry.id}`
              : sessionLinks[entry.id] ? `/app/sessions/${sessionLinks[entry.id]}` : `/app/sessions/start/${entry.id}`;
            const swimStatus = entry.source === "swim" ? swimStatuses[entry.id] : undefined;
            const programLabel = entry.source === "primary" && entry.programId !== null ? programLabels[entry.programId] : entry.source === "swim" && showProgramLabels ? "Swimming" : undefined;
            return <div key={`${entry.source}:${entry.id}`}><WorkoutLink className={styles.weekWorkout}
              style={{ textDecoration: "none", color: "var(--cp-text)", padding: "8px 0" }} href={href}>
              <div><strong>{programWorkoutTitle(entry.title, entry.programId !== null && templateBlockIds.includes(entry.programId))}</strong>{programLabel && <div className={styles.muted}>{programLabel}</div>}</div><span className={styles.muted}>{swimStatus && swimStatus !== "scheduled" && swimStatus !== "started" ? SWIM_TRAINING_LABEL[swimStatus] : swimStatus === "started" || entry.state === "started" ? "Resume" : entry.state === "completed" ? "Completed" : entry.state === "paused" ? "Paused" : preview ? "Preview" : "Start workout"}</span>
            </WorkoutLink>{showWorkoutEditing && entry.source === "primary" && entry.programId !== null && editableBlocks.has(entry.programId) && entry.state === "scheduled" && entry.date >= today &&
              <Link className={styles.button} aria-label={`Edit ${entry.title}`} href={`/app/program/build?edit=${entry.programId}&workout=${entry.id}`}>Edit workout</Link>}</div>;
          })}{recorded.map((row) => <Link key={`watch:${row.id}`} className={styles.weekWorkout} href={`/app/activity/${row.id}`}
            style={{ textDecoration: "none", color: "var(--cp-text)", padding: "8px 0", minHeight: 44 }} data-testid="week-watch">
            <div><strong>{row.label}</strong><div className={styles.muted}>{row.minutes} min</div></div><span className={styles.muted}>Completed</span>
          </Link>)}</>}</div>
      </div>;
    })}</div>
  </section>;
}
