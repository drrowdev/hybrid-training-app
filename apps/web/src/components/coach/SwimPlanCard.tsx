"use client";

import { useId, useState, type CSSProperties, type ReactElement } from "react";
import { IconCheck, IconChevron, IconWarn } from "./CoachIcons";
import { UndoButton } from "./UndoButton";
import { toggleKey, type SwimFactView, type SwimPlanView } from "./coach-view";
import thread from "./CoachThread.module.css";
import styles from "./SwimPlanCard.module.css";

const style = (vars: Record<string, string | number>): CSSProperties => vars as CSSProperties;

const BASIS_LABEL: Record<SwimFactView["basis"], string> = { record: "Watch", stated: "Your words", assumed: "Assumed" };

const weekKey = (week: number) => `w${week}`;
const swimKey = (week: number, swim: number) => `s${week}-${swim}`;

/** What can be opened in the card: each week, and each swim that has lines in it. */
function openableKeys(swim: SwimPlanView): string[] {
  return swim.weeks.flatMap((week, w) => [weekKey(w), ...week.swims.flatMap((entry, s) => (entry.lines.length > 0 ? [swimKey(w, s)] : []))]);
}

/**
 * The coach's swimming plan: what it is in a line, what each fact it rests on comes from, the weeks of swims, the reasons the coach gave and where the plan differs from what the athlete said, to accept or to leave.
 * The first week is open and the rest are closed; a swim opens to its lines, one at a time or all together, and `defaultOpen` starts them all open.
 */
