import { Activity, useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { z } from "zod/v4";
import { actions, answerAction, booked, canReportSkip, changedGoals, changePreferences, completed, days, decide, evidence, isNextDraft, journal, labels, nextWeek,
  linkedWorkout, matchChoices, observations, openTrainingFile, outlookTime, outside, pastDay, planningState, recordResult, remainingConflict, rememberMessage, reminderLines, reply, respond,
  reviewAction, reviewBlocker, reviewReady, seasonConflict, sessionDate, skipped, thisWeeksApproval, total, workoutLink, type Journal, type Result, type ReviewMode, type Session } from "./training";
import { approvedBlock, prescribedMinutes, previousSets, weekChange, weekReview } from "./recall";
import { liftDose, loadableMaxes } from "./strength";
import { absenceText, distance, duration, fullDate, goalDates, goalDetails, limitText, setDetails, sportName, stamp, workoutInstructions, workoutSteps } from "./record";
import { CoachText } from "./CoachText";
import { draftFits, draftFor, hasInput, startDraft, workoutDraft, type WorkoutDraft } from "./execution";
import { WorkoutForm } from "./WorkoutForm";
import type { Request } from "./head-coach";
import { InterruptedConsultation, type Command, type Live } from "./live";
import { example, walkthrough } from "./sample";
import "./style.css";

// `workout` is the unsaved workout. It stays outside the journal, so no request carries it.
const saved = z.strictObject({ athlete: evidence, state: journal, sample: z.boolean(), workout: workoutDraft.optional() });
type Saved = z.infer<typeof saved>;
const localKey = "head-coach.private.v1";
type Connection = Live & {
  commit: (command: Command) => Promise<Live>;
  CopyWorkout: ComponentType<{ text: string; buttonClass: string }>;
  Link: ComponentType<{ href: string; className: string; children: string }>;
  disconnected: boolean;
  page: Page;
  navigate: (page: Page) => void;
  Header: ComponentType<CoachHeaderProps>;
  renderProfile: (close: () => void) => ReactNode;
};
const demo = (): Saved => ({ athlete: example, state: walkthrough(), sample: true });
const pages = ["Today", "Coach", "Training"] as const;
export type Page = typeof pages[number];
export type CoachHeaderProps = {
  page: Page; navigate: (page: Page) => void; openRecord: () => void; busy: boolean; pending: boolean;
};
const time = (n: number | null, estimated = false) => n === null ? "Time unknown" : `${estimated ? "~" : ""}${n} min`;
export const observedTime = (s: Saved["athlete"]["history"][number]) => time(s.minutes, s.mayBeSetSpan);
function reservedTime(reserved: ReturnType<typeof total>["reserved"]) {
  return reserved.length > 0 && <p>Reserved: {reserved.map(r => `${sportName(r.sport)} ${duration(r.minutes)}`).join(" · ")}</p>;
}
function loggedTime(review: ReturnType<typeof weekReview>) {
  if (!review.observed.length && review.sessions.length && review.sessions.every(s => s.status === "unknown")) return "Unreported";
  const logged = duration(review.recordedMinutes, review.observed.some(s => s.mayBeSetSpan));
  if (!review.untimed) return logged;
  return review.recordedMinutes ? `${logged} + ${review.untimed} untimed` : time(null);
}
const requestPlan = "Build my season around my goals. Give me the first week of workouts and explain the trade-offs.";
const actionNames = { discuss: "Discuss", plan: "Plan season", adjust: "Adjust plan", next: "Next week" };
const lines = (value: string) => value.split("\n").map(r => r.trim()).filter(Boolean);

export function Availability({ available, change, disabled, elapsed = [] }: {
  available: Journal["available"]; change: (days: Journal["available"]) => void; disabled?: boolean;
  elapsed?: Journal["available"];
}) {
  return <div className="choices availability" role="group" aria-label="Available days">{days.map(day =>
    <button type="button" key={day} disabled={disabled || elapsed.includes(day)} aria-pressed={!elapsed.includes(day) && available.includes(day)}
      onClick={() => change(available.includes(day) ? available.filter(d => d !== day) : [...available, day])}>{day}</button>)}</div>;
}

function Lifts({ lifts, prior, showMissing }: { lifts: Session["lifts"]; prior?: { athlete: Saved["athlete"]; date: string } | undefined; showMissing?: boolean }) {
  return lifts && <ul className="lifts" aria-label="Lifts">{lifts.map(l => {
    const last = prior && previousSets(prior.athlete, prior.date, l.exercise);
    return <li key={l.exercise}>
      <strong>{l.exercise}</strong>
      <span><b>{liftDose(l)} · {l.kg} kg</b><small>{l.percent}% of {l.maxKg} kg 1RM</small></span>
      {last && <details><summary>Previous sets · {fullDate(last.date)}</summary>
        <ol>{last.sets.map((set, i) => <li key={i}>{setDetails(set)}</li>)}</ol>
      </details>}
      {!last && showMissing && <small>No previous sets found</small>}
    </li>;
  })}</ul>;
}

function WorkoutNote({ saved, busy, save }: { saved: string | undefined; busy: boolean; save: (value: string | null) => void }) {
  const [value, setValue] = useState(saved ?? "");
  const note = value.trim();
  return <details>
    <summary>{saved ? "Edit workout note" : "Add workout note"}</summary>
    <form onSubmit={event => { event.preventDefault(); save(note); }}>
      <label>How did it feel?<textarea rows={2} maxLength={1200} value={value} onChange={e => setValue(e.target.value)} required disabled={busy} /></label>
      <div className="line">
        <button disabled={busy || !note || note === saved}>Save note</button>
        {saved && <button type="button" disabled={busy} onClick={() => save(null)}>Remove note</button>}
      </div>
    </form>
  </details>;
}

function Workout({ item, logged, save, discuss, busy, live, matched, date, draft, begin, change, frozen }: {
  item: Session; logged: Result | undefined; save: (entry: Result) => void; discuss: (() => void) | undefined; busy: boolean; live: Connection | undefined;
  date: string;
  matched: ReturnType<typeof linkedWorkout>;
  draft: WorkoutDraft | undefined; begin: (skipping: boolean) => void; change: (draft: WorkoutDraft | undefined) => void; frozen: boolean;
}) {
  const done = draft?.checked ?? [];
  const logging = !!draft && !draft.skipping;
  const missed = live && skipped(live.state, item);
  const Title = live ? "h2" : "h1";
  return <article className="workout cp-card">
    <Title>{item.title}</Title>
    <div className="line">
      <div className="duration">{matched?.minutes === null ? <small>Time unknown</small> :
        <>{matched?.mayBeSetSpan && "~"}{matched?.minutes ?? logged?.minutes ?? item.minutes}<small> min{item.title !== labels[item.sport] && ` · ${labels[item.sport]}`}</small></>}</div>
      <span>{matched ? "Logged" : missed ? "Skipped" : logged ? (logged.minutes ? "Completed" : "Skipped") : logging ? `${done.length} of ${item.steps.length} steps` : "Planned"}</span>
    </div>
    {matched && <strong>Planned workout · {time(item.minutes)}</strong>}
    <p>{item.purpose}</p>
    <div className="segments" aria-hidden="true">{item.steps.map((_, i) =>
      <i key={i} style={{ flexGrow: item.stepMinutes?.[i] ?? 1 }}
        data-done={logged ? logged.checked?.includes(i) : logging && done.includes(i)} />)}</div>
    <Lifts lifts={item.lifts} prior={live && !matched && !missed ? { athlete: live.athlete, date } : undefined} />
    <ol className="steps" data-timed={!logging && !!item.stepMinutes}>{workoutSteps(item).map(({ step, range }, i) => <li key={i}>
      {logging ? <label><input type="checkbox" checked={done.includes(i)} disabled={frozen}
        onChange={e => change({ ...draft, checked: e.target.checked ? [...done, i] : done.filter(n => n !== i) })} />
        {range ? `${range} · ${step}` : step}</label>
        : <><span>{range ?? String(i + 1).padStart(2, "0")}</span>{step}</>}
    </li>)}</ol>
    {live ? ((!matched && !missed) || discuss) && <div className="line workout-actions"
      onFocus={e => { if (e.target.matches(":focus-visible")) e.target.scrollIntoView({ block: "nearest" }); }}>
      {!matched && !missed && item.id && !workoutLink(live.state, item) &&
        <live.Link className="cp-btn primary" href={`/app/coach/workout/${item.id}?from=coach`}>View workout</live.Link>}
      {!busy && !live.sync && !live.state.pending && !missed && !workoutLink(live.state, item) &&
        date >= live.athlete.asOf && !live.athlete.limitations.length && <live.CopyWorkout buttonClass="cp-btn" text={workoutInstructions(date, item)} />}
      {discuss && <button className="cp-btn" onClick={discuss}>Discuss workout</button>}
    </div> : logged ? <>
      {logged.effort && <p>Workout effort {logged.effort}/10</p>}
      {logged.sets.length > 0 && <ol className="logged" aria-label="Logged sets">{logged.sets.map((set, i) =>
        <li key={i}><div><strong>{set.exercise}</strong><span>{setDetails(set)}</span></div></li>)}</ol>}
      {logged.feedback && <p>{logged.feedback}</p>}
      <button className="primary" onClick={discuss}>Review with Coach</button>
    </> : draft ? <WorkoutForm draft={draft} change={change} save={save} busy={busy} frozen={frozen}
      cancel={() => { if (!hasInput(draft) || confirm("Discard this unsaved workout?")) change(undefined); }} /> : <>
      <button className="primary" disabled={frozen} onClick={() => begin(false)}>Start workout</button>
      <div className="line"><button onClick={discuss}>Discuss workout</button>
        <button disabled={frozen} onClick={() => begin(true)}>Skip workout</button></div>
    </>}
  </article>;
}

function Goals({ goals, detailed = false }: { goals: Saved["athlete"]["goals"]; detailed?: boolean }) {
  return <>{goals.map((g, i) => <div className="goal" key={i}>
    <strong>{g.title}</strong><span>{goalDates(g)}</span>
    {detailed && goalDetails(g).map(line => <small key={line}>{line}</small>)}
  </div>)}</>;
}

function Profile({ data, canConsult, close, change }: { data: Saved; canConsult: boolean; close: () => void; change: (data: Saved) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const { state } = data;
  const [athlete, setAthlete] = useState(data.athlete);
  const [delegated, setDelegated] = useState(state.delegated);
  const [reminders, setReminders] = useState(state.reminders.join("\n"));
  const [preferences, setPreferences] = useState(athlete.preferences.join("\n"));
  const [available, setAvailable] = useState(state.regularDays ?? state.available);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const maxes = loadableMaxes(athlete.maxes);
  return <dialog ref={dialog} onCancel={close} aria-label="Training record">
    <div className="line"><h2>Training record</h2><button onClick={close}>Close</button></div>
    <p>{!athlete.live && (data.sample ? "Sample athlete · " : "Imported snapshot · ")}{athlete.history.length} sessions through {fullDate(athlete.asOf)}</p>
    <p>{!athlete.live ? "Stored in this browser. New messages go to the local model."
      : canConsult ? "Azure reviews your training and messages." : "Coaching is off."}</p>
    {!athlete.live && <label>Import record or proposal
      <input type="file" accept=".json" onChange={async e => {
        const file = e.target.files?.[0];
        if (!file) return;
        e.target.value = "";
        try {
          const next = openTrainingFile(JSON.parse(await file.text()));
          if ((!data.sample || state.messages.length || state.results.length || data.workout) &&
            !confirm(data.workout && hasInput(data.workout) ? "Replace the current local record, including your plan, logs and unsaved workout?"
              : "Replace the current local record, including your plan and logs?")) return;
          change({ ...next, sample: false });
        } catch (e) {
          setError(e instanceof Error && !(e instanceof z.ZodError || e instanceof SyntaxError)
            ? e.message : "Choose a valid Head Coach record or proposal.");
        }
      }} />
    </label>}
    {error && <p role="alert">{error}</p>}
    <h3>Goals</h3>
    <Goals goals={athlete.goals} detailed />
    {athlete.live && athlete.goals.some(g => g.eventRecord) && <a href="/app/settings/events">Edit events</a>}
    {(athlete.limits.length > 0 || athlete.absences.length > 0) && <details><summary>Session limits and absences</summary>
      {athlete.limits.map((l, i) => <p key={`limit-${i}`}>{limitText(l)}</p>)}
      {athlete.absences.map((a, i) => <p key={`absence-${i}`}>Unavailable: {absenceText(a)}</p>)}
    </details>}
    {(maxes.length > 0 || athlete.live) && <details><summary>Main lift 1RMs</summary>
      {maxes.length > 0 ? <ul className="lifts">{maxes.map(m => <li key={m.exercise}><b>{m.exercise}</b><span>{m.kg} kg</span></li>)}</ul>
        : <p>No usable saved 1RM</p>}
      {athlete.live && <a href="/app/settings/training-maxes">Edit training maxes</a>}
    </details>}
    {athlete.external.length > 0 && <h3>Planned elsewhere</h3>}
    {athlete.external.map((p, i) => <div key={p.sport}>
      <label className="check"><input type="checkbox" checked={delegated.includes(p.sport)}
        onChange={e => setDelegated(e.target.checked ? [...delegated, p.sport] : delegated.filter(s => s !== p.sport))} />
        Let Coach plan: {sportName(p.sport)}</label>
      {athlete.live && !delegated.includes(p.sport) && <p>
        {p.days.length > 0 && `${p.days.join(", ")} · `}{p.minutes === null ? "Weekly time unknown" : `${time(p.minutes)} a week`}
      </p>}
      {!athlete.live && !delegated.includes(p.sport) && <label>{sportName(p.sport)} · {p.days.join(", ")} weekly minutes
        <input type="number" min="1" value={p.minutes ?? ""} onChange={e => setAthlete({ ...athlete,
          external: athlete.external.map((entry, n) => n === i ? { ...entry, minutes: Number(e.target.value) || null } : entry) })} /></label>}
    </div>)}
    {!athlete.live && data.athlete.bookings.map((b, i) => b.minutes === null && <label key={i}>{b.title} · {stamp(b.date)} minutes
      <input type="number" min="1" value={athlete.bookings[i]?.minutes ?? ""} onChange={e => setAthlete({ ...athlete,
        bookings: athlete.bookings.map((entry, n) => n === i ? { ...entry, minutes: Number(e.target.value) || null } : entry) })} /></label>)}
    <h3>Usual training days</h3>
    <Availability available={available} change={setAvailable} />
    <label>Remember for future plans<textarea rows={reminders.includes("\n") ? 5 : 3} value={reminders} onChange={e => setReminders(e.target.value)} /></label>
    <button className="cp-btn primary" disabled={!available.length} onClick={() => {
      if (!evidence.safeParse(athlete).success) return setError("Enter whole minutes greater than zero.");
      if (!athlete.live && athlete.weeklyLimit && athlete.external.some(p => !delegated.includes(p.sport) && !p.minutes))
        return setError("Enter weekly minutes for outside workouts or let Coach plan them.");
      const updates = { available, delegated: delegated.filter(s => athlete.external.some(p => p.sport === s)),
        reminders: reminders === state.reminders.join("\n") ? state.reminders : lines(reminders) };
      const changed = available !== (state.regularDays ?? state.available) || delegated !== state.delegated ||
        reminders !== state.reminders.join("\n") || preferences !== athlete.preferences.join("\n") || athlete !== data.athlete;
      if (changed && state.pending && !confirm("Discard the proposal and save these preferences?")) return;
      const edited = preferences === athlete.preferences.join("\n") ? athlete : { ...athlete, preferences: lines(preferences) };
      change({ ...data, athlete: edited, state: changed ? changePreferences(state, updates) : state });
    }}>Save preferences</button>
    <details><summary>Imported preferences and limits</summary>
      <p>Weekly limit: {athlete.weeklyLimit === null ? "Not set" : time(athlete.weeklyLimit)}</p>
      {athlete.limitations.map((p, i) => <p key={i}>{p}</p>)}
      <label>Imported preferences<textarea rows={5} readOnly={!!athlete.live} value={preferences} onChange={e => setPreferences(e.target.value)} /></label></details>
    <details><summary>Recent training</summary>{athlete.history.slice(-20).reverse().map((s, i) =>
      <p key={i}>{stamp(s.date)} · {sportName(s.sport)} · {observedTime(s)}{s.metres ? ` · ${distance(s.metres)}` : ""}</p>)}</details>
    {!athlete.live && <button onClick={() => { if (confirm(data.workout && hasInput(data.workout)
      ? "Clear this browser’s training record, including your unsaved workout, and return to the sample?"
      : "Clear this browser’s training record and return to the sample?")) change(demo()); }}>Reset to sample</button>}
  </dialog>;
}

function init(live?: Live) {
  if (live) return { source: null, record: { athlete: live.athlete, state: live.state, sample: false } };
  try {
    const source = localStorage.getItem(localKey);
    return { source, record: source === null ? demo() : saved.parse(JSON.parse(source)) };
  } catch {
    return null;
  }
}

export function App({ live }: { live?: Connection }) {
  const [initial] = useState(() => init(live));
  if (!initial) return <main><h1>Can’t open your training record</h1>
    <p>Check browser storage and reload. Reset only if you want to discard the saved plan and workouts.</p>
    <button onClick={() => {
      if (!confirm("Delete the local training record?")) return;
      try { localStorage.removeItem(localKey); location.reload(); }
      catch { alert("Browser storage is unavailable. Check the site’s storage permissions."); }
    }}>Reset to sample</button></main>;
  return <Coach initial={initial} live={live} />;
}

function Coach({ initial, live }: { initial: NonNullable<ReturnType<typeof init>>; live: Connection | undefined }) {
  const [local, setData] = useState<Saved>(initial.record);
  const data: Saved = live ? { athlete: live.athlete, state: live.state, sample: false } : local;
  const { state, athlete, sample } = data;
  const remembered = reminderLines(state).map((line, i) => !state.messages[i]?.withdrawn && state.reminders.includes(line));
  const [simulationPage, setPage] = useState<Page>("Today");
  const page = live?.page ?? simulationPage;
  const [selection, selectDay] = useState<{ week: string; asOf: string; day: Session["day"] } | undefined>(() =>
    initial.record.workout && { week: state.week, asOf: athlete.asOf, day: initial.record.workout.session.day });
  const [profile, setProfile] = useState(false);
  const [question, setQuestion] = useState("");
  const [answerDraft, setAnswerDraft] = useState<{ key: string; text: string; open: boolean }>();
  // A refresh can replace a question, even with the same wording after an answer on another device.
  const promptKey = state.question && JSON.stringify([state.question.week, state.question.action, state.question.text, state.answers.length]);
  const activeAnswer = answerDraft?.key === promptKey ? answerDraft : undefined;
  const answer = activeAnswer?.text ?? "";
  const [sending, setBusy] = useState(false);
  const busy = sending || !!live?.reviewing;
  const canConsult = !live || live.canConsult;
  const [error, setError] = useState("");
  const [action, setAction] = useState<Request["action"]>("discuss");
  const [selectedDays, setAvailable] = useState<Journal["available"]>();
  const available = selectedDays ?? planningState(state, action, undefined, athlete).available;
  const [interrupted, setInterrupted] = useState<InterruptedConsultation>();
  if (interrupted && live && !live.disconnected && !live.reviewing) {
    setInterrupted(undefined);
    if (!interrupted.answeredBy(live)) setError(interrupted.message);
    else if (question === interrupted.intent.question && action === interrupted.intent.action) {
      setQuestion("");
      setAction("discuss");
    }
  }
  const conversationEnd = useRef<HTMLDivElement>(null);
  const latestReply = useRef<HTMLDivElement>(null);
  const followUp = useRef<HTMLDivElement>(null);
  const current = state.accepted;
  const draft = state.pending;
  const plan = draft ?? current;
  const upcoming = isNextDraft(state, athlete);
  const preview = upcoming ? planningState(state, "adjust", undefined, athlete) : state;
  const resuming = !!current && !!live && nextWeek(state) <= athlete.asOf;
  const thisWeek = thisWeeksApproval(state, athlete);
  const earlier = thisWeek && !(selection?.week === state.week && selection.asOf === athlete.asOf);
  const todayWeek = earlier ? thisWeek.week : resuming ? nextWeek(state, athlete) : state.week;
  const todayPlan = earlier ? thisWeek.plan : resuming ? null : current;
  const day = selection?.week === todayWeek && selection.asOf === athlete.asOf ? selection.day
    : days.find(d => sessionDate(todayWeek, d) === live?.athlete.asOf) ?? "Mon";
  const setDay = (day: Session["day"]) => selectDay({ week: todayWeek, asOf: athlete.asOf, day });
  const messageWeek = action === "next" && !current ? state.week : planningState(state, action, undefined, athlete).week;
  const requestNext = resuming ? "Review my training since the last plan and plan the rest of this week."
    : "Review how this week went and plan next week. What should change and why?";
  const nextLabel = resuming ? "Plan this week" : "Plan next week";
  const conflict = current && seasonConflict(athlete, preview, current.phases, changedGoals(athlete, state, preview.week));
  const block = plan && !plan.revision && approvedBlock(athlete, preview, plan);
  const prior = upcoming && preview.archive.at(-1);
  const comparison = prior && weekReview(prior, athlete, state);
  const unlogged = current?.sessions.filter(s => !completed(state, s) && !skipped(state, s) && !linkedWorkout(athlete, state, state.week, s)).length ?? 0;
  const date = sessionDate(todayWeek, day);
  const previous = useRef(initial.source);
  // The record as last written, for writes that resume after an await.
  const latest = useRef(initial.record);
  const [stale, setStale] = useState(false);
  const workout = data.workout;
  const liveWork = observations(athlete, todayWeek);
  const held = booked(athlete, todayWeek);
  const bookingTitle = (b: (typeof held)[number]) => live && b.sport === "swim" && b.id
    ? <a href={`/app/swim/${b.id}`}>{b.title}</a> : b.title;
  const external = outside(athlete, state);
  const needsTime = athlete.weeklyLimit !== null && total(athlete, state, { sessions: [] }).unknown;
  const due = canConsult && !busy && !workout && reviewReady(state, athlete);
  const blocked = due && reviewBlocker(state, athlete);
  const warning = earlier && page === "Today" ? thisWeek.warning
    : current && !resuming && !blocked && page !== "Coach" && (page === "Today" || !draft)
      && (remainingConflict(athlete, state, current) ?? (due && page === "Today" && conflict));
  const summary = plan && total(athlete, preview, plan);
  const weekly = live && draft && summary ? weekChange(athlete, preview.week, summary) : undefined;
  const unfinished = !!live && sessionDate(state.week, "Sun") >= athlete.asOf;
  const navigate = (next: Page) => {
    if (live) live.navigate(next);
    else setPage(next);
    window.scrollTo(0, 0);
  };
  const embedded = !!live;
  useEffect(() => {
    if (page !== "Coach") return;
    if (!embedded) conversationEnd.current?.scrollIntoView({ block: "nearest" });
    else {
      // Scroll only the conversation, never the app header or composer.
      const thread = conversationEnd.current?.parentElement;
      if (thread && state.messages.length) {
        const reply = latestReply.current;
        thread.scrollTop = reply && !busy
          ? thread.scrollTop + reply.getBoundingClientRect().top - thread.getBoundingClientRect().top - 8
          : thread.scrollHeight;
      }
    }
  }, [page, state.messages.length, busy, embedded]);
  useEffect(() => {
    if (state.question && !busy) followUp.current?.scrollIntoView({ block: "nearest" });
  }, [state.question, busy]);
  useEffect(() => {
    if (live) return;
    const changed = () => { if (localStorage.getItem(localKey) !== previous.current) setStale(true); };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [live]);
  function saveLocal(next: Journal, record: Saved = data) {
    try {
      if (live) throw Error("Save this change from your signed-in journal.");
      if (previous.current !== localStorage.getItem(localKey)) {
        setStale(true);
        throw Error("This record changed in another tab. Reload before saving.");
      }
      const valid = saved.parse({ ...record, state: next });
      const serialized = JSON.stringify(valid);
      localStorage.setItem(localKey, serialized);
      previous.current = serialized;
      latest.current = valid;
      setData(valid);
      setError("");
      return true;
    } catch (e) {
      setError(e instanceof z.ZodError ? "Check the entered workout details." : e instanceof Error ? e.message : "Couldn’t save. Try again.");
      return false;
    }
  }
  const writeWorkout = (next: WorkoutDraft | undefined) => saveLocal(state, { ...data, workout: next });
  function begin(item: Session, skipping: boolean) {
    if (workout && hasInput(workout) &&
      !confirm(`Discard your unsaved ${workout.session.title} workout from ${workout.session.day}?`)) return;
    writeWorkout(startDraft(state.week, item, skipping));
  }
  async function change(command: Command, updated?: Saved) {
    if (busy) return;
    if (!live) {
      if (updated && saveLocal(updated.state, updated)) return updated.state;
      return;
    }
    setBusy(true);
    try {
      const next = await live.commit(command);
      setError("");
      return next.state;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t save the change.");
      return undefined;
    } finally { setBusy(false); }
  }
  function selectMode(mode: Request["action"]) {
    deferAnswer();
    setAction(mode);
    setAvailable(undefined);
  }
  function ask(mode: Request["action"], prompt: string) {
    selectMode(mode);
    setQuestion(prompt);
    navigate("Coach");
  }
  async function send(mode: ReviewMode = "manual", record = data) {
    const automatic = mode === "automatic";
    const line = automatic ? "Review the latest results." : mode === "answer" ? answer : question;
    if (!canConsult || busy || stale || !line.trim()) return;
    setBusy(true);
    setError("");
    try {
      const active = record.state;
      const target = automatic ? reviewAction(active, record.athlete) : mode === "answer" ? answerAction(active, record.athlete) : action;
      const selected = mode === "manual" ? available : planningState(active, target, undefined, record.athlete).available;
      const intent = { available: selected, question: line, action: target, mode };
      if (live) await live.commit({ kind: "consult", ...intent, ...(automatic && { requestedReview: true as const }) });
      else {
        const response = await fetch("/consult", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ athlete: record.athlete, state: active, ...intent }), signal: AbortSignal.timeout(380_000) });
        const body = await response.json();
        if (!response.ok) throw Error(body.error || "The Coach couldn’t finish. Try again.");
        const next = respond(record.athlete, active, line, reply.parse(body), target, selected, mode);
        if (!saveLocal(next, { ...record, workout: latest.current.workout })) return;
      }
      if (!automatic) {
        if (mode === "answer") setAnswerDraft(undefined);
        else { setQuestion(""); setAction("discuss"); }
      }
    } catch (e) {
      if (e instanceof InterruptedConsultation) setInterrupted(e);
      else setError(e instanceof z.ZodError ? "The Coach returned an incomplete answer." : e instanceof Error ? e.message : "Couldn’t reach the Coach.");
    } finally { setBusy(false); }
  }
  function log(entry: Result) {
    const next = recordResult(state, entry);
    const record = { athlete, sample, state: next };
    if (saveLocal(next, record) && reviewReady(next, athlete) && !reviewBlocker(next, athlete)) void send("automatic", record);
  }
  function answerPrompt() {
    if (promptKey) setAnswerDraft({ key: promptKey, text: answer, open: true });
    navigate("Coach");
  }
  function deferAnswer() {
    if (activeAnswer) setAnswerDraft({ ...activeAnswer, open: false });
  }
  const Title = live ? "h2" : "h1";
  const intro = <section className="workout cp-card">
    <Title>{canConsult ? "Plan your first week" : "Training goals"}</Title>
    <p>{athlete.history.length} recorded sessions through {stamp(athlete.asOf)} {athlete.asOf.slice(0, 4)}</p>
    <Goals goals={athlete.goals} />
    {needsTime ? <button className="cp-btn primary" onClick={() => setProfile(true)}>Review training time</button>
      : canConsult && <button className="cp-btn primary" onClick={() => ask("plan", requestPlan)}>Plan with Coach</button>}
  </section>;
  const review = draft && <button className="cp-btn primary review" onClick={() => navigate("Training")}>Review proposed plan</button>;
  function unmatched(week: string, items: Session[]) {
    const matched = new Set(items.map(s => linkedWorkout(athlete, state, week, s)));
    return observations(athlete, week).filter(work => !matched.has(work));
  }
  function match(week: string, item: Session) {
    const sessionId = item.id;
    if (!live || !sessionId) return null;
    const actual = linkedWorkout(athlete, state, week, item);
    const choices = matchChoices(athlete, state, week, item);
    const linked = workoutLink(state, item);
    const comparisonText = actual && page !== "Today" && `Logged: ${observedTime(actual)} · Planned: ${time(item.minutes)}`;
    const confirmMatch = (ref: string | null) => {
      if (linked?.feedback) {
        if (!confirm(draft ? "Unlink this workout, remove its note and discard the proposal?" : "Unlink this workout and remove its note?")) return;
      } else if (draft && !confirm("Discard the proposal and update the workout match?")) return;
      void change({ kind: "match", sessionId, ref });
    };
    const note = (feedback: string | null) => {
      if (draft && !confirm("Discard the proposal and update the workout note?")) return;
      void change({ kind: "feedback", sessionId, feedback });
    };
    if (linked) return <div className="matched">
      <div className="line">
        <span>{actual ? `Matched · ${stamp(actual.date)}${actual.time ? ` · ${actual.time}` : ""}` : "Match needs review"}</span>
        <button disabled={busy} onClick={() => confirmMatch(null)}>Unlink</button>
      </div>
      {actual && (actual.metres !== undefined || actual.effort !== undefined || actual.sets?.length ? <details>
        <summary>{comparisonText || "Logged details"}</summary>
        {actual.metres !== undefined && <p>{distance(actual.metres)}</p>}
        {actual.effort !== undefined && <p>Workout effort · {actual.effort}/10</p>}
        {actual.sets?.map((set, i) => <p key={i}><strong>{set.exercise}</strong> · {setDetails(set)}</p>)}
      </details> : comparisonText && <p>{comparisonText}</p>)}
      {linked.feedback && <p>{linked.feedback}</p>}
      {actual && <WorkoutNote key={JSON.stringify([sessionId, linked.refs, linked.feedback])} saved={linked.feedback} busy={busy} save={note} />}
    </div>;
    const mark = (reason: string | null) => {
      if (draft && !confirm("Discard the proposal and update the workout?")) return;
      void change({ kind: "skip", sessionId, reason });
    };
    const missed = skipped(state, item);
    if (missed) return <div className="line">
      <div>{week !== state.week && <strong>Skipped</strong>}{missed.reason && <p>{missed.reason}</p>}</div>
      <button disabled={busy} onClick={() => mark(null)}>Undo skip</button>
    </div>;
    return <>{choices.length > 0 && <details className="match"><summary>Match a logged workout</summary>
      {choices.map((work, index) => {
        const ref = work.refs?.[0];
        return ref && <button key={ref} disabled={busy} onClick={() => confirmMatch(ref)}>
          {stamp(work.date)} · {work.time ?? `Workout ${index + 1}`} · {observedTime(work)}{work.metres ? ` · ${distance(work.metres)}` : ""}
        </button>;
      })}
    </details>}
      {canReportSkip(athlete, state, week, item) && <details key={sessionId}>
        <summary>Mark as skipped</summary>
        <form onSubmit={event => {
          event.preventDefault();
          mark(String(new FormData(event.currentTarget).get("reason") ?? ""));
        }}>
          <label>Reason (optional)<textarea name="reason" rows={2} maxLength={1200} disabled={busy} /></label>
          <button disabled={busy}>Save skipped workout</button>
        </form>
      </details>}
    </>;
  }
  const schedule = (items: Session[], details: boolean) => days.map(d => {
    const view = details ? preview : state;
    const week = details ? preview.week : todayWeek;
    const sessions = items.filter(s => s.day === d);
    const additional = unmatched(week, items).filter(w => w.date === sessionDate(week, d));
    const fixed = booked(athlete, week).filter(b => b.date === sessionDate(week, d));
    const elsewhere = external.filter(p => p.days.includes(d));
    if (!details && !todayPlan && !additional.length && !fixed.length && !elsewhere.length) return null;
    return <section className="row" key={d}>
      <strong>{d}<small>{stamp(sessionDate(week, d))}</small></strong>
      <div>{!sessions.length && !additional.length && !fixed.length && !elsewhere.length &&
        <span>{pastDay(athlete, week, d) ? "No log" : "Rest"}</span>}
        {additional.map((s, i) => <p key={i}>{sportName(s.sport)} · {observedTime(s)} · Logged</p>)}
        {elsewhere.map(p => <p key={p.sport}>{sportName(p.sport)} · Planned elsewhere</p>)}
        {fixed.map((b, i) => <p key={i}>{bookingTitle(b)} · {b.minutes ? `~${time(b.minutes)}` : time(null)} · Booked</p>)}
        {sessions.map((s, i) => {
          const result = completed(view, s);
          const actual = linkedWorkout(athlete, state, week, s);
          const title = `${s.title} · ${actual ? observedTime(actual) : time(result?.minutes ?? s.minutes)}${actual ? " · Logged" : skipped(state, s) ? " · Skipped" : result ? result.minutes ? " · Done" : " · Skipped" : ""}`;
          return details ? <div key={i}><details className="session-review"><summary>{title}</summary><p>{s.purpose}</p><Lifts lifts={s.lifts} showMissing={!!live && !!draft}
              prior={live && draft ? { athlete: live.athlete, date: sessionDate(week, s.day) } : undefined} />
            <ol className="steps" data-timed={!!s.stepMinutes}>
              {workoutSteps(s).map(({ step, range }, n) => <li key={n}><span>{range ?? String(n + 1).padStart(2, "0")}</span>{step}</li>)}
            </ol></details>
            {!draft && match(week, s)}</div>
            : <button key={i} onClick={() => { setDay(d); navigate("Today"); }}>{title}</button>;
        })}</div>
    </section>;
  });
  // Keep the composer mounted without showing the last record during a connection failure.
  if (live?.disconnected) return null;
  const alert = stale ? <div className="error" role="alert">This record changed in another tab.<button onClick={() => location.reload()}>Reload</button></div>
    : error && <div className="error" role="alert">{error}<button onClick={() => setError("")}>Dismiss</button></div>;
  const Content = live ? "div" : "main";
  return <>
    {live ? <live.Header page={page} pending={!!draft} busy={busy} openRecord={() => setProfile(true)}
      navigate={next => {
        if (next === "Today") selectDay(undefined);
        navigate(next);
      }} /> : <header><div className="bar"><div className="brand"><svg aria-hidden="true" viewBox="0 0 36 30"><path d="M2 25 13 5M12 25 23 5M22 25 33 5" fill="none" stroke="currentColor" strokeWidth="5"/></svg>Head Coach</div>
      <nav>{pages.map(p => <button key={p} aria-current={p === page ? "page" : undefined} onClick={() => navigate(p)}>{p}{p === "Training" && draft && <i />}</button>)}</nav>
      <button disabled={busy} className="profile" onClick={() => setProfile(true)}>{sample ? "Sample athlete" : "My record"} <svg width="14" height="12" aria-hidden="true" viewBox="0 0 16 12"><path d="M3 4l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2"/></svg></button>
    </div></header>}
    <Content className={live ? "head-coach" : undefined}>
      {!live && (!sample || state.messages.length > 0 || page === "Coach") &&
        <p className="trial">Simulation only. Don’t train from these recommendations.</p>}
      {live && !canConsult && <p role="status">Coaching is unavailable.</p>}
      {page !== "Coach" && alert}
      {busy && page !== "Coach" && <p role="status">{canConsult ? "Reviewing training…" : "Saving…"}</p>}
      {warning && <p role="status">{warning}</p>}
      {due && (blocked ? <p role="status">{blocked.untimed
        ? `${sportName(blocked.untimed.sport)} · ${blocked.untimed.date ? fullDate(blocked.untimed.date) : "Planned elsewhere"}. ${blocked.message}`
        : blocked.message}</p>
        : <button onClick={() => void send("automatic")}>Review training</button>)}
      {canConsult && state.question && page !== "Coach" && <div className="follow-up" ref={followUp} role="status">
        <strong>{state.question.text}</strong><button disabled={busy} onClick={answerPrompt}>Answer coach</button>
      </div>}
      <Activity mode={page === "Today" ? "visible" : "hidden"}><div className="spread">
        <section>
          <div className="line"><h2>{live && date !== athlete.asOf ? "Training" : "Today"}</h2><span>{!live && "Preview · "}{fullDate(date)}</span>
            {thisWeek && <button onClick={() => selectDay(earlier ? { week: state.week, day: "Mon", asOf: athlete.asOf } : undefined)}>
              {earlier ? `Week of ${stamp(state.week)}` : "This week"}
            </button>}
          </div>
          <div className="days">{days.map(d =>
            <button key={d} onClick={() => setDay(d)} aria-pressed={d === day}>
              {d}<strong>{Number(sessionDate(todayWeek, d).slice(-2))}</strong>
              <span>{todayPlan?.sessions.filter(s => s.day === d).map((s, i) => <i key={i} data-done={!!completed(state, s)}/>)}
                {resuming && liveWork.some(w => w.date === sessionDate(todayWeek, d)) && <i data-done />}
                {(held.some(b => b.date === sessionDate(todayWeek, d)) || external.some(p => p.days.includes(d))) && <i />}</span>
            </button>)}</div>
          {review}
          {workout && draftFits(workout, state) && workout.session.day !== day && <div className="follow-up">
            <strong>Unsaved workout · {workout.session.title} · {workout.session.day}</strong>
            <button onClick={() => setDay(workout.session.day)}>Resume</button>
          </div>}
          {unmatched(todayWeek, todayPlan?.sessions ?? []).filter(w => w.date === date).map((w, i) =>
            <p key={i}>Logged · {sportName(w.sport)} · {observedTime(w)}{w.time && ` · ${w.time}`}</p>)}
          {external.filter(p => p.days.includes(day)).map(p => <article key={p.sport} className="workout cp-card"><h2>{sportName(p.sport)}</h2><p>Planned elsewhere</p></article>)}
          {held.filter(b => b.date === date).map((b, i) => <article key={i} className="workout cp-card"><h2>{bookingTitle(b)}</h2><p>Booked · {b.minutes ? `About ${time(b.minutes)}` : time(null)}</p></article>)}
          {!current && !draft && intro}
          {todayPlan?.sessions.map(s =>
            <Activity key={todayWeek + JSON.stringify(s)} mode={s.day === day ? "visible" : "hidden"}><Workout item={s} logged={completed(state, s)} busy={busy} live={live} date={sessionDate(todayWeek, s.day)}
              save={log} matched={linkedWorkout(athlete, state, todayWeek, s)}
              draft={draftFor(workout, todayWeek, s)} begin={skipping => begin(s, skipping)} change={writeWorkout} frozen={stale}
              discuss={canConsult ? () => {
                const when = earlier ? fullDate(sessionDate(todayWeek, s.day)) : s.day;
                ask("discuss", completed(state, s) || skipped(state, s) || linkedWorkout(athlete, state, todayWeek, s)
                  ? `Review my ${s.title} on ${when}. What changes, if anything?` : `What is the purpose of ${s.title} on ${when}?`);
              } : undefined} />{match(todayWeek, s)}</Activity>)}
          {current && !todayPlan?.sessions.some(s => s.day === day) && !liveWork.some(w => w.date === date) && !held.some(b => b.date === date) && !external.some(p => p.days.includes(day)) &&
            <article className="workout cp-card"><Title>{pastDay(athlete, todayWeek, day) ? "No log" : resuming ? "No workout planned" : "Rest day"}</Title>
              {canConsult && !resuming && !earlier && <button onClick={() => ask("adjust", "")}>Adjust the week</button>}</article>}
          {canConsult && current && !draft && !earlier && (resuming ? !blocked : !unlogged) && <button className="cp-btn primary" disabled={busy} onClick={() => ask("next", requestNext)}>{nextLabel}</button>}
        </section>
        <aside><div className="line"><h2>{live && todayWeek > athlete.asOf ? `Week of ${stamp(todayWeek)}` : "This week"}</h2><button onClick={() => navigate("Training")}>{resuming && !draft ? "Previous plan" : earlier && !draft ? "Next plan" : "View plan"}</button></div>
          {todayPlan || held.length || liveWork.length || external.some(p => p.days.length) ? schedule(todayPlan?.sessions ?? [], false) : <p>No approved workouts.</p>}
          {todayPlan && <p className="focus">{todayPlan.block}</p>}
        </aside>
      </div></Activity>
      {page === "Coach" && <section className="narrow chat">
        <div className="line">{!live && <h2>Coach</h2>}<span>Week of {stamp(messageWeek)}</span></div>
        {alert}
        <div className="messages" aria-live="polite">
          {!state.messages.length && !canConsult && <p>No messages yet.</p>}
          {!state.messages.length && canConsult && <><Title>What should we work on?</Title>
            <button className="cp-btn suggestion" onClick={() => ask("plan", requestPlan)}>Plan my season and first week</button>
            <button className="cp-btn suggestion" onClick={() => ask("discuss", "What stands out in my recent training?")}>Review my training</button></>}
          {state.messages.map((m, i) => <div key={i} className="turn"
            ref={m.role === "coach" && i === state.messages.length - 1 ? latestReply : undefined}>
            {m.role === "coach" ? <CoachText text={m.text} /> : <p data-role={m.role}>{m.text}</p>}
            {m.role === "athlete" && <div className="recall">
              {m.week && m.week !== messageWeek && <span>Week of {stamp(m.week)}</span>}
              <button disabled={busy} onClick={() => {
                if (draft && !confirm("Discard the proposal and update what Coach remembers?")) return;
                const keep = !remembered[i];
                void change({ kind: "remember", index: i, keep }, { ...data, state: rememberMessage(state, i, keep) });
              }}>{remembered[i] ? "Forget" : "Remember"}</button>
            </div>}
          </div>)}
          {busy && <p role="status">{canConsult ? "Reviewing training…" : "Saving…"}</p>}
          {canConsult && state.question && !activeAnswer?.open && <div className="follow-up"><strong>{state.question.text}</strong>
            <button disabled={busy} onClick={answerPrompt}>Answer coach</button></div>}
          {review}<div ref={conversationEnd} />
        </div>
        {canConsult && (activeAnswer?.open && state.question ? <form className="composer cp-card" onSubmit={e => { e.preventDefault(); void send("answer"); }}>
          <label>{state.question.text}<textarea autoFocus rows={2} maxLength={1600} value={answer} disabled={busy} onChange={e => setAnswerDraft({ ...activeAnswer, text: e.target.value })} /></label>
          <button className="cp-btn primary" disabled={busy || !answer.trim()}>Send answer</button>
          <button type="button" disabled={busy} onClick={deferAnswer}>Later</button>
        </form> : <form className="composer cp-card" onSubmit={e => { e.preventDefault(); void send(); }}>
          <div className="choices">{actions.filter(a => a !== "next" || current).map(a =>
            <button type="button" key={a} disabled={busy || (a === "adjust" && !plan)} aria-pressed={a === action}
              onClick={() => selectMode(a)}>{resuming && a === "next" ? "This week" : actionNames[a]}</button>)}</div>
          {action !== "discuss" && <><strong>Available days</strong>
            <Availability available={available} change={setAvailable} disabled={busy} elapsed={days.filter(d => pastDay(athlete, messageWeek, d))} /></>}
          <textarea aria-label="Message" rows={live ? 2 : 3} placeholder="Message your coach" disabled={busy} maxLength={1600} value={question} onChange={e => setQuestion(e.target.value)} />
          <button className="cp-btn primary" disabled={busy || !question.trim()}>Send</button>
        </form>)}
      </section>}
      {page === "Training" && (plan ? <div className="spread training">
        <section className="cp-card"><div className="line"><h2>{draft ? `Proposed ${conflict ? "season" : plan.revision?.scope ?? "week"}` : resuming ? "Previous plan" : "Training"}</h2><span>Week of {stamp(preview.week)}{summary && !weekly && ` · ${duration(summary.minutes, summary.estimated)}${summary.unknown ? " + untimed" : ""}`}</span></div>
          {summary?.overrun && athlete.weeklyLimit !== null && <p role="status">You logged {duration(summary.logged, summary.estimated)}, above your {duration(athlete.weeklyLimit)} weekly limit.</p>}
          {summary && !summary.unknown && reservedTime(summary.reserved)}
          {summary && weekly && <section className="review-summary">
            <table aria-label="Weekly time"><tbody>
              <tr><th scope="row">Logged · week of {stamp(weekly.week)}</th>
                <td>{!weekly.sessions ? "No logged sessions" : !weekly.untimed ? duration(weekly.logged, weekly.estimated)
                  : weekly.logged ? `${duration(weekly.logged, weekly.estimated)} + ${weekly.untimed} untimed` : time(null)}</td></tr>
              <tr><th scope="row">{weekly.includesLogged ? "Logged and planned" : "Planned"}</th>
                <td>{duration(summary.minutes, summary.estimated)}{summary.unknown && " + untimed"}</td></tr>
              {weekly.difference !== null && <tr><th scope="row">Change</th>
                <td>{weekly.difference > 0 ? "+" : weekly.difference < 0 ? "−" : ""}{duration(Math.abs(weekly.difference))}</td></tr>}
            </tbody></table>
          </section>}
          {block && <details className="review-summary">
            <summary>Block through {fullDate(block.blockThrough)}</summary>
            <p>{block.reason}</p><p>Based on weeks starting {block.weeks.map(stamp).join(", ")}</p>
          </details>}
          {plan.revision && <section className="review-summary"><h3>Block through {stamp(plan.revision.blockThrough)}</h3>
            <p>{plan.revision.reason}</p><p>Based on weeks starting {plan.revision.weeks.map(stamp).join(", ")}</p>
            {draft && current && <details><summary>Compare with current plan</summary><p>{current.block}</p>
              {plan.revision.scope === "season" && current.phases.map(p => <p key={p.through}>Through {stamp(p.through)} · {p.focus}</p>)}</details>}
          </section>}
          {comparison && <details className="review-summary" open>
            <summary>Review of {stamp(state.week)}{!live && unlogged > 0 && ` · ${unlogged} unreported`}</summary>
            {state.draft?.reason && <CoachText text={state.draft.reason} />}
            <table><caption>{live ? "Training time" : "Coach workouts"}</caption>
              <tbody><tr><th scope="row">{live ? "Planned by Coach" : "Previous plan"}</th><td>{duration(comparison.prescribedMinutes)}</td></tr>
                <tr><th scope="row">{unfinished ? "Logged so far" : "Logged"}</th><td>{loggedTime(comparison)}</td></tr>
                {!live && <tr><th scope="row">Proposed</th><td>{duration(prescribedMinutes(plan))}</td></tr>}</tbody></table>
          </details>}
          <div className="focus"><CoachText text={plan.block} /></div>{schedule(plan.sessions, true)}
          {draft && <><button className="cp-btn primary" disabled={busy} onClick={async () => {
            if (!live && upcoming && unlogged && !confirm(`Start next week with ${unlogged} unreported ${unlogged === 1 ? "workout" : "workouts"}? This closes the current log.`)) return;
            const accepted = decide(state, true, athlete);
            const dropped = workout && !draftFits(workout, accepted);
            if (dropped && hasInput(workout) && !confirm("Accepting this plan discards your unsaved workout. Continue?")) return;
            const next = await change({ kind: "decide", accept: true }, { ...data, state: accepted, ...(dropped && { workout: undefined }) });
            if (next) {
              selectDay(live ? undefined : { week: next.week, asOf: athlete.asOf, day: plan.sessions.find(s => !completed(next, s))?.day ?? "Mon" });
              setAvailable(next.available); setAction("discuss"); navigate("Today");
            }
          }}>{live ? "Accept plan" : "Accept in simulation"}</button><button disabled={busy} onClick={() => void change({ kind: "decide", accept: false }, { ...data, state: decide(state, false, athlete) })}>Decline</button></>}
          {canConsult && (!resuming || draft) && <button disabled={busy} onClick={() => ask("adjust", "")}>Request changes</button>}
          {canConsult && current && !draft && !(resuming && blocked) && <button className="cp-btn primary" disabled={busy} onClick={() => ask("next", requestNext)}>{nextLabel}</button>}
          {state.archive.length > 0 && <><h3>Past weeks</h3>{state.archive.slice().reverse().map(w => {
            const review = weekReview(w, athlete, state);
            return <details key={w.week}><summary>{stamp(w.week)} {w.week.slice(0, 4)} · Logged: {loggedTime(review)}</summary>
              <p>{w.plan.block}</p>{live ? review.observed.map((s, i) => <p key={i}>{stamp(s.date)} · {sportName(s.sport)} · {observedTime(s)}</p>) :
                review.sessions.map((s, i) => <p key={i}>{s.day} · {labels[s.sport]} · {s.status === "unknown" ? "Unreported" : s.status === "skipped" ? "Skipped" : time(s.actualMinutes)}{s.effort && ` · Effort ${s.effort}/10`}{s.feedback && ` · ${s.feedback}`}</p>)}
              {live && w.plan.sessions.map(s => <div key={s.id}>{s.day} · {s.title}{match(w.week, s)}</div>)}
              {review.unreportedBookings.map((b, i) => <p key={i}>{stamp(b.date)} · {b.title} · Unreported</p>)}</details>;
          })}</>}
        </section>
        <section className="cp-card"><h2>Season</h2>{!draft && conflict && <p role="status">{conflict}</p>}{plan.phases.map((phase, i) => {
          const estimate = phase.outlook && outlookTime(athlete, preview, phase.outlook, phase.through);
          return <article className="phase" key={i}>
            <span>Through {stamp(phase.through)} {phase.through.slice(0, 4)}</span><h3>{phase.focus}</h3>
            {phase.outlook && estimate ? <details className="outlook">
              <summary>Example week · {duration(estimate.minutes)}{estimate.unknown && " + untimed"}</summary>
              <p>{phase.rationale}</p>
              {reservedTime(estimate.reserved)}
              <dl>{phase.outlook.sports.map(row => <div key={row.sport}>
                <dt>{labels[row.sport]}</dt>
                <dd>{row.sessions === 1 ? "1 session" : `${row.sessions} sessions`} · {duration(row.minutes)}</dd>
                <dd>{row.sessions > 1 && `Longest: ${time(row.longestMinutes)} · `}{row.intensity}</dd>
              </div>)}</dl>
              <p className="checkpoint">{phase.outlook.checkpoint}</p>
            </details> : upcoming || state.archive.length > 0
              ? <details><summary>Why this phase was chosen</summary><p>{phase.rationale}</p></details> : <p>{phase.rationale}</p>}
          </article>;
        })}<h3>Next review</h3><p>{plan.reassess}</p></section>
      </div> : <div className="narrow">{intro}</div>)}
    {profile && (live ? live.renderProfile(() => setProfile(false)) : <Profile data={data} canConsult={canConsult} close={() => setProfile(false)} change={async next => {
      const { regularDays, available, reminders, delegated } = next.state;
      if (next.state === state) { setProfile(false); return; }
      const updated = await change({ kind: "preferences", available: regularDays ?? available, reminders, delegated }, next);
      if (updated) {
        setProfile(false);
        selectDay(next.workout && { week: updated.week, asOf: next.athlete.asOf, day: next.workout.session.day });
        setAvailable(updated.available); setQuestion(""); setAnswerDraft(undefined); setAction("discuss");
        navigate(updated.pending ? "Training" : "Today");
      }
    }} />)}
    </Content>
  </>;
}
