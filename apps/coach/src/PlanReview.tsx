import { CoachText } from "./CoachText";
import type { workoutRevision } from "./live";
import { useEffect, useRef, type ReactNode } from "react";
import { addDaysISO } from "../../../packages/domain/src/swimming";
import { prescribedMinutes } from "./recall";
import { dateRange, duration, fullDate, goalDates, goalDetails, goalTitle, seasonTimeline, sportName, stamp, workoutSteps, type weeklyView } from "./record";
import { liftDose, sameLifts } from "./strength";
import { days, labels, order, outlookTime, sameSession, sessionDate, type Evidence, type Journal, type Plan, type Session } from "./training";

export function ReservedTime({ reserved }: Pick<ReturnType<typeof outlookTime>, "reserved">) {
  return reserved.length > 0 && <p>{reserved.map(r =>
    `${sportName(r.sport)} · ${duration(r.minutes)} ${r.outside ? "planned elsewhere" : "reserved"}`).join(" · ")}</p>;
}

export function Season({ plan, athlete, preview, timeline = seasonTimeline(plan, preview, athlete), edit, review = false }: {
  plan: Plan; athlete: Evidence; preview: Journal; timeline?: ReturnType<typeof seasonTimeline>; edit?: (() => void) | undefined;
  review?: boolean;
}) {
  const phases = timeline.map(entry => ({ ...entry, estimate: entry.phase.outlook &&
    outlookTime(athlete, preview, entry.phase.outlook, entry.phase.through) }));
  const first = phases[0];
  const mix = ({ phase, estimate }: typeof phases[number]) => JSON.stringify([
    estimate, phase.outlook?.sports.map(({ sport, sessions, minutes }) => [sport, sessions, minutes]),
  ]);
  const shared = review && first && phases.length > 1 && first.estimate && phases.every(p => mix(p) === mix(first));
  function volume({ phase, estimate }: typeof phases[number]) {
    if (!phase.outlook || !estimate) return null;
    return <span className="phase-volume">
      <span>Example week · {duration(estimate.minutes)}{estimate.unknown && " + untimed"}</span>
      {phase.outlook.sports.map(row => <span key={row.sport}>
        {labels[row.sport]} {row.sessions}× · {duration(row.minutes)}
      </span>)}
    </span>;
  }
  return <>
    {!review && <div className="line"><h2>{edit ? "Training phases" : "Season"}</h2>{edit && <button onClick={edit}>Edit goals</button>}</div>}
    {shared && volume(first)}
    <ol className="timeline">{phases.map(entry => {
      const { phase, from, featured, position, goals, estimate } = entry;
      return <li key={phase.through} data-featured={featured}>
        <details className="outlook" open={!review && featured}>
          <summary><strong>{phase.focus}{position && ` · ${position}`}</strong>
            <span>{from ? dateRange(from, phase.through) : `Through ${fullDate(phase.through)}`}</span>
            {review && !shared && volume(entry)}
            {review && goals.map((goal, n) => <span key={n} className="phase-goal">{goalTitle(goal)}
              {(goal.date ?? goal.blockThrough) !== phase.through && ` · ${goalDates(goal)}`}</span>)}
          </summary>
          <p>{phase.rationale}</p>
          {review && goals.map((goal, n) => <p key={n}>{[goalDates(goal), ...goalDetails(goal)].join(" · ")}</p>)}
          {review && phase.outlook && estimate ? <>
            <ReservedTime reserved={estimate.reserved} />
            {phase.outlook.sports.map(row => <p key={row.sport}>
              {labels[row.sport]} · {row.sessions > 1 && `Longest: ${duration(row.longestMinutes)} · `}{row.intensity}
            </p>)}
            <p className="checkpoint"><strong>Check:</strong> {phase.outlook.checkpoint}</p>
          </> : phase.outlook && estimate && <details>
            <summary>Example week · {duration(estimate.minutes)}{estimate.unknown && " + untimed"}</summary>
            <ReservedTime reserved={estimate.reserved} />
            <dl>{phase.outlook.sports.map(row => <div key={row.sport}>
              <dt>{labels[row.sport]}</dt>
              <dd>{row.sessions === 1 ? "1 session" : `${row.sessions} sessions`} · {duration(row.minutes)}</dd>
              <dd>{row.sessions > 1 && `Longest: ${duration(row.longestMinutes)} · `}{row.intensity}</dd>
            </div>)}</dl>
            <p className="checkpoint">{phase.outlook.checkpoint}</p>
          </details>}
        </details>
        {!review && goals.map((goal, n) => <div className="milestone" key={n}>
          <strong>{goalTitle(goal)}</strong><small>{goalDates(goal)}</small>
          {goalDetails(goal).map(line => <small key={line}>{line}</small>)}
        </div>)}
      </li>;
    })}</ol>
    {!review && <><h3>{sessionDate(preview.week, "Sun") < athlete.asOf ? "Review" : "Next review"} · week of {stamp(preview.week)}</h3><p>{plan.reassess}</p></>}
  </>;
}

