import { createHash } from "node:crypto";
import { z } from "zod/v4";
import { consult, request, type Model } from "../../../../coach/src/head-coach";
import { parseModelText, type Rejection } from "../../../../coach/src/proposal-repair";
import { evidence, type Evidence } from "../../../../coach/src/training";
import { coachConfigForProposal } from "./app-config";
import { storedLedger, type CoachStore } from "./coach-store";
import { CoachConfigError } from "./config";
import { assembleCoachContext } from "./context";
import { EXPLANATION_CHARS } from "./figure";
import { armMicros, isHeadCoachTarget, trialMeter } from "./head-coach-trial";
import { intakeToLedger } from "./intake";
import { prepareModelPayload, scrubText } from "./outbound";
import type { planningProfile, projectWithOrigins } from "./head-coach-projection";
import { askUntil, CoachProviderError, type ProviderDeps } from "./provider";
import { MIN_SEASON_CORRECTION_MS } from "./season-proposal";
import type { ReplyStore } from "./reply-store";

const fingerprint = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
export const trainingRef = (owner: string, key: string) => createHash("sha256").update(`${owner}:${key}`).digest("hex");

export function liveRecord(athlete: unknown, owner: string, canConsult = false) {
  const current = evidence.parse(athlete);
  const basis = fingerprint({ ...current, asOf: undefined });
  // Older journals hashed the same distances in the title only. New writes always use the full basis.
  const legacyBasis = current.goals.some(g => g.distanceKm) ? fingerprint({ ...current, asOf: undefined,
    goals: current.goals.map(({ distanceKm, ...goal }) =>
      distanceKm && !goal.title.endsWith(` — ${distanceKm} km`) ? { ...goal, distanceKm } : goal),
  }) : basis;
  return {
    athlete: { ...current, live: true as const },
    canConsult,
    scope: fingerprint(["head-coach", owner]),
    logRef: (id: string) => trainingRef(owner, `log:${id}`),
    revision: fingerprint(current),
    basis, legacyBasis,
    training: fingerprint(current.history),
  };
}

const input = request.omit({ athlete: true }).extend({ revision: z.string().length(64), mode: request.shape.mode.unwrap() });

function briefing(athlete: Evidence, identity: string[], intake: Record<string, unknown>, data: string,
  profile?: ReturnType<typeof planningProfile>, preferences?: string[],
  reportedCompetitions?: ReturnType<typeof projectWithOrigins>["reportedCompetitions"]) {
  const sessions = athlete.history.map((s, i) => ({ id: String(i), date: s.date, completed: true }));
  const context = assembleCoachContext({
    today: athlete.asOf, sessions,
    sessionsWithLoggedWork: new Set(sessions.map(s => s.id)),
    limitations: { read: "ok", active: athlete.limitations.length },
    goals: {
      priorityEvents: athlete.goals.filter(g => g.date && !g.targetOnly && !g.blockThrough).length,
      fitnessTargets: athlete.goals.filter(g => g.targetOnly || g.blockThrough).length,
      seasons: 0, unstructuredNotes: athlete.goals.length > 0,
    },
    swim: { plans: athlete.bookings.filter(b => b.sport === "swim").length ? 1 : 0 },
    programs: [], upcoming: athlete.bookings.map(b => ({ date: b.date, completed: false, skipped: false })),
    loggedRows: sessions.length, rowCap: null,
  }, intakeToLedger(intake, athlete.asOf));
  return prepareModelPayload({
    today: athlete.asOf, context, memory: [], limitations: [], identity,
    // The combined brief contains both watch and manual work under the app's single sharing choice (ADR 0096).
    brief: { kind: "head-coach", garmin: { ...JSON.parse(data), ...(preferences && { preferences }),
      ...(profile && { athleteProfile: profile.equipment.length ? profile : { ...profile, equipment: "not recorded" } }),
      ...(reportedCompetitions?.length && { reportedCompetitions }) } },
  }, { granted: true, garmin: true });
}

export function headCoachConfig(env: Record<string, string | undefined>, trial = false) {
  if (trial) {
    if (env.HEAD_COACH_AZURE_ENABLED !== "0" || !env.HEAD_COACH_TRIAL_BINDING) return null;
  } else if (env.HEAD_COACH_AZURE_ENABLED !== "1") return null;
  return configuredTarget(env);
}

