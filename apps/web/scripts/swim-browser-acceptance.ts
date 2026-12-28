import {
  closeSync, constants, fchmodSync, fstatSync, lstatSync, openSync, readSync, readdirSync, realpathSync,
  type Stats,
} from "node:fs";
import { request } from "node:http";
import { createServer } from "node:net";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { isDedicatedSwimEnvironment } from "../e2e/fixtures/swim-environment";
import { acceptanceAssert as assert } from "./swim-acceptance-errors";
import { projectAlertObservations, readAlertAnnotations, type AlertObservation } from "./swim-alert-membership";
import { MODULAR_BROWSER_CASES, modularCaseId, type BrowserCase } from "./modular-browser-profile";
import {
  projectModularObservation, readModularAnnotations, readModularFailurePhase, readHistoryDeleteFailure,
  MODULAR_STAGE_CODES, NATIVE_UI_CASES, readNativeUiFailure,  type NativeUiFailure, type ModularObservation, type ModularFailurePhase, type HistoryDeleteFailure,
  readViewportOverflow, type ViewportOverflow,
  readSwimSetupFailure, type SwimSetupFailure,
} from "./modular-browser-observations";

export const SWIM_BROWSER_CASES = Object.freeze([
  Object.freeze({
    file: "e2e/swimming-mobile.spec.ts", describe: "ADR0079 standalone swimming",
    title: "blockless setup, program navigation and retained native history",
  }),
  Object.freeze({
    file: "e2e/swimming-mobile.spec.ts", describe: "ADR0079 standalone swimming",
    title: "custom pool validation preserves inputs and exact issued repeats across reload",
  }),
  Object.freeze({
    file: "e2e/swimming-persistence-mobile.spec.ts",
    describe: "ADR0079 mobile swimming persistence and isolation",
    title: "DC-SW1/DC-SW8: read-only course and prescriptions survive reload and a second same-user context",
  }),
  Object.freeze({
    file: "e2e/swimming-persistence-mobile.spec.ts",
    describe: "ADR0079 mobile swimming persistence and isolation",
    title: "DC-SW1/DC-SW8: two mobile users skip only their own workouts and retain foreign read isolation",
  }),
  Object.freeze({
    file: "e2e/swimming-lifecycle-load-mobile.spec.ts",
    describe: "ADR0079 mobile swimming lifecycle and regional load",
    title: "A1, DC-SW7: pause, review, resume, finish and archive preserve retained swims and primary training",
  }),
  Object.freeze({
    file: "e2e/swimming-lifecycle-load-mobile.spec.ts",
    describe: "ADR0079 mobile swimming lifecycle and regional load",
    title: "A2, DC-SW9: trash and recovery of retained edited results remove and restore regional load exactly once",
  }),
  Object.freeze({
    file: "e2e/swimming-decisions-offline-mobile.spec.ts",
    describe: "ADR0079 later-cohort B swimming decisions and retained results",
    title: "B1 DC-SW4/DC-SW5: settled history advances only the unstarted next-week target once",
  }),
  Object.freeze({
    file: "e2e/swimming-decisions-offline-mobile.spec.ts",
    describe: "ADR0079 later-cohort B swimming decisions and retained results",
    title: "B2 DC-SW8: retained completions survive tab reloads and skipping another workout",
  }),
  Object.freeze({
    file: "e2e/swimming-account-mobile.spec.ts",
    describe: "ADR0079 mobile swimming account acceptance",
    title: "C1 DC-SW1/DC-SW8: Account exports native records and isolates synthetic users",
  }),
  Object.freeze({
    file: "e2e/swimming-account-mobile.spec.ts",
    describe: "ADR0079 mobile swimming account acceptance",
    title: "C2 DC-SW8: Account deletion cascades with a referenced user-owned custom movement and preserves a survivor",
  }),
  Object.freeze({
    file: "e2e/swimming-assessment-mobile.spec.ts",
    describe: "ADR0079 mobile swimming assessment decisions and native history",
    title: "DC-SW2/DC-SW5/DC-SW6/DC-SW8: rejected native trials persist before acceptance updates only future unstarted swims",
  }),
  Object.freeze({
    file: "e2e/swimming-account-mobile.spec.ts",
    describe: "ADR0079 mobile swimming account acceptance",
    title: "C3 DC-SW8: Auth admin deletes native and custom-linked synthetic accounts without the app action",
  }),
  Object.freeze({
    file: "e2e/swimming-decisions-offline-mobile.spec.ts",
    describe: "ADR0079 later-cohort B swimming decisions and retained results",
    title: "B3 DC-SW4/DC-SW5: plateau rejection preserves issued work and decision history",
  }),
  Object.freeze({
    file: "e2e/swimming-decisions-offline-mobile.spec.ts",
    describe: "ADR0079 later-cohort B swimming decisions and retained results",
    title: "B4 DC-SW4/DC-SW5/DC-K4: missed high-effort work supports a recorded warning override without catch-up",
  }),
  Object.freeze({
    file: "e2e/swimming-decisions-offline-mobile.spec.ts",
    describe: "ADR0079 later-cohort B swimming decisions and retained results",
    title: "B5 DC-SW4/DC-SW5: missing effort holds the next week without advancing targets",
  }),
  Object.freeze({
    file: "e2e/swimming-decisions-offline-mobile.spec.ts",
    describe: "ADR0079 later-cohort B swimming decisions and retained results",
    title: "B6 DC-SW1/DC-SW3: a short calibrated budget preserves whole-length workout purpose",
  }),
  Object.freeze({
    file: "e2e/swimming-decisions-offline-mobile.spec.ts",
    describe: "ADR0079 later-cohort B swimming decisions and retained results",
    title: "B7 DC-SW2/DC-SW3: an impossible calibrated budget creates no plan and can be corrected",
  }),
  Object.freeze({
    file: "e2e/swimming-decisions-offline-mobile.spec.ts",
    describe: "ADR0079 later-cohort B swimming decisions and retained results",
    title: "B8 DC-SW2/DC-SW3: beginner setup offers learning guidance instead of a workout",
  }),
  Object.freeze({
    file: "e2e/swimming-persistence-mobile.spec.ts",
    describe: "ADR0079 mobile swimming persistence and isolation",
    title: "E1 DC-SW1/DC-SW6: weekly swimming analytics keep native pool courses separate",
  }),
  Object.freeze({
    file: "e2e/swimming-persistence-mobile.spec.ts",
    describe: "ADR0079 mobile swimming persistence and isolation",
    title: "E2 DC-SW2/DC-SW6: ordinary swim results do not create a pace calibration",
  }),
  Object.freeze({
    file: "e2e/swimming-lifecycle-load-mobile.spec.ts",
    describe: "ADR0079 mobile swimming lifecycle and regional load",
    title: "A3, DC-SW7: replacing an archived plan preserves retained native history and primary training",
  }),
  Object.freeze({
    file: "e2e/swimming-lifecycle-load-mobile.spec.ts",
    describe: "ADR0079 mobile swimming lifecycle and regional load",
    title: "A4, DC-SW7/DC-SW8/DC-SW9: archived late results remain visible across contexts without duplicate history or load",
  }),
  Object.freeze({
    file: "e2e/swimming-lifecycle-load-mobile.spec.ts",
    describe: "ADR0079 mobile swimming lifecycle and regional load",
    title: "A5, DC-SW7/DC-SW9: permanent deletion removes a retained edited result while preserving its planned target",
  }),
  Object.freeze({
    file: "e2e/swimming-lifecycle-load-mobile.spec.ts",
    describe: "ADR0079 mobile swimming lifecycle and regional load",
    title: "A7, DC-SW7/DC-SW9: a new limitation preserves retained results and blocks setup and resume",
  }),
  Object.freeze({
    file: "e2e/swimming-decisions-offline-mobile.spec.ts",
    describe: "ADR0079 later-cohort B swimming decisions and retained results",
    title: "B9 DC-SW5/DC-SW7/DC-SW8: concurrent reviewed recommendations and dates keep one accepted decision",
  }),
]);

