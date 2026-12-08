"use client";

import type { ReactElement } from "react";
import { SeasonPage } from "@/components/coach/season/SeasonPage";
import { CommandPaletteProvider } from "@/components/cmd-k/CommandPaletteProvider";
import { AppShell } from "@/components/shell/AppShell";
import type { SeasonPageModel } from "@/lib/coach/season-view";

const unavailable = async (): Promise<void> => { throw new Error("Actions are unavailable in this fixture."); };
const indices = { pages: [], movements: [], blocks: [], sessions: [], events: [] };
/** What the coach answers a message with, as it does when it reads it and shows a card. */
const answered = async () => ({ status: 200, body: { kind: "previewed" } });

export function SeasonPreview({ model }: { model: SeasonPageModel }): ReactElement {
  return (
    <CommandPaletteProvider indices={indices}>
      <AppShell signOutAction={unavailable} displayName="Preview" email="preview@example.com" hapticsEnabled={false} coach={{ unread: false }}>
        <SeasonPage model={model} send={answered} onSent={() => window.location.assign("/dev/coach-preview?state=ready")} />
      </AppShell>
    </CommandPaletteProvider>
  );
}
