import { describe, expect, it } from "vitest";
import { isTimeZone, zoneToFollow } from "./time-zone";

describe("what is a time zone", () => {
  it("accepts the names the platform knows and refuses what Intl throws on", () => {
    for (const zone of ["UTC", "Europe/Helsinki", "America/Argentina/Buenos_Aires", "Asia/Kolkata"]) expect(isTimeZone(zone)).toBe(true);
    for (const zone of ["", "Nowhere/Land", "Europe/Helsin", "+02:00", "Europe Helsinki", "../etc", null, undefined, 3]) expect(isTimeZone(zone)).toBe(false);
  });
});

describe("the zone the profile follows", () => {
  it("is the computer's zone when it differs from the stored one, whichever the stored one is", () => {
    expect(zoneToFollow("UTC", "Europe/Helsinki")).toBe("Europe/Helsinki");
    expect(zoneToFollow("Europe/Helsinki", "America/Chicago")).toBe("America/Chicago");
    expect(zoneToFollow("Europe/Helsinki", "UTC")).toBe("UTC");
  });

  it("is nothing when the profile is already on the computer's zone, or the computer reports none the platform knows", () => {
    expect(zoneToFollow("Europe/Helsinki", "Europe/Helsinki")).toBeNull();
    expect(zoneToFollow("UTC", null)).toBeNull();
    expect(zoneToFollow("UTC", "Not/AZone")).toBeNull();
    expect(zoneToFollow("UTC", "+02:00")).toBeNull();
  });
});
