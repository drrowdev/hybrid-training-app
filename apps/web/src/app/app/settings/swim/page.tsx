/**
 * /app/settings/swim — what the athlete holds true of their swimming: the pool, the strokes they know, the kit they have, their experience and how far they swim without stopping.
 * Kept on the profile (`profiles.swim_profile`, migration 0177) so that the swimming setup and the coach read it and neither asks for it again. A plan keeps what it was set up with.
 */
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui/PageHeader";
import { editorBack, type EditorProps } from "@/lib/coach/profile-navigation";
import { SwimProfileEditor } from "@/components/settings/SwimProfileEditor";
import { coachLabels } from "@/lib/coach/labels";
import { createClient, getAuthUser } from "@/lib/supabase/server";
import { readSwimProfile, type ProfileClient } from "@/lib/settings/swim-profile-store";
import { updateSwimProfile } from "@/lib/settings/swim-profile-actions";

export const dynamic = "force-dynamic";

export default async function SwimSettingsPage(props: EditorProps = {}) {
  const supabase = await createClient();
  const { data: { user } } = await getAuthUser();
  if (!user) redirect("/login");
  const [{ data: profile }, swim] = await Promise.all([
    supabase.from("profiles").select("timezone, time_format, date_format").eq("id", user.id).maybeSingle(),
    readSwimProfile(supabase as unknown as ProfileClient, user.id),
  ]);
  const day = coachLabels(profile ?? null).day;
  const given = (on: string | undefined) => (on ? `Given ${day(on)}` : undefined);
  return (
    <main style={{ display: "grid", gap: 16, maxWidth: 720, margin: "0 auto", padding: "24px 16px" }}>
      <PageHeader back={await editorBack(props)} title="Swimming" />
      {swim.available
        ? <SwimProfileEditor
          profile={swim.profile}
          basis={{
            pool: given(swim.profile?.pool?.on), strokes: given(swim.profile?.strokes?.on), equipment: given(swim.profile?.equipment?.on),
            experience: given(swim.profile?.experience?.on), comfortableMetres: given(swim.profile?.comfortableMetres?.on),
          }}
          save={updateSwimProfile}
        />
        : <p role="status" style={{ color: "var(--cp-text-muted)" }}>Swimming details can&apos;t be saved yet.</p>}
    </main>
  );
}