export const BROWSER_LIMITS = Object.freeze({
  build: 180_000, ready: 60_000, browserCommand: 330_000, shutdown: 10_000,
  allowance: 10_000, required: 590_000, serverLifetime: 410_000,
  globalTimeout: 300_000, testTimeout: 30_000,
});
const BASE_URL = "http://127.0.0.1:3210";
const PROJECT = "mobile-chromium";
const MAX_REPORT_BYTES = 8 * 1024 * 1024;
const ATTRIBUTED_SOURCES = [
  ["e2e/program-builder-mobile.spec.ts", "program-builder-mobile"],
  ["e2e/swimming-mobile.spec.ts", "swimming-mobile"],
  ["e2e/swimming-persistence-mobile.spec.ts", "swimming-persistence-mobile"],
  ["e2e/swimming-lifecycle-load-mobile.spec.ts", "swimming-lifecycle-load-mobile"],
  ["e2e/swimming-decisions-offline-mobile.spec.ts", "swimming-decisions-offline-mobile"],
  ["e2e/swimming-account-mobile.spec.ts", "swimming-account-mobile"],
  ["e2e/swimming-assessment-mobile.spec.ts", "swimming-assessment-mobile"],
  ["src/lib/swim/storage.ts", "swim-storage"],
  ["src/lib/swim/queries.ts", "swim-queries"],
  ["src/lib/offline/outbox-core.ts", "outbox-core"],
  ["e2e/global-setup.ts", "global-setup"],
  ["e2e/fixtures/seed.ts", "seed"],
  ["e2e/fixtures/auth.ts", "auth"],
  ["e2e/fixtures/seed-blocks.ts", "seed-blocks"],
  ["e2e/fixtures/swim-environment.ts", "swim-environment"],
] as const;
type AttributedSource = { source: (typeof ATTRIBUTED_SOURCES)[number][1]; line: number } |
  { source: "unknown" };
