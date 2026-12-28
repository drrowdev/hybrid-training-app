import { labels, type Evidence } from "./training";

export const stamp = (iso: string) => new Date(`${iso}T12:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });
export const fullDate = (iso: string) => `${stamp(iso)} ${iso.slice(0, 4)}`;
export const sportName = (sport: string) => Object.entries(labels).find(([key]) => key === sport)?.[1] ?? sport.replaceAll("_", " ");
const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

function period(from?: string, until?: string) {
  if (from && until) return from === until ? fullDate(from) : `${fullDate(from)} – ${fullDate(until)}`;
  return from ? `From ${fullDate(from)}` : until ? `Until ${fullDate(until)}` : "";
}

/** `blockThrough` ends a fitness block; only `date` is an event. */
export function goalDates({ date, startsOn, blockThrough }: Evidence["goals"][number]) {
  if (blockThrough) return `Fitness block ${startsOn ? period(startsOn, blockThrough) : `to ${fullDate(blockThrough)}`}`;
  return [period(startsOn), date ? `Event ${fullDate(date)}` : startsOn ? "" : "No date"].filter(Boolean).join(" · ");
}

export const limitText = ({ modality, maxMinutes, days, from, until }: Evidence["limits"][number]) =>
  [capital(sportName(modality)), `up to ${maxMinutes} min`, days?.join(", "), period(from, until)].filter(Boolean).join(" · ");

export const absenceText = ({ modality, from, until }: Evidence["absences"][number]) =>
  `${modality ? capital(sportName(modality)) : "All training"} · ${period(from, until)}`;
