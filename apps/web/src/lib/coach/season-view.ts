import type { SeasonEventView } from "@/components/coach/coach-view";
import type { SwimExperienceFact, SwimKitFact, SwimStrokeFact } from "@/lib/settings/swim-profile";
import type { Stance } from "./focus";
import type { EventKind } from "./events";
import type { Severity } from "./injuries";
import type { Day } from "./plan-eval";
import type { ModalityMinutes } from "./progression-eval";
import type { SkeletonKind } from "./progression-skeleton";
import type { Tell, TriathlonTell } from "./tell";

/** What the season page is drawn from: plain data, with every date already said in the athlete's own format. Free of anything the server alone holds, so the page's components can take it. */

export type SeasonModality = keyof ModalityMinutes;
export const SEASON_LABEL: Record<SeasonModality, string> = { strength: "Strength", run: "Running", hyrox: "HYROX", swim: "Swimming", mobility: "Classes", bike: "Cycling" };

export type SeasonWeekView = { start: string; startLabel: string; kind: SkeletonKind; minutes: ModalityMinutes; total: number; longestSwimMetres: number | null; outline?: boolean };
export type SeasonSwimMilestone = { id: string; label: string; dateLabel: string; metres: number };
/** A block of the season: the weeks the coach built up and the lighter week that follows them, or a taper, a recovery or a return on its own. */
export type SeasonBlockView = {
  id: string;
  title: string;
  /** The weeks it holds, as indexes into the season's weeks, first and last inclusive. */
  from: number;
  to: number;
  rangeLabel: string;
  outlook?: string;
  /** What the coach said it is for, as the athlete reads it. Empty when it said none. */
  purpose: string;
  /** The modalities whose weeks rise across it, from the plan's own minutes. */
  building: SeasonModality[];
  /** What the coach said the block gives up last when time is short. */
  protects: SeasonModality[];
};
export type SeasonRaceView = {
  id: string; name: string; date: string; dateLabel: string; priority: "A" | "B" | "C";
  /** No race: a day they want to be ready by. */
  goal: boolean;
  horizon?: true;
  blockEnded?: true;
  /** A triathlon's distance and its three lengths; null for any other race. */
  course: string | null;
  /** What a goal carries over when the athlete sets its race day: the kind of event and a triathlon's course. Null for a race. */
  becomes: { eventKind: EventKind; triathlon?: TriathlonTell } | null;
};
export type SeasonSessionView = { modality: SeasonModality; title: string; minutes: number | null; held: string | null };
export type SeasonDayView = { date: string; weekday: string; dateLabel: string; today: boolean; sessions: SeasonSessionView[] };
/** What a row of the details lets the athlete change: a fact the coach holds that a form can set exactly. */
export type DetailEdit =
  | { kind: "pool"; lengthM: number | null }
  /** How they swim, each as it is held, or null when it is not: the form changes the ones the athlete touches. */
  | { kind: "swim"; strokes: SwimStrokeFact[] | null; equipment: SwimKitFact[] | null; experience: SwimExperienceFact | null; comfortableMetres: number | null }
  | { kind: "weekly"; hours: number | null }
  | { kind: "away"; modality: SeasonModality | null; from: string; until: string }
  /** The longest a session of a kind is, on the days named (every day when none). */
  | { kind: "limit"; modality: SeasonModality; maxMinutes: number; days: Day[]; from?: string; until?: string }
  | { kind: "injury"; id: string; name: string; severity: Severity }
  /** The days their runs are on, what each is when they said, and who sets them when someone does. */
  | { kind: "runs"; external: boolean; source: string | null; days: { day: Day; kind: "quality" | "long" | null }[] }
  | { kind: "commitment"; modality: SeasonModality; minutesPerWeek: number; what: string | null; held: boolean }
  /** A class at a time, the name the watch gives the sport it records it as, and whether it is left out of their plan. */
  | { kind: "class"; name: string; weekday: Day; from: string; to: string; sport: string; sports: DetailSport[]; ignored: boolean }
  | { kind: "stance"; modality: SeasonModality; stance: Stance; until: string | null }
  | { kind: "you"; sex: string | null; birthYear: number | null; heightCm: number | null; trainingYears: number | null; trainingBackground: string | null };
/** A sport as the watch names it, and as the athlete reads it. */
export type DetailSport = { key: string; label: string };
/** What a group of the details lets the athlete add: a form with nothing in it yet. */
export type DetailAdd =
  | { kind: "away" }
  | { kind: "limit" }
  | { kind: "runs" }
  | { kind: "commitment" }
  | { kind: "class"; sports: DetailSport[] }
  | { kind: "stance"; modalities: SeasonModality[] }
  | { kind: "note" };
/** What the coach works from: a line says what it is, and what it rests on, or that it was never told. `remove` is what takes it away, and what the button says. */
export type SeasonDetailRow = { id: string; label: string; value: string | null; basis: string | null; edit?: DetailEdit; remove?: { label: string; tells: Tell[] } };
export type SeasonDetailGroup = { title: string; rows: SeasonDetailRow[]; adds?: { id: string; label: string; form: DetailAdd }[] };
/** What the plan does with a sport and, when the athlete said what they want of it, what that was. */
export type SeasonSportView = {
  modality: SeasonModality;
  label: string;
  stance: Stance | null;
  /** What the plan does with it across the season. */
  plan: string;
  /** The plan does not do what they asked. */
  misses: boolean;
};

export type SeasonPageModel = {
  /** The first and last day the weeks cover. */
  rangeLabel: string;
  weeks: SeasonWeekView[];
  /** The week the athlete is in. */
  now: number;
  /** Where today falls along the weeks, 0 to 1. */
  nowAt: number;
  /** The longest complete swim workout at the end of each roadmap phase, when the Coach owns swim planning. */
  swimMilestones: SeasonSwimMilestone[];
  blocks: SeasonBlockView[];
  /** The races that fall in the weeks, as the chart places them. */
  events: SeasonEventView[];
  races: SeasonRaceView[];
  /** The week in progress laid out, from the layout the athlete accepted or the newest open one; null when none was made. */
  thisWeek: { startLabel: string; days: SeasonDayView[] } | null;
  /** What the athlete told the coach they are training for, in their words. */
  said: { text: string; on: string | null } | null;
  /** The sports the plan holds or the athlete said something of, with what the plan does with each. */
  sports: SeasonSportView[];
  details: SeasonDetailGroup[];
  /** When notes resume once the month's limit is used. */
  resumes: string;
  /** The coach is on, so the athlete can write to it. */
  enabled: boolean;
};
