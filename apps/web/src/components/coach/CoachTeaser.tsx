import Link from "next/link";
import type { ReactElement } from "react";
import { CoachOrb } from "./CoachOrb";
import { questionCount } from "./coach-view";
import styles from "./CoachTeaser.module.css";

/** The coach's latest note on Today: its first sentence, how many questions it asks, and a link to the Coach tab. A ring on the orb while the note has not been read. */
export function CoachTeaser({ href = "/app/coach", eyebrow, text, questions, unread }: {
  href?: string;
  /** "Week of 16 Nov". */
  eyebrow: string;
  text: string;
  questions: number;
  unread: boolean;
}): ReactElement {
  return (
    <Link href={href} className={`cp-card ${styles.teaser}`} data-testid="coach-teaser" aria-label={`Coach, ${eyebrow}. ${text}`}>
      <CoachOrb size={36} attention={unread} />
      <span>
        <span className={styles.title}>Coach <span>· {eyebrow}</span></span>
        <p className={styles.text}>{text}</p>
      </span>
      {questions > 0 && <span className={styles.chip}>{questionCount(questions)}</span>}
    </Link>
  );
}
