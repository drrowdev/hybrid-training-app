import { CoachText } from "./CoachText";
import type { ReactNode } from "react";
import { prescribedMinutes } from "./recall";
import { dateRange, duration, fullDate, goalDates, goalDetails, seasonTimeline, sportName, stamp, workoutSteps } from "./record";
import { liftDose } from "./strength";
import { labels, order, outlookTime, sameSession, sessionDate, type Evidence, type Journal, type Plan, type Session } from "./training";

export function ReservedTime({ reserved }: Pick<ReturnType<typeof outlookTime>, "reserved">) {
  return reserved.length > 0 && <p>{reserved.map(r =>
    `${sportName(r.sport)} · ${duration(r.minutes)} ${r.outside ? "planned elsewhere" : "reserved"}`).join(" · ")}</p>;
}

export function Season({ plan, athlete, preview, timeline = seasonTimeline(plan, preview, athlete), edit }: {
  plan: Plan; athlete: Evidence; preview: Journal; timeline?: ReturnType<typeof seasonTimeline>; edit?: (() => void) | undefined;
}) {
  return <>
    <div className="line"><h2>Season</h2>{edit && <button onClick={edit}>Edit goals</button>}</div>
    <ol className="timeline">{timeline.map(({ phase, from, featured, position, goals }) => {
      const estimate = phase.outlook && outlookTime(athlete, preview, phase.outlook, phase.through);
      return <li key={phase.through} data-featured={featured}>
        <details className="outlook" open={featured}>
          <summary><strong>{phase.focus}{position && ` · ${position}`}</strong>
            <span>{from ? dateRange(from, phase.through) : `Through ${fullDate(phase.through)}`}</span></summary>
          <p>{phase.rationale}</p>
          {phase.outlook && estimate && <details>
            <summary>Example week · {duration(estimate.minutes)}{estimate.unknown && " + untimed"}</summary>
            <ReservedTime reserved={estimate.reserved} />
            <dl>{phase.outlook.sports.map(row => <div key={row.sport}>
              <dt>{labels[row.sport]}</dt>
              <dd>{row.sessions === 1 ? "1 session" : `${row.sessions} sessions`} · {duration(row.minutes)}</dd>
              <dd>{row.sessions > 1 && `Longest: ${row.longestMinutes} min · `}{row.intensity}</dd>
            </div>)}</dl>
            <p className="checkpoint">{phase.outlook.checkpoint}</p>
          </details>}
        </details>
        {goals.map((goal, n) => <div className="milestone" key={n}>
          <strong>{goal.title}</strong><small>{goalDates(goal)}</small>
          {goalDetails(goal).map(line => <small key={line}>{line}</small>)}
        </div>)}
      </li>;
    })}</ol>
    <h3>{sessionDate(preview.week, "Sun") < athlete.asOf ? "Review" : "Next review"} · week of {stamp(preview.week)}</h3><p>{plan.reassess}</p>
  </>;
}

function changedSessions(before: Plan, plan: Plan) {
  const added = plan.sessions.toSorted(order);
  const removed = before.sessions.toSorted(order).filter(s => {
    const index = added.findIndex(t => sameSession(s, t));
    if (index < 0) return true;
    added.splice(index, 1);
    return false;
  });
  return { removed, added };
}

export function ProposalSummary({ state, plan, week, children }: {
  state: Journal; plan: Plan; week: string; children: ReactNode;
}) {
  const before = state.accepted;
  const changes = before && state.week === week ? changedSessions(before, plan) : undefined;
  const old = changes?.removed.length === 1 ? changes.removed[0] : undefined;
  const next = changes?.added.length === 1 ? changes.added[0] : undefined;
  const moved = old && next && old.sport === next.sport && old.day !== next.day;
  const title = moved ? `${labels[next.sport]} · ${old.day} → ${next.day}`
    : next ? `${next.day} · ${next.title}` : old && !changes?.added.length ? `Remove ${old.day} · ${old.title}`
    : !before ? `Season through ${fullDate(plan.phases.at(-1)!.through)}` : dateRange(week, sessionDate(week, "Sun"));
  return <div className="proposal-link">
    <strong>{title}</strong>
    <span>{next ? `${moved ? `${next.title} · ` : ""}${duration(next.minutes)}` :
      `${plan.sessions.length} ${plan.sessions.length === 1 ? "workout" : "workouts"} · ${duration(prescribedMinutes(plan))}`}</span>
    {children}
  </div>;
}

