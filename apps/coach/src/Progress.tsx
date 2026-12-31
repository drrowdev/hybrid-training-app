import { useEffect, type ReactNode } from "react";
import { addDaysISO } from "../../../packages/domain/src/swimming";
import { demand, goalSports, sportPractice, trainingHistory, weeklyPerformance } from "./recall";
import { byGoalDate, distance, duration, fullDate, goalTitle, setDetails, sportName, stamp, weeklyView, type NativeSwim } from "./record";
import { progressComparison } from "./progress-comparison";
import { changedGoals, historyWeeks, remainingConflict, weekOf, type Evidence, type Journal, type Session } from "./training";

function findings(goals: Evidence["goals"], history: Evidence["history"]) {
  const unique = new Map<string, { title: string; finding: string; evidence: ReactNode; goals: Map<string, string | undefined>; compared: boolean }>();
  for (const goal of goals) for (const sport of goalSports(goal)) {
    const { longest, farthest, latest } = sportPractice(history, sport);
    const requirement = demand(goal, sport);
    const target = requirement?.metres;
    const exact = target && history.findLast(w => w.sport === sport && w.metres === target);
    const row = exact || (sport === "strength" ? latest : farthest ?? longest ?? latest);
    const comparison = progressComparison(history, goal, sport);
    const key = JSON.stringify([sport, comparison?.finding, comparison?.basis ?? row]);
    if (!row) continue;
    const end = goal.date ?? goal.blockThrough;
    const label = end ? `${goalTitle(goal)} · ${fullDate(end)}` : goalTitle(goal);
    const shared = unique.get(key);
    if (shared) {
      shared.goals.set(label, comparison?.implication);
      continue;
    }
    const example = sport === "strength" ? "Latest" : row === farthest ? "Farthest" : row === longest ? "Longest" : "Latest";
    const detail = row && [
      row.metres !== undefined && distance(row.metres, sport),
      row.minutes !== null && duration(row.minutes, row.mayBeSetSpan),
      row.effort !== undefined && `Effort ${row.effort}/10`,
    ].filter(Boolean).join(" · ");
    const sets = row.sets?.filter(s => setDetails(s));
    if (!comparison && !detail && !sets?.length) continue;
    const evidence = comparison ? comparison.basis.map(line => <p key={line}>{line}</p>) : <>
      <p>{fullDate(row.date)}{row.time && ` · ${row.time}`}</p>
      {sets?.map((set, i) => <p key={i}>{set.exercise} · {setDetails(set)}</p>)}
    </>;
    unique.set(key, {
      title: sportName(sport), evidence, compared: !!comparison,
      finding: comparison?.finding ?? `${exact ? "At goal distance" : example} · ${detail || sets?.[0]?.exercise}`,
      goals: new Map([[label, comparison?.implication]]),
    });
  }
  return [...unique.values()];
}

function Finding({ row }: { row: ReturnType<typeof findings>[number] }) {
  const { title, finding, goals, evidence, compared } = row;
  return <article>
    <h3>{title}</h3><p>{finding}</p>
    {[...goals].map(([goal, implication]) => <div key={goal}><small>{goal}</small>{implication && <p>{implication}</p>}</div>)}
    <details><summary>{compared ? "Compare workouts" : "Workout details"}</summary>
      {evidence}
    </details>
  </article>;
}

