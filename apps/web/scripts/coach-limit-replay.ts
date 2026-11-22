import { readFileSync } from "node:fs";
import { SEED_MOVEMENTS } from "../../../packages/db/seeds/movements";
import type { CatalogMovement } from "../src/lib/planner/accessory-picker";
import { deriveLimitationsContext } from "../src/lib/planner/limitations-context";
import { buildLimitationResponse } from "../src/lib/limitations/response";
import type { RemainingSession } from "../src/lib/planner/remaining-sessions";
import { type Candidate, buildProposal } from "../src/lib/coach/pipeline";
import { DEFAULT_POLICY, type AuthorityPolicy } from "../src/lib/coach/authority";
import { assembleCoachContext } from "../src/lib/coach/context";
import { contextInputFromExport } from "../src/lib/coach/export-input";
import type { MovementFacts, Trigger } from "../src/lib/coach/triggers";

// Replays the app's own limitation response over a personal export, locally, then shows the
// proposal the coach would make from it. Prints counts and movement names, never notes or
// measurements. An optional file (kept outside the repository) supplies reported triggers and the
// movements that must stay.
const path = process.argv[2];
const mode = (process.argv[3] ?? "muscle") as "muscle" | "region";
const triggersPath = process.argv[4];
if (!path) {
  console.error("Usage: tsx scripts/coach-limit-replay.ts <export.json> [muscle|region] [triggers.json]");
  process.exit(1);
}

type Movement = { slug?: string } | null;
type Logged = { movement_id?: string; movement?: Movement };
type PlannedRow = {
  id: string; block_id: string; week_index: number; day_index: number; title: string; role: string;
  completed_session_id: string | null; skipped_at: string | null;
  prescription?: { items?: { movementId: string }[] } & Record<string, unknown>;
};
type Export = {
  set_logs: Logged[]; cardio_logs: Logged[]; training_maxes: Logged[];
  training_blocks: { id: string; status: string; deleted_at: string | null }[];
  planned_sessions: PlannedRow[];
};
const raw = JSON.parse(readFileSync(path, "utf8")) as Export;
const catalog = SEED_MOVEMENTS.map((m) => ({
  id: m.slug, slug: m.slug, displayName: m.displayName, pattern: m.pattern,
  primaryMuscles: [...(m.primaryMuscles ?? [])], secondaryMuscles: [...(m.secondaryMuscles ?? [])],
  primaryRegion: m.primaryRegion, secondaryRegions: [...(m.secondaryRegions ?? [])],
  bulletproofRoles: m.bulletproofRoles ?? [], functionalRoles: m.functionalRoles ?? [],
  isSupported: true, isCompound: m.isCompound ?? false, highStrainTendon: m.highStrainTendon ?? false,
  eccentricLoadScore: null, stimToFatigueScore: null, equipment: m.equipment,
})) as unknown as CatalogMovement[];

const slugById = new Map<string, string>();
for (const row of [...raw.set_logs, ...raw.cardio_logs, ...raw.training_maxes]) {
  if (row.movement?.slug && row.movement_id) slugById.set(row.movement_id, row.movement.slug);
}
const blockIds = new Set(raw.training_blocks.filter((b) => b.status === "active" && b.deleted_at == null).map((b) => b.id));

const sessions = raw.planned_sessions
  .filter((p) => blockIds.has(p.block_id) && p.week_index === 5 && p.completed_session_id == null && p.skipped_at == null)
  .map((p) => ({
    id: p.id, weekIndex: p.week_index, dayIndex: p.day_index, title: p.title, role: p.role,
    prescription: { ...p.prescription, items: (p.prescription?.items ?? []).map((item) => ({
      ...item, movementId: slugById.get(item.movementId) ?? item.movementId,
    })) },
  })) as unknown as RemainingSession[];

const rows = [{
  region: mode === "region" ? "adductor_groin" : null, kind: "strain", resolved_at: null, affected_muscles: ["adductors"],
}];
const ctx = deriveLimitationsContext(rows);
const plan = buildLimitationResponse(sessions, catalog, ctx);
const known = new Set(catalog.map((m) => m.id));
const unresolved = sessions.flatMap((s) => s.prescription.items ?? []).filter((i) => !known.has(i.movementId)).length;

const day = (d: number) => ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][d];
const grouped = (lines: string[]) => [...lines.reduce((acc, line) => acc.set(line, (acc.get(line) ?? 0) + 1), new Map<string, number>())]
  .map(([line, count]) => `  ${line}${count > 1 ? ` (${count} set rows)` : ""}`);