type Env = Readonly<Record<string, string | undefined>>;
type FailureCode = "browser-environment" | "browser-paths" | "browser-env-files" |
  "browser-port" | "browser-budget" | "browser-readiness-timeout" | "browser-cancelled" |
  "browser-server-exited" | "browser-report-absent" | "browser-report-file" | "browser-report-schema" | "browser-failed";
const failures = new WeakMap<object, FailureCode>();
const failureLedgers = new WeakMap<object, {
  cases: Array<BrowserCase & {
    status: z.infer<typeof resultStatusSchema> | "not-run"; testStatus: z.infer<typeof testStatusSchema>;
    expectedStatus: z.infer<typeof resultStatusSchema>; attempts: number; durationMs: number | null;
    attributedSources: AttributedSource[];
    failureDetails?: ReturnType<typeof projectStackAttribution>;
    modularObservation?: ModularObservation;
    failurePhase?: ModularFailurePhase;
    historyDeleteFailure?: HistoryDeleteFailure;
    nativeUiFailure?: NativeUiFailure;
    viewportOverflow?: ViewportOverflow;
    swimSetupFailure?: SwimSetupFailure;
    alertObservations: AlertObservation[];
  }>;
  counts: { expected: number; unexpected: number; flaky: number; skipped: number };
}>();

function requireCondition(value: unknown, code: FailureCode): asserts value {
  try { assert(value, code); } catch (error) {
    if (error && typeof error === "object") failures.set(error, code);
    throw error;
  }
}
function failure(code: FailureCode): never { requireCondition(false, code); throw new Error(code); }
export function projectBrowserFailure(error: unknown) {
  return {
    success: false as const,
    code: error && typeof error === "object" ? failures.get(error) ?? "browser-failed" : "browser-failed",
    ...(error && typeof error === "object" ? failureLedgers.get(error) : undefined),
  };
}

export function browserBudget(remainingMs: number) {
  requireCondition(Number.isSafeInteger(remainingMs) && remainingMs >= BROWSER_LIMITS.required, "browser-budget");
  return BROWSER_LIMITS;
}

export type BrowserPaths = Readonly<{ runDirectory: string; reportPath: string; outputDir: string }>;
export function requireBrowserPaths(paths: BrowserPaths) {
  requireCondition(Object.values(paths).every((path) => isAbsolute(path) && resolve(path) === path) &&
    /^swim-acceptance-pr802-[1-9][0-9]*-[1-9][0-9]*$/.test(basename(paths.runDirectory)) &&
    paths.reportPath === join(paths.runDirectory, "browser.json") &&
    paths.outputDir === join(paths.runDirectory, "browser-output"), "browser-paths");
  return paths;
}

export function requireBrowserEnvironment(env: Env) {
  requireCondition(env.CI === "true" && env.PLAYWRIGHT_BASE_URL === BASE_URL &&
    env.E2E_REQUIRE_SEED === "1" && env.E2E_SWIM_NONPROD === "1" &&
    env.E2E_SWIM_LOCAL === "1" && env.SWIM_TEST_PROJECT_REF === "local" &&
    env.E2E_SUPABASE_URL === "http://127.0.0.1:54321" &&
    env.NEXT_PUBLIC_SUPABASE_URL === env.E2E_SUPABASE_URL &&
    !!env.E2E_SUPABASE_ANON_KEY && env.NEXT_PUBLIC_SUPABASE_ANON_KEY === env.E2E_SUPABASE_ANON_KEY &&
    isDedicatedSwimEnvironment(env), "browser-environment");
  requireCondition(env.SXC_ACCEPTANCE_PROFILE === undefined || env.SXC_ACCEPTANCE_PROFILE === "modular", "browser-environment");
  requireCondition(env.SXC_ACCEPTANCE_PROFILE === "modular"
    ? env.SWIM_IMPORT_OUTCOMES_ENABLED === "true"
    : env.SWIM_IMPORT_OUTCOMES_ENABLED === undefined, "browser-environment");
  requireCondition(env.SUPABASE_SERVICE_ROLE_KEY === undefined &&
    Object.entries(env).every(([key, value]) => !key.startsWith("NEXT_PUBLIC_") || value !== env.E2E_SUPABASE_SERVICE_ROLE_KEY),
  "browser-environment");
  const reportPath = env.HTA_SWIM_BROWSER_REPORT ?? "";
  return requireBrowserPaths({
    runDirectory: dirname(reportPath), reportPath, outputDir: env.HTA_SWIM_BROWSER_OUTPUT_DIR ?? "",
  });
}

