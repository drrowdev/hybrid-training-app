import { notFound } from "next/navigation";
import { TodayPreview } from "./preview";
import { WorkoutHistoryPreview } from "./workout-history-preview";

export const dynamic = "force-dynamic";

/** On under `next dev` and where `ENABLE_E2E_FIXTURES=1`, as the coach preview is (the e2e job serves a production bundle with it set); a 404 on deploys. */
function fixturesEnabled(): boolean {
  return process.env.NODE_ENV === "development" || process.env.ENABLE_E2E_FIXTURES === "1";
}

export default async function TodayPreviewPage({ searchParams }: {
  searchParams: Promise<{ view?: string; history?: string; garmin?: string; week?: string }>;
}) {
  if (!fixturesEnabled()) notFound();
  const params = await searchParams;
  if (params.history) return <WorkoutHistoryPreview before={params.history === "before"} />;
  return <TodayPreview month={params.view === "month"} plan={params.view === "week"} garmin={params.garmin === "ok" || params.garmin === "warn" ? params.garmin : null} week={params.week === "full"} />;
}
