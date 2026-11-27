/**
 * A change a check of the weeks refused is shown to the athlete with its reason, and is never one they declined. The season step is stood in for here, because the checks clamp what the coach writes
 * to the cited bounds first and so almost never refuse a real proposal.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { basisOf } from "./reply";
import { coachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import { intake, roadmap } from "./reply-fixtures";
import { replyStore } from "./reply-store";
import { refusedProposal, type Proposed } from "./season-proposal";
import { syntheticExport } from "./synthetic-athlete";
import { headOf } from "./accepted-roadmap";
import { writeNoteRequest, type NoteRequestDeps } from "./write-note-request";

const proposeSeason = vi.fn<() => Promise<Proposed>>();
vi.mock("./season-proposal", async (importOriginal) => ({ ...(await importOriginal<typeof import("./season-proposal")>()), proposeSeason: () => proposeSeason() }));

const env = { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "secret-key" };
const answer = (text: string, costUsd = 0.05) => ({ text, inputTokens: 1, outputTokens: 1, costUsd, requestId: null, manifest: {} as never });
const CHANGE = "Ease the first week.";

async function setup() {
  const fake = fakeClient();
  const store = coachStore(fake.client, "user-a");
  await store.saveState({ intake, roadmap, shared: true });
  const replies = replyStore(fake.client, fake.client, "user-a");
  const bodies: string[] = [];
  const ask: NonNullable<NoteRequestDeps["ask"]> = async (_config, call) => { bodies.push(call.prepared.body); return answer(JSON.stringify({ summary: "S.", questions: [], suggestion: null, change: CHANGE })); };
  const deps: NoteRequestDeps = { store, readExport: async () => ({ ok: true as const, payload: syntheticExport({ asOf: "2027-01-24" }) }), env, ask, proposing: { replies, day: (ymd) => ymd } };
  const refused = refusedProposal({ basis: basisOf(headOf(roadmap.roadmap).id, intake), suggestion: CHANGE, because: { coachSuggested: CHANGE }, candidate: { id: "c", phases: [{ id: "p", role: "build", from: "2027-01-25", until: "2027-02-21", objective: "o", basis: "assumed", targets: {} }] }, reasons: ["progression/acute: week 2027-02-01 is 1.6 times the mean."], day: (ymd) => ymd })!;
  return { ...fake, store, replies, bodies, deps, refused };
}

describe("a change a check of the weeks refused", () => {
  beforeEach(() => proposeSeason.mockReset());

  it("is kept to be shown, with the reason, and what asking for it cost is counted", async () => {
    const { deps, tables, refused } = await setup();
    proposeSeason.mockResolvedValue({ status: "refused", reasons: ["progression/acute: week 2027-02-01 is 1.6 times the mean."], proposal: refused, costUsd: 0.08 });
    expect(await writeNoteRequest(deps)).toEqual({ status: 200, body: { kind: "written", proposal: "refused" } });
    const [row] = tables["coach_proposals"]!;
    expect(row).toMatchObject({ status: "pending" });
    expect((row!["items"] as { preview: { title: string; blocked: string } }[])[0]!.preview).toMatchObject({ title: "Can't apply", blocked: "week 2027-02-01 is 1.6 times the mean." });
    expect(tables["coach_memory"]!.map((entry) => entry["data"])).toContainEqual({ costUsd: 0.08, for: "season" });
  });

  it("is nothing the athlete is shown when the refusal was of how the coach wrote the phases", async () => {
    const { deps, tables } = await setup();
    proposeSeason.mockResolvedValue({ status: "refused", reasons: ["The change does not start where a phase starts."], costUsd: 0.08 });
    expect(await writeNoteRequest(deps)).toEqual({ status: 200, body: { kind: "written", proposal: "refused" } });
    expect(tables["coach_proposals"]).toHaveLength(0);
    expect(tables["coach_memory"]!.map((entry) => entry["data"])).toContainEqual({ costUsd: 0.08, for: "season" });
  });

  it("is never told to the coach as one the athlete declined, once they dismissed it", async () => {
    const first = await setup();
    proposeSeason.mockResolvedValue({ status: "refused", reasons: ["progression/acute: week 2027-02-01 is 1.6 times the mean."], proposal: first.refused, costUsd: 0.08 });
    await writeNoteRequest(first.deps);
    const [row] = first.tables["coach_proposals"]!;
    expect(await first.replies.decide(String(row!["id"]), "rejected")).toBe(true);
    const second = await setup();
    second.tables["coach_proposals"]!.push(...first.tables["coach_proposals"]!);
    proposeSeason.mockResolvedValue({ status: "none", costUsd: 0 });
    await writeNoteRequest(second.deps);
    expect(second.bodies[0]).not.toContain("answeredChanges");
  });
});
