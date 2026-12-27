"use client";

import { useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import { sportLabel, STANCE_LABEL, STANCES, type Stance } from "@/lib/coach/focus";
import { TRI_DISTANCES, TRI_LABEL, TRI_RANGE, type TriDistance } from "@/lib/coach/events";
import { SEVERITIES, type Severity } from "@/lib/coach/injuries";
import { DAYS, type Day } from "@/lib/coach/plan-eval";
import type { DetailEdit, DetailSport, SeasonModality, SeasonRaceView } from "@/lib/coach/season-view";
import { ATHLETE_SEX_MAX, BACKGROUND_MAX, CLASS_NAME_MAX, COMMITMENT_MINUTES_RANGE, COMMITMENT_MODALITIES, COMMITMENT_WHAT_MAX, EVENT_NAME_MAX, HEIGHT_CM, NOTE_MAX, RUN_SOURCE_MAX, SESSION_MINUTES_RANGE, WEEKLY_HOURS_RANGE, type SwimFactsTell, type Tell } from "@/lib/coach/tell";
import { COMFORTABLE_METRES_MAX, EXPERIENCE_LABEL, KIT_LABEL, STROKE_LABEL, SWIM_EXPERIENCE, SWIM_KIT, SWIM_STROKES, type SwimExperienceFact, type SwimKitFact, type SwimStrokeFact } from "@/lib/settings/swim-profile";
import styles from "./season.module.css";

/** Sends what a form made as changes for the coach to put to the athlete; true when it was sent, and the form is then done with. */
export type Submit = (tells: Tell[]) => Promise<boolean>;

type FormProps = { onCancel: () => void; submit: Submit };

const POOLS = [{ metres: 25, label: "25 m" }, { metres: 33.3, label: "33⅓ m" }, { metres: 50, label: "50 m" }];
const SPORTS: SeasonModality[] = ["strength", "run", "hyrox", "swim", "mobility", "bike"];
const KINDS = [{ value: "hyrox", label: "HYROX" }, { value: "ride", label: "Ride" }, { value: "run", label: "Run" }, { value: "swim", label: "Swim" }, { value: "triathlon", label: "Triathlon" }, { value: "general", label: "Other" }] as const;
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
        <input type="number" inputMode="decimal" min={WEEKLY_HOURS_RANGE.min} max={WEEKLY_HOURS_RANGE.max} step="any" value={hours} onChange={(event) => setHours(event.target.value)} />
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

/** Days they cannot train, all of it or one sport. With `current`, one they gave is changed: the days they gave are given up and the new ones taken. */
export function AwayForm({ current = null, submit, onCancel }: FormProps & { current?: Extract<DetailEdit, { kind: "away" }> | null }): ReactElement {
  const [from, setFrom] = useState(current?.from ?? "");
  const [until, setUntil] = useState(current?.until ?? "");
  const [what, setWhat] = useState<SeasonModality | "">(current?.modality ?? "");
  const [busy, setBusy] = useState(false);
  const changed = current === null || from !== current.from || until !== current.until || what !== (current.modality ?? "");
  const valid = from !== "" && until !== "" && from <= until && changed;
  const tells: Tell[] = [
    ...(current ? [{ kind: "clear-unavailable" as const, from: current.from, until: current.until, ...(current.modality ? { modality: current.modality } : {}) }] : []),
    { kind: "unavailable", from, until, ...(what ? { modality: what } : {}) },
  ];
  return (
    <Frame label="Days away" valid={valid} busy={busy} onCancel={onCancel} onSubmit={async () => { setBusy(true); const sent = await submit(tells); if (!sent) setBusy(false); }}>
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

const sentenceOf = (value: string): string => `${value[0]!.toUpperCase()}${value.slice(1)}`;

/** The longest a session of a kind is, on the days named or on every day. With `current`, one they gave is changed. */
export function LimitForm({ current = null, submit, onCancel }: FormProps & { current?: Extract<DetailEdit, { kind: "limit" }> | null }): ReactElement {
  const [modality, setModality] = useState<SeasonModality | "">(current?.modality ?? "");
  const [minutes, setMinutes] = useState(current ? String(current.maxMinutes) : "");
  const [days, setDays] = useState<Day[]>(current?.days ?? []);
  const [from, setFrom] = useState(current?.from ?? "");
  const [until, setUntil] = useState(current?.until ?? "");
  const [busy, setBusy] = useState(false);
  const value = Number(minutes);
  const scopeChanged = current !== null && (!sameList(days, current.days) || from !== (current.from ?? "") || until !== (current.until ?? ""));
  const changed = current === null || value !== current.maxMinutes || scopeChanged;
  const valid = modality !== "" && Number.isInteger(value) && value >= SESSION_MINUTES_RANGE.min && value <= SESSION_MINUTES_RANGE.max &&
    (!from || !until || from <= until) && changed;
  const named = days.length > 0 && days.length < 7 ? { days: DAYS.filter((day) => days.includes(day)) } : {};
  const tells = (): Tell[] => modality === "" ? [] : [
    ...(current && scopeChanged ? [{ kind: "clear-limit" as const, modality: current.modality, ...(current.days.length > 0 && { days: current.days }),
      ...(current.from && { from: current.from }), ...(current.until && { until: current.until }) }] : []),
    { kind: "session-limit", modality, maxMinutes: value, ...named, ...(from && { from }), ...(until && { until }) },
  ];
  return (
    <Frame label="Session length" valid={valid} busy={busy} onCancel={onCancel} onSubmit={async () => { setBusy(true); const sent = await submit(tells()); if (!sent) setBusy(false); }}>
      {current === null && (
        <label className={styles.field}>
          <span>Session</span>
          <select value={modality} onChange={(event) => setModality(event.target.value as SeasonModality | "")}>
            <option value="" disabled>Choose</option>
            {SPORTS.map((sport) => <option key={sport} value={sport}>{sportLabel(sport)}</option>)}
          </select>
        </label>
      )}
      <label className={styles.field}>
        <span>Up to, in minutes</span>
        <input type="number" inputMode="numeric" min={SESSION_MINUTES_RANGE.min} max={SESSION_MINUTES_RANGE.max} value={minutes} onChange={(event) => setMinutes(event.target.value)} />
      </label>
      <MultiChips label="Days, if not every day" options={DAYS.map((day) => ({ value: day, label: day }))} value={days} onPick={(day) => setDays(days.includes(day) ? days.filter((entry) => entry !== day) : [...days, day])} />
      <label className={styles.field}>
        <span>From (optional)</span>
        <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
      </label>
      <label className={styles.field}>
        <span>Until (optional)</span>
        <input type="date" value={until} min={from || undefined} onChange={(event) => setUntil(event.target.value)} />
      </label>
    </Frame>
  );
}

type RunPick = "any" | "quality" | "long";
const RUN_PICK_LABEL: Record<RunPick, string> = { any: "Run", quality: "Quality run", long: "Long run" };

/** The days their runs are on, what each is, and who sets them when someone does. */
export function RunsForm({ current = null, submit, onCancel }: FormProps & { current?: Extract<DetailEdit, { kind: "runs" }> | null }): ReactElement {
  const [external, setExternal] = useState(current?.external ?? false);
  const [source, setSource] = useState(current?.source ?? "");
  const [picks, setPicks] = useState<Partial<Record<Day, RunPick>>>(Object.fromEntries((current?.days ?? []).map((entry) => [entry.day, entry.kind ?? "any"])));
  const [busy, setBusy] = useState(false);
  const chosen = DAYS.filter((day) => picks[day] !== undefined);
  const valid = external ? !!source.trim() && chosen.length > 0 : chosen.length > 0 || current !== null;
  const toggle = (day: Day) => setPicks((held) => { const next = { ...held }; if (next[day] !== undefined) delete next[day]; else next[day] = "any"; return next; });
  const tell = (): Tell => chosen.length === 0 ? { kind: "clear-run-schedule" } : {
    kind: "run-schedule", days: chosen.map((day) => {
      const kind = picks[day];
      return kind && kind !== "any" ? { day, kind } : { day };
    }), ...(external ? { source: source.trim() } : {}),
  };
  return (
    <Frame label="Runs" valid={valid} busy={busy} onCancel={onCancel} onSubmit={async () => { setBusy(true); const sent = await submit([tell()]); if (!sent) setBusy(false); }}>
      <Chips label="Planned by" options={[{ value: "coach", label: "Coach" }, { value: "external", label: "Another plan" }]}
        value={external ? "external" : "coach"} onPick={(value) => { if (value) setExternal(value === "external"); }} />
      {external && <label className={styles.field}>
        <span>Plan name</span>
        <input type="text" required maxLength={RUN_SOURCE_MAX} value={source} onChange={(event) => setSource(event.target.value)} autoComplete="off" />
      </label>}
      <MultiChips label={external ? "Run days" : "Preferred days"} options={DAYS.map((day) => ({ value: day, label: day }))} value={chosen} onPick={toggle} />
      {chosen.map((day) => (
        <label key={day} className={styles.field}>
          <span>{day}</span>
          <select value={picks[day]} onChange={(event) => setPicks((held) => ({ ...held, [day]: event.target.value as RunPick }))}>
            {(Object.keys(RUN_PICK_LABEL) as RunPick[]).map((pick) => <option key={pick} value={pick}>{RUN_PICK_LABEL[pick]}</option>)}
          </select>
        </label>
      ))}
    </Frame>
  );
}

const COMMITMENT_SPORTS = SPORTS.filter((sport) => COMMITMENT_MODALITIES.includes(sport));

/** Minutes a week they give to a kind of training whatever the plan is, such as a class; held, it is the same in every week. */
export function CommitmentForm({ current = null, submit, onCancel }: FormProps & { current?: Extract<DetailEdit, { kind: "commitment" }> | null }): ReactElement {
  const [modality, setModality] = useState<SeasonModality | "">(current?.modality ?? "");
  const [what, setWhat] = useState(current?.what ?? "");
  const [minutes, setMinutes] = useState(current ? String(current.minutesPerWeek) : "");
  const [held, setHeld] = useState(current?.held ?? false);
  const [busy, setBusy] = useState(false);
  const value = Number(minutes);
  const valid = modality !== "" && minutes.trim() !== "" && Number.isInteger(value) && value >= COMMITMENT_MINUTES_RANGE.min && value <= COMMITMENT_MINUTES_RANGE.max;
  const moved = current !== null && (current.modality !== modality || (current.what ?? "").trim().toLowerCase() !== what.trim().toLowerCase());
  const tells = (): Tell[] => modality === "" ? [] : [
    ...(moved ? [{ kind: "clear-commitment" as const, modality: current!.modality, ...(current!.what ? { what: current!.what } : {}) }] : []),
    { kind: "commitment", modality, minutesPerWeek: value, ...(what.trim() !== "" ? { what: what.trim() } : {}), ...(held ? { held: true as const } : {}) },
  ];
  return (
    <Frame label="Regular session" valid={valid} busy={busy} onCancel={onCancel} onSubmit={async () => { setBusy(true); const sent = await submit(tells()); if (!sent) setBusy(false); }}>
      <label className={styles.field}>
        <span>Kind</span>
        <select value={modality} onChange={(event) => setModality(event.target.value as SeasonModality | "")}>
          <option value="" disabled>Choose</option>
          {COMMITMENT_SPORTS.map((sport) => <option key={sport} value={sport}>{sportLabel(sport)}</option>)}
        </select>
      </label>
      <label className={styles.field}>
        <span>What it is</span>
        <input type="text" maxLength={COMMITMENT_WHAT_MAX} value={what} onChange={(event) => setWhat(event.target.value)} autoComplete="off" />
      </label>
      <label className={styles.field}>
        <span>Minutes a week</span>
        <input type="number" inputMode="numeric" min={COMMITMENT_MINUTES_RANGE.min} max={COMMITMENT_MINUTES_RANGE.max} step={5} value={minutes} onChange={(event) => setMinutes(event.target.value)} />
      </label>
      <div className={styles.picks}>
        <button type="button" className={styles.pick} aria-pressed={held} onClick={() => setHeld(!held)}>Same every week</button>
      </div>
    </Frame>
  );
}

/** A class at a time on a weekday, which the watch records as another sport. */
export function ClassForm({ current = null, sports, submit, onCancel }: FormProps & { current?: Extract<DetailEdit, { kind: "class" }> | null; sports: DetailSport[] }): ReactElement {
  const [name, setName] = useState(current?.name ?? "");
  const [weekday, setWeekday] = useState<Day | null>(current?.weekday ?? null);
  const [from, setFrom] = useState(current?.from ?? "");
  const [to, setTo] = useState(current?.to ?? "");
  const [sport, setSport] = useState(current?.sport ?? (sports.length === 1 ? sports[0]!.key : ""));
  const [ignored, setIgnored] = useState(current?.ignored ?? false);
  const [busy, setBusy] = useState(false);
  const valid = name.trim() !== "" && weekday !== null && from !== "" && to !== "" && from < to && sport !== "";
  const moved = current !== null && (current.name.trim().toLowerCase() !== name.trim().toLowerCase() || current.weekday !== weekday);
  const tells = (): Tell[] => weekday === null ? [] : [
    ...(moved ? [{ kind: "clear-class" as const, name: current!.name, weekday: current!.weekday }] : []),
    { kind: "class", name: name.trim(), weekday, from, to, sport, ...(ignored ? { ignored: true as const } : {}) },
  ];
  return (
    <Frame label="Class" valid={valid} busy={busy} onCancel={onCancel} onSubmit={async () => { setBusy(true); const sent = await submit(tells()); if (!sent) setBusy(false); }}>
      <label className={styles.field}>
        <span>Name</span>
        <input type="text" maxLength={CLASS_NAME_MAX} value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" />
      </label>
      <Chips label="Day" options={DAYS.map((day) => ({ value: day, label: day }))} value={weekday} onPick={setWeekday} />
      <label className={styles.field}>
        <span>From</span>
        <input type="time" value={from} onChange={(event) => setFrom(event.target.value)} />
      </label>
      <label className={styles.field}>
        <span>Until</span>
        <input type="time" value={to} onChange={(event) => setTo(event.target.value)} />
      </label>
      {sports.length > 1 && (
        <label className={styles.field}>
          <span>Recorded by the watch as</span>
          <select value={sport} onChange={(event) => setSport(event.target.value)}>
            <option value="" disabled>Choose</option>
            {sports.map((entry) => <option key={entry.key} value={entry.key}>{entry.label}</option>)}
          </select>
        </label>
      )}
      <div className={styles.picks}>
        <button type="button" className={styles.pick} aria-pressed={ignored} onClick={() => setIgnored(!ignored)}>Leave out of my plan</button>
      </div>
    </Frame>
  );
}

/** What they want of a sport: to build it, keep it where it is, or pause it, until a day if they say. */
export function StanceForm({ current = null, modalities, submit, onCancel }: FormProps & { current?: Extract<DetailEdit, { kind: "stance" }> | null; modalities?: SeasonModality[] }): ReactElement {
  const [modality, setModality] = useState<SeasonModality | "">(current?.modality ?? "");
  const [stance, setStance] = useState<Stance | null>(current?.stance ?? null);
  const [until, setUntil] = useState(current?.until ?? "");
  const [busy, setBusy] = useState(false);
  const valid = modality !== "" && stance !== null;
  return (
    <Frame label="Sport" valid={valid} busy={busy} onCancel={onCancel} onSubmit={async () => { setBusy(true); const sent = await submit([{ kind: "focus", modality: modality as SeasonModality, stance: stance!, ...(stance !== "build" && until !== "" ? { until } : {}) }]); if (!sent) setBusy(false); }}>
      {current === null && (
        <label className={styles.field}>
          <span>Sport</span>
          <select value={modality} onChange={(event) => setModality(event.target.value as SeasonModality | "")}>
            <option value="" disabled>Choose</option>
            {(modalities ?? SPORTS).map((sport) => <option key={sport} value={sport}>{sportLabel(sport)}</option>)}
          </select>
        </label>
      )}
      <Chips label="What you want" options={STANCES.map((value) => ({ value, label: STANCE_LABEL[value] }))} value={stance} onPick={setStance} />
      {stance !== null && stance !== "build" && (
        <label className={styles.field}>
          <span>Until, if you know</span>
          <input type="date" value={until} onChange={(event) => setUntil(event.target.value)} />
        </label>
      )}
    </Frame>
  );
}

/** How bad an injury is now. */
export function InjuryForm({ current, submit, onCancel }: FormProps & { current: Extract<DetailEdit, { kind: "injury" }> }): ReactElement {
  const [severity, setSeverity] = useState<Severity>(current.severity);
  const [busy, setBusy] = useState(false);
  return (
    <Frame label="Injury" valid={severity !== current.severity} busy={busy} onCancel={onCancel} onSubmit={async () => { setBusy(true); const sent = await submit([{ kind: "injury-change", id: current.id, severity, area: current.name }]); if (!sent) setBusy(false); }}>
      <Chips label="Severity" options={SEVERITIES.map((value) => ({ value, label: sentenceOf(value) }))} value={severity} onPick={(value) => setSeverity(value ?? current.severity)} />
    </Frame>
  );
}

/** Who they are, and how long they have trained. Only what they change is sent. */
export function YouForm({ current, submit, onCancel }: FormProps & { current: Extract<DetailEdit, { kind: "you" }> }): ReactElement {
  const [sex, setSex] = useState(current.sex ?? "");
  const [born, setBorn] = useState(current.birthYear !== null ? String(current.birthYear) : "");
  const [height, setHeight] = useState(current.heightCm !== null ? String(current.heightCm) : "");
  const [years, setYears] = useState(current.trainingYears !== null ? String(current.trainingYears) : "");
  const [background, setBackground] = useState(current.trainingBackground ?? "");
  const [busy, setBusy] = useState(false);
  const thisYear = new Date().getFullYear();
  const figure = (text: string): number | null => (text.trim() === "" ? null : Number(text));
  const changes: Extract<Tell, { kind: "athlete" }> = {
    kind: "athlete",
    ...(sex.trim() !== "" && sex.trim() !== (current.sex ?? "") ? { sex: sex.trim() } : {}),
    ...(figure(born) !== null && figure(born) !== current.birthYear ? { birthYear: figure(born)! } : {}),
    ...(figure(height) !== null && figure(height) !== current.heightCm ? { heightCm: figure(height)! } : {}),
    ...(figure(years) !== null && figure(years) !== current.trainingYears ? { trainingYears: figure(years)! } : {}),
    ...(background.trim() !== "" && background.trim() !== (current.trainingBackground ?? "") ? { trainingBackground: background.trim() } : {}),
  };
  const ok = (text: string, test: (value: number) => boolean): boolean => figure(text) === null || test(figure(text)!);
  const valid = Object.keys(changes).length > 1
    && ok(born, (value) => Number.isInteger(value) && value >= thisYear - 100 && value <= thisYear - 10)
    && ok(height, (value) => value >= HEIGHT_CM.min && value <= HEIGHT_CM.max)
    && ok(years, (value) => Number.isInteger(value) && value >= 0 && value <= 80);
  return (
    <Frame label="About you" valid={valid} busy={busy} onCancel={onCancel} onSubmit={async () => { setBusy(true); const sent = await submit([changes]); if (!sent) setBusy(false); }}>
      <label className={styles.field}>
        <span>Sex</span>
        <input type="text" maxLength={ATHLETE_SEX_MAX} value={sex} onChange={(event) => setSex(event.target.value)} autoComplete="off" />
      </label>
      <label className={styles.field}>
        <span>Year of birth</span>
        <input type="number" inputMode="numeric" min={thisYear - 100} max={thisYear - 10} step={1} value={born} onChange={(event) => setBorn(event.target.value)} />
      </label>
      <label className={styles.field}>
        <span>Height, in cm</span>
        <input type="number" inputMode="numeric" min={HEIGHT_CM.min} max={HEIGHT_CM.max} step={1} value={height} onChange={(event) => setHeight(event.target.value)} />
      </label>
      <label className={styles.field}>
        <span>Years of training</span>
        <input type="number" inputMode="numeric" min={0} max={80} step={1} value={years} onChange={(event) => setYears(event.target.value)} />
      </label>
      <label className={styles.field}>
        <span>Training background</span>
        <input type="text" maxLength={BACKGROUND_MAX} value={background} onChange={(event) => setBackground(event.target.value)} autoComplete="off" />
      </label>
    </Frame>
  );
}

/** Something else the coach is to know. */
export function NoteForm({ submit, onCancel }: FormProps): ReactElement {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Frame label="Note" valid={text.trim() !== ""} busy={busy} onCancel={onCancel} onSubmit={async () => { setBusy(true); const sent = await submit([{ kind: "note", text: text.trim() }]); if (!sent) setBusy(false); }}>
      <label className={styles.field}>
        <span>Note</span>
        <textarea rows={3} maxLength={NOTE_MAX} value={text} onChange={(event) => setText(event.target.value)} />
      </label>
    </Frame>
  );
}
