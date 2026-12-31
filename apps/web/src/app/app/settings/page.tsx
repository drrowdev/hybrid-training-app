import { redirect } from "next/navigation";
import { createClient, getAuthUser } from "@/lib/supabase/server";
import { SettingsHubCard } from "@/components/settings/SettingsHubCard";
import {
  PRESET_LABEL,
  resolveEquipment,
} from "@/lib/settings/equipment-presets";
import { todayYmd } from "@/lib/dates";
import { formatRelativeEventDate } from "@/lib/events/format";
import { QuickSearchRow } from "@/components/profile/QuickSearchRow";
import { PageHeader } from "@/components/ui/PageHeader";
import { SettingsIcon } from "@/components/settings/SettingsIcons";
import { swimImportStorageAvailable } from "@/lib/swim/import-storage";
import { CoachSettings } from "@/components/coach/CoachSettings";
import { editorBack, type EditorProps } from "@/lib/coach/profile-navigation";
import { monthlyCapUsd } from "@/lib/coach/app-config";
import { coachSummary } from "@/lib/coach/coach-server";
import { selectedJournal } from "@/lib/coach/planner-gate";
import { plannerOf } from "@/lib/coach/head-coach-journal";
import { headCoachConfig } from "@/lib/coach/head-coach-live";
import { ownerIdFromEnv } from "@/lib/coach/owner-session";
import { coachStore } from "@/lib/coach/coach-store";
import { poolWords } from "@/lib/settings/swim-profile";
import { readSwimProfile, type ProfileClient } from "@/lib/settings/swim-profile-store";

