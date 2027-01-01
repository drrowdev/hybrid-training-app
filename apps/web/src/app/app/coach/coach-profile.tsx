import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { profileSections, type ProfileSection } from "@/lib/coach/profile-navigation";
import { goalSnapshot, type GoalRequest, type GoalRow, type GoalSnapshot } from "@/lib/coach/head-coach-goals";
import { Availability } from "../../../../../coach/src/App";
import { byGoalDate, distance, goalDates, goalDetails, goalDistance, goalTitle, sportName } from "../../../../../coach/src/record";
import { days, reminderLines } from "../../../../../coach/src/training";
import type { Command, Live } from "../../../../../coach/src/live";
import { GoalEditor, type EditableGoal, type GoalChange } from "./goal-editor";
import { CoachRecord, SportDays, usualDays, type PreferenceEdit } from "./coach-record";
import { Limits, requestLimits } from "./limits";
import { mayDiscard, trackEdits } from "./unsaved";
import styles from "./profile.module.css";

type Preferences = Extract<Command, { kind: "preferences" | "remember" }>;
type Edit = { kind: "goals"; row?: EditableGoal; snapshot: GoalSnapshot; suggestion?: Live["suggestedGoal"] }
  | ({ kind: "preferences"; record: Live } & PreferenceEdit);

async function goals(request?: GoalRequest) {
  const response = await fetch("/api/head-coach/goals", {
    cache: "no-store",
    headers: { "X-Head-Coach": "2", ...(request && { "content-type": "application/json" }) },
    ...(request && { method: "POST", body: JSON.stringify(request) }),
  });
  const data = await response.json();
  if (!response.ok) return { error: data.error || "Couldn’t load your goals.", stale: response.status === 409 || response.status >= 500 };
  return { snapshot: goalSnapshot.parse(data) };
}

function Goal({ row, edit, query }: { row: GoalRow; edit: (row: EditableGoal) => void; query: string }) {
  const { goal, source } = row;
  const fields = source === "coach" ? row.fields : null;
  const course = goal.course;
  return <li className={styles.goal}>
    <div>
      <strong>{fields?.name || goalTitle(goal)}</strong>
      {source !== "note" && <div>{goal.sport !== "general" && `${sportName(goal.sport)} · `}{goalDates(goal)}</div>}
      {fields && <div>{[fields.distanceKm && goalDistance(fields.distanceKm, fields.kind), fields.target].filter(Boolean).join(" · ")}</div>}
      {goalDetails(goal).map(line => <div key={line}>{line}</div>)}
      {course && <div>{course.distance} · {distance(course.swimMetres, "swim")} swim, {course.rideKm} km ride, {course.runKm} km run
        {course.from === "the standard lengths of this distance" && " (standard distances)"}</div>}
      {source === "note" && <div>Goal from a training note</div>}
      {source === "ambiguous" && <div>Check for duplicate dates or missing details.</div>}
    </div>
    {source === "coach" ? <button aria-label={`Edit ${fields?.name || goal.title}`} onClick={() => edit(row)}>Edit</button>
      : source !== "note" && <Link href={`/app/settings/events${query}${source !== "ambiguous" && goal.date ? `&event=${goal.date}` : ""}`} prefetch={false}>
        {source === "ambiguous" ? "Check events" : "Edit in Events"}</Link>}
  </li>;
}

const sameMembers = (a: string[], b: string[]) => a.every(v => b.includes(v)) && b.every(v => a.includes(v));

export function sameGoalSource(original: GoalSnapshot, next: GoalSnapshot, row?: EditableGoal) {
  if (original.asOf !== next.asOf) return false;
  if (!row) return JSON.stringify(original.goals) === JSON.stringify(next.goals);
  const matches = next.goals.filter(g => g.source === "coach" && g.id === row.id);
  return matches.length === 1 && JSON.stringify(matches[0]) === JSON.stringify(row);
}

function samePreferences(edit: Extract<Edit, { kind: "preferences" }>, next: Live) {
  // The preferences command replaces all three lists. Never rebase just the
  // edited field onto a new version while carrying stale sibling values.
  const basis = ({ scope, state, athlete }: Live) => [
    scope, athlete.asOf, athlete.external, state.regularDays ?? state.available, state.daysConfirmed,
    state.delegated, state.reminders, state.reminderExpiry,
    ...(edit.section === "instruction" && edit.message !== undefined
      ? [state.messages[edit.message], reminderLines(state)[edit.message]] : []),
  ];
  return JSON.stringify(basis(edit.record)) === JSON.stringify(basis(next));
}