export function changedSessions(before: Session[], after: Session[]) {
  const added = after.toSorted(order);
  const removed = before.toSorted(order).filter(s => {
    const index = added.findIndex(t => sameSession(s, t));
    if (index < 0) return true;
    added.splice(index, 1);
    return false;
  });
  const pairs = new Map<Session, Session>();
  const pairedBefore = new Set<Session>();
  for (const keys of [["day", "title"], ["title"], ["day"], []] as const) {
    for (const old of removed) {
      const matches = (s: Session) => s.sport === old.sport && keys.every(k => s[k] === old[k]);
      const candidates = added.filter(matches);
      const next = candidates[0];
      if (next && candidates.length === 1 && removed.filter(matches).length === 1 &&
        !pairs.has(next) && !pairedBefore.has(old)) {
        pairs.set(next, old);
        pairedBefore.add(old);
      }
    }
  }
  // Pairing is optional. Every changed prescription outside a pair needs
  // its own complete review, even when other workouts paired successfully.
  const unpaired = {
    removed: removed.filter(item => !pairedBefore.has(item)),
    added: added.filter(item => !pairs.has(item)),
  };
  // Days holding the same workouts in another order.
  const reordered = days.flatMap(day => {
    const old = before.filter(s => s.day === day), next = after.filter(s => s.day === day);
    const names = (all: Session[]) => all.map(s => s.title);
    return next.length > 1 && !isEqualList(names(old), names(next)) &&
      isEqualList(names(old).toSorted(), names(next).toSorted()) ? [{ day, titles: names(next) }] : [];
  });
  return { removed, added, pairs, unpaired, reordered, hasUnpaired: unpaired.added.length > 0 || unpaired.removed.length > 0 };
}

const isEqualList = (a: string[], b: string[]) => a.length === b.length && a.every((item, i) => item === b[i]);

type Changes = ReturnType<typeof changedSessions>;

export function prescriptionChange(old: Session, next: Session) {
  if (!sameLifts(old.lifts, next.lifts)) return "Lift changes";
  if (old.purpose !== next.purpose || old.steps.length !== next.steps.length ||
    old.steps.some((step, i) => step !== next.steps[i] || old.stepMinutes?.[i] !== next.stepMinutes?.[i])) return "Workout changes";
  return undefined;
}

export function needsPrescriptionReview(changes: Changes) {
  return changes.hasUnpaired || [...changes.pairs].some(([next, old]) => prescriptionChange(old, next));
}

export function needsExpandedReview(changes: Changes) {
  return changes.hasUnpaired ||
    [...changes.pairs].some(([next, old]) => (old.day !== next.day || old.minutes !== next.minutes) && prescriptionChange(old, next));
}

