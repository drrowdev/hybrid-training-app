import { redirect } from "next/navigation";
import { CoachPlanApply } from "@/components/coach/CoachPlanApply";
import { getAuthUser } from "@/lib/supabase/server";

export default async function CoachPlanPage() {
  const { data: { user } } = await getAuthUser();
  if (!user) redirect("/login");
  return <CoachPlanApply />;
}
