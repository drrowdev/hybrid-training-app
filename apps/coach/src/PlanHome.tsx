import { useId, type ComponentType } from "react";
import { addDaysISO, daysBetweenISO } from "../../../packages/domain/src/swimming";
import { dateRange, duration, fullDate, goalTitle, stamp, type seasonTimeline, type weeklyView } from "./record";
import { booked, sessionDate, skipped, workoutLink, type Evidence, type Journal, type Session } from "./training";

type Timeline = ReturnType<typeof seasonTimeline>;

const count = (from: number, to: number, noun: string) =>
  `${from === to ? from : `${from}–${to}`} ${noun}${from === 1 && to === 1 ? "" : "s"}`;

export function sessionSize(item: Session) {
  const lifts = item.lifts;
  return [duration(item.minutes), lifts && count(lifts.length, lifts.length, "lift"),
    lifts && count(lifts.reduce((n, l) => n + l.setsMin, 0), lifts.reduce((n, l) => n + l.setsMax, 0), "set")]
    .filter(Boolean).join(" · ");
}

const rings = [[124, 4, "plate-mid"], [119, 2, "plate-rim"], [111, 9, "plate"], [104, 1, "plate-edge"],
  [82, 2, "plate-mid"], [77, 1, "plate-rim"], [51, 2, "plate-mid"], [32, 8, "plate"], [25, 3, "plate-rim"]] as const;

// Decorative weight plate on a strength day; its colours come from the card.
function PlateArt() {
  const id = useId();
  return <svg className="today-art" aria-hidden="true" focusable="false" viewBox="0 0 280 280">
    <defs>
      <path id={`${id}rim`} d="M44 140a96 96 0 0 1 192 0" />
      <path id={`${id}base`} d="M35 140a105 105 0 0 0 210 0" />
      <pattern id={`${id}grain`} width="5" height="5" patternUnits="userSpaceOnUse">
        <path d="M0 5 5 0" stroke="var(--cp-plate-mid)" strokeWidth=".7" />
      </pattern>
    </defs>
    <circle cx="137" cy="148" r="126" fill="var(--cp-bg)" />
    <circle cx="140" cy="140" r="126" fill="var(--cp-accent-soft)" />
    <circle cx="140" cy="140" r="76" fill={`url(#${id}grain)`} />
    {rings.map(([r, width, colour]) =>
      <circle key={r} cx="140" cy="140" r={r} fill="none" stroke={`var(--cp-${colour})`} strokeWidth={width} />)}
    <circle cx="140" cy="140" r="114" fill="none" stroke="var(--cp-plate-rim)" strokeWidth="4" strokeDasharray="1 5" />
    {[0, 120, 240].map(angle => <path key={angle} transform={`rotate(${angle} 140 140)`} d="M117 96 Q140 83 163 96"
      stroke="var(--cp-bg)" strokeWidth="17" strokeLinecap="round" fill="none" />)}
    <circle cx="140" cy="140" r="21" fill="var(--cp-bg)" />
    <g fill="var(--cp-plate-rim)" fontFamily="var(--cp-font-display)" fontSize="16" fontWeight="600" letterSpacing="4" textAnchor="middle">
      <text><textPath href={`#${id}rim`} startOffset="50%">S×C</textPath></text>
      <text><textPath href={`#${id}base`} startOffset="50%">S×C</textPath></text>
      <text x="43" y="139">20</text><text x="43" y="152" fontSize="9">KG</text>
      <text x="237" y="139">20</text><text x="237" y="152" fontSize="9">KG</text>
    </g>
  </svg>;
}

