/**
 * Contract tests for GET /api/me/export.
 *
 * These pin the export-v2 portability format so that silent drift fails CI
 * (golden-master discipline):
 *
 *  - 401 when unauthenticated.
 *  - 200 + the stable schema/format_version identifiers.
 *  - Every user-owned table is queried (coverage pin — dropping a table from
 *    the export breaks this test).
 *  - Secrets and derived tables are NEVER queried and NEVER appear as payload
 *    sections; they are instead declared under `excluded`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { importOutcomeColumns, type SwimImportOutcome } from "@/lib/swim/import-outcomes";

const fromCalls: string[] = [];
let currentUser: { id: string; email: string; created_at: string } | null = null;
let swimmingAvailable = true;
let swimReadFails = false;
let importsAvailable = true;
let importReadFails = false;
let matchingAvailable = true;
let matchReadFails = false;
let outcomesAvailable = true;
let outcomeCapabilityFails = false;
let outcomeReadFails = false;
let outcomeRows: unknown[] = [];
let programsAvailable = true;
let programCapabilityFails = false;
let programReadFailure = "";
let programRows: Record<string, unknown[]> = {};
const filters: Array<{ table: string; column: string; value: unknown }> = [];
const selectedColumns: Record<string, string> = {};

function makeBuilder(table: string) {
  const result =
    table === "profiles"
      ? {
          data: {
            id: "u1",
            ai_notes: "Train consistently",
            byoai_provider: "openai",
            byoai_key_vault_id: "vault-1",
            byoai_model: "retired-model",
            byoai_unlocked_at: "2026-01-01T00:00:00Z",
          },
          error: null,
        }
      : {
          data: table === "swim_import_outcomes" ? outcomeRows : programRows[table] ?? [],
          error: (swimReadFails && table === "swim_workouts") || (importReadFails && table === "swim_imports") ||
            (matchReadFails && table === "swim_import_matches") || (outcomeReadFails && table === "swim_import_outcomes") ||
            table === programReadFailure
            ? { message: "read unavailable" }
            : null,
        };
  let window: [number, number] | null = null;
  // Emulates PostgREST: a request returns at most 1000 rows, with or without a range.
  const windowed = () => {
    if (!Array.isArray(result.data)) return result;
    const [from, to] = window ?? [0, 999];
    return { ...result, data: result.data.slice(from, Math.min(to, from + 999) + 1) };
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const builder: any = {
    select(columns: string) {
      selectedColumns[table] = columns;
      return builder;
    },
    eq(column: string, value: unknown) {
      filters.push({ table, column, value });
      return builder;
    },
    order() {
      return builder;
    },
    range(from: number, to: number) { window = [from, to]; return builder; },
    maybeSingle() {
      return Promise.resolve(result);
    },
    // Thenable so `await supabase.from(t).select(...).order(...)` resolves.
    then(onFulfilled: (v: { data: unknown; error: { message: string } | null }) => unknown) {
      return Promise.resolve(windowed()).then(onFulfilled);
    },
  };
  return builder;
}

const fakeClient = {
  from(table: string) {
    fromCalls.push(table);
    return makeBuilder(table);
  },
};

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => fakeClient),
  getAuthUser: vi.fn(async () => ({ data: { user: currentUser } })),
}));
vi.mock("@/lib/swim/capability", () => ({
  swimSchemaAvailable: vi.fn(async () => swimmingAvailable),
}));
vi.mock("@/lib/programs/ownership", () => ({
  independentProgramsAvailable: async () => {
    if (programCapabilityFails) throw new Error("SYNTHETIC_PRIVATE");
    return programsAvailable;
  },
}));
vi.mock("@/lib/swim/import-storage", () => ({
  swimImportStorageAvailable: vi.fn(async () => importsAvailable),
  connectionColumns: "id,created_at,revoked_at",
  importColumns: "id,activity_id,revision,evidence,received_at",
}));
vi.mock("@/lib/swim/import-matching", async (original) => ({
  ...await original<typeof import("@/lib/swim/import-matching")>(),
  swimImportMatchingAvailable: vi.fn(async () => matchingAvailable),
}));
vi.mock("@/lib/swim/import-outcomes", async (original) => ({
  ...await original<typeof import("@/lib/swim/import-outcomes")>(),
  swimImportOutcomesAvailable: vi.fn(async () => {
    if (outcomeCapabilityFails) throw new Error("SYNTHETIC_PRIVATE");
    return outcomesAvailable;
  }),
}));

import { GET } from "../route";

it("retains match export while new matching is disabled and fails on an unreadable ledger", async () => {
  vi.stubEnv("SWIM_IMPORT_MATCHING_ENABLED", "false");
  const response = await GET();
  expect(response.status).toBe(200);
  expect((await response.json()).swim_import_matches).toEqual([]);
  matchReadFails = true;
  expect((await GET()).status).toBe(503);
});

afterEach(() => vi.unstubAllEnvs());

it("does not query an uninstalled match ledger", async () => {
  matchingAvailable = false;
  const response = await GET();
  expect(response.status).toBe(200);
  expect((await response.json()).swimming_import_matching_available).toBe(false);
  expect(fromCalls).not.toContain("swim_import_matches");
});

beforeEach(() => {
  fromCalls.length = 0;
  swimmingAvailable = true;
  swimReadFails = false;
  importsAvailable = true;
  importReadFails = false;
  matchingAvailable = true;
  matchReadFails = false;
  outcomesAvailable = true;
  outcomeCapabilityFails = false;
  outcomeReadFails = false;
  outcomeRows = [];
  programsAvailable = true; programCapabilityFails = false; programReadFailure = ""; programRows = {};
  filters.length = 0;
  currentUser = { id: "u1", email: "u1@example.test", created_at: "2026-01-01T00:00:00Z" };
});

/** Every user-owned table the export must cover. `custom_movements` is sourced
 *  from the `movements` table filtered to the user, hence "movements" here. */
