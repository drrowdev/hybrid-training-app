import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { EvidenceError, projectEvidence, type HeadCoachEvidence } from "../src/lib/coach/head-coach-projection";

export { EvidenceError, type HeadCoachEvidence };

type Row = Record<string, unknown>;

function check(condition: unknown, code: string): asserts condition {
  if (!condition) throw new EvidenceError(code);
}

const MAX_CSV_BYTES = 384 * 1024 * 1024;
const CSV_HEADER = "snapshot_status,snapshot_sha256,snapshot_base64";
const REQUIRED_TABLES = [
  "profiles", "movements", "planned_sessions", "sessions", "set_logs", "cardio_logs", "training_maxes", "limitations",
  "priority_events", "swim_plans", "swim_workouts", "garmin_activities", "coach_state", "coach_memory",
] as const;

const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

function decode(csv: string) {
  const lines = csv.replace(/^\uFEFF/, "").replace(/\r?\n$/, "").split(/\r?\n/);
  check(lines.length === 2 && lines[0] === CSV_HEADER, "csv_shape");
  const [status, digest, body, ...extra] = lines[1]!.split(",");
  check(status === "captured" && /^[a-f0-9]{64}$/.test(digest ?? "") && body && extra.length === 0, "csv_row");
  const bytes = Buffer.from(body, "base64");
  check(bytes.toString("base64") === body && createHash("sha256").update(bytes).digest("hex") === digest, "integrity");
  return bytes.toString("utf8");
}

function parseJson(source: string, code: string): Row {
  let value: unknown;
  try { value = JSON.parse(source); } catch { throw new EvidenceError(code); }
  check(isRow(value), code);
  return value;
}

/** Every row must be the captured account's, or hang from a row that is. */
function snapshotOf(csv: string) {
  const data = parseJson(decode(csv), "snapshot_json");
  const userId = text(data.userId);
  const capturedAt = text(data.capturedAt);
  check(data.format === "coach-replay/v1" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(userId) &&
    /^\d{4}-\d\d-\d\dT/.test(capturedAt) && Number.isFinite(Date.parse(capturedAt)) && isRow(data.tables), "snapshot_format");
  const tables: Record<string, Row[]> = {};
  for (const [name, rows] of Object.entries(data.tables)) {
    check(Array.isArray(rows) && rows.every((row) => typeof row === "string"), "table_format");
    tables[name] = (rows as string[]).map((row) => parseJson(row, "row_format"));
  }
  check(REQUIRED_TABLES.every((name) => Object.hasOwn(tables, name)), "table_missing");
  const ids = (name: string) => new Set((tables[name] ?? []).map((row) => row.id));
  const sessions = ids("sessions");
  const movements = ids("movements");
  const plans = ids("swim_plans");
  for (const [name, rows] of Object.entries(tables)) for (const row of rows) {
    if (name === "movement_nodes") continue;
    if (name === "profiles") check(row.id === userId, "account_scope");
    else if (name === "movements") check(row.user_id === userId || row.user_id === null, "account_scope");
    else if (name === "movement_instructions") check(movements.has(row.movement_id), "account_scope");
    else if (name === "set_logs" || name === "cardio_logs") {
      check(sessions.has(row.session_id) && (row.user_id === undefined || row.user_id === userId), "account_scope");
    } else check(row.user_id === userId, "account_scope");
    if (name === "set_logs") check(movements.has(row.movement_id), "owner_link");
    if (name === "training_maxes") check(movements.has(row.movement_id), "owner_link");
    if (name === "swim_workouts") check(plans.has(row.plan_id), "owner_link");
  }
  check(tables.profiles!.length === 1 && tables.coach_state!.length <= 1, "account_rows");
  return { capturedAt, tables };
}

export function readEvidence(csv: string): HeadCoachEvidence {
  const { capturedAt, tables } = snapshotOf(csv);
  const intake = tables.coach_state![0]?.intake;
  return projectEvidence(capturedAt, isRow(intake) ? intake : {}, tables);
}

/** A new file with no Git checkout above it, so captured data cannot be committed from there. */
function outputPath(path: string) {
  const parent = realpathSync(dirname(resolve(path)));
  for (let dir = parent; ; dir = dirname(dir)) {
    check(!existsSync(join(dir, ".git")), "output_in_repository");
    if (dirname(dir) === dir) break;
  }
  const target = join(parent, basename(path));
  check(!existsSync(target), "output_exists");
  return target;
}

export function main(args: string[]): number {
  let stage = "arguments";
  try {
    const [input, output, ...rest] = args;
    check(input && output && rest.length === 0, "arguments");
    stage = "output";
    const target = outputPath(output);
    stage = "input";
    const info = statSync(input);
    check(info.isFile() && info.size <= MAX_CSV_BYTES, "input_file");
    const csv = readFileSync(input, "utf8");
    stage = "evidence";
    const evidence = readEvidence(csv);
    stage = "write";
    writeFileSync(target, `${JSON.stringify(evidence)}\n`, { flag: "wx", mode: 0o600 });
    const counts = (["goals", "preferences", "limitations", "history", "bookings", "maxes"] as const).map((key) => `${key}=${evidence[key].length}`);
    console.log(`HEAD_COACH_EVIDENCE_OK ${counts.join(" ")}`);
    return 0;
  } catch (error) {
    // Other errors can quote file contents or paths, so only the stage is reported.
    console.error(`HEAD_COACH_EVIDENCE_FAILED ${error instanceof EvidenceError ? error.message : stage}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));
