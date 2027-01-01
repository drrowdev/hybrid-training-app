"use client";

/**
 * Cardio session log form, rendered on the live session page when the
 * session has at least one cardio prescription item.
 *
 * Replaces the strength-only "Log at least 1 set to finish" CTA for
 * pure-cardio sessions and renders BELOW the strength logging area on
 * hybrid sessions (where the user does both).
 *
 * Minimal field set:
 *   - Completed: yes / no (skip path aligns with existing
 *     completed_at = null semantics, NOT a new status).
 *   - Actual duration: minutes (defaults to prescribed duration).
 *   - Average RPE: 0–10 scale, optional.
 *   - Notes: free text, optional.
 *
 * Stretch fields (HR / distance) live behind a "More details" toggle
 * so the default flow stays minimal.
 */

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { logCardioSession as logCardioSessionAction } from "@/lib/sessions/actions";
import { RpeInput } from "@/components/forms/RpeInput";
import { createClientId } from "@/lib/offline/client-id";
import { runDurableAction } from "@/lib/offline/durable-action";
import { formDataToPayload } from "@/lib/offline/outbox-core";
import { listForSession as listOutboxForSession } from "@/lib/offline/outbox";
import type { OutboxEntry } from "@/lib/offline/outbox-core";
import { useSessionLoggingState } from "./SessionLoggingState";
import { SessionDock } from "./SessionDock";
import { readResume, writeResume } from "@/lib/sessions/session-resume";
import { formatMinutesToClock, MAX_CARDIO_MINUTES, parseClockToSeconds } from "@/lib/cardio/units";

type LogAction = typeof logCardioSessionAction;

export type CardioLogFormProps = {
  coachWorkout?: "mixed" | "cardio" | undefined;
  dockAccessory?: React.ReactNode;
  onSaved?: () => void;
  resumeKey?: string;
  prescriptionItemIndex?: number;
  /**
   * `marker`: a station inside a circuit round whose time is entered on a later
   * station — one tap, saved with the smallest duration the log accepts.
   * `round`: the station that takes the time of the whole round.
   */
  roundMode?: "own" | "marker" | "round";
  /** The station is pushed or pulled with a weight (a sled), so ask for it. */
  loadedStation?: boolean;
  sessionId: string;
  /** Prescribed duration in minutes — pre-fills the input. */
  prescribedDurationMin: number | null;
  /** Movement id from the (first) prescribed cardio item. */
  movementId: string | null;
  /** Cardio modality string for the cardio_logs row. */
  modality: string;
  /** "metric" | "imperial" — controls the distance unit label. */
  units: "metric" | "imperial";
  action: LogAction;
  /**
   * When the form is opened as the "finish" step of a live tracking
   * session, the measured duration (minutes) pre-fills the Duration field,
   * overriding the prescribed default.
   */
  initialDurationMin?: number | null;
  /**
   * GPS-measured distance in kilometres from a live tracking session.
   * Pre-fills the distance field (converted to the display unit) and opens
   * the "More details" disclosure so the captured value is visible.
   */
  initialDistanceKm?: number | null;
};

const MI_TO_KM = 1.609344;
/** One second: the smallest duration a cardio log accepts. */
const MARKER_DURATION_MIN = 1 / 60;

export function hasQueuedCardioSession(
  entries: readonly OutboxEntry[],
): boolean {
  return entries.some(
    (entry) =>
      entry.op === "cardio_session" && entry.status !== "dead_lettered",
  );
}

export function cardioOutboxHydrationState(
  entries: readonly OutboxEntry[] | null,
  prescriptionItemIndex?: number,
): {
  hydrated: true;
  queued: boolean;
  durabilityWarning: boolean;
} {
  return {
    hydrated: true,
    queued: entries != null && hasQueuedCardioSession(prescriptionItemIndex === undefined ? entries
      : entries.filter((entry) => /^\d+$/.test(String(entry.payload.prescriptionItemIndex ?? "")) &&
        Number(entry.payload.prescriptionItemIndex) === prescriptionItemIndex)),
    durabilityWarning: entries == null,
  };
}

