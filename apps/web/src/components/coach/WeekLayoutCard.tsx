"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactElement } from "react";
import { IconCheck, IconChevron, IconWarn } from "./CoachIcons";
import { UndoButton } from "./UndoButton";
import { SwimPlanBody } from "./SwimPlanBody";
import { WeekWhy } from "./WeekWhy";
import { detailKeysOf, sectionsOf, toggleAll, toggleKey, type MovementRowView, type PartRowView, type SessionDetailView, type SwimPlanView, type WeekLayoutView, type WeekReviewView } from "./coach-view";
import { listOf } from "@/lib/coach/week-words";
import type { WeekWriteConfirm } from "@/lib/coach/week-write";
import { MovementPicker } from "@/components/movement-picker";
import thread from "./CoachThread.module.css";
import styles from "./WeekLayoutCard.module.css";

const style = (vars: Record<string, string | number>): CSSProperties => vars as CSSProperties;

function Movement({ row }: { row: MovementRowView }): ReactElement {
  return (
    <div className={styles.move} data-role={row.role} data-testid="coach-layout-movement">
      <span className={styles.moveName}>{row.name}</span>
      <span className={styles.figures}>
        <span>{row.dose}</span>
        {row.load && <span className={styles.load}>{row.load}</span>}
      </span>
      {row.note && <span className={styles.moveNote}>{row.note}</span>}
      {row.rest && <span className={styles.restTime}>{row.rest} rest</span>}
      {row.last && <span className={styles.last}>Last: {row.last}</span>}
    </div>
  );
}

function Part({ row }: { row: PartRowView }): ReactElement {
  if (row.kind === "movement") return <Movement row={row} />;
  if (row.kind === "circuit") {
    return (
      <div className={styles.circuit} data-testid="coach-layout-circuit">
        <div className={styles.groupHead}>{row.name} · {row.rounds} {row.rounds === 1 ? "round" : "rounds"}</div>
        <ul className={styles.stations}>
          {row.rows.map((station, i) => <li key={i}><Movement row={station} /></li>)}
        </ul>
      </div>
    );
  }
  return (
    <div className={styles.cardio} data-testid="coach-layout-cardio">
      <div className={styles.groupHead}>{row.name} · {row.intensity}{row.repeats > 1 ? ` · ${row.repeats} rounds` : ""}</div>
      <ul className={styles.intervals}>
        {row.intervals.map((interval, i) => (
          <li key={i}>
            <span>{interval.label} <span className={styles.effort}>{interval.effort}</span></span>
            <span className={styles.figures}>{interval.length}</span>
          </li>
        ))}
      </ul>
      {row.note && <span className={styles.moveNote}>{row.note}</span>}
    </div>
  );
}

/** The swimming plan the week's swims are the plan's of: a line that opens to what it rests on and the weeks of swims it holds. */
function SwimPlanSection({ swim }: { swim: SwimPlanView }): ReactElement {
  const [open, setOpen] = useState(false);
  const panel = useId();
  return (
    <section className={styles.swimPlan} data-testid="coach-layout-swim-plan">
      <button type="button" className={`${styles.toggle} ${styles.swimPlanToggle}`} aria-expanded={open} aria-controls={panel} data-testid="coach-layout-swim-plan-toggle" onClick={() => setOpen(!open)}>
        <span className={styles.swimPlanTitle}>Swim plan</span>
        <span className={styles.meta}>
          <span className={styles.swimPlanSummary} data-testid="coach-layout-swim-plan-summary">{swim.summary}</span>
          <span className={styles.chev}><IconChevron size={14} /></span>
        </span>
      </button>
      {swim.replaces && <p className={styles.swimPlanReplaces} data-testid="coach-swim-replaces">{swim.replaces}</p>}
      <div id={panel} className={styles.swimPlanBody} hidden={!open} data-testid="coach-layout-swim-plan-body">
        <SwimPlanBody swim={swim} showReplaces={false} />
      </div>
    </section>
  );
}

