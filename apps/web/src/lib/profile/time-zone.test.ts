import { describe, expect, it } from "vitest";
import { DEFAULT_TIME_ZONE, isTimeZone, startingTimeZone, timeZoneOptions } from "./time-zone";

describe("what is a time zone", () => {
  it("accepts the names the platform knows and refuses what Intl throws on", () => {
    for (const zone of ["UTC", "Europe/Helsinki", "America/Argentina/Buenos_Aires", "Asia/Kolkata"]) expect(isTimeZone(zone)).toBe(true);
    for (const zone of ["", "Nowhere/Land", "Europe/Helsin", "+02:00", "Europe Helsinki", "../etc", null, undefined, 3]) expect(isTimeZone(zone)).toBe(false);
  });
});

describe("the zones to choose from", () => {
  it("lists the platform's zones sorted, with UTC, and the stored zone when it is none of them", () => {
    expect(timeZoneOptions("Europe/Helsinki", ["Europe/Helsinki", "Asia/Tokyo"])).toEqual(["Asia/Tokyo", "Europe/Helsinki", "UTC"]);
    expect(timeZoneOptions("Asia/Calcutta", ["Asia/Kolkata"])).toEqual(["Asia/Calcutta", "Asia/Kolkata", "UTC"]);
    expect(timeZoneOptions("Mars/Olympus", ["Asia/Tokyo"])).toEqual(["Asia/Tokyo", "UTC"]);
  });

  it("reads the platform's list when none is given", () => {
    const zones = timeZoneOptions("Europe/Helsinki");
    expect(zones).toContain("Europe/Helsinki");
    expect(zones).toContain(DEFAULT_TIME_ZONE);
    expect(new Set(zones).size).toBe(zones.length);
  });
});

describe("the zone the control starts on", () => {
  it("is the stored zone, except that a profile on the default starts on the browser's zone when it differs", () => {
    expect(startingTimeZone("UTC", "Europe/Helsinki")).toBe("Europe/Helsinki");
    expect(startingTimeZone("Europe/Helsinki", "America/Chicago")).toBe("Europe/Helsinki");
    expect(startingTimeZone("UTC", "UTC")).toBe("UTC");
    expect(startingTimeZone("UTC", null)).toBe("UTC");
    expect(startingTimeZone("UTC", "Not/AZone")).toBe("UTC");
  });
});
