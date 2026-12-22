import type { ReactElement } from "react";
import { IconChevron } from "./CoachIcons";
import styles from "./CoachThread.module.css";

const sentences = new Intl.Segmenter("en", { granularity: "sentence" });

export function assessmentBlocks(text: string) {
  const blocks: ReactElement[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (bullets.length) blocks.push(<ul key={blocks.length}>{bullets.map((line, i) => <li key={i}>{line}</li>)}</ul>);
    bullets = [];
  };
  for (const line of text.split(/\r?\n/).map((line) => line.trim())) {
    if (/^[-*•]\s+/.test(line)) {
      if (bullets.length && !blocks.length && text.length > 480) flush();
      bullets.push(line.slice(1).trim());
      continue;
    }
    flush();
    if (!line) continue;
    let paragraph = "";
    for (const { segment } of sentences.segment(line)) {
      if (paragraph && paragraph.length + segment.length > 320) {
        blocks.push(<p key={blocks.length}>{paragraph.trim()}</p>);
        paragraph = "";
      }
      paragraph += segment;
    }
    if (paragraph) blocks.push(<p key={blocks.length}>{paragraph.trim()}</p>);
  }
  flush();
  return blocks;
}

type Section = { label: string; text: string };

export function ReviewDetail({ label, sections }: { label: string; sections: Section[] }) {
  return (
    <details className={styles.reviewDetail}>
      <summary>{label}<IconChevron /></summary>
      {sections.map((section, index) => (
        <section key={index} className={styles.assessment}>
          {section.label && <h3>{section.label}</h3>}
          {assessmentBlocks(section.text)}
        </section>
      ))}
    </details>
  );
}

export function ReviewReason({ text, label = "Why these changes" }: { text: string; label?: string }) {
  return text.length > 280
    ? <ReviewDetail label={label} sections={text.trim().split(/\r?\n\s*\r?\n/).map((part) => ({ label: "", text: part }))} />
    : <div className={`${styles.assessment} ${styles.reviewReason}`}>{assessmentBlocks(text)}</div>;
}

export function ReviewCheckpoint({ text }: { text: string }) {
  return text.length > 240
    ? <ReviewDetail label="When to reassess" sections={[{ label: "", text }]} />
    : <div className={`${styles.assessment} ${styles.checkpoint}`}>{assessmentBlocks(text)}</div>;
}
