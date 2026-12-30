import { useEffect, useRef } from "react";

export function useCoachKeyboard() {
  const shell = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const visual = window.visualViewport;
    if (!visual) return;
    const resize = () => {
      const inset = visual.scale === 1 ? window.innerHeight - visual.height - visual.offsetTop : 0;
      shell.current?.style.setProperty("--keyboard", `${Math.max(0, inset)}px`);
    };
    resize();
    visual.addEventListener("resize", resize);
    visual.addEventListener("scroll", resize);
    return () => {
      visual.removeEventListener("resize", resize);
      visual.removeEventListener("scroll", resize);
    };
  }, []);
  return shell;
}