function changedTime(old: Session, next: Session) {
  if (old.minutes === next.minutes) return duration(next.minutes);
  const from = old.minutes < 60 && next.minutes < 60 ? old.minutes : duration(old.minutes);
  return `${from} → ${duration(next.minutes)}`;
}

const dated = (week: string, item: Session) => `${item.day} ${stamp(sessionDate(week, item.day))}`;

// The one wording of a changed workout, wherever a proposal is summarised.
function changeLine(old: Session, next: Session, week: string, flag = true) {
  return [old.title === next.title ? next.title : `${old.title} → ${next.title}`,
    old.day === next.day ? dated(week, next) : `${dated(week, old)} → ${dated(week, next)}`,
    old.minutes !== next.minutes && changedTime(old, next),
    flag && prescriptionChange(old, next)].filter(Boolean).join(" · ");
}

const orderLine = (week: string, day: Session["day"], titles: string[]) =>
  `${day} ${stamp(sessionDate(week, day))} · ${titles.join(", then ")}`;

export function datedChanges(changes: Changes, week: string) {
  const { added, removed, pairs } = changes;
  const paired = new Set(pairs.values());
  return [
    ...added.map(next => {
      const old = pairs.get(next);
      return old ? changeLine(old, next, week) : `Add ${next.title} · ${dated(week, next)} · ${duration(next.minutes)}`;
    }),
    ...removed.filter(old => !paired.has(old)).map(old => `Remove ${old.title} · ${dated(week, old)}`),
    ...changes.reordered.map(({ day, titles }) => orderLine(week, day, titles)),
  ];
}

export function changeSubject(changes: Changes | undefined, week: string) {
  if (!changes) return;
  const lines = datedChanges(changes, week);
  if (lines.length < 2) return lines[0];
  const { added, removed, pairs, unpaired } = changes;
  if (changes.hasUnpaired) return [
    pairs.size && `${pairs.size} changed`, unpaired.removed.length && `${unpaired.removed.length} removed`,
    unpaired.added.length && `${unpaired.added.length} added`,
  ].filter(Boolean).join(" · ");
  return `${added.length + removed.length - pairs.size + changes.reordered.length} workout changes`;
}

type Revision = NonNullable<ReturnType<typeof workoutRevision>>;

export function revisionSummary({ old, replacement, week }: Revision) {
  return replacement ? changeLine(old, replacement, week) : `Remove ${old.title} · ${dated(week, old)}`;
}

export function RevisedWorkout({ revision }: { revision: Revision }) {
  const { old, replacement, week } = revision;
  const changes = replacement && prescriptionChange(old, replacement);
  return <div className="revised-workout">
    <small>Since the previous proposal</small>
    <strong>{revisionSummary(revision)}</strong>
    {replacement && changes && <details>
      <summary>Compare instructions</summary>
      <PairedChanges pairs={new Map([[replacement, old]])} week={week} named />
    </details>}
  </div>;
}

function WeekTotals({ summary }: { summary: ReturnType<typeof weeklyView> }) {
  return <span>{summary.entries.length} planned{summary.extra.length > 0 && ` + ${summary.extra.length} other logged`} · {summary.time}</span>;
}

function ChangeLines({ lines }: { lines: string[] }) {
  return lines.length ? <ul className="change-lines">{lines.map((line, i) => <li key={i}>{line}</li>)}</ul> : null;
}

export function ProposalSummary({ changes, summary, before, plan, week, children, season, revision }: {
  changes: Changes | undefined; summary: ReturnType<typeof weeklyView>; before?: ReturnType<typeof weeklyView> | undefined;
  plan: Plan; week: string; children: ReactNode; season: boolean; revision?: Revision | undefined;
}) {
  const dates = dateRange(week, sessionDate(week, "Sun"));
  const lines = changes ? datedChanges(changes, week) : revision ? [revisionSummary(revision)] : [];
  return <div className="proposal-link">
    <strong>{season ? `Season through ${fullDate(plan.phases.at(-1)!.through)}` : dates}</strong>
    {season && <span>{dates}</span>}
    <ChangeLines lines={lines} />
    {before && before.time !== summary.time ? <span>Week total {before.time} → {summary.time}</span>
      : <WeekTotals summary={summary} />}
    {children}
  </div>;
}

