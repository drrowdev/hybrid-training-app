"use client";

import { useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import { sportLabel } from "@/lib/coach/focus";
import type { SeasonModality } from "@/lib/coach/season-view";
import { EVENT_NAME_MAX, WEEKLY_HOURS_RANGE, type Tell } from "@/lib/coach/tell";
import styles from "./season.module.css";

/** Sends what a form made as changes for the coach to put to the athlete; true when it was sent, and the form is then done with. */
export type Submit = (tells: Tell[]) => Promise<boolean>;

type FormProps = { onCancel: () => void; submit: Submit };

const POOLS = [{ metres: 25, label: "25 m" }, { metres: 33.3, label: "33⅓ m" }, { metres: 50, label: "50 m" }];
const SPORTS: SeasonModality[] = ["strength", "run", "hyrox", "swim", "mobility", "bike"];
const KINDS = [{ value: "hyrox", label: "HYROX" }, { value: "ride", label: "Ride" }, { value: "general", label: "Other" }] as const;
const PRIORITIES = ["A", "B", "C"] as const;

/** A form's frame: its fields, and what saves it or puts it away. */
function Frame({ label, valid, busy, onCancel, onSubmit, children }: { label: string; valid: boolean; busy: boolean; onCancel: () => void; onSubmit: () => void; children: ReactNode }): ReactElement {
  const submit = (event: FormEvent) => { event.preventDefault(); if (valid && !busy) onSubmit(); };
  return (
    <form className={styles.form} aria-label={label} onSubmit={submit}>
      {children}
      <div className={styles.formActions}>
        <button type="submit" className="cp-btn primary" disabled={!valid || busy}>Save</button>
        <button type="button" className="cp-btn ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function Chips<T extends string | number>({ label, options, value, onPick }: { label: string; options: readonly { value: T; label: string }[]; value: T | null; onPick: (value: T | null) => void }): ReactElement {
  return (
    <div className={styles.field} role="group" aria-label={label}>
      <span>{label}</span>
      <div className={styles.picks}>
        {options.map((option) => (
          <button key={String(option.value)} type="button" className={styles.pick} aria-pressed={value === option.value} onClick={() => onPick(value === option.value ? null : option.value)}>{option.label}</button>
        ))}
      </div>
    </div>
  );
}

/** Where they swim, in metres, from the day they started if it was not today. */
export function PoolForm({ current, submit, onCancel }: FormProps & { current: number | null }): ReactElement {
  const preset = POOLS.find((pool) => current !== null && Math.abs(pool.metres - current) < 0.15);
  const [metres, setMetres] = useState<string>(current !== null ? String(current) : "");
  const [other, setOther] = useState(current !== null && !preset);
  const [from, setFrom] = useState("");
  const [busy, setBusy] = useState(false);
  const length = Number(metres);
  const valid = metres.trim() !== "" && Number.isFinite(length) && length > 0;
  return (
    <Frame label="Pool" valid={valid} busy={busy} onCancel={onCancel} onSubmit={async () => { setBusy(true); const sent = await submit([{ kind: "pool", lengthM: length, ...(from ? { from } : {}) }]); if (!sent) setBusy(false); }}>
      <div className={styles.field} role="group" aria-label="Length">
        <span>Length</span>
        <div className={styles.picks}>
          {POOLS.map((pool) => (
            <button key={pool.metres} type="button" className={styles.pick} aria-pressed={!other && length === pool.metres} onClick={() => { setOther(false); setMetres(String(pool.metres)); }}>{pool.label}</button>
          ))}
          <button type="button" className={styles.pick} aria-pressed={other} onClick={() => { setOther(true); if (preset) setMetres(""); }}>Other</button>
        </div>
      </div>
      {other && (
        <label className={styles.field}>
          <span>Metres</span>
          <input type="number" inputMode="decimal" min={10} max={100} step={0.1} value={metres} onChange={(event) => setMetres(event.target.value)} />
        </label>
      )}
      <label className={styles.field}>
        <span>From, if not today</span>
        <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
      </label>
    </Frame>
  );
}

/** The most hours a week they can train. */
export function HoursForm({ current, submit, onCancel }: FormProps & { current: number | null }): ReactElement {
  const [hours, setHours] = useState(current !== null ? String(current) : "");
  const [busy, setBusy] = useState(false);
  const value = Number(hours);
  const valid = hours.trim() !== "" && Number.isFinite(value) && value >= WEEKLY_HOURS_RANGE.min && value <= WEEKLY_HOURS_RANGE.max;
  const send = async (tells: Tell[]) => { setBusy(true); if (!(await submit(tells))) setBusy(false); };
  return (
    <Frame label="Weekly time" valid={valid} busy={busy} onCancel={onCancel} onSubmit={() => send([{ kind: "weekly-hours", hours: value }])}>
      <label className={styles.field}>
        <span>Hours a week</span>
        <input type="number" inputMode="decimal" min={WEEKLY_HOURS_RANGE.min} max={WEEKLY_HOURS_RANGE.max} step={0.5} value={hours} onChange={(event) => setHours(event.target.value)} />
      </label>
      {current !== null && <button type="button" className={`cp-btn ghost ${styles.inline}`} disabled={busy} onClick={() => send([{ kind: "clear-weekly-hours" }])}>No limit</button>}
    </Frame>
  );
}

/** A race to train for. Its type and its priority are optional: the coach reads them from the name when they are not given. */
export function RaceForm({ submit, onCancel }: FormProps): ReactElement {
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [kind, setKind] = useState<(typeof KINDS)[number]["value"] | null>(null);
  const [priority, setPriority] = useState<(typeof PRIORITIES)[number] | null>(null);
  const [busy, setBusy] = useState(false);
  const valid = name.trim() !== "" && date !== "";
  return (
    <Frame label="Race" valid={valid} busy={busy} onCancel={onCancel} onSubmit={async () => { setBusy(true); const sent = await submit([{ kind: "add-event", name: name.trim(), date, ...(kind ? { eventKind: kind } : {}), ...(priority ? { priority } : {}) }]); if (!sent) setBusy(false); }}>
      <label className={styles.field}>
        <span>Name</span>
        <input type="text" maxLength={EVENT_NAME_MAX} value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" />
      </label>
      <label className={styles.field}>
        <span>Date</span>
        <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
      </label>
      <Chips label="Type" options={KINDS.map((option) => ({ value: option.value, label: option.label }))} value={kind} onPick={setKind} />
      <Chips label="Priority" options={PRIORITIES.map((option) => ({ value: option, label: option }))} value={priority} onPick={setPriority} />
    </Frame>
  );
}

/** Days they cannot train, all of it or one sport. */
export function AwayForm({ submit, onCancel }: FormProps): ReactElement {
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [what, setWhat] = useState<SeasonModality | "">("");
  const [busy, setBusy] = useState(false);
  const valid = from !== "" && until !== "" && from <= until;
  return (
    <Frame label="Days away" valid={valid} busy={busy} onCancel={onCancel} onSubmit={async () => { setBusy(true); const sent = await submit([{ kind: "unavailable", from, until, ...(what ? { modality: what } : {}) }]); if (!sent) setBusy(false); }}>
      <label className={styles.field}>
        <span>From</span>
        <input type="date" value={from} onChange={(event) => { setFrom(event.target.value); if (until === "" || until < event.target.value) setUntil(event.target.value); }} />
      </label>
      <label className={styles.field}>
        <span>Until</span>
        <input type="date" value={until} min={from || undefined} onChange={(event) => setUntil(event.target.value)} />
      </label>
      <label className={styles.field}>
        <span>What</span>
        <select value={what} onChange={(event) => setWhat(event.target.value as SeasonModality | "")}>
          <option value="">All training</option>
          {SPORTS.map((sport) => <option key={sport} value={sport}>{sportLabel(sport)}</option>)}
        </select>
      </label>
    </Frame>
  );
}
