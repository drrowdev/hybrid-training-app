"use client";

import { AppShell } from "@/components/shell/AppShell";
import { CommandPaletteProvider } from "@/components/cmd-k/CommandPaletteProvider";
import { ActivityDetail } from "@/components/activity/ActivityDetail";
import { SettingCard } from "@/components/settings/SettingCard";
import { TimeZoneSetting } from "@/components/settings/TimeZoneSetting";
import { PageHeader } from "@/components/ui/PageHeader";
import type { ActivityDetailView } from "@/lib/today/activity-detail";

function unavailable(): never { throw new Error("Actions are unavailable in this fixture."); }

const zones = ["Africa/Cairo", "America/Chicago", "America/New_York", "Asia/Tokyo", "Australia/Sydney", "Europe/Berlin", "Europe/Helsinki", "Europe/London", "Pacific/Auckland", "UTC"];

export function ActivityPreview({ view, settings = false }: { view: ActivityDetailView; settings?: boolean }) {
  return <CommandPaletteProvider indices={{ pages: [], movements: [], blocks: [], sessions: [], events: [] }}>
    <AppShell signOutAction={unavailable} displayName="Preview" email="preview@example.com" hapticsEnabled={false}>
      {settings ? <div className="space-y-8">
        <PageHeader back={{ href: "/app/settings", label: "Settings" }} title="Training profile" />
        <div className="settings-profile-grid">
          <SettingCard id="time-zone" eyebrow="Scheduling" title="Time zone" value="UTC" testId="settings-card-time-zone">
            <TimeZoneSetting stored="UTC" zones={zones} save={async () => ({ ok: true })} />
          </SettingCard>
        </div>
      </div> : <ActivityDetail view={view} />}
    </AppShell>
  </CommandPaletteProvider>;
}
