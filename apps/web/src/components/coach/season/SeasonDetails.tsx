"use client";

import { Fragment, useState, type ReactElement } from "react";
import type { DetailAdd, SeasonDetailRow, SeasonPageModel } from "@/lib/coach/season-view";
import { AwayForm, ClassForm, CommitmentForm, GoalRaceForm, HoursForm, InjuryForm, LimitForm, NoteForm, PoolForm, RaceForm, RunsForm, StanceForm, SwimFactsForm, YouForm, type Submit } from "./SeasonForms";
import styles from "./season.module.css";

/** What the coach works from: the races, and what the athlete told it or their plans and record show, each with what it rests on. What was never told says so. Where `submit` is given, the athlete can change what a form can set exactly, and a form is put away once its change is saved. */
export function SeasonDetails({ model, submit, races = true, bare = false }: { model: SeasonPageModel; submit?: Submit; /** Whether the races are listed with the rest. */ races?: boolean; /** Drawn without a card of its own, for a place that already has one. */ bare?: boolean }): ReactElement {
  const editable = model.enabled && submit !== undefined;
  // The form that is open, by what it changes, and what has been sent from a button that needs no form.
  const [open, setOpen] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const close = () => setOpen(null);
  // A form is put away once what it made is saved; one that was not saved stays open to be corrected.
  const save: Submit = async (tells) => {
    const sent = await submit!(tells);
    if (sent) setOpen(null);
    return sent;
  };
  const send = async (id: string, tells: Parameters<Submit>[0]) => {
    setSending(id);
    await save(tells);
    setSending(null);
  };

  const formFor = (row: SeasonDetailRow): ReactElement | null => {
    const edit = row.edit;
    if (!edit || open !== row.id) return null;
    const props = { submit: save, onCancel: close };
    switch (edit.kind) {
      case "pool": return <PoolForm current={edit.lengthM} {...props} />;
      case "swim": return <SwimFactsForm current={edit} {...props} />;
      case "weekly": return <HoursForm current={edit.hours} {...props} />;
      case "away": return <AwayForm current={edit} {...props} />;
      case "limit": return <LimitForm current={edit} {...props} />;
      case "injury": return <InjuryForm current={edit} {...props} />;
      case "runs": return <RunsForm current={edit} {...props} />;
      case "commitment": return <CommitmentForm current={edit} {...props} />;
      case "class": return <ClassForm current={edit} sports={edit.sports} {...props} />;
      case "stance": return <StanceForm current={edit} {...props} />;
      case "you": return <YouForm current={edit} {...props} />;
    }
  };

  const addFormFor = (add: DetailAdd): ReactElement => {
    const props = { submit: save, onCancel: close };
    switch (add.kind) {
      case "away": return <AwayForm {...props} />;
      case "limit": return <LimitForm {...props} />;
      case "runs": return <RunsForm {...props} />;
      case "commitment": return <CommitmentForm {...props} />;
      case "class": return <ClassForm sports={add.sports} {...props} />;
      case "stance": return <StanceForm modalities={add.modalities} {...props} />;
      case "note": return <NoteForm {...props} />;
    }
  };

  const action = (row: SeasonDetailRow): ReactElement | null => {
    if (!editable || (!row.edit && !row.remove)) return null;
    const what = `${row.label.toLowerCase()}${row.value ? `: ${row.value}` : ""}`;
    const change = row.edit && (
      <button type="button" className={styles.rowAction} aria-expanded={open === row.id} aria-label={`${row.value === null ? "Add" : "Change"} ${row.remove ? what : row.label.toLowerCase()}`} onClick={() => setOpen(open === row.id ? null : row.id)}>{row.value === null ? "Add" : "Change"}</button>
    );
    const remove = row.remove && (
      <button type="button" className={styles.rowAction} disabled={sending !== null} aria-label={`${row.remove.label} ${what}`} onClick={() => send(row.id, row.remove!.tells)}>{row.remove.label}</button>
    );
    return change && remove ? <div className={styles.rowActions}>{change}{remove}</div> : <>{change}{remove}</>;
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
                  <small>{race.blockEnded ? "Ongoing goal" : race.horizon ? `Fitness block through ${race.dateLabel}` : `${race.dateLabel} · ${race.goal ? "Goal" : `Priority ${race.priority}`}`}</small>
                  {race.course !== null && <small>{race.course}</small>}
                  {editable && race.goal && open !== `goal-${race.id}` && <button type="button" className={`cp-btn ghost ${styles.inline}`} disabled={sending !== null} onClick={() => setOpen(`goal-${race.id}`)}>Set race day</button>}
                  {editable && <button type="button" className={styles.rowAction} disabled={sending !== null} aria-label={`Remove ${race.name}`} onClick={() => send(race.id, [{ kind: "remove-event", date: race.date }])}>Remove</button>}
                </li>
                {editable && open === `goal-${race.id}` && <li className={styles.formItem}><GoalRaceForm goal={race} submit={save} onCancel={close} /></li>}
              </Fragment>
            ))}
          </ul>
          {editable && (open === "add-race" ? <RaceForm submit={save} onCancel={close} /> : <button type="button" className={styles.add} onClick={() => setOpen("add-race")}>Add a race</button>)}
        </div>
      )}
      {model.details.filter((group) => group.rows.length > 0 || (editable && (group.adds?.length ?? 0) > 0)).map((group) => (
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
          {editable && group.adds?.map((add) => (open === add.id ? <Fragment key={add.id}>{addFormFor(add.form)}</Fragment> : <button key={add.id} type="button" className={styles.add} onClick={() => setOpen(add.id)}>{add.label}</button>))}
        </div>
      ))}
    </section>
  );
}
