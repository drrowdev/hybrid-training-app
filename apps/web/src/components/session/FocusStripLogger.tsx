"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  attributionInputForGroup,
  attributionInputsForGroups,
  movementGroupKey,
  type MovementGroup,
} from "@/lib/sessions/movement-grouping";
import {
  buildLoggedSetAttribution,
  groupOwnsLoggedSet,
} from "@/lib/sessions/movement-attribution";
import { bucketForGroup } from "@/lib/sessions/movement-summary";
import { summariseGroupForHeader } from "@/lib/sessions/movement-summary";
import type { LastSetHint, LoggedSet } from "./SessionLogClient";
import type { FocusLoggedSet } from "./MovementFocusView";
import { MovementFocusView } from "./MovementFocusView";
import { LastSetHintRow } from "./MovementCard";
import { SwapMovementModal, type ConfirmedMovementSwap } from "./SwapMovementModal";
import { withConfirmedMovementSwap } from "@/lib/sessions/movement-grouping";
import { cardioRoundLogMode, roundTimeStation } from "@/lib/plan/circuit-rounds";
import { isLoadedStationSlug } from "@/lib/cardio/loaded-station";
import {
  MovementNavigatorSheet,
  buildNavigatorEntries,
} from "./MovementNavigatorSheet";
import { MovementHowToButton } from "./MovementHowToButton";
import { MovementHistoryButton } from "./MovementHistory";
import type { PlateInventoryItem } from "./plate-math";
import {
  buildLinkedCircuitByMovementId,
  circuitMembersFor,
  circuitRoundFor,
  circuitSuppressesRest,
  firstOpenMovementId,
  isCircuitItemIndex,
  nextOpenItemIndex,
} from "@/lib/sessions/linked-circuit";
import {
  nextMovementAfterSave,
  nextOpenMovement,
  resolveInitialActiveKey,
} from "@/lib/sessions/focus-advance";
import { hapticTick } from "@/lib/feedback";
import { SKIP_REASONS, type SkipReason } from "@/lib/sessions/skip-reasons";
import type {
  addStrengthSet,
  updateStrengthSetInline,
} from "@/lib/sessions/actions";
import { readResume, writeResume } from "@/lib/sessions/session-resume";
import { CardioLogForm } from "./CardioLogForm";
import { CardioPlanView } from "./CardioPlanView";
import { SessionDock } from "./SessionDock";
import { useSessionLoggingState } from "./SessionLoggingState";
import type { logCardioSession } from "@/lib/sessions/actions";
import Link from "next/link";
import { FinishSessionBar } from "./FinishSessionBar";

export type FocusStripLoggerProps = {
  preserveOrder?: boolean;
  authoredCardio?: {
    units: "metric" | "imperial";
    action: typeof logCardioSession;
    logs: { id: string; blockIndex: number; durationSec: number }[];
  };
  sessionId: string;
  groups: MovementGroup[];
  setsByMovement: ReadonlyMap<string, LoggedSet[]>;
  tmBySlug: Record<string, number>;
  oneRmBySlug: Record<string, number>;
  loggedItemIndices: ReadonlySet<number>;
  skippedItemIndices?: ReadonlySet<number>;
  loggedSetIdByItemIndex: Readonly<Record<number, string>>;
  /**
   * ALL logged set ids per prescription item index. `loggedSetIdByItemIndex` is
   * first-only (it is the "edit this entry" link target) and therefore cannot
   * carry the 2nd+ row at an index; attribution needs the complete map or those
   * rows fall back to a movement match and vanish the moment a swap retargets
   * the item. Optional — falls back to the first-only map when omitted.
   */
  loggedSetIdsByItemIndex?: Readonly<Record<number, ReadonlyArray<string>>>;
  priorBests: Record<
    string,
    { heaviestWeight: number | null; bestE1rm: number | null }
  >;
  lastSetHints?: Readonly<Record<string, LastSetHint>>;
  reorderableMovementIds?: readonly string[];
  onReorderMovements?: (movementIds: string[]) => void;
  addStrengthSet: typeof addStrengthSet;
  updateStrengthSet: typeof updateStrengthSetInline;
  onSetDeleted?: (setId: string) => void;
  hapticsEnabled: boolean;
  timerSoundEnabled: boolean;
  restTimerEnabled: boolean;
  barbellKg?: number;
  trapBarKg?: number;
  safetyBarKg?: number;
  plateInventory?: PlateInventoryItem[];
  preferStandardLbPlates?: boolean;
  bwGateStateByFamily?: Readonly<
    Record<
      string,
      {
        weeksAtNode: number;
        weeksRequired: number;
        tutAccumulated: number;
        tutRequired: number;
        recentOverCompleted: boolean;
      }
    >
  >;
  bodyweightMovementIds?: ReadonlySet<string>;
  /** Movement ids whose max includes bodyweight (weighted pull-ups / dips). */
  systemLoadMovementIds?: ReadonlySet<string>;
  /** The lifter's bodyweight (kg) — resolves a system-load percentage. */
  bodyweightKg?: number | null;
  /** movementId → catalog `movements.equipment` tag; sizes the ± weight stepper. */
  equipmentByMovementId?: ReadonlyMap<string, string | null>;
};