function PreferencesEditor({ edit, save, busy, stale }: {
  edit: Extract<Edit, { kind: "preferences" }>; save: (command: Preferences) => void; busy: boolean; stale: boolean;
}) {
  const { state, athlete } = edit.record;
  const regular = state.regularDays ?? state.available;
  const selected = usualDays(state);
  const [available, setAvailable] = useState(edit.section === "schedule" ? selected : regular);
  const [delegated, setDelegated] = useState(state.delegated);
  const index = edit.section === "instruction" ? edit.index : undefined;
  const original = index === undefined ? "" : state.reminders[index]!;
  const message = edit.section === "instruction" ? edit.message : undefined;
  const prefill = message === undefined ? original : reminderLines(state)[message]!;
  const [text, setText] = useState(prefill);
  const expires = state.reminderExpiry?.find(entry => entry.line === original)?.until ?? "";
  const [period, setPeriod] = useState<"ongoing" | "temporary">();
  const [endDate, setEndDate] = useState(expires);
  const until = period === "ongoing" ? "" : endDate;
  const periodChosen = message === undefined || period === "ongoing" || (period === "temporary" && endDate >= athlete.asOf);
  const value = text.trim();
  const duplicate = edit.section === "instruction" && value !== original && state.reminders.includes(value);
  const changed = edit.section === "instruction" ? periodChosen && !!value && (value !== original || expires !== until)
    : edit.section === "schedule" ? !sameMembers(available, selected) : !sameMembers(delegated, state.delegated);
  function submit(reminders: string[]) {
    if (message !== undefined && value === prefill)
      return save({ kind: "remember", keep: true, index: message, ...(until && { until }) });
    const reminderExpiry = (state.reminderExpiry ?? []).filter(entry => entry.line !== original);
    if (until && reminders.length >= state.reminders.length && reminders.includes(value)) reminderExpiry.push({ line: value, until });
    save({ kind: "preferences", available: sameMembers(available, regular) ? regular : days.filter(d => available.includes(d)),
      reminders, ...(edit.section === "instruction" && { reminderExpiry }),
      ...(message !== undefined && { fromMessage: message }),
      ...(edit.section === "schedule" && { confirmDays: true }),
      delegated: delegated.filter(sport => athlete.external.some(p => p.sport === sport)) });
  }
  return <form ref={trackEdits} onSubmit={e => {
    e.preventDefault();
    if (busy || stale || !changed || !available.length || duplicate) return;
    submit(edit.section !== "instruction" ? state.reminders : index === undefined
      ? [...state.reminders, value] : state.reminders.with(index, value));
  }}>
    {edit.section === "schedule" ? <>
      <Availability available={available} change={setAvailable} disabled={busy} />
      {!available.length && !!selected.length && <p role="alert">Choose at least one training day.</p>}
    </> : edit.section === "planner" ? athlete.external.map(program => {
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
      }) : <>
      <label>Instruction<textarea rows={4} value={text} disabled={busy} onChange={e => setText(e.target.value)} /></label>
      {duplicate && <p role="alert">This instruction is already saved.</p>}
      {message !== undefined && <fieldset className={styles.planner} disabled={busy}>
        <legend>How long should this apply?</legend>
        <div>
          <label><input type="radio" name="period" required checked={period === "ongoing"} onChange={() => setPeriod("ongoing")} />Ongoing</label>
          <label><input type="radio" name="period" required checked={period === "temporary"} onChange={() => setPeriod("temporary")} />Temporary</label>
        </div>
      </fieldset>}
      {(message === undefined || period === "temporary") && <label>{message === undefined ? "Until (optional)" : "Last day"}
        <input type="date" min={athlete.asOf} required={message !== undefined} value={endDate} disabled={busy} onChange={e => setEndDate(e.target.value)} />
      </label>}
      {until && until < athlete.asOf && <p role="alert">Choose today or a later date.</p>}
    </>}
    <div className={styles.actions}>
    <button className="cp-btn primary" disabled={busy || stale || !changed || duplicate || !available.length}>{edit.section === "instruction" && index === undefined ? "Save instruction" : "Save changes"}</button>
    {index !== undefined && <button className={styles.remove} type="button" disabled={busy || stale || !available.length}
      onClick={() => submit(state.reminders.filter((_, i) => i !== index))}>Forget instruction</button>}
    </div>
  </form>;
}

