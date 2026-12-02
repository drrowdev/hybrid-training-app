import type { Modality } from "./plan-eval";
import { MODALITIES } from "./progression-eval";

/**
 * What the athlete had done on the days of a week that were already gone when its layout was made, by kind in minutes, as the coach was given it. A layout made from the middle of a week has nothing on those days, and
 * this is kept with it so that the card draws them as what happened: `from` is the first day the layout covers.
 */
export type DoneBefore = { from: string; days: { date: string; did: Partial<Record<Modality, number>> }[] };

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** What was done before the layout began, for a layout made after the week began; nothing for one made before it. */
export function doneBeforeOf(soFar: readonly { date: string; did: Partial<Record<Modality, number>> }[], weekStart: string, today: string): DoneBefore | undefined {
  return today > weekStart ? { from: today, days: soFar.map(({ date, did }) => ({ date, did })) } : undefined;
}

/** What was kept read back: the days that are well formed, and nothing when it is not what was kept. */
export function readDoneBefore(value: unknown): DoneBefore | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const { from, days } = value as Record<string, unknown>;
  if (typeof from !== "string" || !YMD.test(from) || !Array.isArray(days)) return undefined;
  const read = days.flatMap((entry): DoneBefore["days"] => {
    if (typeof entry !== "object" || entry === null) return [];
    const { date, did } = entry as Record<string, unknown>;
    if (typeof date !== "string" || !YMD.test(date) || date >= from || typeof did !== "object" || did === null) return [];
    const minutes = Object.fromEntries(MODALITIES.flatMap((modality) => {
      const value = (did as Record<string, unknown>)[modality];
      return typeof value === "number" && Number.isFinite(value) && value > 0 ? [[modality, Math.round(value)]] : [];
    })) as Partial<Record<Modality, number>>;
    return Object.keys(minutes).length > 0 ? [{ date, did: minutes }] : [];
  });
  return { from, days: read.slice(0, 7) };
}
