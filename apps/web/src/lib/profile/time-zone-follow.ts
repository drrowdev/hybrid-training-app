import { zoneToFollow } from "./time-zone";
import type { TimeZoneResult } from "./time-zone-action";

const KEY = "hta-time-zone-tried:";

/**
 * Moves the profile's zone to the computer's when they differ. Each zone is tried once in a tab, so a write that fails is not repeated on every page;
 * a tab that cannot remember does not try. Returns whether a write was started.
 */
export function followComputerZone(deps: {
  stored: string;
  computer: string | null;
  storage: Pick<Storage, "getItem" | "setItem">;
  save: (zone: string) => Promise<TimeZoneResult>;
}): boolean {
  const zone = zoneToFollow(deps.stored, deps.computer);
  if (zone === null) return false;
  try {
    if (deps.storage.getItem(KEY + zone) !== null) return false;
    deps.storage.setItem(KEY + zone, "1");
  } catch {
    return false;
  }
  deps.save(zone).catch(() => undefined);
  return true;
}
