import { formatDate, type ProfileForFormat } from "@/lib/format/datetime";
import type { CoachLabels } from "./page-model";

/** Calendar days are labelled in the athlete's own date format. A day here is a date and not a moment, so it is read in UTC: reading it in their time zone could move it to the day before. */
export function coachLabels(profile: ProfileForFormat): CoachLabels {
  const calendar = { ...(profile ?? {}), timezone: "UTC" };
  return {
    day: (ymd) => formatDate(ymd, calendar, "short_date"),
    weekday: (ymd) => formatDate(ymd, calendar, "weekday_short"),
  };
}
