import { useEffect, type ReactNode } from "react";
import { addDaysISO } from "../../../packages/domain/src/swimming";
import { demand, goalSports, sportPractice, trainingHistory, weeklyPerformance, weekReview } from "./recall";
import { byGoalDate, distance, duration, fullDate, goalDates, goalDetails, setDetails, sportName, stamp, unmatchedWorkouts } from "./record";
import { progressComparison } from "./progress-comparison";
import { historyWeeks, order, sessionDate, weekOf, type Evidence, type Journal, type Session } from "./training";

function goalPractice(goal: Evidence["goals"][number], history: Evidence["history"], index: number, seen: Map<string, number>) {
  if (goal.sport === "general") {
    const last = history.at(-1);
    return <p>{last ? `${history.length} ${history.length === 1 ? "workout" : "workouts"} logged · Latest: ${sportName(last.sport)}, ${fullDate(last.date)}`
      : "No workouts logged"}</p>;
  }
  return <dl>{goalSports(goal).map(sport => {
    const { longest, farthest, latest } = sportPractice(history, sport);
    const requirement = demand(goal, sport);
    const target = requirement?.metres;
    const exact = target && history.findLast(w => w.sport === sport && w.metres === target);
    const row = exact || (sport === "strength" ? latest : farthest ?? longest ?? latest);
    const comparison = progressComparison(history, goal, sport);
    const key = JSON.stringify([sport, comparison?.basis ?? row]);
    const shared = seen.get(key);
    if (shared === undefined && row) seen.set(key, index);
    const label = sport === "strength" ? "Latest" : row === farthest ? "Farthest" : row === longest ? "Longest" : "Latest";
    const detail = row && [
      row.metres !== undefined && distance(row.metres),
      row.minutes !== null && duration(row.minutes, row.mayBeSetSpan),
      row.effort !== undefined && `Effort ${row.effort}/10`,
    ].filter(Boolean).join(" · ");
    return <div key={sport}>
      <dt>{sportName(sport)}</dt>
      <dd>{row ? <>
        {shared !== undefined ? <a href={`#goal-${shared}`}>See comparison above</a> : comparison ? <>
          <p>{comparison.finding}</p>
          <details><summary>{sport === "strength" ? "Compare sets" : "Compare workouts"}</summary>
            {comparison.basis.map(line => <p key={line}>{line}</p>)}
          </details>
        </> : <>
          <strong>{detail || "Time unknown"}</strong>
          <small>{exact ? "At goal distance" : label} · {fullDate(row.date)}</small>
        </>}
        {comparison?.implication && <p>{comparison.implication}</p>}
        {target && !exact && <p>No {distance(target)} result to compare with your {goal.course ? `${sportName(sport).toLowerCase()} leg` : "goal"}.</p>}
        {shared === undefined && !comparison && !!row.metres && row.effort === undefined && <p>Effort wasn’t logged.</p>}
        {shared === undefined && !comparison && sport === "swim" && !!row.metres && (!row.watch?.poolLengthM || !row.watch.movingSeconds) &&
          <p>Comparing pool pace needs moving time and pool length.</p>}
        {shared === undefined && sport === "strength" && !!row.sets?.length && <details>
          <summary>Recorded sets</summary>
          {row.sets.map((set, i) => <p key={i}>{set.exercise} · {setDetails(set)}</p>)}
        </details>}
      </> : "No workout logged"}</dd>
    </div>;
  })}</dl>;
}

function GoalTrends({ athlete, state, ask }: { athlete: Evidence; state: Journal; ask: (() => void) | undefined }) {
  const history = trainingHistory(athlete, state);
  const since = addDaysISO(athlete.asOf, 1 - historyWeeks * 7);
  const practice = history.filter(s => s.date >= since && s.date <= athlete.asOf);
  const recent = weeklyPerformance(history, weekOf(athlete.asOf)).slice(-4);
  const goals = athlete.goals.toSorted(byGoalDate);
  const sports = new Set(recent.flatMap(w => w.sessions.map(s => s.sport)));
  const columns = [...sports];
  const seen = new Map<string, number>();
  return <section className="goal-trends">
    <h2>{goals.length ? "Goal progress" : "Recent training"}</h2>
    {goals.length > 0 && <p>Logged workouts · {fullDate(since)} – {fullDate(athlete.asOf)}</p>}
    {goals.map((goal, i) => <article key={i} id={`goal-${i}`}>
      <h3>{goal.title}</h3>{(goal.date || goal.startsOn || goal.blockThrough) && <small>{goalDates(goal)}</small>}
      {goalDetails(goal).map(line => <small key={line}>{line}</small>)}
      {goalPractice(goal, practice, i, seen)}
    </article>)}
    {!goals.length && (columns.length ? <details open>
      <summary>Logged minutes · last four full weeks</summary>
      <table>
      <thead><tr><th scope="col">Week of</th>{recent.map(w => <th scope="col" key={w.week}>{stamp(w.week)}</th>)}</tr></thead>
      <tbody>{columns.map(sport => <tr key={sport}>
        <th scope="row">{sportName(sport)}</th>
        {recent.map(w => {
          const entries = w.sessions.filter(s => s.sport === sport);
          const minutes = w.minutes?.[sport];
          const partial = entries.some(s => s.minutes === null);
          return <td key={w.week}>{!entries.length ? <span aria-label="No log">—</span>
            : minutes === undefined ? "Untimed" : <>
              {entries.some(s => s.mayBeSetSpan) && "~"}{minutes}{partial && " + untimed"}
            </>}</td>;
        })}
      </tr>)}</tbody>
    </table></details> : <p>No workouts logged in the last four full weeks.</p>)}
    {ask && <button className="cp-btn" onClick={ask}>Discuss progress</button>}
  </section>;
}

