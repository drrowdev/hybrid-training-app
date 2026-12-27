import { readMigrationFiles, type MigrationMeta } from "drizzle-orm/migrator";
import { DrizzleQueryError } from "drizzle-orm/errors";
import { PgDialect } from "drizzle-orm/pg-core";
import { PostgresJsSession } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { describe, expect, it, vi } from "vitest";
import { migrateCanonical, migrationFileBoundaries } from "../migration-runner";
import { MAX_MIGRATIONS, projectMigrationError } from "../migrate-evidence";
import { projectNormalCommandFailure, rehearseMigrationRunner } from "../../integration-tests/migration-runner-rehearsal";

describe("normal command failure projection", () => {
  const record = (migrationIndex: number) => JSON.stringify({
    scope: "db-migrate", status: "failed",
    diagnostic: { error: { sqlstate: "42601", message: "SYNTHETIC_PRIVATE" },
      position: { status: "matched", migrationIndex, statementIndex: 0 } },
    private: "SYNTHETIC_PRIVATE",
  });
  it("retains0158 attribution through the normal159 command envelope", () => {
    expect(projectNormalCommandFailure({ code: 1, stderr: `pnpm noise\n${record(158)}\n` })).toEqual({
      sqlstate: "42601", position: { status: "matched", migrationIndex: 158, statementIndex: 0 },
      command: { exitCode: 1, signal: null, record: "parsed" },
    });
  });
  it.each([record(MAX_MIGRATIONS), `${record(158)}\n${record(158)}`])("refuses invalid or ambiguous attribution", (stderr) => {
    expect(projectNormalCommandFailure({ code: 1, stderr })).toEqual({
      sqlstate: null, position: { status: "unmatched" },
      command: { exitCode: 1, signal: null, record: "invalid" },
    });
  });
  it("distinguishes a killed command from an exit-zero missing-success assertion", () => {
    expect(projectNormalCommandFailure({ signal: "SIGTERM", stderr: "SYNTHETIC_PRIVATE" })).toEqual({
      sqlstate: null, position: { status: "unmatched" },
      command: { exitCode: null, signal: "SIGTERM", record: "missing" },
    });
    expect(projectNormalCommandFailure(new Error("SYNTHETIC_PRIVATE"), true).command)
      .toEqual({ exitCode: 0, signal: null, record: "missing" });
  });
  it("never emits raw exception fields or reads diagnostic getters", () => {
    const getter = vi.fn(() => { throw new Error("SYNTHETIC_PRIVATE"); });
    const error = Object.defineProperty({ code: "SYNTHETIC_PRIVATE" }, "stderr", { get: getter });
    expect(JSON.stringify(projectNormalCommandFailure(error))).not.toContain("SYNTHETIC_PRIVATE");
    expect(getter).not.toHaveBeenCalled();
  });
});

describe("canonical migration file boundaries", () => {
  it("preserves every canonical migration's metadata and statement bytes without changing source", () => {
    const migrations = readMigrationFiles({ migrationsFolder: "./drizzle" });
    expect(migrations).toHaveLength(MAX_MIGRATIONS);
    const original = structuredClone(migrations);
    const bounded = migrationFileBoundaries(migrations);
    expect(bounded).toHaveLength(migrations.length);
    bounded.forEach((migration, index) => {
      const source = original[index]!;
      expect(migration).toEqual({ ...source,
        sql: ["SET LOCAL search_path = public", ...source.sql, "SET LOCAL search_path = public"] });
      expect(migration).not.toBe(migrations[index]);
    });
    expect(migrations).toEqual(original);
    expect(readMigrationFiles({ migrationsFolder: "./drizzle" })).toEqual(original);
    expect(migrations[2]!.sql.join("\n")).toContain('CREATE TYPE "public"."muscle"');
  });

  it("retains canonical error positions and leaves added boundary failures unmatched", () => {
    const migrations = readMigrationFiles({ migrationsFolder: "./drizzle" });
    const canonicalFailure = new DrizzleQueryError(migrations[155]!.sql[0]!, [], new Error("synthetic"));
    for (const migrationIndex of [178, 179, 180, 181]) {
      const coachFailure = new DrizzleQueryError(migrations[migrationIndex]!.sql[0]!, [], new Error("synthetic"));
      expect(projectMigrationError(coachFailure, () => migrations).position)
        .toEqual({ status: "matched", migrationIndex, statementIndex: 0 });
    }
    expect(projectMigrationError(canonicalFailure, () => migrations).position)
      .toEqual({ status: "matched", migrationIndex: 155, statementIndex: 0 });
    const boundaryFailure = new DrizzleQueryError("SET LOCAL search_path = public", [], new Error("synthetic"));
    expect(projectMigrationError(boundaryFailure, () => migrations).position).toEqual({ status: "unmatched" });
  });
  it("delegates the complete batch and unchanged ledger configuration to Drizzle once", async () => {
    const client = postgres("postgres://fixture.invalid/not-used", { max: 1 });
    const migrate = vi.spyOn(PgDialect.prototype, "migrate").mockResolvedValue();
    const migrations: MigrationMeta[] = [{ sql: ["SELECT 1"], hash: "canonical-hash", folderMillis: 123, bps: false }];
    const config = { migrationsFolder: "./drizzle" };
    try {
      await migrateCanonical(client, migrations, config);
      expect(migrate).toHaveBeenCalledOnce();
      const [batch, session, passedConfig] = migrate.mock.calls[0]!;
      expect(batch).toEqual(migrationFileBoundaries(migrations));
      expect(session).toBeInstanceOf(PostgresJsSession);
      expect(passedConfig).toBe(config);
    } finally {
      migrate.mockRestore();
      await client.end({ timeout: 0 });
    }
  });

  it("preserves the original migration failure instead of retrying or returning success", async () => {
    const client = postgres("postgres://fixture.invalid/not-used", { max: 1 });
    const failure = new Error("synthetic");
    const migrate = vi.spyOn(PgDialect.prototype, "migrate").mockRejectedValue(failure);
    try {
      await expect(migrateCanonical(client, [], { migrationsFolder: "./drizzle" })).rejects.toBe(failure);
      expect(migrate).toHaveBeenCalledOnce();
    } finally {
      migrate.mockRestore();
      await client.end({ timeout: 0 });
    }
  });

  it("refuses the SQL rehearsal outside its GitHub job before contacting a database", async () => {
    const client = postgres("postgres://fixture.invalid/not-used", { max: 1 });
    vi.stubEnv("GITHUB_ACTIONS", "false");
    try {
      await expect(rehearseMigrationRunner(client, vi.fn())).rejects.toThrow();
    } finally {
      vi.unstubAllEnvs();
      await client.end({ timeout: 0 });
    }
  });
});
