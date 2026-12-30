import { beforeEach, describe, expect, it, vi } from "vitest";
const head = vi.hoisted(() => vi.fn(async () => false));
vi.mock("./planner-gate", () => ({ headSelected: head }));

const mock = vi.hoisted(() => ({
  row: { data: { shared: true }, error: null } as { data: { shared: boolean } | null; error: { message: string } | null },
  createClient: vi.fn(),
  notes: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: mock.createClient }));
vi.mock("./coach-store", () => ({ coachStore: () => ({ notes: mock.notes }) }));

import { coachSummary } from "./coach-server";

const latest = { id: "run-1", forDay: "2027-01-26", status: "done", note: null, costUsd: 0, error: null, createdAt: "2027-01-26T18:00:00Z" };
let id = 0;
const nextUser = () => `user-${++id}`;

beforeEach(() => {
  vi.clearAllMocks();
  mock.row = { data: { shared: true }, error: null };
  mock.createClient.mockImplementation(async () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => mock.row }) }) }) }));
  mock.notes.mockResolvedValue([latest]);
});

describe("whether there is a coach for the shell and Today", () => {
  it("does not prompt with old notes after switching", async () => {
    head.mockResolvedValueOnce(true);
    expect(await coachSummary(nextUser())).toEqual({ shared: true, latest: null });
    expect(mock.notes).not.toHaveBeenCalled();
  });
  it("is whether the athlete shares, and the newest note", async () => {
    expect(await coachSummary(nextUser())).toEqual({ shared: true, latest });
    mock.row = { data: { shared: false }, error: null };
    mock.notes.mockResolvedValue([]);
    expect(await coachSummary(nextUser())).toEqual({ shared: false, latest: null });
  });

  it("is nothing where there is no coach, so no tab and no teaser", async () => {
    mock.row = { data: null, error: null };
    expect(await coachSummary(nextUser())).toBeNull();
  });

  it("is nothing, and breaks nothing, where the database has not been migrated or fails", async () => {
    mock.row = { data: null, error: { message: 'relation "coach_state" does not exist' } };
    expect(await coachSummary(nextUser())).toBeNull();
    mock.row = { data: { shared: true }, error: null };
    mock.notes.mockRejectedValue(new Error("The coach's run could not be read or kept."));
    expect(await coachSummary(nextUser())).toBeNull();
    mock.createClient.mockRejectedValue(new Error("no cookies"));
    expect(await coachSummary(nextUser())).toBeNull();
  });
});
