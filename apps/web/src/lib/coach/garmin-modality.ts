import type { Modality } from "./plan-eval";

/** The sports the coach reasons about, and how a Garmin activity type maps onto them. */
/** `class` is a scheduled class the athlete named (gymnastics on Wednesday evenings); `other` is any sport the coach does not plan, and a class the athlete leaves out of their plan. */
export type GarminModality = "run" | "bike" | "swim" | "row" | "strength" | "walk" | "hyrox" | "class" | "other";
export const GARMIN_MODALITIES: readonly GarminModality[] = ["run", "bike", "swim", "row", "strength", "walk", "hyrox", "class", "other"];
/** The weekly record and historical retrieval use the same planning categories. */
export const PLANNED: Partial<Record<GarminModality, Modality>> = { strength: "strength", run: "run", swim: "swim", hyrox: "hyrox", row: "hyrox", class: "mobility", bike: "bike" };

/** An in-app session this close to a Garmin activity's start is the same session. */
export const SAME_SESSION_MINUTES = 30;

/**
 * A cardio session logged in the app when the watch had not synced, and the watch activity of the same sport on the same day, are one session when
 * their lengths are within this factor of each other (20 minutes told and 30 recorded is one session; 20 and 45 is two). A named default, not a measurement.
 */
export const SAME_ACTIVITY_DURATION_RATIO = 1.5;

/**
 * What the athlete says about a watch sport that does not say what the session was: indoor cardio, for one athlete, is a
 * gymnastics class on Wednesday evenings and HYROX-style work otherwise. Sessions inside a class slot are a `class`; the rest
 * count as `otherwise`. A slot the athlete leaves out of their plan (`ignored`) is still a slot: a session in it is `other`, a sport the coach
 * does not plan, and is not the rule's `otherwise` either.
 */
export type WatchRule = {
  activityId?: string;
  competition?: boolean;
  sport: string;
  classes: { name: string; weekday: "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun"; from: string; to: string; ignored?: true }[];
  otherwise: GarminModality;
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** The athlete's own weekday and clock time of a UTC instant, in minutes since midnight. */
function localTime(startedAt: string, timeZone: string): { weekday: string; minutes: number } | null {
  const at = new Date(startedAt);
  if (Number.isNaN(at.getTime())) return null;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  } catch {
    return null;
  }
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return { weekday: get("weekday"), minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

const clock = (value: string) => { const [hours, minutes] = value.split(":").map(Number); return (hours ?? 0) * 60 + (minutes ?? 0); };

/** The class the athlete has said a watch activity is, by the sport and when it started; null when they have said nothing of the sport or it is not in one of its classes. */
export function classSlotOf(sport: string, startedAt: string, rules: readonly WatchRule[] | undefined, timeZone: string): WatchRule["classes"][number] | null {
  const rule = rules?.find((entry) => !entry.activityId && entry.sport === sport.toLowerCase());
  const when = rule ? localTime(startedAt, timeZone) : null;
  if (!rule || when === null) return null;
  return rule.classes.find((slot) => slot.weekday === when.weekday && when.minutes >= clock(slot.from) && when.minutes <= clock(slot.to)) ?? null;
}

/** The one place a watch activity becomes a modality: the sport, and what the athlete has said about when a sport is a class, and whether the class is left out of their plan. */
export function classifyActivity(sport: string, startedAt: string, rules: readonly WatchRule[] | undefined, timeZone: string, activityId?: unknown, sessionKind?: GarminModality): GarminModality {
  const override = activityId != null && rules?.find((entry) => entry.activityId === String(activityId));
  if (override) return override.otherwise;
  const base = garminModality(sport);
  const rule = rules?.find((entry) => !entry.activityId && entry.sport === sport.toLowerCase());
  if (!rule) return sessionKind && (base === "other" || base === "strength") ? sessionKind : base;
  const slot = classSlotOf(sport, startedAt, rules, timeZone);
  if (slot === null) return rule.otherwise;
  return slot.ignored === true ? "other" : "class";
}

/** Whether a watch activity is in a class the athlete leaves out of their plan: the coach is told nothing of it, in a week's load or in the activities it reads. */
export function isLeftOut(sport: string, startedAt: string, rules: readonly WatchRule[] | undefined, timeZone: string): boolean {
  return classSlotOf(sport, startedAt, rules, timeZone)?.ignored === true;
}

export const WATCH_WEEKDAYS: readonly string[] = WEEKDAYS;

export function garminModality(sport: string): GarminModality {
  const key = sport.toLowerCase();
  if (key.includes("hyrox")) return "hyrox";
  if (key.includes("swim")) return "swim";
  if (key.includes("run") || key.includes("trail")) return "run";
  if (key.includes("cycl") || key.includes("bik") || key.includes("ride")) return "bike";
  if (key.includes("row")) return "row";
  if (key.includes("strength") || key.includes("weight")) return "strength";
  if (key.includes("walk") || key.includes("hik")) return "walk";
  return "other";
}