console.log(`Injury recorded as: ${mode}. Remaining sessions: ${sessions.length}. Items not in the seeded catalog: ${unresolved}.`);
console.log(`Item rows changed: swaps ${plan.swaps.length}, drops ${plan.drops.length}; warn-only main lifts ${plan.warns.length}.`);
for (const line of grouped([
  ...plan.swaps.map((s) => `swap ${day(s.dayIndex)}: ${s.fromName} -> ${s.toName} (${s.reason})`),
  ...plan.drops.map((d) => `drop ${day(d.dayIndex)}: ${d.fromName} (${d.reason}), no safe replacement`),
  ...plan.warns.map((w) => `WARN ${day(w.dayIndex)} ${w.kind}: ${w.fromName} (${w.reason}); left in place`),
])) console.log(line);
const targets = new Set(plan.swaps.map((s) => s.toMovementSlug));
for (const slug of targets) {
  const m = catalog.find((c) => c.slug === slug)!;
  console.log(`swap target ${slug}: primary [${m.primaryMuscles.join(", ")}], secondary [${m.secondaryMuscles.join(", ")}], regions ${m.primaryRegion}+${m.secondaryRegions.join("/")}`);
}

if (triggersPath) {
  const file = JSON.parse(readFileSync(triggersPath, "utf8")) as { triggers: Trigger[]; protectedSlugs?: string[] };
  const triggers = file.triggers;
  const facts = (slug: string): MovementFacts => {
    const m = catalog.find((c) => c.slug === slug)!;
    return { slug: m.slug, pattern: (m as unknown as { pattern: string }).pattern, primaryRegion: m.primaryRegion,
      primaryMuscles: m.primaryMuscles, secondaryMuscles: m.secondaryMuscles };
  };
  const candidates = new Map<string, Candidate>();
  for (const swap of plan.swaps) {
    candidates.set(`swap:${swap.sessionId}:${swap.fromMovementId}`, {
      id: `${day(swap.dayIndex)} ${swap.fromName}`, summary: `${day(swap.dayIndex)}: replace ${swap.fromName}`,
      action: { kind: "swap_accessory" }, from: facts(swap.fromMovementId),
      alternatives: swap.alternatives.map((alternative) => facts(alternative.movementSlug)),
    });
  }
  for (const warn of plan.warns) {
    candidates.set(`warn:${warn.sessionId}:${warn.fromMovementId}`, {
      id: `${day(warn.dayIndex)} ${warn.fromName}`, summary: `${day(warn.dayIndex)}: main lift ${warn.fromName} loads a flagged area`,
      action: { kind: "change_main_lift" }, from: facts(warn.fromMovementId),
    });
  }
  const context = assembleCoachContext(contextInputFromExport(raw as unknown as Record<string, unknown>));
  const base = {
    basis: `export:${(raw as unknown as { exported_at: string }).exported_at}`, context, candidates: [...candidates.values()],
    triggers, protectedSlugs: file.protectedSlugs ?? [], autoChangesThisWeek: 0,
  };
  const scenarios: [string, AuthorityPolicy][] = [
    ["no grants yet (today)", DEFAULT_POLICY],
    ["if you grant accessory swaps, capped at 3 a week", { auto: [{ kind: "swap_accessory" }], maxAutoChangesPerWeek: 3 }],
  ];
  console.log(`\nCoach proposal for the final planned week. Context questions: ${context.questions.map((q) => `${q.code}(${q.blocks})`).join(", ") || "none"}.`);
  for (const [label, policy] of scenarios) {
    const proposal = buildProposal({ ...base, policy });
    const tally = proposal.items.reduce<Record<string, number>>((acc, item) => ({ ...acc, [item.verdict]: (acc[item.verdict] ?? 0) + 1 }), {});
    console.log(`\n[${label}] auto ${tally.auto ?? 0}, ask ${tally.ask ?? 0}, blocked ${tally.blocked ?? 0}; digest ${proposal.digest.slice(0, 12)}`);
    for (const item of proposal.items) {
      console.log(`  ${item.verdict.toUpperCase().padEnd(7)} ${item.summary}${item.chosen ? ` -> ${item.chosen}` : ""}${item.reasons.length ? `  [${item.reasons.join("; ")}]` : ""}`);
    }
  }
}
