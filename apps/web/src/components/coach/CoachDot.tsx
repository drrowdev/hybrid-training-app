import type { CSSProperties, ReactElement } from "react";
import styles from "./CoachDot.module.css";

/** The dot on the Coach tab while there is a note not yet read. The parent is positioned; `style` places it. */
export function CoachDot({ style }: { style?: CSSProperties }): ReactElement {
  return <i className={styles.dot} style={style} data-testid="coach-unread-dot" aria-label="New note" role="img" />;
}
