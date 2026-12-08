"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactElement } from "react";
import type { SeasonPageModel } from "@/lib/coach/season-view";
import type { Tell } from "@/lib/coach/tell";
import { CoachComposer } from "../CoachComposer";
import { replyOutcomeOf } from "../coach-view";
import { SeasonCycles } from "./SeasonCycles";
import { SeasonDetails } from "./SeasonDetails";
import { SeasonFocus } from "./SeasonFocus";
import styles from "./season.module.css";

/** Sends what the athlete wrote to the coach as the Coach page does: the coach reads it and answers with a card. */
export type SendToCoach = (text: string) => Promise<{ status: number; body: unknown }>;
/** Sends the changes a form made: the coach puts them to the athlete as a card, with nothing to read. */
export type SendChange = (tells: Tell[]) => Promise<{ status: number; body: unknown }>;

const post = async (body: unknown): Promise<{ status: number; body: unknown }> => {
  try {
    const response = await fetch("/api/coach/tell", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json().catch(() => null) };
  } catch {
    return { status: 0, body: null };
  }
};
const sendToCoach: SendToCoach = (text) => post({ text, noteId: null, questionId: null });
const sendChangeToCoach: SendChange = (tells) => post({ tells });

/**
 * The season page: what the athlete is training for and what the coach is doing about it, the season in blocks, and what the coach works from. Changing any of it is telling the coach: the words, or what a form sets, go to the Coach page, where the coach answers with the change to apply.
 * `send`, `sendChange` and `onSent` are the page's own, and absent where the page is only looked at.
 */
export function SeasonPage({ model, send = sendToCoach, sendChange = sendChangeToCoach, onSent }: { model: SeasonPageModel; send?: SendToCoach; sendChange?: SendChange; onSent?: () => void }): ReactElement {
  const router = useRouter();
  const [notice, setNotice] = useState<string | null>(null);
  const nextRace = model.races.find((race) => race.date >= model.weeks[model.now]!.start);

  const sent = async (answer: { status: number; body: unknown }): Promise<boolean> => {
    const outcome = replyOutcomeOf(answer.status, answer.body, model.resumes);
    if (outcome.notice) setNotice(outcome.notice.text);
    if (outcome.sent) (onSent ?? (() => router.push("/app/coach")))();
    return outcome.sent;
  };
  const tell = async (text: string): Promise<boolean> => {
    setNotice(null);
    return sent(await send(text));
  };
  const change = async (tells: Tell[]): Promise<boolean> => {
    setNotice(null);
    return sent(await sendChange(tells));
  };

  return (
    <div className={styles.shell} data-testid="season-page">
      <div className={styles.page}>
        <header className={styles.header}>
          <Link className={styles.back} href="/app/coach">‹ Coach</Link>
          <h1 className={styles.pageTitle}>Season plan</h1>
          <div className={styles.status}><i /><span>{model.rangeLabel}{nextRace ? ` · next race ${nextRace.name}, ${nextRace.dateLabel}` : ""}</span></div>
        </header>

        <div className={styles.main}>
          <SeasonFocus model={model} />
          <SeasonCycles model={model} />
        </div>

        <aside className={styles.rail}>
          <SeasonDetails model={model} submit={change} />
        </aside>
      </div>

      <div className={styles.dock}>
        <div className={styles.dockInner}>
          {notice && <div className={styles.notice} role="status" data-testid="season-notice">{notice}</div>}
          <CoachComposer enabled={model.enabled} quote={null} focusKey={0} onClearQuote={() => undefined} onSend={tell} placeholder="Tell the coach what to change" />
        </div>
      </div>
    </div>
  );
}
