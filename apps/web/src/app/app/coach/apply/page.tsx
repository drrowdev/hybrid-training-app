import { redirect } from "next/navigation";
import { CoachPlanApply } from "@/components/coach/CoachPlanApply";
import { getAuthUser } from "@/lib/supabase/server";
import { headSelected } from "@/lib/coach/planner-gate";

export default async function CoachPlanPage() {
  const { data: { user } } = await getAuthUser();
  if (!user) redirect("/login");
  if (await headSelected(user.id)) redirect("/head-coach");
  return <CoachPlanApply />;
}