export function CoachProfile({ record, commit, refresh, section, origin, show, suggestion, rememberIndex, openPlan }: {
  record: Live; commit: (command: Preferences) => Promise<Live>; refresh: () => Promise<Live | undefined>;
  section: ProfileSection; origin: { href: string; label: string }; show: (section?: ProfileSection) => void;
  suggestion?: Live["suggestedGoal"];
  rememberIndex?: number; openPlan?: () => void;
}) {
  const query = `${origin.href.slice(origin.href.indexOf("?"))}&profile=${section}`;
  const heading = useRef<HTMLHeadingElement>(null);
  const root = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [edit, setEdit] = useState<Edit | undefined>(() =>
    section === "memory" && rememberIndex !== undefined && record.state.messages[rememberIndex]?.role === "athlete"
      ? { kind: "preferences", record, section: "instruction", message: rememberIndex } : undefined);
  const [saved, setSaved] = useState(false);
  const [direct] = useState(() => typeof window !== "undefined" && window.history.state?.coachBack === origin.href);
  const pendingGoal = useRef(suggestion && { suggestion, version: record.version, revision: record.revision });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [snapshot, setSnapshot] = useState<GoalSnapshot>();
  const [stale, setStale] = useState(false);
  const [restored, setRestored] = useState(false);
  const [attempt, reload] = useState(0);
  const [loadError, setLoadError] = useState("");
  useEffect(() => {
    if (section !== "goals") return;
    let current = true;
    goals().then(result => {
      if (!current) return;
      setLoadError(result.error ?? "");
      setSnapshot(result.snapshot);
      if (result.snapshot && pendingGoal.current && pendingGoal.current.version === record.version &&
        pendingGoal.current.revision === record.revision && suggestion) {
        setEdit({ kind: "goals", snapshot: result.snapshot, suggestion: pendingGoal.current.suggestion });
        pendingGoal.current = undefined;
      }
    }).catch(() => {
      if (!current) return;
      setSnapshot(undefined);
      setLoadError("Couldn’t load your goals.");
    });
    return () => { current = false; };
  }, [attempt, record.version, record.revision, section, suggestion]);
  useLayoutEffect(() => {
    if (!edit && opener.current?.isConnected) opener.current.focus();
    else {
      window.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    }
    if (!edit) opener.current = null;
  }, [edit]);
  function open(next: Edit) {
    setSaved(false);
    setRestored(false);
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setEdit(next);
  }
  async function reloadEditor() {
    if (busy || !edit) return;
    setBusy(true);
    try {
      const current = await refresh();
      if (!current || current.scope !== record.scope || current.reviewing || current.sync) {
        setError("Couldn’t refresh the record yet. Try again.");
        return;
      }
      if (edit.kind === "goals") {
        const latest = await goals();
        if (!latest.snapshot) {
          setError(latest.error);
          return;
        }
        setSnapshot(latest.snapshot);
        if (!sameGoalSource(edit.snapshot, latest.snapshot, edit.row) ||
          (edit.suggestion && (!suggestion || current.version !== record.version || current.revision !== record.revision))) {
          setError("The saved goal or suggestion changed. Copy any edits you want to keep, then cancel and reopen it.");
          return;
        }
        setEdit({ ...edit, snapshot: latest.snapshot });
      } else {
        if (!samePreferences(edit, current)) {
          setError("The saved preferences changed. Copy any edits you want to keep, then cancel and reopen them.");
          return;
        }
        setEdit({ ...edit, record: current });
      }
      setRestored(true);
      setError("");
      setStale(false);
    } catch {
      setError("Couldn’t reload your profile. Try again.");
    } finally { setBusy(false); }
  }
  function back() {
    if (busy || !mayDiscard(root.current)) return;
    if (!edit) return show(section === "home" || direct ? undefined : "home");
    if (stale) {
      setSnapshot(undefined);
      reload(n => n + 1);
      setStale(false);
    }
    setRestored(false);
    if (edit.kind === "goals" ? edit.suggestion : edit.section === "instruction" && edit.message !== undefined) return show();
    setEdit(undefined);
    setError("");
  }
  async function saveGoal(change: GoalChange) {
    if (busy || stale || edit?.kind !== "goals") return;
    setRestored(false);
    const { version } = edit.snapshot;
    if (record.reviewing || record.sync || version !== snapshot?.version || (edit.suggestion && !suggestion)) {
      setError("Your record changed. Reload to check your edits.");
      setStale(true);
      return;
    }
    if (change.action === "remove" && !confirm(`Remove “${edit.row?.fields.name}”?`)) return;
    setBusy(true);
    setError("");
    try {
      const result = await goals({ version, change });
      if (!result.snapshot) {
        setError(result.error);
        setStale(result.stale);
        return;
      }
      setSnapshot(result.snapshot);
      await refresh();
      setEdit(undefined);
      setSaved(true);
    } catch {
      setError("Couldn’t confirm the change. Check your goals before trying again.");
      setStale(true);
    } finally { setBusy(false); }
  }
  async function savePreferences(value: Preferences) {
    if (busy || stale || edit?.kind !== "preferences") return;
    setRestored(false);
    if (edit.record.scope !== record.scope || edit.record.version !== record.version || edit.record.revision !== record.revision) {
      setError("Your record changed. Reload to check your edits.");
      setStale(true);
      return;
    }
    const forget = value.kind === "preferences" && value.reminders.length < record.state.reminders.length;
    if (forget && !confirm("Forget this instruction?")) return;
    setBusy(true);
    setError("");
    try {
      await commit(value);
      if (edit.section === "instruction" && edit.message !== undefined) return show();
      setEdit(undefined);
      setSaved(true);
      if (edit.section === "instruction" && section !== "memory") show("memory");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t save changes.");
      setStale(true);
    } finally { setBusy(false); }
  }
  async function confirmNone() {
    if (busy || !confirm("Confirm that you have no pain or limitations affecting training?")) return;
    setBusy(true);
    setError("");
    try {
      const { version } = await requestLimits();
      await requestLimits({ version, change: { action: "confirmNone" } });
      await refresh();
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error && !(e instanceof TypeError || e instanceof SyntaxError) ? e.message : "Couldn’t confirm the change. Reload your profile.");
      await refresh();
    } finally { setBusy(false); }
  }
  const overview = <CoachRecord record={record} section={section} show={show} query={query} confirmNone={confirmNone}
    edit={target => open({ kind: "preferences", record, ...target })} />;
  const title = !edit ? profileSections[section] : edit.kind === "goals" ? edit.row ? "Edit goal" : "Add goal"
    : edit.section === "instruction" ? edit.index === undefined ? "Add instruction" : "Edit instruction"
    : edit.section === "planner" ? "Who plans my workouts" : "Usual training days";
  return <section ref={root} className={styles.profile} aria-labelledby="profile-heading"
    onKeyDown={e => { if (e.key === "Escape" && !e.defaultPrevented) void back(); }}>
    <div className={styles.top}>
      <button disabled={busy} onClick={back}><span aria-hidden="true">‹</span> {edit ? "Cancel" : section === "home" || direct ? origin.label : "My profile"}</button>
      <h1 id="profile-heading" tabIndex={-1} ref={heading}>{title}</h1>
    </div>
    <div hidden={!!edit} inert={busy}>
      {saved && openPlan && (record.state.pending || record.state.accepted) && <div className={styles.notice}>
        <span role="status">Changes saved</span><button onClick={openPlan}>Review my plan</button>
      </div>}
      {section === "goals" && <>
      <div className={styles.sectionHeading}>
        <Link href={`/app/settings/events${query}`} prefetch={false}>Manage events</Link>
        {snapshot && <button className="cp-btn primary" onClick={() => open({ kind: "goals", snapshot })}>Add goal</button>}
      </div>
      {loadError ? <><div role="alert">{loadError} <button onClick={() => reload(n => n + 1)}>Try again</button></div>
        <ul>{record.athlete.goals.toSorted(byGoalDate).map((goal, i) => <li className={styles.goal} key={i}>
          <div><strong>{goalTitle(goal)}</strong>{goalDates(goal)}{goalDetails(goal).map(line => <div key={line}>{line}</div>)}</div>
        </li>)}</ul></>
        : !snapshot ? <p role="status">Loading goals…</p>
        : snapshot.goals.length ? <ul>{snapshot.goals.toSorted((a, b) => byGoalDate(a.goal, b.goal)).map((row, i) => <Goal query={query} key={row.source === "coach" ? row.id : i} row={row}
          edit={row => open({ kind: "goals", snapshot, row })} />)}</ul> : <p>No goals yet.</p>}
      </>}
      {section === "availability" ? <Limits refresh={refresh} record={record} setBusy={setBusy} setSaved={setSaved}
        editPlanner={() => open({ kind: "preferences", record, section: "planner" })}>{overview}</Limits> : overview}
    </div>
    {edit && restored && <p role="status">Check your edits, then save.</p>}
    {edit?.kind === "goals" && <GoalEditor row={edit.row} suggestion={edit.suggestion} today={edit.snapshot.asOf} save={saveGoal} busy={busy} stale={stale}
      query={query} instruction={() => {
        if (mayDiscard(root.current, "sport")) open({ kind: "preferences", record, section: "instruction" });
      }} />}
    {edit?.kind === "preferences" && <PreferencesEditor edit={edit} save={savePreferences} busy={busy} stale={stale} />}
    {busy && <p role="status">{stale ? "Refreshing…" : "Saving…"}</p>}
    {error && <p role="alert" tabIndex={-1} ref={el => { el?.focus(); }}>{error}{stale && <> <button disabled={busy} onClick={reloadEditor}>Reload profile</button></>}</p>}
  </section>;
}
