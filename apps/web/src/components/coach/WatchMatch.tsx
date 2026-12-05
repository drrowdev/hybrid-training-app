"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { askWhenOpened } from "@/lib/coach/watch-match-client";

/** Asks, when the app is opened or returned to, whether the watch has recorded a planned session, and shows the plan again if it was marked done. It shows nothing itself. */
export function WatchMatch() {
  const router = useRouter();
  useEffect(() => askWhenOpened({
    storage: window.sessionStorage,
    now: Date.now,
    page: document,
    post: async () => {
      const response = await fetch("/api/coach/match", { method: "POST" });
      return response.ok ? response.json() : null;
    },
    show: () => router.refresh(),
  }), [router]);
  return null;
}
