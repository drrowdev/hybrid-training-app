export const profileSections = {
  home: "My profile", goals: "Goals", availability: "Schedule", preferences: "Preferences",
  health: "Training details", memory: "Preferences", details: "Training details",
};
export type ProfileSection = keyof typeof profileSections;
export function profileSection(value?: string | null): ProfileSection | undefined {
  return (Object.keys(profileSections) as ProfileSection[]).find(key => key === value);
}

export type EditorProps = { searchParams: Promise<{ profile?: string; view?: string; add?: string; event?: string; coach?: string }> };

export async function editorBack({ searchParams }: EditorProps) {
  const { profile, view } = await searchParams;
  const section = profileSection(profile);
  if (!section || (view !== "training" && view !== "results" && view !== "chat"))
    return { href: "/app/settings", label: "Settings" };
  return { href: `/app/coach?view=${view}&profile=${section}`, label: profileSections[section] };
}
