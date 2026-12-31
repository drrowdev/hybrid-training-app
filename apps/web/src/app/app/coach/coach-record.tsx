import Link from "next/link";
import { IconChevron } from "@/components/coach/CoachIcons";
import { needsConfirmation } from "@/lib/coach/head-coach-limits";
import { profileSections, type ProfileSection } from "@/lib/coach/profile-navigation";
import type { Live } from "../../../../../coach/src/live";
import { byGoalDate, duration, fullDate, sportName } from "../../../../../coach/src/record";
import { loadableMaxes } from "../../../../../coach/src/strength";
import { days, outside, type Journal } from "../../../../../coach/src/training";
import styles from "./profile.module.css";

export type PreferenceEdit = { section: "schedule" | "planner" } |
  { section: "instruction"; index?: number; message?: number };

export function usualDays(state: Journal) {
  const selected = days.filter(day => (state.regularDays ?? state.available).includes(day));
  return selected.length === days.length && !state.daysConfirmed ? [] : selected;
}

export function SportDays({ program, coach }: { program: Live["athlete"]["external"][number]; coach: boolean }) {
  const schedule = days.filter(d => program.days.includes(d)).join(", ");
  if (coach) return schedule ? <small>Preferred days: {schedule}</small> : null;
  return <small>{[schedule, program.minutes ? `${duration(program.minutes)} a week` : "Weekly time not set"].filter(Boolean).join(" · ")}</small>;
}

export function WorkoutPlanners({ record, edit, editTime }: {
  record: Live; edit: () => void; editTime?: (sport: string) => void;
}) {
  const { athlete, state } = record;
  if (!athlete.external.length) return null;
  const elsewhere = outside(athlete, state);
  return <>
    <div className={styles.sectionHeading}>
      <div><strong>Who plans my workouts</strong>
        {athlete.external.filter(p => !elsewhere.includes(p)).map(p =>
          <small key={p.sport}>{sportName(p.sport)} workouts · Head Coach{p.days.length > 0 && ` · ${p.days.join(", ")}`}</small>)}
      </div>
      <button aria-label="Edit workout planners" onClick={edit}>Edit</button>
    </div>
    {elsewhere.length > 0 && <h3>Planned elsewhere</h3>}
    {elsewhere.map(p => <div className={styles.sectionHeading} key={p.sport}>
      <div><strong>{sportName(p.sport)}</strong><SportDays program={p} coach={false} /></div>
      {editTime && <button aria-label={`${p.minutes === null ? "Add time" : "Edit weekly time"} for ${sportName(p.sport)}`}
        onClick={() => editTime(p.sport)}>{p.minutes === null ? "Add time" : "Edit"}</button>}
    </div>)}
  </>;
}

function Facts({ lines }: { lines: string[] }) {
  return lines.length ? <ul>{lines.map((line, i) => <li key={i}>{line}</li>)}</ul> : <p>Not set</p>;
}

