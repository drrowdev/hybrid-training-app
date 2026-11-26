"use client";

import { useState, useTransition, type ReactElement } from "react";
import { setCoachSharing } from "@/lib/coach/actions";
import { CoachSettingsCard } from "./CoachSettingsCard";

/** The coach's switch in Settings. The switch follows what the server kept, and says so when a change was not kept. */
export function CoachSettings({ shared, spentUsd, capUsd }: { shared: boolean; spentUsd: number; capUsd: number }): ReactElement {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Shown at once, and dropped when the server's answer arrives with the page.
  const [next, setNext] = useState<boolean | null>(null);

  const toggle = (value: boolean) => {
    setError(null);
    setNext(value);
    start(async () => {
      try {
        const result = await setCoachSharing(value);
        if (!result.ok) setError(result.error);
      } catch {
        setError("Couldn't save. Try again.");
      }
      setNext(null);
    });
  };

  return <CoachSettingsCard shared={next ?? shared} pending={pending} error={error} spentUsd={spentUsd} capUsd={capUsd} onToggle={toggle} />;
}
