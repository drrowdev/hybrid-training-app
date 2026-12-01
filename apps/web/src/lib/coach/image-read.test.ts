import { describe, expect, it, vi } from "vitest";
import { IMAGE_READ_SYSTEM, readImage, sniffImage } from "./image-read";
import { CoachProviderError, type CoachResult } from "./provider";
import { MAX_REPLY_CHARS } from "./reply";
import type { Ask } from "./week-run";

const TODAY = "2026-12-01";
const answer = (text: string, costUsd = 0.004): CoachResult => ({ text, inputTokens: 1, outputTokens: 1, costUsd, requestId: null, manifest: {} as CoachResult["manifest"] });
const asking = (text: string, costUsd = 0.004) => vi.fn<Ask>(async () => answer(text, costUsd));

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70]);
const WEBP = Uint8Array.from([...Buffer.from("RIFF"), 4, 0, 0, 0, ...Buffer.from("WEBPVP8 ")]);
const text = (value: string) => Uint8Array.from(Buffer.from(value));

describe("telling what an image is from its bytes", () => {
  it("knows a PNG, a JPEG and a WebP by how they begin", () => {
    expect(sniffImage(PNG)).toBe("image/png");
    expect(sniffImage(JPEG)).toBe("image/jpeg");
    expect(sniffImage(WEBP)).toBe("image/webp");
  });

  it("does not take anything else for one, whatever it is called: text, another RIFF file, nothing, or a signature cut short", () => {
    expect(sniffImage(text("Back squat 3x5 at 100 kg"))).toBeNull();
    expect(sniffImage(text("GIF89a......."))).toBeNull();
    expect(sniffImage(Uint8Array.from([...Buffer.from("RIFF"), 4, 0, 0, 0, ...Buffer.from("WAVEfmt ")]))).toBeNull();
    expect(sniffImage(new Uint8Array())).toBeNull();
    expect(sniffImage(PNG.slice(0, 7))).toBeNull();
    expect(sniffImage(JPEG.slice(0, 2))).toBeNull();
    expect(sniffImage(WEBP.slice(0, 11))).toBeNull();
    expect(sniffImage(Uint8Array.from([...Buffer.from("OggS"), 4, 0, 0, 0, ...Buffer.from("WEBPVP8 ")]))).toBeNull();
    expect(sniffImage(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0b]))).toBeNull();
  });
});

describe("reading the training in an image", () => {
  it("asks once, with the image of the type its bytes are, and sends nothing of the athlete beside it", async () => {
    const ask = asking("Back squat 3x5 at 100 kg");
    const read = await readImage({ bytes: JPEG, today: TODAY, ask });
    expect(ask).toHaveBeenCalledTimes(1);
    const call = ask.mock.calls[0]![0];
    expect(call.system).toBe(IMAGE_READ_SYSTEM);
    expect(call.day).toBe(TODAY);
    expect(call.image).toEqual({ mime: "image/jpeg", base64: Buffer.from(JPEG).toString("base64") });
    const sent = JSON.parse(call.prepared.body) as Record<string, unknown>;
    expect(sent).toMatchObject({ today: TODAY, memory: [], limitations: { shared: false }, training: null, biometrics: null, garmin: null, brief: { kind: "image-read" } });
    expect(sent).not.toHaveProperty("catalog");
    expect(call.prepared.manifest.tiers).toEqual(["training"]);
    expect(read).toEqual({ status: "read", text: "Back squat 3x5 at 100 kg", costUsd: 0.004 });
  });

  it("gives the text trimmed, with a run of blank lines made one", async () => {
    const read = await readImage({ bytes: PNG, today: TODAY, ask: asking("\n  Back squat 3x5 at 100 kg\n\n\n\nLying leg curl 3x12\n\nBike 20 min\n  ") });
    expect(read).toMatchObject({ status: "read", text: "Back squat 3x5 at 100 kg\n\nLying leg curl 3x12\n\nBike 20 min" });
  });

  it("says there is no training when the model says NOTHING, in any case and with any space around it, and counts what it cost", async () => {
    for (const reply of ["NOTHING", "nothing", " Nothing\n", "\n\nNOTHING  "]) {
      expect(await readImage({ bytes: PNG, today: TODAY, ask: asking(reply, 0.003) })).toEqual({ status: "nothing", costUsd: 0.003 });
    }
  });

  it("takes a line that only begins or ends with that word for the training it is", async () => {
    for (const reply of ["Nothing but 5 km easy", "5 km easy, nothing else", "NOTHING\n5 km easy"]) {
      expect(await readImage({ bytes: PNG, today: TODAY, ask: asking(reply) })).toMatchObject({ status: "read", text: reply });
    }
  });

  it("gives all of a text of exactly the most a message takes and none of one a character longer, which it does not cut", async () => {
    const exactly = "x".repeat(MAX_REPLY_CHARS);
    expect(await readImage({ bytes: PNG, today: TODAY, ask: asking(exactly, 0.01) })).toEqual({ status: "read", text: exactly, costUsd: 0.01 });
    expect(await readImage({ bytes: PNG, today: TODAY, ask: asking(`${exactly}x`, 0.02) })).toEqual({ status: "too_long", costUsd: 0.02 });
    // What is trimmed away does not count towards it.
    expect(await readImage({ bytes: PNG, today: TODAY, ask: asking(`  ${exactly}\n\n\n\n`) })).toMatchObject({ status: "read", text: exactly });
  });

  it("is a failure, with what it cost, when the model answers with nothing but space", async () => {
    expect(await readImage({ bytes: PNG, today: TODAY, ask: asking(" \n ", 0.005) })).toEqual({ status: "failed", code: "bad_response", costUsd: 0.005 });
  });

  it("says why when it could not ask or was not answered, and asks for nothing that is not an image", async () => {
    expect(await readImage({ bytes: PNG, today: TODAY, ask: vi.fn<Ask>(async () => { throw new CoachProviderError("timeout", "slow"); }) })).toEqual({ status: "failed", code: "timeout", costUsd: 0 });
    expect(await readImage({ bytes: PNG, today: TODAY, ask: vi.fn<Ask>(async () => { throw new CoachProviderError("over_budget", "cap"); }) })).toEqual({ status: "failed", code: "over_budget", costUsd: 0 });
    expect(await readImage({ bytes: PNG, today: TODAY, ask: vi.fn<Ask>(async () => { throw new Error("boom with Back squat in it"); }) })).toEqual({ status: "failed", code: "error", costUsd: 0 });
    const ask = asking("x");
    expect(await readImage({ bytes: text("not an image"), today: TODAY, ask })).toEqual({ status: "failed", code: "bad_image", costUsd: 0 });
    expect(ask).not.toHaveBeenCalled();
  });
});
