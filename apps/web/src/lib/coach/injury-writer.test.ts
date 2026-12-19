import { describe, expect, it } from "vitest";
import { fakeClient } from "./fake-client";
import { injuryIdFor } from "./injury-writes";
import { limitationInputOf, type InjuryTell } from "./injuries";
import { injuryWriter } from "./injury-writer";

const USER = "user-a";
const ID = "6f1c2a40-5d9e-4a51-9c7e-0b8a1f2d3c4e";
const knee: InjuryTell = { kind: "injury", what: "strain", region: "knee", muscles: ["quads"], severity: "moderate", side: "left", notes: "football" };
const created = (proposal: string) => ({ op: "create" as const, id: injuryIdFor(proposal, 0), input: limitationInputOf(knee) });

function setup(rows: Record<string, unknown>[] = []) {
  const fake = fakeClient({ limitations: rows, limitation_events: [] });
  return { ...fake, writer: injuryWriter(fake.client, USER) };
}

describe("writing what the athlete told the coach to their injuries list", () => {
  it("puts an injury on the list as the list's own form would, with the event that says it started", async () => {
    const { writer, tables } = setup();
    const written = await writer.write([created("p1")]);
    expect(written).toEqual({ status: "written", undo: { created: [{ id: injuryIdFor("p1", 0), sig: expect.any(String) }], severity: [], resolved: [], versions: { [injuryIdFor("p1", 0)]: expect.any(String) } } });
    expect(tables["limitations"]).toEqual([expect.objectContaining({
      id: injuryIdFor("p1", 0), user_id: USER, kind: "Knee strain", severity: "moderate", region: "knee", affected_muscles: ["quads"], affected_movement_ids: [], allowed_movement_ids: [], affected_side: "left", notes: "football",
    })]);
    expect(tables["limitation_events"]).toEqual([expect.objectContaining({ limitation_id: injuryIdFor("p1", 0), user_id: USER, kind: "started" })]);
  });

  it("puts it there once however many times the same proposal is applied, and says it changed nothing the second time, so that the second try cannot take back what the first wrote", async () => {
    const { writer, tables } = setup();
    const first = (await writer.write([created("p1")])) as { undo: Parameters<typeof writer.undo>[0] };
    expect(await writer.write([created("p1")])).toEqual({ status: "written", undo: { created: [], severity: [], resolved: [] } });
    expect(tables["limitations"]).toHaveLength(1);
    expect(tables["limitation_events"]).toHaveLength(1);
    // What the first try wrote can still be taken back by its own record.
    expect(await writer.undo(first.undo)).toEqual({ status: "undone" });
    await writer.write([created("p1")]);
    await writer.write([created("p2")]);
    expect(tables["limitations"]).toHaveLength(2);
  });

  it("takes back what it had written when a later write fails, so that nothing is left half done", async () => {
    const { writer, tables } = setup([{ id: ID, user_id: USER, severity: "severe", resolved_at: null }]);
    // The athlete set it to severe since they were shown it as moderate: it is not overwritten, and the injury written before it comes off the list.
    expect(await writer.write([created("p1"), { op: "severity", id: ID, severity: "mild", was: "moderate" }])).toEqual({ status: "failed" });
    expect(tables["limitations"]).toEqual([expect.objectContaining({ id: ID, severity: "severe" })]);
  });

  it("leaves a severity that is already what was asked, and does not overwrite one that has become something else", async () => {
    const already = setup([{ id: ID, user_id: USER, severity: "mild", resolved_at: null }]);
    expect(await already.writer.write([{ op: "severity", id: ID, severity: "mild", was: "moderate" }])).toEqual({ status: "written", undo: { created: [], severity: [], resolved: [] } });
    const other = setup([{ id: ID, user_id: USER, severity: "severe", resolved_at: null }]);
    expect(await other.writer.write([{ op: "severity", id: ID, severity: "mild", was: "moderate" }])).toEqual({ status: "failed" });
    expect(other.tables["limitations"]![0]).toMatchObject({ severity: "severe" });
  });

  it("changes the severity of an injury, and resolves one with the event that says so", async () => {
    const { writer, tables } = setup([{ id: ID, user_id: USER, severity: "moderate", resolved_at: null }]);
    const written = await writer.write([{ op: "severity", id: ID, severity: "mild", was: "moderate" }, { op: "resolve", id: ID }]);
    expect(written).toEqual({ status: "written", undo: { created: [], severity: [{ id: ID, was: "moderate", now: "mild" }], resolved: [ID], versions: { [ID]: expect.any(String) } } });
    expect(tables["limitations"]![0]).toMatchObject({ severity: "mild", resolved_at: expect.any(String) });
    expect(tables["limitation_events"]).toEqual([expect.objectContaining({ limitation_id: ID, kind: "resolved" })]);
  });

  it("does not resolve an injury that is already resolved, so there is nothing to put back and no second event", async () => {
    const { writer, tables } = setup([{ id: ID, user_id: USER, severity: "mild", resolved_at: "2026-12-01T00:00:00Z" }]);
    expect(await writer.write([{ op: "resolve", id: ID }])).toEqual({ status: "written", undo: { created: [], severity: [], resolved: [] } });
    expect(tables["limitation_events"]).toEqual([]);
  });

  it("says it failed, and writes nothing more, when the list cannot be written", async () => {
    const { writer, tables, failing } = setup();
    failing.add("limitations");
    expect(await writer.write([created("p1")])).toEqual({ status: "failed" });
    expect(tables["limitations"]).toEqual([]);
  });

  it("does not change the severity of an injury that is not the athlete's", async () => {
    const { writer } = setup([{ id: ID, user_id: "someone-else", severity: "moderate", resolved_at: null }]);
    expect(await writer.write([{ op: "severity", id: ID, severity: "mild", was: "moderate" }])).toEqual({ status: "failed" });
  });
});

