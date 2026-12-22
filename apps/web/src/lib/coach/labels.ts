import { formatTime, type ProfileForFormat } from "@/lib/format/datetime";
import { ymdInTimezone } from "@/lib/dates";
import type { CoachLabels } from "./page-model";
import { isCalendarDay } from "./tell";

const calendar = new Intl.DateTimeFormat("fi-FI", { dateStyle: "short", timeZone: "UTC" });
const weekday = new Intl.DateTimeFormat("fi-FI", { weekday: "short", timeZone: "UTC" });
const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const shortDay = (ymd: string) => shortDate.format(Date.parse(`${ymd}T00:00:00Z`));
const day = (ymd: string) => calendar.format(Date.parse(`${ymd}T00:00:00Z`));
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const month = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const namedDate = new RegExp(`\\b(?:(\\d{1,2}) ${month}|${month} (\\d{1,2}))(?:,? (\\d{4}))?\\b`, "g");

/** Stored proposals can already contain English dates without a year. Never infer the year from today. */
export function withDays(text: string, label: CoachLabels["day"]): string {
  const dated = text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (iso) => isCalendarDay(iso) ? label(iso) : iso);
  return dated.replace(namedDate, (original, d, m, monthFirst, dayLast, year, offset) => {
    const number = Number(d ?? dayLast);
    const index = months.indexOf((m ?? monthFirst).slice(0, 3)) + 1;
    const iso = `${year ?? "2000"}-${String(index).padStart(2, "0")}-${String(number).padStart(2, "0")}`;
    if (!isCalendarDay(iso)) return original;
    if (year) return label(iso);
    return `${number}.${index}${dated[offset + original.length] === "." ? "" : "."}`;
  });
}

/** Calendar days stay in UTC. Only instants use the athlete's time zone and clock. */
export function coachLabels(profile: ProfileForFormat): CoachLabels {
  return {
    messageDay: (iso) => ymdInTimezone(new Date(iso), profile?.timezone ?? "UTC"),
    day,
    weekday: (ymd) => `${weekday.format(Date.parse(`${ymd}T00:00:00Z`))} ${day(ymd)}`,
    time: (iso) => formatTime(iso, profile ?? {}),
  };
}
