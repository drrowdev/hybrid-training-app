import { notFound } from "next/navigation";
import { seasonFixture } from "./fixtures";
import { SeasonPreview } from "./preview";

/**
 * Visual harness for the season page, against sample data: no database, auth or network, and it writes nothing. On under `next dev` and where `ENABLE_E2E_FIXTURES=1`, as the coach preview is; a 404 on deploys.
 *
 *   - `?state=empty` is the page with no week laid out and the coach off.
 */
export const dynamic = "force-dynamic";

function fixturesEnabled(): boolean {
  return process.env.NODE_ENV === "development" || process.env.ENABLE_E2E_FIXTURES === "1";
}

export default async function SeasonPreviewPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (!fixturesEnabled()) notFound();
  const { state } = await searchParams;
  return <SeasonPreview model={state === "empty" ? seasonFixture({ thisWeek: null, said: null, enabled: false }) : seasonFixture()} />;
}
