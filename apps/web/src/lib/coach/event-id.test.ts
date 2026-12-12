import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { eventIdFrom, sha256Hex } from "./event-id";

describe("event ids", () => {
  it("hash as SHA-256 does, for the lengths where padding changes and for text beyond ASCII", () => {
    const samples = ["", "abc", "2026-12-20|HYROX Doubles", "Alpine 300 – Rätikon ☃", ...[55, 56, 57, 63, 64, 65, 119, 120, 1000].map((length) => "x".repeat(length))];
    for (const sample of samples) expect(sha256Hex(sample), sample.slice(0, 20)).toBe(createHash("sha256").update(sample).digest("hex"));
  });

  it("is `ev-` and 12 hex characters, the same for the same words and different for different ones", () => {
    expect(eventIdFrom("2027-04-16|HYROX Singles")).toMatch(/^ev-[0-9a-f]{12}$/);
    expect(eventIdFrom("2027-04-16|HYROX Singles")).toBe(eventIdFrom("2027-04-16|HYROX Singles"));
    expect(eventIdFrom("2027-04-16|HYROX Singles")).not.toBe(eventIdFrom("2027-04-23|HYROX Singles"));
    expect(eventIdFrom("2027-04-16|HYROX Singles")).toBe(`ev-${createHash("sha256").update("2027-04-16|HYROX Singles").digest("hex").slice(0, 12)}`);
  });
});