export function buildBrowserEnv(
  target: Readonly<{ url: string; anonKey: string; serviceRoleKey: string; projectRef: string }>,
  paths: BrowserPaths,
  modular = false,
): Record<string, string> {
  requireBrowserPaths(paths);
  const env = {
    CI: "true", NODE_ENV: "production", PLAYWRIGHT_BASE_URL: BASE_URL,
    E2E_REQUIRE_SEED: "1", E2E_SWIM_NONPROD: "1", E2E_SWIM_LOCAL: "1",
    SWIM_TEST_PROJECT_REF: target.projectRef, E2E_SUPABASE_URL: target.url,
    E2E_SUPABASE_ANON_KEY: target.anonKey, E2E_SUPABASE_SERVICE_ROLE_KEY: target.serviceRoleKey,
    NEXT_PUBLIC_SUPABASE_URL: target.url, NEXT_PUBLIC_SUPABASE_ANON_KEY: target.anonKey,
    POOL_SWIMMING_ENABLED: "true",
    ...(modular ? {
      SXC_ACCEPTANCE_PROFILE: "modular", SWIM_POOL_EDITING_ENABLED: "true", SWIM_PRIVATE_COURSE_ENABLED: "true",
      SWIM_IMPORT_ENABLED: "true", SWIM_IMPORT_MATCHING_ENABLED: "true",
      SWIM_IMPORT_OUTCOMES_ENABLED: "true",
    } : {}),
    HTA_SWIM_BROWSER_REPORT: paths.reportPath, HTA_SWIM_BROWSER_OUTPUT_DIR: paths.outputDir,
  };
  requireBrowserEnvironment(env);
  return env;
}

export function buildBrowserServerEnv(env: Readonly<Record<string, string>>) {
  requireBrowserEnvironment(env);
  return { ...env, SUPABASE_SERVICE_ROLE_KEY: env.E2E_SUPABASE_SERVICE_ROLE_KEY! };
}

export function requireNoEnvFiles(repoRoot: string) {
  try {
    for (const directory of [repoRoot, join(repoRoot, "apps/web")]) {
      requireCondition(!readdirSync(directory).some((name) =>
        name === ".env" || (name.startsWith(".env.") && ![".env.example", ".env.template"].includes(name))),
      "browser-env-files");
    }
  } catch { failure("browser-env-files"); }
}

// This only checks that the port is free now; it does not establish ownership after spawn.
export async function requireFreePort() {
  const server = createServer();
  await new Promise<void>((resolvePromise, reject) => {
    server.once("error", () => {
      try { failure("browser-port"); } catch (error) { reject(error); }
    });
    server.listen({ host: "127.0.0.1", port: 3210, exclusive: true }, () => {
      server.close((error) => {
        if (error) {
          try { failure("browser-port"); } catch (failureError) { reject(failureError); }
        } else resolvePromise();
      });
    });
  });
}

function probe(signal: AbortSignal): Promise<boolean> {
  return new Promise((resolvePromise) => {
    let ready = false;
    const req = request(`${BASE_URL}/`, { method: "GET", signal }, (response) => {
      ready = response.statusCode !== undefined && response.statusCode >= 200 && response.statusCode < 400;
      response.destroy();
    });
    req.on("error", () => { ready = false; });
    req.once("close", () => resolvePromise(ready));
    req.setTimeout(1_000, () => req.destroy());
    req.end();
  });
}

export async function waitForBrowserReady(options: Readonly<{
  serverExit: Promise<unknown>; signal: AbortSignal; timeoutMs?: number;
}>) {
  const timeoutMs = options.timeoutMs ?? BROWSER_LIMITS.ready;
  requireCondition(Number.isSafeInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= BROWSER_LIMITS.ready,
    "browser-budget");
  const controller = new AbortController();
  let observing = true;
  let stopped: FailureCode | undefined;
  const stop = (code: FailureCode) => {
    if (observing) { stopped ??= code; controller.abort(); }
  };
  const cancel = () => stop("browser-cancelled");
  options.signal.addEventListener("abort", cancel, { once: true });
  if (options.signal.aborted) cancel();
  const timer = setTimeout(() => stop("browser-readiness-timeout"), timeoutMs);
  const exited = options.serverExit.then(
    () => stop("browser-server-exited"), () => stop("browser-server-exited"),
  );
  const polling = (async () => {
    while (!controller.signal.aborted) {
      if (await probe(controller.signal)) return;
      await delay(100, undefined, { signal: controller.signal }).catch(() => undefined);
    }
  })();
  try {
    await Promise.race([polling, exited]);
    if (stopped) failure(stopped);
    return { status: "ready" as const };
  } finally {
    observing = false;
    clearTimeout(timer);
    options.signal.removeEventListener("abort", cancel);
    controller.abort();
    await polling;
  }
}

