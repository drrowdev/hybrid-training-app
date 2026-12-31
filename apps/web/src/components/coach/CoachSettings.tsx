"use client";

import { useState, useTransition, type ReactElement } from "react";
import { setCoachSharing, setPlanner } from "@/lib/coach/actions";
import type { Planner } from "@/lib/coach/head-coach-journal";
import { CoachSettingsCard } from "./CoachSettingsCard";

/** The coach's switch in Settings. The switch follows what the server kept, and says so when a change was not kept. */
export function CoachSettings({ shared, spentUsd, capUsd, choice, standalone = false }: {
  standalone?: boolean;
  shared: boolean; spentUsd: number | null; capUsd: number; choice?: { planner: Planner; selection: string | null } | null;
}): ReactElement {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Shown at once, and dropped when the server's answer arrives with the page.
  const [next, setNext] = useState<boolean | null>(null);

  const save = (value: boolean | Planner) => {
    if (typeof value !== "boolean" && !confirm(`Switch your training planner to ${value === "head" ? "Head Coach" : "S×C"}?`)) return;
    setError(null);
    if (typeof value === "boolean") setNext(value);
    start(async () => {
      try {
        const result = typeof value === "boolean" ? await setCoachSharing(value) : await setPlanner(value, choice?.selection ?? null);
        if (!result.ok) setError(result.error);
      } catch {
        setError("Couldn't save. Try again.");
      }
      setNext(null);
    });
  };

  return <CoachSettingsCard standalone={standalone} shared={next ?? shared} pending={pending} error={error} spentUsd={spentUsd} capUsd={capUsd}
    onToggle={save} choice={choice && { planner: choice.planner, select: save }} />;
}