function Detail({ detail }: { detail: NonNullable<SessionDetailView> }): ReactElement {
  const id = useId();
  if (detail.kind === "steps") return <ul className={styles.steps}>{detail.lines.map((line, i) => <li key={i}>{line}</li>)}</ul>;
  const sections = sectionsOf(detail.rows);
  if (sections.length === 1 && sections[0]!.label === null) return <ul className={styles.parts}>{detail.rows.map((row, i) => <li key={i}><Part row={row} /></li>)}</ul>;
  return (
    <div className={styles.sections}>
      {sections.map((section, at) => (
        <div key={at} role={section.label ? "group" : undefined} aria-labelledby={section.label ? `${id}-${at}` : undefined} data-testid={section.label ? "coach-layout-section" : undefined}>
          {section.label && <div id={`${id}-${at}`} className={styles.sectionHead}>{section.label}</div>}
          <ul className={styles.parts}>{section.rows.map((row, i) => <li key={i}><Part row={row} /></li>)}</ul>
        </div>
      ))}
    </div>
  );
}

/**
 * The coach's layout of a week: the verdict on it, the seven days with their sessions and what each is, the reasons the coach gave, and what the conventions said of it, to accept or to leave. A session that says what it is opens in place, one
 * at a time or all together; `defaultOpen` starts them open.
 */
