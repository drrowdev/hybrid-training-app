"use client";

import { useState, type ReactElement } from "react";
import type { Tell } from "@/lib/coach/tell";
import type { ChangeResult } from "./coach-view";
import type { Submit } from "./season/SeasonForms";
import styles from "./ChangeReport.module.css";

/** What a change made with a form came to: Saved with what moved beside it and a way to put it back, or why it was not saved. */
export function ChangeReport({ result, undoing = false, onUndo, onDismiss }: { result: ChangeResult; undoing?: boolean; onUndo?: () => void; onDismiss: () => void }): ReactElement {
  return (
    <div className={styles.report} role="status" data-tone={result.done ? "ok" : "warn"} data-testid="change-report">
      <div className={styles.lines}>
        {result.lines.map((line, index) => <span key={index} data-tone={line.tone} data-lead={index === 0}>{line.text}</span>)}
      </div>
      {onUndo && <button type="button" className={styles.undo} disabled={undoing} onClick={onUndo}>Undo</button>}
      <button type="button" className={styles.close} aria-label="Dismiss" onClick={onDismiss}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div>
  );
}

/**
 * Sends the changes a form made and keeps what came of the last one, to show where the athlete made it. `submit` is what the forms are given: true when the change was saved. Without `send` nothing can be changed and there is no `submit`.
 */
export function useChanges(send: ((tells: Tell[]) => Promise<ChangeResult>) | undefined, undo: ((id: string) => Promise<ChangeResult>) | undefined): { submit: Submit | undefined; report: ReactElement | null } {
  const [result, setResult] = useState<ChangeResult | null>(null);
  const [undoing, setUndoing] = useState(false);
  const submit: Submit | undefined = send
    ? async (tells) => {
        setResult(null);
        const made = await send(tells);
        setResult(made);
        return made.done;
      }
    : undefined;
  const back = async (id: string): Promise<void> => {
    setUndoing(true);
    const made = await undo!(id);
    setUndoing(false);
    setResult(made);
  };
  const undoId = result?.undoId ?? null;
  const report = result ? <ChangeReport result={result} undoing={undoing} {...(undo && undoId ? { onUndo: () => void back(undoId) } : {})} onDismiss={() => setResult(null)} /> : null;
  return { submit, report };
}