export function CoachRecord({ record, section, edit, show, query, confirmNone }: {
  record: Live; section: ProfileSection; edit: (target: PreferenceEdit) => void;
  show: (section: ProfileSection) => void; query: string; confirmNone?: () => void;
}) {
  const { athlete, state, profileDetails: facts } = record;
  const usual = usualDays(state);
  const schedule = usual.length === days.length ? "Every day" : usual.join(", ") || "Not set";
  const maxes = loadableMaxes(athlete.maxes);
  const status = facts?.limitationStatus ?? (needsConfirmation(athlete.limitations) ? "unknown" : athlete.limitations.length ? "active" : "none");
  const temporary = state.reminderExpiry ?? [];
  const instructions = state.reminders.map((line, index) => ({ line, index, until: temporary.find(entry => entry.line === line)?.until }));
  const regular = instructions.filter(i => !i.until);
  const expiring = instructions.filter(i => i.until).sort((a, b) => a.until!.localeCompare(b.until!));
  if (section === "home") {
    const next = athlete.goals.filter(g => g.date || g.blockThrough).sort(byGoalDate)[0];
    const count = athlete.goals.length;
    const summary = {
      goals: count ? [`${count} goal${count === 1 ? "" : "s"}`, next && `${sportName(next.sport)} · ${fullDate((next.date ?? next.blockThrough)!)}`].filter(Boolean).join(" · ") : "Add a goal",
      availability: [usual.length ? schedule : "Days not set", athlete.weeklyLimit && `Up to ${duration(athlete.weeklyLimit)} a week`].filter(Boolean).join(" · "),
      memory: instructions.length ? [regular.length && `${regular.length} regular`, expiring.length && `${expiring.length} temporary`].filter(Boolean).join(" · ") : "Training background and instructions",
      details: ["Swimming", "equipment", maxes.length ? `${maxes.length} saved max${maxes.length === 1 ? "" : "es"}` : "1-rep maxes"].join(", "),
    };
    return <>
      {status !== "none" && <button className={styles.attention} onClick={() => show("details")}>
        {status === "unknown" ? "Confirm training limitations" : "Review active limitations"}<IconChevron />
      </button>}
      <div className={styles.menu}>
        {(Object.keys(summary) as (keyof typeof summary)[]).map(key => <button key={key} onClick={() => show(key)}>
          <span>{profileSections[key]}<small>{summary[key]}</small></span><IconChevron />
        </button>)}
        <Link href={`/app/settings${query}`} prefetch={false}>
          <span>Coach settings<small>Planner, privacy and spending</small></span><IconChevron />
        </Link>
      </div>
    </>;
  }
  if (section === "availability") return <section className={styles.record}>
    <h2>Weekly schedule</h2>
    <div className={styles.sectionHeading}>
      <div><strong>Usual training days</strong><small>{schedule}</small></div>
      <button aria-label="Edit training days" onClick={() => edit({ section: "schedule" })}>{usual.length ? "Edit" : "Set days"}</button>
    </div>
  </section>;
  if (section === "health" || section === "details") return <section className={styles.record}>
    <div className={status !== "none" ? styles.notice : undefined}>
      <h2>Limitations</h2>
      {status === "unknown" ? <>
        <p>Do you have any pain or limitations that affect training?</p>
        <div className={styles.links}>
          <Link href={`/app/recovery/injuries${query}`}>Add a limitation</Link>
          {confirmNone && <button onClick={confirmNone}>I have no current limitations</button>}
        </div>
      </> : <>
        {status === "none" ? <p>No current limitations</p> : <Facts lines={facts?.limitations ?? athlete.limitations} />}
        <Link href={`/app/recovery/injuries${query}`}>{status === "none" ? "Add a limitation" : "Manage limitations"}</Link>
      </>}
    </div>
    <div className={styles.sectionHeading}><h2>Swimming</h2>
      <Link aria-label="Edit swimming" href={`/app/settings/swim${query}`}>Edit</Link></div>
    <Facts lines={facts?.swimming ?? []} />
    <div className={styles.sectionHeading}><h2>Equipment</h2>
      <Link aria-label="Edit equipment" href={`/app/settings/equipment${query}`}>Edit</Link></div>
    <Facts lines={facts?.equipment ?? []} />
    <div className={styles.sectionHeading}><h2>1-rep maxes</h2>
      <Link aria-label="Edit 1-rep maxes" href={`/app/settings/training-maxes${query}`}>Edit</Link></div>
    {maxes.length ? <dl>{maxes.map(m => <div key={m.exercise}><dt>{m.exercise}</dt><dd>{m.kg} kg
      {m.updatedOn && <small>{fullDate(m.updatedOn)}</small>}</dd></div>)}</dl> : <p>No maxes saved.</p>}
  </section>;
  if (section === "memory" || section === "preferences") return <section className={styles.record}>
    {section === "preferences" && <WorkoutPlanners record={record} edit={() => edit({ section: "planner" })}
      editTime={() => show("availability")} />}
    <div className={styles.sectionHeading}>
      <h2>Instructions</h2>
      <button className="cp-btn primary" onClick={() => edit({ section: "instruction" })}>Add instruction</button>
    </div>
    {!instructions.length && <p>No saved instructions.</p>}
    {[regular, expiring].map((group, i) => group.length > 0 && <div key={i}>
      <h3>{i ? "Temporary" : "Regular"}</h3>
      <ul>{group.map(({ line, index, until }) => <li className={styles.instruction} key={index}>
        <span>{line}{until && <small>Until {fullDate(until)}</small>}</span>
        <button aria-label={`Edit instruction ${index + 1}`} onClick={() => edit({ section: "instruction", index })}>Edit</button>
      </li>)}</ul>
    </div>)}
    {facts?.preferences.length ? <><h2>Training preferences</h2><Facts lines={facts.preferences} /></> : null}
    <div className={styles.sectionHeading}><h2>Training background</h2>
      <Link aria-label="Edit training background" href={`/app/settings/profile${query}#training-notes`}>Edit</Link>
    </div>
    <Facts lines={facts?.background ?? []} />
  </section>;
  return null;
}
