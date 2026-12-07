"use client";

import { useState, type ReactElement } from "react";
import { SWIM_DISTANCE_UNITS, SWIM_EQUIPMENT_OPTIONS, SWIM_LEVEL_OPTIONS, SWIM_STROKE_OPTIONS, type SwimAnswer, type SwimDistanceUnit, type SwimField, type SwimOption } from "@/lib/coach/swim-questions";
import type { SwimAskView } from "./coach-view";
import thread from "./CoachThread.module.css";
import form from "./SwimAskCard.module.css";
import styles from "./SwimPlanCard.module.css";

/** What the athlete has chosen so far in the form about how they swim. Equipment is null until they choose, and the empty list is none. */
export type SwimChoices = { distance: string; unit: SwimDistanceUnit; strokes: string[]; equipment: string[] | null; level: string | null };
export const NO_CHOICES: SwimChoices = { distance: "", unit: "m", strokes: [], equipment: null, level: null };

/** A choice that is tapped is added, and one that is tapped again is taken out. */
export const toggleIn = (current: readonly string[], value: string): string[] => (current.includes(value) ? current.filter((entry) => entry !== value) : [...current, value]);

/** Equipment is one or more items, or none: tapping none chooses it and clears the items, tapping an item clears none, and taking out the last item leaves nothing chosen. */
export function toggleEquipment(current: string[] | null, tapped: string | "none"): string[] | null {
  if (tapped === "none") return current !== null && current.length === 0 ? null : [];
  const next = toggleIn(current ?? [], tapped);
  return next.length === 0 ? null : next;
}

/** How far they swim as they typed it, when it is a figure of more than 0 and under 10 000 with at most two decimals. */
export function amountOf(typed: string): number | null {
  const text = typed.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const amount = Number(text);
  return amount > 0 && amount <= 9_999 ? amount : null;
}

/** What the form sends: the answer to each question it asks, and nothing while one of them has none. */
export function answerOf(fields: readonly SwimField[], choices: SwimChoices): SwimAnswer | null {
  const answer: SwimAnswer = {};
  for (const field of fields) {
    if (field === "distance") {
      const amount = amountOf(choices.distance);
      if (amount === null) return null;
      answer.distance = { amount, unit: choices.unit };
    } else if (field === "strokes") {
      if (choices.strokes.length === 0) return null;
      answer.strokes = choices.strokes;
    } else if (field === "equipment") {
      if (choices.equipment === null) return null;
      answer.equipment = choices.equipment;
    } else {
      if (choices.level === null) return null;
      answer.level = choices.level;
    }
  }
  return answer;
}

/** Each question that is not one of the form's: the question, and a button to answer it in the field below. Without a way to reply, the questions have no button. */
export function SwimAskQuestions({ questions, onAnswer }: { questions: SwimAskView["questions"]; onAnswer?: (questionId: string) => void }): ReactElement {
  return (
    <div className={thread.questions}>
      {questions.map((question) => (
        <div key={question.id} className={thread.question} data-testid="coach-swim-question">
          <div>{question.text}</div>
          {onAnswer && (
            <button type="button" className={`cp-btn ${thread.small}`} data-testid="coach-swim-answer" onClick={() => onAnswer(question.id)} aria-label={`Answer: ${question.text}`}>Answer</button>
          )}
        </div>
      ))}
    </div>
  );
}

function Chips({ options, label, pressed, onTap, disabled }: { options: readonly SwimOption[]; label: string; pressed: (value: string) => boolean; onTap: (value: string) => void; disabled: boolean }): ReactElement {
  return (
    <div className={form.options} role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" className={form.chip} aria-pressed={pressed(option.value)} data-value={option.value} onClick={() => onTap(option.value)} disabled={disabled}>{option.label}</button>
      ))}
    </div>
  );
}

