import { useEffect, type ReactNode } from "react";
import { addDaysISO } from "../../../packages/domain/src/swimming";
import { clock } from "./execution";
import { trainingHistory, weeklyPerformance } from "./recall";
import { byGoalDate, dateRange, distance, duration, fullDate, goalDates, goalDetails, goalDistance, goalTitle, setDetails, sportName, stamp, weeklyView, type NativeSwim } from "./record";
import { currentReview, goalPractice, liftIndex, liftNames, liftPractice, nearDistance, targetLifts } from "./progress-comparison";
import type { Live } from "./live";
import { goalSports, historyWeeks, relevantGoals, weekOf, type Evidence, type Journal, type Session } from "./training";

type Workout = Evidence["history"][number];

function workoutResult(row: Workout) {
  const finish = row.reportedResult?.finishSeconds;
  return [
    row.metres !== undefined && distance(row.metres, row.sport),
    finish ? `Reported finish ${clock(Math.round(finish))}` : row.minutes !== null && duration(row.minutes, row.mayBeSetSpan),
    row.sport === "swim" && (row.watch?.openWater ? "Open water" : row.watch?.poolLengthM && `${row.watch.poolLengthM} m pool`),
    row.effort !== undefined && `Effort ${row.effort}/10`,
    row.maybeRecorded && `May be the ${row.maybeRecorded.time} workout`,
  ].filter(Boolean).join(" · ") || "Logged without a time";
}

function Result({ practice, shared, missing }: {
  practice: ReturnType<typeof goalPractice | typeof liftPractice>; shared: string | undefined; missing: string;
}) {
  const { row, comparison, sets, target } = practice;
  if (!row) return <small>{missing}</small>;
  if (shared) return <>
    <a href={`#${shared}`}>View {comparison ? "comparison" : "workout"} · {stamp(row.date)}</a>
    {comparison?.implication && <p>{comparison.implication}</p>}
  </>;
  if (comparison) return <>
    <p>{comparison.finding}</p>
    <small>{comparison.change}</small>
    {comparison.implication && <p>{comparison.implication}</p>}
    <details><summary>Compare workouts</summary>
      {comparison.basis.map(line => <p key={line}>{line}</p>)}
    </details>
  </>;
  const set = sets?.[0];
  return <>
    <p>{set ? setDetails(set) : workoutResult(row)}</p>
    <small>{target && row.metres && nearDistance(row.metres, target)
      ? row.metres === target ? "At goal distance" : "Near goal distance" : "Latest"} · {fullDate(row.date)}</small>
    {sets && sets.length > 1 && <details><summary>Other sets</summary>
      {sets.slice(1).map((other, i) => <p key={i}>{setDetails(other)}</p>)}
    </details>}
  </>;
}

function GoalResults({ goals, practice, index }: {
  goals: Evidence["goals"]; practice: Workout[]; index: ReturnType<typeof liftIndex>;
}) {
  const shown = new Map<string, string>();
  return goals.map((goal, position) => {
    const title = goalTitle(goal);
    const course = goal.sport === "triathlon" && goal.course;
    const stated = goal.distanceKm && goalDistance(goal.distanceKm, goal.sport);
    const lifts = targetLifts(goal);
    const rows = lifts.length ? lifts.map(({ lift, kg }) => ({
      key: lift, name: liftNames[lift], target: `${kg} kg goal`, result: liftPractice(practice, index, lift), missing: "No matching set logged",
    })) : goalSports(goal).map(sport => {
      const result = goalPractice(practice, goal, sport);
      return { key: sport, name: sportName(sport), target: course && result.target && distance(result.target, sport), result,
        missing: sport !== "strength" ? "No recent log" : goal.eventRecord?.targetTotalKg ? "No total recorded" : "No lift target set" };
    });
    const targeted = rows.some(row => row.target);
    const targetName = course ? "Leg" : "Goal";
    const details = lifts.length ? { ...goal, eventRecord: { ...goal.eventRecord, targetLiftsKg: undefined } } : goal;
    return <article key={position}>
      <h3>{title}</h3>
      <small>{goalDates(goal)}{course && ` · ${course.distance}${course.from === "the standard lengths of this distance" ? " (standard distances)" : ""}`}</small>
      {stated && !title.endsWith(` — ${stated}`) && !goal.eventRecord?.targetDistanceKm && <small>Target: {stated}</small>}
      {goalDetails(details).map(line => <small key={line}>{line}</small>)}
      {goal.sport !== "general" && <dl data-targets={targeted || undefined}>
        {targeted && <div className="goal-columns" aria-hidden="true"><span /><span>{targetName}</span><span>Logged</span></div>}
        {rows.map(({ key, name, target, result, missing }) => {
          const id = `practice-${position}-${key}`;
          // A strength session can supply different lifts to different goals.
          const source = result.row && `${practice.indexOf(result.row)}-${key}`;
          const shared = source && shown.get(source);
          if (source && !shared) shown.set(source, id);
          return <div key={key} id={id} tabIndex={-1}>
            <dt>{name}</dt>
            {targeted && <dd className="goal-target">{target ? <><span className="hidden-label">{targetName} </span>{target}</>
              : <><span aria-hidden="true">—</span><span className="hidden-label">No {targetName.toLowerCase()}</span></>}</dd>}
            <dd><Result practice={result} shared={shared} missing={missing} /></dd>
          </div>;
        })}
      </dl>}
    </article>;
  });
}

