/** The sports the Coach view shows. Mobility is not among them: the plan holds it as minutes of classes and walks the athlete does, and programs no session of it. Kept apart from the counting so that the page that draws them takes nothing else with it. */
export type SportKey = "strength" | "swim" | "run" | "hyrox" | "bike";
export const SPORTS: readonly SportKey[] = ["strength", "swim", "run", "hyrox", "bike"];
export const SPORT_LABEL: Record<SportKey, string> = { strength: "Lifting", swim: "Swimming", run: "Running", hyrox: "HYROX", bike: "Cycling" };
