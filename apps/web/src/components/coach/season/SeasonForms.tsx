"use client";

import { useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import { sportLabel } from "@/lib/coach/focus";
import { TRI_DISTANCES, TRI_LABEL, TRI_RANGE, type TriDistance } from "@/lib/coach/events";
import type { DetailEdit, SeasonModality, SeasonRaceView } from "@/lib/coach/season-view";
import { EVENT_NAME_MAX, WEEKLY_HOURS_RANGE, type SwimFactsTell, type Tell } from "@/lib/coach/tell";
import { COMFORTABLE_METRES_MAX, EXPERIENCE_LABEL, KIT_LABEL, STROKE_LABEL, SWIM_EXPERIENCE, SWIM_KIT, SWIM_STROKES, type SwimExperienceFact, type SwimKitFact, type SwimStrokeFact } from "@/lib/settings/swim-profile";
import styles from "./season.module.css";

/** Sends what a form made as changes for the coach to put to the athlete; true when it was sent, and the form is then done with. */
export type Submit = (tells: Tell[]) => Promise<boolean>;

type FormProps = { onCancel: () => void; submit: Submit };

const POOLS = [{ metres: 25, label: "25 m" }, { metres: 33.3, label: "33⅓ m" }, { metres: 50, label: "50 m" }];
const SPORTS: SeasonModality[] = ["strength", "run", "hyrox", "swim", "mobility", "bike"];
const KINDS = [{ value: "hyrox", label: "HYROX" }, { value: "ride", label: "Ride" }, { value: "triathlon", label: "Triathlon" }, { value: "general", label: "Other" }] as const;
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

function MultiChips<T extends string>({ label, options, value, onPick }: { label: string; options: readonly { value: T; label: string }[]; value: readonly T[] | null; onPick: (value: T) => void }): ReactElement {
  return (
    <div className={styles.field} role="group" aria-label={label}>
      <span>{label}</span>
      <div className={styles.picks}>
        {options.map((option) => (
          <button key={option.value} type="button" className={styles.pick} aria-pressed={value?.includes(option.value) ?? false} onClick={() => onPick(option.value)}>{option.label}</button>
        ))}
      </div>
    </div>
  );
}

const sameList = (a: readonly string[] | null, b: readonly string[] | null): boolean => a === b || (a !== null && b !== null && a.length === b.length && a.every((item) => b.includes(item)));

/** How they swim: the strokes, the equipment, their level and how far they swim without stopping. Only what they change is sent. */
export function SwimFactsForm({ current, submit, onCancel }: FormProps & { current: Extract<DetailEdit, { kind: "swim" }> }): ReactElement {
  const [strokes, setStrokes] = useState<SwimStrokeFact[] | null>(current.strokes);
  const [kit, setKit] = useState<SwimKitFact[] | null>(current.equipment);
  const [level, setLevel] = useState<SwimExperienceFact | null>(current.experience);
  const [metres, setMetres] = useState(current.comfortableMetres !== null ? String(current.comfortableMetres) : "");
  const [busy, setBusy] = useState(false);
  const distance = Number(metres);
  const distanceChanged = metres.trim() !== "" && distance !== current.comfortableMetres;
  const changes: SwimFactsTell = {
    kind: "swim-facts",
    ...(strokes !== null && !sameList(strokes, current.strokes) ? { strokes } : {}),
    ...(kit !== null && !sameList(kit, current.equipment) ? { equipment: kit } : {}),
    ...(level !== null && level !== current.experience ? { experience: level } : {}),
    ...(distanceChanged ? { comfortableMetres: distance } : {}),
  };
  const valid = Object.keys(changes).length > 1 && (changes.strokes === undefined || changes.strokes.length > 0) && (!distanceChanged || (Number.isInteger(distance) && distance >= 1 && distance <= COMFORTABLE_METRES_MAX));
  const toggle = <T extends string>(held: readonly T[] | null, item: T): T[] => (held?.includes(item) ? held.filter((entry) => entry !== item) : [...(held ?? []), item]);
  return (
    <Frame label="Swimming" valid={valid} busy={busy} onCancel={onCancel} onSubmit={async () => { setBusy(true); const sent = await submit([changes]); if (!sent) setBusy(false); }}>
      <MultiChips label="Strokes" options={SWIM_STROKES.map((value) => ({ value, label: STROKE_LABEL[value] }))} value={strokes} onPick={(stroke) => setStrokes(toggle(strokes, stroke))} />
      <div className={styles.field} role="group" aria-label="Equipment">
        <span>Equipment</span>
        <div className={styles.picks}>
          {SWIM_KIT.map((item) => (
            <button key={item} type="button" className={styles.pick} aria-pressed={kit?.includes(item) ?? false} onClick={() => setKit(toggle(kit, item))}>{KIT_LABEL[item]}</button>
          ))}
          <button type="button" className={styles.pick} aria-pressed={kit !== null && kit.length === 0} onClick={() => setKit([])}>None</button>
        </div>
      </div>
      <Chips label="Level" options={SWIM_EXPERIENCE.map((value) => ({ value, label: EXPERIENCE_LABEL[value] }))} value={level} onPick={(value) => setLevel(value ?? current.experience)} />
      <label className={styles.field}>
        <span>Without stopping, in metres</span>
        <input type="number" inputMode="numeric" min={1} max={COMFORTABLE_METRES_MAX} step={1} value={metres} onChange={(event) => setMetres(event.target.value)} />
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

/** A race to train for, or a goal with no race: a day to be ready by. Its type and its priority are optional: the coach reads them from the name when they are not given. A triathlon needs its distance, or the lengths of its three segments. */
export function RaceForm({ submit, onCancel }: FormProps): ReactElement {
  const [mode, setMode] = useState<"race" | "goal">("race");
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [kind, setKind] = useState<(typeof KINDS)[number]["value"] | null>(null);
  const [priority, setPriority] = useState<(typeof PRIORITIES)[number] | null>(null);
  const [distance, setDistance] = useState<TriDistance | null>(null);
  const [swim, setSwim] = useState("");
  const [ride, setRide] = useState("");
  const [run, setRun] = useState("");
  const [hours, setHours] = useState("");
  const [busy, setBusy] = useState(false);
  const goal = mode === "goal";
  const triathlon = kind === "triathlon";
  const within = (text: string, range: { min: number; max: number }): boolean => text.trim() !== "" && Number(text) >= range.min && Number(text) <= range.max;
  const lengths = { swimM: Number(swim), bikeKm: Number(ride), runKm: Number(run) };
  const customOk = within(swim, TRI_RANGE.swimM) && within(ride, TRI_RANGE.bikeKm) && within(run, TRI_RANGE.runKm);
  const triathlonOk = distance !== null && (distance !== "custom" || customOk) && (goal || hours.trim() === "" || Number(hours) > 0);
  const valid = name.trim() !== "" && date !== "" && (!triathlon || triathlonOk);
  const tells = (): Tell[] => [{
    kind: "add-event", name: name.trim(), date, ...(kind ? { eventKind: kind } : {}), ...(goal ? { goal: true as const } : priority ? { priority } : {}),
    ...(triathlon && distance ? { triathlon: { distance, ...(distance === "custom" ? lengths : {}) } } : {}), ...(triathlon && !goal && hours.trim() !== "" ? { expectedHours: Number(hours) } : {}),
  }];
  return (
    <Frame label="Race" valid={valid} busy={busy} onCancel={onCancel} onSubmit={async () => { setBusy(true); const sent = await submit(tells()); if (!sent) setBusy(false); }}>
      <Chips label="Kind" options={[{ value: "race" as const, label: "Race" }, { value: "goal" as const, label: "Goal, no race" }]} value={mode} onPick={(value) => setMode(value ?? "race")} />
      <label className={styles.field}>
        <span>Name</span>
        <input type="text" maxLength={EVENT_NAME_MAX} value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" />
      </label>
      <label className={styles.field}>
        <span>{goal ? "Ready by" : "Date"}</span>
        <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
      </label>
      <Chips label="Type" options={KINDS.map((option) => ({ value: option.value, label: option.label }))} value={kind} onPick={setKind} />
      {triathlon && (
        <>
          <Chips label="Distance" options={TRI_DISTANCES.map((value) => ({ value, label: TRI_LABEL[value] }))} value={distance} onPick={setDistance} />
          {distance === "custom" && (
            <>
              <label className={styles.field}>
                <span>Swim, in metres</span>
                <input type="number" inputMode="numeric" min={TRI_RANGE.swimM.min} max={TRI_RANGE.swimM.max} step={50} value={swim} onChange={(event) => setSwim(event.target.value)} />
              </label>
              <label className={styles.field}>
                <span>Ride, in km</span>
                <input type="number" inputMode="decimal" min={TRI_RANGE.bikeKm.min} max={TRI_RANGE.bikeKm.max} step={1} value={ride} onChange={(event) => setRide(event.target.value)} />
              </label>
              <label className={styles.field}>
                <span>Run, in km</span>
                <input type="number" inputMode="decimal" min={TRI_RANGE.runKm.min} max={TRI_RANGE.runKm.max} step={0.1} value={run} onChange={(event) => setRun(event.target.value)} />
              </label>
            </>
          )}
          {!goal && (
            <label className={styles.field}>
              <span>Finish time in hours, if you know it</span>
              <input type="number" inputMode="decimal" min={0.5} step={0.25} value={hours} onChange={(event) => setHours(event.target.value)} />
            </label>
          )}
        </>
      )}
      {!goal && <Chips label="Priority" options={PRIORITIES.map((option) => ({ value: option, label: option }))} value={priority} onPick={setPriority} />}
    </Frame>
  );
}

/** A goal with no race becomes one: the race's name and day, and its priority if given. The goal goes and its kind and a triathlon's course carry over. */
export function GoalRaceForm({ goal, submit, onCancel }: FormProps & { goal: SeasonRaceView }): ReactElement {
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [priority, setPriority] = useState<(typeof PRIORITIES)[number] | null>(null);
  const [busy, setBusy] = useState(false);
  const valid = name.trim() !== "" && date !== "";
  const carried = goal.becomes;
  const tells = (): Tell[] => [
    { kind: "remove-event", date: goal.date },
    { kind: "add-event", name: name.trim(), date, ...(carried ? { eventKind: carried.eventKind } : {}), ...(priority ? { priority } : {}), ...(carried?.triathlon ? { triathlon: carried.triathlon } : {}) },
  ];
  return (
    <Frame label="Set race day" valid={valid} busy={busy} onCancel={onCancel} onSubmit={async () => { setBusy(true); const sent = await submit(tells()); if (!sent) setBusy(false); }}>
      <label className={styles.field}>
        <span>Name</span>
        <input type="text" maxLength={EVENT_NAME_MAX} value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" />
      </label>
      <label className={styles.field}>
        <span>Race day</span>
        <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
      </label>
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
