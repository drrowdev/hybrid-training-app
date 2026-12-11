import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  user: { id: "10000000-0000-4000-8000-000000000001" } as { id: string } | null,
  result: { data: [{ id: "10000000-0000-4000-8000-000000000001" }], error: null } as { data: { id: string }[] | null; error: { message: string } | null },
  from: vi.fn(),
  update: vi.fn(),
  eq: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: mock.from }),
  getAuthUser: async () => ({ data: { user: mock.user } }),
}));
vi.mock("next/cache", () => ({ revalidatePath: mock.revalidate }));

import { saveTimeZone } from "./time-zone-action";

beforeEach(() => {
  vi.clearAllMocks();
  mock.user = { id: "10000000-0000-4000-8000-000000000001" };
  mock.result = { data: [{ id: "10000000-0000-4000-8000-000000000001" }], error: null };
  mock.eq.mockReturnValue({ select: async () => mock.result });
  mock.update.mockReturnValue({ eq: mock.eq });
  mock.from.mockReturnValue({ update: mock.update });
});

describe("saving the athlete's time zone", () => {
  it("writes the zone to the signed-in athlete's own profile and refreshes the pages that show times", async () => {
    expect(await saveTimeZone("Europe/Helsinki")).toEqual({ ok: true });
    expect(mock.from).toHaveBeenCalledWith("profiles");
    expect(mock.update.mock.calls[0]![0]).toMatchObject({ timezone: "Europe/Helsinki" });
    expect(mock.eq).toHaveBeenCalledWith("id", "10000000-0000-4000-8000-000000000001");
    expect(mock.revalidate).toHaveBeenCalledWith("/app", "layout");
  });

  it("keeps UTC as a zone the athlete can choose", async () => {
    expect(await saveTimeZone("UTC")).toEqual({ ok: true });
    expect(mock.update.mock.calls[0]![0]).toMatchObject({ timezone: "UTC" });
  });

  it("refuses what is not a zone the platform knows, and writes nothing", async () => {
    for (const zone of ["", "Mars/Olympus", "Europe/Helsinki; drop table", "+02:00", "x".repeat(80), undefined as unknown as string, 7 as unknown as string]) {
      expect(await saveTimeZone(zone)).toEqual({ ok: false, error: "Choose a time zone from the list." });
    }
    expect(mock.from).not.toHaveBeenCalled();
    expect(mock.revalidate).not.toHaveBeenCalled();
  });

  it("writes nothing when signed out", async () => {
    mock.user = null;
    expect(await saveTimeZone("Europe/Helsinki")).toEqual({ ok: false, error: "Sign in again." });
    expect(mock.from).not.toHaveBeenCalled();
    expect(mock.revalidate).not.toHaveBeenCalled();
  });

  it("says it could not save, and refreshes nothing, when the write fails or changes no row", async () => {
    mock.result = { data: null, error: { message: "permission denied" } };
    expect(await saveTimeZone("Europe/Helsinki")).toEqual({ ok: false, error: "Couldn't save. Try again." });
    mock.result = { data: [], error: null };
    expect(await saveTimeZone("Europe/Helsinki")).toEqual({ ok: false, error: "Couldn't save. Try again." });
    expect(mock.revalidate).not.toHaveBeenCalled();
  });
});
