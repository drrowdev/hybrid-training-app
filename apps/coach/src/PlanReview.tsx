import { CoachText } from "./CoachText";
import { prescribedMinutes } from "./recall";
import { duration, fullDate, sportName, workoutSteps } from "./record";
import { liftDose } from "./strength";
import { labels, order, outlookTime, sameSession, type Evidence, type Journal, type Plan, type Session } from "./training";

export function ReservedTime({ reserved }: Pick<ReturnType<typeof outlookTime>, "reserved">) {
  return reserved.length > 0 && <p>{reserved.map(r =>
    `${sportName(r.sport)} · ${duration(r.minutes)} ${r.outside ? "planned elsewhere" : "reserved"}`).join(" · ")}</p>;
}

export function Season({ plan, athlete, preview }: { plan: Plan; athlete: Evidence; preview: Journal }) {
  const featured = plan.phases.find(p => p.through >= preview.week);
  return <>
    <h2>Season</h2>
    <ol className="timeline">{plan.phases.map((phase, i) => {
      const estimate = phase.outlook && outlookTime(athlete, preview, phase.outlook, phase.through);
      return <li key={i} data-featured={phase === featured}>
        <details className="outlook">
          <summary><span>Through {fullDate(phase.through)}</span><strong>{phase.focus}</strong></summary>
          <p>{phase.rationale}</p>
          {phase.outlook && estimate && <>
            <strong>Example week · {duration(estimate.minutes)}{estimate.unknown && " + untimed"}</strong>
            <ReservedTime reserved={estimate.reserved} />
            <dl>{phase.outlook.sports.map(row => <div key={row.sport}>
              <dt>{labels[row.sport]}</dt>
              <dd>{row.sessions === 1 ? "1 session" : `${row.sessions} sessions`} · {duration(row.minutes)}</dd>
              <dd>{row.sessions > 1 && `Longest: ${row.longestMinutes} min · `}{row.intensity}</dd>
            </div>)}</dl>
            <p className="checkpoint">{phase.outlook.checkpoint}</p>
          </>}
        </details>
      </li>;
    })}</ol>
    <h3>Next review</h3><p>{plan.reassess}</p>
  </>;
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
  const previous = state.pending && state.accepted ? { week: state.week, plan: state.accepted }
    : prior ? { week: prior.week, plan: prior.proposal } : state.archive.at(-1);
  const reason = state.pending ? state.draft?.reason : latest?.week === week ? latest.reason : undefined;
  if (!previous && !reason) return null;
  const before = previous?.plan;
  const removed = before?.sessions.filter(s => !plan.sessions.some(t => sameSession(s, t))).sort(order) ?? [];
  const added = before ? plan.sessions.filter(s => !before.sessions.some(t => sameSession(s, t))).sort(order) : [];
  const phases = before && JSON.stringify(before.phases) !== JSON.stringify(plan.phases);
  const sameWeek = previous?.week === week;
  return <div className="changes">
    {before && previous && <details>
      <summary>{sameWeek ? "Changes to this week" : `Compare with week of ${fullDate(previous.week)}`}
        {prescribedMinutes(before) !== prescribedMinutes(plan) && ` · ${duration(prescribedMinutes(before))} → ${duration(prescribedMinutes(plan))}`}</summary>
      {before.sessions.length !== plan.sessions.length && <p>Coach workouts · {before.sessions.length} → {plan.sessions.length}</p>}
      <ChangedWorkouts items={removed} compare={added} label={sameWeek ? "Previously approved" : `Week of ${fullDate(previous.week)}`} />
      <ChangedWorkouts items={added} compare={removed} label={sameWeek ? state.pending ? "Proposed" : "Now" : `Week of ${fullDate(week)}`} />
      {!removed.length && !added.length && <p>Same workout prescriptions</p>}
      {before.block !== plan.block && <><strong>Previous focus</strong><p>{before.block}</p></>}
      {phases && <><strong>Previous season</strong>{before.phases.map(p => <p key={p.through}>Through {fullDate(p.through)} · {p.focus}</p>)}</>}
      {before.reassess !== plan.reassess && <><strong>Previous review point</strong><p>{before.reassess}</p></>}
    </details>}
    {reason && reason !== plan.block && <details><summary>Why this plan</summary><CoachText text={reason} /></details>}
  </div>;
}
