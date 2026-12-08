"use client";

import type { CSSProperties, ReactElement } from "react";
import { STANCE_LABEL } from "@/lib/coach/focus";
import type { SeasonPageModel } from "@/lib/coach/season-view";
import { blockOfWeek, Chips } from "./SeasonCycles";
import styles from "./season.module.css";

/** What the athlete said they are training for, in their words, and what the coach is doing about it now: the block they are in, what it is for, what rises across it and what it keeps up first. */
export function SeasonFocus({ model }: { model: SeasonPageModel }): ReactElement | null {
  const block = model.blocks[blockOfWeek(model.blocks, model.now)];
  if (!model.said && !block && model.sports.length === 0) return null;
  return (
    <section className={`cp-card cp-card--bracket ${styles.card}`} aria-label="Focus" data-testid="season-focus">
      <div className={styles.head}>
        <h2 className={styles.title}>Focus</h2>
      </div>
      {model.said && (
        <figure className={styles.said}>
          <figcaption>You said{model.said.on ? ` · ${model.said.on}` : ""}</figcaption>
          <blockquote>{model.said.text}</blockquote>
        </figure>
      )}
      {model.sports.length > 0 && (
        <ul className={styles.sports} aria-label="Sports" data-testid="season-sports">
          {model.sports.map((sport) => (
            <li key={sport.modality} data-misses={sport.misses} data-stance={sport.stance ?? "none"} style={{ "--c": `var(--m-${sport.modality})` } as CSSProperties}>
              <span className={styles.sportName}><i />{sport.label}</span>
              {sport.stance ? <em className={styles.stance}>{STANCE_LABEL[sport.stance]}</em> : <span />}
              <span className={styles.sportPlan}>{sport.plan}</span>
            </li>
          ))}
        </ul>
      )}
      {block && (
        <div className={styles.now}>
          <div className={styles.nowHead}>
            <b>Now: {block.title}</b>
            <span>{block.rangeLabel}</span>
          </div>
          {block.purpose && <p>{block.purpose}</p>}
          <Chips label="Building" modalities={block.building} />
          <Chips label="Protecting" modalities={block.protects} />
        </div>
      )}
    </section>
  );
}
