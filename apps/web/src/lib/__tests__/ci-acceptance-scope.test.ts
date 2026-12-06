import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(resolve(__dirname, "../../../../../.github/workflows/ci.yml"), "utf8").replaceAll("\r\n", "\n");
const scope = workflow.split("\n  acceptance-scope:\n")[1]!.split("\n  swim-acceptance:\n")[0]!;
const unaffected = new RegExp(/UNAFFECTED: '([^']+)'/.exec(scope)![1]!);

/** What the scope step does with a pull request's changed files: the acceptance runs unless every file is one it cannot be affected by. */
const runs = (files: string[]) => files.length === 0 || files.some((file) => !unaffected.test(file));

describe("when a pull request runs the disposable acceptance", () => {
  it("does not run for a pull request that changes only the coach, the Garmin sync and documentation", () => {
    expect(runs([
      "apps/web/src/lib/coach/week-layout.ts", "apps/web/src/lib/coach/week-layout.test.ts", "apps/web/src/components/coach/WeekLayoutCard.tsx",
      "apps/web/src/app/app/coach/page.tsx", "apps/web/src/app/api/coach/match/route.ts", "apps/web/src/app/api/cron/coach-week/route.ts",
      "apps/web/src/app/api/cron/garmin-sync/route.ts", "apps/web/src/app/dev/coach-preview/fixtures.ts", "apps/web/src/lib/garmin/sync.ts",
      "apps/web/e2e/coach-ui-desktop.spec.ts", "docs/adr/0096-the-coach-inside-the-application.md", "docs/knowledge/log.md",
    ])).toBe(false);
  });

  it("runs when any changed file is outside them, however many are inside", () => {
    for (const file of [
      "packages/db/drizzle/0177_next.sql", "packages/engine/src/index.ts", "apps/web/src/lib/swim/actions.ts", "apps/web/src/components/swim/SwimHub.tsx",
      "apps/web/src/app/app/swim/page.tsx", "apps/web/e2e/swimming-mobile.spec.ts", "apps/web/e2e/program-builder-mobile.spec.ts", "apps/web/scripts/swim-acceptance.ts",
      "apps/web/package.json", "pnpm-lock.yaml", ".github/workflows/ci.yml", "apps/web/src/app/api/cron/trash-cleanup/route.ts", "apps/web/src/lib/sessions/actions.ts",
    ]) {
      expect(runs([file]), file).toBe(true);
      expect(runs(["apps/web/src/lib/coach/week-layout.ts", "docs/knowledge/log.md", file]), `with ${file}`).toBe(true);
    }
  });

  it("runs when the changed files cannot be listed, and does not take a name that only starts like a coach path for one", () => {
    expect(runs([])).toBe(true);
    for (const file of ["apps/web/src/lib/coachman/x.ts", "apps/web/src/lib/coach-extra/x.ts", "docs-site/index.md", "apps/web/src/app/api/cron/coach-other/route.ts", "apps/web/src/lib/garmin-sync/x.ts", "apps/web/e2e/coach-uix.spec.ts".replace("coach-uix", "swim-coach-ui")]) {
      expect(runs([file]), file).toBe(true);
    }
  });

  it("is a scope the acceptance job waits for, and for a manual run it is always on", () => {
    const job = workflow.split("\n  swim-acceptance:\n")[1]!.split("\n  prod-migrate:\n")[0]!;
    expect(job).toContain("needs: [ci, identity-guard, acceptance-scope]");
    expect(job).toContain("needs.acceptance-scope.outputs.run == 'true') ||");
    expect(scope).toContain("run=true\n");
    expect(scope).toContain('if [[ "$EVENT" == "pull_request" ]]; then');
    expect(scope).toContain("github.event_name == 'workflow_dispatch' && inputs.swim_acceptance");
    expect(scope).toContain("pull-requests: read");
    expect(scope).not.toContain("secrets.");
  });

  it("runs the browser specs of a pull request only, since the pull request run already tested the same tree", () => {
    const e2e = workflow.split("\n  e2e:\n")[1]!.split("\n  rpc-smoke:\n")[0]!;
    expect(e2e).toContain("if: ${{ github.event_name == 'pull_request' }}");
    expect(e2e).not.toContain("github.event_name == 'push'");
    expect(workflow).not.toMatch(/needs:.*\be2e\b/);
  });
});
