"use server";

import { revalidatePath } from "next/cache";
import { createClient, getAuthUser } from "@/lib/supabase/server";
import { isTimeZone } from "./time-zone";

export type TimeZoneResult = { ok: true } | { ok: false; error: string };

/** Keeps the athlete's time zone on their own profile, with their own client. Only a zone name the platform knows is kept. */
export async function saveTimeZone(zone: string): Promise<TimeZoneResult> {
  if (!isTimeZone(zone)) return { ok: false, error: "Choose a time zone from the list." };
  const { data: { user } } = await getAuthUser();
  if (!user) return { ok: false, error: "Sign in again." };
  const own = await createClient();
  const { data, error } = await own.from("profiles").update({ timezone: zone, updated_at: new Date().toISOString() }).eq("id", user.id).select("id");
  if (error || !data || data.length === 0) return { ok: false, error: "Couldn't save. Try again." };
  // Every page that shows a day or a time reads the zone.
  revalidatePath("/app", "layout");
  return { ok: true };
}
