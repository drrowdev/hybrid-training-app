import { notFound } from "next/navigation";
import { withSwimFacts } from "@/lib/settings/swim-profile";
import { SwimProfilePreview } from "./preview";

/**
 * Visual harness for the swimming settings, against sample data: no database, auth or network, and it writes nothing. On under `next dev` and where `ENABLE_E2E_FIXTURES=1`; a 404 on deploys.
 *
 *   - `?state=empty` is a profile with nothing told.
 *   - `?state=fail` is one where every save fails.
 */
export const dynamic = "force-dynamic";

function fixturesEnabled(): boolean {
  return process.env.NODE_ENV === "development" || process.env.ENABLE_E2E_FIXTURES === "1";
}

export default async function SwimProfilePreviewPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (!fixturesEnabled()) notFound();
  const { state } = await searchParams;
  const told = withSwimFacts(null, { pool: { numerator: 25, denominator: 1, unit: "m" }, strokes: ["freestyle", "backstroke"], equipment: ["kickboard", "pull_buoy"], experience: "regular", comfortableMetres: 400 }, "2026-12-04");
  if (state === "empty") return <SwimProfilePreview profile={null} basis={{}} fail={false} />;
  return <SwimProfilePreview profile={told} basis={{ pool: "Given 4 Dec", strokes: "Given 4 Dec", equipment: "Given 4 Dec", experience: "Given 4 Dec", comfortableMetres: "Given 4 Dec" }} fail={state === "fail"} />;
}
