"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CopyWorkout } from "../../components/ui/CopyWorkout";
import { App } from "../../../../coach/src/App";
import { InterruptedConsultation, liveSnapshot, type Command, type Live } from "../../../../coach/src/live";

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

export function LiveCoach({ view }: { view?: string | undefined }) {
  const [record, setRecord] = useState<Live>();
  const [error, setError] = useState("");
  const [disconnected, setDisconnected] = useState(false);
  const pending = useRef(false);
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
  const refresh = useCallback(async () => {
    if (pending.current || document.hidden) return;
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
  return <div className="head-coach">
    {record && !disconnected && error && <p role="alert">{error}</p>}
    {record && <App key={record.scope} live={{ ...record, commit, CopyWorkout, disconnected, view }} />}
    {disconnected ? <main><p role="alert">{error}</p><button onClick={refresh}>Refresh record</button></main> : !record && <main>
      {error ? <><p role="alert">{error}</p><button onClick={() => location.reload()}>Reload</button> <a href="/app">Today</a></> :
        <p role="status">Loading training…</p>}
    </main>}
  </div>;
}
