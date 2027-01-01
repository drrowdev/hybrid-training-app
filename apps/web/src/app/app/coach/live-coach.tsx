"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CopyWorkout } from "@/components/ui/CopyWorkout";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProgramTabs } from "@/components/program/ProgramTabs";
import { ProgramIcon } from "@/components/program/ProgramDialog";
import tabs from "@/components/program/ProgramBuilder.module.css";
import { useCoachKeyboard } from "@/components/coach/useCoachKeyboard";
import { profileSection, type ProfileSection } from "@/lib/coach/profile-navigation";
import { App, type CoachHeaderProps, type Page } from "../../../../../coach/src/App";
import { canRetryWorkout, decisionConfirmed, InterruptedConsultation, liveSnapshot, RefreshInProgress, RetryWorkout, type Command, type Live } from "../../../../../coach/src/live";
import { fullDate } from "../../../../../coach/src/record";
import styles from "./live-coach.module.css";
import { CoachProfile } from "./coach-profile";

const sections = [
  { page: "Training", label: "My plan", href: "/app/coach?view=training" },
  { page: "Coach", label: "Ask Coach", href: "/app/coach?view=chat" },
  { page: "Today", label: "Progress", href: "/app/coach?view=results" },
] as const;

export function coachPage(view: string | null, state?: Live["state"]): Page {
  return sections.find(section => section.href === `/app/coach?view=${view}`)?.page
    ?? (state?.pending || state?.accepted ? "Training" : "Coach");
}

function navigate(next: Page, profile?: ProfileSection, reviewGoal = false, rememberIndex?: number) {
  const target = sections.find(section => section.page === next)!;
  const url = target.href + (profile ? `&profile=${profile}` : "") + (reviewGoal ? "&review=goal" : "") +
    (rememberIndex === undefined ? "" : `&remember=${rememberIndex}`);
  // Next synchronizes useSearchParams with native history without remounting the journal.
  if (location.pathname !== "/app/coach" || location.pathname + location.search === url) return;
  if (history.state?.coachBack === url) history.back();
  else history.pushState({ coachBack: location.pathname + location.search }, "", url);
}

function SportIcon({ sport }: { sport: string }) {
  return <span className={styles.sport} data-sport={sport}>
    {sport === "bike" ? <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <circle cx="5" cy="16" r="4" /><circle cx="19" cy="16" r="4" /><path d="M5 16l4-8 4 8H5m8 0 4-8H9L8 5H5m14 11L16 5h4" />
    </svg> : <ProgramIcon kind={sport === "strength" ? "strength" : sport === "swim" ? "swimming" : sport === "run" ? "running" : "hybrid"} />}
  </span>;
}

export function CoachHeader({ page, navigate, busy, openRecord }: CoachHeaderProps) {
  return <>
    <PageHeader title="Head Coach" actions={
      <button className={`cp-btn ${styles.profile}`} disabled={busy} onClick={openRecord}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="12" cy="7" r="4" /><path d="M3 22v-2a7 7 0 0 1 7-7h4a7 7 0 0 1 7 7v2" />
        </svg>My profile</button>
    } />
    <ProgramTabs label="Coach sections">
      {sections.map(section => <Link key={section.page} className={`${tabs.tab} ${styles.tab}`} href={section.href} prefetch={false}
        aria-current={page === section.page ? "page" : undefined}
        onNavigate={event => { event.preventDefault(); navigate(section.page); }}>
        {section.label}
      </Link>)}
    </ProgramTabs>
  </>;
}

class RefreshUnavailable extends Error {}
class RecordConflict extends Error {}
class WorkoutRefused extends Error {}

export function sameRecord(before: Live, next: Live) {
  return before.scope === next.scope && before.version === next.version && before.revision === next.revision;
}

export function refreshedRecord(before: Live | undefined, next: Live): Live {
  if (!before?.suggestedGoal || next.suggestedGoal || !sameRecord(before, next) || next.sync || next.reviewing) return next;
  return { ...next, suggestedGoal: before.suggestedGoal };
}

