import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { limitSnapshot, type LimitRequest, type LimitSnapshot } from "@/lib/coach/head-coach-limits";
import { Availability } from "../../../../../coach/src/App";
import type { Live } from "../../../../../coach/src/live";
import { absenceText, duration, fullDate, limitText, sportName } from "../../../../../coach/src/record";
import { days, type Journal } from "../../../../../coach/src/training";
import { WorkoutPlanners } from "./coach-record";
import { mayDiscard, trackEdits } from "./unsaved";
import styles from "./profile.module.css";

const modalities = limitSnapshot.shape.limits.element.shape.modality.options;
const labels = { weeklyLimit: "Weekly limit", allowsDoubles: "Two workouts a day", absences: "Unavailable dates",
  limits: "Session limits", reserved: "Reserved time", external: "Training planned elsewhere", workouts: "Independent workout" };
type Action = keyof typeof labels;
type Edit = { snapshot: LimitSnapshot; action: Action; index?: number | undefined };

// These lists have no stable row IDs. Reuse an index only if the complete
// ordered list is unchanged, including insertions and removals around it.
export function sameLimitSource(edit: Edit, latest: LimitSnapshot) {
  const { snapshot, action } = edit;
  return snapshot.asOf === latest.asOf && JSON.stringify(snapshot[action]) === JSON.stringify(latest[action]);
}

class ScheduleChanged extends Error {}

