"use client";

import { useState } from "react";

export function CopyWorkout({ text, buttonClass, fieldClass, subject }: {
  text: string; buttonClass?: string; fieldClass?: string; subject?: string;
}) {
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "manual">("idle");
  async function copy() {
    setStatus("copying");
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("manual");
    }
  }
  return <>
    <button type="button" className={buttonClass} onClick={copy} disabled={status === "copying"} aria-live="polite"
      aria-label={subject && status !== "copied" ? `Copy workout: ${subject}` : undefined}>
      {status === "copied" ? "Copied" : "Copy workout"}
    </button>
    {status === "manual" && <label className={fieldClass}>
      <span role="alert">Couldn’t copy. Select the text and copy it manually.</span>
      <textarea readOnly rows={6} onFocus={e => e.currentTarget.select()} value={text} />
    </label>}
  </>;
}
