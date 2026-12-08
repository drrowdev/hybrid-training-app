import type { User } from "@supabase/supabase-js";
import type { createClient } from "@/lib/supabase/server";
import { swimSchemaAvailable } from "@/lib/swim/capability";
import { connectionColumns, importColumns, swimImportStorageAvailable } from "@/lib/swim/import-storage";
import { exportSwimImportMatches, swimImportMatchingAvailable, type SwimImportMatch } from "@/lib/swim/import-matching";
import { exportSwimImportOutcomes, swimImportOutcomesAvailable, type SwimImportOutcome } from "@/lib/swim/import-outcomes";
import { independentProgramsAvailable } from "@/lib/programs/ownership";

/**
 * The personal export document: every datum the app holds on one user, in the stable export-v2 format (the format contract is on the route, `GET /api/me/export`, and in
 * `docs/export-format.md`; it is pinned by the route's contract test). Built here so that the route and the coach read the same thing.
 */
const FORMAT_VERSION = 2;

const MOVEMENT_JOIN = "*, movement:movements(slug, display_name)";

// PostgREST returns at most 1000 rows per request and does not say so, so every
// list is read page by page until a short page comes back.
const PAGE_SIZE = 1000;

type PageResult = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;

async function readAllPages(
  page: (from: number, to: number) => PageResult,
): Promise<{ data: unknown[] | null; error: { message: string } | null }> {
  const rows: unknown[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const result = await page(from, from + PAGE_SIZE - 1);
    if (result.error) return { data: null, error: result.error };
    const batch = result.data ?? [];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return { data: rows, error: null };
  }
}

function exportProfile(
  row: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (!row) return null;
  const cleaned = { ...row };
  const trainingNotes = cleaned.ai_notes;
  delete cleaned.ai_notes;
  delete cleaned.byoai_provider;
  delete cleaned.byoai_key_vault_id;
  delete cleaned.byoai_model;
  delete cleaned.byoai_unlocked_at;
  return { ...cleaned, training_notes: trainingNotes ?? null };
}


export type PersonalExportResult =
  | { ok: true; payload: Record<string, unknown>; exportedAt: string }
  | { ok: false; status: 503; error: string };

/**
 * Everything the app holds on one signed-in user, as the export document (see the format contract above). The client must be the user's own, so that row-level security
 * scopes every read to them: nothing here filters a table by user unless it says so.
 */
