import type { SupabaseClient } from "@supabase/supabase-js";
import { classifyCardio } from "@/lib/cardio/classify-cardio";
import { readZoneConfig } from "@/lib/stats/hr-zones";

type Heart = { avgHrBpm: number | null; maxHrBpm: number | null; durationSec: number };

/** What the cardio is, from its heart rate against the athlete's own maximum (the zones they set); null without a heart rate, a length, or a maximum to hold it against. */
async function classify(supabase: SupabaseClient, userId: string, cardio: Heart) {
  if (!(cardio.durationSec > 0)) return null;
  const { data: profile } = await supabase.from("profiles").select("intake").eq("id", userId).maybeSingle();
  const bands = readZoneConfig((profile?.intake as Record<string, unknown> | null) ?? null);
  const hrMax = bands ? Math.round(bands.z4Max / 0.9) : null;
  return classifyCardio({ ...cardio, hrMax, userAge: null });
}

/**
 * What a session that is finished is worth to the plan it fills, from the heart rate of its cardio: the sport and the stress load the engine counts it as. A session with no cardio, or no heart rate, has neither.
 * Where a session is linked to a planned one after it was finished, this is what the link stamps.
 */
export async function linkStamp(supabase: SupabaseClient, userId: string, sessionId: string): Promise<{ session_modality?: string; effective_stress_load?: number }> {
  const { data: log } = await supabase
    .from("cardio_logs")
    .select("avg_hr_bpm, max_hr_bpm, duration_sec")
    .eq("session_id", sessionId)
    .order("block_index", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!log) return {};
  const classification = await classify(supabase, userId, { avgHrBpm: (log.avg_hr_bpm as number | null) ?? null, maxHrBpm: (log.max_hr_bpm as number | null) ?? null, durationSec: log.duration_sec as number });
  return classification ? { session_modality: classification.kind, effective_stress_load: classification.effectiveStressLoad } : {};
}

/**
 * What a cardio log of a session made from a watch activity says of itself: the kind the heart rate makes it. The engine's own recompute of a finished session's load reads it (`inferred_kind`), so that the load the plan
 * shows is worked out one way, whoever linked the session.
 */
export async function cardioInference(supabase: SupabaseClient, userId: string, cardio: Heart): Promise<{ inferred_kind?: string; inferred_confidence?: number }> {
  if (cardio.avgHrBpm === null && cardio.maxHrBpm === null) return {};
  const classification = await classify(supabase, userId, cardio);
  return classification ? { inferred_kind: classification.kind, inferred_confidence: classification.confidence } : {};
}
