/** The sports the coach reasons about, and how a Garmin activity type maps onto them. */
export type GarminModality = "run" | "bike" | "swim" | "row" | "strength" | "walk" | "hyrox" | "other";
export const GARMIN_MODALITIES: readonly GarminModality[] = ["run", "bike", "swim", "row", "strength", "walk", "hyrox", "other"];

/** An in-app session this close to a Garmin activity's start is the same session. */
export const SAME_SESSION_MINUTES = 30;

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
