"use client";

import { useEffect } from "react";
import { followComputerZone } from "@/lib/profile/time-zone-follow";
import type { TimeZoneResult } from "@/lib/profile/time-zone-action";

function computerZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

/** Keeps the profile's time zone on the computer's zone. The pages show again with the new zone once it is kept. It shows nothing itself. */
export function TimeZoneFollow({ stored, save }: { stored: string; save: (zone: string) => Promise<TimeZoneResult> }) {
  useEffect(() => {
    followComputerZone({ stored, computer: computerZone(), storage: window.sessionStorage, save });
  }, [stored, save]);
  return null;
}