export function WeekReview({ changes, summary, before, week, reason, children }: {
  changes: Changes | undefined; summary: ReturnType<typeof weeklyView>; before?: ReturnType<typeof weeklyView> | undefined;
  week: string; reason?: string | undefined; children: ReactNode;
}) {
  return <section className="week-review" id="review-week" tabIndex={-1}>
    <h3>{dateRange(week, sessionDate(week, "Sun"))}</h3>
    {before && before.time !== summary.time ? <span>Week total {before.time} → {summary.time}</span>
      : <WeekTotals summary={summary} />}
    {reason && <CoachText text={reason} />}
    {changes && (changes.added.length || changes.removed.length
      ? <Comparison changes={changes} week={week} /> : !changes.reordered.length && <p>Workouts unchanged</p>)}
    {changes && <ChangeLines lines={changes.reordered.map(({ day, titles }) => orderLine(week, day, titles))} />}
    {changes ? <details><summary>Full week</summary>{children}</details> : children}
  </section>;
}

function Comparison({ changes, week }: { changes: Changes; week: string }) {
  const { pairs, unpaired } = changes;
  return <>
    <PairedChanges pairs={pairs} week={week} />
    <ChangedWorkouts items={unpaired.removed} label="Removed" week={week} />
    <ChangedWorkouts items={unpaired.added} label="Added" week={week} />
  </>;
}

// Each workout is named once with its dates and duration; the rows below it are what changed inside.
// `named` leaves the heading out where the caller already shows it.
function PairedChanges({ pairs, week, named }: { pairs: Changes["pairs"]; week: string; named?: boolean }) {
  if (!pairs.size) return null;
  const groups: ReactNode[] = [];
  const dose = (lift?: NonNullable<Session["lifts"]>[number]) => lift ? `${liftDose(lift)} · ${lift.kg} kg` : "—";
  for (const [next, old] of pairs) {
    const rows: [string, string, string][] = [];
    const add = (label: string, from: string, to: string) => {
      if (from !== to) rows.push([label, from, to]);
    };
    const exercises = new Set([...(old.lifts ?? []), ...(next.lifts ?? [])].map(l => l.exercise));
    for (const exercise of exercises) {
      const from = old.lifts?.find(l => l.exercise === exercise);
      const to = next.lifts?.find(l => l.exercise === exercise);
      add(exercise, dose(from), dose(to));
      if (from && to && dose(from) === dose(to))
        add(exercise, `${from.percent}% of ${from.maxKg} kg`, `${to.percent}% of ${to.maxKg} kg`);
    }
    if (old.lifts && next.lifts && old.lifts.length === next.lifts.length)
      add("Lift order", old.lifts.map(l => l.exercise).join(" → "), next.lifts.map(l => l.exercise).join(" → "));
    if (prescriptionChange(old, next)) {
      add("Purpose", old.purpose, next.purpose);
      const from = workoutSteps(old);
      const to = workoutSteps(next);
      const step = (s: typeof from[number] | undefined) => s ? [s.range, s.step].filter(Boolean).join(" · ") : "—";
      for (let i = 0; i < Math.max(from.length, to.length); i++) {
        if (from[i]?.step !== to[i]?.step)
          add(`Step ${i + 1}`, step(from[i]), step(to[i]));
        else if (old.stepMinutes?.[i] !== next.stepMinutes?.[i])
          add(`Step ${i + 1}`, from[i]?.range ?? "Untimed", to[i]?.range ?? "Untimed");
      }
    }
    groups.push(<tbody key={groups.length}>
      {!named && <tr><th scope="rowgroup" colSpan={4}>{changeLine(old, next, week, false)}</th></tr>}
      {rows.map(([label, from, to], i) => <tr key={i}><th scope="row">{label}</th><td>{from}</td><td>→</td><td>{to}</td></tr>)}
    </tbody>);
  }
  return <table className="delta" aria-label="Workout changes">
    <colgroup><col /><col /><col className="arrow" /><col /></colgroup>
    {groups}
  </table>;
}

