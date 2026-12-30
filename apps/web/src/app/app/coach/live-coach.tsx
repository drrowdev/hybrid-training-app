"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CopyWorkout } from "@/components/ui/CopyWorkout";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProgramTabs } from "@/components/program/ProgramTabs";
import tabs from "@/components/program/ProgramBuilder.module.css";
import { useCoachKeyboard } from "@/components/coach/useCoachKeyboard";
import { App, type CoachHeaderProps, type Page } from "../../../../../coach/src/App";
import { InterruptedConsultation, liveSnapshot, type Command, type Live } from "../../../../../coach/src/live";
import styles from "./live-coach.module.css";
import { CoachProfile } from "./coach-profile";

const sections = [
  { page: "Coach", label: "Conversation", href: "/app/coach" },
  { page: "Training", label: "Training", href: "/app/coach?view=training" },
  { page: "Today", label: "Results", href: "/app/coach?view=results" },
] as const;

function navigate(next: Page) {
  const target = sections.find(section => section.page === next);
  // Next synchronizes useSearchParams with native history without remounting the journal.
  if (target && location.pathname === "/app/coach" && location.pathname + location.search !== target.href)
    history.pushState(null, "", target.href);
}

export function CoachHeader({ page, navigate, pending, busy, openRecord }: CoachHeaderProps) {
  return <>
    <PageHeader title="Head Coach" actions={
      <button className={`cp-btn ${styles.profile}`} disabled={busy} aria-haspopup="dialog" onClick={openRecord}>Goals &amp; profile</button>
    } />
    <ProgramTabs label="Coach sections">
      {sections.map(section => <Link key={section.page} className={`${tabs.tab} ${styles.tab}`} href={section.href} prefetch={false}
        aria-current={page === section.page ? "page" : undefined}
        onNavigate={event => { event.preventDefault(); navigate(section.page); }}>
        {section.label}
        {section.page === "Training" && pending && <span className={styles.dot} role="img" aria-label="Plan to review" />}
      </Link>)}
    </ProgramTabs>
  </>;
}

async function request(current?: Live, command?: Command) {
  const response = await fetch("/api/head-coach", {
    cache: "no-store",
    ...(current && command && {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ version: current.version, revision: current.revision, command }),
    }),
  });
  const body = await response.json();
  if (!response.ok) throw Error(body.error || "Couldn’t read your training record.");
  return liveSnapshot.parse(body);
}

export function LiveCoach() {
  const shell = useCoachKeyboard();
  const view = useSearchParams().get("view");
  const page = view === "results" ? "Today" : view === "training" ? "Training" : "Coach";
  const [record, setRecord] = useState<Live>();
  const [error, setError] = useState("");
  const [disconnected, setDisconnected] = useState(false);
  const pending = useRef(false);
  const reading = useRef<Promise<void> | null>(null);
  function readFailed(error: unknown) {
    if (error instanceof TypeError) {
      setDisconnected(true);
      setError("Couldn’t refresh your training record.");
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
      setRecord(next);
      setDisconnected(false);
      setError("");
    } catch (e) {
      readFailed(e);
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
    await reading.current;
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
    if (disconnected || !record?.reviewing) return;
    const timer = setTimeout(refresh, 5000);
    return () => clearTimeout(timer);
  }, [record, refresh, disconnected]);
  async function commit(command: Command) {
    if (!record || disconnected || pending.current) throw Error("Training is updating. Try again.");
    pending.current = true;
    try {
      const next = await request(record, command);
      setRecord(next);
      setError("");
      return next;
    } catch (e) {
      try { setRecord(await request()); }
      catch (readError) { readFailed(readError); }
      if (command.kind === "consult" && command.mode === "manual" && (e instanceof TypeError || e instanceof SyntaxError))
        throw new InterruptedConsultation(record, command);
      throw e;
    } finally { pending.current = false; }
  }
  return <div ref={shell} className={styles.live}>
    {(!record || disconnected) && <PageHeader title="Head Coach" />}
    {record && !disconnected && error && <p role="alert">{error}</p>}
    {record && <App key={record.scope} live={{ ...record, commit, CopyWorkout, Link, disconnected, page, navigate, Header: CoachHeader,
      renderProfile: close => <CoachProfile record={record} commit={commit} refresh={refreshProfile} close={close} />,
    }} />}
    {disconnected ? <div><p role="alert">{error}</p><button className="cp-btn" onClick={refresh}>Refresh record</button></div> : !record && <div>
      {error ? <><p role="alert">{error}</p><button className="cp-btn" onClick={() => location.reload()}>Reload</button> <Link href="/app">Today</Link></> :
        <p role="status">Loading training…</p>}
    </div>}
  </div>;
}
