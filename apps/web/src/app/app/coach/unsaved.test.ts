import { afterEach, describe, expect, it, vi } from "vitest";
import { mayDiscard, trackEdits } from "./unsaved";

function editor() {
  const name = { name: "name", type: "text", value: "Race", getAttribute: () => null };
  const sport = { name: "sport", type: "select-one", value: "run", getAttribute: () => null };
  const day = { pressed: "true", name: "", type: "button", value: "", getAttribute: () => day.pressed };
  const form = { querySelectorAll: () => [name, sport, day] } as unknown as HTMLFormElement;
  const root = { querySelectorAll: () => [form] } as unknown as Element;
  trackEdits(form);
  return { name, sport, day, form, root };
}

describe("unsaved Coach profile edits", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks only while a form differs from how it opened", () => {
    const ask = vi.fn(() => false);
    vi.stubGlobal("confirm", ask);
    const { name, day, form, root } = editor();
    expect(mayDiscard(root)).toBe(true);

    name.value = "Race day";
    trackEdits(form);
    expect(mayDiscard(root)).toBe(false);
    name.value = "Race";
    day.pressed = "false";
    expect(mayDiscard(root)).toBe(false);
    day.pressed = "true";
    expect(mayDiscard(root)).toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("can leave the field that chose the way out aside", () => {
    const ask = vi.fn(() => true);
    vi.stubGlobal("confirm", ask);
    const { name, sport, root } = editor();
    sport.value = "strength";
    expect(mayDiscard(root, "sport")).toBe(true);
    expect(ask).not.toHaveBeenCalled();
    name.value = "Deadlift";
    expect(mayDiscard(root, "sport")).toBe(true);
    expect(ask).toHaveBeenCalledWith("Discard your changes?");
  });
});