export default async function SettingsPage(props: EditorProps) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await getAuthUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select(
      "equipment, barbell_kg, trap_bar_kg, plate_inventory_kg, timezone",
    )
    .eq("id", user.id)
    .maybeSingle();

  const equipment = resolveEquipment(profile ?? null);
  const isBodyweightOnly = equipment.preset === "bodyweight_only";
  // Whether the database has a place for what they hold true of their swimming is its own question: this repo deploys app-first, database-second.
  const swimFacts = await readSwimProfile(supabase as unknown as ProfileClient, user.id);

  // BW progression card follows the active equipment preset only.
  // Latent bw_progress rows from a past BW phase stay in the DB, but
  // the card hides when the user is back on loaded kit — they're
  // currently training the loaded path, not the skill tree.

  const today = todayYmd(profile?.timezone ?? "UTC");

  // Latest bodyweight log — drives the Bodyweight hub card badge.
  const { data: latestWeight } = await supabase
    .from("wellness")
    .select("date, bodyweight_kg")
    .not("bodyweight_kg", "is", null)
    .order("date", { ascending: false })
    .limit(1)
    .maybeSingle();
  const bwBadge = latestWeight?.bodyweight_kg
    ? `${Number(latestWeight.bodyweight_kg).toFixed(1)} kg · ${formatRelativeEventDate(latestWeight.date, today)}`
    : "Not logged yet";

  const [
    { count: activeLim },
    { count: upcomingEvents },
    { count: tmCount },
    importsAvailable,
  ] = await Promise.all([
    supabase
      .from("limitations")
      .select("id", { count: "exact", head: true })
      .is("resolved_at", null),
    supabase
      .from("priority_events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .gte("event_date", today),
    supabase
      .from("training_maxes")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id),
    swimImportStorageAvailable(supabase),
  ]);

  const activeLimCount = activeLim ?? 0;
  const upcomingEventsCount = upcomingEvents ?? 0;
  const trainingMaxesSet = tmCount ?? 0;

  // Counted with its own query so an unknown relation can't take the whole hub
  // down: this repo deploys app-first, database-second, so `rehab_protocols`
  // may not exist yet. A failure means "not migrated", which reads as none.
  const { count: rehabCount } = await supabase
    .from("rehab_protocols")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id);
  const rehabProtocolCount = rehabCount ?? 0;

  // The coach's switch, where there is a coach.
  const coach = await coachSummary(user.id);
  const owner = coach && user.id === ownerIdFromEnv(process.env);
  const journal = owner ? await selectedJournal(user.id) : null;
  const planner = plannerOf(journal);
  const canChoose = owner && (planner === "head" || (process.env.HEAD_COACH_ENABLED === "1" && !!headCoachConfig(process.env)));
  const coachSpentUsd = coach ? await coachStore(supabase, user.id).spentInMonth(today).catch(() => null) : null;
  const back = await editorBack(props);
  const recovery = (await props.searchParams).coach === "sharing";
  const standalone = recovery || back.href !== "/app/settings";
  const settings = coach && <CoachSettings standalone={standalone} shared={coach.shared} spentUsd={coachSpentUsd} capUsd={monthlyCapUsd(process.env)}
    choice={canChoose ? { planner, selection: journal?.definition.selection ?? null } : null} />;
  if (settings && standalone) return <div className="space-y-6" style={{ maxWidth: 680 }}>
    <PageHeader title="Coach settings" back={!coach.shared && planner === "head" ? { href: "/app/settings", label: "Settings" }
      : recovery || planner !== "head" ? { href: "/app/coach", label: "Coach" } : back} />
    {settings}
  </div>;

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" />

      {/* Mobile-only: Quick search. Hidden on desktop where the top-bar
          already surfaces it. The MORE tab routes here, so mobile users
          need parity with the desktop search. */}
      <div className="cp-mobile-only" data-testid="settings-mobile-search">
        <QuickSearchRow />
      </div>

      {settings}

      <div className="settings-hub-grid">
        {(importsAvailable || process.env.SWIM_IMPORT_ENABLED === "true") && (
          <SettingsHubCard href="/app/settings/swimming" icon={<SettingsIcon name="preferences" />}
            title="Swimming imports" description="Connect your local dashboard." testId="settings-hub-swimming" />
        )}
        <SettingsHubCard
          href="/app/settings/profile"
          icon={<SettingsIcon name="profile" />}
          title="Training profile"
          description="Experience, strength standards, units."
          testId="settings-hub-profile"
        />
        <SettingsHubCard
          href="/app/settings/bodyweight"
          icon={<SettingsIcon name="bodyweight" />}
          title="Bodyweight"
          description="Log weight and review history."
          badge={bwBadge}
          testId="settings-hub-bodyweight"
        />
        <SettingsHubCard
          href="/app/settings/equipment"
          icon={<SettingsIcon name="equipment" />}
          title="Equipment"
          description="Bars, plates, accessories."
          badge={PRESET_LABEL[equipment.preset]}
          testId="settings-hub-equipment"
        />
        {swimFacts.available && (
          <SettingsHubCard
            href="/app/settings/swim"
            icon={<SettingsIcon name="preferences" />}
            title="Swimming"
            description="Pool, strokes, kit."
            badge={poolWords(swimFacts.profile?.pool)}
            testId="settings-hub-swim"
          />
        )}
        <SettingsHubCard
          href="/app/settings/training-maxes"
          icon={<SettingsIcon name="training-maxes" />}
          title="1-rep maxes"
          description="Your 1RM per main lift."
          badge={`${trainingMaxesSet} lift${trainingMaxesSet === 1 ? "" : "s"} set`}
          testId="settings-hub-training-maxes"
        />
        {isBodyweightOnly && (
          <SettingsHubCard
            href="/app/settings/bodyweight-progression"
            icon={<SettingsIcon name="bw-progression" />}
            title="Bodyweight progression"
            description="Movement levels and progress."
            testId="settings-hub-bw-progression"
          />
        )}
        <SettingsHubCard
          href="/app/recovery/injuries"
          icon={<SettingsIcon name="limitations" />}
          title="Limitations"
          description="Active limitations + history."
          badge={`${activeLimCount} active`}
          testId="settings-hub-injuries"
        />
        <SettingsHubCard
          href="/app/settings/rehab-protocols"
          icon={<SettingsIcon name="rehab-protocols" />}
          title="Rehab protocols"
          description="Saved rehab routines."
          badge={`${rehabProtocolCount} saved`}
          testId="settings-hub-rehab-protocols"
        />
        <SettingsHubCard
          href="/app/settings/events"
          icon={<SettingsIcon name="events" />}
          title="Events"
          description="Races, comps, taper plans."
          badge={`${upcomingEventsCount} upcoming`}
          testId="settings-hub-events"
        />
        <SettingsHubCard
          href="/app/settings/training"
          icon={<SettingsIcon name="preferences" />}
          title="Training preferences"
          description="Warmups, cardio source and modalities."
          testId="settings-hub-training"
        />
        <SettingsHubCard
          href="/app/settings/hr-zones"
          icon={<SettingsIcon name="hr-zones" />}
          title="Heart-rate zones"
          description="Z1–Z5 thresholds for cardio intensity."
          testId="settings-hub-hr-zones"
        />
      </div>
    </div>
  );
}
