import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { activityDetailOf, type DetailProfile } from "@/lib/today/activity-detail";
import { previewProfile, previewRows, type PreviewSport } from "@/app/dev/activity-preview/fixtures";
import { ActivityDetail } from "./ActivityDetail";

const render = (sport: PreviewSport, profile: DetailProfile = previewProfile) => renderToStaticMarkup(<ActivityDetail view={activityDetailOf(previewRows[sport], profile)!} />);

describe("a watch workout's details", () => {
  const run = render("run");

  it("has a back link to Today, the name as the heading and the start as a time", () => {
    const back = run.match(/<a [^>]*data-testid="back-link"[^>]*>/)![0];
    expect(back).toContain('href="/app"');
    expect(run).toContain("Today</a>");
    expect(run).toMatch(/<h1[^>]*>Run<\/h1>/);
    expect(run).toContain('<time dateTime="2026-12-11T14:05:00Z">Fri 11 Dec · 16:05</time>');
  });

  it("lists its figures as terms and values", () => {
    expect(run).toContain("<dt>Distance</dt><dd>8.42 km</dd>");
    expect(run).toContain("<dt>Pace</dt><dd>5:58 /km</dd>");
    expect(run).toContain("<dt>Effort</dt><dd>6</dd>");
  });

  it("gives each heart-rate zone as text, with a bar a screen reader skips and a segment for each zone with time", () => {
    const zones = run.split('data-testid="activity-zones"')[1]!.split("</section>")[0]!;
    for (const [label, minutes] of [["Zone 1", "2 min"], ["Zone 2", "13 min"], ["Zone 3", "25 min"], ["Zone 4", "9 min"], ["Zone 5", "2 min"]]) expect(zones).toContain(`<span>${label}</span><b>${minutes}</b>`);
    const bar = zones.match(/<div class="[^"]*" aria-hidden="true">(.*?)<\/div>/)![1]!;
    expect(bar.match(/<span /g)).toHaveLength(5);
    expect(bar).toContain("flex-grow:1480");
    const swim = render("swim").split('data-testid="activity-zones"')[1]!.split("</section>")[0]!;
    expect(swim.match(/<div class="[^"]*" aria-hidden="true">(.*?)<\/div>/)![1]!.match(/<span /g)).toHaveLength(4);
    expect(swim).toContain("<span>Zone 5</span><b>0 min</b>");
  });

  it("lists the best efforts and tabulates the laps with their column heads", () => {
    expect(run).toContain("<dt>Fastest 1 km</dt><dd>5:26</dd>");
    const laps = run.split('data-testid="activity-laps"')[1]!;
    expect(laps.match(/<th /g)).toHaveLength(6);
    expect(laps.match(/<tr>/g)).toHaveLength(10);
    expect(laps).toContain('<th scope="col">Heart rate</th>');
    expect(laps).toContain("<td>6:00 /km</td>");
  });

  it("shows only what the watch holds: a ride has power and no laps, a strength workout has sets and no sections beside its figures", () => {
    const ride = render("ride");
    expect(ride).toContain("<dt>Best 20 min power</dt><dd>209 W</dd>");
    expect(ride).toContain("<dt>Speed</dt><dd>25.4 km/h</dd>");
    expect(ride).not.toContain("activity-laps");
    expect(ride).not.toContain("activity-bests");
    const strength = render("strength");
    expect(strength).toContain("<dt>Sets</dt><dd>20</dd>");
    expect(strength).not.toContain("activity-laps");
    expect(strength).not.toContain("activity-bests");
    expect(strength).not.toContain("<dt>Distance</dt>");
  });

  it("shows nothing for a workout the watch stored no figures of, and never a placeholder or raw data", () => {
    const bare = renderToStaticMarkup(<ActivityDetail view={activityDetailOf({ garmin_activity_id: 5, started_at: "2026-12-11T14:05:00Z", sport: "yoga", duration_s: null, distance_m: null, summary: {} }, previewProfile)!} />);
    expect(bare).toMatch(/<h1[^>]*>Yoga<\/h1>/);
    for (const section of ["activity-figures", "activity-zones", "activity-bests", "activity-laps"]) expect(bare).not.toContain(section);
    for (const text of [run, render("ride"), render("swim"), render("strength"), bare]) {
      expect(text).not.toMatch(/undefined|NaN|null|\[object|\{"/);
    }
  });
});
