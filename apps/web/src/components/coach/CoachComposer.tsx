"use client";

import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent, type ReactElement } from "react";
import { IconClose, IconImage, IconSend, IconWarn } from "./CoachIcons";
import { withImageText } from "./image-fit";
import type { ImageOutcome } from "./coach-view";
import styles from "./CoachPage.module.css";

/** What the athlete sees of an image they added: it being read, or in one line why it was not. */
export function ImageChip({ reading, notice, onClose }: { reading: { preview: string } | null; notice: string | null; onClose: () => void }): ReactElement | null {
  if (reading) {
    return (
      <div className={styles.imageChip} role="status" data-testid="coach-image-reading">
        {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the image being read */}
        <img src={reading.preview} alt="" />
        <span><i className={styles.spinSoft} aria-hidden />Reading image</span>
        <button type="button" aria-label="Cancel" onClick={onClose}><IconClose /></button>
      </div>
    );
  }
  if (!notice) return null;
  return (
    <div className={styles.imageChip} data-tone="warn" role="status" data-testid="coach-image-notice">
      <IconWarn size={16} />
      <span>{notice}</span>
      <button type="button" aria-label="Dismiss" onClick={onClose}><IconClose /></button>
    </div>
  );
}

/** The field the athlete writes to the coach in. When they answer a question, the question rides above the field until it is sent or removed. An image pasted or attached is read into words in the field, for them to look at before sending. */
export function CoachComposer({ enabled, quote, focusKey, onClearQuote, onSend, onReadImage, placeholder }: {
  enabled: boolean;
  quote: string | null;
  /** Changes each time the field should take focus. */
  focusKey: number;
  onClearQuote: () => void;
  /** Resolves to false when the words were not sent, which puts them back in the field. */
  onSend: (text: string) => void | Promise<boolean>;
  /** Absent where an image cannot be read: there is then no way to add one. */
  onReadImage?: (image: Blob) => Promise<ImageOutcome>;
  /** What the empty field says, when the page has a better word for it than "Message your coach". */
  placeholder?: string;
}): ReactElement {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [reading, setReading] = useState<{ id: number; preview: string } | null>(null);
  const [imageNotice, setImageNotice] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement | null>(null);
  const picker = useRef<HTMLInputElement | null>(null);
  const images = useRef(0);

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
  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!enabled || !text || sending || reading) return;
    setDraft("");
    setFailed(false);
    setSending(true);
    try {
      const sent = await onSend(text);
      if (sent === false) setDraft((current) => current || draft);
    } catch {
      setDraft((current) => current || draft);
      setFailed(true);
    } finally {
      setSending(false);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // keyCode 229 is the Enter that confirms an input-method composition in Safari, where isComposing is already false.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
      event.preventDefault();
      submit();
    }
  };

  const stopReading = () => {
    images.current++;
    setReading((current) => {
      if (current) URL.revokeObjectURL(current.preview);
      return null;
    });
  };
  const take = async (image: Blob) => {
    if (!onReadImage || !enabled || reading) return;
    const id = ++images.current;
    const preview = URL.createObjectURL(image);
    setImageNotice(null);
    setReading({ id, preview });
    const outcome = await onReadImage(image).catch((): ImageOutcome => ({ ok: false, notice: "Couldn't read that image. Try again." }));
    // An image that was cancelled while it was being read is not shown.
    if (images.current !== id) return;
    URL.revokeObjectURL(preview);
    setReading(null);
    if (!outcome.ok) return setImageNotice(outcome.notice);
    const joined = withImageText(field.current?.value ?? draft, outcome.text);
    if (joined === null) return setImageNotice("That's too much to send at once. Crop it to part of the plan.");
    setDraft(joined);
    field.current?.focus();
  };
  // A picture alone on the clipboard, such as a screenshot, is read; anything with words on it is pasted as words.
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!onReadImage) return;
    const image = Array.from(event.clipboardData.files).find((file) => file.type.startsWith("image/"));
    if (!image || event.clipboardData.getData("text/plain") !== "") return;
    event.preventDefault();
    void take(image);
  };

  return (
    <div>
      {quote && (
        <div className={styles.quoteChip} data-testid="coach-quote">
          <span>Re: {quote}</span>
          <button type="button" aria-label="Remove quote" onClick={onClearQuote}><IconClose /></button>
        </div>
      )}
      <ImageChip reading={reading} notice={imageNotice} onClose={reading ? stopReading : () => setImageNotice(null)} />
      {failed && <p role="alert">Couldn&apos;t send your message. Try again.</p>}
      <form className={styles.composer} data-off={!enabled} data-attach={onReadImage !== undefined} data-testid="coach-composer" onSubmit={submit} autoComplete="off">
        {onReadImage && (
          <>
            <button type="button" className={styles.attach} aria-label="Add image" data-testid="coach-attach" disabled={!enabled || reading !== null} onClick={() => picker.current?.click()}><IconImage /></button>
            <input
              ref={picker}
              type="file"
              accept="image/*"
              hidden
              data-testid="coach-image-input"
              onChange={(event) => {
                const image = event.target.files?.[0];
                event.target.value = "";
                if (image) void take(image);
              }}
            />
          </>
        )}
        <textarea
          ref={field}
          rows={1}
          value={draft}
          disabled={!enabled}
          placeholder={!enabled ? "Coach is off" : placeholder ?? (quote ? "Your answer" : "Message your coach")}
          aria-label="Message to your coach"
          onChange={(event) => { setFailed(false); setDraft(event.target.value); }}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
        />
        <button type="submit" className={styles.send} aria-label="Send" disabled={!enabled || !text || sending || reading !== null}><IconSend /></button>
      </form>
    </div>
  );
}
