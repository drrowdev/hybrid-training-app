"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactElement } from "react";
import { IconClose, IconSend } from "./CoachIcons";
import styles from "./CoachPage.module.css";

/** The field the athlete writes to the coach in. When they answer a question, the question rides above the field until it is sent or removed. */
export function CoachComposer({ enabled, quote, focusKey, onClearQuote, onSend }: {
  enabled: boolean;
  quote: string | null;
  /** Changes each time the field should take focus. */
  focusKey: number;
  onClearQuote: () => void;
  onSend: (text: string) => void;
}): ReactElement {
  const [draft, setDraft] = useState("");
  const field = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const node = field.current;
    if (!node) return;
    node.style.height = "";
    if (draft) node.style.height = `${Math.min(120, node.scrollHeight)}px`;
  }, [draft]);
  useEffect(() => {
    if (focusKey > 0) field.current?.focus();
  }, [focusKey]);

  const text = draft.trim();
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!enabled || !text) return;
    onSend(text);
    setDraft("");
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // keyCode 229 is the Enter that confirms an input-method composition in Safari, where isComposing is already false.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <div>
      {quote && (
        <div className={styles.quoteChip} data-testid="coach-quote">
          <span>Re: {quote}</span>
          <button type="button" aria-label="Remove quote" onClick={onClearQuote}><IconClose /></button>
        </div>
      )}
      <form className={styles.composer} data-off={!enabled} data-testid="coach-composer" onSubmit={submit} autoComplete="off">
        <textarea
          ref={field}
          rows={1}
          value={draft}
          disabled={!enabled}
          placeholder={!enabled ? "Coach is off" : quote ? "Your answer" : "Message your coach"}
          aria-label="Message to your coach"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <button type="submit" className={styles.send} aria-label="Send" disabled={!enabled || !text}><IconSend /></button>
      </form>
    </div>
  );
}
