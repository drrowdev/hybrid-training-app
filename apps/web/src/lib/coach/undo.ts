import { createHmac, timingSafeEqual } from "node:crypto";
import { parseSwimProfile, type SwimProfile } from "../settings/swim-profile";
import { headOf } from "./accepted-roadmap";
import type { RoadmapState } from "./coach-state";
import { basisOf } from "./reply";

type Row = Record<string, unknown>;

/** What of the coach's state a change moves: the facts the athlete has told it, and the season. */
export type Held = { intake: Row; roadmap: RoadmapState | null };

/**
 * What it takes to put a change the athlete applied back: the facts it set, as they were, and the ones it added; the revision the season was at, and what was said of it; and the state as the change left it, which is the only
 * state it can be put back from.
 */
export type UndoPlan = {
  set: Row;
  remove: string[];
  season: { head: string; assumptions: string[]; tradeoffs: string[] } | null;
  after: string;
  /** What the change did to the athlete's injuries list, which is not in what they told the coach. */
  limitations?: LimitationUndo;
  /** What the change did to the swimming facts in their profile, which is not in what they told the coach either. */
  swimFacts?: SwimFactsUndo;
};

/** What it takes to put back what a change did to the swimming facts in their profile: the facts as they were, and as the change left them, which are the only facts they are put back from. */
export type SwimFactsUndo = { before: SwimProfile | null; left: SwimProfile };

/** What it takes to put back what a change did to the injuries list: the injuries it added (each with a digest of the row as it was written, so that one the athlete has edited since is left), the severity it changed (what it was and what it made it), and the injuries it resolved. */
export type LimitationUndo = { created: { id: string; sig: string }[]; severity: { id: string; was: string; now: string }[]; resolved: string[]; versions?: Record<string, string> };

const emptyUndo = (undo: LimitationUndo | undefined): boolean => !undo || (undo.created.length === 0 && undo.severity.length === 0 && undo.resolved.length === 0);

/** The most of a plan that is kept: the ledger holds an entry of 16 KB, and a change that does not fit is applied without one. */
export const MAX_UNDO_CHARS = 12_000;

