"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CopyWorkout } from "../../components/ui/CopyWorkout";
import { App } from "../../../../coach/src/App";
import { InterruptedConsultation, liveSnapshot, type Command, type Live } from "../../../../coach/src/live";
import { planningState, reviewAction, reviewBlocker, reviewReady } from "../../../../coach/src/training";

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
  const [record, setRecord] = useState<Live>();
  const [error, setError] = useState("");
  const pending = useRef(false);
  const refresh = useCallback(async () => {
    if (pending.current || document.hidden) return;
    pending.current = true;
    try {
      let next = await request();
      if (next.sync && !next.reviewing) {
        const { state, athlete } = next;
        const action = reviewAction(state, athlete);
        const command: Command = next.canConsult && state.reviewDue && reviewReady(state, athlete) && !reviewBlocker(state, athlete)
          ? { kind: "consult", mode: "automatic", action, available: planningState(state, action, undefined, athlete).available, question: "Review the latest results." }
          : { kind: "sync" };
        if (command.kind === "consult") setRecord({ ...next, reviewing: true });
        try {
          next = await request(next, command);
        } catch (error) {
          // A competing device may have claimed the review, or inference failed after saving the log.
          next = await request();
          if (next.sync && !next.reviewing) throw error;
          if (next.state.reviewDue && !next.reviewing) {
            setRecord(next);
            setError(error instanceof Error ? error.message : "Couldn’t review the latest results.");
            return;
          }
        }
      }
      setRecord(next);
      setError("");
    } catch (e) {
      setRecord(undefined);
      setError(e instanceof Error ? e.message : "Couldn’t read your training record.");
    } finally {
      pending.current = false;
    }
  }, []);
  useEffect(() => {
    const initial = window.setTimeout(refresh, 0);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(initial);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [refresh]);
  useEffect(() => {
    if (!record?.reviewing) return;
    const timer = setTimeout(refresh, 5000);
    return () => clearTimeout(timer);
  }, [record, refresh]);
  async function commit(command: Command) {
    if (!record || pending.current) throw Error("Training is updating. Try again.");
    pending.current = true;
    try {
      const next = await request(record, command);
      setRecord(next);
      setError("");
      return next;
    } catch (e) {
      try { setRecord(await request()); }
      catch { setRecord(undefined); setError("Couldn’t refresh your training record."); }
      if (command.kind === "consult" && command.mode === "manual" && (e instanceof TypeError || e instanceof SyntaxError))
        throw new InterruptedConsultation(record, command);
      throw e;
    } finally { pending.current = false; }
  }
  return <div className="head-coach">
    {record && error && <p role="alert">{error}</p>}
    {record ? <App key={record.scope} live={{ ...record, commit, CopyWorkout }} /> : <main>
      {error ? <><p role="alert">{error}</p><button onClick={() => location.reload()}>Reload</button></> :
        <p role="status">Loading training…</p>}
    </main>}
  </div>;
}
