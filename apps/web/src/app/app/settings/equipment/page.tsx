/**
 * /app/settings/equipment — rich equipment-inventory editor (bars,
 * plates, dumbbells, kettlebells, machines, cardio, accessories).
 *
 * Reads `profiles.equipment` (jsonb, added in migration 0040) when
 * present and falls back to the legacy `barbell_kg` / `trap_bar_kg`
 * / `plate_inventory_kg` columns via `resolveEquipment` — see
 * `@/lib/settings/equipment-presets`. All weights stored canonically
 * in kg; lb display flips at the render boundary.
 */
import { redirect } from "next/navigation";
import { createClient, getAuthUser } from "@/lib/supabase/server";
import { EquipmentEditor } from "@/components/settings/EquipmentEditor";
import { resolveEquipment } from "@/lib/settings/equipment-presets";
import { PageHeader } from "@/components/ui/PageHeader";
import { editorBack, type EditorProps } from "@/lib/coach/profile-navigation";

export const dynamic = "force-dynamic";

export default async function EquipmentSettingsPage(props: EditorProps = {}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await getAuthUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("units, barbell_kg, trap_bar_kg, plate_inventory_kg, equipment")
    .eq("id", user.id)
    .maybeSingle();

  const units = (profile?.units === "imperial" ? "imperial" : "metric") as
    | "metric"
    | "imperial";
  const equipment = resolveEquipment(profile ?? null);

  return (
    <main
      style={{
        display: "grid",
        gap: 16,
        maxWidth: 720,
        margin: "0 auto",
        padding: "24px 16px",
      }}
    >
      <PageHeader
        back={await editorBack(props)}
        title="Equipment"
      />

      <EquipmentEditor initial={equipment} units={units} />
    </main>
  );
}
