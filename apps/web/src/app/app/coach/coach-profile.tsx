import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { goalSnapshot, type GoalRequest, type GoalRow, type GoalSnapshot } from "@/lib/coach/head-coach-goals";
import { Availability } from "../../../../../coach/src/App";
import { byGoalDate, goalDates, goalDetails, sportName } from "../../../../../coach/src/record";
import { days } from "../../../../../coach/src/training";
import type { Command, Live } from "../../../../../coach/src/live";
import { GoalEditor, type EditableGoal, type GoalChange } from "./goal-editor";
import { CoachRecord, SportDays, type PreferenceEdit } from "./coach-record";
import styles from "./profile.module.css";

type Preferences = Extract<Command, { kind: "preferences" }>;
type Edit = { kind: "goals"; row?: EditableGoal; snapshot: GoalSnapshot }
  | ({ kind: "preferences"; record: Live } & PreferenceEdit);

async function goals(request?: GoalRequest) {
  const response = await fetch("/api/head-coach/goals", {
    cache: "no-store",
    ...(request && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request) }),
  });
  const data = await response.json();
  if (!response.ok) return { error: data.error || "Couldn’t load your goals.", stale: response.status === 409 || response.status >= 500 };
  return { snapshot: goalSnapshot.parse(data) };
}

function Goal({ row, edit }: { row: GoalRow; edit: (row: EditableGoal) => void }) {
  const { goal, source } = row;
  const fields = source === "coach" ? row.fields : null;
  const course = goal.course;
  return <li className={styles.goal}>
    <div>
      <strong>{fields?.name || goal.title}</strong>
      <div>{goal.sport !== "general" && `${sportName(goal.sport)} · `}{goalDates(goal)}</div>
      {fields && <div>{[fields.distanceKm && `${fields.distanceKm} km`, fields.target].filter(Boolean).join(" · ")}</div>}
      {goalDetails(goal).map(line => <div key={line}>{line}</div>)}
      {course && <div>{course.distance} · {course.swimMetres} m swim, {course.rideKm} km ride, {course.runKm} km run ({course.from})</div>}
      {source === "both" && <div>Saved in Coach and Events · Read only here</div>}
      {source === "note" && <div>From a note · Read only</div>}
      {source === "ambiguous" && <div>Multiple matches · Read only</div>}
    </div>
    {source === "coach" ? <button aria-label={`Edit ${fields?.name || goal.title}`} onClick={() => edit(row)}>Edit</button>
      : (source === "settings" || source === "both") && <Link href="/app/settings/events" prefetch={false}>Events</Link>}
  </li>;
}

const sameMembers = (a: string[], b: string[]) => a.every(v => b.includes(v)) && b.every(v => a.includes(v));

function PreferencesEditor({ edit, save, busy }: {
  edit: Extract<Edit, { kind: "preferences" }>; save: (command: Preferences) => void; busy: boolean;
}) {
  const { state, athlete } = edit.record;
  const regular = state.regularDays ?? state.available;
  const [available, setAvailable] = useState(regular);
  const [delegated, setDelegated] = useState(state.delegated);
  const index = edit.section === "instruction" ? edit.index : undefined;
  const original = index === undefined ? "" : state.reminders[index]!;
  const [text, setText] = useState(original);
  const value = text.trim();
  const changed = edit.section === "instruction" ? !!value && value !== original
    : !sameMembers(available, regular) || !sameMembers(delegated, state.delegated);
  function submit(reminders: string[]) {
    save({ kind: "preferences", available: sameMembers(available, regular) ? regular : days.filter(d => available.includes(d)),
      reminders, delegated: delegated.filter(sport => athlete.external.some(p => p.sport === sport)) });
  }
  return <form onSubmit={e => {
    e.preventDefault();
    if (!changed || !available.length) return;
    submit(edit.section === "schedule" ? state.reminders : index === undefined
      ? [...state.reminders, value] : state.reminders.with(index, value));
  }}>
    {edit.section === "schedule" ? <>
      <h3>Usual training days</h3>
      <Availability available={available} change={setAvailable} disabled={busy} />
      {!available.length && <p role="alert">Choose at least one training day.</p>}
      {athlete.external.map(program => {
        const { sport } = program;
        const coach = delegated.includes(sport);
        return <fieldset key={sport} disabled={busy} className={styles.planner}>
          <legend>{sportName(sport)} workouts</legend>
          <div>
            <label><input type="radio" name={sport} checked={coach}
              onChange={() => setDelegated([...delegated, sport])} />Planned by Coach</label>
            <label><input type="radio" name={sport} checked={!coach}
              onChange={() => setDelegated(delegated.filter(s => s !== sport))} />Planned elsewhere</label>
          </div>
          <SportDays program={program} coach={coach} />
        </fieldset>;
      })}
    </> : <>
      <label>Instruction<textarea rows={4} value={text} disabled={busy} onChange={e => setText(e.target.value)} /></label>
    </>}
    <button className="cp-btn primary" disabled={busy || !changed || !available.length}>Save changes</button>
    {index !== undefined && <button className={styles.remove} type="button" disabled={busy || !available.length}
      onClick={() => submit(state.reminders.filter((_, i) => i !== index))}>Forget instruction</button>}
  </form>;
}

