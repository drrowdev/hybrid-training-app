import { useState } from "react";
import Link from "next/link";
import { EVENT_KINDS, EVENT_NAME_MAX, kindOf, TRI_DISTANCES, TRI_LABEL, TRI_RANGE, type EventKind } from "@/lib/coach/events";
import type { GoalFields, GoalRequest, GoalRow } from "@/lib/coach/head-coach-goals";
import { goalDistance, priorityLabels } from "../../../../../coach/src/record";
import { mayDiscard, trackEdits } from "./unsaved";
import styles from "./profile.module.css";

export type EditableGoal = Extract<GoalRow, { source: "coach" }>;
export type GoalChange = GoalRequest["change"];
const sports: Record<EventKind, string> = {
  general: "General", hyrox: "HYROX", ride: "Ride", run: "Run", swim: "Swim", triathlon: "Triathlon",
};
const types = { event: "Event", block: "Training block", target: "Target" };
const legs = { swimM: "Swim (m)", bikeKm: "Ride (km)", runKm: "Run (km)" };

// Diff against the editable source, never the rendered title or a planning default.
export function goalChange(fields: GoalFields, original?: EditableGoal): GoalChange | undefined {
  if (!original) return { action: "create", fields };
  const changed = Object.keys({ ...original.fields, ...fields }).flatMap(key => {
    const field = key as keyof GoalFields;
    return original.fields[field] === fields[field] ? [] : [[field, fields[field] ?? null]];
  });
  // A legacy goal may have only its name to identify the sport.
  if (fields.name !== original.fields.name && fields.kind === original.fields.kind &&
      kindOf({ name: original.fields.name }) === fields.kind && kindOf({ name: fields.name }) !== fields.kind)
    changed.push(["kind", fields.kind]);
  return changed.length ? { action: "edit", id: original.id, patch: Object.fromEntries(changed) } : undefined;
}

