"use client";

import { useState, type ReactElement } from "react";
import { AheadBars, OutlineBands } from "./CoachFigures";
import { IconAsk, IconCheck, IconWarn } from "./CoachIcons";
import { useInView, useReducedMotion } from "./coach-motion";
import { changeCaption, outlineCaption, type PreviewView } from "./coach-view";
import { UndoButton } from "./UndoButton";
import { MAX_REPLY_CHARS } from "@/lib/coach/reply-limits";
import { WEEKLY_HOURS_RANGE } from "@/lib/coach/tell";
import styles from "./CoachThread.module.css";

/** A change the coach would make: what it understood, what it still needs to know, the weeks before and after, and the choice to apply it. Without `onAnswer`, a question it needs answered has no button. */
export function ChangePreview({ preview, onApply, onNotNow, onUndo, onAnswer, onBuild, onRetry }: {
  preview: PreviewView;
  onApply: () => void | Promise<void>;
  onNotNow: () => void;
  onUndo?: () => void | Promise<void>;
  onAnswer?: (question: string) => void;
  onBuild?: (hours: number | null, weeks?: number) => Promise<void>;
  onRetry?: (revision?: string) => Promise<boolean | void>;
}): ReactElement {
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState("");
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

  return (
    <article className={`cp-card cp-card--bracket ${styles.preview}`} data-status={preview.status} data-testid="coach-preview">
      <h3 className={styles.previewTitle}>{preview.title}</h3>
      <ul className={styles.lines}>
        {preview.lines.map((line, i) => (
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
      </ul>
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
      {preview.blocked && (
        <div className={styles.blocked}>
          <IconWarn />
          <div>{preview.blocked}</div>
        </div>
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
      {(preview.retry || (preview.status === "open" && (preview.reviewAgain || preview.build || preview.phases || preview.ahead))) && onRetry && <form className={styles.planDetail} onSubmit={async (event) => {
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
              {pending ? <span className={styles.spin} role="status" aria-label="Applying" /> : preview.activity ? "Update activity" : preview.phases ? "Save season plan" : "Apply"}
            </button>
          )}
          <button type="button" className="cp-btn ghost" data-testid="coach-not-now" onClick={onNotNow} disabled={pending}>{preview.blocked ? "Dismiss" : "Not now"}</button>
        </div>
      )}
      {preview.status === "applied" && (
        <div className={styles.done}>
          <span className={styles.tick}><IconCheck /></span>
          <span>Applied</span>
          {preview.undoable && onUndo && <UndoButton onUndo={onUndo} testId="coach-undo" />}
        </div>
      )}
      {preview.status === "undone" && <div className={styles.undone} data-testid="coach-undone">Undone</div>}
    </article>
  );
}