export function TodayCard({ athlete, state, week, view, approved, SportIcon, Link, swimHref }: {
  athlete: Evidence; state: Journal; week: string; view: ReturnType<typeof weeklyView>;
  /** Beside a proposal, Today still shows what is approved. */
  approved?: boolean;
  SportIcon?: ComponentType<{ sport: string }> | undefined;
  Link: ComponentType<{ href: string; className: string; children: string; "aria-label"?: string }>;
  swimHref: (id: string) => string;
}) {
  const date = athlete.asOf;
  const entries = view.entries.filter(e => e.date === date);
  const logged = view.extra.filter(w => w.date === date);
  return <section className="today" aria-labelledby="today-heading">
    <div className="line"><h2 id="today-heading">Today</h2><span>{approved && "Approved · "}{stamp(date)}</span></div>
    {entries.map((entry, i) => {
      const item = entry.booking ? undefined : entry.item;
      const status = entry.missed || item && skipped(state, item) ? "Skipped"
        : entry.actual ? "Logged" : undefined;
      const open = item?.id && !status && !workoutLink(state, item)
        && !booked(athlete, week).some(b => b.date === date && b.sport === item.sport);
      const swim = entry.booking?.sport === "swim" && entry.booking.id && !status;
      const button = i ? "cp-btn" : "cp-btn primary";
      const { actual } = entry;
      // A logged or skipped workout never shows its planned dose as done.
      const size = status === "Skipped" ? false
        : actual ? actual.minutes === null ? "untimed" : duration(actual.minutes, actual.mayBeSetSpan)
        : item ? sessionSize(item) : entry.minutes !== null && duration(entry.minutes, true);
      return <article className="cp-card today-card" key={entry.item?.id ?? entry.booking?.id ?? i}
        data-art={entry.sport === "strength" || undefined}>
        {entry.sport === "strength" && <PlateArt />}
        <h3>{SportIcon && <SportIcon sport={entry.sport} />}{entry.title}</h3>
        <p className="today-size">{[status, size].filter(Boolean).join(" · ")}</p>
        {item?.purpose && !status && <p>{item.purpose}</p>}
        {open ? <Link className={button} aria-label={`View today’s workout: ${item.title}`}
          href={`/app/coach/workout/${item.id}?from=training`}>View workout</Link>
          : swim && <Link className={button} href={swimHref(entry.booking!.id!)}>View swim</Link>}
      </article>;
    })}
    {!entries.length && <article className="cp-card today-card">
      <h3>{logged.length ? "Logged" : view.sessions.length ? "Rest day" : "Nothing planned"}</h3>
    </article>}
  </section>;
}

export function SeasonBar({ timeline, today, start, onOpen, onPhase }: {
  timeline: Timeline; today: string; start: string; onOpen?: (() => void) | undefined; onPhase?: ((index: number) => void) | undefined;
}) {
  if (!timeline.length) return null;
  const from = timeline[0]!.from ?? start;
  const end = timeline.at(-1)!.phase.through;
  const total = Math.max(1, daysBetweenISO(from, end) + 1);
  const at = (date: string) => 100 * Math.min(total, Math.max(0, daysBetweenISO(from, date))) / total;
  const featured = timeline.find(p => p.featured);
  const goals = timeline.flatMap(p => p.goals).filter(g => g.date);
  return <section className="season-strip" aria-label="Season overview">
    {onOpen && <div className="line"><h2>Season</h2><button type="button" className="text-action" onClick={onOpen}>View season →</button></div>}
    <div className="season-bar" aria-hidden={onPhase ? undefined : true}>
      {timeline.map((entry, i) => {
        const since = i ? addDaysISO(timeline[i - 1]!.phase.through, 1) : from;
        const style = { flexGrow: Math.max(1, daysBetweenISO(since, entry.phase.through) + 1) };
        return onPhase ? <button type="button" key={entry.phase.through} style={style} data-featured={entry.featured}
          aria-label={`${entry.phase.focus}, ${dateRange(since, entry.phase.through)}`} onClick={() => onPhase(i)}>
          <span>{entry.phase.focus}</span>
        </button> : <span key={entry.phase.through} style={style} data-featured={entry.featured}>
          <span>{entry.phase.focus}</span>
        </span>;
      })}
      {today >= from && today <= end && <i className="today-line" style={{ left: `${at(today)}%` }} />}
      {goals.map((goal, i) => <i key={i} className="goal-flag" style={{ left: `${at(goal.date!)}%` }}
        title={`${goalTitle(goal)} · ${fullDate(goal.date!)}`} />)}
    </div>
    {onOpen && featured && <div className="season-caption">
      <strong>{[featured.phase.focus, featured.position].filter(Boolean).join(" · ")}</strong>
      <span>{dateRange(featured.from ?? from, featured.phase.through)}</span>
    </div>}
  </section>;
}

export function NextWeek({ week, busy, ask, plan, planLabel }: {
  week: string; busy: boolean; ask?: (() => void) | undefined; plan?: (() => void) | undefined; planLabel: string;
}) {
  if (!ask && !plan) return null;
  return <section className="next-week">
    <div className="line"><h2>Next week</h2><span>{dateRange(week, sessionDate(week, "Sun"))}</span></div>
    <div className="plan-actions">
      {ask && <button type="button" className="cp-btn" disabled={busy} onClick={ask}>Ask about next week</button>}
      {plan && <button type="button" className="cp-btn" disabled={busy} onClick={plan}>{planLabel}</button>}
    </div>
  </section>;
}
