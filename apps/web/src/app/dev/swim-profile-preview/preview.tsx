"use client";

import { useState, type ReactElement } from "react";
import { SwimProfileEditor } from "@/components/settings/SwimProfileEditor";
import { CommandPaletteProvider } from "@/components/cmd-k/CommandPaletteProvider";
import { AppShell } from "@/components/shell/AppShell";
import { PageHeader } from "@/components/ui/PageHeader";
import type { SwimProfile } from "@/lib/settings/swim-profile";

const unavailable = async (): Promise<void> => { throw new Error("Actions are unavailable in this fixture."); };
const indices = { pages: [], movements: [], blocks: [], sessions: [], events: [] };

/** Keeps what is changed in the page and writes nothing; `fail` makes every save fail, as a database without the column does. */
export function SwimProfilePreview({ profile, basis, fail }: { profile: SwimProfile | null; basis: Parameters<typeof SwimProfileEditor>[0]["basis"]; fail: boolean }): ReactElement {
  const [saved, setSaved] = useState<unknown[]>([]);
  return (
    <CommandPaletteProvider indices={indices}>
      <AppShell signOutAction={unavailable} displayName="Preview" email="preview@example.com" hapticsEnabled={false} coach={{ unread: false }}>
        <main style={{ display: "grid", gap: 16, maxWidth: 720, margin: "0 auto", padding: "24px 16px" }}>
          <PageHeader back={{ href: "/app/settings", label: "Settings" }} title="Swimming" />
          <SwimProfileEditor
            profile={profile} basis={basis}
            save={async (payload) => {
              if (fail) throw new Error("Swimming details can't be saved yet.");
              const all = [...saved, payload];
              setSaved(all);
              window.sessionStorage.setItem("swim-profile-preview-saved", JSON.stringify(all));
            }}
          />
        </main>
      </AppShell>
    </CommandPaletteProvider>
  );
}