const REQUIRED_TABLES = [
  "profiles",
  "training_maxes",
  "tm_history",
  "training_blocks",
  "planned_sessions",
  "program_instances",
  "program_recommendations",
  "training_seasons",
  "season_blocks",
  "rehab_protocols",
  "program_rehab_bindings",
  "swim_plan_rehab_bindings",
  "sessions",
  "session_movements",
  "set_logs",
  "cardio_logs",
  "swim_plans",
  "swim_workouts",
  "swim_connections",
  "swim_imports",
  "swim_import_matches",
  "swim_import_outcomes",
  "wellness",
  "limitations",
  "limitation_events",
  "priority_events",
  "bw_progress",
  "bw_progression_events",
  "prescription_modifications",
  "engine_override_events",
  "region_state",
  "movements",
  "coach_memory",
  "coach_proposals",
  "garmin_activities",
  "garmin_daily_health",
  "garmin_sync_state",
];

/** Payload section keys (note: `movements` surfaces as `custom_movements`). */
const REQUIRED_SECTIONS = [
  "profile",
  "training_maxes",
  "tm_history",
  "training_blocks",
  "planned_sessions",
  "program_instances",
  "program_recommendations",
  "training_seasons",
  "season_blocks",
  "rehab_protocols",
  "program_rehab_bindings",
  "swim_plan_rehab_bindings",
  "sessions",
  "session_movements",
  "set_logs",
  "cardio_logs",
  "swim_plans",
  "swim_workouts",
  "swim_connections",
  "swim_imports",
  "swim_import_matches",
  "swim_import_outcomes",
  "wellness",
  "limitations",
  "limitation_events",
  "priority_events",
  "bw_progress",
  "bw_progression_events",
  "prescription_modifications",
  "engine_override_events",
  "region_state",
  "custom_movements",
  "coach_memory",
  "coach_proposals",
  "garmin_activities",
  "garmin_daily_health",
  "garmin_sync_state",
];

/** These must NEVER be queried or appear as a payload section. */
const FORBIDDEN_TABLES = [
  "ai_call_logs",
  "byoai_key_events",
  "byoai_key_secrets",
  "chat_messages",
  "chat_threads",
  "memories",
  "mcp_authorizations",
  "mcp_consumed_codes",
  "mcp_tool_calls",
  "strava_connections",
  "tm_suggestions",
  "region_state_history",
  "muscle_state_history",
  "bw_diagnostics_snapshots",
  "swim_import_outcome_activity",
];

