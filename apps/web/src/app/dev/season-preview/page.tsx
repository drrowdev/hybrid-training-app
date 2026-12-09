import { notFound } from "next/navigation";
import { seasonFixture } from "./fixtures";
import { SeasonPreview } from "./preview";

/**
 * Visual harness for the season page, against sample data: no database, auth or network, and it writes nothing. On under `next dev` and where `ENABLE_E2E_FIXTURES=1`, as the coach preview is; a 404 on deploys.
 *
 *   - `?state=empty` is the page with no week laid out and the coach off.
 *   - `?state=unmet` has a sport they asked to build that the plan does not build, and one they put down.
 */
export const dynamic = "force-dynamic";

function fixturesEnabled(): boolean {
  return process.env.NODE_ENV === "development" || process.env.ENABLE_E2E_FIXTURES === "1";
}

export default async function SeasonPreviewPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (!fixturesEnabled()) notFound();
  const { state } = await searchParams;
  if (state === "unmet") {
    const base = seasonFixture();
    const sports = base.sports.map((sport) => (sport.modality === "swim" ? { ...sport, plan: "Stays at 45 min a week", misses: true } : sport.modality === "hyrox" ? { ...sport, stance: "pause" as const, plan: "None planned until 14 Mar" } : sport));
    return <SeasonPreview model={{ ...base, sports: [...sports.filter((sport) => sport.stance), ...sports.filter((sport) => !sport.stance)] }} />;
  }
  return <SeasonPreview model={state === "empty" ? seasonFixture({ thisWeek: null, said: null, sports: [], enabled: false }) : seasonFixture()} />;
}
