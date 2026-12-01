import { formatDate, formatTime, type ProfileForFormat } from "@/lib/format/datetime";
import type { CoachLabels } from "./page-model";

/** Calendar days are labelled in the athlete's own date format. A day here is a date and not a moment, so it is read in UTC: reading it in their time zone could move it to the day before. A moment, such as when a watch activity started, is read on their own clock. */
export function coachLabels(profile: ProfileForFormat): CoachLabels {
  const calendar = { ...(profile ?? {}), timezone: "UTC" };
  return {
    day: (ymd) => formatDate(ymd, calendar, "short_date"),
    weekday: (ymd) => formatDate(ymd, calendar, "weekday_short"),
    time: (iso) => formatTime(iso, profile ?? {}),
  };
}
