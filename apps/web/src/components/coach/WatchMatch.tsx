"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { dueToAsk, linkedIn } from "@/lib/coach/watch-match-client";

/** Asks, when the app is opened, whether the watch has recorded a planned session, and shows the plan again if it was marked done. It shows nothing itself. */
export function WatchMatch() {
  const router = useRouter();
  useEffect(() => {
    if (!dueToAsk(window.sessionStorage, Date.now())) return;
    let live = true;
    fetch("/api/coach/match", { method: "POST" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: unknown) => { if (live && linkedIn(body) > 0) router.refresh(); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [router]);
  return null;
}
