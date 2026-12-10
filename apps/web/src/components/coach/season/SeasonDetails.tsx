"use client";

import { Fragment, useState, type ReactElement } from "react";
import type { SeasonDetailRow, SeasonPageModel } from "@/lib/coach/season-view";
import { AwayForm, GoalRaceForm, HoursForm, PoolForm, RaceForm, SwimFactsForm, type Submit } from "./SeasonForms";
import styles from "./season.module.css";

/** What the coach works from: the races, and what the athlete told it or their plans and record show, each with what it rests on. What was never told says so. Where `submit` is given, the athlete can change what a form can set exactly. */
export function SeasonDetails({ model, submit, races = true, bare = false }: { model: SeasonPageModel; submit?: Submit; /** Whether the races are listed with the rest. */ races?: boolean; /** Drawn without a card of its own, for a place that already has one. */ bare?: boolean }): ReactElement {
  const editable = model.enabled && submit !== undefined;
  // The form that is open, by what it changes, and what has been sent from a button that needs no form.
  const [open, setOpen] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const close = () => setOpen(null);
  const send = async (id: string, tells: Parameters<Submit>[0]) => {
    setSending(id);
    const sent = await submit!(tells);
    if (!sent) setSending(null);
  };

  const formFor = (row: SeasonDetailRow): ReactElement | null => {
    if (!row.edit || open !== row.id) return null;
    if (row.edit.kind === "pool") return <PoolForm current={row.edit.lengthM} submit={submit!} onCancel={close} />;
    if (row.edit.kind === "swim") return <SwimFactsForm current={row.edit} submit={submit!} onCancel={close} />;
    if (row.edit.kind === "weekly") return <HoursForm current={row.edit.hours} submit={submit!} onCancel={close} />;
    return null;
  };

  const action = (row: SeasonDetailRow): ReactElement | null => {
    if (!editable || !row.edit) return null;
    if (row.edit.kind === "away") {
      const edit = row.edit;
      return <button type="button" className={styles.rowAction} disabled={sending !== null} aria-label={`Remove ${row.value ?? row.label}`} onClick={() => send(row.id, [{ kind: "clear-unavailable", from: edit.from, until: edit.until, ...(edit.modality ? { modality: edit.modality } : {}) }])}>Remove</button>;
    }
    return <button type="button" className={styles.rowAction} aria-expanded={open === row.id} aria-label={`${row.value === null ? "Add" : "Change"} ${row.label.toLowerCase()}`} onClick={() => setOpen(open === row.id ? null : row.id)}>{row.value === null ? "Add" : "Change"}</button>;
  };

  return (
    <section className={bare ? `${styles.bare}` : `cp-card cp-card--bracket ${styles.card}`} aria-label="Your details" data-testid="season-details">
      {!bare && (
        <div className={styles.head}>
          <h2 className={styles.title}>Your details</h2>
        </div>
      )}
      {races && (model.races.length > 0 || editable) && (
        <div className={styles.group}>
          <h3>Races and goals</h3>
          <ul className={styles.facts}>
            {model.races.map((race) => (
              <Fragment key={race.id}>
                <li data-testid={`race-${race.id}`}>
                  <b>{race.name}</b>
                  <small>{race.dateLabel} · {race.goal ? "Goal" : `Priority ${race.priority}`}</small>
                  {race.course !== null && <small>{race.course}</small>}
                  {editable && race.goal && open !== `goal-${race.id}` && <button type="button" className={`cp-btn ghost ${styles.inline}`} disabled={sending !== null} onClick={() => setOpen(`goal-${race.id}`)}>Set race day</button>}
                  {editable && <button type="button" className={styles.rowAction} disabled={sending !== null} aria-label={`Remove ${race.name}`} onClick={() => send(race.id, [{ kind: "remove-event", date: race.date }])}>Remove</button>}
                </li>
                {editable && open === `goal-${race.id}` && <li className={styles.formItem}><GoalRaceForm goal={race} submit={submit!} onCancel={close} /></li>}
              </Fragment>
            ))}
          </ul>
          {editable && (open === "add-race" ? <RaceForm submit={submit!} onCancel={close} /> : <button type="button" className={styles.add} onClick={() => setOpen("add-race")}>Add a race</button>)}
        </div>
      )}
      {model.details.map((group) => (
        <div key={group.title} className={styles.group}>
          <h3>{group.title}</h3>
          <ul className={styles.facts}>
            {group.rows.map((row) => (
              <Fragment key={row.id}>
                <li data-testid={`detail-${row.id}`}>
                  <small>{row.label}</small>
                  {row.value === null ? <b className={styles.unknown}>Not told</b> : <b>{row.value}</b>}
                  {row.basis && <small className={styles.basis}>{row.basis}</small>}
                  {action(row)}
                </li>
                {formFor(row) && <li className={styles.formItem}>{formFor(row)}</li>}
              </Fragment>
            ))}
          </ul>
          {editable && group.rows.some((row) => row.id === "weekly") && (open === "add-away" ? <AwayForm submit={submit!} onCancel={close} /> : <button type="button" className={styles.add} onClick={() => setOpen("add-away")}>Add days away</button>)}
        </div>
      ))}
    </section>
  );
}
