import { useState } from "react";
import Link from "next/link";
import { observedTime } from "../../../../../coach/src/App";
import { CoachText } from "../../../../../coach/src/CoachText";
import type { Live } from "../../../../../coach/src/live";
import { conversation, trainingHistory } from "../../../../../coach/src/recall";
import { absenceText, distance, duration, fullDate, limitText, setDetails, sportName } from "../../../../../coach/src/record";
import { loadableMaxes } from "../../../../../coach/src/strength";
import { days, pastDay, type Evidence } from "../../../../../coach/src/training";
import styles from "./profile.module.css";

function Lines({ values }: { values: string[] }) {
  return <ul>{values.map((value, i) => <li key={i}>{value}</li>)}</ul>;
}

const sources = {
  entered: "Entered", derived_amrap: "Estimated from reps", derived_rpe: "Estimated from effort",
  scheduled_progression: "Scheduled increase",
};

function HistoryEntry({ session }: { session: Evidence["history"][number] }) {
  const { watch, reportedResult, sets, metres, effort, unverifiedLogRpe } = session;
  const intervals = watch?.intervals;
  const title = <><strong>{sportName(session.sport)} · {observedTime(session)}</strong>
    {metres !== undefined && ` · ${distance(metres)}`}{effort !== undefined && ` · Effort ${effort}/10`}
    <small>{fullDate(session.date)} {session.time}</small></>;
  if (!sets?.length && !reportedResult && !watch && unverifiedLogRpe === undefined) return title;
  return <details><summary>{title}</summary>
    {unverifiedLogRpe !== undefined && <p>Unverified log rating: {unverifiedLogRpe}/10</p>}
    {watch && <p>{[
      watch.recordedSeconds && `${watch.recordedSeconds} s recorded`,
      watch.movingSeconds && `${watch.movingSeconds} s moving`,
      watch.averageWatts && `${watch.averageWatts} W average`,
      watch.ascentM !== undefined && `${watch.ascentM} m ascent`,
      watch.poolLengthM && `${watch.poolLengthM} m pool`, watch.openWater && "Open water",
    ].filter(Boolean).join(" · ")}</p>}
    {intervals && <p>{[`${intervals.repeats} repeats`, intervals.workSeconds && `${intervals.workSeconds} s of work`,
      intervals.workMetres && `${distance(intervals.workMetres)} of work`].filter(Boolean).join(" · ")}</p>}
    {reportedResult && <>
      <p>{reportedResult.competition ? "Competition" : "Reported result"}{reportedResult.finishSeconds !== undefined && ` · ${reportedResult.finishSeconds} s`}</p>
      <Lines values={reportedResult.splits.map(split => `${split.label} · ${split.seconds} s`)} />
    </>}
    {sets && <Lines values={sets.map(set => `${set.exercise} · ${setDetails(set)}`)} />}
  </details>;
}