function OtherLogs({ work }: { work: Evidence["history"] }) {
  if (!work.length) return null;
  return <details className="other-logs"><summary>{work.length} unmatched {work.length === 1 ? "workout" : "workouts"}</summary>
    {work.map((row, i) => <p key={i}>{[stamp(row.date), sportName(row.sport), row.metres && distance(row.metres),
      row.minutes && duration(row.minutes, row.mayBeSetSpan)].filter(Boolean).join(" · ")}</p>)}
  </details>;
}

function Approval({ approval, athlete, state, actions, latest }: {
  approval: Journal["archive"][number]; athlete: Evidence; state: Journal; latest: boolean;
  actions: (week: string, item: Session) => ReactNode;
}) {
  const { week } = approval;
  const plan = { ...approval.plan, sessions: approval.plan.sessions.toSorted(order) };
  const review = weekReview({ ...approval, plan }, athlete, state);
  const completed = review.sessions.filter(s => s.status === "linked" || s.status === "completed");
  const skipped = review.sessions.filter(s => s.status === "skipped");
  const elapsed = review.sessions.filter(s => s.status === "unknown" && sessionDate(week, s.day) <= athlete.asOf);
  const open = week === weekOf(athlete.asOf);
  const upcoming = review.sessions.filter(s => s.status === "unknown" && sessionDate(week, s.day) > athlete.asOf);
  return <details className="approval" open={latest}>
    <summary>
      <strong>{open ? "This week" : `Week of ${fullDate(week)}`}</strong>
      <span>{completed.length} of {review.sessions.length} planned workouts completed</span>
    </summary>
    <p>{[`${duration(review.prescribedMinutes)} planned`, skipped.length && `${skipped.length} skipped`,
      elapsed.length && `${elapsed.length} not logged`, upcoming.length && `${upcoming.length} upcoming`].filter(Boolean).join(" · ")}</p>
    <OtherLogs work={unmatchedWorkouts(athlete, state, week, plan.sessions)} />
    {review.sessions.map((s, i) => {
      const item = plan.sessions[i]!;
      const date = sessionDate(week, item.day);
      const status = s.status === "skipped" ? "Skipped" : s.status === "unknown"
        ? date > athlete.asOf ? "Upcoming" : "Not logged"
        : s.actualMinutes === null ? "Logged · untimed" : `${duration(s.actualMinutes, s.mayBeSetSpan)} logged`;
      return <details key={item.id ?? i} className="outcome" id={item.id && `workout-${item.id}`}>
        <summary>
          <span>{s.day} {stamp(date)}</span><strong>{item.title}</strong>
          <span>{duration(s.plannedMinutes)} planned · <b>{status}</b></span>
        </summary>
        <p>{s.purpose}</p>
        {actions(week, item)}
      </details>;
    })}
    <h3>What to review</h3><p>{review.reassess}</p>
  </details>;
}

export function Progress({ athlete, state, actions, review, ask }: {
  athlete: Evidence; state: Journal; actions: (week: string, item: Session) => ReactNode;
  review: ReactNode; ask: (() => void) | undefined;
}) {
  const approvals = [...state.archive];
  if (state.accepted) approvals.push({ week: state.week, plan: state.accepted, results: state.results });
  const started = approvals.filter(w => w.week <= athlete.asOf).reverse();
  useEffect(() => {
    function openWorkout() {
      const target = document.getElementById(location.hash.slice(1));
      if (!(target instanceof HTMLDetailsElement) || !target.classList.contains("outcome")) return;
      const week = target.closest("details.approval");
      if (week instanceof HTMLDetailsElement) week.open = true;
      target.open = true;
      target.querySelector("summary")?.focus();
      target.scrollIntoView({ block: "center" });
    }
    openWorkout();
    window.addEventListener("hashchange", openWorkout);
    return () => window.removeEventListener("hashchange", openWorkout);
  }, []);
  return <div className="spread progress">
    <GoalTrends athlete={athlete} state={state} ask={ask} />
    <section>
      {started[0]?.week !== weekOf(athlete.asOf) && <>
        <h2>This week</h2>
        <p>{state.accepted && state.week > athlete.asOf ? `Your approved week starts ${fullDate(state.week)}.` : "No approved workouts this week."}</p>
        <OtherLogs work={unmatchedWorkouts(athlete, state, weekOf(athlete.asOf), [])} />
      </>}
      {started.map((approval, i) => <Approval key={approval.week} approval={approval}
        athlete={athlete} state={state} actions={actions} latest={i === 0} />)}
      {review}
      <a href="/app/sessions">Training log</a>
    </section>
  </div>;
}