function GoalTrends({ athlete, state, ask, checkpoint, liftTargets }: {
  athlete: Evidence; state: Journal; ask: (() => void) | undefined; checkpoint: string | undefined;
  liftTargets: Live["liftTargets"];
}) {
  const history = trainingHistory(athlete, state);
  const since = addDaysISO(athlete.asOf, 1 - historyWeeks * 7);
  const practice = history.filter(s => s.date >= since && s.date <= athlete.asOf);
  const recent = weeklyPerformance(history, weekOf(athlete.asOf)).slice(-4);
  const goals = relevantGoals(athlete.goals, athlete.asOf).sort(byGoalDate);
  const columns = [...new Set(recent.flatMap(w => w.sessions.map(s => s.sport)))];
  const latest = practice.at(-1);
  return <section className="goal-trends">
    <div className="line">
      <h2>{goals.length ? "Goal progress" : "Recent training"}</h2>
      {ask && practice.length > 0 && <button onClick={ask}>Discuss progress</button>}
    </div>
    {goals.length > 0 ? <>
      <p>{dateRange(since, athlete.asOf)}</p>
      <GoalResults goals={goals} practice={practice} index={liftIndex(athlete.history, liftTargets)} />
      {checkpoint && <article><h3>Current phase checkpoint</h3><p>{checkpoint}</p></article>}
    </> : columns.length ? <details open>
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
    </table></details> : latest ? <article><h3>{sportName(latest.sport)} · {fullDate(latest.date)}</h3>
      <p>{workoutResult(latest)}</p></article> : <p>No workouts logged in the last {historyWeeks} weeks.</p>}
  </section>;
}

function OtherLogs({ work }: { work: Evidence["history"] }) {
  if (!work.length) return null;
  return <details className="other-logs"><summary>Other logged workouts · {work.length}</summary>
    {work.map((row, i) => <p key={i}>{[stamp(row.date), sportName(row.sport), row.metres && distance(row.metres, row.sport),
      row.minutes && duration(row.minutes, row.mayBeSetSpan)].filter(Boolean).join(" · ")}</p>)}
  </details>;
}

function Approval({ week, plan, athlete, state, actions, latest, swims, reassess }: {
  week: string; plan: Journal["accepted"]; athlete: Evidence; state: Journal; latest: boolean; swims: NativeSwim[];
  reassess?: string | undefined;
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
  const timeLabel = !view.logs.length ? "planned" : upcoming.length || view.reserved.length ? "logged and planned" : "logged";
  return <details className="approval" open={latest}>
    <summary>
      <strong>{open ? plan && state.pending ? "This week · Approved" : "This week" : `Week of ${fullDate(week)}`}</strong>
      <span>{view.entries.length ? `${view.completed} of ${view.entries.length} planned workouts completed` : "No scheduled workouts"}</span>
    </summary>
    <p>{[open ? `${view.time} ${timeLabel}` :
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
    {reassess && <><h3>Weekly review</h3><p>{reassess}</p></>}
  </details>;
}

export function Progress({ athlete, state, actions, review, ask, swims = [], liftTargets }: {
  athlete: Evidence; state: Journal; actions: (week: string, item: Session) => ReactNode;
  review: ReactNode; ask: (() => void) | undefined; swims?: NativeSwim[] | undefined;
  liftTargets?: Live["liftTargets"];
}) {
  const approvals = [...state.archive];
  if (state.accepted) approvals.push({ week: state.week, plan: state.accepted, results: state.results });
  const started = approvals.filter(w => w.week <= athlete.asOf).reverse();
  const current = currentReview(athlete, state);
  useEffect(() => {
    function openWorkout() {
      const target = document.getElementById(location.hash.slice(1));
      if (target?.closest(".goal-trends") && target.id.startsWith("practice-")) {
        const details = target.querySelector("details");
        if (details) details.open = true;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: "center" });
        return;
      }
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
    <GoalTrends athlete={athlete} state={state} ask={ask} checkpoint={current?.checkpoint} liftTargets={liftTargets} />
    <section>
      {started[0]?.week !== weekOf(athlete.asOf) && <>
        <Approval week={weekOf(athlete.asOf)} plan={null} athlete={athlete} state={state} actions={actions} latest swims={swims} />
        {state.accepted && state.week > athlete.asOf && <p>Your approved week starts {fullDate(state.week)}.</p>}
      </>}
      {started.map(({ week, plan }, i) => <Approval key={week} week={week} plan={plan}
        athlete={athlete} state={state} actions={actions} latest={i === 0} swims={swims}
        reassess={week === state.week ? current?.reassess : plan.reassess} />)}
      {review}
      <a href="/app/sessions">Training log</a>
    </section>
  </div>;
}
