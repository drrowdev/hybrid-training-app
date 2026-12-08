import { createHash } from "node:crypto";
import type { LimitationFormInput } from "@/lib/limitations/schema";
import { isInjuryTell, limitationInputOf, type ActiveInjury, type InjuryTells, type Severity } from "./injuries";

/** The writes an applied reading makes to the athlete's list: a new injury, a new severity, or an injury resolved. Server side only: the id of a new injury is a digest. */
export type InjuryWrite =
  | { op: "create"; id: string; input: LimitationFormInput }
  | { op: "severity"; id: string; severity: Severity; was: Severity }
  | { op: "resolve"; id: string };

/** The id an injury a proposal adds has: the same proposal applied twice adds it once. */
export function injuryIdFor(proposalId: string, index: number): string {
  const hex = createHash("sha256").update(`coach-injury:v1:${proposalId}:${index}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** A digest of what the athlete can edit in an injury, as a row holds it: it says whether the row is still as the coach wrote it, since an edit changes it. */
export function limitationSigOf(row: Record<string, unknown>): string {
  const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String).sort() : []);
  const parts = [row["kind"] ?? null, row["severity"] ?? null, row["region"] ?? null, row["affected_side"] ?? null, row["notes"] ?? null, list(row["affected_muscles"]), list(row["affected_movement_ids"]), list(row["allowed_movement_ids"])];
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
}

/** What `tells` write to the athlete's list, in order, against the injuries it holds now. */
export function injuryWritesOf(tells: readonly (InjuryTells | { kind: string })[], held: readonly ActiveInjury[], proposalId: string): InjuryWrite[] {
  const writes: InjuryWrite[] = [];
  tells.forEach((tell, index) => {
    if (!isInjuryTell(tell)) return;
    if (tell.kind === "injury") writes.push({ op: "create", id: injuryIdFor(proposalId, index), input: limitationInputOf(tell) });
    else if (tell.kind === "injury-change") {
      const was = held.find((injury) => injury.id === tell.id);
      if (was) writes.push({ op: "severity", id: tell.id, severity: tell.severity, was: was.severity });
    } else writes.push({ op: "resolve", id: tell.id });
  });
  return writes;
}
