"use client";

import { useState, type ReactElement } from "react";
import { AheadBars, OutlineBands } from "./CoachFigures";
import { IconAsk, IconCheck, IconChevron, IconWarn } from "./CoachIcons";
import { shortDay } from "@/lib/coach/labels";
import { useInView, useReducedMotion } from "./coach-motion";
import { changeCaption, MODALITIES, outlineCaption, type PreviewView } from "./coach-view";
import { UndoButton } from "./UndoButton";
import { ReviewCheckpoint, ReviewDetail, ReviewReason } from "./ReviewText";
import { MAX_REPLY_CHARS } from "@/lib/coach/reply-limits";
import { WEEKLY_HOURS_RANGE } from "@/lib/coach/tell";
import styles from "./CoachThread.module.css";

/** A change the coach would make: what it understood, what it still needs to know, the weeks before and after, and the choice to apply it. Without `onAnswer`, a question it needs answered has no button. */
export function ChangePreview({ preview, onApply, onNotNow, onUndo, onAnswer, onBuild, onRetry, onDiscuss }: {
  preview: PreviewView;
  onApply: () => void | Promise<void>;
  onNotNow: () => void;
  onUndo?: () => void | Promise<void>;
  onAnswer?: (question: string) => void;
  onBuild?: (hours: number | null, weeks?: number) => Promise<void>;
  onRetry?: (revision?: string) => Promise<boolean | void>;
  onDiscuss?: () => void;
}): ReactElement {
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState("");
  const { review } = preview;
  const [hours, setHours] = useState(preview.build?.weeklyHours?.toString() ?? "");
  const [weeks, setWeeks] = useState(preview.build?.weeks?.toString() ?? "");
  const reduced = useReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>(true, 0.2);

  const apply = async () => {
    setPending(true);
    try {
      await onApply();
    } finally {
      setPending(false);
    }
  };

  const lines = review ? preview.lines.filter((line) => line.tone === "ask" || line.material) : preview.lines;
  const notices = (
    <>
      {!!lines.length && <ul className={styles.lines}>
        {lines.map((line, i) => (
          <li key={i} className={styles.line} data-tone={line.tone}>
            {line.tone === "ask" ? <IconAsk /> : line.tone === "warn" ? <IconWarn /> : null}
            {line.tone === "ask" && onAnswer && preview.status === "open" ? (
              <div className={styles.asked}>
                <span>{line.text}</span>
                <button type="button" className={`cp-btn ${styles.small}`} data-testid="coach-preview-answer" aria-label={`Answer: ${line.text}`} onClick={() => onAnswer(line.text)}>Answer</button>
              </div>
            ) : (
              <span>{line.text}</span>
            )}
          </li>
        ))}
      </ul>}
      {preview.blocked && (
        <div className={styles.blocked}>
          <IconWarn />
          <div>{preview.blocked}</div>
        </div>
      )}
    </>
  );
  const historical = review && preview.status !== "open" && !preview.retry;
  const lead = review?.lead || preview.lines.find((line) => line.tone === "ok")?.text || preview.title;
  const decision = review && (
    <>
      {review.reason && review.reason !== lead && <ReviewReason text={review.reason} />}
      <Comparison preview={preview} review={review} />
      {!!review.content?.length && <ul className={styles.contentChanges}>
        {review.content.map(({ label, text }) => <li key={label}><strong>{label}</strong> {text}</li>)}
      </ul>}
      {notices}
      {!!review.analysis?.length && <ReviewDetail label="Training assessment" sections={review.analysis} />}
      {!!review.findings?.length && <ReviewDetail label={review.analysis?.length ? "Weekly decisions" : "Training assessment"} sections={review.findings} />}
      {review.checkpoint && <ReviewCheckpoint text={review.checkpoint} />}
    </>
  );

  const ordinary = !review && (
    <>
      <h3 className={styles.previewTitle}>{preview.title}</h3>
      {notices}
      {preview.differences?.length ? (
        <details className={styles.phaseChanges}>
          <summary>Weekly changes</summary>
          {preview.differences.map(({ label, lines }) => (
            <section key={label}>
              <h4>Week of {label}</h4>
              <ul>{lines.map((line) => <li key={line}>{line}</li>)}</ul>
            </section>
          ))}
        </details>
      ) : null}
      {preview.phaseChanges && (
        <details className={styles.phaseChanges}>
          <summary>{preview.phaseChanges.length === 1 ? "1 phase change" : `${preview.phaseChanges.length} phase changes`}</summary>
          {preview.phaseChanges.map(({ label, objective, targets }) => (
            <section key={label}>
              <h4>{label}</h4>
              {objective && <p>{objective}</p>}
              {targets.length > 0 && <ul>{targets.map((target) => <li key={target}>{target.replace(/\.$/, "")}</li>)}</ul>}
            </section>
          ))}
        </details>
      )}
      {preview.ahead && (
          <div ref={ref} className={styles.previewFigure}>
            {preview.ahead.weeks.length > 0 && (
              <>
                <div className={styles.caption}><span className={styles.eyebrow}>{changeCaption(preview.ahead)}</span></div>
                <AheadBars view={preview.ahead} active={seen || reduced} showWas={preview.status !== "applied"} details />
              </>
            )}
            {preview.ahead.outline && (
              <div className={preview.ahead.weeks.length > 0 ? styles.outlineAfter : undefined}>
                <div className={styles.caption}>{outlineCaption(preview.ahead.outline)}</div>
                <OutlineBands outline={preview.ahead.outline} />
              </div>
            )}
            {preview.phases && (
              <details className={styles.planDetail}>
                <summary>Why the plan changes week to week</summary>
                <dl>
                  {preview.phases.map((phase, index) => <div key={index}><dt>{phase.label}</dt><dd>{phase.objective}</dd></div>)}
                </dl>
              </details>
            )}
          </div>
      )}
      {preview.phases && preview.status === "open" && <p className={styles.planDetail}>Review individual workouts and days with two sessions when you plan each week.</p>}
      {preview.fact && <div className={styles.fact}>{preview.fact.label} <b>{preview.fact.value}</b></div>}
      {preview.activity && (preview.activity.details.length > 0 || preview.activity.splits.length > 0) && (
        <details className={styles.planDetail}>
          <summary>{preview.activity.splits.length ? `Results and splits (${preview.activity.splits.length})` : "Activity details"}</summary>
          <dl>
            {[...preview.activity.details, ...preview.activity.splits].map((entry, index) => (
              <div className={styles.resultRow} key={index}>
                <dt>{entry.label}</dt><dd>{"time" in entry ? entry.time : entry.value}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </>
  );

  return (
    <article className={`cp-card ${review ? "" : "cp-card--bracket"} ${styles.preview}`} data-status={preview.status} data-review={review ? "true" : undefined} data-testid="coach-preview">
      {ordinary}
      {historical ? (
        <div className={styles.reviewHistory}>
          <details>
            <summary>
              <strong data-testid={preview.status === "undone" ? "coach-undone" : undefined}>
                {preview.status === "applied" ? "Applied" : preview.status === "dismissed" ? "Declined" : preview.status === "undone" ? "Undone" : "Out of date"}
              </strong> · {lead}
            </summary>
            {decision}
          </details>
          {preview.status === "applied" && preview.undoable && onUndo && <UndoButton onUndo={onUndo} testId="coach-undo" />}
        </div>
      ) : review && (
        <>
          <h2 className={styles.reviewLead}>{lead}</h2>
          {decision}
        </>
      )}
      {(preview.retry || (!review && preview.status === "open" && (preview.reviewAgain || preview.build || preview.phases || preview.ahead))) && onRetry && <form className={styles.planDetail} onSubmit={async (event) => {
        event.preventDefault();
        if (pending || !revision.trim()) return;
        setPending(true);
        try {
          if (await onRetry(revision.trim())) setRevision("");
        } finally { setPending(false); }
      }}>
        <label>
          Tell the coach what to change
          <textarea className={styles.answerField} rows={2} maxLength={MAX_REPLY_CHARS} value={revision} disabled={pending} onChange={(event) => setRevision(event.target.value)} />
        </label>
        <div className={`${styles.actions} ${styles.offerActions}`}>
          <button type="submit" className={`cp-btn ${preview.retry ? "primary" : "ghost"}`} disabled={pending || !revision.trim()}>{pending && revision.trim() ? "Updating…" : "Update proposal"}</button>
          {(preview.retry || preview.reviewAgain) && <button type="button" className="cp-btn ghost" disabled={pending || !!revision.trim()} onClick={async () => {
            setPending(true);
            try { await onRetry(); }
            finally { setPending(false); }
          }}>{pending ? "Updating…" : "Review again"}</button>}
        </div>
      </form>}
      {preview.status === "open" && !preview.retry && (
        preview.build ? (
          <form className={styles.planDetail} onSubmit={async (event) => {
            event.preventDefault();
            if (!onBuild || pending) return;
            setPending(true);
            try { await onBuild(hours.trim() === "" ? null : Number(hours), weeks === "" ? undefined : Number(weeks)); }
            finally { setPending(false); }
          }}>
            <label>Weekly limit (hours) <input type="number" min={WEEKLY_HOURS_RANGE.min} max={WEEKLY_HOURS_RANGE.max} step="any" value={hours} onChange={(event) => setHours(event.target.value)} placeholder="No limit set" disabled={pending} /></label>
            {preview.build.weeks !== undefined && <label>First block (weeks) <input type="number" min={1} max={52} value={weeks} onChange={(event) => setWeeks(event.target.value)} required disabled={pending} /></label>}
            <div className={styles.actions}>
              <button type="submit" className={`cp-btn primary ${styles.apply}`} disabled={pending || !onBuild}>{pending ? "Building…" : "Build the plan"}</button>
              <button type="button" className="cp-btn ghost" onClick={onNotNow} disabled={pending}>Not now</button>
            </div>
          </form>
        ) : <div className={styles.actions}>
          {!preview.blocked && (
            <button type="button" className={`cp-btn primary ${styles.apply}`} data-testid="coach-apply" onClick={apply} disabled={pending}>
              {pending ? <span className={styles.spin} role="status" aria-label="Applying" /> : review ? "Apply changes" : preview.activity ? "Update activity" : preview.phases ? "Save season plan" : "Apply"}
            </button>
          )}
          {review && onDiscuss && !preview.blocked && <button type="button" className="cp-btn ghost" disabled={pending} onClick={onDiscuss}>Discuss</button>}
          <button type="button" className="cp-btn ghost" data-testid="coach-not-now" onClick={onNotNow} disabled={pending}>{review ? "Decline" : preview.blocked ? "Dismiss" : "Not now"}</button>
        </div>
      )}
      {!review && preview.status === "applied" && (
        <div className={styles.done}>
          <span className={styles.tick}><IconCheck /></span>
          <span>Applied</span>
          {preview.undoable && onUndo && <UndoButton onUndo={onUndo} testId="coach-undo" />}
        </div>
      )}
      {!review && preview.status === "undone" && <div className={styles.undone} data-testid="coach-undone">Undone</div>}
    </article>
  );
}

function trainingTime(minutes: number | null | undefined) {
  if (minutes == null) return "–";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ""}`;
}

function Sport({ label }: { label: string }) {
  const sport = MODALITIES.find((item) => item.label === label);
  return <th scope="row">{sport && <i aria-hidden="true" style={{ background: `var(--m-${sport.key})` }} />}{label}</th>;
}

function TimeChange({ before, after }: { before?: number | null; after?: number }) {
  return <td className={styles.timeChange}>
    <span>{trainingTime(before)}</span>
    <span aria-hidden="true">→</span><span className="sr-only"> to </span>
    <strong>{trainingTime(after)}</strong>
  </td>;
}

function Comparison({ preview, review }: { preview: PreviewView; review: NonNullable<PreviewView["review"]> }) {
  const [byWeek, setByWeek] = useState(false);
  const weeks = preview.ahead?.weeks ?? [];
  const sports = review.changes.filter((row) => row.label !== "Total");
  const total = review.changes.find((row) => row.label === "Total");
  const weekly = byWeek || !sports.length;
  const details = preview.differences?.flatMap(({ label, lines }) => {
    const week = weeks.find((entry) => entry.dateLabel === label);
    const remaining = lines.filter((line) => {
      if (!week) return true;
      if (line.startsWith("Total: ")) return false;
      return !review.weekly?.[week.key]?.some((sport) => line.startsWith(`${sport.label}: `));
    });
    return remaining.length ? [<p key={label}>{label} · {remaining.join(" · ")}</p>] : [];
  });

  return (
    <>
      {(weeks.length > 0 || review.changes.length > 0) && (
        <table className={styles.comparison}>
          <caption>
            {review.period && <span>{review.period}</span>}
            {!!weeks.length && !!sports.length && <button type="button" aria-pressed={byWeek} onClick={() => setByWeek(!byWeek)}>
              {weekly ? "Show totals" : "By week"} <IconChevron size={14} />
            </button>}
          </caption>
          <thead>
            <tr><th scope="col">{weekly ? "Week of" : "Training"}</th><th scope="col">Current → Proposed</th><th scope="col">Change</th></tr>
          </thead>
          {!weekly && <tbody>{sports.map(({ label, before, after, amount }) => (
            <tr key={label}>
              <Sport label={label} />
              <TimeChange before={before} after={after} />
              <td>{amount}</td>
            </tr>
          ))}</tbody>}
          {weekly && weeks.map((week) => (
            <tbody key={week.key}>
              <tr>
                <th scope="rowgroup">{shortDay(week.key)}</th>
                <TimeChange before={week.was} after={week.total} />
                <td>{week.delta ? `${week.delta.label} min` : "–"}</td>
              </tr>
              {review.weekly?.[week.key]?.map(({ label, before, after, amount }) => (
                <tr key={label} className={styles.sportChange}>
                  <Sport label={label} />
                  <TimeChange before={before} after={after} />
                  <td>{amount} min</td>
                </tr>
              ))}
            </tbody>
          ))}
          {total && <tfoot><tr><th scope="row" colSpan={2}>{weeks.length > 1 ? `Total over ${weeks.length} weeks` : "Total change"}</th><td>{total.amount}</td></tr></tfoot>}
        </table>
      )}
      {weekly && details?.length ? <div className={styles.reviewDetails}>{details}</div> : null}
    </>
  );
}