type SwapTarget = ConfirmedMovementSwap;

export function reconcileConfirmedSwaps(
  previous: Readonly<Record<string, SwapTarget>>,
  groups: readonly Pick<MovementGroup, "groupKey" | "movementId">[],
): Record<string, SwapTarget> {
  let next: Record<string, SwapTarget> | null = null;
  for (const [originalId, replacement] of Object.entries(previous)) {
    const originalStillPresent = groups.some(
      (group) => movementGroupKey(group) === originalId,
    );
    const replacementPresent = groups.some(
      (group) => group.movementId === replacement.id,
    );
    if (!originalStillPresent && replacementPresent) {
      next ??= { ...previous };
      delete next[originalId];
    }
  }
  return next ?? previous;
}

function requiredIndices(group: MovementGroup): number[] {
  return group.itemIndices.filter((_, slot) => !group.items[slot]?.optional);
}

function optionalIndices(group: MovementGroup): number[] {
  return group.itemIndices.filter((_, slot) => group.items[slot]?.optional);
}

function coveredCount(
  indices: readonly number[],
  loggedItemIndices: ReadonlySet<number>,
): number {
  return indices.filter((index) => loggedItemIndices.has(index)).length;
}

export type FocusSectionKey = "rehab" | "main" | "supplemental" | "accessories";

/**
 * Which navigator section a movement belongs to.
 *
 * `supplemental` used to be folded into `main`, which meant back-off work —
 * one of the three things users explicitly think in terms of — was never
 * addressable. It is its own section now.
 */
export function focusSectionFor(group: MovementGroup): FocusSectionKey {
  if (group.items.every((item) => item.meta?.rehab === true)) return "rehab";
  const bucket = bucketForGroup(group);
  if (bucket === "main") return "main";
  if (bucket === "supplemental") return "supplemental";
  return "accessories";
}

const FOCUS_SECTION_LABEL: Record<FocusSectionKey, string> = {
  rehab: "Rehab",
  main: "Main",
  supplemental: "Supplemental",
  accessories: "Accessories",
};

function focusSets(sets: LoggedSet[]): FocusLoggedSet[] {
  return sets.map((set) => ({
    id: set.id,
    movementId: set.movement.id,
    weightKg: set.weight_kg == null ? null : Number(set.weight_kg),
    externalLoadKg:
      set.external_load_kg == null ? null : Number(set.external_load_kg),
    reps: set.reps,
    distanceM: set.distance_m ?? null,
    durationSec: set.duration_sec ?? null,
    rpe: set.rpe == null ? null : Number(set.rpe),
    skipped: set.skipped ?? false,
    skipReason:
      (set.skip_reason as FocusLoggedSet["skipReason"] | null | undefined) ??
      null,
  }));
}

