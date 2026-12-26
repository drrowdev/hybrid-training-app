import { Fragment, type ReactNode } from "react";
import { authoredLoadDisplay } from "@hta/domain";
import type { PrescriptionItem } from "@hta/db";
import { collapseIdenticalSetItems, groupByMovementThenKind, isSupplementalOnlySection, isWarmupOnlySection, type PrescriptionMovementRow } from "@/lib/plan/prescription-grouping";
import { segmentSupersetRows, circuitNameOfRow } from "@/lib/plan/superset-grouping";
import { extractRoundCircuits, type RoundCircuit } from "@/lib/plan/circuit-rounds";
import { estimateSessionMinutes } from "@/lib/sessions/estimate-duration";
import { formatPrescriptionItem } from "@/lib/planner/archetypes";
import { splitPrescriptionChunks } from "@/lib/plan/prescription-chunks";
import { cardioPreviewRows } from "@/components/session/cardio-preview-rows";
import type { SwimWorkoutView } from "@/lib/swim/view-types";
import styles from "./Today.module.css";

function sameText(a: string | undefined, b: string | undefined) {
  return (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
}

function range(min: number, max: number) { return min === max ? String(min) : `${min}–${max}`; }

export function workoutDose(items: PrescriptionItem[]): { text: string; spoken: string } {
  const first = items[0];
  if (!first) return { text: "", spoken: "" };
  const sets = first.setRange ? range(first.setRange.min, first.setRange.max) : String(items.reduce((sum, item) => sum + (item.sets ?? 1), 0));
  const repItems = items.filter((item) => item.reps != null || item.repRange);
  let text: string;
  let spoken: string;
  if (repItems.length === items.length && items.every((item) => !item.holdSec && !item.bw && !item.isAmrap)) {
    const reps = range(Math.min(...repItems.map((item) => item.repRange?.min ?? item.reps!)),
      Math.max(...repItems.map((item) => item.repRange?.max ?? item.reps!)));
    text = `${sets} × ${reps}`;
    spoken = `${sets.replace("–", " to ")} ${sets === "1" ? "set" : "sets"} of ${reps.replace("–", " to ")} reps`;
  } else {
    text = collapseIdenticalSetItems(items).map((item) => {
      const formatted = formatPrescriptionItem(item);
      return item.isAmrap && item.reps != null ? `${formatted}+` : formatted;
    }).filter(Boolean).join(" · ");
    spoken = text.replaceAll("–", " to ").replaceAll("×", "by");
  }
  return { text, spoken };
}

export type WorkoutLoadContext = { oneRmByMovementId: Record<string, number>; bodyweightKg?: number };

function Row({ row, detailed = false, loadContext, onRemove }: {
  row: PrescriptionMovementRow; detailed?: boolean; loadContext?: WorkoutLoadContext; onRemove?: (movementId: string) => void;
}) {
  // The cue line already shows each item's note, so the dose must not repeat it.
  const dose = workoutDose(row.items.map(({ notes: _notes, ...item }) => item));
  const first = row.items[0];
  const authored = first?.meta?.authoredLoadRoundingKg === 2.5 && first.percentTm != null;
  const resolved = authored ? authoredLoadDisplay({ kind: "pct", value: first.percentTm! },
    { slug: first.movementSlug ?? "" }, loadContext?.oneRmByMovementId[first.movementId], loadContext?.bodyweightKg) : null;
  const load = resolved ? [first?.intensityLabel, resolved.text.includes("kg") ? resolved.text : null].filter(Boolean).join(" · ") : detailed && first ? [
    first.targetWeightKg != null ? `${first.targetWeightKg} kg` : null,
    first.intensityLabel ?? (first.percentTm != null ? `${first.percentTm}% TM` : null),
  ].filter(Boolean).join(" · ") : "";
  const value = [dose.text, load].filter(Boolean).join(" · ");
  const cue = [...new Set(row.items.flatMap((item) => item.notes ? [item.notes] : item.intensityCue ? [item.intensityCue] : []))].join(" ");
  const doseChunks = splitPrescriptionChunks(value).map((chunk, index) =>
    <Fragment key={index}>{index > 0 ? " · " : ""}<span data-prescription-chunk>{chunk}</span></Fragment>);
  const ariaDose = [dose.spoken, load].filter(Boolean).join(", ");
  if (onRemove && row.movementId) {
    const movementId = row.movementId;
    return <li className={`${styles.exercise} ${styles.editable}`} data-testid={`session-preview-movement-${row.rowKey}`}>
      <div>
        <span data-testid="prescription-name">{row.movementName}</span>
        <span className={styles.editDose} data-testid="prescription-value" aria-label={ariaDose}>{doseChunks}</span>
      </div>
      <button type="button" className={styles.remove} aria-label={`Remove ${row.movementName}`}
        data-testid={`remove-movement-${movementId}`} onClick={() => onRemove(movementId)}>×</button>
    </li>;
  }
  return <li className={styles.exercise} data-testid={`session-preview-movement-${row.rowKey}`}
    data-optional={detailed && first?.optional && !first.setRange ? "true" : undefined}>
    <div><span data-testid="prescription-name">{row.movementName}</span>{cue && <div className={styles.cue}>{cue}</div>}
      {detailed && first?.optional && !first.setRange && <div className={styles.cue}>Optional</div>}</div>
    <span className={styles.dose} data-testid="prescription-value" aria-label={ariaDose}>
      {doseChunks}
    </span>
  </li>;
}

function Group({ title, rows, minutes, detailed = false, loadContext, onRemove }: {
  title: string; rows: PrescriptionMovementRow[]; minutes?: number | null; detailed?: boolean; loadContext?: WorkoutLoadContext;
  onRemove?: (movementId: string) => void;
}) {
  if (!rows.length) return null;
  const renderRow = (row: PrescriptionMovementRow) => detailed
    ? collapseIdenticalSetItems(row.items).map((item, index) =>
      <Row key={`${row.rowKey}-${index}`} row={{ ...row, items: [item] }} detailed loadContext={loadContext} />)
    : <Row key={row.rowKey} row={row} loadContext={loadContext} onRemove={onRemove} />;
  return <section className={styles.group} data-testid={`session-preview-section-${title === "Warm-up rehab" || title === "Rehab" ? "rehab" : title === "Main lifts" ? "strength" : title.toLowerCase()}`}>
    <h3>{title}{minutes != null && <span>~{minutes} min</span>}</h3>
    {segmentSupersetRows(rows).map((segment) => segment.kind === "solo"
      ? <ul className={styles.rows} key={segment.row.rowKey}>{renderRow(segment.row)}</ul>
      : <div className={styles.superset} role="group" aria-label={circuitNameOfRow(segment.rows[0]!) ?? "Superset"}
        data-testid="superset-cluster" key={segment.groupId}>
        <div className={styles.supersetLabel}>{circuitNameOfRow(segment.rows[0]!) ?? "Superset"}</div>
        <ul className={styles.rows}>{segment.rows.map(renderRow)}</ul>
      </div>)}
  </section>;
}

function circuitStationValue(item: PrescriptionItem): string {
  if (item.kind.startsWith("cardio_")) {
    return item.cardioPlan?.segments?.[0]?.detail ??
      (item.durationMin != null ? `${item.durationMin} min` : "");
  }
  // Each station is one set per round, so "1 ×" would only add noise.
  const dose = workoutDose([{ ...item, notes: undefined }]).text.replace(/^1 × /, "");
  return [dose, item.targetWeightKg != null ? `${item.targetWeightKg} kg` : null].filter(Boolean).join(" · ");
}

function CircuitGroup({ circuit }: { circuit: RoundCircuit }) {
  return <section className={styles.group} data-testid="session-preview-section-circuit">
    <h3>{circuit.name || "Circuit"}<span>{circuit.rounds} {circuit.rounds === 1 ? "round" : "rounds"}</span></h3>
    <ul className={styles.rows}>
      {circuit.stations.map((item, index) => {
        const value = circuitStationValue(item);
        return <li className={styles.exercise} key={`${item.movementId}-${index}`}>
          <div><span data-testid="prescription-name">{item.movementName}</span>
            {item.notes && <div className={styles.cue}>{item.notes}</div>}</div>
          {value && <span className={styles.dose} data-testid="prescription-value">{value}</span>}
        </li>;
      })}
    </ul>
  </section>;
}

/** Position of an item in the prescription, so sections follow the order the lifter built. */
function itemRank(items: readonly PrescriptionItem[], item: PrescriptionItem): number {
  const exact = items.indexOf(item);
  const index = exact >= 0 ? exact : items.findIndex((other) => other.movementId === item.movementId &&
    other.meta?.authoredPartId === item.meta?.authoredPartId);
  return index < 0 ? Number.MAX_SAFE_INTEGER : index;
}

function partRank(items: readonly PrescriptionItem[], match: (partId: string) => boolean): number {
  const index = items.findIndex((item) => typeof item.meta?.authoredPartId === "string" && match(item.meta.authoredPartId));
  return index < 0 ? Number.MAX_SAFE_INTEGER : index;
}

export function WorkoutExercises({ items: prescribed, detailed = false, loadContext, onRemove }: {
  items: PrescriptionItem[]; detailed?: boolean; loadContext?: WorkoutLoadContext;
  /** Adds a remove control to each movement row (summary view only). */
  onRemove?: (movementId: string) => void;
}) {
  const note = prescribed.find((item) => typeof item.meta?.coachSessionNote === "string")?.meta?.coachSessionNote;
  // Issued ramps inherit the opening movement's metadata. Show the note once
  // and keep it out of set comparisons so a three-set lift stays one row.
  const items = typeof note === "string" ? prescribed.map((item) => {
    const duplicate = item.notes?.trim() === note;
    if (!duplicate && item.meta?.coachSessionNote !== note) return item;
    const meta = { ...item.meta };
    delete meta.coachSessionNote;
    return { ...item, meta, notes: duplicate ? undefined : item.notes };
  }) : prescribed;
  const { circuits, rest } = extractRoundCircuits(items);
  const groups = groupByMovementThenKind(rest);
  const authored = items.some((item) => typeof item.meta?.authoredPartId === "string");
  // A movement with only warm-up sets is a warm-up and not a main lift: it is under Warm-up, where the working lifts' own warm-up sets are in the detailed view.
  const rows = (supplemental: boolean) => groups.movements.filter((group) =>
    !isWarmupOnlySection(group) && isSupplementalOnlySection(group) === supplemental && (!detailed || group.sets.length > 0))
    .map((group) => ({ ...group, items: group.sets.length ? group.sets.map((set) => set.item) : group.warmups }));
  const rankOfRows = (list: PrescriptionMovementRow[]) => authored && list.length
    ? Math.min(...list.flatMap((row) => row.items).map((item) => itemRank(items, item)))
    : 0;
  const blocks: { rank: number; node: ReactNode }[] = [];
  const add = (rank: number, node: ReactNode) => blocks.push({ rank, node });
  add(rankOfRows(groups.rehab), <Group key="rehab" title={authored ? "Rehab" : "Warm-up rehab"} rows={groups.rehab}
    minutes={estimateSessionMinutes(groups.rehab.flatMap((row) => row.items))} detailed={detailed} />);
  if (detailed) {
    const warmups = groups.movements.filter((group) => group.warmups.length > 0).map((group) => ({ ...group, items: group.warmups }));
    add(rankOfRows(warmups), <Group key="warmup" title="Warm-up" rows={warmups} detailed />);
  } else {
    const drills = groups.movements.filter(isWarmupOnlySection).map((group) => ({ ...group, items: group.warmups }));
    add(rankOfRows(drills), <Group key="warmup" title="Warm-up" rows={drills} loadContext={loadContext} onRemove={onRemove} />);
  }
  const main = rows(false);
  const supplemental = rows(true);
  const accessories = [...groups.accessories, ...groups.hingeCompensations, ...groups.tendon];
  add(rankOfRows(main), <Group key="main" title="Main lifts" rows={main} detailed={detailed} loadContext={loadContext} onRemove={onRemove} />);
  add(rankOfRows(supplemental), <Group key="supplemental" title="Supplemental" rows={supplemental} detailed={detailed} loadContext={loadContext} onRemove={onRemove} />);
  add(rankOfRows(accessories), <Group key="accessories" title="Accessories" rows={accessories} detailed={detailed} loadContext={loadContext} onRemove={onRemove} />);
  for (const circuit of circuits) {
    add(authored ? partRank(items, (id) => id === circuit.partId || id.startsWith(`${circuit.partId}:`)) : 0,
      <CircuitGroup key={circuit.partId} circuit={circuit} />);
  }
  groups.cardio.forEach((item, index) => add(
    authored ? itemRank(items, item) : 0,
    <Fragment key={`cardio-${index}`}>{renderCardio(item)}</Fragment>,
  ));
  return <div className={styles.groups} data-testid={detailed ? "workout-detail-preview" : "today-hero-preview"}>
    {typeof note === "string" && <p className={styles.cardioCue} style={{ overflowWrap: "anywhere" }}>{note}</p>}
    {(authored ? [...blocks].sort((a, b) => a.rank - b.rank) : blocks).map((block) => block.node)}
  </div>;
}

function renderCardio(item: PrescriptionItem) {
      const plan = item.cardioPlan;
      const heading = item.movementName ?? "Conditioning";
      const segments = plan?.segments ?? [];
      const summary = plan && !sameText(plan.summary, heading) ? plan.summary : "";
      const effort = plan?.effort &&
        !sameText(plan.effort, heading) && !sameText(plan.effort, plan.summary) &&
        !segments.some((segment) => segment.detail.toLowerCase().includes(plan.effort.trim().toLowerCase()))
        ? plan.effort : "";
      return <section className={styles.group}>
      <h3>{heading}</h3>
      {plan ? <>
        {summary && <p className={styles.cardioCue}>{summary}</p>}
        <ul className={styles.rows}>
          {segments.map((segment, i) => sameText(segment.label, heading)
            ? <li className={styles.exercise} key={`segment-${i}`}><span>{segment.detail}</span></li>
            : <li className={styles.exercise} key={`segment-${i}`}>
              <span>{segment.label}</span><span className={styles.dose}>{segment.detail}</span>
            </li>)}
          {plan.stations?.map((station, i) => <li className={styles.exercise} key={`station-${i}`}>
            <span>{station.name}</span><span className={styles.dose}>{[station.load, station.target].filter(Boolean).join(" · ")}</span>
          </li>)}
        </ul>
        {effort && <p className={styles.cardioCue}>{effort}</p>}
      </> : <>
        {item.notes && <p className={styles.cardioCue}>{item.notes}</p>}
        <ul className={styles.rows}>{cardioPreviewRows(item).map((row) => <li className={styles.exercise} key={row.label}>
          <span>{row.label}</span><span className={styles.dose}>{row.value}</span>
        </li>)}</ul>
      </>}
    </section>;
}

export function SwimExercises({ steps }: { steps: SwimWorkoutView["steps"] }) {
  return <div className={styles.groups}>{[...new Set(steps.map((step) => step.section))].map((section) =>
    <section className={styles.group} key={section}><h3>{section}</h3><ul className={styles.rows}>
      {steps.filter((step) => step.section === section).map((step) => <li key={step.id} className={styles.exercise}>
        <div>{step.detail}<div className={styles.cue}>{[step.effort, step.rest, step.pace].filter(Boolean).join(" · ")}</div></div>
        <span className={styles.dose}>{step.title}</span>
      </li>)}
    </ul></section>)}</div>;
}
