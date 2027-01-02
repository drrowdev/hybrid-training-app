import { Activity, Fragment, useEffect, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode } from "react";
import { z } from "zod/v4";
import { answerAction, booked, canReportSkip, changedGoals, changePreferences, completed, days, decide, displacedByProposal, evidence, isNextDraft, journal, labels, nextWeek,
  liftOutcome, linkedWorkout, matchChoices, observations, openTrainingFile, outside, pastDay, planningBlocker, planningState, proposalIsCurrent, recordResult, remainingConflict, rememberMessage, reminderLines, reply, respond,
  relevantGoals, reviewAction, reviewBlocker, reviewReady, seasonConflict, sessionDate, skipped, suggestedActions, thisWeeksApproval, total, weekOf, workoutLink,
  nextCalendarWeek, weekName, dismissQuestion, moveDays,
  type Journal, type Result, type ReviewMode, type Session, type SuggestedAction } from "./training";
import { approvedBlock, prescribedMinutes, previousSets, weekChange, weekReview } from "./recall";
import { liftDose, loadableMaxes } from "./strength";
import { absenceText, byGoalDate, dateRange, distance, duration, fullDate, goalDates, goalDetails, goalTitle, limitText, seasonTimeline, setDetails, sportName, stamp, unmatchedWorkouts, weeklyView, workoutInstructions, workoutSteps } from "./record";
import { CoachText } from "./CoachText";
import { moveLine } from "./proposal-edit";
import { dated, named, retarget, type Aims, type Kept } from "./drafts";
import { changedSessions, changeSubject, needsExpandedReview, needsPrescriptionReview, PhaseChanges, PlanChanges, prescriptionChange, ProposalSummary, ReservedTime, RevisedWorkout, revisionSummary, Season, WeekReview } from "./PlanReview";
import { Progress } from "./Progress";
import { NextWeek, SeasonBar, TodayCard } from "./PlanHome";
import { draftFits, draftFor, hasInput, startDraft, workoutDraft, type WorkoutDraft } from "./execution";
import { WorkoutForm } from "./WorkoutForm";
import type { Request } from "./head-coach";
import { askedNow, changeWorkout, clarifiedWorkoutText, InterruptedConsultation, RefreshInProgress, RetryWorkout, sameWorkoutContext,
  updateProposal, workoutRevision, workoutTargets, type Command, type Live, type WorkoutTarget } from "./live";
import { example, walkthrough } from "./sample";
import "./style.css";

// `workout` is the unsaved workout. It stays outside the journal, so no request carries it.
const saved = z.strictObject({ athlete: evidence, state: journal, sample: z.boolean(), workout: workoutDraft.optional() });
type Saved = z.infer<typeof saved>;
type WorkoutFocus = { key: string; workout: WorkoutTarget; season: boolean; unconfirmed?: string };
const workoutDraftKey = (workout: WorkoutTarget) => JSON.stringify([workout.date, workout.session]);
const localKey = "head-coach.private.v1";
type Connection = Live & {
  commit: (command: Command) => Promise<Live>;
  CopyWorkout: ComponentType<{ text: string; buttonClass: string; subject?: string }>;
  Link: ComponentType<{ href: string; className: string; children: string; "aria-label"?: string }>;
  disconnected: boolean;
  page: Page;
  navigate: (page: Page) => void;
  Header: ComponentType<CoachHeaderProps>;
  SportIcon?: ComponentType<{ sport: string }>;
  openProfile: (section?: "goals" | "availability" | "details", reviewGoal?: boolean) => void;
  remember?: (index: number) => void;
  instructionNotice?: ReactNode;
  profile?: ReactNode;
  intent?: WorkoutIntent;
  clearIntent?: () => void;
};
export type WorkoutIntent = { workout: string; action: "ask" | "change" | "skip" };
const demo = (): Saved => ({ athlete: example, state: walkthrough(), sample: true });
const pages = ["Today", "Coach", "Training"] as const;
export type Page = typeof pages[number];
export type CoachHeaderProps = {
  page: Page; navigate: (page: Page) => void; openRecord: () => void; busy: boolean;
};
const time = (n: number | null, estimated = false) => n === null ? "Untimed" : duration(n, estimated);
export const observedTime = (s: Saved["athlete"]["history"][number]) => time(s.minutes, s.mayBeSetSpan);
const maybeSame = (s?: Saved["athlete"]["history"][number]) => s?.maybeRecorded ? ` · May be the ${s.maybeRecorded.time} workout` : "";
function loggedTime(review: ReturnType<typeof weekReview>) {
  if (!review.observed.length && review.sessions.length && review.sessions.every(s => s.status === "unknown")) return "Unreported";
  const logged = duration(review.recordedMinutes, review.observed.some(s => s.mayBeSetSpan));
  if (!review.untimed) return logged;
  return review.recordedMinutes ? `${logged} + ${review.untimed} untimed` : time(null);
}
const requestPlan = "Plan my season and the first week of workouts.";
const requestRebuild = "Rebuild my season from my current goals, availability and training.";
const lines = (value: string) => value.split("\n").map(r => r.trim()).filter(Boolean);

function submitShortcut(event: KeyboardEvent<HTMLFormElement>) {
  if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey ||
    !(event.target instanceof HTMLTextAreaElement) || event.nativeEvent.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (event.repeat) return;
  const send = event.currentTarget.querySelector<HTMLButtonElement>('button[type="submit"]:enabled');
  if (send) event.currentTarget.requestSubmit(send);
}

// Keep in-page jumps out of the route history used by the Coach tabs.
function ReviewLink({ to, children }: { to: string; children: ReactNode }) {
  return <a href={`#${to}`} onClick={event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const section = document.getElementById(to);
    if (!section) return;
    event.preventDefault();
    section.focus({ preventScroll: true });
    section.scrollIntoView({ block: "start" });
  }}>{children}</a>;
}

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