describe("GET /api/me/export", () => {
  it("GDPR Art. 15: exports the coach's memory and the Garmin history in full, owner-scoped, and fails rather than omit them", async () => {
    const memory = Array.from({ length: 1100 }, (_, index) => ({ id: `m${index}`, kind: "statement" }));
    const activities = Array.from({ length: 1100 }, (_, index) => ({ id: `a${index}`, garmin_activity_id: index }));
    const days = Array.from({ length: 1050 }, (_, index) => ({ day: `d${index}` }));
    programRows = {
      coach_memory: memory, garmin_activities: activities, garmin_daily_health: days,
      garmin_sync_state: [{ last_status: "ok" }],
    };
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.coach_memory).toEqual(memory);
    expect(body.coach_proposals).toEqual([]);
    expect(body.garmin_activities).toEqual(activities);
    expect(body.garmin_daily_health).toEqual(days);
    expect(body.garmin_sync_state).toEqual([{ last_status: "ok" }]);
    for (const table of ["coach_memory", "coach_proposals", "garmin_activities", "garmin_daily_health", "garmin_sync_state"]) {
      expect(filters, table).toContainEqual({ table, column: "user_id", value: currentUser!.id });
    }
    for (const table of ["coach_memory", "coach_proposals", "garmin_activities", "garmin_daily_health", "garmin_sync_state"]) {
      programReadFailure = table;
      expect((await GET()).status, table).toBe(503);
    }
  });
  it("exports every row of a table that holds more than one page", async () => {
    programRows = {
      set_logs: Array.from({ length: 2500 }, (_, index) => ({ id: `set-${index}` })),
      sessions: Array.from({ length: 1000 }, (_, index) => ({ id: `session-${index}` })),
    };
    const body = await (await GET()).json();
    expect(body.set_logs).toHaveLength(2500);
    expect(new Set(body.set_logs.map((row: { id: string }) => row.id)).size).toBe(2500);
    expect(body.sessions).toHaveLength(1000);
  });
  it("DC-R5/R6 retains each program, issued rehab and removed-attachment receipts without native swimming fabrication", async () => {
    programRows = {
      program_instances: [{ id: "strength", block_id: "block-strength", instance: { trainingMaxes: { squat: 90 } }, deleted_at: "2026-09-21" },
        { id: "hybrid", block_id: "block-hybrid", instance: { trainingMaxes: { squat: 100 } }, deleted_at: null }],
      rehab_protocols: [{ id: "shared", revision: 3, definition: { items: [{ movementId: "lift", sets: 2, reps: 8 }] } }],
      program_rehab_bindings: [{ program_instance_id: "strength", rehab_protocol_id: "shared" }],
      sessions: [{ id: "rehab", prescription: { meta: { swimRehab: { planId: "swimming", protocolId: "shared", protocolRevision: 2 } } } }],
      engine_override_events: [{ context: { kind: "swim-rehab-start-v1", sessionId: "rehab" } }],
    };
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    for (const [table, rows] of Object.entries(programRows)) expect(body[table]).toEqual(rows);
    for (const table of ["program_instances", "program_recommendations", "training_seasons", "season_blocks",
      "rehab_protocols", "program_rehab_bindings", "swim_plan_rehab_bindings"]) {
      expect(filters).toContainEqual({ table, column: "user_id", value: currentUser!.id });
      expect(filters.some((filter) => filter.table === table && ["status", "deleted_at"].includes(filter.column))).toBe(false);
    }
    expect(body.independent_programs_available).toBe(true);
    expect(body.swim_plan_rehab_bindings).toEqual([]);
    expect(body.cardio_logs).toEqual([]);
  });
  it("retains the existing program library export before independent storage is installed", async () => {
    programsAvailable = false;
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.independent_programs_available).toBe(false);
    expect(body.swim_plan_rehab_bindings).toEqual([]);
    expect(fromCalls).not.toContain("swim_plan_rehab_bindings");
    expect(fromCalls).toContain("rehab_protocols");
    expect(fromCalls).toContain("program_instances");
  });
  it.each(["capability", "program_instances", "program_recommendations", "training_seasons", "season_blocks",
    "rehab_protocols", "program_rehab_bindings", "swim_plan_rehab_bindings", "sessions", "engine_override_events"])(
    "fails rather than exporting partial program history after a %s failure", async (failure) => {
      programCapabilityFails = failure === "capability"; programReadFailure = failure;
      const response = await GET();
      expect(response.status).toBe(503);
      const body = await response.json();
      expect(body).not.toHaveProperty("program_instances");
      expect(JSON.stringify(body)).not.toContain("SYNTHETIC_PRIVATE");
    });
  it("DC-SW5/SW8 exports explicit outcome history and removals while new confirmations are disabled", async () => {
    vi.stubEnv("SWIM_IMPORT_OUTCOMES_ENABLED", "false");
    const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    outcomeRows = [
      { id: id(1), workout_id: id(5), match_id: id(6), revision: 1, created_at: "2026-09-21T01:00:00Z",
        metadata: { outcome: "completed", previousOutcomeId: null, workoutRevision: 2 } },
      { id: id(2), workout_id: id(5), match_id: id(6), revision: 2, created_at: "2026-09-21T02:00:00Z",
        metadata: { outcome: "stopped_early", previousOutcomeId: id(1), workoutRevision: 2 } },
      { id: id(3), workout_id: id(5), match_id: null, revision: 3, created_at: "2026-09-21T03:00:00Z",
        metadata: { outcome: null, previousOutcomeId: id(2), workoutRevision: null } },
    ] satisfies SwimImportOutcome[];
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.swimming_import_outcomes_available).toBe(true);
    expect(body.swim_import_outcomes).toEqual(outcomeRows);
    expect(filters).toContainEqual({ table: "swim_import_outcomes", column: "user_id", value: currentUser!.id });
    expect(selectedColumns.swim_import_outcomes).toBe(importOutcomeColumns);
    expect(body.sessions).toEqual([]);
    expect(body.cardio_logs).toEqual([]);
  });
  it("does not read an uninstalled outcome ledger", async () => {
    outcomesAvailable = false;
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.swimming_import_outcomes_available).toBe(false);
    expect(body.swim_import_outcomes).toEqual([]);
    expect(fromCalls).not.toContain("swim_import_outcomes");
  });
  it.each(["capability", "read", "malformed"] as const)("fails the export on an installed outcome %s failure", async (failure) => {
    outcomeCapabilityFails = failure === "capability";
    outcomeReadFails = failure === "read";
    if (failure === "malformed") outcomeRows = [{ private: "SYNTHETIC_PRIVATE" }];
    const response = await GET();
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body).not.toHaveProperty("swim_import_outcomes");
    expect(JSON.stringify(body)).not.toContain("SYNTHETIC_PRIVATE");
  });
  it("DC-SW8 includes imported revisions but never requests connection keys or hashes", async () => {
    const body = await (await GET()).json();
    expect(body.swimming_import_schema_available).toBe(true);
    expect(body.swim_imports).toEqual([]);
    expect(selectedColumns.swim_connections).toBe("id,created_at,revoked_at");
    expect(selectedColumns.swim_imports).not.toContain("content_hash");
    expect(body.excluded.secrets).toContain("swim_connections.token_hash");
  });
  it("remains compatible before import storage is installed", async () => {
    importsAvailable = false;
    const body = await (await GET()).json();
    expect(body.swimming_import_schema_available).toBe(false);
    expect(fromCalls).not.toContain("swim_connections");
    expect(fromCalls).not.toContain("swim_imports");
  });
  it("does not conceal an import-history export failure", async () => {
    importReadFails = true;
    expect((await GET()).status).toBe(503);
  });
  it("DC-SW8 exports swim history without depending on the new-setup flag", async () => {
    const body = await (await GET()).json();
    expect(body.swimming_schema_available).toBe(true);
    expect(body.swim_plans).toEqual([]);
    expect(body.swim_workouts).toEqual([]);
  });

  it("preserves app-first export before the additive swimming migration", async () => {
    swimmingAvailable = false;
    const body = await (await GET()).json();
    expect(body.swimming_schema_available).toBe(false);
    expect(fromCalls).not.toContain("swim_plans");
    expect(fromCalls).not.toContain("swim_workouts");
    expect(body.sessions).toEqual([]);
  });

  it("does not return a success-shaped export with missing swim history", async () => {
    swimReadFails = true;
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).not.toHaveProperty("swim_workouts");
  });

  it("returns 401 when unauthenticated", async () => {
    currentUser = null;
    const res = await GET();
    expect(res.status).toBe(401);
    expect(fromCalls).toHaveLength(0);
  });

  it("returns 200 with the stable schema + format_version", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.schema).toBe("hybrid-training-app/export-v2");
    expect(body.format_version).toBe(2);
    expect(body.user.id).toBe("u1");
    expect(body.profile).toHaveProperty("training_notes");
    expect(body.profile).not.toHaveProperty("ai_notes");
    expect(body.profile).not.toHaveProperty("byoai_provider");
    expect(body.profile).not.toHaveProperty("byoai_key_vault_id");
    expect(body.profile).not.toHaveProperty("byoai_model");
    expect(body.profile).not.toHaveProperty("byoai_unlocked_at");
  });

  it("queries every user-owned table (coverage pin)", async () => {
    await GET();
    for (const t of REQUIRED_TABLES) {
      expect(fromCalls, `export must query ${t}`).toContain(t);
    }
  });

  it("emits every required payload section", async () => {
    const body = await (await GET()).json();
    for (const key of REQUIRED_SECTIONS) {
      expect(body, `payload must include ${key}`).toHaveProperty(key);
    }
  });

  it("never queries secrets or derived tables", async () => {
    await GET();
    for (const t of FORBIDDEN_TABLES) {
      expect(fromCalls, `export must NOT query ${t}`).not.toContain(t);
    }
  });

  it("never emits secrets or derived tables as payload sections", async () => {
    const body = await (await GET()).json();
    for (const t of FORBIDDEN_TABLES) {
      expect(body, `payload must NOT include ${t}`).not.toHaveProperty(t);
    }
  });

  it("declares the remaining excluded secret + derived tables", async () => {
    const body = await (await GET()).json();
    expect(body.excluded.secrets).toEqual(["swim_connections.token_hash"]);
    expect(body.excluded.derived).toEqual(
      expect.arrayContaining([
        "tm_suggestions",
        "region_state_history",
        "muscle_state_history",
        "bw_diagnostics_snapshots",
      ]),
    );
  });

  it("sets a JSON download disposition", async () => {
    const res = await GET();
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("content-disposition")).toContain("attachment");
    expect(res.headers.get("content-disposition")).toContain(".json");
  });
});
