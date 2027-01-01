import { useEffect, useRef } from "react";

export function useCoachKeyboard() {
  const shell = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const visual = window.visualViewport;
    if (!visual) return;
    const resize = () => {
      const inset = visual.scale === 1 ? window.innerHeight - visual.height - visual.offsetTop : 0;
      shell.current?.style.setProperty("--keyboard", `${Math.max(0, inset)}px`);
      shell.current?.style.setProperty("--visual-top", `${visual.offsetTop}px`);
      // Browser bars shrink the visual viewport a little; only a keyboard takes this much.
      shell.current?.toggleAttribute("data-keyboard", visual.scale === 1 && window.innerHeight - visual.height > 120);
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