export async function requestLimits(body?: LimitRequest) {
  const response = await fetch("/api/head-coach/limits", {
    cache: "no-store", headers: { "X-Head-Coach": "3", ...(body && { "content-type": "application/json" }) },
    ...(body && { method: "POST", body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (body && response.status === 409) throw new ScheduleChanged();
  if (!response.ok) throw Error(data.error || "Couldn’t load availability.");
  const parsed = limitSnapshot.safeParse(data);
  if (!parsed.success) throw Error(body ? "Reload availability to check whether the change was saved." : "Couldn’t read availability.");
  return parsed.data;
}

function workoutName(snapshot: LimitSnapshot, index: number) {
  const workout = snapshot.workouts?.[index];
  if (!workout) return labels.workouts;
  const twins = snapshot.workouts!.filter(w => w.date === workout.date && w.sport === workout.sport);
  const slot = workout.slot === "am" ? "Morning" : workout.slot === "pm" ? "Evening" : undefined;
  const number = twins.length > 1 && (!slot || twins.some(w => w.key !== workout.key && w.slot === workout.slot))
    ? `Workout ${twins.findIndex(w => w.key === workout.key) + 1}` : undefined;
  return [sportName(workout.sport), fullDate(workout.date), slot, number].filter(Boolean).join(" · ");
}

export function WorkoutTimes({ snapshot, edit }: { snapshot: LimitSnapshot; edit: (index: number) => void }) {
  const workouts = snapshot.workouts ?? [];
  const row = (index: number) => {
    const workout = workouts[index]!;
    const name = workoutName(snapshot, index);
    return <div key={workout.key} className={styles.sectionHeading}>
      <div><small>{name} · {workout.minutes === null ? "Time not set" : duration(workout.minutes, workout.timeBasis === "estimated")}</small></div>
      <button aria-label={`Edit ${name}`} onClick={() => edit(index)}>Edit</button>
    </div>;
  };
  const needsTime = workouts.flatMap((w, i) => w.minutes === null ? [i] : []);
  const stated = workouts.flatMap((w, i) => w.minutes !== null && w.timeBasis === "stated" ? [i] : []);
  const estimated = workouts.flatMap((w, i) => w.minutes !== null && w.timeBasis !== "stated" ? [i] : []);
  return <>{needsTime.map(row)}{stated.map(row)}
    {!!estimated.length && <details><summary>Estimated workouts ({estimated.length})</summary>{estimated.map(row)}</details>}
  </>;
}

export function LimitForm({ edit, cancel, save, stale }: { edit: Edit; cancel: () => void; save: (change: LimitRequest["change"]) => void; stale: boolean }) {
  const { snapshot, action, index } = edit;
  const limit = action === "limits" && index !== undefined ? snapshot.limits[index] : undefined;
  const booking = action === "reserved" && index !== undefined ? snapshot.reserved[index] : undefined;
  const absence = action === "absences" && index !== undefined ? snapshot.absences[index] : undefined;
  const external = action === "external" && index !== undefined ? snapshot.external?.[index] : undefined;
  const workout = action === "workouts" && index !== undefined ? snapshot.workouts?.[index] : undefined;
  const [selected, select] = useState<Journal["available"]>(limit?.days ?? [...days]);
  const [from, setFrom] = useState((absence ?? limit)?.from ?? "");
  const [error, setError] = useState("");
  const minutes = snapshot.weeklyLimit;
  const removable = action === "absences" || action === "limits" || action === "reserved";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const get = (name: string) => String(fields.get(name) ?? "").trim();
    const modality = modalities.find(m => m === get("sport"));
    const until = get("until");
    if (action === "weeklyLimit") {
      const value = Number(get("hours")) * 60 + Number(get("minutes"));
      if (!value) return setError("Enter a weekly limit greater than zero.");
      save({ action, value });
    } else if (action === "workouts") {
      if (!workout) return setError("Reload availability to check this workout.");
      save({ action: "bookingTime", key: workout.key, value: Number(get("minutes")) });
    } else if (action === "external") {
      if (!external) return setError("Reload availability to check this sport.");
      save({ action, modality: external.modality, value: Number(get("minutes")) });
    } else if (action === "allowsDoubles") {
      save({ action, value: get("answer") ? get("answer") === "yes" : null });
    } else if (action === "absences") {
      save({ action, index, value: { ...(modality && { modality }), from, until: until || from } });
    } else if (!modality) {
      setError("Choose a sport.");
    } else if (action === "reserved") {
      save({ action, index, value: { modality, minutesPerWeek: Number(get("minutes")), what: get("what") || null } });
    } else {
      if (!selected.length) return setError("Choose a day for this limit.");
      save({ action, index, value: { modality, maxMinutes: Number(get("minutes")),
        ...(selected.length !== days.length && { days: days.filter(day => selected.includes(day)) }),
        ...(from && { from }), ...(until && { until }) } });
    }
  }
  return <form ref={trackEdits} onSubmit={submit} className={styles.limitForm} onKeyDown={e => {
    if (e.key === "Escape") { e.preventDefault(); cancel(); }
  }}>
    <div className={styles.sectionHeading}><h3>{labels[action]}</h3><button type="button" onClick={cancel}>Cancel</button></div>
    <fieldset className={styles.fields}>
      {action === "weeklyLimit" ? <>
        <label>Hours<input name="hours" type="number" inputMode="numeric" min="0" step="1" defaultValue={minutes ? Math.floor(minutes / 60) : ""} /></label>
        <label>Minutes<input name="minutes" type="number" inputMode="numeric" min="0" max="59" step="1" defaultValue={minutes ? minutes % 60 : ""} /></label>
      </> : workout ? <label className={styles.wide}>{workoutName(snapshot, index!)} · Minutes
        <input type="number" name="minutes" inputMode="numeric" min="1" max="1440" step="1" required defaultValue={workout.minutes ?? ""} />
      </label> : external ? <label className={styles.wide}>{sportName(external.modality)} · Minutes per week
        <input type="number" name="minutes" inputMode="numeric" min="1" step="1" required defaultValue={external.minutesPerWeek ?? ""} />
      </label> : action === "allowsDoubles" ? <label className={styles.wide}>Allow two workouts on the same day?
        <select name="answer" defaultValue={snapshot.allowsDoubles === null ? "" : snapshot.allowsDoubles ? "yes" : "no"}>
          <option value="">Not set</option><option value="yes">Yes</option><option value="no">No</option>
        </select>
      </label> : <>
        <label>Sport<select name="sport" required={action !== "absences"} defaultValue={(limit ?? booking ?? absence)?.modality ?? ""}>
          <option value="">{action === "absences" ? "All training" : "Choose a sport"}</option>
          {modalities.map(s => <option key={s} value={s}>{sportName(s)}</option>)}
        </select></label>
        {action !== "absences" && <label>{action === "reserved" ? "Minutes per week" : "Minutes per workout"}
          <input type="number" name="minutes" inputMode="numeric" min="1" required defaultValue={booking?.minutesPerWeek ?? limit?.maxMinutes} /></label>}
        {action === "reserved" ? <label className={styles.wide}>Activity (optional)
          <input name="what" defaultValue={booking?.what ?? ""} /></label> : <>
          {action === "limits" && <div className={styles.wide}><Availability available={selected} change={select} /></div>}
          <label>From{action === "limits" && " (optional)"}<input type="date" name="from" value={from}
            required={action === "absences"} onChange={e => setFrom(e.target.value)} /></label>
          <label>Through (optional)<input type="date" name="until" min={from} defaultValue={(absence ?? limit)?.until} /></label>
        </>}
      </>}
    </fieldset>
    {error && <p role="alert">{error}</p>}
    <div className={styles.actions}>
      <button className="cp-btn primary" disabled={stale}>Save changes</button>
      {removable && index !== undefined && <button type="button" disabled={stale} className={styles.remove} onClick={() => {
        if (confirm("Remove this entry?") && (action === "absences" || action === "limits" || action === "reserved"))
          save({ action, index, value: null });
      }}>Remove</button>}
      {action === "weeklyLimit" && minutes !== null && <button type="button" disabled={stale} className={styles.remove} onClick={() => {
        if (confirm("Remove the weekly limit?")) save({ action, value: null });
      }}>Remove limit</button>}
      {external && external.minutesPerWeek !== null && <button type="button" disabled={stale} className={styles.remove} onClick={() => {
        if (confirm("Clear the weekly time?")) save({ action: "external", modality: external.modality, value: null });
      }}>Clear time</button>}
      {workout?.timeBasis === "stated" && <button type="button" disabled={stale} className={styles.remove} onClick={() =>
        save({ action: "bookingTime", key: workout.key, value: null })}>Clear time</button>}
    </div>
  </form>;
}

export function Limits({ record, refresh, setBusy, children, editPlanner, setSaved }: {
  record: Live; refresh: () => Promise<Live | undefined>; setBusy: (busy: boolean) => void; children: ReactNode;
  editPlanner: () => void; setSaved: (value: boolean) => void;
}) {
  const [snapshot, setSnapshot] = useState<LimitSnapshot>();
  const [edit, setEdit] = useState<Edit>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const [stale, setStale] = useState(false);
  const [sourceChanged, setSourceChanged] = useState(false);
  const [restored, setRestored] = useState(false);
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    let active = true;
    requestLimits().then(value => { if (active) setSnapshot(value); }).catch(() => {
      if (active) setError("Couldn’t load availability.");
    });
    return () => { active = false; };
  }, [record.version, record.revision, attempt]);
  async function save(change: LimitRequest["change"]) {
    if (!edit || stale) return;
    setRestored(false);
    if (snapshot?.version !== edit.snapshot.version || record.reviewing || record.sync) {
      setStale(true);
      setError("Your schedule changed. Reload to check your edits.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await requestLimits({ version: edit.snapshot.version, change });
      setSnapshot(result);
      setEdit(undefined);
      await refresh();
      setSaved(true);
    } catch (e) {
      setStale(true);
      setError(e instanceof ScheduleChanged ? "Your schedule changed. Reload to check your edits."
        : e instanceof TypeError || e instanceof SyntaxError ? "Couldn’t confirm the change. Reload availability before trying again."
        : e instanceof Error ? e.message : "Couldn’t save availability.");
    } finally { setBusy(false); }
  }
  function open(next: Edit) {
    setSaved(false);
    setRestored(false);
    setStale(false);
    setEdit(next);
    setError("");
    window.scrollTo(0, 0);
  }
  function cancel() {
    if (!mayDiscard(root.current)) return;
    setEdit(undefined);
    setRestored(false);
    setStale(false);
    setSourceChanged(false);
    setError("");
    if (sourceChanged) {
      window.scrollTo(0, 0);
      return;
    }
    setSnapshot(undefined);
    retry(n => n + 1);
  }
  async function reload() {
    if (!edit) return cancel();
    setBusy(true);
    try {
      const latest = await requestLimits();
      setSnapshot(latest);
      if (!sameLimitSource(edit, latest)) {
        setSourceChanged(true);
        setError("Your schedule changed. Return to the schedule and choose the entry to edit.");
        setStale(true);
        return;
      }
      setEdit({ ...edit, snapshot: latest });
      setError("");
      setRestored(true);
      setStale(false);
    } catch {
      setError("Couldn’t reload your schedule. Try again.");
    } finally { setBusy(false); }
  }
  const row = (action: Action, value?: string, index?: number) => snapshot &&
    <div key={index ?? action} className={styles.sectionHeading}>
      <div>{index === undefined && <strong>{labels[action]}</strong>}{value && <small>{value}</small>}</div>
      <button aria-label={`${value ? "Edit" : "Add"} ${labels[action]}${index === undefined ? "" : ` ${index + 1}`}`}
        onClick={() => open({ action, index, snapshot })}>{value ? "Edit" : "Add"}</button>
    </div>;
  return <>
    {!edit && children}
    <section ref={root} className={styles.record}>
    {restored && edit && <p role="status">Check your edits, then save.</p>}
    {edit ? <LimitForm edit={edit} save={save} cancel={cancel} stale={stale} /> : snapshot ? <>
      {row("weeklyLimit", snapshot.weeklyLimit ? duration(snapshot.weeklyLimit) : "Not set")}
      {row("allowsDoubles", snapshot.allowsDoubles === null ? "Not set" : snapshot.allowsDoubles ? "Yes" : "No")}
      {row("limits")}{snapshot.limits.map((l, i) => !l.from && !l.until && row("limits", limitText(l), i))}
      <h2>Exceptions</h2>
      {row("absences")}{snapshot.absences.map((a, i) => row("absences", absenceText(a), i))}
      {snapshot.limits.map((l, i) => (l.from || l.until) && row("limits", limitText(l), i))}
      <h2>Commitments</h2>
      {row("reserved")}{snapshot.reserved.map((r, i) => row("reserved", [sportName(r.modality), r.what, `${duration(r.minutesPerWeek)} a week`].filter(Boolean).join(" · "), i))}
      <WorkoutTimes snapshot={snapshot} edit={index => open({ action: "workouts", index, snapshot })} />
      <WorkoutPlanners record={record} edit={editPlanner} editTime={sport => {
        const index = snapshot.external?.findIndex(entry => entry.modality === sport) ?? -1;
        if (index < 0) return setError("Your schedule changed. Reload to check your workouts.");
        open({ action: "external", index, snapshot });
      }} />
    </> : !error && <p role="status">Loading availability…</p>}
    {error && <p role="alert" tabIndex={-1} ref={el => { el?.focus(); }}>{error} {sourceChanged ?
      <button onClick={cancel}>Back to schedule</button> : <button onClick={reload}>Reload availability</button>}</p>}
  </section></>;
}