describe("taking back what was put on the list", () => {
  it("does not reopen an injury the athlete reopened and resolved again", async () => {
    const { writer, client, tables } = setup([{ id: ID, user_id: USER, severity: "moderate", resolved_at: null }]);
    const result = await writer.write([{ op: "resolve", id: ID }]);
    if (result.status !== "written") throw new Error("not resolved");
    await client.from("limitations").update({ resolved_at: null }).eq("id", ID);
    await client.from("limitations").update({ resolved_at: "later" }).eq("id", ID);
    expect(await writer.undo(result.undo)).toEqual({ status: "changed" });
    expect(tables["limitations"]![0]!["resolved_at"]).toBe("later");
  });

  it("takes an injury it added off the list, and puts a severity and a resolved injury back as they were", async () => {
    const { writer, tables } = setup([{ id: ID, user_id: USER, severity: "moderate", resolved_at: null }]);
    const { undo } = (await writer.write([created("p1"), { op: "severity", id: ID, severity: "mild", was: "moderate" }, { op: "resolve", id: ID }])) as { undo: Parameters<typeof writer.undo>[0] };
    expect(await writer.undo(undo)).toEqual({ status: "undone" });
    expect(tables["limitations"]).toEqual([expect.objectContaining({ id: ID, severity: "moderate", resolved_at: null })]);
    expect(tables["limitation_events"]!.map((event) => event["kind"])).toEqual(["started", "resolved", "reopened"]);
  });

  it("is done once, and again is the same: what is already back is left", async () => {
    const { writer, tables } = setup();
    const { undo } = (await writer.write([created("p1")])) as { undo: Parameters<typeof writer.undo>[0] };
    await writer.undo(undo);
    expect(await writer.undo(undo)).toEqual({ status: "undone" });
    expect(tables["limitations"]).toEqual([]);
  });

  it("does not say a severity was changed when it was already that, so there is nothing to put back for it", async () => {
    const { writer } = setup([{ id: ID, user_id: USER, severity: "mild", resolved_at: null }]);
    expect(await writer.write([{ op: "severity", id: ID, severity: "mild", was: "mild" }])).toEqual({ status: "written", undo: { created: [], severity: [], resolved: [] } });
  });

  it("leaves a severity it changed alone when the athlete has resolved the injury since", async () => {
    const { writer, tables } = setup([{ id: ID, user_id: USER, severity: "moderate", resolved_at: null }]);
    const { undo } = (await writer.write([{ op: "severity", id: ID, severity: "mild", was: "moderate" }])) as { undo: Parameters<typeof writer.undo>[0] };
    tables["limitations"]![0]!["resolved_at"] = "2026-12-09T00:00:00Z";
    expect(await writer.undo(undo)).toEqual({ status: "changed" });
    expect(tables["limitations"]![0]).toMatchObject({ severity: "mild" });
  });

  it("leaves an injury the athlete has edited since: its notes, muscles or side are theirs, and so is the row", async () => {
    const { writer, tables } = setup();
    const { undo } = (await writer.write([created("p1")])) as { undo: Parameters<typeof writer.undo>[0] };
    for (const [column, value] of [["notes", "now it is on both sides"], ["affected_muscles", ["quads", "hamstrings"]], ["affected_side", "bilateral"], ["kind", "Patellar tendinopathy"], ["severity", "severe"]] as const) {
      const was = tables["limitations"]![0]![column];
      tables["limitations"]![0]![column] = value;
      expect(await writer.undo(undo), column).toEqual({ status: "changed" });
      expect(tables["limitations"], column).toHaveLength(1);
      tables["limitations"]![0]![column] = was;
    }
    expect(await writer.undo(undo)).toEqual({ status: "undone" });
    expect(tables["limitations"]).toEqual([]);
  });

  it("leaves what the athlete has done since: an injury they resolved, or whose severity they set to something else, is theirs", async () => {
    const resolved = setup();
    const { undo } = (await resolved.writer.write([created("p1")])) as { undo: Parameters<typeof resolved.writer.undo>[0] };
    resolved.tables["limitations"]![0]!["resolved_at"] = "2026-12-09T00:00:00Z";
    expect(await resolved.writer.undo(undo)).toEqual({ status: "changed" });
    expect(resolved.tables["limitations"]).toHaveLength(1);

    const moved = setup([{ id: ID, user_id: USER, severity: "moderate", resolved_at: null }]);
    const changed = (await moved.writer.write([{ op: "severity", id: ID, severity: "mild", was: "moderate" }])) as { undo: Parameters<typeof moved.writer.undo>[0] };
    moved.tables["limitations"]![0]!["severity"] = "severe";
    expect(await moved.writer.undo(changed.undo)).toEqual({ status: "changed" });
    expect(moved.tables["limitations"]![0]).toMatchObject({ severity: "severe" });
  });
});