function owned(stat: Stats, mode: number) {
  return typeof process.getuid === "function" && stat.uid === process.getuid() && (stat.mode & 0o7777) === mode;
}
function absent(path: string) {
  try { lstatSync(path); return false; }
  catch (error) { return (error as NodeJS.ErrnoException).code === "ENOENT"; }
}
function identity(a: Stats, b: Stats) { return a.dev === b.dev && a.ino === b.ino; }

function requirePrivateBrowserRoot(paths: BrowserPaths, webRoot: string) {
  requireBrowserPaths(paths);
  try {
    requireCondition(isAbsolute(webRoot) && realpathSync(webRoot) === webRoot, "browser-paths");
    const checkout = resolve(webRoot, "../..");
    const fromCheckout = relative(checkout, paths.runDirectory);
    requireCondition(fromCheckout === ".." || fromCheckout.startsWith(`..${sep}`) || isAbsolute(fromCheckout),
      "browser-paths");
    const root = lstatSync(paths.runDirectory);
    requireCondition(root.isDirectory() && owned(root, 0o700) &&
      realpathSync(paths.runDirectory) === paths.runDirectory, "browser-paths");
    return root;
  } catch { failure("browser-paths"); }
}

export function requirePrivateBrowserPaths(paths: BrowserPaths, webRoot: string) {
  const root = requirePrivateBrowserRoot(paths, webRoot);
  try {
    if (!absent(paths.outputDir)) {
      const output = lstatSync(paths.outputDir);
      requireCondition(output.isDirectory() && owned(output, 0o700) &&
        realpathSync(paths.outputDir) === paths.outputDir, "browser-paths");
    }
    return root;
  } catch { failure("browser-paths"); }
}

export type BrowserReportTicket = Readonly<{
  paths: BrowserPaths; webRoot: string; startedAt: number;
}>;
const tickets = new WeakMap<BrowserReportTicket, Stats>();
export function prepareSwimBrowserReport(paths: BrowserPaths, webRoot: string): BrowserReportTicket {
  const root = requirePrivateBrowserPaths(paths, webRoot);
  requireCondition(absent(paths.reportPath), "browser-report-file");
  const ticket = Object.freeze({ paths: Object.freeze({ ...paths }), webRoot, startedAt: Date.now() });
  tickets.set(ticket, root);
  return ticket;
}

function presentReport(path: string, checkRoot: () => void) {
  try { return lstatSync(path); }
  catch (error) {
    checkRoot();
    if ((error as NodeJS.ErrnoException).code === "ENOENT") failure("browser-report-absent");
    throw error;
  }
}

export function sealSwimBrowserReport(ticket: BrowserReportTicket) {
  try {
    requireCondition(tickets.has(ticket), "browser-report-file");
    const originalRoot = tickets.get(ticket)!;
    const checkRoot = () => requireCondition(
      identity(originalRoot, requirePrivateBrowserRoot(ticket.paths, ticket.webRoot)), "browser-report-file",
    );
    checkRoot();
    presentReport(ticket.paths.reportPath, checkRoot);
    const seal = (path: string, directory: boolean) => {
      let fd: number | undefined;
      try {
        checkRoot();
        try {
          fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW |
            (directory ? constants.O_DIRECTORY : constants.O_NONBLOCK));
        } catch (error) {
          if (directory && (error as NodeJS.ErrnoException).code === "ENOENT") {
            requireCondition(absent(path), "browser-report-file");
            return;
          }
          throw error;
        }
        const stat = fstatSync(fd);
        requireCondition(typeof process.getuid === "function" && stat.uid === process.getuid() &&
          (directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1 &&
            stat.size > 0 && stat.size <= MAX_REPORT_BYTES), "browser-report-file");
        checkRoot();
        requireCondition(identity(stat, lstatSync(path)), "browser-report-file");
        fchmodSync(fd, directory ? 0o700 : 0o600);
        requireCondition(identity(stat, lstatSync(path)), "browser-report-file");
        checkRoot();
      } finally { if (fd !== undefined) closeSync(fd); }
    };
    seal(ticket.paths.reportPath, false);
    seal(ticket.paths.outputDir, true);
  } catch (error) {
    if (error && typeof error === "object" && failures.get(error) === "browser-report-absent") throw error;
    failure("browser-report-file");
  }
}

