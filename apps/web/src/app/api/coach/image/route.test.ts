/**
 * /api/coach/image: a signed-out caller is refused before anything is read, a body over the limit is refused as it is read and not held, and what is read of the form is one file in the field `image` or nothing.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_IMAGE_BYTES } from "@/lib/coach/image-read";

const imageRequest = vi.fn();
const logImageRefused = vi.fn();
const coachStore = vi.fn<(client: unknown, userId: string) => unknown>(() => ({ marker: "store" }));
const replyStore = vi.fn<(client: unknown, admin: unknown, userId: string) => unknown>(() => ({ marker: "replies" }));
const getAuthUser = vi.fn();
const admin = { marker: "admin" };
const own = { marker: "own", from: vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { timezone: "Europe/Helsinki" } }) }) }) })) };

vi.mock("@/lib/supabase/server", () => ({ createAdmin: () => admin, createClient: async () => own, getAuthUser }));
vi.mock("@/lib/coach/image-request", () => ({ imageRequest, logImageRefused }));
vi.mock("@/lib/coach/coach-store", () => ({ coachStore }));
vi.mock("@/lib/coach/reply-store", () => ({ replyStore }));

const USER = "11111111-2222-3333-4444-555555555555";
const LIMIT = MAX_IMAGE_BYTES + 64 * 1024;
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const formWith = (bytes: Uint8Array<ArrayBuffer>, field = "image") => {
  const form = new FormData();
  form.set(field, new File([bytes], "shot.png", { type: "image/png" }));
  return form;
};
const post = async (request: Request) => {
  const { POST } = await import("./route");
  const res = await POST(request);
  return { status: res.status, body: await res.json(), cache: res.headers.get("Cache-Control") };
};
const send = (body: BodyInit, headers: Record<string, string> = {}) => post(new Request("http://localhost/api/coach/image", { method: "POST", body, headers }));

describe("POST /api/coach/image", () => {
  beforeEach(() => {
    imageRequest.mockReset();
    imageRequest.mockResolvedValue({ status: 200, body: { kind: "read", text: "Back squat 3x5 at 100 kg" } });
    logImageRefused.mockReset();
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
  });

  it("refuses a caller who is not signed in and reads nothing", async () => {
    getAuthUser.mockResolvedValue({ data: { user: null } });
    expect(await send(formWith(PNG))).toEqual({ status: 401, body: { kind: "signed_out" }, cache: "no-store" });
    expect(imageRequest).not.toHaveBeenCalled();
  });

  it("refuses a body that says it is over the limit without reading it, and one that runs over it without saying so", async () => {
    expect(await send(formWith(PNG), { "content-length": String(LIMIT + 1) })).toEqual({ status: 413, body: { kind: "too_large" }, cache: "no-store" });
    expect(logImageRefused).toHaveBeenLastCalledWith("too_large", LIMIT + 1);
    const big = new Uint8Array(LIMIT);
    big.set(PNG);
    expect(await send(formWith(big))).toEqual({ status: 413, body: { kind: "too_large" }, cache: "no-store" });
    expect(imageRequest).not.toHaveBeenCalled();
  });

  it("gives the file in the field image to the request, with the athlete's own store and timezone, and returns the answer as it is, never cached", async () => {
    expect(await send(formWith(PNG), { "content-length": String(LIMIT) })).toEqual({ status: 200, body: { kind: "read", text: "Back squat 3x5 at 100 kg" }, cache: "no-store" });
    const [deps, upload] = imageRequest.mock.calls[0]! as [{ timezone?: string }, { bytes: Uint8Array } | null];
    expect(Array.from(upload!.bytes)).toEqual(Array.from(PNG));
    expect(deps.timezone).toBe("Europe/Helsinki");
    expect(coachStore).toHaveBeenCalledWith(admin, USER);
    expect(replyStore).toHaveBeenCalledWith(own, admin, USER);
  });

  it("gives the request no file when the form has none in that field, or is not a form, and returns its refusal", async () => {
    imageRequest.mockResolvedValue({ status: 400, body: { kind: "invalid" } });
    expect(await send(formWith(PNG, "photo"))).toEqual({ status: 400, body: { kind: "invalid" }, cache: "no-store" });
    expect(await send(JSON.stringify({ image: "x" }), { "content-type": "application/json" })).toEqual({ status: 400, body: { kind: "invalid" }, cache: "no-store" });
    const form = new FormData();
    form.set("image", "not a file");
    expect((await send(form)).status).toBe(400);
    expect(imageRequest.mock.calls.map((call) => call[1])).toEqual([null, null, null]);
  });
});

vi.mock("@/lib/coach/planner-gate", () => ({ legacyRoute: (_id: string, run: () => Promise<Response>) => run() }));
