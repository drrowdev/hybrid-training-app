import { redirect } from "next/navigation";
import { createClient, getAuthUser } from "@/lib/supabase/server";
import { signOut } from "@/lib/auth/actions";
import { AppShell } from "@/components/shell/AppShell";
import { PullToRefresh } from "@/components/shell/PullToRefresh";
import { WatchMatch } from "@/components/coach/WatchMatch";
import { TimeZoneFollow } from "@/components/shell/TimeZoneFollow";
import { DEFAULT_TIME_ZONE } from "@/lib/profile/time-zone";
import { saveTimeZone } from "@/lib/profile/time-zone-action";
import { CommandPaletteProvider } from "@/components/cmd-k/CommandPaletteProvider";
import { needsOnboarding } from "@/lib/onboarding/gate";
import { loadPaletteIndices } from "@/lib/cmd-k/indices";
import { readCoachCookies } from "@/lib/coach/coach-cookies";
import { coachSummary } from "@/lib/coach/coach-server";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await getAuthUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { count: tmCount }] = await Promise.all([
    supabase
      .from("profiles")
      .select("display_name, onboarded_at, haptics_enabled, timezone")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("training_maxes")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id),
  ]);

  // First-run gate: brand-new accounts (no completion marker, no TMs)
  // get sent to /onboarding. Skipping leaves `onboarded_at` null so the
  // gate re-fires on the next visit — see lib/onboarding/gate.ts.
  if (
    needsOnboarding({
      hasAnyTm: (tmCount ?? 0) > 0,
      onboardedAt: profile?.onboarded_at ?? null,
    })
  ) {
    redirect("/onboarding");
  }

  // Quick-jump (⌘K) indices — small bundle preloaded server-side so
  // the client filters in-memory without a per-keystroke round trip.
  const paletteIndices = await loadPaletteIndices(supabase, user.id);

  // The Coach tab appears once there is a coach; a dot says its newest note has not been opened.
  const coach = await coachSummary(user.id);
  const seen = coach ? (await readCoachCookies()).seen : null;
  const coachNav = coach ? { unread: coach.latest !== null && coach.latest.id !== seen } : null;

  return (
    <CommandPaletteProvider indices={paletteIndices}>
      <PullToRefresh />
      <TimeZoneFollow stored={(profile?.timezone as string | null) ?? DEFAULT_TIME_ZONE} save={saveTimeZone} />
      {coach ? <WatchMatch /> : null}
      <AppShell
        signOutAction={signOut}
        displayName={profile?.display_name ?? null}
        email={user.email ?? null}
        hapticsEnabled={(profile?.haptics_enabled as boolean | null) ?? true}
        buildSha={process.env.NEXT_PUBLIC_BUILD_SHA ?? "dev"}
        coach={coachNav}
      >
        {children}
      </AppShell>
    </CommandPaletteProvider>
  );
}
