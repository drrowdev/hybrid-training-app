import { notFound } from "next/navigation";
import { CoachPreview } from "./preview";
import { SCENARIOS, type Scenario } from "./fixtures";
import { overviewFixture } from "./overview-fixture";

/**
 * Visual harness for the coach page and the Today teaser, against sample data: no database, auth or network, and it writes nothing.
 *
 *   - `next dev`  → on, for looking at every state.
 *   - CI          → on, because the e2e job serves a production bundle with `ENABLE_E2E_FIXTURES=1`, as the logger preview does.
 *   - Deploys     → off: Vercel never sets the flag, so the route is a 404.
 *
 * Read per request, not at build, so the environment the server starts with decides.
 */
export const dynamic = "force-dynamic";

function fixturesEnabled(): boolean {
  return process.env.NODE_ENV === "development" || process.env.ENABLE_E2E_FIXTURES === "1";
}

export default async function CoachPreviewPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (!fixturesEnabled()) notFound();
  const { state } = await searchParams;
  const scenario = SCENARIOS.find((name): name is Scenario => name === state) ?? "ready";
  // The Coach view is worked out here, where the code that works it out runs: the page it is drawn on only draws what it is given.
  const overview = overviewFixture(scenario === "garmin" ? "garmin" : scenario === "arriving" ? "empty" : "synced", { enabled: scenario !== "off" });
  return <CoachPreview scenario={scenario} overview={overview} />;
}