export async function buildPersonalExport(
  supabase: Awaited<ReturnType<typeof createClient>>,
  user: Pick<User, "id" | "email" | "created_at">,
): Promise<PersonalExportResult> {
  const swimmingAvailable = await swimSchemaAvailable(supabase);
  let programsAvailable: boolean;
  try { programsAvailable = await independentProgramsAvailable(supabase); }
  catch {
    return { ok: false, status: 503, error: "Program history could not be exported. Try again." };
  }
  let swimImportsAvailable: boolean;
  let matchesAvailable: boolean;
  let swimMatches: SwimImportMatch[];
  let outcomesAvailable: boolean;
  let swimOutcomes: SwimImportOutcome[];
  try {
    swimImportsAvailable = await swimImportStorageAvailable(supabase);
    matchesAvailable = swimImportsAvailable && await swimImportMatchingAvailable(supabase);
    swimMatches = matchesAvailable ? await exportSwimImportMatches(supabase, user.id) : [];
    outcomesAvailable = matchesAvailable && await swimImportOutcomesAvailable(supabase);
    swimOutcomes = outcomesAvailable ? await exportSwimImportOutcomes(supabase, user.id) : [];
  }
  catch {
    return { ok: false, status: 503, error: "Swimming history could not be exported. Try again." };
  }
  const all = (table: string, columns: string, order: string[], ownRows = false) =>
    readAllPages((from, to) => {
      let query = supabase.from(table).select(columns);
      if (ownRows) query = query.eq("user_id", user.id);
      for (const column of order) query = query.order(column, { ascending: true });
      return query.range(from, to);
    });
  const [
    profile,
    trainingMaxes,
    tmHistory,
    trainingBlocks,
    plannedSessions,
    sessions,
    sessionMovements,
    setLogs,
    cardioLogs,
    wellness,
    limitations,
    limitationEvents,
    priorityEvents,
    bwProgress,
    bwProgressionEvents,
    prescriptionModifications,
    engineOverrideEvents,
    regionState,
    customMovements,
    swimPlans,
    swimWorkouts,
    swimConnections,
    swimImports,
    programInstances,
    programRecommendations,
    trainingSeasons,
    seasonBlocks,
    rehabProtocols,
    programRehabBindings,
    swimRehabBindings,
    coachMemory,
    coachProposals,
    garminActivities,
    garminSyncState,
  ] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    all("training_maxes", MOVEMENT_JOIN, ["created_at", "id"]),
    all("tm_history", MOVEMENT_JOIN, ["changed_at", "id"]),
    all("training_blocks", "*", ["created_at", "id"]),
    all("planned_sessions", "*", ["created_at", "id"]),
    all("sessions", "*", ["performed_at", "id"]),
    all("session_movements", MOVEMENT_JOIN, ["added_at", "session_id", "movement_id"]),
    all("set_logs", MOVEMENT_JOIN, ["created_at", "id"]),
    all("cardio_logs", MOVEMENT_JOIN, ["created_at", "id"]),
    all("wellness", "*", ["date", "id"]),
    all("limitations", "*", ["started_at", "id"]),
    all("limitation_events", "*", ["occurred_at", "id"]),
    all("priority_events", "*", ["created_at", "id"]),
    all("bw_progress", "*", ["user_id", "family"]),
    all("bw_progression_events", "*", ["occurred_at", "id"]),
    all("prescription_modifications", "*", ["id"]),
    all("engine_override_events", "*", ["occurred_at", "id"]),
    all("region_state", "*", ["user_id", "region"]),
    all("movements", "*", ["id"], true),
    swimmingAvailable
      ? all("swim_plans", "*", ["created_at", "id"], true)
      : Promise.resolve({ data: [], error: null }),
    swimmingAvailable
      ? all("swim_workouts", "*", ["created_at", "id"], true)
      : Promise.resolve({ data: [], error: null }),
    swimImportsAvailable
      ? all("swim_connections", connectionColumns, ["created_at", "id"], true)
      : Promise.resolve({ data: [], error: null }),
    swimImportsAvailable
      ? all("swim_imports", importColumns, ["received_at", "id"], true)
      : Promise.resolve({ data: [], error: null }),
    all("program_instances", "*", ["created_at", "id"], true),
    all("program_recommendations", "*", ["created_at", "id"], true),
    all("training_seasons", "*", ["created_at", "id"], true),
    all("season_blocks", "*", ["created_at", "id"], true),
    all("rehab_protocols", "*", ["created_at", "id"], true),
    all("program_rehab_bindings", "*", ["program_instance_id", "local_protocol_id"], true),
    programsAvailable
      ? all("swim_plan_rehab_bindings", "*", ["plan_id", "local_protocol_id"], true)
      : Promise.resolve({ data: [], error: null }),
    all("coach_memory", "*", ["recorded_at", "id"], true),
    all("coach_proposals", "*", ["created_at", "id"], true),
    all("garmin_activities", "*", ["started_at", "id"], true),
    all("garmin_sync_state", "*", ["user_id"], true),
  ]);

  if ([trainingBlocks, plannedSessions, programInstances, programRecommendations, trainingSeasons,
    seasonBlocks, rehabProtocols, programRehabBindings, swimRehabBindings, engineOverrideEvents, sessions, setLogs,
    coachMemory, coachProposals, garminActivities, garminSyncState, limitations, limitationEvents]
    .some((result) => result.error)) {
    return { ok: false, status: 503, error: "Program history could not be exported. Try again." };
  }

  if (
    swimPlans.error ||
    swimWorkouts.error ||
    swimConnections.error ||
    swimImports.error ||
    (swimmingAvailable && (cardioLogs.error || sessions.error))
  ) {
    return { ok: false, status: 503, error: "Swimming history could not be exported. Try again." };
  }

  const exportedAt = new Date().toISOString();
  const payload = {
    schema: "hybrid-training-app/export-v2",
    format_version: FORMAT_VERSION,
    exported_at: exportedAt,
    user: {
      id: user.id,
      email: user.email,
      created_at: user.created_at,
    },
    profile: exportProfile(profile.data),
    training_maxes: trainingMaxes.data ?? [],
    tm_history: tmHistory.data ?? [],
    training_blocks: trainingBlocks.data ?? [],
    planned_sessions: plannedSessions.data ?? [],
    independent_programs_available: programsAvailable,
    program_instances: programInstances.data ?? [],
    program_recommendations: programRecommendations.data ?? [],
    training_seasons: trainingSeasons.data ?? [],
    season_blocks: seasonBlocks.data ?? [],
    rehab_protocols: rehabProtocols.data ?? [],
    program_rehab_bindings: programRehabBindings.data ?? [],
    swim_plan_rehab_bindings: swimRehabBindings.data ?? [],
    sessions: sessions.data ?? [],
    session_movements: sessionMovements.data ?? [],
    set_logs: setLogs.data ?? [],
    cardio_logs: cardioLogs.data ?? [],
    swimming_schema_available: swimmingAvailable,
    swim_plans: swimPlans.data ?? [],
    swim_workouts: swimWorkouts.data ?? [],
    swimming_import_schema_available: swimImportsAvailable,
    swim_connections: swimConnections.data ?? [],
    swim_imports: swimImports.data ?? [],
    swimming_import_matching_available: matchesAvailable,
    swim_import_matches: swimMatches,
    swimming_import_outcomes_available: outcomesAvailable,
    swim_import_outcomes: swimOutcomes,
    wellness: wellness.data ?? [],
    limitations: limitations.data ?? [],
    limitation_events: limitationEvents.data ?? [],
    priority_events: priorityEvents.data ?? [],
    bw_progress: bwProgress.data ?? [],
    bw_progression_events: bwProgressionEvents.data ?? [],
    prescription_modifications: prescriptionModifications.data ?? [],
    engine_override_events: engineOverrideEvents.data ?? [],
    region_state: regionState.data ?? [],
    custom_movements: customMovements.data ?? [],
    coach_memory: coachMemory.data ?? [],
    coach_proposals: coachProposals.data ?? [],
    garmin_activities: garminActivities.data ?? [],
    garmin_sync_state: garminSyncState.data ?? [],
    excluded: {
      secrets: ["swim_connections.token_hash"],
      derived: [
        "tm_suggestions",
        "region_state_history",
        "muscle_state_history",
        "bw_diagnostics_snapshots",
      ],
      note:
        "Secrets are withheld so at-rest encryption is not defeated. Derived " +
        "tables are recomputable by the engine from the included data. The " +
        "global movement catalog is not personal data.",
    },
    notes:
      "This file is the complete record of every datum the app holds on you, " +
      "excluding the secrets and derived tables listed under `excluded`. " +
      "Movement-referencing rows are joined to {slug, display_name} so the " +
      "export is portable without internal catalog IDs.",
  };


  return { ok: true, payload, exportedAt };
}
