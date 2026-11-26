"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

const REDUCED = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** The reader asked their device for less motion. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(REDUCED).matches, () => false);
}

/** True once the element has been on screen. Does nothing until `active`, so a figure can wait for the note above it to finish appearing. */
export function useInView<T extends Element>(active = true, threshold = 0.2): readonly [React.RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!active || seen || !node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setSeen(true);
        observer.disconnect();
      }
    }, { threshold });
    observer.observe(node);
    return () => observer.disconnect();
  }, [active, seen, threshold]);
  return [ref, seen] as const;
}

/** A number that counts up to `to` once `run` is true, from where it last was. It shows 0 until then, and `to` straight away for a reader who asked for less motion. */
export function useCountUp(to: number, run: boolean, delayMs = 0): number {
  const reduced = useReducedMotion();
  const [value, setValue] = useState<number | null>(null);
  const from = useRef(0);
  useEffect(() => {
    if (!run || reduced) return;
    const start = from.current;
    const began = performance.now() + delayMs;
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.max(0, Math.min(1, (now - began) / 800));
      setValue(Math.round(start + (to - start) * (1 - Math.pow(1 - progress, 3))));
      if (progress < 1) frame = requestAnimationFrame(tick);
      else from.current = to;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to, run, reduced, delayMs]);
  if (reduced) return to;
  return run ? (value ?? 0) : 0;
}
