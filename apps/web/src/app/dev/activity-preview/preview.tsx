"use client";

import { AppShell } from "@/components/shell/AppShell";
import { CommandPaletteProvider } from "@/components/cmd-k/CommandPaletteProvider";
import { ActivityDetail } from "@/components/activity/ActivityDetail";
import type { ActivityDetailView } from "@/lib/today/activity-detail";

function unavailable(): never { throw new Error("Actions are unavailable in this fixture."); }

export function ActivityPreview({ view }: { view: ActivityDetailView }) {
  return <CommandPaletteProvider indices={{ pages: [], movements: [], blocks: [], sessions: [], events: [] }}>
    <AppShell signOutAction={unavailable} displayName="Preview" email="preview@example.com" hapticsEnabled={false}>
      <ActivityDetail view={view} />
    </AppShell>
  </CommandPaletteProvider>;
}
