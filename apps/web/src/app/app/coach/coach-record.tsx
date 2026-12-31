import Link from "next/link";
import type { Live } from "../../../../../coach/src/live";
import { absenceText, duration, limitText, sportName } from "../../../../../coach/src/record";
import { days, outside } from "../../../../../coach/src/training";
import styles from "./profile.module.css";

export type PreferenceEdit = { section: "schedule" } | { section: "instruction"; index?: number };

export function SportDays({ program, coach }: { program: Live["athlete"]["external"][number]; coach: boolean }) {
  const schedule = days.filter(d => program.days.includes(d)).join(", ");
  if (coach) return schedule ? <small>Preferred days: {schedule}</small> : null;
  return <small>{[schedule, program.minutes ? `${duration(program.minutes)} a week` : "Weekly time unknown"].filter(Boolean).join(" · ")}</small>;
}

export function CoachRecord({ record, edit }: {
  record: Live; edit: (target: PreferenceEdit) => void;
}) {
  const { athlete, state } = record;
  const usual = days.filter(day => (state.regularDays ?? state.available).includes(day));
  const elsewhere = outside(athlete, state);
  const reservations = Object.entries(athlete.fixedMinutes ?? {});
  return <>
    <section className={styles.record}>
      <div className={styles.sectionHeading}>
        <h3>Training preferences</h3>
        <button aria-label="Edit training preferences" onClick={() => edit({ section: "schedule" })}>Edit</button>
      </div>
      <dl>
        <div><dt>Usual days</dt><dd>{usual.length === days.length ? "Every day" : usual.join(", ") || "None"}</dd></div>
        <div><dt>Weekly limit</dt><dd>{athlete.weeklyLimit === null ? "Not set" : duration(athlete.weeklyLimit)}</dd></div>
        {athlete.allowsDoubles !== null && <div><dt>Two sessions a day</dt><dd>{athlete.allowsDoubles ? "Yes" : "No"}</dd></div>}
        {reservations.map(([sport, minutes]) =>
          <div key={sport}><dt>{sportName(sport)} time reserved</dt><dd>{duration(minutes)} a week</dd></div>)}
        {athlete.external.map(p => <div key={p.sport}>
          <dt>{sportName(p.sport)} workouts</dt>
          <dd>{elsewhere.includes(p) ? "Planned elsewhere" : "Planned by Coach"}
            <SportDays program={p} coach={!elsewhere.includes(p)} />
          </dd>
        </div>)}
      </dl>
      {athlete.limits.map((limit, i) => <p key={i}>{limitText(limit)}</p>)}
      {athlete.absences.map((absence, i) => <p key={i}>Unavailable: {absenceText(absence)}</p>)}
      {athlete.limitations.length > 0 && <><h4>Training restrictions</h4>
        <ul>{athlete.limitations.map((item, i) => <li key={i}>{item}</li>)}</ul></>}
      {athlete.preferences.length > 0 && <details>
        <summary>Training notes &amp; settings</summary>
        <ul>{athlete.preferences.map((item, i) => <li key={i}>{item}</li>)}</ul>
      </details>}
      <div className={styles.links}>
        <Link href="/app/settings/profile">Edit training notes</Link>
        <Link href="/app/settings/swim">Swim settings</Link>
        <Link href="/app/settings/training-maxes">Training maxes</Link>
      </div>
    </section>
    <section className={styles.record}>
      <div className={styles.sectionHeading}>
        <h3>What Coach remembers</h3>
        <button aria-label="Add instruction" onClick={() => edit({ section: "instruction" })}>Add</button>
      </div>
      {state.reminders.length ? <ul>{state.reminders.map((line, index) => <li className={styles.instruction} key={index}>
        <span>{line}</span>
        <button aria-label={`Edit instruction ${index + 1}`} onClick={() => edit({ section: "instruction", index })}>Edit</button>
      </li>)}</ul> : <p>No saved instructions.</p>}
    </section>
    <p>{record.canConsult ? "Azure reviews your training and messages." : "Coaching is off."}</p>
  </>;
}
