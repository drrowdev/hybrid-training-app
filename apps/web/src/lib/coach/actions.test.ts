import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  user: { id: "10000000-0000-4000-8000-000000000001" } as { id: string } | null,
  store: { state: vi.fn(), saveState: vi.fn() },
  coachStore: vi.fn(),
  replyStore: vi.fn(),
  decide: vi.fn(),
  revalidate: vi.fn(),
  set: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createAdmin: () => ({ admin: true }), createClient: async () => ({ own: true }), getAuthUser: async () => ({ data: { user: mock.user } }) }));
vi.mock("./reply-store", () => ({ replyStore: mock.replyStore }));
vi.mock("./coach-store", () => ({ coachStore: mock.coachStore }));
vi.mock("./planner-gate", () => ({ legacyWork: (_id: string, run: () => Promise<void>) => run() }));
vi.mock("next/cache", () => ({ revalidatePath: mock.revalidate }));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: mock.set, get: () => undefined }) }));

import { dismissCoachReply, dismissCoachSuggestion, markCoachSeen, setCoachSharing } from "./actions";

const RUN = "20000000-0000-4000-8000-000000000002";

beforeEach(() => {
  vi.clearAllMocks();
  mock.user = { id: "10000000-0000-4000-8000-000000000001" };
  mock.coachStore.mockReturnValue(mock.store);
  mock.replyStore.mockReturnValue({ decide: mock.decide });
  mock.decide.mockResolvedValue(true);
  mock.store.state.mockResolvedValue({ intake: {}, roadmap: null, shared: false });
  mock.store.saveState.mockResolvedValue(undefined);
});

describe("turning the coach on and off", () => {
  it("keeps the choice for the signed-in athlete and refreshes the pages that show it", async () => {
    expect(await setCoachSharing(true)).toEqual({ ok: true });
    expect(mock.coachStore).toHaveBeenCalledWith({ admin: true }, "10000000-0000-4000-8000-000000000001");
    expect(mock.store.saveState.mock.calls).toEqual([[{ shared: true }]]);
    expect(mock.revalidate.mock.calls.map(([path]) => path)).toEqual(["/app/settings", "/app/coach"]);
  });

  it("gives no coach to an athlete who has none, so that no one can give themselves one", async () => {
    mock.store.state.mockResolvedValue(null);
    expect(await setCoachSharing(true)).toEqual({ ok: false, error: "There is no coach to turn on." });
    expect(mock.store.saveState).not.toHaveBeenCalled();
    expect(mock.revalidate).not.toHaveBeenCalled();
  });

  it("does nothing when signed out, or when asked for something that is not on or off", async () => {
    mock.user = null;
    expect(await setCoachSharing(true)).toEqual({ ok: false, error: "Sign in again." });
    mock.user = { id: "10000000-0000-4000-8000-000000000001" };
    expect(await setCoachSharing("yes" as unknown as boolean)).toEqual({ ok: false, error: "Couldn't save. Try again." });
    expect(mock.coachStore).not.toHaveBeenCalled();
    expect(mock.store.saveState).not.toHaveBeenCalled();
  });

  it("says it could not save, and refreshes nothing, when the store fails", async () => {
    mock.store.saveState.mockRejectedValue(new Error("db down"));
    expect(await setCoachSharing(false)).toEqual({ ok: false, error: "Couldn't save. Try again." });
    expect(mock.revalidate).not.toHaveBeenCalled();
  });
});

describe("what the athlete has read", () => {
  it("keeps the note they opened on the device, and refreshes the shell so the dot goes", async () => {
    await markCoachSeen(RUN);
    expect(mock.set.mock.calls).toEqual([["coach_seen", RUN, expect.objectContaining({ httpOnly: true, path: "/app", sameSite: "lax" })]]);
    expect(mock.revalidate).toHaveBeenCalledWith("/app", "layout");
  });

  it("keeps the note whose suggestion they dismissed under its own name", async () => {
    await dismissCoachSuggestion(RUN);
    expect(mock.set.mock.calls).toEqual([["coach_dismissed", RUN, expect.objectContaining({ httpOnly: true, path: "/app" })]]);
  });

  it("keeps nothing for a signed-out visitor or for anything that is not a run's id", async () => {
    for (const bad of ["", "../x", "a b", "x".repeat(65), "<script>"]) {
      await markCoachSeen(bad);
      await dismissCoachSuggestion(bad);
    }
    mock.user = null;
    await markCoachSeen(RUN);
    await dismissCoachSuggestion(RUN);
    expect(mock.set).not.toHaveBeenCalled();
    expect(mock.revalidate).not.toHaveBeenCalled();
  });
});

describe("turning a change down", () => {
  it("decides the athlete's own open proposal as rejected, and refreshes the page", async () => {
    await dismissCoachReply(RUN);
    expect(mock.replyStore.mock.calls).toEqual([[{ own: true }, { admin: true }, "10000000-0000-4000-8000-000000000001"]]);
    expect(mock.decide.mock.calls).toEqual([[RUN, "rejected"]]);
    expect(mock.revalidate).toHaveBeenCalledWith("/app/coach");
  });

  it("decides nothing for a signed-out visitor or for anything that is not a proposal's id", async () => {
    for (const bad of ["", "../x", "a b", "x".repeat(65)]) await dismissCoachReply(bad);
    mock.user = null;
    await dismissCoachReply(RUN);
    expect(mock.decide).not.toHaveBeenCalled();
    expect(mock.revalidate).not.toHaveBeenCalled();
  });
});