export function WeekLayoutCard({ week, onAccept, onNotNow, onUndo, defaultOpen = false }: {
  week: WeekLayoutView;
  onAccept: (confirm?: WeekWriteConfirm) => void | Promise<void>;
  onNotNow: () => void;
  /** Takes the accepted week back out of the schedule; absent where nothing can be taken back. */
  onUndo?: () => void | Promise<void>;
  defaultOpen?: boolean;
}): ReactElement {
  const [pending, setPending] = useState(false);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [searching, setSearching] = useState<Record<string, boolean>>({});
  const gaps = week.movementReview;
  const additions = gaps?.some((gap) => choices[gap.slug] === "add");
  const [declined, setDeclined] = useState<WeekReviewView | null>(null);
  const keys = detailKeysOf(week);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(defaultOpen ? keys : []));
  const allOpen = keys.length > 0 && keys.every((key) => open.has(key));
  const uid = useId();
  const review = week.review && week.review !== declined ? week.review : null;

  const accept = async (confirm?: WeekWriteConfirm) => {
    setPending(true);
    try {
      await onAccept(gaps ? { movements: gaps.map(({ slug }) => ({ slug, choice: choices[slug]! })) } : confirm);
    } finally {
      setPending(false);
    }
  };
  const confirm = () => review && accept({
    revision: review.revision, ...(review.replacesBlockId ? { replaceBlockId: review.replacesBlockId } : {}), ...(review.overlaps.length > 0 ? { acceptOverlap: true } : {}),
  });
  const labelOf = (date: string) => week.days.find((entry) => entry.date === date)?.dateLabel ?? date;
  const headRef = useRef<HTMLElement>(null);
  const smooth = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

  // The question is at the head of the card, so it is brought into view when it is asked from further down.
  useEffect(() => {
    if (review) headRef.current?.scrollIntoView({ block: "nearest", behavior: smooth() });
  }, [review]);

  return (
    <article className={`cp-card cp-card--bracket ${styles.card}`} data-status={week.status} data-testid="coach-layout">
      <header ref={headRef} className={styles.head}>
        <h3 className={styles.heading}>{week.title}</h3>
        {week.status === "accepted" && (
          <div className={`${thread.done} ${styles.accepted}`}>
            <span className={thread.tick}><IconCheck /></span>
            Accepted
            {week.undoable && onUndo && <UndoButton onUndo={onUndo} testId="coach-layout-undo" label="Remove from schedule" busyLabel="Removing" />}
          </div>
        )}
        {week.status === "accepted" && (week.undoable === true || (week.written?.added?.length ?? 0) > 0) && (
          <p className={styles.place}><Link href="/app/plan" className={styles.link} data-testid="coach-layout-schedule-link">Open schedule</Link></p>
        )}
        {week.status === "open" && review && (
          <div className={styles.review} data-testid="coach-layout-review">
            {review.replaces && <p data-testid="coach-layout-replaces">This replaces your current program, {review.replaces}.</p>}
            {review.overlaps.length > 0 && (
              <>
                <p>Other workouts on these days:</p>
                <ul>{review.overlaps.map((entry, i) => <li key={i} data-testid="coach-layout-overlap">{labelOf(entry.date)} · {entry.title}</li>)}</ul>
              </>
            )}
          </div>
        )}
      </header>
      {week.status === "open" && gaps?.map(({ slug, name, sessions, addition, alternative, alternativeName }) => {
        const choose = (value: string, search = false) => {
          setChoices((current) => ({ ...current, [slug]: value }));
          setSearching((current) => ({ ...current, [slug]: search }));
        };
        const selected = choices[slug];
        const search = (!addition && !alternativeName) || searching[slug] === true;
        return (
          <fieldset key={slug} className={styles.missing} disabled={pending}>
            <legend>{addition?.name ?? name}</legend>
            <p>{sessions.join(", ")}</p>
            <p>This exercise isn’t in your library.</p>
            {addition && (
              <div className={styles.proposed}>
                <label>
                  <input type="radio" name={`${uid}-${slug}`} checked={!search && selected === "add"} onChange={() => choose("add")} />
                  Add to my library
                </label>
                <p>{addition.variation ? "Variation of" : "Similar to"} {addition.referenceName}</p>
                <p>{addition.equipment} · {addition.loading === "bodyweight" ? "Bodyweight" : "External weight"}</p>
                <p>Likely muscles: {addition.muscles.join(", ")}</p>
                <ol>{addition.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
              </div>
            )}
            {alternative && alternativeName && (
              <label>
                <input type="radio" name={`${uid}-${slug}`} checked={!search && selected === alternative} onChange={() => choose(alternative)} />
                Use {alternativeName}
              </label>
            )}
            {(addition || alternativeName) && (
              <label>
                <input type="radio" name={`${uid}-${slug}`} checked={search} onChange={() => choose("", true)} />
                Choose another exercise
              </label>
            )}
            {search && <MovementPicker name={`${uid}-search-${slug}`} placeholder="Search your library"
              onChange={(entry) => choose(entry?.slug ?? "", true)} />}
          </fieldset>
        );
      })}
      {week.status === "open" && (
        <div className={styles.actions}>
          {review ? (
            <>
              <button type="button" className={`cp-btn primary ${thread.apply}`} data-testid="coach-layout-confirm" onClick={confirm} disabled={pending}>
                {pending ? <span className={thread.spin} role="status" aria-label="Adding" /> : review.replacesBlockId ? "Replace and add" : "Add anyway"}
              </button>
              <button type="button" className="cp-btn ghost" data-testid="coach-layout-cancel" onClick={() => setDeclined(week.review ?? null)} disabled={pending}>Cancel</button>
            </>
          ) : (
            <>
              <button type="button" className={`cp-btn primary ${thread.apply}`} data-testid="coach-layout-accept" onClick={() => accept()}
                disabled={pending || gaps?.some(({ slug }) => !Object.hasOwn(choices, slug) || !choices[slug])}>
                {pending ? <span className={thread.spin} role="status" aria-label="Saving" /> : gaps ? additions ? "Add and review week" : "Review updated week" : "Accept"}
              </button>
              <button type="button" className="cp-btn ghost" data-testid="coach-layout-not-now" onClick={onNotNow} disabled={pending}>Not now</button>
            </>
          )}
        </div>
      )}
      {week.why && <WeekWhy why={week.why} reasons={week.reasons} />}
      {week.warnings.length > 0 && (
        <ul className={`${thread.lines} ${styles.warnings}`} data-testid="coach-layout-warnings">
          {week.warnings.map((warning, i) => (
            <li key={i} className={thread.line} data-tone="warn" data-testid="coach-layout-warning">
              <IconWarn />
              <span>{warning}</span>
            </li>
          ))}
        </ul>
      )}
      {keys.length > 0 && (
        <div className={styles.tools}>
          <button type="button" className={styles.all} data-testid="coach-layout-toggle-all" onClick={() => setOpen(toggleAll(open, keys))}>
            {allOpen ? "Hide all details" : "Show all details"}
          </button>
        </div>
      )}

      <ol className={styles.days}>
        {week.days.map((entry, k) => (
          <li key={entry.day} className={styles.day} data-testid="coach-layout-day" data-empty={entry.sessions.length === 0 && !entry.done?.length} style={style({ "--k": k })}>
            <div className={styles.name}>
              <span>{entry.day}</span>
              <span>{entry.dateLabel}</span>
            </div>
            {entry.sessions.length === 0 && entry.done?.length ? (
              <ul className={styles.sessions}>
                {entry.done.map((session, i) => {
                  const key = `${entry.day}-done-${i}`;
                  const expanded = open.has(key);
                  const panel = `${uid}-${key}`;
                  const face = (
                    <>
                      <span className={styles.what}>{session.label}</span>
                      <span className={styles.meta}>
                        <span className={styles.min}>{session.minutes} min</span>
                        <span className={styles.tag}>Done</span>
                        {session.detail && <span className={styles.chev}><IconChevron size={14} /></span>}
                      </span>
                    </>
                  );
                  return (
                    <li key={i} className={styles.session} data-testid="coach-layout-done" data-modality={session.modality} data-done="true" style={style({ "--c": `var(--m-${session.modality})` })}>
                      {session.detail ? (
                        <button type="button" className={`${styles.row} ${styles.toggle}`} aria-expanded={expanded} aria-controls={panel} data-testid="coach-layout-done-toggle" onClick={() => setOpen(toggleKey(open, key))}>
                          {face}
                        </button>
                      ) : (
                        <div className={styles.row}>{face}</div>
                      )}
                      {session.detail && (
                        <div id={panel} className={styles.detail} hidden={!expanded} data-testid="coach-layout-done-detail">
                          <Detail detail={session.detail} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : entry.sessions.length === 0 ? (
              <div className={styles.rest}>{entry.done ? "Nothing logged" : "Rest"}</div>
            ) : (
              <ul className={styles.sessions}>
                {entry.sessions.map((session, i) => {
                  const key = `${entry.day}-${i}`;
                  const expanded = open.has(key);
                  const panel = `${uid}-${key}`;
                  const face = (
                    <>
                      <span className={styles.what}><span className={styles.sr}>{session.label}: </span>{session.title}</span>
                      <span className={styles.meta}>
                        <span className={styles.min}>{session.minutes === null ? "Time unknown" : `${session.minutes} min`}</span>
                        {(session.setBy === "swim_plan" || !session.held) && <span className={styles.tag}>{session.setBy === "swim_plan" ? "Swim plan" : session.intensity}</span>}
                        {session.detail && <span className={styles.chev}><IconChevron size={14} /></span>}
                      </span>
                      {session.note && <span className={styles.note}>{session.note}</span>}
                      {session.told && <span className={styles.note} data-testid="coach-layout-told">{session.told}</span>}
                    </>
                  );
                  return (
                    <li
                      key={i}
                      className={styles.session}
                      data-testid="coach-layout-session"
                      data-modality={session.modality}
                      data-intensity={session.intensity}
                      data-held={session.held}
                      style={style({ "--c": `var(--m-${session.modality})` })}
                    >
                      {session.detail ? (
                        <button type="button" className={`${styles.row} ${styles.toggle}`} aria-expanded={expanded} aria-controls={panel} data-testid="coach-layout-toggle" onClick={() => setOpen(toggleKey(open, key))}>
                          {face}
                        </button>
                      ) : (
                        <div className={styles.row}>{face}</div>
                      )}
                      {session.detail && (
                        <div id={panel} className={styles.detail} hidden={!expanded} data-testid="coach-layout-detail">
                          <Detail detail={session.detail} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        ))}
      </ol>

      {week.block && (
        <section className={styles.block} data-testid="coach-layout-block">
          <div className={styles.blockHead}>
            <h4 className={styles.blockTitle}>{week.block.title}</h4>
            {week.block.position && <span className={styles.blockPosition} data-testid="coach-layout-block-position">{week.block.position}</span>}
          </div>
          <ol className={styles.blockWeeks} aria-label="Weeks of the block" data-testid="coach-layout-block-weeks">
            {week.block.weeks.map((entry, i) => <li key={i} className={styles.blockWeek} data-current={entry.current}>{entry.label}</li>)}
          </ol>
          {week.block.levers.length > 0 && (
            <ul className={styles.levers} data-testid="coach-layout-block-levers">
              {week.block.levers.map((entry) => (
                <li key={entry.label}>
                  <span className={styles.leverLabel}>{entry.label}</span>
                  <span>{entry.text}</span>
                </li>
              ))}
            </ul>
          )}
          {week.block.lifts && <p className={styles.blockLifts} data-testid="coach-layout-block-lifts">Main lifts: {week.block.lifts}</p>}
        </section>
      )}

      {week.swim && <SwimPlanSection swim={week.swim} />}

      {!week.why && week.reasons.length > 0 && (
        <div className={styles.reasons}>
          {week.reasons.map((reason, i) => <p key={i} data-testid="coach-layout-reason">{reason}</p>)}
        </div>
      )}
      {week.unmatched.length > 0 && <p className={thread.unmatched} data-testid="coach-layout-unmatched">I can&apos;t match {listOf(week.unmatched)} to anything in your training.</p>}
    </article>
  );
}
