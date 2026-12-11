import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TimeZoneSetting } from "../TimeZoneSetting";

const zones = ["Asia/Tokyo", "Europe/Helsinki", "UTC"];
const render = (stored: string, list: readonly string[] = zones) => renderToStaticMarkup(<TimeZoneSetting stored={stored} zones={list} save={vi.fn()} />);

describe("the time zone control in Settings", () => {
  it("is a labelled select on the stored zone and a Save button that has nothing to save yet", () => {
    const html = render("Europe/Helsinki");
    expect(html).toContain(">Time zone</h2>");
    expect(html).toMatch(/<select[^>]*aria-labelledby="[^"]+"/);
    expect(html).toContain('<option value="Europe/Helsinki" selected="">Europe/Helsinki</option>');
    expect(html.match(/<option /g)).toHaveLength(3);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""[^>]*>Save<\/button>/);
    expect(html).not.toContain('role="alert"');
  });

  it("offers the stored zone even when the list does not hold it, and names a zone as a person reads it", () => {
    const html = render("America/New_York");
    expect(html).toContain('<option value="America/New_York" selected="">America/New York</option>');
    expect(html.indexOf("America/New_York")).toBeLessThan(html.indexOf("Asia/Tokyo"));
  });
});
