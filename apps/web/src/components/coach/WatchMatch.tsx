"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { askWhenOpened } from "@/lib/coach/watch-match-client";

/** Asks, when the app is opened or returned to, whether the watch has recorded a planned session, and shows the page again if it was marked done or the sync with Garmin ran. It shows nothing itself. */
export function WatchMatch() {
  const router = useRouter();
  useEffect(() => askWhenOpened({
    storage: window.sessionStorage,
    now: Date.now,
    page: document,
    post: async () => {
      const response = await fetch("/api/coach/match", { method: "POST" });
      // A 503 still says whether Garmin was asked; any other answer that is not a success says nothing.
      return response.ok || response.status === 503 ? response.json().catch(() => null) : null;
    },
    show: () => router.refresh(),
  }), [router]);
  return null;
}
