import { useEffect, type ReactNode } from "react";
import { trainingHistory, weeklyPerformance, weekReview } from "./recall";
import { byGoalDate, duration, fullDate, goalDates, sportName, stamp } from "./record";
import { order, sessionDate, weekOf, type Evidence, type Journal, type Session } from "./training";

function GoalTrends({ athlete, state }: { athlete: Evidence; state: Journal }) {
  const recent = weeklyPerformance(trainingHistory(athlete, state), weekOf(athlete.asOf)).slice(-4);
  const goals = athlete.goals.toSorted(byGoalDate);
  const sports = new Set(recent.flatMap(w => w.sessions.map(s => s.sport)));
  const relevant = [...new Set(goals.flatMap(g => g.course ? ["swim", "bike", "run"] : [g.sport]))];
  const columns = [...new Set([...relevant.filter(s => sports.has(s)), ...sports])];
  return <section className="goal-trends">
    <h2>{goals.length ? "Training toward your goals" : "Recent training"}</h2>
    {goals.map((goal, i) => <div key={i} className="goal">
      <strong>{goal.title}</strong><span>{goalDates(goal)}</span>
    </div>)}
    {columns.length ? <table>
      <caption>Logged minutes · last four full weeks</caption>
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
    </table> : <p>No workouts logged in the last four full weeks.</p>}
    <a href="/app/sessions">Training log</a>
  </section>;
}

function Approval({ approval, athlete, state, actions, latest }: {
  approval: Journal["archive"][number]; athlete: Evidence; state: Journal; latest: boolean;
  actions: (week: string, item: Session) => ReactNode;
}) {
  const { week } = approval;
  const plan = { ...approval.plan, sessions: approval.plan.sessions.toSorted(order) };
  const review = weekReview({ ...approval, plan }, athlete, state);
  const confirmed = review.sessions.filter(s => s.status === "linked" || s.status === "completed");
  const skipped = review.sessions.filter(s => s.status === "skipped");
  const elapsed = review.sessions.filter(s => s.status === "unknown" && sessionDate(week, s.day) <= athlete.asOf);
  const open = week === weekOf(athlete.asOf);
  return <details className="approval" open={latest}>
    <summary>
      <strong>{open ? "This week" : `Week of ${fullDate(week)}`}</strong>
      <span>{confirmed.length} of {review.sessions.length} confirmed</span>
    </summary>
    <p>{duration(review.prescribedMinutes)} planned by Coach
      {skipped.length > 0 && ` · ${skipped.length} skipped`}{elapsed.length > 0 && ` · ${elapsed.length} unconfirmed`}</p>
    {review.sessions.map((s, i) => {
      const item = plan.sessions[i]!;
      const date = sessionDate(week, item.day);
      const status = s.status === "skipped" ? "Skipped" : s.status === "unknown"
        ? date > athlete.asOf ? "Upcoming" : "Unconfirmed"
        : s.actualMinutes === null ? "Confirmed · untimed" : `${duration(s.actualMinutes, s.mayBeSetSpan)} logged`;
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
    <section>
      <h2>Planned vs confirmed</h2>
      {!started.length && <p>{state.accepted ? `Your first approved week starts ${fullDate(state.week)}.` : "No approved weeks yet."}</p>}
      {review}
      {ask && <button className="cp-btn" onClick={ask}>Ask Coach about my progress</button>}
      {started.map((approval, i) => <Approval key={approval.week} approval={approval}
        athlete={athlete} state={state} actions={actions} latest={i === 0} />)}
    </section>
    <GoalTrends athlete={athlete} state={state} />
  </div>;
}
