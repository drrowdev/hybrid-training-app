"use client";

import type { ReactElement } from "react";
import { SeasonPage } from "@/components/coach/season/SeasonPage";
import { CommandPaletteProvider } from "@/components/cmd-k/CommandPaletteProvider";
import { AppShell } from "@/components/shell/AppShell";
import type { SeasonPageModel } from "@/lib/coach/season-view";
import type { Tell } from "@/lib/coach/tell";

const unavailable = async (): Promise<void> => { throw new Error("Actions are unavailable in this fixture."); };
const indices = { pages: [], movements: [], blocks: [], sessions: [], events: [] };
/** What the coach answers a message with, as it does when it reads it and shows a card. */
const answered = async () => ({ status: 200, body: { kind: "previewed" } });
/** What a form sends is kept for the page that follows, so that what was sent can be looked at: nothing is written, and the change reads as saved. */
const changed = async (tells: Tell[]) => {
  window.sessionStorage.setItem("season-preview-change", JSON.stringify(tells));
  return { status: 200, body: { kind: "applied", proposalId: "preview-change", undoable: true, lines: [], fact: null } };
};
const undone = async () => {
  window.sessionStorage.setItem("season-preview-undo", "1");
  return { status: 200, body: { kind: "undone" } };
};

export function SeasonPreview({ model }: { model: SeasonPageModel }): ReactElement {
  return (
    <CommandPaletteProvider indices={indices}>
      <AppShell signOutAction={unavailable} displayName="Preview" email="preview@example.com" hapticsEnabled={false} coach={{ unread: false }}>
        <SeasonPage model={model} send={answered} sendChange={changed} undoChange={undone} onSent={() => window.location.assign("/dev/coach-preview?state=ready")} />
      </AppShell>
    </CommandPaletteProvider>
  );
}
