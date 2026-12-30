import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { fakeClient } from "./fake-client";
import { setPlanner } from "./actions";
import { legacyRoute } from "./planner-gate";
import { journalStore } from "./head-coach-journal";

const mocks = vi.hoisted(() => ({ client: vi.fn(), admin: vi.fn(), user: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.client, createAdmin: mocks.admin, getAuthUser: mocks.user }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("./head-coach-live", () => ({ headCoachConfig: () => ({}) }));

afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

it("only the owner can switch, independent of consent, and inactive requests cannot reach the writer", async () => {
  const owner = randomUUID();
  const { client, tables } = fakeClient({
    profiles: [{ id: owner, timezone: "Europe/Helsinki" }],
    coach_state: [{ user_id: owner, intake: {}, shared: false }], head_coach_journals: [],
  });
  const store = journalStore(client, () => client, owner);
  mocks.client.mockResolvedValue(client);
  mocks.admin.mockReturnValue(client);
  mocks.user.mockResolvedValue({ data: { user: { id: owner } } });
  vi.stubEnv("GARMIN_PERSONAL_USER_ID", owner);
  vi.stubEnv("HEAD_COACH_ENABLED", "1");
  mocks.user.mockResolvedValueOnce({ data: { user: { id: randomUUID() } } });
  expect((await setPlanner("head", null)).ok).toBe(false);
  expect(mocks.admin).not.toHaveBeenCalled();
  const run = vi.fn(async () => Response.json({ ok: true }));
  expect((await legacyRoute(owner, run)).status).toBe(200);
  expect(await setPlanner("head", null)).toEqual({ ok: true });
  const current = await store.read();
  expect(current?.definition.planner).toBe("head");
  expect((await legacyRoute(owner, run)).status).toBe(409);
  expect(await (await legacyRoute(owner, run, true)).json()).toEqual({ ok: true, status: "inactive" });
  expect(run).toHaveBeenCalledOnce();
  expect((await setPlanner("sxc", null)).ok).toBe(false);
  expect(await setPlanner("sxc", current!.definition.selection!)).toEqual({ ok: true });
  expect((await legacyRoute(owner, run)).status).toBe(200);
  expect(tables.coach_state).toEqual([{ user_id: owner, intake: {}, shared: false }]);
});