function ChangedWorkouts({ items, compare, label, week }: { items: Session[]; compare?: Session[]; label: string; week: string }) {
  if (!items.length) return null;
  return <section className="changed-workouts">
    <strong>{label}</strong>
    {items.map((item, i) => {
      const title = `${dated(week, item)} · ${item.title} · ${duration(item.minutes)}`;
      const prescription = <>
        {item.title !== labels[item.sport] && <strong>{labels[item.sport]}</strong>}
        <p>{item.purpose}</p>
        {item.lifts?.map(lift => <p key={lift.exercise}>
          {lift.exercise} · <b>{liftDose(lift)} · {lift.kg} kg</b> · {lift.percent}% of {lift.maxKg} kg 1RM
        </p>)}
        <ol>{workoutSteps(item).map(({ step, range }, n) =>
          <li key={n}>{range && `${range} · `}{step}</li>)}</ol>
      </>;
      if (!compare) return <article key={i}>{label === "Removed"
        ? <details><summary>{title}</summary>{prescription}</details> : <><h4>{title}</h4>{prescription}</>}</article>;
      const sameHeading = compare.some(s => s.day === item.day && s.title === item.title && s.minutes === item.minutes);
      return <details key={i} open={sameHeading}><summary>{title}</summary>{prescription}</details>;
    })}
  </section>;
}

type Phase = Plan["phases"][number];

function phaseDetails(old: Phase, next: Phase) {
  const changes: { label: string; from: string; to: string }[] = [];
  function compare(label: string, from?: string, to?: string) {
    if (from !== to) changes.push({ label, from: from ?? "Not set", to: to ?? "Not set" });
  }
  const prior = old.outlook?.sports ?? [];
  const proposed = next.outlook?.sports ?? [];
  for (const sport of new Set([...prior, ...proposed].map(s => s.sport))) {
    const before = prior.find(s => s.sport === sport);
    const after = proposed.find(s => s.sport === sport);
    const name = labels[sport];
    const dose = (s: typeof before) => s && (before?.sessions === after?.sessions ? duration(s.minutes)
      : `${s.sessions} ${s.sessions === 1 ? "session" : "sessions"} · ${duration(s.minutes)}`);
    compare(`${name} per week`, dose(before), dose(after));
    if ((before?.sessions ?? 0) > 1 || (after?.sessions ?? 0) > 1)
      compare(`Longest ${name.toLowerCase()}`, before && duration(before.longestMinutes), after && duration(after.longestMinutes));
    compare(`${name} intensity`, before?.intensity, after?.intensity);
  }
  const build = (bridge: NonNullable<Phase["outlook"]>["bridge"]) => bridge &&
    `${labels[bridge.sport]} after ${fullDate(bridge.after)} · From ${duration(bridge.fromMinutes)} · Up to ${duration(bridge.maxStepMinutes)} more per week · ${bridge.easierWeeks} easier weeks`;
  compare("Build-up", build(old.outlook?.bridge), build(next.outlook?.bridge));
  compare("Review", old.outlook?.checkpoint, next.outlook?.checkpoint);
  compare("Focus", old.rationale, next.rationale);
  return changes;
}

