"use client";

import { useState, useSyncExternalStore, useTransition, type FormEvent, type ReactElement } from "react";
import { startingTimeZone } from "@/lib/profile/time-zone";
import type { TimeZoneResult } from "@/lib/profile/time-zone-action";
import styles from "./TimeZoneSetting.module.css";

const never = () => () => undefined;
function browserZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}
const unknownZone = (): string | null => null;

/** The athlete's time zone, a setting of the training profile. A profile still on the default starts on the browser's zone; nothing is kept until Save is pressed. */
export function TimeZoneSetting({ stored, zones, save }: {
  stored: string;
  zones: readonly string[];
  save: (zone: string) => Promise<TimeZoneResult>;
}): ReactElement {
  const browser = useSyncExternalStore(never, browserZone, unknownZone);
  const [chosen, setChosen] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const value = chosen ?? startingTimeZone(stored, browser);
  const options = zones.includes(value) ? zones : [value, ...zones];

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    start(async () => {
      try {
        const result = await save(value);
        if (!result.ok) setError(result.error);
      } catch {
        setError("Couldn't save. Try again.");
      }
    });
  };

  return (
    <div data-testid="time-zone-setting">
      <form className={styles.row} onSubmit={submit}>
        <select className={styles.select} aria-label="Time zone" value={value} disabled={pending} onChange={(event) => { setError(null); setChosen(event.target.value); }}>
          {options.map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}
        </select>
        <button type="submit" className="cp-btn primary" disabled={pending || value === stored}>Save</button>
      </form>
      {error && <p className={styles.error} role="alert" data-testid="time-zone-error">{error}</p>}
    </div>
  );
}