export function CoachRecord({ record, edit }: {
  record: Live; edit: (section: "instructions" | "schedule") => void;
}) {
  const { athlete, state } = record;
  const [count, show] = useState(12);
  const history = trainingHistory(athlete, state);
  const usable = new Set(loadableMaxes(athlete.maxes));
  const recent = conversation(state, "");
  const messages = recent.conversation.filter(m => m.role === "athlete");
  const decisions = state.decisions.filter(d => d.outcome !== "superseded");
  const available = days.filter(day => state.available.includes(day) && !pastDay(athlete, state.week, day));
  const usual = days.filter(day => (state.regularDays ?? state.available).includes(day));
  return <section className={styles.record}>
    <h3>What Coach knows</h3>
    <p>As of {fullDate(athlete.asOf)}. Coach draws on different parts of this record for each question and training week.</p>
    <details>
      <summary>Standing instructions <span>{state.reminders.length}</span></summary>
      {state.reminders.length ? <Lines values={state.reminders} /> : <p>No saved instructions.</p>}
      <button onClick={() => edit("instructions")}>Edit instructions</button>
    </details>
    <details>
      <summary>Availability &amp; limits</summary>
      <dl>
        <div><dt>Usual days</dt><dd>{usual.join(", ") || "None"}</dd></div>
        <div><dt>Remaining · week of {fullDate(state.week)}</dt><dd>{available.join(", ") || "None"}</dd></div>
        <div><dt>Weekly limit</dt><dd>{athlete.weeklyLimit === null ? "Not set" : duration(athlete.weeklyLimit)}</dd></div>
        <div><dt>Two sessions a day</dt><dd>{athlete.allowsDoubles === null ? "Not specified" : athlete.allowsDoubles ? "Yes" : "No"}</dd></div>
      </dl>
      <Lines values={athlete.limits.map(limitText)} />
      {athlete.absences.length > 0 && <><h4>Unavailable</h4><Lines values={athlete.absences.map(absenceText)} /></>}
      {athlete.limitations.length > 0 && <><h4>Training restrictions</h4><Lines values={athlete.limitations} /></>}
      <button onClick={() => edit("schedule")}>Edit training days</button>
    </details>
    <details>
      <summary>Preferences &amp; notes <span>{athlete.preferences.length}</span></summary>
      {athlete.preferences.length ? <Lines values={athlete.preferences} /> : <p>No preferences recorded.</p>}
      <div className={styles.links}><Link href="/app/settings/profile">Training notes</Link><Link href="/app/settings/swim">Swim settings</Link></div>
    </details>
    <details>
      <summary>Bookings &amp; outside programs</summary>
      {!athlete.bookings.length && !athlete.external.length && !athlete.fixedMinutes && <p>No bookings or outside programs.</p>}
      <ul>{athlete.bookings.map((b, i) => <li key={i}>
        {b.sport === "swim" && b.id ? <Link href={`/app/swim/${b.id}`}>{b.title}</Link> : b.title}
        <small>{fullDate(b.date)} · {b.minutes ? `About ${b.minutes} min` : "Time unknown"}</small>
        {b.plannedMain?.length ? <div>Main set: {b.plannedMain.map(m => `${m.distance} ${m.effort}`).join(", ")}</div> : null}
      </li>)}</ul>
      {athlete.fixedMinutes && <Lines values={Object.entries(athlete.fixedMinutes).map(([sport, minutes]) =>
        `${sportName(sport)} · ${duration(minutes)} reserved each week`)} />}
      <ul>{athlete.external.map(p => <li key={p.sport}>
        <strong>{sportName(p.sport)}</strong> · {state.delegated.includes(p.sport) ? "Coach plans these sessions" : "Planned elsewhere"}
        <small>{["Outside plan", p.days.join(", "), p.minutes ? `${duration(p.minutes)} per week` : "Weekly time unknown"].filter(Boolean).join(" · ")}</small>
      </li>)}</ul>
      {athlete.external.length > 0 && <button onClick={() => edit("schedule")}>Change who plans these sessions</button>}
    </details>
    <details>
      <summary>Training history <span>{history.length}</span></summary>
      {athlete.recentEvents?.length ? <><h4>Recent events</h4>
        <Lines values={athlete.recentEvents.map(e => `${e.title} · ${fullDate(e.date)} · ${e.completion === "unknown" ? "Completion unknown" : e.completion}`)} />
      </> : null}
      {history.length ? <ul>{history.slice(-count).reverse().map((entry, i) => <li key={i}><HistoryEntry session={entry} /></li>)}</ul>
        : <p>No sessions recorded.</p>}
      {count < history.length && <button onClick={() => show(count + 12)}>Show older sessions</button>}
      <Link href="/app/sessions">View training log</Link>
    </details>
    <details>
      <summary>Lift maxes <span>{athlete.maxes.length}</span></summary>
      {!athlete.maxes.length && <p>No saved maxes.</p>}
      <dl>{athlete.maxes.map((m, i) => <div key={i}>
        <dt>{m.exercise}<small>{[m.source && sources[m.source], m.updatedOn && fullDate(m.updatedOn),
          !usable.has(m) && "Not used to set weights"].filter(Boolean).join(" · ")}</small></dt><dd>{m.kg} kg</dd>
      </div>)}</dl>
      <Link href="/app/settings/training-maxes">Edit training maxes</Link>
    </details>
    <details>
      <summary>Decisions &amp; conversation</summary>
      <p>Coach can recall relevant older messages and answers.</p>
      {messages.length > 0 && <><h4>Recent messages from you</h4><Lines values={messages.map(m => m.text)} /></>}
      {recent.recentAnswers.length > 0 && <><h4>Recent answers</h4>
        <ul>{recent.recentAnswers.map((a, i) => <li key={i}><small>Week of {fullDate(a.week)}</small>{a.text}<div>{a.answer}</div></li>)}</ul>
      </>}
      {decisions.length > 0 && <><h4>Plan decisions</h4>
        {decisions.slice().reverse().map((d, i) => <details key={i}><summary>
          {d.outcome === "accepted" ? "Accepted" : "Declined"} · week of {fullDate(d.week)}
        </summary><CoachText text={d.proposal.block} /></details>)}
      </>}
    </details>
    <p>{record.canConsult ? "Azure reviews your training and messages." : "Coaching is off."}</p>
  </section>;
}
