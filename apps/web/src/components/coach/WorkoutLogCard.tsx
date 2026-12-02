"use client";

import { useState, type CSSProperties, type FormEvent, type ReactElement } from "react";
import { KG, KM, METRES, MINUTES, REPS, SECONDS } from "@/lib/coach/log-bounds";
import type { WorkoutEdit } from "@/lib/coach/workout-edit";
import { IconCheck, IconClose, IconWarn } from "./CoachIcons";
import type { EditOutcome, WorkoutLogView } from "./coach-view";
import {
  canAddSet, canRemoveSet, draftOf, editOf, entriesLeft, withCardioField, withCardioRemoved, withDate, withExerciseRemoved, withSetAdded, withSetField, withSetRemoved,
  type EditDraft, type SetField,
} from "./log-edit-draft";
import { UndoButton } from "./UndoButton";
import thread from "./CoachThread.module.css";
import styles from "./WorkoutLogCard.module.css";

type Bounds = { min: number; max: number };

/** A workout the athlete told the coach, to save or to leave: the exercises as the app names them, their sets, and what the checks said. Saving writes it as a session of their own; until then its figures can be changed on the card. */
export function WorkoutLogCard({ log, onSave, onNotNow, onUndo, onEdit }: {
  log: WorkoutLogView;
  onSave: () => void | Promise<void>;
  onNotNow: () => void;
  onUndo?: () => void | Promise<void>;
  /** Absent where the figures cannot be changed: there is then no Edit button. */
  onEdit?: (edit: WorkoutEdit) => Promise<EditOutcome["result"]>;
}): ReactElement {
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<EditDraft | null>(null);
  // A changed card is replaced by the new one when the page is read back, and until that card stands in its place this one waits.
  const [replacedAt, setReplacedAt] = useState<WorkoutLogView | null>(null);
  const pending = busy || replacedAt === log;
  const editing = draft !== null;

  const save = async () => {
    setBusy(true);
    try {
      await onSave();
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const change = draft ? editOf(draft) : null;
    if (!change || !onEdit) return;
    setBusy(true);
    const result = await onEdit(change).catch((): EditOutcome["result"] => "failed");
    if (result !== "failed") {
      setDraft(null);
      if (result === "replaced") setReplacedAt(log);
    }
    setBusy(false);
  };

  const change = (next: (current: EditDraft) => EditDraft) => setDraft((current) => (current ? next(current) : current));

  const numberField = (label: string, unit: string, value: string, bounds: Bounds, onChange: (value: string) => void, options: { whole?: boolean; required?: boolean } = {}): ReactElement => (
    <label className={styles.field}>
      <input
        className={styles.input} type="number" inputMode={options.whole ? "numeric" : "decimal"} min={bounds.min} max={bounds.max} step={options.whole ? 1 : "any"}
        required={options.required ?? false} value={value} aria-label={label} data-testid="coach-log-field" onChange={(event) => onChange(event.target.value)}
      />
      <span className={styles.unit} aria-hidden>{unit}</span>
    </label>
  );

  const setFields = (exercise: number, set: number, current: EditDraft): ReactElement[] => {
    const { name, sets } = current.exercises[exercise]!;
    const one = sets[set]!;
    const at = `${name}, set ${set + 1}`;
    const field = (kind: SetField, label: string, unit: string, bounds: Bounds, whole: boolean, required: boolean): ReactElement | null => {
      const value = one[kind];
      return value === null ? null : <span key={kind}>{numberField(`${at}, ${label}`, unit, value, bounds, (next) => change((was) => withSetField(was, exercise, set, kind, next)), { whole, required })}</span>;
    };
    return [field("reps", "reps", "reps", REPS, true, true), field("seconds", "time", "s", SECONDS, true, true), field("metres", "distance", "m", METRES, true, true), field("kg", "load", "kg", KG, false, false)]
      .filter((item): item is ReactElement => item !== null);
  };

  return (
    <article className={`cp-card cp-card--bracket ${styles.card}`} data-status={log.status} data-editing={editing} data-testid="coach-log" aria-busy={pending}>
      <header className={styles.head}>
        <h3 className={styles.heading}>{log.title}</h3>
        {draft && log.edit ? (
          <input
            className={`${styles.input} ${styles.dateInput}`} type="date" min={log.edit.earliest} max={log.edit.latest} required value={draft.date}
            aria-label="Day of the workout" data-testid="coach-log-day" onChange={(event) => change((was) => withDate(was, event.target.value))}
          />
        ) : (
          <span className={styles.date} data-testid="coach-log-date">{log.dateLabel}</span>
        )}
      </header>

      {draft ? (
        <form className={styles.edit} data-testid="coach-log-form" onSubmit={submit}>
          {draft.exercises.map((exercise, i) => exercise.removed ? null : (
            <div key={i} role="group" aria-label={exercise.name} className={styles.block} data-testid="coach-log-edit-exercise">
              <div className={styles.blockHead}>
                <span className={styles.name}>{exercise.name}</span>
                <button type="button" className={styles.iconBtn} aria-label={`Remove ${exercise.name}`} data-testid="coach-log-remove-exercise" onClick={() => change((was) => withExerciseRemoved(was, i))}><IconClose /></button>
              </div>
              {exercise.sets.map((_, s) => (
                <div key={s} className={styles.setRow} data-testid="coach-log-edit-set">
                  <span className={styles.setNo} aria-hidden>{s + 1}</span>
                  {setFields(i, s, draft)}
                  <button type="button" className={styles.iconBtn} aria-label={`Remove ${exercise.name}, set ${s + 1}`} data-testid="coach-log-remove-set" disabled={!canRemoveSet(draft, i)} onClick={() => change((was) => withSetRemoved(was, i, s))}><IconClose /></button>
                </div>
              ))}
              <button type="button" className={`cp-btn ghost ${styles.addSet}`} data-testid="coach-log-add-set" disabled={!canAddSet(draft, i)} onClick={() => change((was) => withSetAdded(was, i))}>Add set</button>
            </div>
          ))}
          {draft.cardio.map((entry, i) => entry.removed ? null : (
            <div key={`c${i}`} role="group" aria-label={entry.name} className={styles.block} data-testid="coach-log-edit-cardio">
              <div className={styles.blockHead}>
                <span className={styles.name}>{entry.name}</span>
                <button type="button" className={styles.iconBtn} aria-label={`Remove ${entry.name}`} data-testid="coach-log-remove-cardio" onClick={() => change((was) => withCardioRemoved(was, i))}><IconClose /></button>
              </div>
              <div className={styles.setRow}>
                {numberField(`${entry.name}, minutes`, "min", entry.minutes, MINUTES, (next) => change((was) => withCardioField(was, i, "minutes", next)), { required: true })}
                {numberField(`${entry.name}, distance`, "km", entry.km, KM, (next) => change((was) => withCardioField(was, i, "km", next)))}
              </div>
            </div>
          ))}
          <div className={thread.actions}>
            <button type="submit" className={`cp-btn primary ${thread.apply}`} data-testid="coach-log-done" disabled={pending || entriesLeft(draft) === 0}>
              {pending ? <span className={thread.spin} role="status" aria-label="Updating" /> : "Done"}
            </button>
            <button type="button" className="cp-btn ghost" data-testid="coach-log-cancel" onClick={() => setDraft(null)} disabled={pending}>Cancel</button>
          </div>
        </form>
      ) : (
        <ul className={styles.rows}>
          {log.rows.map((row, i) => (
            <li key={i} className={styles.row} data-kind={row.kind} data-testid="coach-log-row" style={{ "--k": i } as CSSProperties}>
              <span className={styles.name}>{row.name}</span>
              <span className={styles.figures}>{row.kind === "exercise" ? row.sets : row.text}</span>
              {row.kind === "exercise" && row.rpe && <span className={styles.effort}>{row.rpe}</span>}
            </li>
          ))}
        </ul>
      )}

      {log.notInLibrary.length > 0 && <p className={thread.unmatched} data-testid="coach-log-unmatched">Not in the library, added to the notes: {log.notInLibrary.join(", ")}</p>}
      {log.incomplete.length > 0 && <p className={thread.unmatched} data-testid="coach-log-incomplete">No sets or minutes, added to the notes: {log.incomplete.join(", ")}</p>}
      {!editing && log.warnings.length > 0 && (
        <ul className={`${thread.lines} ${styles.warnings}`}>
          {log.warnings.map((warning, i) => (
            <li key={i} className={thread.line} data-tone="warn" data-testid="coach-log-warning">
              <IconWarn />
              <span>{warning}</span>
            </li>
          ))}
        </ul>
      )}
      {log.watch && <p className={styles.watch} data-testid="coach-log-watch">Watch: {log.watch}</p>}

      {log.status === "open" && !editing && (
        <div className={thread.actions}>
          <button type="button" className={`cp-btn primary ${thread.apply}`} data-testid="coach-log-save" onClick={save} disabled={pending}>
            {pending ? <span className={thread.spin} role="status" aria-label="Saving" /> : "Save"}
          </button>
          {log.edit && onEdit && <button type="button" className="cp-btn ghost" data-testid="coach-log-edit" onClick={() => setDraft(draftOf(log.edit!))} disabled={pending}>Edit</button>}
          <button type="button" className="cp-btn ghost" data-testid="coach-log-not-now" onClick={onNotNow} disabled={pending}>Not now</button>
        </div>
      )}
      {log.status === "saved" && (
        <div className={thread.done}>
          <span className={thread.tick}><IconCheck /></span>
          <span>Saved</span>
          {log.undoable && onUndo && <UndoButton onUndo={onUndo} testId="coach-log-undo" />}
        </div>
      )}
      {log.status === "removed" && (
        <div className={thread.done}>
          <span className={styles.removedText} data-testid="coach-log-removed">Removed</span>
          {onUndo && <UndoButton onUndo={onUndo} testId="coach-log-again" label="Show again" busyLabel="Opening" />}
        </div>
      )}
    </article>
  );
}