/** The questions about how they swim, as one form: how far they swim without stopping typed with its unit, and strokes, equipment and level chosen. It sends once every question has an answer. */
export function SwimAskForm({ questions, onSend }: { questions: SwimAskView["questions"]; onSend: (answer: SwimAnswer) => void | Promise<void> }): ReactElement {
  const [choices, setChoices] = useState<SwimChoices>(NO_CHOICES);
  const [pending, setPending] = useState(false);
  const fields = questions.flatMap((question) => (question.field ? [question.field] : []));
  const answer = answerOf(fields, choices);

  const send = async () => {
    if (!answer || pending) return;
    setPending(true);
    try {
      await onSend(answer);
    } finally {
      setPending(false);
    }
  };

  return (
    <form className={form.form} data-testid="coach-swim-form" onSubmit={(event) => { event.preventDefault(); void send(); }}>
      {questions.map((question) => (
        <div key={question.id} className={form.field} role="group" aria-labelledby={`swim-ask-${question.id}`} data-field={question.field} data-testid="coach-swim-field">
          <p className={form.label} id={`swim-ask-${question.id}`}>{question.text}</p>
          {question.field === "distance" && (
            <div className={form.distance}>
              <input
                className={form.input}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                aria-label="Distance"
                placeholder="800"
                data-testid="coach-swim-distance"
                value={choices.distance}
                onChange={(event) => setChoices((current) => ({ ...current, distance: event.target.value }))}
                disabled={pending}
              />
              <div className={form.units}>
                <Chips options={SWIM_DISTANCE_UNITS.map((unit) => ({ value: unit.value, label: unit.label }))} label="Unit" pressed={(value) => choices.unit === value} onTap={(value) => setChoices((current) => ({ ...current, unit: value as SwimDistanceUnit }))} disabled={pending} />
              </div>
            </div>
          )}
          {question.field === "strokes" && (
            <Chips options={SWIM_STROKE_OPTIONS} label="Strokes" pressed={(value) => choices.strokes.includes(value)} onTap={(value) => setChoices((current) => ({ ...current, strokes: toggleIn(current.strokes, value) }))} disabled={pending} />
          )}
          {question.field === "equipment" && (
            <Chips
              options={[...SWIM_EQUIPMENT_OPTIONS, { value: "none", label: "None" }]}
              label="Equipment"
              pressed={(value) => (value === "none" ? choices.equipment !== null && choices.equipment.length === 0 : choices.equipment?.includes(value) === true)}
              onTap={(value) => setChoices((current) => ({ ...current, equipment: toggleEquipment(current.equipment, value) }))}
              disabled={pending}
            />
          )}
          {question.field === "level" && (
            <Chips options={SWIM_LEVEL_OPTIONS} label="Level" pressed={(value) => choices.level === value} onTap={(value) => setChoices((current) => ({ ...current, level: current.level === value ? null : value }))} disabled={pending} />
          )}
        </div>
      ))}
      <div className={thread.actions}>
        <button type="submit" className={`cp-btn primary ${thread.apply}`} data-testid="coach-swim-send" disabled={!answer || pending}>
          {pending ? <span className={thread.spin} role="status" aria-label="Sending" /> : "Send"}
        </button>
      </div>
    </form>
  );
}

/**
 * What the coach asks before it can plan the swims. The questions about how they swim are one form; a question of the coach's own is answered in the field below, with a button that says which. Without a way to reply, the questions are shown and
 * have no form and no button.
 */
export function SwimAskCard({ ask, onAnswer, onSend }: {
  ask: SwimAskView;
  onAnswer?: (questionId: string) => void;
  onSend?: (answer: SwimAnswer) => void | Promise<void>;
}): ReactElement {
  const asked = ask.questions.filter((question) => question.field);
  const own = ask.questions.filter((question) => !question.field);
  return (
    <article className={`cp-card cp-card--bracket ${styles.ask}`} data-testid="coach-swim-ask">
      <div className={thread.caption}>
        <span className={thread.eyebrow}>Questions</span>
        <span className={thread.captionSub}>Swim plan</span>
      </div>
      {asked.length > 0 && (onSend ? <SwimAskForm questions={asked} onSend={onSend} /> : <SwimAskQuestions questions={asked} />)}
      {own.length > 0 && <SwimAskQuestions questions={own} {...(onAnswer ? { onAnswer } : {})} />}
    </article>
  );
}
