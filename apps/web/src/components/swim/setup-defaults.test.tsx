import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SetupForm } from "./SetupForm";
import { swimSetupDefaults, withSwimFacts } from "@/lib/settings/swim-profile";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }));
vi.mock("@/lib/swim/actions", () => ({ createSwimPlan: vi.fn(), previewSwimPlan: vi.fn() }));

const html = (defaults?: Parameters<typeof SetupForm>[0]["defaults"]) => renderToStaticMarkup(<SetupForm today="2026-12-08" {...(defaults ? { defaults } : {})} />);
const checked = (markup: string, name: string): string[] => [...markup.matchAll(new RegExp(`<input[^>]*type="checkbox"[^>]*name="${name}"[^>]*>`, "g"))].filter((match) => /checked/.test(match[0])).map((match) => /value="([^"]+)"/.exec(match[0])![1]!);

describe("the swimming setup starts from what the athlete has told the app of their swimming", () => {
  const told = withSwimFacts(null, { strokes: ["freestyle", "breaststroke"], equipment: ["fins", "paddles"], experience: "regular", comfortableMetres: 400 }, "2026-12-01");

  it("is the setup's own first choices when nothing was told", () => {
    const plain = html();
    expect(checked(plain, "strokes")).toEqual(["freestyle"]);
    expect(checked(plain, "equipment")).toEqual([]);
    expect(plain).toMatch(/name="comfortableDistance"[^>]*value="50"/);
    expect(html(swimSetupDefaults(null))).toBe(plain);
  });

  it("is what was told: the strokes, the kit, the experience and the distance, one fact at a time", () => {
    const page = html(swimSetupDefaults(told));
    expect(checked(page, "strokes")).toEqual(["freestyle", "breaststroke"]);
    expect(checked(page, "equipment")).toEqual(["fins", "paddles"]);
    expect(page).toMatch(/name="comfortableDistance"[^>]*value="400"/);
    expect(page).toMatch(/<option value="regular" selected/);
    // A kit told as none is none, and not the setup's first choice.
    expect(checked(html(swimSetupDefaults(withSwimFacts(told, { equipment: [] }, "2026-12-02"))), "equipment")).toEqual([]);
    // What was not told keeps the setup's first choice.
    const onlyKit = html(swimSetupDefaults(withSwimFacts(null, { equipment: ["fins"] }, "2026-12-02")));
    expect(checked(onlyKit, "strokes")).toEqual(["freestyle"]);
    expect(checked(onlyKit, "equipment")).toEqual(["fins"]);
  });

  it("starts from the pool they told, by name or as a custom length", () => {
    const pool = (numerator: number, denominator = 1, unit: "m" | "yd" = "m") => withSwimFacts(null, { pool: { numerator, denominator, unit } }, "2026-12-02");
    expect(html(swimSetupDefaults(pool(50)))).toMatch(/<option value="50m" selected/);
    expect(html(swimSetupDefaults(pool(25, 1, "yd")))).toMatch(/<option value="25yd" selected/);
    const custom = html(swimSetupDefaults(pool(100, 3)));
    expect(custom).toMatch(/<option value="custom" selected/);
    expect(custom).toMatch(/name="poolLength"[^>]*value="100\/3"/);
  });
});