export function CoachProfile({ record, commit, refresh, close }: {
  record: Live; commit: (command: Preferences) => Promise<Live>; refresh: () => Promise<void>; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [edit, setEdit] = useState<Edit>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [snapshot, setSnapshot] = useState<GoalSnapshot>();
  const [stale, setStale] = useState(false);
  const [attempt, reload] = useState(0);
  const [loadError, setLoadError] = useState("");
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    let current = true;
    goals().then(result => {
      if (!current) return;
      setLoadError(result.error ?? "");
      setSnapshot(result.snapshot);
    }).catch(() => {
      if (!current) return;
      setSnapshot(undefined);
      setLoadError("Couldn’t load your goals.");
    });
    return () => { current = false; };
  }, [attempt, record.version, record.revision]);
  useLayoutEffect(() => {
    if (edit) {
      dialog.current!.scrollTop = 0;
      heading.current?.focus();
    } else if (opener.current) {
      if (opener.current.isConnected) opener.current.focus();
      else heading.current?.focus();
      opener.current = null;
    }
  }, [edit]);
  function open(next: Edit) {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setEdit(next);
  }
  async function back() {
    if (busy) return;
    if (!edit) return close();
    if (stale) {
      setBusy(true);
      setSnapshot(undefined);
      await refresh();
      reload(n => n + 1);
      setBusy(false);
      setStale(false);
    }
    setEdit(undefined);
    setError("");
  }
  async function saveGoal(change: GoalChange) {
    if (busy || edit?.kind !== "goals") return;
    const { version, pending } = edit.snapshot;
    if (change.action === "remove") {
      if (!confirm(`Remove “${edit.row?.fields.name}”${pending ? " and discard the proposed plan" : ""}?`)) return;
    } else if (pending && !confirm("Save this goal and discard the proposed plan?")) return;
    setBusy(true);
    setError("");
    try {
      const result = await goals({ version, change, ...(pending && { discardPending: true }) });
      if (!result.snapshot) {
        setError(result.error);
        setStale(result.stale);
        return;
      }
      setSnapshot(result.snapshot);
      await refresh();
      setEdit(undefined);
    } catch {
      setError("Couldn’t confirm the change. Check your goals before trying again.");
      setStale(true);
    } finally { setBusy(false); }
  }
  async function savePreferences(value: Preferences) {
    if (busy || edit?.kind !== "preferences") return;
    if (edit.record.version !== record.version || edit.record.revision !== record.revision) {
      setError("Your record changed. Cancel and reopen the editor.");
      setStale(true);
      return;
    }
    const forget = value.reminders.length < record.state.reminders.length;
    if (forget ? !confirm(record.state.pending ? "Forget this instruction and discard the proposed plan?" : "Forget this instruction?")
      : record.state.pending && !confirm("Save changes and discard the proposed plan?")) return;
    setBusy(true);
    setError("");
    try {
      await commit(value);
      setEdit(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t save changes.");
    } finally { setBusy(false); }
  }
  const title = !edit ? "Goals & profile" : edit.kind === "goals" ? edit.row ? "Edit goal" : "Add goal"
    : edit.section === "instruction" ? edit.index === undefined ? "Add instruction" : "Edit instruction" : "Training preferences";
  return <dialog ref={dialog} className={styles.profile} aria-labelledby="profile-heading"
    onCancel={e => { e.preventDefault(); back(); }}>
    <div className={styles.top}>
      <h2 id="profile-heading" tabIndex={-1} ref={heading}>{title}</h2>
      <button disabled={busy} onClick={back}>{edit ? "Cancel" : "Close"}</button>
    </div>
    <div hidden={!!edit} inert={busy}>
      <div className={styles.sectionHeading}>
        <h3>Goals</h3>
        {snapshot && <button className="cp-btn primary" onClick={() => open({ kind: "goals", snapshot })}>Add goal</button>}
      </div>
      {loadError ? <><div role="alert">{loadError} <button onClick={() => reload(n => n + 1)}>Try again</button></div>
        <ul>{record.athlete.goals.toSorted(byGoalDate).map((goal, i) => <li className={styles.goal} key={i}>
          <div><strong>{goal.title}</strong>{goalDates(goal)}{goalDetails(goal).map(line => <div key={line}>{line}</div>)}</div>
        </li>)}</ul></>
        : !snapshot ? <p role="status">Loading goals…</p>
        : snapshot.goals.length ? <ul>{snapshot.goals.toSorted((a, b) => byGoalDate(a.goal, b.goal)).map((row, i) => <Goal key={row.source === "coach" ? row.id : i} row={row}
          edit={row => open({ kind: "goals", snapshot, row })} />)}</ul> : <p>No goals yet.</p>}
      <CoachRecord record={record} edit={target => open({ kind: "preferences", record, ...target })} />
    </div>
    {edit?.kind === "goals" && <GoalEditor row={edit.row} today={edit.snapshot.asOf} save={saveGoal} busy={busy || stale} />}
    {edit?.kind === "preferences" && <PreferencesEditor edit={edit} save={savePreferences} busy={busy || stale} />}
    {busy && <p role="status">{stale ? "Refreshing…" : "Saving…"}</p>}
    {error && <p role="alert" tabIndex={-1} ref={el => { el?.focus(); }}>{error}{stale && <> <button onClick={back}>Reload profile</button></>}</p>}
  </dialog>;
}