// Playwright 1.60.0 JSONReporter: suite/spec locations are rootDir-relative;
// result.errorLocation and errors[].location are not converted to relative paths.
const resultStatusSchema = z.enum(["passed", "failed", "timedOut", "skipped", "interrupted"]);
const testStatusSchema = z.enum(["expected", "unexpected", "flaky", "skipped"]);
const locationSchema = z.object({
  file: z.string().min(1).max(4_096),
  line: z.number().int().min(1).max(1_000_000),
  column: z.number().int().min(1).max(1_000_000),
}).strip();
function boundedStack(value: unknown): string | undefined {
  return typeof value === "string" && value.length <= 16_384 ? value : undefined;
}
const errorAttributionSchema = z.preprocess(
  (value) => value !== null && typeof value === "object" && !Array.isArray(value) ? value : {},
  z.object({
    location: locationSchema.optional(),
    stack: z.unknown().transform(boundedStack),
  }).strip(),
);
const resultSchema = z.object({
  retry: z.number().int().min(0).max(99), status: resultStatusSchema,
  // Measured attempt runtime, bounded by the command budget, not a timeout guarantee.
  duration: z.number().finite().min(0).max(BROWSER_LIMITS.browserCommand),
  error: z.unknown().transform((value) => ({
    present: value !== undefined,
    stack: value && typeof value === "object" && "stack" in value ? boundedStack(value.stack) : undefined,
  })),
  errorLocation: locationSchema.optional(),
  errors: z.array(errorAttributionSchema),
  annotations: z.unknown().transform((value) => ({
    alerts: readAlertAnnotations(value), modular: readModularAnnotations(value), phase: readModularFailurePhase(value),
    historyDelete: readHistoryDeleteFailure(value),
    nativeUi: new Map<string, NativeUiFailure | undefined>(
      NATIVE_UI_CASES.map((id) => [id, readNativeUiFailure(value, id)]),
    ),
    viewportOverflow: readViewportOverflow(value),
    swimSetupFailure: readSwimSetupFailure(value),
  })),
}).transform(({ errors, error, annotations, ...result }) => ({
  ...result, annotations: annotations.alerts, modularAnnotations: annotations.modular, failurePhase: annotations.phase,
  historyDeleteFailure: annotations.historyDelete,
  nativeUiFailures: annotations.nativeUi,
  viewportOverflow: annotations.viewportOverflow,
  swimSetupFailure: annotations.swimSetupFailure,
  error: error.present, errors: errors.length, errorLocations: errors.map((error) => error.location),
  stacks: [...new Set([error.stack, ...errors.slice(0, 8).map((item) => item.stack)]
    .filter((stack): stack is string => stack !== undefined))],
}));

export function projectStackAttribution(stacks: readonly unknown[], webRoot: string) {
  const callers: Array<{ source: (typeof ATTRIBUTED_SOURCES)[number][1]; line: number; column: number }> = [];
  let assertion: "private-fixture-comparison" | "unavailable" = "unavailable";
  let expected: boolean | "unavailable" = "unavailable";
  let actual: boolean | "unavailable" = "unavailable";
  for (const stack of stacks.slice(0, 8)) {
    if (typeof stack !== "string" || stack.length > 16_384) continue;
    let comparison = false;
    for (const frame of stack.split("\n").slice(0, 128)) {
      const match = /^\s+at (?:([A-Za-z0-9_.$<>]+) \()?([^()\r\n]+):([1-9]\d{0,5}|1000000):([1-9]\d{0,5}|1000000)\)?$/.exec(frame);
      if (!match) continue;
      const source = ATTRIBUTED_SOURCES.find(([file]) => match[2] === join(webRoot, file))?.[1];
      if (!source) continue;
      const line = Number(match[3]), column = Number(match[4]);
      if (source === "swimming-decisions-offline-mobile" && match[1] === "same") {
        comparison = true;
        continue;
      }
      if (callers.length < 2 && !callers.some((item) =>
        item.source === source && item.line === line && item.column === column)) {
        callers.push({ source, line, column });
      }
    }
    if (comparison && stack.startsWith("Error: Private fixture comparison\n")) {
      assertion = "private-fixture-comparison";
      // Only the complete known boolean matcher header, never arbitrary payload fields.
      const values = /^Error: Private fixture comparison\n\nexpect\(received\)\.toBe\(expected\) \/\/ Object\.is equality\n\nExpected: (true|false)\nReceived: (true|false)\n(?:\n|$)/.exec(stack);
      if (stacks.length === 1 && values) {
        expected = values[1] === "true";
        actual = values[2] === "true";
      }
    }
  }
  return { callers: callers.length ? callers : "unavailable" as const, assertion, expected, actual };
}