export function PhaseChanges({ before, after, timeline }: { before: Plan; after: Plan; timeline?: ReactNode }) {
  const available = new Set(before.phases);
  const paired = new Map<Plan["phases"][number], Plan["phases"][number]>();
  for (const key of ["focus", "through"] as const) {
    for (const phase of after.phases) {
      if (paired.has(phase)) continue;
      const matches = [...available].filter(p => p[key] === phase[key]);
      if (matches.length !== 1 || after.phases.filter(p => p[key] === phase[key]).length !== 1) continue;
      paired.set(phase, matches[0]!);
      available.delete(matches[0]!);
    }
  }
  const unmatched = after.phases.filter(p => !paired.has(p));
  if (unmatched.length === available.size) {
    const old = [...available];
    unmatched.forEach((p, i) => paired.set(p, old[i]!));
    available.clear();
  }
  const starts = (plan: Plan, phase: Plan["phases"][number]) => {
    const prior = plan.phases[plan.phases.indexOf(phase) - 1];
    return prior && addDaysISO(prior.through, 1);
  };
  const describe = (plan: Plan, p: Plan["phases"][number]) => {
    const from = starts(plan, p);
    return <>{p.focus}<small>{from ? dateRange(from, p.through) : `Through ${fullDate(p.through)}`}</small></>;
  };
  const compared = after.phases.map(phase => {
    const old = paired.get(phase);
    const moved = !old || old.focus !== phase.focus || old.through !== phase.through || starts(before, old) !== starts(after, phase);
    return { phase, old, moved, details: old ? phaseDetails(old, phase) : [] };
  });
  const differences = (details: ReturnType<typeof phaseDetails>) => details.map(({ label, from, to }) => <div key={label}>
    <small>{label}</small><span>{from}</span><b>→</b><span>{to}</span>
  </div>);
  // Said once only when every phase keeps its name and dates and changes in exactly the same way.
  const common = compared.length > 1 && !available.size && compared[0]!.details.length > 0 &&
    compared.every(c => !c.moved && JSON.stringify(c.details) === JSON.stringify(compared[0]!.details));
  const rows = common ? [<li key="all">
    <strong>All {compared.length} phases<small>Through {fullDate(after.phases.at(-1)!.through)}</small></strong>
    {differences(compared[0]!.details)}
  </li>] : compared.flatMap(({ phase, old, moved, details }) => {
    if (!moved && !details.length) return [];
    return [<li key={phase.through}>
      {moved ? <><span>{old ? describe(before, old) : "New phase"}</span><b>→</b><span>{describe(after, phase)}</span></>
        : <strong>{describe(after, phase)}</strong>}
      {differences(details)}
    </li>];
  });
  const diff = rows.length || available.size ? <ul className="phase-diff" aria-label="Season changes">{rows}
    {[...available].map(old => <li key={`old-${old.through}`}><span>{describe(before, old)}</span><b>→</b><span>Removed</span></li>)}
  </ul> : null;
  if (!timeline) return diff;
  return <>{diff}{after.phases.some(p => !paired.has(p)) ? timeline :
    <details className="review-timeline"><summary>All training phases</summary>{timeline}</details>}</>;
}

