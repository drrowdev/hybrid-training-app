import { notFound } from "next/navigation";
import { activityDetailOf } from "@/lib/today/activity-detail";
import { previewProfile, previewRows, type PreviewSport } from "./fixtures";
import { ActivityPreview } from "./preview";

export const dynamic = "force-dynamic";

export default async function ActivityPreviewPage({ searchParams }: { searchParams: Promise<{ sport?: string; view?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const params = await searchParams;
  const sport: PreviewSport = params.sport === "ride" || params.sport === "swim" || params.sport === "strength" ? params.sport : "run";
  const view = activityDetailOf(previewRows[sport], previewProfile);
  if (!view) notFound();
  return <ActivityPreview view={view} settings={params.view === "settings"} />;
}
