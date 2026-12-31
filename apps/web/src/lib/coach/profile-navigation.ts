export const profileSections = {
  home: "My profile", goals: "Goals", availability: "Availability", preferences: "Training preferences",
  health: "Health & limitations", memory: "What Coach remembers", details: "Training details",
};
export type ProfileSection = keyof typeof profileSections;
export function profileSection(value?: string | null): ProfileSection | undefined {
  return (Object.keys(profileSections) as ProfileSection[]).find(key => key === value);
}

export type EditorProps = { searchParams?: Promise<{ profile?: string; view?: string }> };

export async function editorBack({ searchParams }: EditorProps) {
  const query = await searchParams;
  const section = profileSection(query?.profile);
  const view = query?.view;
  if (!section || (view !== "training" && view !== "results" && view !== "chat"))
    return { href: "/app/settings", label: "Settings" };
  return { href: `/app/coach?view=${view}&profile=${section}`, label: profileSections[section] };
}
