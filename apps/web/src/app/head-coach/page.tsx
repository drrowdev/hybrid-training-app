import { notFound, redirect } from "next/navigation";
import { ownerIdFromEnv } from "@/lib/coach/owner-session";
import { headSelected } from "@/lib/coach/planner-gate";
import { coachSummary } from "@/lib/coach/coach-server";
import { getAuthUser } from "@/lib/supabase/server";

export const metadata = { title: "Head Coach", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function HeadCoachPage({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  const { data: { user } } = await getAuthUser();
  if (!user) redirect("/login");
  if (user.id !== ownerIdFromEnv(process.env)) notFound();
  if (!await headSelected(user.id)) redirect("/app/coach");
  const coach = await coachSummary(user.id);
  if (!coach?.shared || process.env.HEAD_COACH_ENABLED !== "1") redirect("/app/settings");
  const { view } = await searchParams;
  redirect(view === "training" || view === "results" || view === "chat" ? `/app/coach?view=${view}` : "/app/coach");
}