function GoalTrends({ athlete, state, ask }: { athlete: Evidence; state: Journal; ask: (() => void) | undefined }) {
  const history = trainingHistory(athlete, state);
  const since = addDaysISO(athlete.asOf, 1 - historyWeeks * 7);
  const practice = history.filter(s => s.date >= since && s.date <= athlete.asOf);
  const recent = weeklyPerformance(history, weekOf(athlete.asOf)).slice(-4);
  const goals = athlete.goals.toSorted(byGoalDate);
  const sports = new Set(recent.flatMap(w => w.sessions.map(s => s.sport)));
  const columns = [...sports];
  const rows = findings(goals, practice);
  const comparisons = rows.filter(row => row.compared);
  const single = rows.filter(row => !row.compared);
  const active = state.accepted;
  const checkpoint = active && state.week === weekOf(athlete.asOf) && !state.draft?.stale && !changedGoals(athlete, state) &&
    !athlete.limitations.length && !remainingConflict(athlete, state, active) ? active.reassess : undefined;
  return <section className="goal-trends">
    <div className="line">
      <h2>{rows.length ? "Goal progress" : "Recent training"}</h2>
      {ask && practice.length > 0 && <button onClick={ask}>Discuss progress</button>}
    </div>
    {rows.length > 0 && <p>{fullDate(since)} – {fullDate(athlete.asOf)}</p>}
    {comparisons.map((row, i) => <Finding key={i} row={row} />)}
    {checkpoint && <article><h3>{state.pending ? "Review · Approved week" : "This week’s review"}</h3><p>{checkpoint}</p></article>}
    {single.length > 0 && <details open={!comparisons.length && !checkpoint}>
      <summary>Individual workouts</summary>
      {single.map((row, i) => <Finding key={i} row={row} />)}
    </details>}
    {!rows.length && (columns.length ? <details open>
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
  </section>;
}

function OtherLogs({ work }: { work: Evidence["history"] }) {
  if (!work.length) return null;
  return <details className="other-logs"><summary>Other logged workouts · {work.length}</summary>
    {work.map((row, i) => <p key={i}>{[stamp(row.date), sportName(row.sport), row.metres && distance(row.metres, row.sport),
      row.minutes && duration(row.minutes, row.mayBeSetSpan)].filter(Boolean).join(" · ")}</p>)}
  </details>;
}

function Approval({ week, plan, athlete, state, actions, latest, swims }: {
  week: string; plan: Journal["accepted"]; athlete: Evidence; state: Journal; latest: boolean; swims: NativeSwim[];
  actions: (week: string, item: Session) => ReactNode;
}) {
  const view = weeklyView(athlete, state, week, plan?.sessions ?? [], swims);
  const proposed = plan && state.pending && state.draft?.week === week && !state.draft.stale
    ? weeklyView(athlete, state, week, state.pending.sessions, swims) : undefined;
  const skipped = view.entries.filter(s => s.missed);
  const waiting = view.entries.filter(s => !s.actual && !s.missed);
  const elapsed = waiting.filter(s => s.date < athlete.asOf);
  const open = week === weekOf(athlete.asOf);
  const upcoming = waiting.filter(s => s.date >= athlete.asOf);
  return <details className="approval" open={latest}>
    <summary>
      <strong>{open ? plan && state.pending ? "This week · Approved" : "This week" : `Week of ${fullDate(week)}`}</strong>
      <span>{view.entries.length ? `${view.completed} of ${view.entries.length} planned workouts completed` : "No scheduled workouts"}</span>
    </summary>
    <p>{[open ? `${view.time} ${view.logs.length ? "logged and planned" : "planned"}` :
      `${duration(view.logged, view.logs.some(w => w.mayBeSetSpan))}${view.logs.some(w => w.minutes === null) ? " + untimed" : ""} logged`, skipped.length && `${skipped.length} skipped`,
      elapsed.length && `${elapsed.length} not logged`, upcoming.length && `${upcoming.length} upcoming`].filter(Boolean).join(" · ")}</p>
    {proposed && (proposed.time !== view.time || proposed.entries.length !== view.entries.length) &&
      <p>Proposed · {proposed.entries.length} planned · {proposed.time}</p>}
    <OtherLogs work={view.extra} />
    {view.entries.map(({ item, booking, actual, missed, date, minutes, title }, i) => {
      const status = missed ? "Skipped" : !actual
        ? date > athlete.asOf ? "Upcoming" : date === athlete.asOf ? "Today" : "Not logged"
        : actual.minutes === null ? "Logged · untimed" : `${duration(actual.minutes, actual.mayBeSetSpan)} logged`;
      return <details key={item?.id ?? booking?.id ?? i} className="outcome" id={item?.id && `workout-${item.id}`}>
        <summary>
          <span>{stamp(date)}</span><strong>{title}</strong>
          <span>{minutes && `${duration(minutes, !!booking)} planned · `}<b>{status}</b></span>
        </summary>
        {booking && actual?.metres && <p>{distance(actual.metres, actual.sport)}</p>}
        {booking?.sport === "swim" && booking.id && <a href={`/app/swim/${booking.id}?from=progress`}>View swim</a>}
        {item && <><p>{item.purpose}</p>{actions(week, item)}</>}
      </details>;
    })}
    {plan && (!open || state.week !== week) && <><h3>Review</h3><p>{plan.reassess}</p></>}
  </details>;
}

export function Progress({ athlete, state, actions, review, ask, swims = [] }: {
  athlete: Evidence; state: Journal; actions: (week: string, item: Session) => ReactNode;
  review: ReactNode; ask: (() => void) | undefined; swims?: NativeSwim[] | undefined;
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
        <Approval week={weekOf(athlete.asOf)} plan={null} athlete={athlete} state={state} actions={actions} latest swims={swims} />
        {state.accepted && state.week > athlete.asOf && <p>Your approved week starts {fullDate(state.week)}.</p>}
      </>}
      {started.map(({ week, plan }, i) => <Approval key={week} week={week} plan={plan}
        athlete={athlete} state={state} actions={actions} latest={i === 0} swims={swims} />)}
      {review}
      <a href="/app/sessions">Training log</a>
    </section>
  </div>;
}