export function forecastConfigured(env: Record<string, string | undefined>) {
  return env.HEAD_COACH_AZURE_ENABLED === "0" && !!configuredTarget(env);
}

function configuredTarget(env: Record<string, string | undefined>) {
  if (!env.COACH_MONTHLY_CAP_USD?.trim()) return null;
  try {
    const config = coachConfigForProposal(env);
    if (isHeadCoachTarget(config)) return config;
  } catch (error) {
    if (!(error instanceof CoachConfigError)) throw error;
  }
  console.error(JSON.stringify({ event: "head_coach_config_invalid" }));
  return null;
}

export async function liveConsult(deps: {
  record: ReturnType<typeof liveRecord>; identity: string[]; intake: Record<string, unknown>; env: Record<string, string | undefined>;
  store: Pick<CoachStore, "spentInMonth">; replies: Pick<ReplyStore, "keepCost">;
  profile?: ReturnType<typeof planningProfile>;
  preferences?: string[];
  reportedCompetitions?: ReturnType<typeof projectWithOrigins>["reportedCompetitions"];
  deadline: number; send?: ProviderDeps["send"]; trial?: boolean | {
    meter: ReturnType<typeof trialMeter>; clarification: string; validation: Rejection[]; adaptation?: { sourceDay: string };
  };
}, body: unknown) {
  const { record, identity, env, deadline } = deps;
  const { athlete } = record;
  const parsed = input.parse(body);
  const { revision, ...data } = parsed;
  if (revision !== record.revision) return { stale: true } as const;
  if (data.state.results.length || data.state.archive.some(w => w.results.length)) {
    throw Error("Simulation results are not live training.");
  }
  const comparison = typeof deps.trial === "object" ? deps.trial : undefined;
  const adaptation = comparison?.adaptation;
  if (deps.trial && (data.action !== (adaptation ? "next" : "plan") || data.mode !== "manual")) return { disabled: true } as const;
  const config = headCoachConfig(env, !!deps.trial);
  if (!config) return { disabled: true } as const;
  const meter = comparison?.meter ?? (deps.trial ? trialMeter(config, deps.send) : undefined);
  const send = meter?.send ?? deps.send;
  let correcting = false;
  const model: Model = async (system, content, headCoachSchema) => {
    if (correcting && deadline - Date.now() < MIN_SEASON_CORRECTION_MS)
      throw new CoachProviderError("timeout", "Too little time remains for a complete correction.");
    const prepared = briefing(athlete, identity, deps.intake, content, deps.profile, deps.preferences, deps.reportedCompetitions);
    let billed = 0;
    const ledger = storedLedger(deps.store, amount => { billed += amount; });
    if (adaptation) {
      // Hold the entire remaining share, not the provider's typical tokens-per-byte estimate.
      const reserve = ledger.reserve!;
      ledger.reserve = (day, _, cap) => reserve(day, (armMicros - (comparison.meter.summary().upperMicros ?? 0)) / 1_000_000, cap);
    }
    try {
      const result = await askUntil(deadline)({ ...config, maxOutputTokens: 12000 }, {
        headCoachSchema,
        system: comparison ? `${system}\n${comparison.clarification}` : system,
        task: "Use the Head Coach training brief for this decision.", prepared,
        day: adaptation?.sourceDay ?? athlete.asOf, stage: correcting ? "correction" : "programme",
      }, { ledger, ...(send && { send }) });
      return parseModelText(result.text);
    } finally {
      if (billed > 0) {
        await deps.replies.keepCost(billed);
        ledger.persisted(billed);
      }
    }
  };
  const reply = await consult({ ...data, athlete }, model, deps.trial && !adaptation ? "one-shot" : "interactive",
    name => scrubText(name, identity, EXPLANATION_CHARS), rejection => {
      correcting = true;
      comparison?.validation.push(rejection);
      console.warn(JSON.stringify({ event: "head_coach_validation", ...rejection }));
    });
  return { reply, trial: meter?.summary() } as const;
}
