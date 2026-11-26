import type { CSSProperties, ReactElement } from "react";
import styles from "./CoachOrb.module.css";

export type OrbState = "idle" | "thinking" | "speaking";

const DIAMOND = "M24 3 45 24 24 45 3 24Z";

/** The coach's mark: the S×C diamond with a sage ×, breathing when idle, sweeping when it works, pulsing while a note appears. */
export function CoachOrb({ size = 40, state = "idle", attention = false }: { size?: number; state?: OrbState; attention?: boolean }): ReactElement {
  return (
    <span className={styles.orb} style={{ "--s": `${size}px` } as CSSProperties} data-state={state} data-attention={attention ? "" : undefined} aria-hidden>
      <svg viewBox="0 0 48 48">
        <path className={styles.diamond} d={DIAMOND} />
        <path className={styles.sweep} pathLength={100} d={DIAMOND} />
        <path className={styles.cross} d="M18 18l12 12M30 18 18 30" />
      </svg>
    </span>
  );
}