export function SwimPlanCard({ swim, onAccept, onNotNow, onUndo, defaultOpen = false }: {
  swim: SwimPlanView;
  onAccept: () => void | Promise<void>;
  onNotNow: () => void;
  /** Takes the accepted plan back out of the calendar; absent where nothing can be taken back. */
  onUndo?: () => void | Promise<void>;
  defaultOpen?: boolean;
}): ReactElement {
  const [pending, setPending] = useState(false);
  const keys = openableKeys(swim);
  const first: ReadonlySet<string> = new Set(swim.weeks.length > 0 ? [weekKey(0)] : []);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(defaultOpen ? keys : first));
  const allOpen = keys.length > 0 && keys.every((key) => open.has(key));
  const uid = useId();

  const accept = async () => {
    setPending(true);
    try {
      await onAccept();
    } finally {
      setPending(false);
    }
  };

  return (
    <article className={`cp-card cp-card--bracket ${styles.card}`} data-status={swim.status} data-testid="coach-swim">
      <header className={styles.head}>
        <h3 className={styles.heading}>Swim plan</h3>
        <p className={styles.summary} data-testid="coach-swim-summary">{swim.summary}</p>
      </header>

      {swim.facts.length > 0 && (
        <ul className={styles.facts} data-testid="coach-swim-facts">
          {swim.facts.map((fact, k) => (
            <li key={fact.label} className={styles.fact} data-basis={fact.basis} data-testid="coach-swim-fact" style={style({ "--k": k })}>
              <span className={styles.factLabel}>{fact.label}</span>
              <span className={styles.factValue}>{fact.value}</span>
              <span className={styles.basis}>{BASIS_LABEL[fact.basis]}</span>
              {fact.from && <span className={styles.from} data-testid="coach-swim-quote">&ldquo;{fact.from}&rdquo;</span>}
            </li>
          ))}
        </ul>
      )}

      {swim.weeks.length > 0 && (
        <>
          <div className={styles.tools}>
            <button type="button" className={styles.all} data-testid="coach-swim-toggle-all" onClick={() => setOpen(allOpen ? first : new Set(keys))}>
              {allOpen ? "Hide all details" : "Show all details"}
            </button>
          </div>
          <ol className={styles.weeks}>
            {swim.weeks.map((week, w) => {
              const weekOpen = open.has(weekKey(w));
              const weekPanel = `${uid}-${weekKey(w)}`;
              return (
                <li key={week.startLabel} className={styles.week} data-testid="coach-swim-week">
                  <button type="button" className={`${styles.toggle} ${styles.weekHead}`} aria-expanded={weekOpen} aria-controls={weekPanel} data-testid="coach-swim-week-toggle" onClick={() => setOpen(toggleKey(open, weekKey(w)))}>
                    <span className={styles.weekName}>{week.startLabel}</span>
                    <span className={styles.meta}>
                      <span className={styles.count}>{week.swims.length} {week.swims.length === 1 ? "swim" : "swims"}</span>
                      <span className={styles.chev}><IconChevron size={14} /></span>
                    </span>
                  </button>
                  <ul id={weekPanel} className={styles.swims} hidden={!weekOpen}>
                    {week.swims.map((entry, s) => {
                      const key = swimKey(w, s);
                      const expanded = open.has(key);
                      const panel = `${uid}-${key}`;
                      const face = (
                        <>
                          <span className={styles.when}>{entry.dateLabel}</span>
                          <span className={styles.what}>{entry.title}</span>
                          <span className={styles.meta}>
                            <span className={styles.total}>{entry.total}</span>
                            {entry.lines.length > 0 && <span className={styles.chev}><IconChevron size={14} /></span>}
                          </span>
                        </>
                      );
                      return (
                        <li key={entry.date} className={styles.swim} data-testid="coach-swim-day">
                          {entry.lines.length > 0 ? (
                            <button type="button" className={`${styles.row} ${styles.toggle}`} aria-expanded={expanded} aria-controls={panel} data-testid="coach-swim-day-toggle" onClick={() => setOpen(toggleKey(open, key))}>
                              {face}
                            </button>
                          ) : (
                            <div className={styles.row}>{face}</div>
                          )}
                          {entry.lines.length > 0 && (
                            <div id={panel} className={styles.detail} hidden={!expanded} data-testid="coach-swim-lines">
                              <ul className={styles.lines}>{entry.lines.map((line, i) => <li key={i}>{line}</li>)}</ul>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </li>
              );
            })}
          </ol>
        </>
      )}

      {swim.reasons.length > 0 && (
        <div className={styles.reasons}>
          {swim.reasons.map((reason, i) => <p key={i} data-testid="coach-swim-reason">{reason}</p>)}
        </div>
      )}
      {swim.notes.length > 0 && (
        <ul className={`${thread.lines} ${styles.notes}`}>
          {swim.notes.map((note, i) => (
            <li key={i} className={thread.line} data-tone="warn" data-testid="coach-swim-note">
              <IconWarn />
              <span>{note}</span>
            </li>
          ))}
        </ul>
      )}
      {swim.replaces && <p className={styles.replaces} data-testid="coach-swim-replaces">{swim.replaces}</p>}
      {swim.sameDay.length > 0 && (
        <div className={styles.same} data-testid="coach-swim-same-day">
          <p>Already planned on these days:</p>
          <ul>{swim.sameDay.map((entry, i) => <li key={i}>{entry.dateLabel} · {entry.title}</li>)}</ul>
        </div>
      )}
      {swim.unmatched.length > 0 && <p className={thread.unmatched} data-testid="coach-swim-unmatched">Not matched to your record: {swim.unmatched.join(", ")}</p>}

      {swim.status === "open" && (
        <div className={thread.actions}>
          <button type="button" className={`cp-btn primary ${thread.apply}`} data-testid="coach-swim-accept" onClick={accept} disabled={pending}>
            {pending ? <span className={thread.spin} role="status" aria-label="Accepting" /> : "Accept"}
          </button>
          <button type="button" className="cp-btn ghost" data-testid="coach-swim-not-now" onClick={onNotNow} disabled={pending}>Not now</button>
        </div>
      )}
      {swim.status === "accepted" && (
        <div className={thread.done}>
          <span className={thread.tick}><IconCheck /></span>
          Accepted
          {swim.undoable && onUndo && <UndoButton onUndo={onUndo} testId="coach-swim-undo" label="Remove plan" busyLabel="Removing" />}
        </div>
      )}
    </article>
  );
}
