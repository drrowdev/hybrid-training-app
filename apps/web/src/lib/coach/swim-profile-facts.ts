import { addDaysToYmd } from "../dates";
import { EXPERIENCE_LABEL, KIT_LABEL, STROKE_LABEL, courseOf, parseSwimProfile, poolMetresOf, type SwimProfile } from "../settings/swim-profile";
import type { SwimEquipment, SwimExperience, SwimStroke } from "./swim-stated";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);

/** The swimming facts the athlete keeps in their profile, as the personal export holds the row; null when it holds none or the database has no place for them yet. */
export function swimProfileOfExport(raw: Row): SwimProfile | null {
  const profile = isRow(raw["profile"]) ? raw["profile"] : null;
  return parseSwimProfile(profile?.["swim_profile"]);
}

/** A pool the athlete gave, in metres, the day it holds from, and the first day a swim of the watch's is later than what they gave. */
export type StatedPool = { poolM: number; from: string; laterFrom: string };

/** The pool in a profile: held from the day it was given, and the watch's swims after that day are later than it. */
export function statedPoolFromProfile(profile: SwimProfile | null): StatedPool | null {
  const pool = profile?.pool;
  if (!pool) return null;
  return { poolM: poolMetresOf(courseOf(pool)), from: pool.on, laterFrom: addDaysToYmd(pool.on, 1) };
}

/** The pool they gave last, whether to the profile or to the coach, with the one the profile holds when both were given on the same day. */
export function latestPool(candidates: readonly (StatedPool | null)[]): StatedPool | null {
  let latest: StatedPool | null = null;
  for (const candidate of candidates) if (candidate && (!latest || candidate.from > latest.from)) latest = candidate;
  return latest;
}

/** The pool they swim in on `today`: the last they gave from a day that has come. A pool they gave for a day to come is not the one they swim in yet; the one before it is. */
export const effectivePool = (candidates: readonly (StatedPool | null)[], today: string): StatedPool | null => latestPool(candidates.map((pool) => (pool && pool.from <= today ? pool : null)));

/** What the coach is shown of their swimming in what it holds, by name, each fact with the day it was given. Nothing for a fact never given. */
export function swimFactsBrief(profile: SwimProfile | null): Record<string, unknown> | null {
  if (!profile) return null;
  const out: Record<string, unknown> = {};
  if (profile.strokes) out["strokes"] = { value: profile.strokes.value, on: profile.strokes.on };
  if (profile.equipment) out["equipment"] = { value: profile.equipment.value, on: profile.equipment.on };
  if (profile.experience) out["experience"] = { value: profile.experience.value, on: profile.experience.on };
  if (profile.comfortableMetres) out["comfortableMetres"] = { value: profile.comfortableMetres.value, on: profile.comfortableMetres.on };
  return Object.keys(out).length > 0 ? out : null;
}

/** The facts a swimming plan needs that the profile holds, in the types the swimming plan is made with. Each is the athlete's, as they gave it to the app, with the day. */
export type ProfileFacts = {
  strokes: { value: SwimStroke[]; on: string } | null;
  equipment: { value: SwimEquipment[]; on: string } | null;
  experience: { value: SwimExperience; on: string } | null;
  comfortableMetres: { value: number; on: string } | null;
};

export function profileFactsOf(profile: SwimProfile | null): ProfileFacts {
  return {
    strokes: profile?.strokes ?? null,
    equipment: profile?.equipment ?? null,
    experience: profile?.experience ?? null,
    comfortableMetres: profile?.comfortableMetres ?? null,
  };
}

/** What a list of facts is called when it is said: "Freestyle, backstroke", "Fins, pull buoy", "None". */
export const strokesWords = (value: readonly SwimStroke[]): string => value.map((stroke) => STROKE_LABEL[stroke]).join(", ");
export const kitWords = (value: readonly SwimEquipment[]): string => (value.length > 0 ? value.map((item) => KIT_LABEL[item]).join(", ") : "None");
export const levelWords = (value: SwimExperience): string => EXPERIENCE_LABEL[value];