async function request(current?: Live, command?: Command) {
  const response = await fetch("/api/head-coach", {
    cache: "no-store",
    headers: { "X-Head-Coach": "4", ...(command && { "content-type": "application/json" }) },
    ...(current && command && {
      method: "POST",
      body: JSON.stringify({ version: current.version, revision: current.revision, command }),
    }),
  });
  if (!command && response.status >= 500) throw new RefreshUnavailable();
  const body = await response.json();
  if (command && response.status === 409) throw new RecordConflict(body.error);
  if (command?.kind === "consult" && command.workout && response.status === 422 && body.code === "workout_rejected")
    throw new WorkoutRefused(body.error);
  if (!response.ok) throw Error(body.error || "Couldn’t read your training record.");
  const snapshot = liveSnapshot.safeParse(body);
  if (!snapshot.success) {
    if (command) throw new SyntaxError("Couldn’t confirm the change. Check your training record.");
    throw new RefreshUnavailable();
  }
  return snapshot.data;
}

/** One send and, if it fails, one readback. Nothing is sent again. */
export async function sendChange(record: Live, command: Command, read: (refreshed: Live) => void,
  readFailed: (error: unknown, message?: string) => void) {
  try {
    return await request(record, command);
  } catch (e) {
    const interrupted = e instanceof TypeError || e instanceof SyntaxError;
    let retry: RetryWorkout | undefined;
    try {
      const refreshed = await request();
      read(refreshed);
      if (e instanceof WorkoutRefused && command.kind === "consult" && command.workout &&
        canRetryWorkout(record, refreshed, command.workout)) retry = new RetryWorkout(e.message, refreshed);
      if (interrupted && command.kind === "decide" && decisionConfirmed(record, refreshed, command.accept)) return refreshed;
    } catch (readError) {
      readFailed(readError, !interrupted ? undefined
        : command.kind !== "consult" ? "Couldn’t confirm the change. Refresh to check your training record."
        : command.workout ? "Couldn’t confirm delivery. Refresh to check the conversation." : undefined);
      if (e instanceof RecordConflict) throw new Error("Your record changed. Check it before trying again.");
    }
    if (retry) throw retry;
    if (e instanceof RecordConflict) {
      if (command.kind === "decide") throw new Error("Your plan changed. Review the latest schedule before deciding.");
      if (command.kind === "consult" && command.workout) throw new Error("Your training record changed.");
      if (command.kind === "consult") throw new Error("Your record changed. Check the conversation before sending again.");
      throw new Error("Your record changed. Check the latest details before trying again.");
    }
    if (interrupted && command.kind !== "consult") throw new Error("Couldn’t confirm the change. Check your training record.");
    if (interrupted && command.kind === "consult" && command.mode !== "automatic")
      throw new InterruptedConsultation(record, command);
    throw e;
  }
}