export function PlanChanges({ state, plan, week, changes, totals, weeklyReason, review }: {
  state: Journal; plan: Plan; week: string; changes: Changes | undefined; weeklyReason?: string | undefined;
  totals?: { before: string; after: string } | undefined;
  review?: { expanded: boolean; toggle: () => void } | undefined;
}) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const pending = !!state.pending;
  useEffect(() => {
    if (disclosure.current) disclosure.current.open = pending && window.matchMedia("(min-width: 769px)").matches;
  }, [pending, week, state.draft?.reason]);
  const accepted = state.decisions.filter(d => d.outcome === "accepted");
  const latest = accepted.at(-1);
  const prior = accepted.at(-2);
  const previous = state.pending ? state.accepted ? { week: state.week, plan: state.accepted } : state.archive.at(-1)
    : prior ? { week: prior.week, plan: prior.proposal } : state.archive.at(-1);
  const reason = state.pending ? state.draft?.reason : latest?.week === week ? latest.reason : undefined;
  if (!previous && !reason && !state.pending) return null;
  const before = previous?.plan;
  const { added, removed } = changes ? { added: [...changes.pairs.keys()], removed: [...changes.pairs.values()] }
    : changedSessions(before?.sessions ?? [], plan.sessions);
  const sameWeek = previous?.week === week;
  const lines = changes ? datedChanges(changes, week) : [];
  const total = pending && totals && totals.before !== totals.after &&
    <p className="week-change">Week total {totals.before} → {totals.after}</p>;
  const showDose = !!changes && needsPrescriptionReview(changes);
  const detail = <>
    {plan.revision && <><p>{plan.revision.reason}</p><p>Block through {fullDate(plan.revision.blockThrough)} · Based on weeks starting {plan.revision.weeks.map(stamp).join(", ")}</p></>}
    {changes && <Comparison changes={changes} week={week} />}
    {reason && (showDose || reason !== plan.block && reason !== weeklyReason) && <CoachText text={reason} />}
    {!showDose && weeklyReason && weeklyReason !== plan.block && <CoachText text={plan.block} />}
  </>;
  const historyTopics = before && [
    (before.sessions.length !== plan.sessions.length || !total && prescribedMinutes(before) !== prescribedMinutes(plan)) && "Week totals",
    before.block !== plan.block && "Previous focus",
    before.reassess !== plan.reassess && "Previous review point",
    !pending && JSON.stringify(before.phases) !== JSON.stringify(plan.phases) && "Season changes",
  ].filter(Boolean);
  const comparing = added.length > 0 || removed.length > 0;
  const historyLabel = comparing
    ? sameWeek ? "Compare workouts" : previous && `Compare with week of ${fullDate(previous.week)}`
    : historyTopics && historyTopics.length > 1 ? "Previous plan details" : historyTopics?.[0];
  const labelSections = comparing || (historyTopics?.length ?? 0) > 1;
  const history = before && previous && historyLabel && <details>
    <summary>{historyLabel}</summary>
    {!total && prescribedMinutes(before) !== prescribedMinutes(plan) && <p>Coach workouts · {duration(prescribedMinutes(before))} → {duration(prescribedMinutes(plan))}</p>}
    {before.sessions.length !== plan.sessions.length && <p>Coach workouts · {before.sessions.length} → {plan.sessions.length}</p>}
    <ChangedWorkouts items={removed} compare={added} week={previous.week} label={sameWeek ? "Previously approved" : `Week of ${fullDate(previous.week)}`} />
    <ChangedWorkouts items={added} compare={removed} week={week} label={sameWeek ? state.pending ? "Proposed" : "Now" : `Week of ${fullDate(week)}`} />
    {before.block !== plan.block && <>{labelSections && <strong>Previous focus</strong>}<p>{before.block}</p></>}
    {!state.pending && <PhaseChanges before={before} after={plan} />}
    {before.reassess !== plan.reassess && <>{labelSections && <strong>Previous review point</strong>}<p>{before.reassess}</p></>}
  </details>;
  if (review) return <div className="changes" data-expanded={review.expanded}>
    {!review.expanded && <ChangeLines lines={lines} />}
    {total}
    <button type="button" className="review-toggle" id="prescription-toggle" aria-expanded={review.expanded} aria-controls="prescription-details"
      onClick={review.toggle}>{review.expanded ? "Hide details" : changes ? "Compare workouts" : "Plan details"}</button>
    <div id="prescription-details" hidden={!review.expanded}>{detail}{history}</div>
  </div>;
  const subject = changeSubject(changes, week);
  return showDose ? <div className="changes"><h3>{subject}</h3>{total}{detail}{history}</div> : <details className="changes" ref={disclosure}>
    <summary aria-label={subject && `${subject}. What changed and why`}>{subject ?? (pending ? "Why this plan" : "Plan history")}</summary>
    {total}{detail}{history}
  </details>;
}
