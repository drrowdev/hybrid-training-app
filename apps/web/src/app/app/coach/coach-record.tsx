import Link from "next/link";
import { IconChevron } from "@/components/coach/CoachIcons";
import { profileSections, type ProfileSection } from "@/lib/coach/profile-navigation";
import type { Live } from "../../../../../coach/src/live";
import { duration, fullDate, sportName } from "../../../../../coach/src/record";
import { loadableMaxes } from "../../../../../coach/src/strength";
import { days, outside } from "../../../../../coach/src/training";
import styles from "./profile.module.css";

export type PreferenceEdit = { section: "schedule" | "planner" } | { section: "instruction"; index?: number };

export function SportDays({ program, coach }: { program: Live["athlete"]["external"][number]; coach: boolean }) {
  const schedule = days.filter(d => program.days.includes(d)).join(", ");
  if (coach) return schedule ? <small>Preferred days: {schedule}</small> : null;
  return <small>{[schedule, program.minutes ? `${duration(program.minutes)} a week` : "Weekly time unknown"].filter(Boolean).join(" · ")}</small>;
}

export function CoachRecord({ record, section, edit, show, query }: {
  record: Live; section: ProfileSection; edit: (target: PreferenceEdit) => void;
  show: (section: ProfileSection) => void; query: string;
}) {
  const { athlete, state } = record;
  const usual = days.filter(day => (state.regularDays ?? state.available).includes(day));
  const elsewhere = outside(athlete, state);
  const maxes = loadableMaxes(athlete.maxes);
  const schedule = usual.length === days.length ? "Every day" : usual.join(", ") || "None";
  const summary = {
    goals: athlete.goals.map(g => g.title).join(" · ") || "Add a goal",
    availability: [schedule, athlete.weeklyLimit && `Up to ${duration(athlete.weeklyLimit)} a week`].filter(Boolean).join(" · "),
    preferences: athlete.external.map(p => sportName(p.sport)).join(" · ") || "Training notes",
    health: athlete.limitations.length ? athlete.limitations.join(" · ") : "No restrictions reported",
    memory: state.reminders.at(-1) ?? "Add an instruction",
    details: maxes.length ? maxes.map(m => `${m.exercise} · ${m.kg} kg`).join(" · ") : "Swimming, equipment and 1-rep maxes",
  };
  if (section === "home") return <div className={styles.menu}>
    {(Object.keys(summary) as (keyof typeof summary)[]).map(key => <button key={key} onClick={() => show(key)}>
      <span>{profileSections[key]}<small>{summary[key]}</small></span><IconChevron />
    </button>)}
    <Link href={`/app/settings${query}`} prefetch={false}>
      <span>Coach settings<small>Planner, privacy and spending</small></span><IconChevron />
    </Link>
  </div>;
  if (section === "availability") return <div className={styles.record}>
    <div className={styles.sectionHeading}>
      <div><strong>Usual training days</strong><small>{schedule}</small></div>
      <button aria-label="Edit training days" onClick={() => edit({ section: "schedule" })}>Edit</button>
    </div>
  </div>;
  if (section === "preferences") return <section className={styles.record}>
    {athlete.external.length > 0 && <>
      <div className={styles.sectionHeading}>
        <h3>Who plans my workouts</h3>
        <button aria-label="Edit workout planners" onClick={() => edit({ section: "planner" })}>Edit</button>
      </div>
      <dl>{athlete.external.map(p => <div key={p.sport}>
        <dt>{sportName(p.sport)} workouts</dt>
        <dd>{elsewhere.includes(p) ? "Planned elsewhere" : "Planned by Coach"}
          <SportDays program={p} coach={!elsewhere.includes(p)} />
        </dd>
      </div>)}</dl>
    </>}
    <div className={styles.links}>
      <Link href={`/app/settings/profile${query}#training-notes`}>Edit training notes</Link>
      <button onClick={() => edit({ section: "instruction" })}>Add a preference</button>
    </div>
    <ul>{athlete.preferences.map((item, i) => <li key={i}>{item}</li>)}</ul>
  </section>;
  if (section === "health") return <section className={styles.record}>
    {athlete.limitations.length ? <ul>{athlete.limitations.map((item, i) => <li key={i}>{item}</li>)}</ul> : <p>No restrictions reported.</p>}
    <Link href={`/app/recovery/injuries${query}`}>Manage limitations</Link>
  </section>;
  if (section === "details") return <section className={styles.record}>
    <div className={styles.links}>
      <Link href={`/app/settings/swim${query}`}>Swimming</Link>
      <Link href={`/app/settings/equipment${query}`}>Equipment</Link>
      <Link href={`/app/settings/training-maxes${query}`}>Edit 1-rep maxes</Link>
    </div>
    <dl>{maxes.map(m => <div key={m.exercise}><dt>{m.exercise}</dt><dd>{m.kg} kg
      {m.updatedOn && <small>{fullDate(m.updatedOn)}</small>}</dd></div>)}</dl>
  </section>;
  if (section === "memory") return <section className={styles.record}>
    {state.reminders.length ? <ul>{state.reminders.map((line, index) => {
      const expiry = state.reminderExpiry?.find(entry => entry.line === line);
      return <li className={styles.instruction} key={index}>
        <span>{line}{expiry && <small>Until {fullDate(expiry.until)}</small>}</span>
        <button aria-label={`Edit instruction ${index + 1}`} onClick={() => edit({ section: "instruction", index })}>Edit</button>
      </li>;
    })}</ul> : <p>No saved instructions.</p>}
    <button className="cp-btn" onClick={() => edit({ section: "instruction" })}>Add instruction</button>
  </section>;
  return null;
}