export function LiveCoach() {
  const shell = useCoachKeyboard();
  const query = useSearchParams();
  const profile = profileSection(query.get("profile"));
  const workoutId = query.get("workout"), workoutAction = query.get("action");
  const intent = workoutId && (workoutAction === "ask" || workoutAction === "change" || workoutAction === "skip")
    ? { workout: workoutId, action: workoutAction } as const : undefined;
  const [record, setRecord] = useState<Live>();
  const [remember, setRemember] = useState<{ index: number; source: Live }>();
  const [instruction, setInstruction] = useState<{ scope: string; version: Live["version"]; until?: string }>();
  const rememberIndex = profile === "memory" && remember && String(remember.index) === query.get("remember") &&
    record && sameRecord(remember.source, record) && !record.sync && !record.reviewing ? remember.index : undefined;
  const page = coachPage(query.get("view"), record?.state);
  const origin = sections.find(section => section.page === page)!;
  const [error, setError] = useState("");
  const [disconnected, setDisconnected] = useState(false);
  const pending = useRef(false);
  const reading = useRef<Promise<Live | undefined> | null>(null);
  function readFailed(error: unknown, message = "Couldn’t refresh your training record.") {
    if (error instanceof TypeError || error instanceof SyntaxError || error instanceof RefreshUnavailable) {
      setDisconnected(true);
      setError(message);
    } else {
      setRecord(undefined);
      setDisconnected(false);
      setError(error instanceof Error ? error.message : "Couldn’t read your training record.");
    }
  }
  const read = useCallback(async () => {
    pending.current = true;
    try {
      let next = await request();
      if (next.sync && !next.reviewing) {
        try {
          next = await request(next, { kind: "sync" });
        } catch (error) {
          next = await request();
          if (next.sync && !next.reviewing) throw error;
        }
      }
      setRecord(previous => refreshedRecord(previous, next));
      setDisconnected(false);
      setError("");
      return next;
    } catch (e) {
      readFailed(e);
      return undefined;
    } finally {
      pending.current = false;
    }
  }, []);
  const refresh = useCallback(() => {
    if (pending.current || document.hidden) return;
    reading.current = read();
  }, [read]);
  async function refreshProfile() {
    // A focus refresh started before the goal write may still be returning the old proposal.
    await reading.current;
    reading.current = read();
    return reading.current;
  }
  const loading = !record && !error;
  useEffect(() => {
    const initial = loading ? window.setTimeout(refresh, 0) : undefined;
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(initial);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [refresh, loading]);
  useEffect(() => {
    if (disconnected || !(record?.reviewing || record?.sync)) return;
    const timer = setTimeout(refresh, 5000);
    return () => clearTimeout(timer);
  }, [record, refresh, disconnected]);
  async function commit(command: Command) {
    if (!record || disconnected || pending.current) throw new RefreshInProgress("Training is updating. Try again.");
    pending.current = true;
    try {
      const next = await sendChange(record, command,
        refreshed => setRecord(previous => refreshedRecord(previous, refreshed)), readFailed);
      setRecord(next);
      if ((command.kind === "remember" && command.keep) || (command.kind === "preferences" && command.fromMessage !== undefined)) {
        const until = command.kind === "remember" ? command.until :
          command.reminderExpiry?.find(e => !record.state.reminders.includes(e.line))?.until;
        setInstruction({ scope: next.scope, version: next.version, until });
      }
      setError("");
      return next;
    } finally { pending.current = false; }
  }
  return <div ref={shell} className={styles.live}>
    {(!record || disconnected) && <PageHeader title="Head Coach" />}
    {record && !disconnected && error && <p role="alert">{error}</p>}
    {record && <App key={record.scope} live={{ ...record, commit, CopyWorkout, Link, disconnected, page, navigate, Header: CoachHeader, SportIcon,
      ...(intent && { intent }),
      clearIntent: () => history.replaceState(history.state, "", "/app/coach?view=training"),
      openProfile: (section, reviewGoal) => navigate(page, section ?? "home", reviewGoal),
      remember: index => {
        setInstruction(undefined);
        setRemember({ index, source: record });
        navigate(page, "memory", false, index);
      },
      instructionNotice: instruction?.scope === record.scope && instruction.version === record.version &&
        <div className="instruction-notice" role="status">
          <span>{instruction.until ? `Instruction saved through ${fullDate(instruction.until)}` : "Ongoing instruction saved"}</span>
          <button aria-label="View saved instructions" onClick={() => { setInstruction(undefined); navigate(page, "memory"); }}>View</button>
        </div>,
      profile: profile && <CoachProfile key={`${profile}:${query.get("remember") ?? ""}`} record={record} commit={commit} refresh={refreshProfile}
        rememberIndex={rememberIndex} openPlan={() => navigate("Training")}
        suggestion={profile === "goals" && query.get("review") === "goal" ? record.suggestedGoal : undefined}
        section={profile} origin={origin} show={section => navigate(page, section)} />,
    }} />}
    {disconnected ? <div><p role="alert">{error}</p><button className="cp-btn" onClick={refresh}>Refresh record</button></div> : !record && <div>
      {error ? <><p role="alert">{error}</p><button className="cp-btn" onClick={() => location.reload()}>Reload</button> <Link href="/app">Today</Link></> :
        <p role="status">Loading training…</p>}
    </div>}
  </div>;
}
