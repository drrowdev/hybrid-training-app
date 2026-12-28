import { useEffect, useState } from "react";
import { clock, draftResult, logSet, restLeft, startRest, unfinishedSet, type SetEntry, type WorkoutDraft } from "./execution";
import { setDetails } from "./record";
import type { Result } from "./training";

const rests = [60, 90, 120, 180];
const problem = (e: unknown) => e instanceof Error ? e.message : "Check the entered values.";

function Rest({ draft, change }: { draft: WorkoutDraft; change: (draft: WorkoutDraft) => void }) {
  const { rest } = draft;
  const [now, setNow] = useState(Date.now);
  const left = rest && restLeft(rest, now);
  const deadline = rest?.endsAt;
  useEffect(() => {
    if (deadline === undefined) return;
    let timer: number;
    const tick = () => {
      const at = Date.now();
      setNow(at);
      if (at < deadline) timer = window.setTimeout(tick, Math.min(1000, deadline - at));
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [deadline]);
  return <div className="rest" role="group" aria-label="Rest timer">
    <div className="line"><strong>Rest</strong>
      {rest && <button type="button" onClick={() => { const { rest: _, ...stopped } = draft; change(stopped); }}>
        {left ? "Stop" : "Clear"}</button>}</div>
    {rest && <p className="countdown" role="timer" data-over={!left}>{left ? clock(left) : "Rest over"}</p>}
    <div className="choices">{rests.map(length =>
      <button type="button" key={length} aria-pressed={rest?.seconds === length && !!left}
        onClick={() => { const at = Date.now(); setNow(at); change(startRest(draft, length, at)); }}>{clock(length)}</button>)}</div>
  </div>;
}

function Sets({ draft, change }: { draft: WorkoutDraft; change: (draft: WorkoutDraft) => void }) {
  const [error, setError] = useState("");
  const { sets, entry } = draft;
  const last = sets.at(-1);
  const repeat = last && last.exercise === entry.exercise && !unfinishedSet(draft);
  const names = draft.session.lifts?.map(l => l.exercise) ?? [];
  const type = (key: keyof SetEntry, value: string) => { setError(""); change({ ...draft, entry: { ...entry, [key]: value } }); };
  function log() {
    try { change(logSet(draft)); setError(""); }
    catch (e) { setError(problem(e)); }
  }
  const field = (key: keyof SetEntry, label: string, mode: "numeric" | "decimal" | "text", placeholder?: string) =>
    <label>{label}<input inputMode={mode} autoComplete="off" placeholder={placeholder} value={entry[key]} onChange={e => type(key, e.target.value)}
      onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); log(); } }} /></label>;
  return <>
    {sets.length > 0 && <ol className="logged" aria-label="Logged sets">{sets.map((set, i) => <li key={i}>
      <div><strong>{set.exercise}</strong><span>{setDetails(set)}</span></div>
      <button type="button" aria-label={`Remove set ${i + 1}`} onClick={() => change({ ...draft, sets: sets.filter((_, n) => n !== i) })}>×</button>
    </li>)}</ol>}
    <div className="entry" role="group" aria-label={`Set ${sets.length + 1}`}>
      <strong>Set {sets.length + 1}</strong>
      {names.length > 0 && <div className="choices">{names.map(name =>
        <button type="button" key={name} aria-pressed={entry.exercise === name} onClick={() => type("exercise", name)}>{name}</button>)}</div>}
      {field("exercise", "Exercise", "text")}
      <div className="trio">
        {field("reps", "Reps", "numeric")}
        {field("time", "Time", "text", "m:ss")}
        {field("metres", "Distance (m)", "decimal")}
      </div>
      <div className="pair">
        {field("kg", "Weight (kg)", "decimal")}
        {field("rpe", "Set RPE (0–10)", "decimal")}
      </div>
      {error && <p role="alert" className="invalid">{error}</p>}
      <button type="button" className="secondary" onClick={log}>Log set</button>
      {(repeat || unfinishedSet(draft)) && <div className="line">
        {repeat && <button type="button" onClick={() => change({ ...draft, sets: [...sets, last] })}>Repeat last set</button>}
        {unfinishedSet(draft) && <button type="button" onClick={() => {
          setError("");
          change({ ...draft, entry: { exercise: last?.exercise ?? "", reps: "", time: "", metres: "", kg: "", rpe: "" } });
        }}>Clear set</button>}
      </div>}
    </div>
  </>;
}

export function WorkoutForm({ draft, change, save, cancel, busy, frozen }: {
  draft: WorkoutDraft; change: (draft: WorkoutDraft) => void; save: (entry: Result) => void; cancel: () => void;
  busy: boolean; frozen: boolean;
}) {
  const [error, setError] = useState("");
  const { skipping, session } = draft;
  const edit = (next: WorkoutDraft) => { setError(""); change(next); };
  return <form noValidate onSubmit={e => {
    e.preventDefault();
    try { save(draftResult(draft)); setError(""); }
    catch (e) { setError(problem(e)); }
  }}>
    <fieldset disabled={frozen}>
      {!skipping && <>
        {(session.sport === "strength" || session.sport === "hyrox") && <>
          <Sets draft={draft} change={edit} />
          <Rest draft={draft} change={edit} />
        </>}
        <div className="pair">
          <label>Actual minutes<input inputMode="numeric" autoComplete="off" required value={draft.minutes}
            onChange={e => edit({ ...draft, minutes: e.target.value })} /></label>
          <label>Workout effort<input inputMode="numeric" autoComplete="off" placeholder="1–10, optional" value={draft.effort}
            onChange={e => edit({ ...draft, effort: e.target.value })} /></label>
        </div>
      </>}
      <label>{skipping ? "Why did you skip it?" : "How did it feel?"}<textarea rows={2} maxLength={1200} placeholder="Optional" value={draft.feedback}
        onChange={e => edit({ ...draft, feedback: e.target.value })} /></label>
      {error && <p role="alert" className="invalid">{error}</p>}
      <button disabled={busy} className="primary">{skipping ? "Save skipped workout" : "Save workout"}</button>
      <button type="button" onClick={cancel}>Cancel</button>
    </fieldset>
  </form>;
}