export function CardioLogForm({
  coachWorkout,
  sessionId,
  prescribedDurationMin,
  movementId,
  modality,
  units,
  action,
  initialDurationMin,
  initialDistanceKm,
  prescriptionItemIndex,
  roundMode = "own",
  loadedStation = false,
  dockAccessory,
  onSaved,
  resumeKey,
}: CardioLogFormProps) {
  const router = useRouter();
  const loggingState = useSessionLoggingState();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [savedOffline, setSavedOffline] = useState(false);
  const [progressMessage, setProgressMessage] = useState<string | null>(null);
  const [outboxHydrated, setOutboxHydrated] = useState(false);
  const [durabilityWarning, setDurabilityWarning] = useState(false);

  useEffect(() => {
    let active = true;
    void listOutboxForSession(sessionId)
      .then((entries) => {
        if (!active) return;
        const hydration = cardioOutboxHydrationState(entries, prescriptionItemIndex);
        setSavedOffline(hydration.queued);
        setDurabilityWarning(hydration.durabilityWarning);
        setOutboxHydrated(hydration.hydrated);
      })
      .catch(() => {
        if (!active) return;
        // A failed read must not leave the form permanently disabled. The
        // durable action will still attempt its own enqueue and only fall back
        // to a direct online write when local storage is unavailable.
        const hydration = cardioOutboxHydrationState(null);
        setDurabilityWarning(hydration.durabilityWarning);
        setOutboxHydrated(hydration.hydrated);
      });
    return () => {
      active = false;
    };
  }, [sessionId, prescriptionItemIndex]);

  const durationDefault =
    initialDurationMin != null
      ? initialDurationMin
      : prescribedDurationMin;

  const initialDistanceDisplay =
    initialDistanceKm != null && initialDistanceKm > 0
      ? String(
          Math.round(
            (units === "imperial"
              ? initialDistanceKm / MI_TO_KM
              : initialDistanceKm) * 100,
          ) / 100,
        )
      : "";

  const [completed, setCompleted] = useState<boolean>(true);
  const clockDuration = prescriptionItemIndex !== undefined;
  const hasLoad = clockDuration && loadedStation;
  const [duration, setDuration] = useState<string>(
    durationDefault == null ? ""
      : clockDuration ? formatMinutesToClock(durationDefault) : String(durationDefault),
  );
  const [loadKg, setLoadKg] = useState<string>("");
  const [rpe, setRpe] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [showMore, setShowMore] = useState(initialDistanceDisplay !== "");
  const [avgHr, setAvgHr] = useState<string>("");
  const [distance, setDistance] = useState<string>(initialDistanceDisplay);
  const [draftReady, setDraftReady] = useState(false);
  useEffect(() => {
    if (!resumeKey) return;
    const draft = readResume(sessionId)?.cardioDrafts?.[resumeKey];
    if (draft) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the selected cardio occurrence after hydration
      setCompleted(coachWorkout ? true : draft.completed);
      setDuration(clockDuration && /^\d+(\.\d+)?$/.test(draft.duration)
        ? formatMinutesToClock(Number(draft.duration)) : draft.duration);
      setRpe(draft.rpe); setNotes(draft.notes);
      setAvgHr(draft.avgHr); setDistance(draft.distance); setShowMore(draft.showMore);
      setLoadKg(draft.loadKg ?? "");
    }
    setDraftReady(true);
  }, [sessionId, resumeKey, clockDuration, coachWorkout]);
  useEffect(() => {
    if (!resumeKey || !draftReady) return;
    const saved = readResume(sessionId);
    writeResume({
      ...saved, sessionId, activeKey: resumeKey, cursor: 0,
      cardioDrafts: { ...saved?.cardioDrafts, [resumeKey]: { completed, duration, rpe, notes, avgHr, distance, showMore, loadKg } },
    });
  }, [sessionId, resumeKey, draftReady, completed, duration, rpe, notes, avgHr, distance, showMore, loadKg]);

  const distanceUnit = units === "imperial" ? "mi" : "km";

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!outboxHydrated) return;
    setError(null);

    let durationMin = duration;
    if (roundMode === "marker") durationMin = String(MARKER_DURATION_MIN);
    else if (clockDuration) {
      const seconds = parseClockToSeconds(duration);
      if (seconds == null || seconds < 1) {
        setError("Enter the time as m:ss, for example 1:45.");
        return;
      }
      if (seconds > MAX_CARDIO_MINUTES * 60) {
        setError(`Enter a time of ${formatMinutesToClock(MAX_CARDIO_MINUTES)} or less.`);
        return;
      }
      durationMin = String(seconds / 60);
    }

    const fd = new FormData();
    fd.set("sessionId", sessionId);
    if (prescriptionItemIndex !== undefined) fd.set("prescriptionItemIndex", String(prescriptionItemIndex));
    fd.set("completed", completed ? "true" : "false");
    fd.set("actualDurationMin", durationMin);
    fd.set("modality", modality);
    const clientLogId = createClientId();
    fd.set("clientLogId", clientLogId);
    if (movementId) fd.set("movementId", movementId);
    if (hasLoad && Number(loadKg) > 0) fd.set("loadKg", loadKg.trim());
    if (rpe.trim()) fd.set("avgRpe", rpe.trim());
    if (notes.trim()) fd.set("notes", notes.trim());
    if (avgHr.trim()) fd.set("avgHrBpm", avgHr.trim());
    if (distance.trim()) {
      const n = Number(distance);
      if (Number.isFinite(n) && n > 0) {
        const km = units === "imperial" ? n * MI_TO_KM : n;
        fd.set("distanceKm", String(km));
      }
    }

    startTransition(async () => {
      const durable = await runDurableAction(
        {
          id: clientLogId,
          op: "cardio_session",
          sessionId,
          payload: formDataToPayload(fd),
        },
        () => action(fd),
      );
      if (durable.status === "queued") {
        setProgressMessage(durable.result?.workoutSaved ? durable.result.error ?? null : null);
        setSavedOffline(true);
        if (prescriptionItemIndex !== undefined) loggingState?.registerCardioLog(clientLogId, prescriptionItemIndex);
        onSaved?.();
        return;
      }
      if (durable.status === "failed") {
        setError(
          durable.result?.error ??
            durable.error?.message ??
            "Couldn't save your cardio. Try again.",
        );
        return;
      }
      if (prescriptionItemIndex !== undefined) loggingState?.registerCardioLog(clientLogId, prescriptionItemIndex);
      onSaved?.();
      router.refresh();
    });
  };

  if (savedOffline) {
    return (
      <div
        data-testid="cardio-saved-offline"
        className="cp-card"
        style={{ padding: 14, color: "var(--cp-text)" }}
      >
        {progressMessage ?? (prescriptionItemIndex === undefined && coachWorkout !== "mixed" ? "Saved on this device — finishes when you reconnect" : "Saved on this device")}
      </div>
    );
  }

  const submitButton = (
    <button type="submit" disabled={pending || !outboxHydrated} data-testid="cardio-log-submit"
      className={`cp-btn primary big${dockAccessory ? " cp-dock-cta" : ""}`} style={{ minHeight: 52, textAlign: "center", justifyContent: "center",
        opacity: pending || !outboxHydrated ? 0.7 : 1, cursor: pending || !outboxHydrated ? "not-allowed" : "pointer" }}>
      {pending ? "Saving…" : completed ? prescriptionItemIndex === undefined && coachWorkout !== "mixed" ? "Finish workout" : roundMode === "marker" ? "Done" : "Save cardio" : "Save skip"}
    </button>
  );
  return (
    <form
      data-testid="cardio-log-form"
      onSubmit={onSubmit}
      className="cp-card"
      style={{
        padding: 14,
        display: "grid",
        gap: 12,
        marginInline: -16,
      }}
    >
      {durabilityWarning && (
        <div
          role="status"
          data-testid="cardio-durability-warning"
          style={{ fontSize: 12, color: "var(--cp-warning)" }}
        >
          Offline saving unavailable
        </div>
      )}
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        {!dockAccessory && <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
          Log your cardio
        </h3>}
        {/* Fix 5 — completion defaults to "yes". The skip path is the
            edge case (most cardio gets done), so the big yes/no radio
            block becomes a tiny inline link. */}
        {coachWorkout && <Link href={`/app/coach?view=results#workout-${sessionId}`}>View in Coach</Link>}
        {!coachWorkout && prescriptionItemIndex === undefined && <button
          type="button"
          onClick={() => setCompleted((c) => !c)}
          data-testid="cardio-log-toggle-skip"
          data-skipped={!completed ? "true" : "false"}
          aria-pressed={!completed}
          style={{
            background: "transparent",
            border: "none",
            padding: 0,
            fontSize: 12,
            color: completed ? "var(--cp-text-muted)" : "var(--cp-danger)",
            textDecoration: "underline",
            cursor: "pointer",
          }}
        >
          {completed ? "Skip instead" : "Undo skip"}
        </button>}
        {/* Keep the radio inputs for form-state introspection and
            existing data-testids. They're visually hidden but still
            in the DOM so tests + accessibility tools can read state. */}
        {!coachWorkout && <fieldset
          data-testid="cardio-log-completed-fieldset"
          style={{
            position: "absolute",
            width: 1,
            height: 1,
            overflow: "hidden",
            clip: "rect(0 0 0 0)",
            border: 0,
            padding: 0,
            margin: 0,
          }}
        >
          <legend>Did you complete it?</legend>
          {(["yes", "no"] as const).map((choice) => {
            const isOn =
              (choice === "yes" && completed) ||
              (choice === "no" && !completed);
            return (
              <label
                key={choice}
                data-testid={`cardio-log-completed-${choice}`}
                data-on={isOn ? "true" : "false"}
              >
                <input
                  type="radio"
                  name="cardio-completed"
                  value={choice}
                  checked={isOn}
                  onChange={() => setCompleted(choice === "yes")}
                />
                {choice === "yes" ? "Yes, completed" : "No, skipped"}
              </label>
            );
          })}
        </fieldset>}
      </div>

      {/* Fix 5 — Duration + RPE on one row at desktop width, stacked
          below 480px. Uses an inline media query via a tiny <style>
          block so we don't need a new CSS module just for this form. */}
      <style>{`
        .cardio-log-duration-rpe-row {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 12px;
        }
        @media (max-width: 479px) {
          .cardio-log-duration-rpe-row { grid-template-columns: 1fr; }
        }
      `}</style>
      <div
        className="cardio-log-duration-rpe-row"
        data-testid="cardio-log-duration-rpe-row"
        style={roundMode === "marker" ? { gridTemplateColumns: "1fr" } : undefined}
      >
        {roundMode !== "marker" && (
          <label style={fieldStackStyle}>
            <span style={labelStyle}>
              {roundMode === "round" ? "Round time" : "Duration"} ({clockDuration ? "m:ss" : "min"})
            </span>
            {clockDuration ? (
              <input
                type="text"
                inputMode="text"
                autoComplete="off"
                placeholder="1:45"
                pattern="\d{1,3}:[0-5]\d"
                required
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                data-testid="cardio-log-duration"
                style={inputStyle}
              />
            ) : (
              <input
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                max={MAX_CARDIO_MINUTES}
                required
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                data-testid="cardio-log-duration"
                style={inputStyle}
              />
            )}
          </label>
        )}
        {hasLoad && (
          <label style={fieldStackStyle}>
            <span style={labelStyle}>Weight (kg)</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              max={1000}
              step="any"
              value={loadKg}
              onChange={(e) => setLoadKg(e.target.value)}
              data-testid="cardio-log-load"
              style={inputStyle}
            />
          </label>
        )}

        <div style={fieldStackStyle}>
          <RpeInput
            name="cardio-log-rpe-input"
            context="cardio"
            value={rpe === "" ? null : Number(rpe)}
            onChange={(v) => setRpe(v == null ? "" : String(v))}
          />
          {/* Hidden mirror so tests querying `cardio-log-rpe` still work. */}
          <input
            type="hidden"
            data-testid="cardio-log-rpe"
            value={rpe}
            readOnly
          />
        </div>
      </div>

      <label style={fieldStackStyle}>
        <span style={labelStyle}>Notes (optional)</span>
        <textarea
          rows={3}
          maxLength={400}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          data-testid="cardio-log-notes"
          style={{ ...inputStyle, resize: "vertical", minHeight: 64, padding: "8px 12px" }}
        />
      </label>

      <details
        data-testid="cardio-log-more-details"
        open={showMore}
        onToggle={(e) =>
          setShowMore((e.target as HTMLDetailsElement).open)
        }
        style={{ display: "grid", gap: 10 }}
      >
      <summary
        style={{
          cursor: "pointer",
          fontSize: 13,
          color: "var(--cp-text-muted)",
          userSelect: "none",
          padding: "4px 0",
        }}
      >
        {showMore ? "Hide details" : "+ More details (HR, distance)"}
      </summary>
      <label style={fieldStackStyle}>
        <span style={labelStyle}>Average HR (bpm, optional)</span>
        <input
          type="number"
          inputMode="numeric"
          min={30}
          max={240}
          value={avgHr}
          onChange={(e) => setAvgHr(e.target.value)}
          data-testid="cardio-log-avg-hr"
          style={inputStyle}
        />
      </label>
      <label style={fieldStackStyle}>
        <span style={labelStyle}>Distance ({distanceUnit}, optional)</span>
        <input
          type="number"
          inputMode="decimal"
          min={0}
          max={units === "imperial" ? 620 : 1000}
          step={0.01}
          value={distance}
          onChange={(e) => setDistance(e.target.value)}
          data-testid="cardio-log-distance"
          style={inputStyle}
        />
      </label>
      </details>

      {error && (
        <div
          role="alert"
          data-testid="cardio-log-error"
          style={{
            fontSize: 13,
            color: "var(--cp-danger)",
            padding: "8px 10px",
            borderRadius: 8,
            background:
              "color-mix(in oklab, var(--cp-danger) 10%, transparent)",
          }}
        >
          {error}
        </div>
      )}

      {dockAccessory ? <SessionDock primary={submitButton} accessory={dockAccessory} /> : submitButton}
    </form>
  );
}

const fieldStackStyle: React.CSSProperties = {
  display: "grid",
  gap: 6,
};

const labelStyle: React.CSSProperties = {
  fontSize: 12,
  color: "var(--cp-text-muted)",
  textTransform: "uppercase",
  letterSpacing: "0.06em",
  fontWeight: 600,
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  minHeight: 44,
  padding: "0 12px",
  borderRadius: 10,
  border: "1px solid var(--cp-border)",
  background: "var(--cp-surface)",
  color: "var(--cp-text)",
  fontSize: 16,
};
