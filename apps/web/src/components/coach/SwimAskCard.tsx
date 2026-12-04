"use client";

import type { ReactElement } from "react";
import type { SwimAskView } from "./coach-view";
import thread from "./CoachThread.module.css";
import styles from "./SwimPlanCard.module.css";

/** What the coach asks before it can plan the swims: each question with a button to answer it in the field below. Without a way to reply, the questions have no button. */
export function SwimAskCard({ ask, onAnswer }: {
  ask: SwimAskView;
  onAnswer?: (questionId: string) => void;
}): ReactElement {
  return (
    <article className={`cp-card cp-card--bracket ${styles.ask}`} data-testid="coach-swim-ask">
      <div className={thread.caption}>
        <span className={thread.eyebrow}>Questions</span>
        <span className={thread.captionSub}>Swim plan</span>
      </div>
      <div className={thread.questions}>
        {ask.questions.map((question) => (
          <div key={question.id} className={thread.question} data-testid="coach-swim-question">
            <div>{question.text}</div>
            {onAnswer && (
              <button type="button" className={`cp-btn ${thread.small}`} data-testid="coach-swim-answer" onClick={() => onAnswer(question.id)} aria-label={`Answer: ${question.text}`}>Answer</button>
            )}
          </div>
        ))}
      </div>
    </article>
  );
}