const canon = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canon).join(",")}]`;
  if (typeof value === "object" && value !== null) return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canon((value as Row)[key])}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
};

/** The state as it is, as one key: the revision the season is at and what the athlete has told the coach. */
export const heldKey = (held: Held): string => basisOf(held.roadmap ? headOf(held.roadmap.roadmap).id : "none", held.intake);

/** The plan for putting back what a change moved, or null when it moved nothing, moved the season by anything but new revisions after the ones it had, or is too large to keep. */
export function undoPlanOf(before: Held, after: Held, limitations?: LimitationUndo, swimFacts?: SwimFactsUndo | null): UndoPlan | null {
  const set: Row = {};
  const remove: string[] = [];
  for (const key of new Set([...Object.keys(before.intake), ...Object.keys(after.intake)])) {
    if (canon(before.intake[key]) === canon(after.intake[key])) continue;
    if (key in before.intake) set[key] = before.intake[key];
    else remove.push(key);
  }
  let season: UndoPlan["season"] = null;
  if (before.roadmap && after.roadmap) {
    const was = before.roadmap.roadmap.revisions;
    const now = after.roadmap.roadmap.revisions;
    const moved = now.length !== was.length || canon(before.roadmap.assumptions) !== canon(after.roadmap.assumptions) || canon(before.roadmap.tradeoffs) !== canon(after.roadmap.tradeoffs);
    if (moved) {
      // The season is put back by taking its new revisions off, so the ones it had must still be the first ones of it.
      if (now.length <= was.length || was.some((revision, i) => revision.id !== now[i]?.id)) return null;
      season = { head: headOf(before.roadmap.roadmap).id, assumptions: before.roadmap.assumptions, tradeoffs: before.roadmap.tradeoffs };
    }
  } else if (before.roadmap !== after.roadmap) return null;
  if (Object.keys(set).length === 0 && remove.length === 0 && !season && emptyUndo(limitations) && !swimFacts) return null;
  const plan: UndoPlan = { set, remove, season, after: heldKey(after), ...(!emptyUndo(limitations) ? { limitations: limitations! } : {}), ...(swimFacts ? { swimFacts } : {}) };
  return JSON.stringify(plan).length > MAX_UNDO_CHARS ? null : plan;
}

/** The state a change is put back to, or null when the state is no longer as the change left it: anything told or decided since is not undone along with it. */
export function undoneState(now: Held, plan: UndoPlan): Held | null {
  if (heldKey(now) !== plan.after) return null;
  const intake: Row = { ...now.intake };
  for (const key of plan.remove) delete intake[key];
  Object.assign(intake, plan.set);
  if (!plan.season) return { intake, roadmap: now.roadmap };
  if (!now.roadmap) return null;
  const revisions = now.roadmap.roadmap.revisions;
  const at = revisions.findIndex((revision) => revision.id === plan.season!.head);
  if (at < 0 || at === revisions.length - 1) return null;
  return { intake, roadmap: { ...now.roadmap, roadmap: { revisions: revisions.slice(0, at + 1) }, assumptions: plan.season.assumptions, tradeoffs: plan.season.tradeoffs } };
}

const strings = (value: unknown): string[] | null => (Array.isArray(value) && value.every((entry) => typeof entry === "string") ? (value as string[]) : null);

/**
 * What shows that a record of how to put a change back was written by the server and not by the athlete's own client, which may write any row of the ledger: a keyed digest of the proposal and the plan. The key is the server's own, so
 * a plan the athlete wrote themselves cannot carry it, and a change to the athlete's state that was not made by applying a proposal cannot be put through as an undo.
 */
export const sealOf = (key: string, proposalId: string, plan: UndoPlan): string => createHmac("sha256", key).update(`coach-undo:v1:${proposalId}:${canon(plan)}`).digest("hex");

/** Whether a seal is the one `sealOf` gives. */
export function isSealed(key: string | undefined, proposalId: string, plan: UndoPlan, seal: unknown): boolean {
  if (!key || typeof seal !== "string") return false;
  const [given, wanted] = [Buffer.from(seal), Buffer.from(sealOf(key, proposalId, plan))];
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/** Whether a plan puts anything back in what they told the coach or in the season. */
export const changesState = (plan: UndoPlan): boolean => Object.keys(plan.set).length > 0 || plan.remove.length > 0 || plan.season !== null;

/** A kept plan read back, or null when it is not one: what is damaged is not undone. */
export function readUndoPlan(value: unknown): UndoPlan | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const kept = value as Row;
  const set = kept["set"];
  const remove = strings(kept["remove"]);
  const after = kept["after"];
  if (typeof set !== "object" || set === null || Array.isArray(set) || !remove || typeof after !== "string") return null;
  const limitations = kept["limitations"] === undefined ? undefined : readLimitationUndo(kept["limitations"]);
  if (limitations === null) return null;
  const swimFacts = kept["swimFacts"] === undefined ? undefined : readSwimFactsUndo(kept["swimFacts"]);
  if (swimFacts === null) return null;
  const extra = { ...(limitations ? { limitations } : {}), ...(swimFacts ? { swimFacts } : {}) };
  const seasonKept = kept["season"];
  if (seasonKept === null) return { set: set as Row, remove, season: null, after, ...extra };
  if (typeof seasonKept !== "object" || Array.isArray(seasonKept)) return null;
  const { head, assumptions, tradeoffs } = seasonKept as Row;
  const [said, traded] = [strings(assumptions), strings(tradeoffs)];
  return typeof head === "string" && said && traded ? { set: set as Row, remove, season: { head, assumptions: said, tradeoffs: traded }, after, ...extra } : null;
}

function readSwimFactsUndo(value: unknown): SwimFactsUndo | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const { before, left } = value as Row;
  const after = parseSwimProfile(left);
  if (!after) return null;
  if (before === null) return { before: null, left: after };
  const was = parseSwimProfile(before);
  return was ? { before: was, left: after } : null;
}

function readLimitationUndo(value: unknown): LimitationUndo | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const { created, severity, resolved } = value as Row;
  const closed = strings(resolved);
  if (!Array.isArray(created) || !closed || !Array.isArray(severity)) return null;
  const made: LimitationUndo["created"] = [];
  for (const entry of created) {
    if (typeof entry !== "object" || entry === null) return null;
    const { id, sig } = entry as Row;
    if (typeof id !== "string" || typeof sig !== "string") return null;
    made.push({ id, sig });
  }
  const changed: LimitationUndo["severity"] = [];
  for (const entry of severity) {
    if (typeof entry !== "object" || entry === null) return null;
    const { id, was, now } = entry as Row;
    if (typeof id !== "string" || typeof was !== "string" || typeof now !== "string") return null;
    changed.push({ id, was, now });
  }
  const versions = (value as Row)["versions"];
  if (versions === undefined) return { created: made, severity: changed, resolved: closed };
  if (!versions || typeof versions !== "object" || Array.isArray(versions) || Object.values(versions).some((v) => typeof v !== "string")) return null;
  return { created: made, severity: changed, resolved: closed, versions: versions as Record<string, string> };
}