function attributedSources(results: z.infer<typeof resultSchema>[], webRoot: string): AttributedSource[] {
  const sources: AttributedSource[] = [];
  for (const result of results) {
    const locations = [
      ...(result.errorLocation ? [result.errorLocation] : []), ...result.errorLocations,
    ];
    for (const location of locations) {
      const source = location && ATTRIBUTED_SOURCES.find(([file]) => location.file === join(webRoot, file))?.[1];
      const attribution: AttributedSource = source ? { source, line: location!.line } : { source: "unknown" };
      if (sources.length < 2 && !sources.some((item) => item.source === attribution.source &&
        ("line" in item ? item.line : undefined) === ("line" in attribution ? attribution.line : undefined))) {
        sources.push(attribution);
      }
    }
  }
  return sources.length ? sources : [{ source: "unknown" }];
}
const specSchema = z.object({
  file: z.string(), title: z.string(), ok: z.boolean(),
  tests: z.array(z.object({
    timeout: z.literal(30_000),
    projectId: z.literal(PROJECT), projectName: z.literal(PROJECT),
    expectedStatus: resultStatusSchema, status: testStatusSchema,
    // An empty result list is failure evidence for a collected case that never started.
    results: z.array(resultSchema).max(100),
  })).length(1),
});
const suiteSchema = z.object({
  title: z.string(), file: z.string(), specs: z.array(z.unknown()),
  suites: z.array(z.unknown()).optional(),
});
const reportSchema = (cases: readonly BrowserCase[]) => z.object({
  config: z.object({
    version: z.literal("1.60.0"), rootDir: z.string(),
    workers: z.literal(1), fullyParallel: z.literal(false), forbidOnly: z.literal(true),
    globalTimeout: z.literal(300_000),
    projects: z.array(z.object({
      id: z.literal(PROJECT), name: z.literal(PROJECT), testDir: z.string(), outputDir: z.string(),
      repeatEach: z.literal(1), retries: z.literal(0), timeout: z.literal(30_000),
      testMatch: z.array(z.string()), testIgnore: z.array(z.string()).length(0),
    })).length(1),
  }),
  suites: z.array(z.unknown()).length(new Set(cases.map(({ file }) => file)).size), errors: z.array(z.unknown()).transform((value) => value.length),
  stats: z.object({
    expected: z.number().int().min(0).max(cases.length),
    unexpected: z.number().int().min(0).max(cases.length),
    flaky: z.number().int().min(0).max(cases.length),
    skipped: z.number().int().min(0).max(cases.length),
  }),
});

export function validateSwimBrowserReport(text: string, paths: BrowserPaths, webRoot: string,
  cases: readonly BrowserCase[] = SWIM_BROWSER_CASES) {
  try {
    requireCondition(cases === SWIM_BROWSER_CASES || cases === MODULAR_BROWSER_CASES, "browser-report-schema");
    const expectedFiles = [...new Set(cases.map(({ file }) => file))];
    const report = reportSchema(cases).parse(JSON.parse(text));
    const rootDir = join(webRoot, "e2e");
    const posix = (path: string) => path.split(sep).join("/");
    const project = report.config.projects[0]!;
    requireCondition(report.config.rootDir === posix(rootDir) && project.testDir === posix(rootDir) &&
      project.outputDir === posix(paths.outputDir), "browser-report-schema");
    requireCondition(JSON.stringify([...project.testMatch].sort()) ===
      JSON.stringify(expectedFiles.map((file) => posix(join(webRoot, file))).sort()), "browser-report-schema");
    const canonicalFile = (file: string) => {
      const canonical = expectedFiles.find((expected) => resolve(rootDir, file) === join(webRoot, expected));
      requireCondition(canonical, "browser-report-schema");
      return canonical;
    };
    const seen = new Set<number>();
    const specs = new Map<number, z.infer<typeof specSchema>>();
    const files = new Set<string>();
    for (const rawFile of report.suites) {
      const fileSuite = suiteSchema.parse(rawFile);
      const file = canonicalFile(fileSuite.file);
      requireCondition(!files.has(file) && fileSuite.specs.length === 0 &&
        fileSuite.title === relative(rootDir, join(webRoot, file)).split(sep).join("/") &&
        fileSuite.suites?.length === 1, "browser-report-schema");
      files.add(file);
      const describe = suiteSchema.parse(fileSuite.suites[0]);
      const expectedCases = cases.filter((item) => item.file === file);
      requireCondition(canonicalFile(describe.file) === file && !describe.suites?.length &&
        expectedCases.every((item) => item.describe === describe.title) &&
        describe.specs.length === expectedCases.length, "browser-report-schema");
      for (const rawSpec of describe.specs) {
        const spec = specSchema.parse(rawSpec);
        requireCondition(canonicalFile(spec.file) === file, "browser-report-schema");
        const index = cases.findIndex((expected) =>
          expected.file === file && expected.describe === describe.title && expected.title === spec.title);
        requireCondition(index >= 0 && !seen.has(index), "browser-report-schema");
        seen.add(index);
        specs.set(index, spec);
      }
    }
    requireCondition(seen.size === cases.length, "browser-report-schema");
    const allPassed = [...specs.values()].every((spec) => {
      const test = spec.tests[0]!;
      const result = test.results[0]!;
      return spec.ok && test.status === "expected" && test.expectedStatus === "passed" &&
        test.results.length === 1 && result.retry === 0 && result.status === "passed" &&
        !result.error && result.errors === 0;
    });
    try {
      requireCondition(allPassed && report.errors === 0 && report.stats.expected === cases.length &&
        report.stats.unexpected === 0 && report.stats.flaky === 0 && report.stats.skipped === 0,
      "browser-failed");
    } catch (error) {
      if (error && typeof error === "object") failureLedgers.set(error, {
        counts: { ...report.stats },
        cases: cases.map((item, index) => {
          const test = specs.get(index)!.tests[0]!;
          const last = test.results.at(-1);
          const caseId = cases === MODULAR_BROWSER_CASES ? modularCaseId(item.title) : "";
          const nativeUiFailure = last?.nativeUiFailures.get(caseId);
          // Like status, durationMs belongs to the final attempt, not the sum of retries.
          return { ...item, status: last?.status ?? "not-run", testStatus: test.status,
            expectedStatus: test.expectedStatus, attempts: test.results.length, durationMs: last?.duration ?? null,
            attributedSources: attributedSources(test.results, webRoot),
            ...(last && last.status !== "passed" ? {
              failureDetails: projectStackAttribution(last.stacks, webRoot),
              ...(last.viewportOverflow ? { viewportOverflow: last.viewportOverflow } : {}),
              ...(last.swimSetupFailure ? { swimSetupFailure: last.swimSetupFailure } : {}),
              ...(cases === MODULAR_BROWSER_CASES ? { failurePhase: last.failurePhase } : {}),
              ...(caseId === "m11" ? { historyDeleteFailure: last.historyDeleteFailure } : {}),
              ...(nativeUiFailure ? { nativeUiFailure } : {}),
              ...(Object.hasOwn(MODULAR_STAGE_CODES, caseId) ? {
                modularObservation: projectModularObservation(caseId, last.modularAnnotations),
              } : {}),
            } : {}),
            alertObservations: cases === SWIM_BROWSER_CASES && last
              ? projectAlertObservations(index, last.annotations) : [] };
        }),
      });
      throw error;
    }
    return {
      success: true as const, counts: { expected: cases.length, unexpected: 0, flaky: 0, skipped: 0 },
      cases: cases.map((item, index) => ({
        ...item, status: "passed" as const, attempts: 1, durationMs: specs.get(index)!.tests[0]!.results[0]!.duration,
      })),
    };
  } catch (error) {
    if (error && typeof error === "object" && failures.has(error)) throw error;
    failure("browser-report-schema");
  }
}

