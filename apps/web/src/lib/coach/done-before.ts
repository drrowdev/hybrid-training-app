import type { Modality } from "./plan-eval";
import { MODALITIES } from "./progression-eval";

/** One session of the athlete's record, by the plan's own kinds of training: its kind and minutes. */
export type DoneSession = { modality: Modality; minutes: number };

/**
 * What the athlete had done on the days of a week that were already gone when its layout was made, each session on its own, as the coach was given it. A layout made from the middle of a week has nothing on those days, and
 * this is kept with it so that the card draws them as what happened: `from` is the first day the layout covers.
 */
export type DoneBefore = { from: string; days: { date: string; sessions: DoneSession[] }[] };

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const MAX_SESSIONS_A_DAY = 8;

/** What was done before the layout began, for a layout made after the week began; nothing for one made before it. */
export function doneBeforeOf(soFar: readonly { date: string; sessions: readonly DoneSession[] }[], weekStart: string, today: string): DoneBefore | undefined {
  return today > weekStart ? { from: today, days: soFar.map(({ date, sessions }) => ({ date, sessions: sessions.map(({ modality, minutes }) => ({ modality, minutes })) })) } : undefined;
}

const whole = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : null);

/**
 * What was kept read back: the days and sessions that are well formed, and nothing when it is not what was kept. A layout kept when the day was one figure for each kind (`did`) reads as one session of each kind.
 */
export function readDoneBefore(value: unknown): DoneBefore | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const { from, days } = value as Record<string, unknown>;
  if (typeof from !== "string" || !YMD.test(from) || !Array.isArray(days)) return undefined;
  const read = days.flatMap((entry): DoneBefore["days"] => {
    if (typeof entry !== "object" || entry === null) return [];
    const { date, sessions, did } = entry as Record<string, unknown>;
    if (typeof date !== "string" || !YMD.test(date) || date >= from) return [];
    let kept: DoneSession[];
    if (Array.isArray(sessions)) {
      kept = sessions.flatMap((session): DoneSession[] => {
        if (typeof session !== "object" || session === null) return [];
        const { modality, minutes } = session as Record<string, unknown>;
        const read = whole(minutes);
        return MODALITIES.includes(modality as Modality) && read !== null ? [{ modality: modality as Modality, minutes: read }] : [];
      });
    } else if (typeof did === "object" && did !== null) {
      kept = MODALITIES.flatMap((modality) => {
        const read = whole((did as Record<string, unknown>)[modality]);
        return read !== null ? [{ modality, minutes: read }] : [];
      });
    } else return [];
    return kept.length > 0 ? [{ date, sessions: kept.slice(0, MAX_SESSIONS_A_DAY) }] : [];
  });
  return { from, days: read.slice(0, 7) };
}
