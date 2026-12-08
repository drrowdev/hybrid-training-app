"use server";

/**
 * Swimming-settings server action: what the athlete holds true of their swimming, changed one fact at a time from Settings. The same facts are changed by telling the coach and are read by the swimming setup.
 * RLS contract as for the equipment: the `profiles` self policy gates the update to `id = auth.uid()`.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { todayYmd } from "@/lib/dates";
import { createClient, getAuthUser } from "@/lib/supabase/server";
import type { ProfileClient } from "./swim-profile-store";
import { performUpdateSwimProfile } from "./swim-profile-update";

export async function updateSwimProfile(payload: unknown): Promise<void> {
  const supabase = await createClient();
  const { data: { user } } = await getAuthUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("timezone").eq("id", user.id).maybeSingle();
  await performUpdateSwimProfile(payload, { supabase: supabase as unknown as ProfileClient, userId: user.id, today: todayYmd(profile?.timezone ?? "UTC") });
  revalidatePath("/app/settings/swim");
  revalidatePath("/app/settings");
  revalidatePath("/app/swim/setup");
}