export function readSwimBrowserReport(ticket: BrowserReportTicket, cases: readonly BrowserCase[] = SWIM_BROWSER_CASES) {
  let fd: number | undefined;
  let text: string;
  try {
    requireCondition(tickets.has(ticket), "browser-report-file");
    const originalRoot = tickets.get(ticket)!;
    tickets.delete(ticket);
    const root = requirePrivateBrowserPaths(ticket.paths, ticket.webRoot);
    requireCondition(identity(root, originalRoot), "browser-report-file");
    const path = ticket.paths.reportPath;
    const before = presentReport(path, () => requireCondition(
      identity(root, requirePrivateBrowserPaths(ticket.paths, ticket.webRoot)), "browser-report-file",
    ));
    const valid = (stat: Stats) => stat.isFile() && owned(stat, 0o600) && stat.nlink === 1 &&
      stat.size > 0 && stat.size <= MAX_REPORT_BYTES &&
      stat.mtimeMs >= ticket.startedAt && Math.floor(stat.mtimeMs) <= Date.now();
    requireCondition(valid(before), "browser-report-file");
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const opened = fstatSync(fd);
    requireCondition(valid(opened) && identity(before, opened), "browser-report-file");
    const buffer = Buffer.alloc(opened.size);
    let offset = 0;
    while (offset < buffer.length) {
      const count = readSync(fd, buffer, offset, buffer.length - offset, offset);
      requireCondition(count > 0, "browser-report-file");
      offset += count;
    }
    for (const after of [fstatSync(fd), lstatSync(path)]) {
      requireCondition(valid(after) && identity(opened, after) && after.size === opened.size &&
        after.mtimeMs === opened.mtimeMs && after.ctimeMs === opened.ctimeMs, "browser-report-file");
    }
    requireCondition(identity(root, requirePrivateBrowserPaths(ticket.paths, ticket.webRoot)), "browser-report-file");
    text = buffer.toString("utf8");
  } catch (error) {
    if (error && typeof error === "object" && failures.get(error) === "browser-report-absent") throw error;
    failure("browser-report-file");
  }
  finally { if (fd !== undefined) closeSync(fd); }
  return validateSwimBrowserReport(text, ticket.paths, ticket.webRoot, cases);
}