export function FocusStripLogger({
  sessionId,
  groups,
  setsByMovement,
  tmBySlug,
  oneRmBySlug,
  loggedItemIndices,
  skippedItemIndices,
  loggedSetIdByItemIndex,
  loggedSetIdsByItemIndex,
  priorBests,
  lastSetHints = {},
  reorderableMovementIds,
  onReorderMovements,
  addStrengthSet,
  updateStrengthSet,
  onSetDeleted,
  hapticsEnabled,
  timerSoundEnabled,
  restTimerEnabled,
  barbellKg,
  trapBarKg,
  safetyBarKg,
  plateInventory,
  preferStandardLbPlates,
  bwGateStateByFamily,
  bodyweightMovementIds,
  systemLoadMovementIds,
  bodyweightKg,
  equipmentByMovementId,
  preserveOrder = false,
  authoredCardio,
}: FocusStripLoggerProps) {
  const router = useRouter();
  const loggingState = useSessionLoggingState();
  const coveredIndices = useMemo(() => {
    const covered = new Set(loggedItemIndices);
    for (const log of authoredCardio?.logs ?? []) covered.add(log.blockIndex - 1);
    for (const index of loggingState?.loggedCardioItemIndices ?? []) covered.add(index);
    return covered;
  }, [loggedItemIndices, authoredCardio?.logs, loggingState?.loggedCardioItemIndices]);
  const linkedCircuitByMovementId = useMemo(
    () => buildLinkedCircuitByMovementId(groups),
    [groups],
  );
  const firstOpenId = useMemo(() => {
    return firstOpenMovementId(
      groups,
      linkedCircuitByMovementId,
      coveredIndices,
    );
  }, [groups, linkedCircuitByMovementId, coveredIndices]);
  // Resume state records which movement the lifter was actually on. Without
  // this, the strip always opens on `firstOpenId` — mounting the FIRST open
  // movement (A) even when the lifter was mid-set on a LATER one (B) — and
  // `MovementFocusView`'s own persist effect then immediately overwrites the
  // resume snapshot with A's cursor/draft/rest timer, destroying B's before
  // the lifter can even see it restored. `readResume` already enforces the
  // six-hour expiry and the session-id match; the extra `groups.some(...)`
  // guard rejects a stale/foreign key (e.g. a movement removed by a swap)
  // that no longer exists in this workout.
  //
  // The initial state must be `firstOpenId` on BOTH the server render and
  // the client's first (pre-hydration) render — reading `localStorage`
  // inside this `useState` initializer would make the CLIENT's very first
  // render return the resumed key while the server (no `window`) always
  // falls back to `firstOpenId`, a server/client markup mismatch React must
  // silently discard. Resume is instead applied via the one-shot effect
  // below, which only runs after hydration has committed the SSR-identical
  // markup — the standard-safe place for client-only initial state that
  // must differ from what the server rendered.
  const [activeId, setActiveId] = useState<string>(firstOpenId);
  const [lastStrengthKey, setLastStrengthKey] = useState(firstOpenId);
  const activeIdRef = useRef(activeId);
  useEffect(() => { activeIdRef.current = activeId; }, [activeId]);
  // Gates `MovementFocusView`'s own resume restoration (cursor/draft/rest)
  // and its draft-persistence effect: both must wait until this one-shot
  // resume application below has run, or a persist firing on the FIRST
  // (pre-resume) render — mounted on `firstOpenId`, not yet the resumed
  // movement — would overwrite the very resume snapshot we're about to read.
  const [resumeReady, setResumeReady] = useState(false);
  const resumeAppliedRef = useRef(false);
  const [declinedOptionalIds, setDeclinedOptionalIds] = useState<Set<string>>(
    () => new Set(),
  );
  useEffect(() => {
    if (resumeAppliedRef.current) return;
    resumeAppliedRef.current = true;
    const saved = readResume(sessionId);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot, client-only application of resume state; see the comment above `activeId`
    if (preserveOrder && saved?.declinedOptionalKeys) setDeclinedOptionalIds(new Set(saved.declinedOptionalKeys));
    const resolved = resolveInitialActiveKey(groups, firstOpenId, saved?.activeKey, saved?.cursor, coveredIndices);
    if (resolved !== firstOpenId) {
      setActiveId(resolved);
    }
    setResumeReady(true);
    // Mount-only: this is a ONE-SHOT application of whatever resume state
    // existed when the strip first mounted; re-running on every
    // groups/firstOpenId change would fight the lifter's live navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!preserveOrder || !resumeReady) return;
    const saved = readResume(sessionId);
    writeResume({ ...saved, sessionId, declinedOptionalKeys: [...declinedOptionalIds] });
  }, [preserveOrder, resumeReady, sessionId, declinedOptionalIds]);
  const [swapOpen, setSwapOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [roundPrompt, setRoundPrompt] = useState<
    { index: number; round: number; name: string } | null
  >(null);
  const [skipRehabOpen, setSkipRehabOpen] = useState(false);
  const [skipRehabPending, setSkipRehabPending] = useState(false);
  const [skipRehabError, setSkipRehabError] = useState<string | null>(null);
  const [swapped, setSwapped] = useState<Record<string, SwapTarget>>({});
  const allLoggedSets = useMemo(
    () => Array.from(setsByMovement.values()).flatMap((sets) => sets),
    [setsByMovement],
  );
  const focusLoggedSets = useMemo(
    () => focusSets(allLoggedSets),
    [allLoggedSets],
  );
  // Canonical logged-set attribution (plan §6.9 — `lib/sessions/movement-attribution`).
  const setIdsByItemIndex = useMemo(
    () =>
      loggedSetIdsByItemIndex ??
      Object.fromEntries(
        Object.entries(loggedSetIdByItemIndex).map(([index, id]) => [index, [id]]),
      ),
    [loggedSetIdsByItemIndex, loggedSetIdByItemIndex],
  );
  const attribution = useMemo(
    () =>
      buildLoggedSetAttribution(
        attributionInputsForGroups(groups),
        setIdsByItemIndex,
      ),
    [groups, setIdsByItemIndex],
  );

  useEffect(() => {
    if (groups.some((group) => movementGroupKey(group) === activeId)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- keep active queue item valid when a swap/revalidation replaces groups
    setActiveId(firstOpenId);
  }, [activeId, firstOpenId, groups]);
  useEffect(() => {
    // Drop an optimistic swap as soon as the refreshed prescription reflects it.
    // Otherwise an A → B → A sequence can reapply the stale A → B override.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reconcile temporary swap paint with the authoritative refreshed groups
    setSwapped((previous) => reconcileConfirmedSwaps(previous, groups));
  }, [groups]);

  const selectedGroup =
    groups.find((group) => movementGroupKey(group) === activeId) ?? groups[0];
  const cardioItem = selectedGroup?.items[0]?.kind.startsWith("cardio_") ? selectedGroup.items[0] : null;
  if (selectedGroup && !cardioItem && lastStrengthKey !== movementGroupKey(selectedGroup)) {
    setLastStrengthKey(movementGroupKey(selectedGroup));
  }
  const activeOriginal = cardioItem
    ? groups.find((group) => movementGroupKey(group) === lastStrengthKey) ?? selectedGroup
    : selectedGroup;
  if (!activeOriginal) return null;
  const activeOriginalKey = movementGroupKey(activeOriginal);
  const activeSwap = swapped[activeOriginalKey];
  const activeGroup = activeSwap
    ? withConfirmedMovementSwap(activeOriginal, activeSwap)
    : activeOriginal;
  const activeLoggedSets = focusLoggedSets.filter((set) =>
    groupOwnsLoggedSet(attribution, attributionInputForGroup(activeOriginal), {
      id: set.id,
      movementId: set.movementId,
    }),
  );

  const activeRequired = requiredIndices(activeOriginal);
  const activeOptional = optionalIndices(activeOriginal);
  const requiredDone =
    coveredCount(activeRequired, loggedItemIndices) === activeRequired.length;
  const optionalOpen = activeOptional.filter(
    (index) => !loggedItemIndices.has(index),
  );
  const declinedOptional = declinedOptionalIds.has(activeOriginalKey);
  const activeCircuit = linkedCircuitByMovementId.get(
    activeOriginalKey,
  );
  // The set the user is about to log. Circuit membership is per-SET, so the cue
  // and the rest behaviour must key off this slot rather than the movement:
  // a warm-up, or a set past the group's round count, is ordinary solo work
  // even though the movement itself is part of a link.
  const activeNextItemIndex = nextOpenItemIndex(
    activeOriginal,
    loggedItemIndices,
  );
  const activeSlotInCircuit =
    activeNextItemIndex != null &&
    isCircuitItemIndex(activeOriginal, activeCircuit, activeNextItemIndex);
  const activeCircuitMembers =
    activeCircuit && activeSlotInCircuit
      ? circuitMembersFor(
          activeOriginalKey,
          groups,
          linkedCircuitByMovementId,
        )
      : [];
  const activeCircuitRound =
    activeCircuit && activeSlotInCircuit
      ? circuitRoundFor(activeOriginal, activeCircuit, loggedItemIndices)
      : null;

  const totalRequired = groups.reduce(
    (sum, group) => sum + requiredIndices(group).length,
    0,
  );
  const totalRequiredDone = groups.reduce(
    (sum, group) =>
      sum + coveredCount(requiredIndices(group), coveredIndices),
    0,
  );

  // Rows for the navigator sheet. Progress counts optional slots too, so the
  // "3/6" a user sees matches the dot strip on the card.
  const navigatorEntries = buildNavigatorEntries({
    groups,
    sectionFor: focusSectionFor,
    progressFor: (group) => {
      const required = requiredIndices(group);
      const optional = optionalIndices(group);
      const all = [...required, ...optional];
      return {
        done: coveredCount(all, coveredIndices),
        total: all.length,
        settled:
          coveredCount(required, coveredIndices) === required.length &&
          (optional.every((index) => coveredIndices.has(index)) ||
            declinedOptionalIds.has(movementGroupKey(group))),
      };
    },
    tmBySlug,
    oneRmBySlug,
    supersetByMovementId: linkedCircuitByMovementId,
  });
  const sectionSummaries = ([
    "rehab",
    "main",
    "supplemental",
    "accessories",
  ] as const).flatMap((key) => {
    const sectionGroups = groups.filter(
      (group) => focusSectionFor(group) === key,
    );
    if (sectionGroups.length === 0) return [];
    const indices = sectionGroups.flatMap((group) => group.itemIndices);
    return [
      {
        key,
        label: FOCUS_SECTION_LABEL[key],
        groups: sectionGroups,
        done: coveredCount(indices, loggedItemIndices),
        total: indices.length,
      },
    ];
  });

  const advance = (
    declinedIds = declinedOptionalIds,
    covered = coveredIndices,
  ) => {
    const next = nextOpenMovement(groups, activeId, covered, declinedIds);
    if (next) setActiveId(next);
  };

  const role = bucketForGroup(activeOriginal);
  const selectedKey = movementGroupKey(selectedGroup!);
  const cardioIndex = selectedGroup!.itemIndices[0]!;
  const cardioLog = authoredCardio?.logs.find((log) => log.blockIndex === cardioIndex + 1);
  const nextOpenKey = nextOpenMovement(groups, activeId, coveredIndices, declinedOptionalIds);
  const finish = preserveOrder && nextOpenKey == null
    ? <div style={{ flex: 1 }}><FinishSessionBar sessionId={sessionId} variant="banner" authored disabled={!loggingState?.hasStrengthSets && !loggingState?.hasCardioLogs} testId="finish-stickybar" /></div>
    : undefined;
  const dockAccessory = (
    <button type="button" className="cp-btn cp-dock-accessory" data-testid="movement-navigator-open"
      onClick={() => setNavOpen(true)} aria-haspopup="dialog" aria-expanded={navOpen}
      style={{ display: "grid", placeItems: "center", gap: 1, lineHeight: 1.1, padding: "6px 8px" }}>
      <span aria-hidden="true" style={{ fontSize: 17 }}>☰</span>
      <span style={{ fontSize: 12, fontWeight: 650 }}>Moves</span>
      <span className="mono" style={{ fontSize: 12, color: "var(--cp-text-muted)" }}>
        {Math.max(0, totalRequired - totalRequiredDone)} left
      </span>
    </button>
  );
  const isRehabGroup = activeOriginal.items.every(
    (item) => item.meta?.rehab === true,
  );
  const currentSection = focusSectionFor(activeOriginal);
  const hasEmbeddedRehab =
    sectionSummaries.some((section) => section.key === "rehab") &&
    sectionSummaries.some((section) => section.key !== "rehab");
  const remainingRehab = groups.flatMap((group) =>
    focusSectionFor(group) === "rehab"
      ? group.itemIndices
          .map((itemIndex, slot) => ({
            itemIndex,
            movementId: group.movementId,
            kind: group.items[slot]?.kind ?? "tendon",
          }))
          .filter(({ itemIndex }) => !loggedItemIndices.has(itemIndex))
      : [],
  );
  const roleLabel =
    isRehabGroup
      ? hasEmbeddedRehab && !preserveOrder
        ? "Rehab · during warm-up"
        : "Rehab"
      : role === "main"
      ? "Main lift"
      : role === "supplemental"
        ? "Supplemental"
        : role === "accessory"
          ? activeOriginal.items.every((item) => item.kind === "warmup") ? "Warm-up" : "Accessory"
          : "Movement";
  const tmKg = activeSwap?.loadContext
    ? activeSwap.loadContext.tmKg ?? undefined
    : activeGroup.movementSlug
    ? tmBySlug[activeGroup.movementSlug]
    : undefined;
  const oneRmKg = activeSwap?.loadContext
    ? activeSwap.loadContext.oneRmKg ?? undefined
    : activeGroup.movementSlug
    ? oneRmBySlug[activeGroup.movementSlug]
    : undefined;
  const targetSummary = summariseGroupForHeader(
    activeGroup,
    [],
    tmKg,
    oneRmKg != null && tmKg != null && Math.abs(tmKg - oneRmKg) < 0.001
      ? "1RM"
      : "TM",
  );
  const sessionNote = groups.flatMap((group) => group.items)
    .find((item) => typeof item.meta?.coachSessionNote === "string")?.meta?.coachSessionNote;
  const skipRemainingRehab = async (reason: SkipReason) => {
    if (skipRehabPending || remainingRehab.length === 0) return;
    setSkipRehabPending(true);
    setSkipRehabError(null);
    try {
      for (const item of remainingRehab) {
        const formData = new FormData();
        formData.set("sessionId", sessionId);
        formData.set("movementId", item.movementId);
        formData.set("setKind", item.kind);
        formData.set("weightKg", "0");
        formData.set("reps", "0");
        formData.set("prescriptionItemIndex", String(item.itemIndex));
        formData.set("skipped", "true");
        formData.set("skipReason", reason);
        const result = await addStrengthSet(formData);
        if (result?.error) {
          setSkipRehabError(result.error);
          return;
        }
      }
      hapticTick(hapticsEnabled);
      setSkipRehabOpen(false);
      if (preserveOrder) {
        if (activeIdRef.current !== activeId) return;
        const covered = new Set(coveredIndices);
        for (const item of remainingRehab) covered.add(item.itemIndex);
        advance(declinedOptionalIds, covered);
        return;
      }
      const nextSection = sectionSummaries.find(
        (section) => section.key !== "rehab",
      );
      const nextGroup =
        nextSection?.groups.find((group) =>
          requiredIndices(group).some(
            (index) => !loggedItemIndices.has(index),
          ),
        ) ?? nextSection?.groups[0];
      if (nextGroup) setActiveId(movementGroupKey(nextGroup));
    } finally {
      setSkipRehabPending(false);
    }
  };

  return (
    <section
      data-testid="focus-strip-logger"
      style={{ display: "grid", gap: 12, maxWidth: 560, marginInline: "auto" }}
    >
      {typeof sessionNote === "string" && (
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, overflowWrap: "anywhere" }}>{sessionNote}</p>
      )}
      {/* Compact, passive progress line. The old chrome here — an uppercase
          "WORKOUT PROGRESS" kicker, a row of section chips that only existed
          on rehab days, a full-width "Skip remaining rehab" panel and a
          clipped horizontal movement queue — consumed 294–375px before the
          movement name was even visible. Navigation now lives in the
          navigator sheet, opened from the dock. */}
      <div
        data-testid="focus-strip-progress"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          fontSize: 13,
          color: "var(--cp-text-muted)",
        }}
      >
        <span>
          <span style={{ color: "var(--cp-text)", fontWeight: 650 }}>
            {totalRequiredDone}/{totalRequired}
          </span>{" "}
          {preserveOrder ? "steps logged" : "sets logged"}
        </span>
        {remainingRehab.length > 0 && currentSection === "rehab" && (
          <span style={{ color: "var(--cp-warning)", fontWeight: 600 }}>
            {remainingRehab.length} rehab left
          </span>
        )}
      </div>

      {roundPrompt && authoredCardio && (() => {
        const station = groups.flatMap((group) => group.items.map((item, slot) => ({ item, index: group.itemIndices[slot]! })))
          .find((entry) => entry.index === roundPrompt.index)?.item;
        if (!station) return null;
        return (
          <div className="cp-card" style={{ padding: 16, display: "grid", gap: 12 }} data-testid="focus-strip-round-time">
            <div>
              <h2 style={{ margin: 0, fontSize: 24, letterSpacing: "-0.025em" }}>Round {roundPrompt.round}</h2>
              <div style={{ marginTop: 3, color: "var(--cp-text-muted)", fontSize: 12 }}>{roundPrompt.name}</div>
            </div>
            <CardioLogForm key={`round-${roundPrompt.index}-${roundPrompt.round}`} sessionId={sessionId}
              prescriptionItemIndex={roundPrompt.index} prescribedDurationMin={null} roundMode="round"
              movementId={station.movementId}
              modality={typeof station.meta?.modality === "string" ? station.meta.modality : "other"}
              units={authoredCardio.units} action={authoredCardio.action} dockAccessory={dockAccessory}
              onSaved={() => setRoundPrompt(null)} />
            <button type="button" className="cp-link" data-testid="focus-strip-round-time-skip"
              onClick={() => setRoundPrompt(null)} style={{ justifySelf: "start", minHeight: 44 }}>
              Skip
            </button>
          </div>
        );
      })()}

      <div
        className="cp-card"
        style={{ padding: 16, display: roundPrompt ? "none" : "grid", gap: 12 }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
              <h2
                style={{
                  margin: 0,
                  fontSize: 24,
                  letterSpacing: "-0.025em",
                }}
              >
                {cardioItem ? selectedGroup!.movementName : activeGroup.movementName}
              </h2>
              {!cardioItem && <MovementHowToButton
                movementId={activeGroup.movementId}
                displayName={activeGroup.movementName}
              />}
            </div>
            <div
              style={{
                marginTop: 3,
                color: "var(--cp-text-muted)",
                fontSize: 12,
              }}
            >
              {cardioItem ? "Cardio" : roleLabel}
              {!cardioItem && targetSummary ? ` · ${targetSummary}` : ""}
            </div>
          </div>
          <MovementHistoryButton
            movementId={cardioItem ? cardioItem.movementId : activeGroup.movementId}
            displayName={cardioItem ? selectedGroup!.movementName : activeGroup.movementName}
            excludeSessionId={sessionId}
          />
          {!cardioItem && <button
            type="button"
            onClick={() => setSwapOpen(true)}
            aria-label={`Swap ${activeGroup.movementName}`}
            data-testid="focus-strip-swap"
            style={{
              width: 44,
              height: 44,
              borderRadius: "50%",
              border: "1px solid var(--cp-border)",
              background: "var(--cp-surface)",
              color: "var(--cp-text-muted)",
              fontSize: 18,
              cursor: "pointer",
              flex: "0 0 auto",
            }}
          >
            ⇄
          </button>}
        </div>

        {cardioItem && authoredCardio && (
          <>
            {cardioItem.cardioPlan && <CardioPlanView plan={cardioItem.cardioPlan} hideSummary={cardioItem.cardioPlan.summary === selectedGroup!.movementName} />}
            {coveredIndices.has(cardioIndex) ? (
              <SessionDock accessory={dockAccessory} primary={
                <div style={{ display: "flex", flex: 1, gap: 12, alignItems: "center" }}>
                  {cardioLog && <Link href={`/app/sessions/${sessionId}/cardio/${cardioLog.id}/edit`}>Edit cardio</Link>}
                  {finish ?? <button type="button" className="cp-btn primary" style={{ flex: 1, minHeight: 56 }} onClick={() => advance()}>Next movement</button>}
                </div>
              } />
            ) : <CardioLogForm key={selectedKey} sessionId={sessionId}
              prescriptionItemIndex={cardioIndex} prescribedDurationMin={cardioItem.durationMin ?? null}
              roundMode={cardioRoundLogMode(cardioItem, groups.flatMap((group) => group.items))}
              loadedStation={isLoadedStationSlug(cardioItem.movementSlug)}
              movementId={cardioItem.movementId}
              modality={typeof cardioItem.meta?.modality === "string" ? cardioItem.meta.modality : "other"}
              units={authoredCardio.units} action={authoredCardio.action} dockAccessory={dockAccessory} resumeKey={selectedKey}
              onSaved={() => {
                if (activeIdRef.current !== selectedKey) return;
                const projected = new Set(coveredIndices);
                projected.add(cardioIndex);
                advance(declinedOptionalIds, projected);
              }} />}
          </>
        )}
        <div hidden={!!cardioItem}>
        {declinedOptional ? (
          <div
            data-testid="focus-strip-optional-declined"
            style={{
              display: "grid",
              gap: 10,
              padding: 16,
              borderRadius: 12,
              background: "var(--cp-surface-soft)",
              border: "1px solid var(--cp-border)",
            }}
          >
            <div>
              <strong>Optional sets declined</strong>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="cp-btn"
                data-testid="focus-strip-reopen-optional"
                onClick={() =>
                  setDeclinedOptionalIds((previous) => {
                    const next = new Set(previous);
                    next.delete(activeOriginalKey);
                    return next;
                  })
                }
              >
                Reopen optional sets
              </button>
              <button
                type="button"
                className="cp-btn primary"
                onClick={() => advance()}
              >
                Next movement
              </button>
            </div>
            {preserveOrder && <SessionDock active={!cardioItem} primary={finish ?? <button type="button" className="cp-btn primary cp-dock-cta" onClick={() => advance()}>Next movement</button>} accessory={dockAccessory} />}
          </div>
        ) : (
          <>
           {activeCircuit && activeCircuitRound != null && (
             <div
               data-testid="focus-strip-circuit-cue"
               style={{
                 padding: "8px 10px",
                 borderRadius: 10,
                 border: "1px solid var(--cp-border)",
                 background: "var(--cp-surface-soft)",
                 color: "var(--cp-text-muted)",
                 fontSize: 12,
                 lineHeight: 1.45,
               }}
             >
               <div>
                 <strong style={{ color: "var(--cp-text)" }}>
                   {activeCircuit.name}
                 </strong>
                 {" · "}Round {activeCircuitRound} of {activeCircuit.rounds}
                 {" · "}Movement {activeCircuit.position + 1} of{" "}
                 {activeCircuit.size}
               </div>
               <div>
                 {activeCircuitMembers
                   .map((member) => member.movementName)
                   .join(" → ")}
               </div>
             </div>
           )}
           {role === "accessory" && (
             <LastSetHintRow
               hint={lastSetHints[activeGroup.movementId]}
               label={activeGroup.movementName}
             />
           )}
            <MovementFocusView
              sessionId={sessionId}
              group={activeGroup}
              tmKg={tmKg}
              bodyweightKg={bodyweightKg ?? undefined}
              isSystemLoad={
                activeSwap?.loadContext?.isSystemLoad ?? systemLoadMovementIds?.has(activeGroup.movementId) ?? false
              }
              oneRmKg={oneRmKg}
              loggedItemIndices={loggedItemIndices}
              skippedItemIndices={skippedItemIndices}
              loggedSetIdByItemIndex={loggedSetIdByItemIndex}
              loggedSets={activeLoggedSets}
              priorBest={priorBests[activeGroup.movementId]}
              lastSetHint={lastSetHints[activeGroup.movementId] ?? null}
              addStrengthSet={addStrengthSet}
              updateStrengthSet={updateStrengthSet}
              hapticsEnabled={hapticsEnabled}
              timerSoundEnabled={timerSoundEnabled}
              restTimerEnabled={restTimerEnabled}
              barbellKg={barbellKg}
              trapBarKg={trapBarKg}
              safetyBarKg={safetyBarKg}
              plateInventory={plateInventory}
              preferStandardLbPlates={preferStandardLbPlates}
              bwGateStateByFamily={bwGateStateByFamily}
              bodyweightCapable={
                activeSwap?.loadContext?.bodyweightCapable ?? bodyweightMovementIds?.has(activeGroup.movementId) ?? false
              }
              equipmentTag={
                equipmentByMovementId?.get(activeGroup.movementId) ?? null
              }
              suppressRestForItemIndex={(itemIndex) =>
                circuitSuppressesRest(activeOriginal, activeCircuit, itemIndex)
              }
              onExitEdit={() => advance()}
              onSetDeleted={onSetDeleted}
              focusStrip
              resumeReady={resumeReady && !cardioItem}
              active={!cardioItem}
              preserveDrafts={preserveOrder}
              waitForSave={preserveOrder}
              dockAccessory={dockAccessory}
              dockPrimary={finish}
              onSaved={({ coveredIndices: savedIndices }) => {
                if (activeIdRef.current !== activeId) return;
                const projected = new Set(coveredIndices);
                for (const index of savedIndices) projected.add(index);
                const next = nextMovementAfterSave({
                  groups,
                  activeKey: activeId,
                  covered: projected,
                  declined: declinedOptionalIds,
                  circuitId: activeCircuit?.id ?? null,
                  circuits: linkedCircuitByMovementId,
                });
                if (next) setActiveId(next);
                if (!authoredCardio) return;
                const entries = groups.flatMap((group) =>
                  group.items.map((item, slot) => ({ item, index: group.itemIndices[slot]! })));
                for (const index of savedIndices) {
                  const closing = roundTimeStation(entries, index);
                  const timed = closing && authoredCardio.logs.some(
                    (log) => log.blockIndex === closing.index + 1 && log.durationSec > 1);
                  if (closing && !timed) {
                    setRoundPrompt(closing);
                    break;
                  }
                }
              }}
            />
            {requiredDone && optionalOpen.length > 0 && (
              <button
                type="button"
                className="cp-btn"
                data-testid="focus-strip-end-movement"
                onClick={() => {
                  const next = new Set(declinedOptionalIds);
                  next.add(activeOriginalKey);
                  setDeclinedOptionalIds(next);
                  advance(next);
                }}
                style={{ width: "100%", minHeight: 44 }}
              >
                End movement
              </button>
            )}
          </>
        )}
        </div>
      </div>

      {/* Secondary, low-frequency session controls. These used to sit ABOVE
          the logging card and pushed the primary action off the fold; a
          "skip" action was the loudest element on the screen. They live
          below the card now — still one scroll away, no longer competing
          with the thing you opened the page to do. */}
      {!cardioItem && currentSection === "rehab" && remainingRehab.length > 0 && (
        <div
          data-testid="focus-strip-skip-rehab"
          style={{
            display: "grid",
            gap: 8,
            padding: 10,
            border: "1px solid var(--cp-border)",
            borderRadius: 10,
            background: "var(--cp-surface)",
          }}
        >
          <button
            type="button"
            className="cp-btn"
            onClick={() => setSkipRehabOpen((open) => !open)}
            disabled={skipRehabPending}
          >
            {skipRehabPending
              ? "Skipping…"
              : `Skip remaining rehab (${remainingRehab.length})`}
          </button>
          {skipRehabOpen && (
            <div
              role="group"
              aria-label="Why are you skipping rehab?"
              style={{ display: "flex", gap: 6, flexWrap: "wrap" }}
            >
              {SKIP_REASONS.map((reason) => (
                <button
                  key={reason}
                  type="button"
                  className="cp-btn"
                  disabled={skipRehabPending}
                  onClick={() => void skipRemainingRehab(reason)}
                  style={{ minHeight: 44, textTransform: "capitalize" }}
                >
                  {reason}
                </button>
              ))}
            </div>
          )}
          {skipRehabError && (
            <span role="alert" style={{ color: "var(--cp-danger)", fontSize: 12 }}>
              {skipRehabError}
            </span>
          )}
        </div>
      )}

      {reorderableMovementIds &&
        reorderableMovementIds.length > 1 &&
        onReorderMovements && (
          <details
            data-testid="focus-strip-reorder"
            style={{
              border: "1px solid var(--cp-border)",
              borderRadius: 10,
              padding: "8px 10px",
              background: "var(--cp-surface)",
            }}
          >
            <summary className="cp-link" style={{ cursor: "pointer", fontSize: 13, minHeight: 44, display: "flex", alignItems: "center" }}>
              Reorder accessories
            </summary>
            <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
              {reorderableMovementIds.map((movementId, index) => {
                const movement = groups.find(
                  (group) =>
                    group.movementId === movementId &&
                    focusSectionFor(group) === "accessories",
                );
                if (!movement) return null;
                const move = (offset: -1 | 1) => {
                  const next = [...reorderableMovementIds];
                  const target = index + offset;
                  [next[index], next[target]] = [next[target]!, next[index]!];
                  hapticTick(hapticsEnabled);
                  onReorderMovements(next);
                };
                return (
                  <div
                    key={movementId}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "minmax(0, 1fr) auto auto",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <span
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        fontSize: 13,
                      }}
                    >
                      {movement.movementName}
                    </span>
                    <button
                      type="button"
                      className="cp-btn"
                      aria-label={`Move ${movement.movementName} earlier`}
                      disabled={index === 0}
                      onClick={() => move(-1)}
                      style={{ minWidth: 44, minHeight: 44, padding: 8 }}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="cp-btn"
                      aria-label={`Move ${movement.movementName} later`}
                      disabled={index === reorderableMovementIds.length - 1}
                      onClick={() => move(1)}
                      style={{ minWidth: 44, minHeight: 44, padding: 8 }}
                    >
                      ↓
                    </button>
                  </div>
                );
              })}
            </div>
          </details>
        )}

      <MovementNavigatorSheet
        preserveOrder={preserveOrder}
        open={navOpen}
        onClose={() => setNavOpen(false)}
        entries={navigatorEntries}
        activeKey={selectedKey}
        doneCount={totalRequiredDone}
        totalCount={totalRequired}
        onPick={(key) => {
          setNavOpen(false);
          setActiveId(key);
        }}
      />

      <SwapMovementModal
        open={swapOpen}
        onClose={() => setSwapOpen(false)}
        sessionId={sessionId}
        original={{
          id: activeGroup.movementId,
          displayName: activeGroup.movementName,
          rehab: isRehabGroup,
        }}
        onSwapped={(next) => {
          setSwapped((previous) => ({
            ...previous,
            [activeOriginalKey]: next,
          }));
          setSwapOpen(false);
          router.refresh();
        }}
      />
    </section>
  );
}
