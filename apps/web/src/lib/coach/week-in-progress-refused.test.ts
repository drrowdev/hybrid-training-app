import { describe, expect, it, vi } from "vitest";
import { headOf, patchRoadmap } from "./accepted-roadmap";
import { coachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import { intake } from "./reply-fixtures";
import { syntheticExport } from "./synthetic-athlete";
import { carriedToThisWeek } from "./week-in-progress";
import { planMovedPastTheWeek } from "./week-in-progress-fixtures";

vi.mock("./accepted-roadmap", async (original) => ({ ...(await original<typeof import("./accepted-roadmap")>()), patchRoadmap: vi.fn() }));

describe("bringing the plan back to the week in progress when the weeks cannot be carried", () => {
  it("keeps nothing and goes on with the plan as it is, whether the carry-forward is refused or changes nothing", async () => {
    const mocked = vi.mocked(patchRoadmap);
    // The fixtures are built by the real carry-forward.
    const real = await vi.importActual<typeof import("./accepted-roadmap")>("./accepted-roadmap");
    mocked.mockImplementation(real.patchRoadmap);
    const moved = planMovedPastTheWeek();
    const store = coachStore(fakeClient().client, "user-a");
    await store.saveState({ intake, roadmap: moved, shared: true });
    const state = (await store.state())!;
    const payload = syntheticExport({ asOf: "2027-01-27" });
    for (const reason of ["refused", "unchanged"] as const) {
      mocked.mockReset();
      mocked.mockReturnValue({ committed: false, reason, detail: [] } as never);
      expect(await carriedToThisWeek({ store, state, raw: payload, today: "2027-01-27", readExport: async () => ({ ok: true, payload }) }), reason).toBeNull();
      expect(headOf((await store.state())!.roadmap!.roadmap).facts.start).toBe("2027-02-01");
    }
  });
});
