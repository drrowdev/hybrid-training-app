import { sha256Hex } from "./event-id";

export function idFrom(seed: string): string {
  const hash = sha256Hex(seed);
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

export const watchSessionIdOf = (activityId: number): string => idFrom(`coach-watch:${activityId}:session`);
