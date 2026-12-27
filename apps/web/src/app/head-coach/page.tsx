import { notFound, redirect } from "next/navigation";
import { ownerIdFromEnv } from "@/lib/coach/owner-session";
import { getAuthUser } from "@/lib/supabase/server";
import { LiveCoach } from "./live-coach";

export const metadata = { title: "Head Coach", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function HeadCoachPage() {
  if (process.env.HEAD_COACH_ENABLED !== "1") notFound();
  const { data: { user } } = await getAuthUser();
  if (!user) redirect("/login");
  if (user.id !== ownerIdFromEnv(process.env)) notFound();
  return <LiveCoach />;
}
