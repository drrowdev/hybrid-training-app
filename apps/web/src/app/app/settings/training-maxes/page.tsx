import { createClient, getAuthUser } from "@/lib/supabase/server";
import { isSystemLoadMovementSlug } from "@hta/domain";
import {
  upsertTrainingMax,
  deleteTrainingMax,
  lockTrainingMaxAsEntered,
} from "@/lib/training-maxes/actions";
import { getTmSourceSet, getTrainingMaxContext, type TmSourceSet } from "@/lib/training-maxes/queries";
import {
  ARCHETYPES,
  STRENGTH_ROLE_LABELS,
  STRENGTH_ROLE_CANDIDATES,
  type StrengthRole,
} from "@/lib/planner/archetypes";
import { getActiveBlocks } from "@/lib/planner/queries";
import {
  hasLoadableMainLift,
  resolveEquipment,
} from "@/lib/settings/equipment-presets";
import { TmSection, type PickerGroup, type RoleGroupInput } from "@/components/training-maxes/TmSection";
import { PageHeader } from "@/components/ui/PageHeader";
import { editorBack, type EditorProps } from "@/lib/coach/profile-navigation";
import Link from "next/link";
import { ScheduledMaxProgressionToggle } from "@/components/settings/ScheduledMaxProgressionToggle";
import { setScheduledMaxProgression } from "@/lib/training-maxes/progression-actions";
export default async function TrainingMaxesPage(props: EditorProps = {}) {
  const supabase = await createClient();
  const ctx = await getTrainingMaxContext();
  const existingMovementIds = new Set(ctx.rows.map((r) => r.movementId));

  const {
    data: { user },
  } = await getAuthUser();
  const { data: profile } = user
    ? await supabase
        .from("profiles")
        .select("equipment, barbell_kg, trap_bar_kg, plate_inventory_kg, units, bodyweight_kg, intake")
        .eq("id", user.id)
        .maybeSingle()
    : { data: null };
  const equipment = resolveEquipment(profile);
  const bodyweightOnly = !hasLoadableMainLift(equipment);
  const bodyweightRaw = (profile as { bodyweight_kg?: string | number | null } | null)
    ?.bodyweight_kg;
  const bodyweightNum = bodyweightRaw == null ? NaN : Number(bodyweightRaw);
  const bodyweightKg =
    Number.isFinite(bodyweightNum) && bodyweightNum > 0 ? bodyweightNum : null;
  const units: "metric" | "imperial" =
    profile?.units === "imperial" ? "imperial" : "metric";

  const blocks = await getActiveBlocks();
  const archetypes = blocks.flatMap((block) => {
    const archetype = ARCHETYPES[block.archetype as keyof typeof ARCHETYPES];
    return archetype ? [archetype] : [];
  });
  const requiredRoles: StrengthRole[] = archetypes.length
    ? Array.from(
        new Set(
          archetypes.flatMap((archetype) => archetype.days)
            .filter((d) => d.kind === "strength")
            .map((d) => (d as { role: StrengthRole }).role),
        ),
      )
    : (["squat", "horizontal_press", "deadlift", "vertical_press"] as StrengthRole[]);

  const allCandidateSlugs = Array.from(
    new Set(requiredRoles.flatMap((r) => STRENGTH_ROLE_CANDIDATES[r] ?? [])),
  );
  const { data: candidateMovements } = await supabase
    .from("movements")
    .select("id, slug, display_name, pattern")
    .in("slug", allCandidateSlugs)
    .is("user_id", null);
  const candidateBySlug = new Map((candidateMovements ?? []).map((m) => [m.slug, m]));

  const requiredGroups: RoleGroupInput[] =
    requiredRoles.map((role) => {
      const candidates = STRENGTH_ROLE_CANDIDATES[role]
        .map((slug) => candidateBySlug.get(slug))
        .filter((m): m is { id: string; slug: string; display_name: string; pattern: string } => !!m)
        .map((m) => ({ id: m.id, slug: m.slug, display_name: m.display_name }));
      return {
        role,
        label: STRENGTH_ROLE_LABELS[role],
        candidates,
        rows: ctx.rows.filter((r) => STRENGTH_ROLE_CANDIDATES[role].includes(r.movementSlug)),
      };
    });

  const requiredSlugSet = new Set(requiredGroups.flatMap((g) => g.candidates.map((c) => c.slug)));
  const otherRows = ctx.rows.filter((r) => !requiredSlugSet.has(r.movementSlug));
  const otherRowSourceSets: Record<string, TmSourceSet | null> = {};
  await Promise.all(
    otherRows.map(async (r) => {
      otherRowSourceSets[r.id] = await getTmSourceSet(r);
    }),
  );

  const { data: compounds } = await supabase
    .from("movements")
    .select("id, slug, display_name, pattern")
    .eq("is_compound", true)
    .is("user_id", null)
    .order("pattern")
    .order("display_name")
    .limit(120);

  const patternLabels: Record<string, string> = {
    squat: "Squat patterns",
    hinge: "Hinge / deadlift patterns",
    press: "Press patterns",
    pull: "Pull patterns",
    carry: "Carries",
    olympic: "Olympic lifts",
  };

  const grouped = new Map<string, { id: string; display_name: string; systemLoad?: boolean }[]>();
  for (const m of compounds ?? []) {
    if (existingMovementIds.has(m.id)) continue;
    const arr = grouped.get(m.pattern) ?? [];
    arr.push({
      id: m.id,
      display_name: m.display_name,
      ...(isSystemLoadMovementSlug((m as { slug?: string }).slug)
        ? { systemLoad: true }
        : {}),
    });
    grouped.set(m.pattern, arr);
  }
  const pickerGroups: PickerGroup[] = Array.from(grouped.entries()).map(([pattern, items]) => ({
    label: patternLabels[pattern] ?? pattern,
    items,
  }));

  return (
    // `minmax(0, 1fr)` — an auto track takes its floor from the widest child's
    // min-content width, and the lift rows (role label + variant `<select>` +
    // input) exceed a phone viewport. That stretched the whole page, not just
    // the card: the intro copy ran off-screen and the inputs sat past the
    // right edge. Capping the track keeps every child inside the viewport.
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 20 }}>
      <PageHeader
        back={await editorBack(props)}
        title="1-rep maxes"
      />
      {bodyweightOnly ? (
        <p
          data-testid="training-maxes-bodyweight-note"
          style={{ margin: 0, color: "var(--cp-text-muted)", fontSize: 14, lineHeight: 1.55 }}
        >
          Add a barbell or dumbbells in{" "}
          <Link href="/app/settings/equipment" style={{ color: "var(--cp-accent)" }}>
            Settings → Equipment
          </Link>{" "}
          to set loaded lift maxes.
        </p>
      ) : null}

      {units === "metric" && <ScheduledMaxProgressionToggle
        initial={profile?.intake?.suggestScheduled1RmIncreases !== false}
        action={setScheduledMaxProgression} />}
      <TmSection
        units={units}
        requiredGroups={requiredGroups}
        otherRows={otherRows}
        otherRowSourceSets={otherRowSourceSets}
        pickerGroups={pickerGroups}
        bodyweightKg={bodyweightKg}
        upsertAction={upsertTrainingMax}
        deleteAction={deleteTrainingMax}
        lockAction={lockTrainingMaxAsEntered}
      />
    </div>
  );
}