export function GoalEditor({ row, suggestion, today, save, busy, stale = false, query, instruction }: {
  row?: EditableGoal; today: string; save: (value: GoalChange) => void; busy: boolean; stale?: boolean;
  suggestion?: GoalFields;
  query: string; instruction: () => void;
}) {
  const base = row?.fields ?? suggestion;
  const [type, setType] = useState(base?.type ?? "event");
  const [kind, setKind] = useState(base?.kind);
  const [strength, setStrength] = useState(false);
  const [course, setCourse] = useState(base?.triDistance);
  const [priority, setPriority] = useState(base?.priority);
  const [inputs, setInputs] = useState<Partial<Record<keyof GoalFields, string>>>({});
  const [distances, setDistances] = useState<Partial<Record<EventKind, string>>>({});
  const event = type === "event";
  const tri = kind === "triathlon";
  const distance = kind === "swim" || kind === "ride" || kind === "run" || (!!base?.distanceKm && base.kind === kind);
  const swim = kind === "swim";
  const originalDistance = kind === base?.kind ? base?.distanceKm : undefined;
  const distanceText = kind && distances[kind] !== undefined ? distances[kind] : originalDistance === undefined ? ""
    : String(swim ? Number((originalDistance * 1000).toPrecision(12)) : originalDistance);

  const distanceKm = !kind || !distance || !distanceText ? undefined : distances[kind] === undefined ? originalDistance
    : Number(distanceText) / (swim ? 1000 : 1);
  const checkTarget = !!base?.target && (inputs.target ?? base.target).trim() === base.target.trim() && base.distanceKm !== distanceKm;
  const [confirmed, setConfirmed] = useState(false);
  const reviewed = !checkTarget || confirmed;
  function read() {
    const value = (name: keyof GoalFields) => inputs[name] ?? String(base?.[name] ?? "");
    const number = (name: keyof GoalFields) => value(name) ? Number(value(name)) : undefined;
    const target = value("target");
    const name = value("name");
    if (!kind || strength) return;
    return goalChange({
      type, kind, name: name === base?.name ? name : name.trim(), date: value("date"),
      from: event ? undefined : value("from") || undefined,
      priority: !event && priority === "C" ? undefined : priority,
      target: target === base?.target ? target : target.trim() || undefined,
      distanceKm,
      expectedHours: event || base?.expectedHours ? number("expectedHours") : undefined,
      triDistance: tri ? course : undefined,
      swimM: tri ? number("swimM") : undefined, bikeKm: tri ? number("bikeKm") : undefined,
      runKm: tri ? number("runKm") : undefined,
    }, row);
  }

  const change = read();
  return <form ref={trackEdits} onChange={e => {
    setConfirmed(false);
    const field = e.target;
    if ((field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && field.name)
      setInputs({ ...inputs, [field.name]: field.value });
  }} onSubmit={e => {
    e.preventDefault();
    if (change && reviewed && !busy && !stale) save(change);
  }}>
    <fieldset disabled={busy} className={styles.fields}>
      <label>Sport<select name="sport" required value={strength ? "strength" : kind ?? ""} onChange={e => {
        setStrength(e.target.value === "strength");
        setKind(EVENT_KINDS.find(k => k === e.target.value));
      }}>
        <option value="">Choose a sport</option>
        {!row && <option value="strength">Strength</option>}
        {EVENT_KINDS.map(k => <option key={k} value={k}>{sports[k]}</option>)}
      </select></label>
      {strength && <div className={`${styles.wide} ${styles.links}`}>
        <Link href={`/app/settings/events${query}&add=strength`} prefetch={false} onClick={e => {
          if (!mayDiscard(e.currentTarget.closest("section"), "sport")) e.preventDefault();
        }}>Add a strength event</Link>
        <button type="button" disabled={stale} onClick={instruction}>Add a strength preference</button>
      </div>}
      <label hidden={strength}>Goal type<select value={type} onChange={e => setType(e.target.value as GoalFields["type"])}>
        {Object.entries(types).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
      </select></label>
      <fieldset className={`${styles.wide} ${styles.fields}`} hidden={strength} disabled={strength}>
      <label className={styles.wide}>Name<input name="name" defaultValue={base?.name} required={base?.name !== ""} maxLength={EVENT_NAME_MAX} /></label>
      <label hidden={event}>Start date (optional)<input type="date" name="from" defaultValue={base?.from}
        min={base?.from && base.from < today ? undefined : today} disabled={event} /></label>
      <label>{event ? "Event date" : type === "block" ? "Block ends" : "Target date"}
        <input name="date" type="date" required defaultValue={base?.date} min={base && base.date < today ? undefined : today} />
      </label>
      <label>Priority<select value={!event && priority === "C" ? "" : priority ?? ""}
        onChange={e => setPriority((["A", "B", "C"] as const).find(p => p === e.target.value))}>
        <option value="">Not set</option><option value="A">{priorityLabels.A}</option><option value="B">{priorityLabels.B}</option>
        {event && <option value="C">{priorityLabels.C}</option>}
      </select></label>
      {distance && kind && <label>Distance ({swim ? "m" : "km"}, optional)<input type="number" min={swim ? 1 : 0.001} step="any" inputMode="decimal"
        value={distanceText} onChange={e => setDistances({ ...distances, [kind]: e.target.value })} /></label>}
      <label hidden={!tri}>Course<select required={row?.fields.kind !== "triathlon" || !!row.fields.triDistance} disabled={!tri} value={course ?? ""} onChange={e => setCourse(TRI_DISTANCES.find(d => d === e.target.value))}>
        <option value="">Choose a course</option>
        {TRI_DISTANCES.map(d => <option key={d} value={d}>{TRI_LABEL[d]}</option>)}
      </select></label>
      {(Object.keys(legs) as (keyof typeof legs)[]).map(key =>
        <label key={key} hidden={!tri}>{legs[key]}{course !== "custom" && " (optional)"}
          <input name={key} type="number" inputMode="decimal" step="any" disabled={!tri} required={course === "custom"}
            {...TRI_RANGE[key]} defaultValue={base?.[key]} />
        </label>)}
      <label hidden={!event && !base?.expectedHours}>Expected time (hours, optional)<input name="expectedHours" type="number"
        disabled={!event && !base?.expectedHours} step="any" min="0" inputMode="decimal" defaultValue={base?.expectedHours} /></label>
      <label className={styles.wide}>Performance target (optional)<textarea rows={2} name="target" defaultValue={base?.target} /></label>
      {checkTarget && <div className={`${styles.wide} ${styles.notice}`}>
        <p role="status">{distanceKm && kind ? `Distance changed to ${goalDistance(distanceKm, kind)}.` : "Distance removed."} Check the performance target above.</p>
        <button type="button" aria-pressed={confirmed} onClick={() => setConfirmed(!confirmed)}>{confirmed ? "Keeping this target" : "Keep this target"}</button>
      </div>}
      </fieldset>
    </fieldset>
    <div className={styles.actions} hidden={strength}>
      <button className="cp-btn primary" disabled={busy || stale || !change || !reviewed}>{row ? "Save changes" : "Add goal"}</button>
      {row && <button className={styles.remove} disabled={busy || stale} type="button" onClick={() => save({ action: "remove", id: row.id })}>Remove goal</button>}
    </div>
  </form>;
}