function Comparison({ before, after, week }: { before: Session[]; after: Session[]; week: string }) {
  const unmatched = new Set(after);
  const rows: [string, string, string][] = [];
  const add = (label: string, from: string, to: string) => {
    if (from !== to) rows.push([label, from, to]);
  };
  const dose = (lift?: NonNullable<Session["lifts"]>[number]) => lift ? `${liftDose(lift)} · ${lift.kg} kg` : "—";
  for (const old of before) {
    const candidates = after.filter(s => s.sport === old.sport);
    const sameSport = before.filter(s => s.sport === old.sport);
    // A pair must identify each other uniquely; don't guess between doubles or two similar runs.
    const keysBySpecificity = [["day", "title"], ["title"], ["day"], []] as const;
    const next = keysBySpecificity.map(keys => {
      const matches = (s: Session) => keys.every(k => s[k] === old[k]);
      const possible = candidates.filter(matches);
      return possible.length === 1 && sameSport.filter(matches).length === 1 ? possible[0] : undefined;
    }).find(s => s && unmatched.has(s));
    const name = labels[old.sport];
    if (!next) {
      add(name, `${old.day} · ${old.title} · ${duration(old.minutes)}`, "Removed");
      continue;
    }
    unmatched.delete(next);
    const count = rows.length;
    const date = (item: Session) => `${item.day} ${stamp(sessionDate(week, item.day))}`;
    const identified = old.day !== next.day;
    add(name, date(old), date(next));
    add(identified ? "Session" : `${next.day} · ${name}`, old.title, next.title);
    add(identified || old.title !== next.title ? "Duration" : `${next.day} · ${name}`, duration(old.minutes), duration(next.minutes));
    const exercises = new Set([...(old.lifts ?? []), ...(next.lifts ?? [])].map(l => l.exercise));
    for (const exercise of exercises)
      add(exercise, dose(old.lifts?.find(l => l.exercise === exercise)), dose(next.lifts?.find(l => l.exercise === exercise)));
    if (count === rows.length) add(`${old.day} · ${name}`, old.title, "Revised instructions");
  }
  for (const item of unmatched) add(labels[item.sport], "Added", `${item.day} · ${item.title} · ${duration(item.minutes)}`);
  return rows.length > 0 && <table className="delta" aria-label="Workout changes"><tbody>
    {rows.map(([label, from, to], i) => <tr key={i}><th scope="row">{label}</th><td>{from}</td><td>→</td><td>{to}</td></tr>)}
  </tbody></table>;
}

function ChangedWorkouts({ items, compare, label }: { items: Session[]; compare: Session[]; label: string }) {
  if (!items.length) return null;
  return <section className="changed-workouts">
    <strong>{label}</strong>
    {items.map((item, i) => {
      const sameHeading = compare.some(s => s.day === item.day && s.title === item.title && s.minutes === item.minutes);
      return <details key={i} open={sameHeading}>
        <summary>{item.day} · {item.title} · {duration(item.minutes)}</summary>
        {item.title !== labels[item.sport] && <strong>{labels[item.sport]}</strong>}
        <p>{item.purpose}</p>
        {item.lifts?.map(lift => <p key={lift.exercise}>
          {lift.exercise} · <b>{liftDose(lift)} · {lift.kg} kg</b> · {lift.percent}% of {lift.maxKg} kg 1RM
        </p>)}
        <ol>{workoutSteps(item).map(({ step, range }, n) =>
          <li key={n}>{range && `${range} · `}{step}</li>)}</ol>
      </details>;
    })}
  </section>;
}

export function PlanChanges({ state, plan, week }: { state: Journal; plan: Plan; week: string }) {
  const accepted = state.decisions.filter(d => d.outcome === "accepted");
  const latest = accepted.at(-1);
  const prior = accepted.at(-2);
  const previous = state.pending ? state.accepted ? { week: state.week, plan: state.accepted } : state.archive.at(-1)
    : prior ? { week: prior.week, plan: prior.proposal } : state.archive.at(-1);
  const reason = state.pending ? state.draft?.reason : latest?.week === week ? latest.reason : undefined;
  if (!previous && !reason) return null;
  const before = previous?.plan;
  const { added, removed } = before ? changedSessions(before, plan) : { added: [], removed: [] };
  const phases = before && JSON.stringify(before.phases) !== JSON.stringify(plan.phases);
  const sameWeek = previous?.week === week;
  return <div className="changes">
    {state.pending && sameWeek && <Comparison before={removed} after={added} week={week} />}
    {state.pending && reason && reason !== plan.block && <CoachText text={reason} />}
    {before && previous && <details>
      <summary>{sameWeek ? "Compare workouts" : `Compare with week of ${fullDate(previous.week)}`}</summary>
      {prescribedMinutes(before) !== prescribedMinutes(plan) && <p>Coach workouts · {duration(prescribedMinutes(before))} → {duration(prescribedMinutes(plan))}</p>}
      {before.sessions.length !== plan.sessions.length && <p>Coach workouts · {before.sessions.length} → {plan.sessions.length}</p>}
      <ChangedWorkouts items={removed} compare={added} label={sameWeek ? "Previously approved" : `Week of ${fullDate(previous.week)}`} />
      <ChangedWorkouts items={added} compare={removed} label={sameWeek ? state.pending ? "Proposed" : "Now" : `Week of ${fullDate(week)}`} />
      {!removed.length && !added.length && <p>Same workout prescriptions</p>}
      {before.block !== plan.block && <><strong>Previous focus</strong><p>{before.block}</p></>}
      {phases && <><strong>Previous season</strong>{before.phases.map(p => <p key={p.through}>Through {fullDate(p.through)} · {p.focus}</p>)}</>}
      {before.reassess !== plan.reassess && <><strong>Previous review point</strong><p>{before.reassess}</p></>}
    </details>}
    {!state.pending && reason && reason !== plan.block && <details><summary>Why this plan</summary><CoachText text={reason} /></details>}
  </div>;
}