function Prescription({ item, prior, showMissing = false }: {
  item: Session; prior?: { athlete: Saved["athlete"]; date: string } | undefined; showMissing?: boolean;
}) {
  return <>
    <p>{item.purpose}</p><Lifts lifts={item.lifts} prior={prior} showMissing={showMissing} />
    <ol className="steps" data-timed={!!item.stepMinutes}>
      {workoutSteps(item).map(({ step, range }, n) => <li key={n}><span>{range ?? String(n + 1).padStart(2, "0")}</span>{step}</li>)}
    </ol>
  </>;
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

function Workout({ item, logged, save, discuss, busy, draft, begin, change, frozen }: {
  item: Session; logged: Result | undefined; save: (entry: Result) => void; discuss: () => void; busy: boolean;
  draft: WorkoutDraft | undefined; begin: (skipping: boolean) => void; change: (draft: WorkoutDraft | undefined) => void; frozen: boolean;
}) {
  const done = draft?.checked ?? [];
  const logging = !!draft && !draft.skipping;
  return <article className="workout cp-card">
    <h1>{item.title}</h1>
    <div className="line">
      <div className="duration">{logged?.minutes ?? item.minutes}<small> min{item.title !== labels[item.sport] && ` · ${labels[item.sport]}`}</small></div>
      <span>{logged ? (logged.minutes ? "Completed" : "Skipped") : logging ? `${done.length} of ${item.steps.length} steps` : "Planned"}</span>
    </div>
    <p>{item.purpose}</p>
    <div className="segments" aria-hidden="true">{item.steps.map((_, i) =>
      <i key={i} style={{ flexGrow: item.stepMinutes?.[i] ?? 1 }}
        data-done={logged ? logged.checked?.includes(i) : logging && done.includes(i)} />)}</div>
    <Lifts lifts={item.lifts} />
    <ol className="steps" data-timed={!logging && !!item.stepMinutes}>{workoutSteps(item).map(({ step, range }, i) => <li key={i}>
      {logging ? <label><input type="checkbox" checked={done.includes(i)} disabled={frozen}
        onChange={e => change({ ...draft, checked: e.target.checked ? [...done, i] : done.filter(n => n !== i) })} />
        {range ? `${range} · ${step}` : step}</label>
        : <><span>{range ?? String(i + 1).padStart(2, "0")}</span>{step}</>}
    </li>)}</ol>
    {logged ? <>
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
  return <>{goals.toSorted(byGoalDate).map((g, i) => <div className="goal" key={i}>
    <strong>{goalTitle(g)}</strong><span>{goalDates(g)}</span>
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
    {athlete.external.length > 0 && <h3>Training preferences</h3>}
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
      const edited = preferences === athlete.preferences.join("\n") ? athlete : { ...athlete, preferences: lines(preferences) };
      change({ ...data, athlete: edited, state: changed ? changePreferences(state, updates) : state });
    }}>Save preferences</button>
    <details><summary>Imported preferences and limits</summary>
      <p>Weekly limit: {athlete.weeklyLimit === null ? "Not set" : time(athlete.weeklyLimit)}</p>
      {athlete.limitations.map((p, i) => <p key={i}>{p}</p>)}
      <label>Imported preferences<textarea rows={5} readOnly={!!athlete.live} value={preferences} onChange={e => setPreferences(e.target.value)} /></label></details>
    <details><summary>Recent training</summary>{athlete.history.slice(-20).reverse().map((s, i) =>
      <p key={i}>{stamp(s.date)} · {sportName(s.sport)} · {observedTime(s)}{s.metres ? ` · ${distance(s.metres, s.sport)}` : ""}{maybeSame(s)}</p>)}</details>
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
  const [showSeason, setShowSeason] = useState(false);
  const [weekReviewState, setWeekReviewState] = useState<{ key: string; expanded: boolean }>();
  const [focus, setFocus] = useState<WorkoutFocus>();
  const [continuation, setContinuation] = useState<WorkoutFocus & { text: string; recheck?: true }>();
  const [revision, setRevision] = useState<{ key: string; change: ReturnType<typeof workoutRevision> }>();
  const [workoutDrafts, setWorkoutDrafts] = useState<Record<string, string>>({});
  const [returnWorkout, setReturnWorkout] = useState<string>();
  const input = useRef<HTMLTextAreaElement>(null);
  const focusComposer = useRef(false);
  const [action, setAction] = useState<Request["action"]>("discuss");
  const [drafts, setDrafts] = useState({ discuss: "", plan: "", adjust: "", next: "" });
  // A question opened about one subject has its own box; only what was typed into it is kept.
  const [context, setContext] = useState<{ subject: string; prompt: string; about?: string | undefined; text: string }>();
  const [asked, setAsked] = useState<Record<string, string>>({});
  const question = context ? context.text : drafts[action];
  const [aims, setAims] = useState<Aims>({});
  // A message kept from a planning action still belongs to the week it was written for.
  const keptWeek = !context && action === "discuss" && question ? aims.discuss?.week : undefined;
  const outgoing = context ? named(context.about, context.prompt, question) : keptWeek ? dated(keptWeek, question) : question;
  const about = question && outgoing !== question ? context?.about : undefined;
  const overlong = outgoing !== question ? outgoing.trim().length - 1600 : 0;
  const targetWeek = (mode: Exclude<Request["action"], "discuss">) =>
    state.accepted ? planningState(state, mode, undefined, athlete).week : state.week;
  const forgetAsked = (subject: string) => setAsked(({ [subject]: _, ...others }) => others);
  const setQuestion = (text: string) => {
    if (context) {
      const { subject, prompt } = context;
      if (text.trim() && text !== prompt) setAsked(previous => ({ ...previous, [subject]: text }));
      else forgetAsked(subject);
      setContext(text || drafts.discuss ? { ...context, text } : undefined);
      return;
    }
    setDrafts(previous => ({ ...previous, [action]: text }));
    setAims(({ [action]: aim, ...others }) => !text ? others
      : action === "discuss" ? { ...others, ...(aim && { [action]: aim }) }
      : { ...others, [action]: { week: targetWeek(action), prefill: aim?.prefill } });
  };
  const [answerDraft, setAnswerDraft] = useState<{ key: string; text: string; open: boolean }>();
  // A refresh can replace a question, even with the same wording after an answer on another device.
  const promptKey = state.question && JSON.stringify([state.question.week, state.question.action, state.question.text, state.answers.length]);
  const activeAnswer = answerDraft?.key === promptKey ? answerDraft : undefined;
  const answer = activeAnswer?.text ?? "";
  const [sending, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState<string>();
  const [nextMessage, setNextMessage] = useState("");
  const [unsent, setUnsent] = useState<Kept[]>([]);
  const busy = sending || !!live?.reviewing || !!live?.sync;
  const canConsult = !live || live.canConsult;
  const [error, setError] = useState("");
  const [selectedDays, setAvailable] = useState<Journal["available"]>();
  const available = selectedDays ?? planningState(state, action === "next" && !state.accepted ? "discuss" : action, undefined, athlete).available;
  const [suggestion, suggest] = useState<{ action: SuggestedAction; binding: string | Journal }>();
  const binding = (snapshot: Live) => JSON.stringify([snapshot.scope, snapshot.version, snapshot.revision]);
  const targets = live && !live.disconnected ? workoutTargets(live) : [];
  const currentTarget = (source: WorkoutFocus) => targets.find(t => t.sessionId === source.workout.sessionId &&
    workoutDraftKey(t) === workoutDraftKey(source.workout));
  const eligible = focus && currentTarget(focus);
  const focused = focus && live && focus.key === binding(live) ? eligible : undefined;
  const resume = continuation && live && continuation.key === binding(live) && (!state.question || !!state.question.performance) && currentTarget(continuation);
  const latestChange = live && revision?.key === binding(live) ? revision.change : undefined;
  const earlierProposal = live && state.pending && !continuation?.recheck && continuation?.key === binding(live);
  const focusedText = focus ? workoutDrafts[workoutDraftKey(focus.workout)] ?? "" : "";
  const setWorkoutText = (workout: WorkoutTarget, text: string) =>
    setWorkoutDrafts(previous => ({ ...previous, [workoutDraftKey(workout)]: text }));
  function receivedWorkoutTurn(before: Live, next: Live, answering: boolean) {
    // A request that was only checked against the conversation is not what a later answer clarifies.
    const source = answering ? continuation?.recheck ? undefined : continuation : focus && { ...focus, text: focusedText };
    if (!source || source.key !== binding(before)) return;
    const key = binding(next);
    if (answering) {
      const text = clarifiedWorkoutText(before, next, source.text);
      if (!text) {
        setContinuation(undefined);
        return;
      }
      if (next.state.question?.action === "discuss") {
        setContinuation({ ...source, key, text });
        return;
      }
      const workout = workoutTargets(next).find(t => workoutDraftKey(t) === workoutDraftKey(source.workout));
      if (!workout) {
        setContinuation(undefined);
        return;
      }
      const continued = { workout, season: source.season, key };
      setContinuation({ ...continued, text });
      setWorkoutText(workout, text);
      setFocus(continued);
      return;
    }
    setContinuation(askedNow(before, next)?.action === "discuss" && sameWorkoutContext(before, next)
      ? { ...source, key } : undefined);
    setRevision({ key, change: workoutRevision(before, next, source.workout) });
    setWorkoutText(source.workout, "");
    setFocus(undefined);
  }
  if (suggestion && (suggestion.binding !== (live ? binding(live) : state) || !suggestedActions(athlete, state).includes(suggestion.action)))
    suggest(undefined);
  const [interrupted, setInterrupted] = useState<InterruptedConsultation & { from?: typeof context }>();
  if (interrupted && live && !live.disconnected && !live.reviewing) {
    setInterrupted(undefined);
    if (!interrupted.answeredBy(live)) {
      setError(interrupted.message);
      if (interrupted.intent.workout && focus) setFocus({ ...focus, key: "", unconfirmed: interrupted.message });
    } else if (interrupted.intent.workout) receivedWorkoutTurn(interrupted.before, live, false);
    else if (interrupted.intent.mode === "answer") {
      receivedWorkoutTurn(interrupted.before, live, true);
      setAnswerDraft(undefined);
    } else if (!interrupted.intent.fromDiscussion) {
      // The subject it was asked about may no longer be the one on screen.
      const { question: delivered, action: deliveredAction } = interrupted.intent;
      const from = interrupted.from;
      // Another workout can hold the same words; only the one that was sent is cleared.
      if (from) setAsked(previous => previous[from.subject] !== from.text ? previous
        : Object.fromEntries(Object.entries(previous).filter(([subject]) => subject !== from.subject)));
      if (context?.subject === from?.subject && outgoing === delivered && action === deliveredAction) {
        if (!context) setQuestion("");
        setContext(undefined);
        setAction("discuss");
      }
    }
  }
  const conversationEnd = useRef<HTMLDivElement>(null);
  const continueChange = useRef<HTMLButtonElement>(null);
  const latestReply = useRef<HTMLDivElement>(null);
  const followUp = useRef<HTMLDivElement>(null);
  const current = state.accepted;
  const draft = state.pending;
  const plan = draft ?? current;
  const upcoming = isNextDraft(state, athlete);
  const proposalStale = !!draft && (live ? state.draft?.stale === true : !proposalIsCurrent(state, athlete));
  const inProgress = live && displacedByProposal(state, live.activeWorkouts ?? []);
  const preview = upcoming && current ? planningState(state, "adjust", undefined, athlete)
    : draft && state.draft && state.draft.week !== state.week ? { ...state, week: state.draft.week, results: [] } : state;
  const timeline = plan ? seasonTimeline(plan, preview, athlete) : [];
  const phase = timeline.find(p => p.featured);
  const goals = relevantGoals(athlete.goals, preview.week).toSorted(byGoalDate);
  const goalDate = (g: typeof goals[number]) => g.date ?? g.blockThrough;
  const goal = goals.filter(g => (goalDate(g) ?? "") >= (athlete.asOf > preview.week ? athlete.asOf : preview.week))
    .sort((a, b) => goalDate(a)!.localeCompare(goalDate(b)!))[0] ?? goals.find(g => !goalDate(g));
  const firstSeason = draft && !current && !state.archive.length;
  const resuming = !!current && !!live && nextWeek(state) <= athlete.asOf;
  const todayWeek = state.week;
  const todayPlan = current;
  const day = selection?.week === todayWeek && selection.asOf === athlete.asOf ? selection.day
    : days.find(d => sessionDate(todayWeek, d) === live?.athlete.asOf) ?? "Mon";
  const setDay = (day: Session["day"]) => selectDay({ week: todayWeek, asOf: athlete.asOf, day });
  const messageWeek = action === "next" && !current ? state.week : planningState(state, action, undefined, athlete).week;
  const activeApproval = thisWeeksApproval(state, athlete);
  // Once next week is approved, planning moves on to a later week that is named by its date.
  const nextDate = nextCalendarWeek(athlete.asOf);
  const ahead = !!live && !!current && !resuming && state.week >= nextDate;
  const farther = !!live && !resuming && nextWeek(state) > nextDate;
  const requestNext = resuming ? "Review my training since the last plan and plan the rest of this week."
    : farther ? `Review my training and plan the week of ${fullDate(nextWeek(state))}. What should change and why?`
    : "Review how this week went and plan next week. What should change and why?";
  const nextLabel = resuming ? "Plan this week" : farther ? `Plan week of ${stamp(nextWeek(state))}` : "Plan next week";
  const actionNames = { discuss: "Ask Coach", plan: "Draft season", adjust: "Draft changes", next: nextLabel };
  const conflict = current && seasonConflict(athlete, preview, current.phases, changedGoals(athlete, state, preview.week));
  const previousPlan = current ?? state.archive.at(-1)?.plan;
  const seasonChange = !!draft && (firstSeason || draft.revision?.scope === "season" || !!conflict ||
    !!previousPlan && JSON.stringify(previousPlan.phases.filter(p => p.through >= preview.week)) !== JSON.stringify(draft.phases));
  const combined = showSeason && seasonChange;
  const seasonReason = plan?.revision?.reason ?? state.draft?.reason ?? plan?.block;
  const scope = firstSeason ? "season and first week" : preview.week === nextDate ? "season and next week" : "season and week";
  const block = plan && !plan.revision && approvedBlock(athlete, preview, plan);
  const prior = !live && upcoming && preview.archive.at(-1);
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
  const scheduledWorkout = (b: (typeof held)[number]) => <div className="scheduled">
    {live && b.sport === "swim" && b.id ? <a href={`/app/swim/${b.id}?from=coach`}>{live.SportIcon && <live.SportIcon sport={b.sport} />}{b.title}</a> : <strong>{b.title}</strong>}
    <span>{time(b.minutes, b.timeBasis !== "stated")}</span>
    {!!b.plannedMain?.length && <small>Main set: {b.plannedMain.map(m => `${m.distance} ${m.effort}`).join(", ")}</small>}
  </div>;
  const external = outside(athlete, state);
  const update = proposalStale ? updateProposal(state, athlete) : undefined;
  const blocker = planningBlocker(athlete, update ? planningState(state, update.action, update.available, athlete) : preview);
  const healthPause = live && blocker?.section === "health" ? blocker : undefined;
  const chatAction = activeAnswer?.open && state.question ? answerAction(state, athlete) : action;
  const chatBlocker = chatAction === "discuss" ? !plan || proposalStale || healthPause ? blocker : null
    : chatAction === "next" && !current ? null
    : planningBlocker(athlete, planningState(state, chatAction, activeAnswer?.open ? undefined : selectedDays,
      athlete, activeAnswer?.open ? "answer" : "manual"));
  function timeForm(ref: string, minutes?: number) {
    return <form key={ref} className="untimed" onSubmit={e => {
      e.preventDefault();
      void change({ kind: "time", ref, minutes: Number(new FormData(e.currentTarget).get("minutes")) });
    }}>
      <label>Minutes <input name="minutes" type="number" inputMode="numeric" min={1} max={1440} step={1} required disabled={busy} defaultValue={minutes} /></label>
      <button disabled={busy}>Save</button>
      {minutes !== undefined && <button type="button" disabled={busy} onClick={() => void change({ kind: "time", ref, minutes: null })}>Remove</button>}
    </form>;
  }
  function statedTime(work: Saved["athlete"]["history"][number]) {
    const ref = live && work.statedTime && work.minutes ? work.refs?.[0] : undefined;
    return ref && <details key={`time-${ref}-${work.minutes}`} className="stated-time">
      <summary>Edit time</summary>{timeForm(ref, work.minutes!)}
    </details>;
  }
  function blockerNotice(issue: NonNullable<typeof blocker>) {
    if (live && issue.section === "health") {
      const unknown = live.profileDetails?.limitationStatus === "unknown";
      const from = page === "Training" ? "training" : page === "Today" ? "results" : "chat";
      return <div className="follow-up limitation" role="status">
        <p>{unknown ? "Confirm whether you have any training limitations before planning." : "Planning is paused while a training limitation is active."}</p>
        <div>
          {unknown ? <button disabled={busy} onClick={() => live.openProfile("details")}>Confirm training limitations</button>
            : <live.Link className="cp-btn" href={`/app/recovery/injuries?view=${from}&profile=details`}>Manage limitations</live.Link>}
          {canConsult && page !== "Coach" && <button disabled={busy} onClick={() => ask("discuss", "")}>Discuss with Coach</button>}
        </div>
      </div>;
    }
    const ref = live && issue.untimed?.ref;
    return <div className="follow-up" role="status">
      <span>{issue.untimed ? `${sportName(issue.untimed.sport)} · ${issue.untimed.date ? fullDate(issue.untimed.date) : "Planned elsewhere"}. ${issue.message}` : issue.message}</span>
      {ref ? timeForm(ref) : <button disabled={busy} onClick={() => live ? live.openProfile(issue.section === "health" ? "details" : "availability") : setProfile(true)}>
        {issue.section === "health" ? "Review limitations" : "Training schedule"}
      </button>}
    </div>;
  }
  const due = canConsult && !busy && !workout && reviewReady(state, athlete);
  const blocked = healthPause ?? (due && reviewBlocker(state, athlete));
  const warning = page === "Today" && activeApproval ? activeApproval.warning
    : current && !resuming && !blocked && page !== "Coach" && (page === "Today" || !draft)
      && (remainingConflict(athlete, state, current) ?? (due && page === "Today" && conflict));
  const scheduleView = weeklyView(athlete, preview, preview.week, plan?.sessions ?? [], live?.nativeSwims);
  const visible = live ? scheduleView.sessions : plan?.sessions ?? [];
  const approvedView = live && draft && current && preview.week === state.week
    ? weeklyView(athlete, state, state.week, current.sessions, live.nativeSwims) : undefined;
  const changes = approvedView ? changedSessions(approvedView.sessions, visible) : undefined;
  const reviewKey = live && !seasonChange && !proposalStale && changes && needsExpandedReview(changes)
    ? binding(live) : undefined;
  useEffect(() => {
    if (reviewKey && window.matchMedia("(min-width: 769px)").matches)
      setWeekReviewState({ key: reviewKey, expanded: true });
  }, [reviewKey]);
  const reviewDetails = reviewKey ? {
    expanded: weekReviewState?.key === reviewKey && weekReviewState.expanded,
    toggle: () => setWeekReviewState({ key: reviewKey, expanded: weekReviewState?.key !== reviewKey || !weekReviewState.expanded }),
  } : undefined;
  // Opens the comparison once and moves to it, so a second "Review" tap is never needed.
  const expandReview = () => {
    if (!reviewKey) return;
    setWeekReviewState({ key: reviewKey, expanded: true });
    requestAnimationFrame(() => {
      const toggle = document.getElementById("prescription-toggle");
      toggle?.focus({ preventScroll: true });
      toggle?.closest(".changes")?.scrollIntoView({ block: "start" });
    });
  };
  // The first line is the coach's explanation; generated change and load details follow it.
  const lead = changes && state.draft?.reason.split(/\r?\n/, 1)[0];
  const weeklyReason = lead && lead.length <= 110 ? lead : undefined;
  const summary = plan && (live ? scheduleView : total(athlete, preview, { sessions: visible }));
  const weekly = live && draft && summary ? weekChange(athlete, preview.week, summary) : undefined;
  const estimate = summary && (summary.estimated || !live && booked(athlete, preview.week).some(b => b.minutes));
  const weeklyTime = live ? scheduleView.time : summary && `${duration(summary.minutes, !!estimate)}${summary.unknown ? " + untimed" : ""}`;
  const home = !!live && !draft && !showSeason;
  const weekLabel = weekName(preview.week, athlete.asOf) ?? `Week of ${stamp(preview.week)}`;
  const planNext = canConsult && current && !healthPause && !(resuming && blocked) ? () => ask("next", requestNext) : undefined;
  const todayDate = weekOf(athlete.asOf);
  const todaySessions = todayDate === state.week ? current?.sessions
    : activeApproval?.week === todayDate ? activeApproval.plan.sessions : resuming ? [] : undefined;
  const todayState = activeApproval?.week === todayDate
    ? { ...state, week: todayDate, accepted: activeApproval.plan, results: state.archive.find(w => w.week === todayDate)?.results ?? [] }
    : state;
  const todayView = live && todaySessions ? { week: todayDate, state: todayState,
    view: weeklyView(athlete, todayState, todayDate, todaySessions, live.nativeSwims) } : undefined;
  const openPhase = (index: number) => {
    const detail = document.querySelectorAll<HTMLDetailsElement>(".training .timeline > li > details")[index];
    if (!detail) return;
    detail.open = true;
    detail.querySelector("summary")?.focus();
  };
  const [skipping, setSkipping] = useState<{ week: string; item: Session }>();
  const [moving, setMoving] = useState<{ week: string; item: Session }>();
  const navigate = (next: Page) => {
    setSkipping(undefined);
    setMoving(undefined);
    if (next !== "Coach") setFocus(undefined);
    if (next === "Training") setShowSeason(false);
    if (live) live.navigate(next);
    else setPage(next);
    window.scrollTo(0, 0);
  };
  const embedded = !!live;
  const readingProfile = !!live?.profile;
  useEffect(() => {
    if (page !== "Training" || readingProfile || !returnWorkout) return;
    const workout = document.getElementById(`plan-${returnWorkout}`);
    if (workout instanceof HTMLDetailsElement) {
      const parent = workout.parentElement?.closest("details");
      if (parent) parent.open = true;
      workout.open = true;
      const control = workout.querySelector<HTMLButtonElement>(".change-workout") ??
        workout.querySelector("a") ?? workout.querySelector("summary");
      control?.focus({ preventScroll: true });
      control?.scrollIntoView({ block: "center" });
    } else document.querySelector<HTMLElement>('.plan-switch [aria-pressed="true"], .week-title, .training .back')?.focus();
    setReturnWorkout(undefined);
  }, [page, readingProfile, returnWorkout]);
  // A link from a workout page names one workout and one action. Nothing is sent
  // or saved until the athlete taps on the screen it opens.
  const handledIntent = useRef<string>(undefined);
  const intent = live?.intent;
  useEffect(() => {
    if (!intent) { handledIntent.current = undefined; return; }
    const key = `${intent.action}:${intent.workout}`;
    if (!live || live.profile || live.sync || live.reviewing || live.disconnected || handledIntent.current === key) return;
    handledIntent.current = key;
    live.clearIntent?.();
    // Approved weeks come first: a draft never changes what can be skipped today.
    const approved = [
      ...state.archive.filter(w => w.week >= weekOf(athlete.asOf))
        .flatMap(w => w.plan.sessions.map(item => ({ week: w.week, item }))),
      ...(current?.sessions ?? []).map(item => ({ week: state.week, item })),
    ];
    const planned = [...approved, ...(plan?.sessions ?? []).map(item => ({ week: preview.week, item }))]
      .find(w => w.item.id === intent.workout);
    if (!planned) { setError("This workout is no longer in your plan."); return; }
    setError("");
    if (intent.action === "ask") {
      askAbout(planned.week, planned.item, workoutPrompt(planned.week, planned.item));
      return;
    }
    if (intent.action === "change") {
      const target = targets.find(t => t.sessionId === intent.workout);
      if (target) startChange(target);
      else setError("This workout can’t be changed right now.");
      return;
    }
    const skip = approved.find(w => w.item.id === intent.workout);
    if (skip && !live.activeWorkouts?.includes(intent.workout) && canReportSkip(athlete, state, skip.week, skip.item) && !skipped(state, skip.item)) setSkipping(skip);
    else setError("This workout can’t be marked as skipped.");
  });
  useEffect(() => {
    if (page !== "Coach" || readingProfile) return;
    if (!embedded) conversationEnd.current?.scrollIntoView({ block: "nearest" });
    else {
      // Scroll only the conversation, never the app header or composer.
      const thread = conversationEnd.current?.parentElement;
      if (thread && state.messages.length) {
        const reply = latestReply.current;
        if (!reply || busy) thread.scrollTop = thread.scrollHeight;
        else {
          // Read from the start of the reply, unless that leaves its proposal's button out of sight.
          const box = thread.getBoundingClientRect();
          const action = thread.querySelector(".proposal-link button.review")?.getBoundingClientRect();
          thread.scrollTop += Math.max(reply.getBoundingClientRect().top - box.top - 8,
            action ? action.bottom - box.bottom + 8 : -Infinity);
        }
      }
    }
  }, [page, state.messages.length, busy, embedded, readingProfile, focus, !!draft]);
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
    setFocus(undefined);
    deferAnswer();
    setContext(undefined);
    setAction(mode);
    setAvailable(undefined);
  }
  function askAbout(week: string, item: Session, prompt: string) {
    ask("discuss", prompt, workoutSubject(week, item),
      `${item.title}, ${item.day} ${fullDate(sessionDate(week, item.day))}`);
  }
  function ask(mode: Request["action"], prompt: string, subject = prompt, about?: string) {
    selectMode(mode);
    if (mode === "discuss" && prompt) {
      setContext({ subject, prompt, about, text: asked[subject] ?? prompt });
    } else if (prompt && !drafts[mode]) {
      setDrafts({ ...drafts, [mode]: prompt });
      if (mode !== "discuss") setAims(previous => ({ ...previous, [mode]: { week: targetWeek(mode), prefill: prompt } }));
    }
    navigate("Coach");
    if (!live) return;
    // Coming from another view, the composer is not there until the next render.
    if (page === "Coach") requestAnimationFrame(() => input.current?.focus());
    else focusComposer.current = true;
  }
  useEffect(() => {
    if (!focusComposer.current || page !== "Coach" || !input.current) return;
    focusComposer.current = false;
    input.current.focus();
  });
  function startChange(workout: WorkoutTarget, season = combined) {
    if (!live || busy) return;
    setError("");
    if (resume !== workout) setContinuation(undefined);
    setFocus({ key: binding(live), workout, season });
    navigate("Coach");
  }
  function backToWorkout() {
    if (!focus) return;
    setError("");
    setReturnWorkout(focus.workout.sessionId);
    navigate("Training");
    setShowSeason(focus.season);
  }
  async function refreshProposal() {
    if (!live || busy || !canConsult || !update) return;
    setBusy(true);
    setError("");
    try {
      await live.commit(update);
    } catch (e) {
      if (e instanceof InterruptedConsultation) setInterrupted(e);
      else setError(e instanceof Error ? e.message : "Couldn’t update the proposal.");
    } finally { setBusy(false); }
  }
  const excess = focus ? focusedText.trim().length + focus.workout.prefix.length - 1600 : 0;
  const canRequestChange = !!focused && !!focusedText.trim() && excess <= 0;
  const unconfirmed = !!live && !live.disconnected && !!eligible && !live.startedWorkouts?.includes(focus!.workout.sessionId)
    ? focus?.unconfirmed : undefined;
  function checkConversation() {
    if (!live || !focus) return;
    setContinuation({ workout: focus.workout, season: focus.season, key: binding(live), text: focusedText, recheck: true });
    setError("");
    setFocus(undefined);
    requestAnimationFrame(() => (continueChange.current ?? input.current)?.focus());
  }
  async function send(mode: ReviewMode = "manual", record = data, confirmation?: SuggestedAction) {
    const automatic = mode === "automatic";
    if (focus && (!canRequestChange || mode !== "manual" || confirmation)) return;
    const workoutRequest = focused && changeWorkout(focused, focusedText);
    const source = state.messages.at(-2);
    const line = workoutRequest ? workoutRequest.question : confirmation ? source?.role === "athlete" ? source.text : ""
      : automatic ? "Review the latest results." : mode === "answer" ? answer : question;
    const composed = mode === "manual" && !confirmation && !workoutRequest;
    const kept = composed && !!keptWeek;
    const text = composed ? outgoing : line;
    if (!canConsult || busy || stale || !line.trim() || composed && overlong > 0) return;
    if (live && !automatic && !confirmation) setSubmitted(text);
    setBusy(true);
    setError("");
    try {
      if (live && workoutRequest && focused) {
        const next = await live.commit(workoutRequest);
        receivedWorkoutTurn(live, next, false);
        selectMode("discuss");
        return;
      }
      const active = record.state;
      const target = automatic ? reviewAction(active, record.athlete) : mode === "answer" ? answerAction(active, record.athlete) : confirmation ?? action;
      const selected = mode === "manual" && !confirmation ? available : planningState(active, target, undefined, record.athlete).available;
      const intent = { available: selected, question: text, action: target, mode,
        ...(mode === "manual" && !confirmation && selectedDays && { daysEdited: true as const }),
        ...(confirmation && { fromDiscussion: true as const }),
        // A suggested action would plan the current week from words written for another one.
        ...(mode === "manual" && target === "discuss" && !kept && { suggestActions: true as const, ...(live && { suggestGoal: true as const }) }) };
      if (live) {
        const next = await live.commit({ kind: "consult", ...intent, ...(automatic && { requestedReview: true as const }) });
        if (mode === "answer") receivedWorkoutTurn(live, next, true);
        suggest(next.suggestedAction && { action: next.suggestedAction, binding: binding(next) });
      } else {
        const response = await fetch("/consult", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ athlete: record.athlete, state: active, ...intent }), signal: AbortSignal.timeout(380_000) });
        const body = await response.json();
        if (!response.ok) throw Error(body.error || "The Coach couldn’t finish. Try again.");
        const parsed = reply.parse(body);
        const next = respond(record.athlete, active, text, parsed, target, selected, mode, !!confirmation, intent.daysEdited);
        if (!saveLocal(next, { ...record, workout: latest.current.workout })) return;
        suggest(parsed.suggestedAction && { action: parsed.suggestedAction, binding: latest.current.state });
      }
      if (!automatic && !confirmation) {
        if (mode === "answer") setAnswerDraft(undefined);
        else {
          if (context) forgetAsked(context.subject);
          else {
            setDrafts(previous => previous[action] === line ? { ...previous, [action]: "" } : previous);
            setAims(({ [action]: _, ...others }) => others);
          }
          setContext(undefined); setAction("discuss");
        }
      }
    } catch (e) {
      if (e instanceof InterruptedConsultation) setInterrupted(Object.assign(e, { from: composed ? context : undefined }));
      else {
        if (focus && !(e instanceof RefreshInProgress)) {
          const key = e instanceof RetryWorkout ? binding(e.refreshed) : "";
          setFocus({ ...focus, key });
          if (continuation) setContinuation({ ...continuation, key });
        }
        setError(focus && e instanceof RefreshInProgress ? "Training is updating. Your request wasn’t sent."
          : e instanceof z.ZodError ? "The Coach returned an incomplete answer." : e instanceof Error ? e.message : "Couldn’t reach the Coach.");
      }
    } finally { setSubmitted(undefined); setBusy(false); }
  }
  // A new message typed while waiting is a discussion, never a repeat of
  // the paid action. Keep an unsuccessful submission separately for editing.
  if (!sending && nextMessage && !interrupted) {
    const preserved = [...unsent];
    if (question) preserved.push({ text: context ? outgoing : question, action, week: context ? undefined : aims[action]?.week });
    if ((context || action !== "discuss") && drafts.discuss)
      preserved.push({ text: drafts.discuss, action: "discuss", week: aims.discuss?.week });
    setUnsent(preserved);
    // The unsuccessful question is now kept there, not a second time under its subject.
    if (context) forgetAsked(context.subject);
    setDrafts({ ...drafts, ...(!context && { [action]: "" }), discuss: nextMessage });
    setAims(({ discuss: _, ...others }) => {
      if (!context) delete others[action as keyof typeof others];
      return others;
    });
    setContext(undefined);
    setAction("discuss");
    setNextMessage("");
    setFocus(undefined);
  }
  // A refresh or approval can move the week an action plans while a request is still unsent.
  const retargeted = !sending && !nextMessage && !interrupted ? retarget(drafts, aims, targetWeek) : undefined;
  if (retargeted) {
    setDrafts(retargeted.drafts);
    setAims(retargeted.aims);
    if (retargeted.others.length) setUnsent([...unsent, ...retargeted.others]);
    if (retargeted.moved.some(mode => mode === action)) {
      setAction("discuss");
      setAvailable(undefined);
    }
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
  function dismiss() {
    const question = state.question?.text;
    if (!question) return;
    void change({ kind: "dismiss", question }, live ? undefined : { ...data, state: dismissQuestion(state, question) });
  }
  const Title = live ? "h2" : "h1";
  const intro = <section className="workout cp-card">
    <Title>{canConsult ? "Plan your first week" : "Training goals"}</Title>
    <Goals goals={athlete.goals} />
    {blocker ? blockerNotice(blocker)
      : canConsult && <button className="cp-btn primary" onClick={() => ask("plan", requestPlan)}>Plan with Coach</button>}
  </section>;
  const review = draft && <button className="cp-btn review" onClick={() => {
    navigate("Training");
    if (seasonChange) setShowSeason(true);
    else expandReview();
  }}>{seasonChange ? `Review ${scope}` : latestChange ? "Review revised week" : "Review changes"}</button>;
  const proposalMessage = draft && state.draft ? state.messages.findLastIndex(m =>
    m.role === "coach" && m.week === state.draft?.week && m.text === state.draft?.reason && m.action !== "discuss") : -1;
  const proposalLink = live && draft && <ProposalSummary changes={changes} summary={scheduleView} before={approvedView} plan={draft} week={preview.week} season={seasonChange}
    revision={latestChange}>{review}</ProposalSummary>;
  const cardInline = !focus && !earlierProposal && proposalMessage >= 0 && proposalMessage === state.messages.length - 1;
  const movesInCard = cardInline && proposalLink && changes ? new Set([...changes.pairs].filter(([next, old]) => next.day !== old.day)
    .map(([next, old]) => moveLine(preview.week, old.title, old.day, next.day))) : undefined;
  function match(week: string, item: Session) {
    const sessionId = item.id;
    if (!live || !sessionId) return null;
    const actual = linkedWorkout(athlete, state, week, item);
    const choices = matchChoices(athlete, state, week, item);
    const linked = workoutLink(state, item);
    const comparisonText = actual && page !== "Today" && `Logged: ${observedTime(actual)} · Planned: ${time(item.minutes)}`;
    const confirmMatch = (ref: string | null) => {
      if (linked?.feedback) {
        if (!confirm("Unlink this workout and remove its note?")) return;
      }
      void change({ kind: "match", sessionId, ref });
    };
    const note = (feedback: string | null) => {
      void change({ kind: "feedback", sessionId, feedback });
    };
    // Asked only where no record of the sets settles it; answering is optional.
    const held = week === state.week ? { week, plan: state.accepted, results: state.results } : state.archive.find(w => w.week === week);
    const unsettled = !held?.plan || sessionDate(week, item.day) > athlete.asOf || live.activeWorkouts?.includes(sessionId) ? []
      : (item.lifts ?? []).flatMap(({ exercise }) => {
        const { open, answered } = liftOutcome(athlete, state, { ...held, plan: held.plan! }, item, exercise);
        return open ? [{ exercise, answered }] : [];
      });
    const lifts = unsettled.length > 0 && <details className="lift-checks">
      <summary>Lifts completed as planned?</summary>
      {unsettled.map(({ exercise, answered }) => <div className="line" role="group" aria-label={exercise} key={exercise}>
        <span>{exercise}</span>
        <div>{([["Done", true], ["Not done", false]] as const).map(([label, done]) =>
          <button key={label} type="button" className="cp-btn" aria-pressed={answered === done} disabled={busy}
            onClick={() => void change({ kind: "lift", sessionId, exercise, done: answered === done ? null : done })}>{label}</button>)}
        </div>
      </div>)}
    </details>;
    if (linked) return <div className="matched">
      <div className="line">
        <span>{actual ? `Logged · ${stamp(actual.date)}${actual.time ? ` · ${actual.time}` : ""}` : "Check the linked workout"}</span>
        <button disabled={busy} onClick={() => confirmMatch(null)}>Unlink</button>
      </div>
      {actual && (actual.metres !== undefined || actual.effort !== undefined || actual.sets?.length ? <details>
        <summary>{comparisonText || "Logged details"}</summary>
        {actual.metres !== undefined && <p>{distance(actual.metres, actual.sport)}</p>}
        {actual.effort !== undefined && <p>Workout effort · {actual.effort}/10</p>}
        {actual.sets?.map((set, i) => <p key={i}><strong>{set.exercise}</strong> · {setDetails(set)}</p>)}
      </details> : comparisonText && <p>{comparisonText}</p>)}
      {linked.feedback && <p>{linked.feedback}</p>}
      {lifts}
      {actual && <WorkoutNote key={JSON.stringify([sessionId, linked.refs, linked.feedback])} saved={linked.feedback} busy={busy} save={note} />}
    </div>;
    const mark = (reason: string | null) => {
      void change({ kind: "skip", sessionId, reason });
    };
    const missed = skipped(state, item);
    if (missed) return <div className="line">
      <div>{missed.reason && <p>{missed.reason}</p>}</div>
      <button disabled={busy} onClick={() => mark(null)}>Undo skip</button>
    </div>;
    // An open log is the record of this workout until it is finished or removed.
    if (live.activeWorkouts?.includes(sessionId)) return null;
    return <>{lifts}{choices.length > 0 && <details className="match"><summary>Link a logged workout</summary>
      {choices.map((work, index) => {
        const ref = work.refs?.[0];
        return ref && <button key={ref} disabled={busy} onClick={() => confirmMatch(ref)}>
          {stamp(work.date)} · {work.time ?? `Workout ${index + 1}`} · {observedTime(work)}          {work.metres ? ` · ${distance(work.metres, work.sport)}` : ""}{maybeSame(work)}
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
          <button className="cp-btn" disabled={busy}>Save skipped workout</button>
        </form>
      </details>}
    </>;
  }
  // One workout stays one subject when its question changes, such as once it is logged.
  function workoutSubject(week: string, item: Session) {
    return JSON.stringify([sessionDate(week, item.day), item.id, item.title]);
  }
  function workoutPrompt(week: string, item: Session) {
    const date = sessionDate(week, item.day);
    const workout = `${item.title} on ${fullDate(date)}`;
    if (linkedWorkout(athlete, state, week, item) || completed(state, item)) return `Review my ${workout}. What changes, if anything?`;
    if (skipped(state, item)) return `I skipped ${workout}. What changes, if anything?`;
    return date < athlete.asOf ? `I haven’t logged ${workout}. What changes, if anything?` : `What is the purpose of ${workout}?`;
  }
  const skipForm = skipping && <form className="skip-form cp-card" aria-labelledby="skip-subject" onSubmit={async event => {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "");
    if (await change({ kind: "skip", sessionId: skipping.item.id!, reason })) setSkipping(undefined);
  }}>
    <strong id="skip-subject">{skipping.item.title} · {skipping.item.day} {fullDate(sessionDate(skipping.week, skipping.item.day))}</strong>
    <label>Reason (optional)<textarea autoFocus name="reason" rows={2} maxLength={1200} disabled={busy} /></label>
    <div className="line">
      <button type="button" disabled={busy} onClick={() => setSkipping(undefined)}>Cancel</button>
      <button className="cp-btn primary" disabled={busy}>Save skipped workout</button>
    </div>
  </form>;
  const movable = moving?.item.id ? moveDays(athlete, state, moving.week, moving.item.id) : [];
  const moveForm = moving && !!movable.length && <form className="skip-form cp-card" aria-labelledby="move-subject" onSubmit={async event => {
    event.preventDefault();
    const day = movable.find(d => d === new FormData(event.currentTarget).get("day"));
    if (day && await change({ kind: "move", sessionId: moving.item.id!, date: sessionDate(moving.week, moving.item.day), day })) setMoving(undefined);
  }}>
    <strong id="move-subject">{moving.item.title} · {moving.item.day} {fullDate(sessionDate(moving.week, moving.item.day))}</strong>
    <label>Move to<select autoFocus name="day" disabled={busy}>
      {movable.map(d => <option key={d} value={d}>{d} {fullDate(sessionDate(moving.week, d))}</option>)}
    </select></label>
    <div className="line">
      <button type="button" disabled={busy} onClick={() => setMoving(undefined)}>Cancel</button>
      <button className="cp-btn primary" disabled={busy}>Move workout</button>
    </div>
  </form>;
  function workoutActions(week: string, item: Session, target?: WorkoutTarget, approved = true) {
    if (!live) return;
    const change = target && <button className="cp-btn change-workout" aria-label={`Change workout: ${target.subject}`}
      disabled={busy} onClick={() => startChange(target)}>Change workout</button>;
    if (!approved) return change && <div className="workout-actions line">{change}</div>;
    const date = sessionDate(week, item.day);
    const subject = `${item.title} · ${item.day} ${fullDate(date)}`;
    const canOpen = !workoutLink(state, item) && !skipped(state, item) && week >= weekOf(athlete.asOf)
      && !athlete.bookings.some(b => b.date === date && b.sport === item.sport);
    const prompt = workoutPrompt(week, item);
    const from = page === "Training" ? "training" : "coach";
    return <>
      <div className="workout-actions line" data-editable={!!target}>
        {item.id && live.activeWorkouts?.includes(item.id)
          ? <live.Link className="cp-btn" aria-label={`Resume workout: ${subject}`}
              href={`/app/sessions/${item.id}?from=${from}`}>Resume workout</live.Link>
          : canOpen && item.id && <live.Link className="cp-btn" aria-label={`View workout: ${subject}`}
              href={`/app/coach/workout/${item.id}?from=${from}`}>View workout</live.Link>}
        {change}
        {(!target || week !== preview.week) && item.id && !live.sync && !live.activeWorkouts?.includes(item.id) && !live.startedWorkouts?.includes(item.id) &&
          !!moveDays(athlete, state, week, item.id).length && <button className="cp-btn" aria-label={`Move workout: ${subject}`}
            disabled={busy} onClick={() => { setSkipping(undefined); setMoving({ week, item }); }}>Move workout</button>}
        {canOpen && !busy && !live.sync && !draft && date >= athlete.asOf && !athlete.limitations.length &&
          <live.CopyWorkout buttonClass="cp-btn" subject={subject} text={workoutInstructions(date, item)} />}
        {canConsult && <button aria-label={`Discuss workout: ${subject}`} className={target ? "cp-btn" : undefined}
          disabled={busy} onClick={() => askAbout(week, item, prompt)}>Discuss workout</button>}
      </div>
      {match(week, item)}
    </>;
  }
  const schedule = (items: Session[], details: boolean, week = details ? preview.week : todayWeek, approved = !draft) => {
    const primary = week === preview.week;
    const projection = live && (primary ? scheduleView : weeklyView(athlete, state, week, items, live.nativeSwims));
    const diff = primary && changes;
    return days.map(d => {
      const view = details ? preview : state;
      const date = sessionDate(week, d);
      const sessions = (projection?.sessions ?? items).filter(s => s.day === d);
      const additional = (projection?.extra ?? unmatchedWorkouts(athlete, state, week, items)).filter(w => w.date === date);
      const fixed = booked(athlete, week).filter(b => b.date === date);
      const native = projection?.entries.filter(e => e.booking && e.date === date);
      const removed = diff ? diff.removed.filter(s => s.day === d && ![...diff.pairs].some(([next, old]) => old === s && next.day === d)) : [];
      const elsewhere = external.filter(p => p.days.includes(d) && !fixed.some(b => b.sport === p.sport));
      if (!details && !todayPlan && !additional.length && !fixed.length && !elsewhere.length) return null;
      return <section className="row" key={d}>
        <strong aria-current={sessionDate(week, d) === athlete.asOf ? "date" : undefined}>{live ? sessionDate(week, d) === athlete.asOf ? "Today" : `${d} ${Number(sessionDate(week, d).slice(-2))}` : <>{d}<small>{stamp(sessionDate(week, d))}</small></>}</strong>
        <div>{!sessions.length && !additional.length && !fixed.length && !native?.length && !removed.length && !elsewhere.length &&
          <span>{pastDay(athlete, week, d) ? "No log" : items.length ? "Rest" : "Nothing planned"}</span>}
          {elsewhere.map(p => <p key={p.sport}>{sportName(p.sport)} · Planned elsewhere</p>)}
          {[...additional.map((s, i) => ({ at: s.time, node: live ? <Fragment key={`log-${i}`}><div className="log-row"><strong>{live.SportIcon && <live.SportIcon sport={s.sport} />}{sportName(s.sport)}<small>Logged{s.time && ` · ${s.time}`}{maybeSame(s)}</small></strong><span>{observedTime(s)}</span></div>{statedTime(s)}</Fragment>
            : <p key={`log-${i}`}>{sportName(s.sport)} · {observedTime(s)} · Logged{maybeSame(s)}</p> })),
          ...native ? native.map(({ booking: b, actual, item, missed }, i) => ({ at: actual?.time, node: b && <details className="session-review" key={b.id ?? i}>
            <summary><strong>{live?.SportIcon && <live.SportIcon sport={b.sport} />}{b.title}
              {(missed || actual) && <small>{missed ? "Skipped" : `Logged${actual?.time ? ` · ${actual.time}` : ""}${maybeSame(actual)}`}</small>}</strong>
              <span>{actual ? observedTime(actual) : time(b.minutes, b.timeBasis !== "stated")}</span></summary>
            {actual && <p>{time(b.minutes, b.timeBasis !== "stated")} planned{actual.metres && ` · ${distance(actual.metres, actual.sport)} logged`}</p>}
            {actual && statedTime(actual)}
            {!!b.plannedMain?.length && <p>Main set: {b.plannedMain.map(m => `${m.distance} ${m.effort}`).join(", ")}</p>}
            {b.sport === "swim" && b.id && <div className="workout-actions line"><a className="cp-btn" href={`/app/swim/${b.id}?from=coach`}>View swim</a></div>}
            {item && approved && match(week, item)}
          </details> })) : fixed.map((b, i) => ({ at: undefined, node: <div key={b.id ?? i}>{scheduledWorkout(b)}</div> }))]
            // Logged entries with a known time run in clock order; the rest keep their place after them.
            .sort((a, b) => (a.at ?? "99").localeCompare(b.at ?? "99")).map(entry => entry.node)}
          {removed.map((s, i) => {
            const moved = diff && [...diff.pairs].find(([, old]) => old === s)?.[0];
            return <div className="removed" key={i}><s>{s.title}</s> · {moved ? `Moved to ${moved.day}` : "Removed"}</div>;
          })}
          {sessions.map((s, i) => {
            const result = completed(view, s);
            const actual = linkedWorkout(athlete, state, week, s);
            const old = diff ? diff.pairs.get(s) : undefined;
            const target = s.id ? targets.find(t => t.sessionId === s.id && t.date === date) : undefined;
            const change = old ? [old.day !== s.day && `From ${old.day}`, old.title !== s.title && old.title,
              old.minutes !== s.minutes && duration(old.minutes)].filter(Boolean).join(" · ") || prescriptionChange(old, s)
              : diff && diff.added.includes(s) ? "Added" : "";
            const title = `${s.title} · ${actual ? `${observedTime(actual)} logged` : time(result?.minutes ?? s.minutes)}${skipped(state, s) ? " · Skipped" : result ? result.minutes ? " · Done" : " · Skipped" : ""}`;
            return details ? <details key={s.id ?? i} className="session-review" id={primary && s.id ? `plan-${s.id}` : undefined}><summary>{live ? <>
              <strong>{live.SportIcon && <live.SportIcon sport={s.sport} />}{s.title}{change && <small className="change">{old && old.day === s.day && (old.title !== s.title || old.minutes !== s.minutes) && "Was "}{change}</small>}{(skipped(state, s) || actual || result) && <small>{skipped(state, s) || result?.minutes === 0 ? "Skipped" : "Logged"}</small>}</strong>
              <span>{actual ? observedTime(actual) : time(result?.minutes || s.minutes)}</span>
            </> : title}</summary><Prescription item={s} showMissing={!!live && !!draft}
                prior={live && !actual && !skipped(state, s) ? { athlete, date: sessionDate(week, s.day) } : undefined} />
              {actual && statedTime(actual)}
              {workoutActions(week, s, target, approved)}</details>
              : <button key={i} onClick={() => { setDay(d); navigate("Today"); }}>{title}</button>;
          })}</div>
      </section>;
    });
  };
  const additionalWeeks = new Map<string, Session[]>();
  if (live && page === "Training") {
    // Every approved week still to come stays reachable, however far ahead planning has gone.
    for (const w of state.archive) if (w.week >= weekOf(athlete.asOf) && w.week !== preview.week) additionalWeeks.set(w.week, w.plan.sessions);
    if (upcoming && current) additionalWeeks.set(state.week, current.sessions);
    for (const b of [...athlete.bookings, ...live.nativeSwims ?? []]) {
      const week = weekOf(b.date);
      if (week >= weekOf(athlete.asOf) && (!plan || week !== preview.week) && !additionalWeeks.has(week)) additionalWeeks.set(week, []);
    }
  }
  const sortedWeeks = [...additionalWeeks].sort(([a], [b]) => a.localeCompare(b));
  const earlier = sortedWeeks.filter(([week]) => week < preview.week).length;
  const otherWeeks = sortedWeeks.map(([week, sessions]) =>
    <details key={week} className="other-week" open={week === weekOf(athlete.asOf) || !plan && week === state.week}>
      <summary>{sessions.length ? "Approved" : "Scheduled"} · week of {fullDate(week)}</summary>
      {schedule(sessions, true, week, true)}
    </details>);
  const alert = stale ? <div className="error" role="alert">This record changed in another tab.<button onClick={() => location.reload()}>Reload</button></div>
    : error && <div className="error" role="alert">{error}<button onClick={() => setError("")}>Dismiss</button></div>;
  const Content = live ? "div" : "main";
  // A due review replaces Request changes, so the change behind it needn't be typed again.
  // On My plan the approved week's schedule conflict joins the goal conflict in one notice.
  const scheduleIssue = !!live && !draft && page === "Training" && warning || undefined;
  const conflictText = [conflict, scheduleIssue !== conflict && scheduleIssue].filter(Boolean).join(" ");
  const conflictReview = !!live && !draft && !!conflictText && due && !blocked;
  const conflictNotice = live && !draft && conflictText && <div className="follow-up" role="status">
    <span>{conflictText}</span>
    {conflictReview && <button className="cp-btn" onClick={() => { navigate("Coach"); void send("automatic"); }}>Review training</button>}
  </div>;
  const requestChanges = canConsult && !healthPause && (!resuming || draft) && !conflictReview && <button className={live ? "cp-btn" : undefined}
    disabled={busy} onClick={() => ask(update?.action ?? "adjust", "")}>Request changes</button>;
  const decision = draft && !healthPause && <div className="decision" id="plan-decision" tabIndex={-1}>
    {update ? !blocker && <button className="cp-btn primary" disabled={busy || !canConsult} onClick={() => {
      if (live) void refreshProposal();
      else ask(update.action, update.question);
    }}>Ask for update</button>
      : live && seasonChange && !showSeason ? <button className="cp-btn primary" disabled={busy}
        onClick={() => { setShowSeason(true); window.scrollTo(0, 0); }}>Review {scope}</button>
      : reviewDetails && !reviewDetails.expanded ? <button className="cp-btn primary" disabled={busy} onClick={() => {
        reviewDetails.toggle();
        requestAnimationFrame(() => {
          const heading = document.getElementById("prescription-toggle");
          heading?.focus({ preventScroll: true });
          heading?.scrollIntoView({ block: "start" });
        });
      }}>Review changes</button>
      : inProgress ? null
      : <button className="cp-btn primary" disabled={busy} onClick={async () => {
        if (!live && upcoming && unlogged && !confirm(`Start next week with ${unlogged} unreported ${unlogged === 1 ? "workout" : "workouts"}? This closes the current log.`)) return;
        if (live) {
          if (await change({ kind: "decide", accept: true })) {
            setAvailable(undefined); setAction("discuss"); navigate("Training");
          }
          return;
        }
        const accepted = decide(state, true, athlete);
        const dropped = workout && !draftFits(workout, accepted);
        if (dropped && hasInput(workout) && !confirm("Accepting this plan discards your unsaved workout. Continue?")) return;
        const next = await change({ kind: "decide", accept: true }, { ...data, state: accepted, ...(dropped && { workout: undefined }) });
        if (next) {
          selectDay({ week: next.week, asOf: athlete.asOf, day: draft.sessions.find(s => !completed(next, s))?.day ?? "Mon" });
          setAvailable(undefined); setAction("discuss"); navigate("Today");
        }
      }}>{!live ? "Accept in simulation" : seasonChange ? `Accept ${scope}`
        : latestChange ? `Accept whole ${draft.revision?.scope === "block" ? "block" : "week"}`
        : upcoming && !draft.revision ? "Accept week" : "Accept changes"}</button>}
    {update && blocker ? null : requestChanges}
  </div>;
  const decline = draft && <button disabled={busy} onClick={() => {
    if (live && !confirm("Decline this proposal?")) return;
    void change({ kind: "decide", accept: false }, live ? undefined : { ...data, state: decide(state, false, athlete) });
  }}>Decline</button>;
  const inProgressNotice = live && inProgress && <p role="status">{inProgress.title} is in progress. Finish it before accepting, or decline.{" "}
    <live.Link className="cp-btn" href={`/app/coach/workout/${inProgress.id}?from=training`}>Open workout</live.Link></p>;
  // Update and Request changes keep what still fits; this asks for the season to be planned again.
  const rebuild = live && canConsult && !healthPause && <button className="cp-btn" disabled={busy}
    onClick={() => ask("plan", requestRebuild)}>Rebuild season</button>;
  const season = live && plan && <>
    <Season plan={plan} athlete={athlete} preview={preview} timeline={timeline} review={combined} edit={() => live.openProfile("goals")} />
    {!combined && canConsult && <button disabled={busy} onClick={() => ask("discuss", "What should I look for at my next review?")}>Discuss review</button>}
    {!combined && rebuild}
  </>;
  if (live?.profile) return <Activity mode={live.disconnected ? "hidden" : "visible"}><div className="head-coach">{live.profile}</div></Activity>;
  return <Activity mode={live?.disconnected ? "hidden" : "visible"}>
    {live ? <live.Header page={page} busy={busy} openRecord={() => live.openProfile()}
      navigate={navigate} /> : <header><div className="bar"><div className="brand"><svg aria-hidden="true" viewBox="0 0 36 30"><path d="M2 25 13 5M12 25 23 5M22 25 33 5" fill="none" stroke="currentColor" strokeWidth="5"/></svg>Head Coach</div>
      <nav>{pages.map(p => <button key={p} aria-current={p === page ? "page" : undefined} onClick={() => navigate(p)}>{p}{p === "Training" && draft && <i />}</button>)}</nav>
      <button disabled={busy} className="profile" onClick={() => setProfile(true)}>{sample ? "Sample athlete" : "My record"} <svg width="14" height="12" aria-hidden="true" viewBox="0 0 16 12"><path d="M3 4l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2"/></svg></button>
    </div></header>}
    <Content className={live ? "head-coach" : undefined}>
      {!live && (!sample || state.messages.length > 0 || page === "Coach") &&
        <p className="trial">Simulation only. Don’t train from these recommendations.</p>}
      {live && !canConsult && <p role="status">Coaching is unavailable.</p>}
      {page !== "Coach" && alert}
      {busy && page !== "Coach" && <p role="status">{canConsult ? "Reviewing training…" : "Saving…"}</p>}
      {warning && !scheduleIssue && <p role="status">{warning}</p>}
      {blocked && (page === "Today" || page === "Training" && plan) && blockerNotice(blocked)}
      {due && !blocked && (!live || page === "Today") &&
        <button onClick={() => { navigate("Coach"); void send("automatic"); }}>Review training</button>}
      {canConsult && state.question && page !== "Coach" && <div className="follow-up" ref={followUp} role="status">
        <strong>{state.question.text}</strong><button disabled={busy} onClick={answerPrompt}>Answer coach</button>
        <button disabled={busy} onClick={dismiss}>Dismiss</button>
      </div>}
      {(page === "Today" || page === "Training") && moveForm}
      {live ? page === "Today" && <Progress athlete={athlete} state={state} swims={live.nativeSwims} liftTargets={live.liftTargets} actions={workoutActions} review={review || (current && <button className="cp-btn" onClick={() => navigate("Training")}>View plan</button>)}
        ask={canConsult && !busy ? () => ask("discuss", "How does my recent training compare with my goals? What should I change, and why?") : undefined} />
        : <Activity mode={page === "Today" ? "visible" : "hidden"}><div className="spread">
        <section>
          <div className="line"><h2>Today</h2><span>Preview · {fullDate(date)}</span>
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
          {unmatchedWorkouts(athlete, state, todayWeek, todayPlan?.sessions ?? []).filter(w => w.date === date).map((w, i) =>
            <Fragment key={i}><p>Logged · {sportName(w.sport)} · {observedTime(w)}{w.time && ` · ${w.time}`}{maybeSame(w)}</p>{statedTime(w)}</Fragment>)}
          {external.filter(p => p.days.includes(day)).map(p => <article key={p.sport} className="workout cp-card"><h2>{sportName(p.sport)}</h2><p>Planned elsewhere</p></article>)}
          {held.filter(b => b.date === date).map((b, i) => <article key={i} className="workout cp-card">{scheduledWorkout(b)}</article>)}
          {!current && !draft && intro}
          {todayPlan?.sessions.map(s =>
            <Activity key={todayWeek + JSON.stringify(s)} mode={s.day === day ? "visible" : "hidden"}><Workout item={s} logged={completed(state, s)} busy={busy}
              save={log}
              draft={draftFor(workout, todayWeek, s)} begin={skipping => begin(s, skipping)} change={writeWorkout} frozen={stale}
              discuss={() => askAbout(todayWeek, s, completed(state, s)
                ? `Review my ${s.title} on ${s.day}. What changes, if anything?` : `What is the purpose of ${s.title} on ${s.day}?`)} /></Activity>)}
          {current && !todayPlan?.sessions.some(s => s.day === day) && !liveWork.some(w => w.date === date) && !held.some(b => b.date === date) && !external.some(p => p.days.includes(day)) &&
            <article className="workout cp-card"><Title>{pastDay(athlete, todayWeek, day) ? "No log" : resuming ? "No workout planned" : "Rest day"}</Title>
              <button onClick={() => ask("adjust", "")}>Adjust the week</button></article>}
          {current && !draft && !unlogged && <button className="cp-btn primary" disabled={busy} onClick={() => ask("next", requestNext)}>{nextLabel}</button>}
        </section>
        <aside><div className="line"><h2>This week</h2><button onClick={() => navigate("Training")}>View plan</button></div>
          {todayPlan || held.length || liveWork.length || external.some(p => p.days.length) ? schedule(todayPlan?.sessions ?? [], false) : <p>No approved workouts.</p>}
          {todayPlan && <p className="focus">{todayPlan.block}</p>}
        </aside>
      </div></Activity>}
      {page === "Coach" && <section className="narrow chat">
        {live?.instructionNotice}
        {!live && <div className="line"><h2>Coach</h2><strong>{dateRange(messageWeek, sessionDate(messageWeek, "Sun"))}</strong>{review}</div>}
        {live && !focus && draft && !earlierProposal && proposalMessage >= 0 && proposalMessage !== state.messages.length - 1 &&
          <div className="line"><strong>{proposalStale ? "Needs an update" : latestChange ? revisionSummary(latestChange) : changeSubject(changes, preview.week) ?? dateRange(preview.week, sessionDate(preview.week, "Sun"))}</strong>{review}</div>}
        {!focus && alert}
        <div className="messages" aria-live="polite">
          {!state.messages.length && !canConsult && <p>No messages yet.</p>}
          {!focus && !state.messages.length && canConsult && !draft && <>
            <Title>{!plan ? "Your first plan" : "Ask about your training"}</Title>
            {!plan && live && <>
              <Goals goals={athlete.goals} />
              <div className="setup">
                <button className="cp-btn" onClick={() => live.openProfile("goals")}>
                  {athlete.goals.length ? "Edit goals" : "Add goal"}</button>
                {!blocker && <>
                  <button className="cp-btn" onClick={() => live.openProfile("availability")}>Set availability</button>
                  <button className="cp-btn primary" disabled={busy} onClick={() => ask("plan", requestPlan)}>Plan my season</button>
                </>}
              </div>
            </>}
            {!!athlete.history.length && <button className="cp-btn suggestion" onClick={() => ask("discuss", "What stands out in my recent training?")}>Review my training</button>}
          </>}
          {state.messages.map((m, i) => <div key={i} className="turn"
            ref={m.role === "coach" && i === state.messages.length - 1 ? latestReply : undefined}>
            {m.role === "coach" ? <CoachText text={m.text} shown={i === proposalMessage ? movesInCard : undefined} />
              : <p data-role={m.role}>{m.text}</p>}
            {live?.suggestedGoal && i === state.messages.length - 1 && m.role === "coach" && !m.withdrawn &&
              <div className="proposal-link">
                <strong>{live.suggestedGoal.name}</strong><span>{fullDate(live.suggestedGoal.date)}</span>
                <button className="cp-btn review" disabled={busy} onClick={() => live.openProfile("goals", true)}>Review goal</button>
              </div>}
            {cardInline && i === proposalMessage && proposalLink}
            {live && current && !draft && m.role === "decision" && i === state.messages.length - 1 &&
              <button className="cp-btn" onClick={() => navigate("Training")}>View schedule</button>}
            {m.role === "athlete" && <div className="recall">
              {m.week && m.week !== messageWeek && <span>Week of {stamp(m.week)}</span>}
              <details><summary aria-label={`Message actions, ${i + 1}`}>•••</summary><button disabled={busy} onClick={() => {
                const keep = !remembered[i];
                if (live && keep) { live.remember?.(i); return; }
                if (live && !keep && !confirm("Forget this instruction?")) return;
                void change({ kind: "remember", index: i, keep }, live ? undefined : { ...data, state: rememberMessage(state, i, keep) });
              }}>{remembered[i] ? "Forget" : "Remember"}</button></details>
            </div>}
          </div>)}
          {!focus && !earlierProposal && proposalMessage === -1 && proposalLink}
          {live && !focus && chatBlocker && blockerNotice(chatBlocker)}
          {submitted && <p data-role="athlete">{submitted}</p>}
          {busy && <p role="status">{canConsult ? "Reviewing training…" : "Saving…"}</p>}
          {!focus && canConsult && state.question && !activeAnswer?.open && <div className="follow-up"><strong>{state.question.text}</strong>
            <button disabled={busy} onClick={answerPrompt}>Answer coach</button>
            <button disabled={busy} onClick={dismiss}>Dismiss</button></div>}
          {!focus && canConsult && suggestion && <button className="cp-btn suggestion" disabled={busy}
            onClick={() => void send("manual", data, suggestion.action)}>{suggestion.action === "plan" ? actionNames.plan
              : `${suggestion.action === "next" ? "Plan" : "Draft changes"} · ${dateRange(targetWeek(suggestion.action), sessionDate(targetWeek(suggestion.action), "Sun"))}`}</button>}
          <div ref={conversationEnd} />
        </div>
        {!focus && canConsult && !!unsent.length && <div className="shortcuts"><button disabled={busy} onClick={() => {
          const [saved, ...others] = unsent;
          if (!saved) return;
          // A subject's question stays with its subject; anything else this displaces joins the others.
          const shown = context ? undefined : action;
          const displaced = [...new Set([shown, saved.action])].flatMap(mode =>
            mode && drafts[mode] ? [{ text: drafts[mode], action: mode, week: aims[mode]?.week }] : []);
          setUnsent([...others, ...displaced]);
          selectMode(saved.action);
          setDrafts({ ...drafts, ...(shown && { [shown]: "" }), [saved.action]: saved.text });
          setAims(previous => {
            const rest = { ...previous };
            if (shown) delete rest[shown];
            delete rest[saved.action];
            return { ...rest, ...(saved.week && { [saved.action]: { week: saved.week } }) };
          });
          input.current?.focus();
        }}>Restore other draft</button></div>}
        {!focus && resume && continuation && <div className="shortcuts">
          <button ref={continueChange} disabled={busy} onClick={() => startChange(resume, continuation.season)}>
            Continue change · {resume.session.title} · {stamp(resume.date)}
          </button>
        </div>}
        {!focus && !resume && canConsult && !activeAnswer?.open && action === "discuss" && !context && !question && !suggestion && !live?.suggestedGoal && (!draft || !live) &&
          <div className="shortcuts">
            {!plan && !blocker && (!live || state.messages.length > 0) && <button type="button" disabled={busy} onClick={() => ask("plan", requestPlan)}>Plan my season</button>}
            {plan && !healthPause && !proposalStale && (!resuming || draft) && <button type="button" disabled={busy} onClick={() => ask("adjust", "")}>Request changes</button>}
            {current && !healthPause && !draft && <button type="button" disabled={busy} onClick={() => ask("next", requestNext)}>{nextLabel}</button>}
          </div>}
        {focus && !submitted ? <form className="composer cp-card focused-change" onKeyDown={submitShortcut}
          onSubmit={e => { e.preventDefault(); void send(); }}>
          <div className="change-context">
            <details>
              <summary id="change-subject"><strong>{focus.workout.session.title}</strong>
                <span>{focus.workout.session.day} {fullDate(focus.workout.date)} · <span>{duration(focus.workout.session.minutes)}</span></span>
              </summary>
              <Prescription item={focus.workout.session} />
            </details>
            <button type="button" onClick={backToWorkout}>Back to plan</button>
          </div>
          {!busy && (!focused || error) && <p role="alert">{live?.disconnected ? "Refresh to check the conversation." : unconfirmed ?? (focused ? error
            : live?.startedWorkouts?.includes(focus.workout.sessionId) ? "This workout has a log. Check it in My plan."
            : !eligible ? "This workout is no longer available to change. Check My plan."
            : `${error || "The plan changed."} Reopen the workout to check your request.`)}</p>}
          <textarea autoFocus ref={input} aria-label="Workout change" aria-describedby={excess > 0 ? "change-subject change-length" : "change-subject"}
            aria-invalid={excess > 0} rows={2} value={focusedText} placeholder="What would you like to change?"
            onChange={e => setWorkoutText(focus.workout, e.target.value)} />
          {excess > 0 && <p role="alert" id="change-length">Shorten your request by {excess} {excess === 1 ? "character" : "characters"}.</p>}
          <div className="change-actions">
            {unconfirmed && !busy ? <button type="button" className="cp-btn primary" onClick={checkConversation}>Check conversation</button> : <>
              <button type="button" onClick={() => {
                setError(""); setFocus(undefined);
                requestAnimationFrame(() => input.current?.focus());
              }}>Back to chat</button>
              <button type="submit" className="cp-btn primary" aria-describedby="change-subject" disabled={busy || !canRequestChange}>
                {focused && error ? "Try again" : "Request change"}
              </button>
            </>}
          </div>
        </form> : canConsult && (activeAnswer?.open && state.question && !submitted && !busy ? <form className="composer cp-card" onKeyDown={submitShortcut} onSubmit={e => { e.preventDefault(); void send("answer"); }}>
          <label>{state.question.text}<textarea autoFocus rows={2} maxLength={1600} value={answer} disabled={busy} onChange={e => setAnswerDraft({ ...activeAnswer, text: e.target.value })} /></label>
          <button type="submit" className="cp-btn primary" disabled={busy || !answer.trim() || !!live && chatAction !== "discuss" && !!chatBlocker}>Send answer</button>
          <button type="button" disabled={busy} onClick={deferAnswer}>Later</button>
          <button type="button" disabled={busy} onClick={dismiss}>Dismiss</button>
        </form> : <form className="composer cp-card" onKeyDown={submitShortcut} onSubmit={e => { e.preventDefault(); void send(); }}>
          {context && drafts.discuss && <div className="shortcuts"><button type="button" disabled={busy} onClick={() => selectMode("discuss")}>Back to my draft</button></div>}
          {keptWeek && !submitted &&
            <p className="draft-week">Written for {dateRange(keptWeek, sessionDate(keptWeek, "Sun"))}</p>}
          {about && !submitted && <p className="draft-week">About {about}</p>}
          {overlong > 0 && !submitted && <p role="alert" className="draft-week">Shorten your message by {overlong} {overlong === 1 ? "character" : "characters"}.</p>}
          {live && action !== "discuss" && <div className="shortcuts">
            {(action !== "plan" || isNextDraft(state, athlete)) && <span>{dateRange(targetWeek(action), sessionDate(targetWeek(action), "Sun"))}</span>}
            <button type="button" disabled={busy} onClick={() => selectMode("discuss")}>{drafts.discuss ? "Back to my draft" : "Cancel"}</button>
          </div>}
          {!live && action !== "discuss" && <><div className="line"><strong>{actionNames[action]} · Available days</strong>
            <button type="button" disabled={busy} onClick={() => selectMode("discuss")}>Back to chat</button></div>
            <Availability available={available} change={setAvailable} disabled={busy} elapsed={days.filter(d => pastDay(athlete, messageWeek, d))} /></>}
          <textarea ref={input} aria-label="Message" rows={live ? 1 : 3} placeholder={action === "adjust" && !submitted ? "What would you like to change?" : "Message Coach"} disabled={!live && busy} maxLength={1600} value={submitted ? nextMessage : question} onChange={e => submitted ? setNextMessage(e.target.value) : setQuestion(e.target.value)} />
          <button type="submit" className="cp-btn primary" disabled={busy || !question.trim() || overlong > 0 || !!live && action !== "discuss" && !!chatBlocker}>{live && !submitted && action !== "discuss" ? actionNames[action] : "Send"}</button>
        </form>)}
      </section>}
      {page === "Training" && skipForm}
      {page === "Training" && (plan ? <div className="spread training" data-review={!!live && combined}
        data-home={home || undefined} data-season={!!live && showSeason && !draft || undefined}>
        <section className={live ? "week" : "cp-card"}>
          <div className="phase-heading">
          {live ? draft ? <>
            <div className="plan-switch" role="group" aria-label="Plan view">
              <button aria-pressed={!showSeason} onClick={() => setShowSeason(false)}>{weekLabel}</button>
              <button aria-pressed={showSeason} onClick={() => setShowSeason(true)}>Season</button>
              <span>{earlierProposal ? "Earlier proposal" : seasonChange ? "Proposed season" : plan.revision ? "Proposed block" : "Proposed week"}</span>
            </div>
            {!combined && <><h2 className="week-title">{showSeason ? `Through ${fullDate(plan.phases.at(-1)!.through)}` : dateRange(preview.week, sessionDate(preview.week, "Sun"))}
              {!showSeason && <span>{weeklyTime}</span>}</h2>
            {phase && <div className="phase">{[phase.phase.focus, phase.position].filter(Boolean).join(" · ")}</div>}
            {goal && <div className="aim">{goalDate(goal) ? "Next" : "Goal"}: {goalTitle(goal)}{goalDate(goal) && ` · ${stamp(goalDate(goal)!)}`}</div>}</>}
          </> : showSeason && <>
            <button type="button" className="text-action back" onClick={() => setShowSeason(false)}>← {weekLabel}</button>
            <dl className="season-stats">
              {phase && <div><dt>Now</dt><dd>{phase.phase.focus}</dd>{phase.position && <dd>{phase.position}</dd>}</div>}
              {goal && <div><dt>{goalDate(goal) ? "Next event" : "Goal"}</dt><dd>{goalTitle(goal)}</dd>{goalDate(goal) && <dd>{fullDate(goalDate(goal)!)}</dd>}</div>}
            </dl>
            <SeasonBar timeline={timeline} today={athlete.asOf} start={preview.week} onPhase={openPhase} />
          </> : <div className="line"><h2>{draft ? `Proposed ${conflict ? "season" : plan.revision?.scope ?? "week"}` : resuming ? "Previous plan" : "Approved week"}</h2><span>Week of {fullDate(preview.week)}</span></div>}
          {!live && <div className="focus"><CoachText text={plan.block} /></div>}
          </div>
          {live && !showSeason && todayView && <TodayCard athlete={athlete} state={todayView.state} week={todayView.week} view={todayView.view}
            approved={!!draft} SportIcon={live.SportIcon} Link={live.Link} swimHref={id => `/app/swim/${id}?from=coach`} />}
          {live && <aside className={draft ? undefined : "active-controls"}>
            {combined && <div className="review-links" role="navigation" aria-label="Proposal">
              <ReviewLink to="review-season">Phases</ReviewLink>
              <ReviewLink to="review-week">{dateRange(preview.week, sessionDate(preview.week, "Sun"))}</ReviewLink>
              {decision && (!update || !blocker) && <ReviewLink to="plan-decision">{update ? "Update" : "Decision"} ↓</ReviewLink>}
            </div>}
            <div className={draft ? "proposal" : "plan-history"} data-combined={combined}>
              {decline}
              {proposalStale && <p role="status">{canConsult ? "Your record changed. This proposal needs an update." : "This proposal needs an update when coaching is available."}</p>}
              {proposalStale && blocker && !healthPause && blockerNotice(blocker)}
              {inProgressNotice}
              {combined && <div className="season-reason" id="review-season" tabIndex={-1}>
                <h2>{firstSeason ? `Through ${fullDate(plan.phases.at(-1)!.through)}` : "Season changes"}</h2>
                <CoachText text={seasonReason ?? plan.block} />
                {plan.revision && <details><summary>Training behind this change</summary>
                  <small>Weeks starting {plan.revision.weeks.map(fullDate).join(", ")}</small>
                </details>}
              </div>}
              {combined ? <>
                <div className="review-phases">{previousPlan
                  ? <PhaseChanges before={{ ...previousPlan, phases: previousPlan.phases.filter(p => p.through >= preview.week) }} after={plan} timeline={season} />
                  : season}</div>
                <WeekReview changes={changes} summary={scheduleView} before={approvedView} week={preview.week} reason={state.draft?.reason !== seasonReason ? state.draft?.reason : undefined}>
                  {plan.block !== state.draft?.reason && plan.block !== seasonReason && <CoachText text={plan.block} />}
                  {schedule(visible, true)}
                  <ReservedTime reserved={scheduleView.reserved} />
                  <details className="review-point"><summary>Next review</summary>
                    <p>{plan.reassess}</p>
                    {canConsult && <button disabled={busy} onClick={() => ask("discuss", "What should I look for at my next review?")}>Discuss review</button>}
                  </details>
                </WeekReview>
              </> : !(showSeason && !draft) && <PlanChanges state={state} plan={plan} week={preview.week} changes={changes} weeklyReason={weeklyReason} review={reviewDetails}
                totals={approvedView && { before: approvedView.time, after: scheduleView.time }} />}
              {latestChange && <RevisedWorkout revision={latestChange} />}
              {decision}
              {combined && <div className="review-return"><ReviewLink to="review-season">Back to phases ↑</ReviewLink>
                <button onClick={() => live.openProfile("goals")}>Edit goals</button>{rebuild}</div>}
            </div>
            {!draft && !showSeason && <>
              <div className="plan-actions">{requestChanges}
                <button type="button" className="text-action" onClick={() => live.openProfile("availability")}>Edit schedule</button>
                {(resuming || ahead) && planNext && <button className={resuming ? "cp-btn primary" : "cp-btn"} disabled={busy} onClick={planNext}>{nextLabel}</button>}
                {ahead && canConsult && <button type="button" className="cp-btn" disabled={busy}
                  onClick={() => ask("discuss", `What should I know about the week starting ${fullDate(nextDate)}?`)}>Ask about next week</button>}
              </div>
              {current && !resuming && !ahead && <NextWeek week={nextWeek(state)} busy={busy} planLabel={nextLabel} plan={planNext}
                ask={canConsult ? () => ask("discuss", `What should next week, starting ${fullDate(nextWeek(state))}, look like?`) : undefined} />}
            </>}
          </aside>}
          {home && <div className="season-home">
            <SeasonBar timeline={timeline} today={athlete.asOf} start={preview.week} onOpen={() => { setShowSeason(true); window.scrollTo(0, 0); }} />
            {goal && <div className="aim">{goalDate(goal) ? "Next" : "Goal"}: {goalTitle(goal)}{goalDate(goal) && ` · ${stamp(goalDate(goal)!)}`}</div>}
          </div>}
          {!(live && combined) && <div className="workouts">
          {conflictNotice}
          {live && showSeason ? season : <>
          {home && otherWeeks.slice(0, earlier)}
          {home && <div className="line week-heading"><h2 className="week-title" tabIndex={-1}>{weekLabel}</h2>
            <span>{dateRange(preview.week, sessionDate(preview.week, "Sun"))} · {resuming ? `${duration(scheduleView.logged)} logged` : weeklyTime}</span></div>}
          {live && changes && needsPrescriptionReview(changes) && (!reviewDetails || reviewDetails.expanded) ?
            plan.block !== state.draft?.reason && <details className="review-summary"><summary>Week focus</summary><CoachText text={plan.block} /></details>
            : live && <div className="focus"><CoachText text={weeklyReason ?? plan.block} /></div>}
          {summary?.overrun && athlete.weeklyLimit !== null && <p role="status">You logged {duration(summary.logged, summary.estimated)}, above your {duration(athlete.weeklyLimit)} weekly limit.</p>}
          {live && schedule(visible, true)}
          {!live && summary && <p>{resuming ? "Prescribed" : "Planned"} · {resuming ? duration(prescribedMinutes(plan)) : weeklyTime}</p>}
          {summary && (!resuming || draft) && <ReservedTime reserved={summary.reserved} />}
          {summary && weekly && <details className="review-summary">
            <summary>{weekly.includesLogged ? "Logged and planned" : "Planned"} · {weeklyTime}</summary>
            <table aria-label="Weekly time"><tbody>
              <tr><th scope="row">Logged · week of {stamp(weekly.week)}</th>
                <td>{!weekly.sessions ? "No logged sessions" : !weekly.untimed ? duration(weekly.logged, weekly.estimated)
                  : weekly.logged ? `${duration(weekly.logged, weekly.estimated)} + ${weekly.untimed} untimed` : time(null)}</td></tr>
              {weekly.difference !== null && <tr><th scope="row">Change</th>
                <td>{weekly.difference > 0 ? "+" : weekly.difference < 0 ? "−" : ""}{duration(Math.abs(weekly.difference), !!estimate)}</td></tr>}
            </tbody></table>
          </details>}
          {block && <details className="review-summary">
            <summary>Block through {fullDate(block.blockThrough)}</summary>
            <p>{block.reason}</p><p>Based on weeks starting {block.weeks.map(stamp).join(", ")}</p>
          </details>}
          {!live && plan.revision && <details className="review-summary"><summary>Block through {stamp(plan.revision.blockThrough)}</summary>
            <p>{plan.revision.reason}</p><p>Based on weeks starting {plan.revision.weeks.map(stamp).join(", ")}</p>
            {!live && draft && current && <details><summary>Compare with current plan</summary><p>{current.block}</p>
              {plan.revision.scope === "season" && current.phases.map(p => <p key={p.through}>Through {stamp(p.through)} · {p.focus}</p>)}</details>}
          </details>}
          {comparison && <details className="review-summary" open>
            <summary>Review of {stamp(state.week)}{unlogged > 0 && ` · ${unlogged} unreported`}</summary>
            {state.draft?.reason && <CoachText text={state.draft.reason} />}
            <table><caption>Coach workouts</caption>
              <tbody><tr><th scope="row">Previous plan</th><td>{duration(comparison.prescribedMinutes)}</td></tr>
                <tr><th scope="row">Logged</th><td>{loggedTime(comparison)}</td></tr>
                <tr><th scope="row">Proposed</th><td>{duration(prescribedMinutes(plan))}</td></tr></tbody></table>
          </details>}
          {!live && <>{schedule(visible, true)}{proposalStale && <p role="status">This proposal needs an update.</p>}{decision}{decline}
          {!draft && requestChanges}
          {canConsult && current && !draft && !(resuming && blocked) && <button className="cp-btn primary" disabled={busy} onClick={() => ask("next", requestNext)}>{nextLabel}</button>}
          </>}
          {home ? otherWeeks.slice(earlier) : otherWeeks}
          {!live && state.archive.length > 0 && <><h3>Past weeks</h3>{state.archive.slice().reverse().map(w => {
            const review = weekReview(w, athlete, state);
            return <details key={w.week}><summary>{stamp(w.week)} {w.week.slice(0, 4)} · Logged: {loggedTime(review)}</summary>
              <p>{w.plan.block}</p>{review.sessions.map((s, i) => <p key={i}>{s.day} · {labels[s.sport]} · {s.status === "unknown" ? "Unreported" : s.status === "skipped" ? "Skipped" : time(s.actualMinutes)}{s.effort && ` · Effort ${s.effort}/10`}{s.feedback && ` · ${s.feedback}`}</p>)}
              {review.unreportedBookings.map((b, i) => <p key={i}>{stamp(b.date)} · {b.title} · Unreported</p>)}</details>;
          })}</>}
          </>}
          </div>}
        </section>
        {!live && <section className="cp-card">{!draft && conflict && <p role="status">{conflict}</p>}
          <Season plan={plan} athlete={athlete} preview={preview} /></section>}
      </div> : <div className="narrow">{intro}{otherWeeks}</div>)}
    {profile && !live && <Profile data={data} canConsult={canConsult} close={() => setProfile(false)} change={async next => {
      const { regularDays, available, reminders, delegated } = next.state;
      if (next.state === state) { setProfile(false); return; }
      const updated = await change({ kind: "preferences", available: regularDays ?? available, reminders, delegated }, next);
      if (updated) {
        setProfile(false);
        selectDay(next.workout && { week: updated.week, asOf: next.athlete.asOf, day: next.workout.session.day });
        setAvailable(updated.available); setQuestion(""); setAnswerDraft(undefined); setAction("discuss");
        navigate(updated.pending ? "Training" : "Today");
      }
    }} />}
    </Content>
  </Activity>;
}
