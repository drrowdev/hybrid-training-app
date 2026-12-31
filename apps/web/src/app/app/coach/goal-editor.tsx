import { useState } from "react";
import { EVENT_KINDS, EVENT_NAME_MAX, kindOf, TRI_DISTANCES, TRI_LABEL, TRI_RANGE, type EventKind } from "@/lib/coach/events";
import type { GoalFields, GoalRequest, GoalRow } from "@/lib/coach/head-coach-goals";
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

export function GoalEditor({ row, today, save, busy }: {
  row?: EditableGoal; today: string; save: (value: GoalChange) => void; busy: boolean;
}) {
  const base = row?.fields;
  const [type, setType] = useState(base?.type ?? "event");
  const [kind, setKind] = useState(base?.kind);
  const [course, setCourse] = useState(base?.triDistance);
  const [priority, setPriority] = useState(base?.priority);
  const [inputs, setInputs] = useState<Partial<Record<keyof GoalFields, string>>>({});
  const event = type === "event";
  const tri = kind === "triathlon";

  function read() {
    const value = (name: keyof GoalFields) => inputs[name] ?? String(base?.[name] ?? "");
    const number = (name: keyof GoalFields) => value(name) ? Number(value(name)) : undefined;
    const target = value("target");
    const name = value("name");
    if (!kind) return;
    return goalChange({
      type, kind, name: name === base?.name ? name : name.trim(), date: value("date"),
      from: event ? undefined : value("from") || undefined,
      priority: !event && priority === "C" ? undefined : priority,
      target: target === base?.target ? target : target.trim() || undefined,
      distanceKm: tri ? undefined : number("distanceKm"), expectedHours: number("expectedHours"),
      triDistance: tri ? course : undefined,
      swimM: tri ? number("swimM") : undefined, bikeKm: tri ? number("bikeKm") : undefined,
      runKm: tri ? number("runKm") : undefined,
    }, row);
  }

  const change = read();
  return <form onChange={e => {
    const field = e.target;
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)
      setInputs({ ...inputs, [field.name]: field.value });
  }} onSubmit={e => {
    e.preventDefault();
    if (change) save(change);
  }}>
    <fieldset disabled={busy} className={styles.fields}>
      <label>Goal type<select value={type} onChange={e => setType(e.target.value as GoalFields["type"])}>
        {Object.entries(types).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
      </select></label>
      <label>Sport<select required value={kind ?? ""} onChange={e => setKind(EVENT_KINDS.find(k => k === e.target.value))}>
        <option value="">Choose a sport</option>
        {EVENT_KINDS.map(k => <option key={k} value={k}>{sports[k]}</option>)}
      </select></label>
      <label className={styles.wide}>Name<input name="name" defaultValue={base?.name} required={base?.name !== ""} maxLength={EVENT_NAME_MAX} /></label>
      <label hidden={event}>Start date (optional)<input type="date" name="from" defaultValue={base?.from}
        min={base?.from && base.from < today ? undefined : today} disabled={event} /></label>
      <label>{event ? "Event date" : type === "block" ? "Block ends" : "Target date"}
        <input name="date" type="date" required defaultValue={base?.date} min={base && base.date < today ? undefined : today} />
      </label>
      <label>Priority<select value={!event && priority === "C" ? "" : priority ?? ""}
        onChange={e => setPriority((["A", "B", "C"] as const).find(p => p === e.target.value))}>
        <option value="">Not set</option><option>A</option><option>B</option>{event && <option>C</option>}
      </select></label>
      <label hidden={tri}>Distance (km, optional)<input name="distanceKm" type="number" min="0" step="any" inputMode="decimal"
        disabled={tri} defaultValue={base?.distanceKm} /></label>
      <label hidden={!tri}>Course<select required={base?.kind !== "triathlon" || !!base.triDistance} disabled={!tri} value={course ?? ""} onChange={e => setCourse(TRI_DISTANCES.find(d => d === e.target.value))}>
        <option value="">Choose a course</option>
        {TRI_DISTANCES.map(d => <option key={d} value={d}>{TRI_LABEL[d]}</option>)}
      </select></label>
      {(Object.keys(legs) as (keyof typeof legs)[]).map(key =>
        <label key={key} hidden={!tri}>{legs[key]}{course !== "custom" && " (optional)"}
          <input name={key} type="number" inputMode="decimal" step="any" disabled={!tri} required={course === "custom"}
            {...TRI_RANGE[key]} defaultValue={base?.[key]} />
        </label>)}
      <label>Expected hours (optional)<input name="expectedHours" type="number" step="any" min="0" inputMode="decimal" defaultValue={base?.expectedHours} /></label>
      <label className={styles.wide}>Performance target (optional)<textarea rows={2} name="target" defaultValue={base?.target} /></label>
    </fieldset>
    <div className={styles.actions}>
      <button className="cp-btn primary" disabled={busy || !change}>{row ? "Save changes" : "Add goal"}</button>
      {row && <button className={styles.remove} disabled={busy} type="button" onClick={() => save({ action: "remove", id: row.id })}>Remove goal</button>}
    </div>
  </form>;
}
