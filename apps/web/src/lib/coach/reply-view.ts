import { aheadView, type AheadWeekInput, type DayLabel, type PreviewView } from "@/components/coach/coach-view";
import type { Modality } from "./plan-eval";
import type { Considered } from "./reply";
import { injuryKind, injuryName, isInjuryTell } from "./injuries";
import { SPORT, sportLabel, STANCE_LABEL } from "./focus";
import { courseText, TRI_LABEL, triathlonOf } from "./events";
import { isCalendarDay, isNoteTell, type Tell } from "./tell";
import { kitWords, levelWords, strokesWords } from "./swim-profile-facts";
import { activityLabels, resultEvidence } from "./activity-result";
import { withDays } from "./labels";
import { describeWindow } from "./limits";
import { routineLoadComparison } from "./season-state";

/** What the athlete is shown of a reading, as it is kept: the lines, why it cannot be applied, the weeks, and the one figure worth stating. The weeks are drawn from their minutes when the page is. */
export type PreviewRecord = {
  completed?: { weekStart: string; minutes: Partial<Record<Modality, number>> };
  differences?: { weekStart: string; lines: string[] }[];
  activity?: PreviewView["activity"];
  healthOnly?: true;
  title: string;
  lines: PreviewView["lines"];
  blocked: string | null;
  ahead: AheadWeekInput[] | null;
  fact: { label: string; value: string } | null;
  build?: PreviewView["build"];
  phases?: { label: string; objective: string }[];
};

const kind = (modality: Modality | undefined): string => (modality === undefined ? "training" : SPORT[modality]);
const ISO = /\d{4}-\d{2}-\d{2}/g;

/** A date the athlete's format can be applied to: a refused change holds what the model wrote, which need not be a day, and is shown as it was written. */
const labelled = (day: DayLabel): DayLabel => (ymd) => (isCalendarDay(ymd) ? day(ymd) : ymd);

/** Text with the days in it written in the athlete's own date format. */
export { withDays };

/** What a change says, in the athlete's own words and date format, for them to check before it is kept. */
export function tellLine(tell: Tell, dayLabel: DayLabel): string {
  const day = labelled(dayLabel);
  const span = (from: string, until: string) => (from === until ? day(from) : `${day(from)} to ${day(until)}`);
  const onDays = (days?: readonly string[]) => (days && days.length > 0 && days.length < 7 ? ` on ${days.join(", ")}` : "");
  switch (tell.kind) {
    case "activity-result": return `Garmin · ${day(tell.date)} at ${tell.time} · ${activityLabels[tell.recordedAs]}${tell.recordedAs !== tell.modality ? ` → ${activityLabels[tell.modality]}` : ""}${tell.competition ? " · Race" : ""}`;
    case "add-event": return tell.goal
      ? tell.horizon
        ? `${tell.name}${tell.from ? ` from ${day(tell.from)}` : ""} · first plan through ${day(tell.date)}`
        : `Goal: ${tell.name}${tell.from ? `, from ${day(tell.from)}` : ""}, ready by ${day(tell.date)}`
      : `Add ${tell.name} on ${day(tell.date)}`;
    case "remove-event": return `Remove the event on ${day(tell.date)}`;
    case "change-event": {
      const event = tell.label ?? `the event on ${day(tell.date)}`;
      const parts = [
        ...(tell.to !== undefined ? [`Move ${event} from ${day(tell.date)} to ${day(tell.to)}`] : []),
        ...(tell.name !== undefined ? [`Rename ${event} to ${tell.name}`] : []),
        ...(tell.priority !== undefined ? [`${event[0]!.toUpperCase()}${event.slice(1)}: priority ${tell.priority}`] : []),
      ];
      return parts.length > 0 ? parts.join("; ") : `Change ${event}`;
    }
    case "weekly-hours": return `At most ${tell.hours} hours a week`;
    case "clear-weekly-hours": return "No limit on hours a week";
    case "build-to": return tell.level === "none" ? `No level to build towards for the event on ${day(tell.date)}` : `Build towards ${tell.level === "minimum" ? "the least" : "what is recommended"} for the event on ${day(tell.date)}`;
    case "session-limit": return `${kind(tell.modality)[0]!.toUpperCase()}${kind(tell.modality).slice(1)} sessions at most ${tell.maxMinutes} min${onDays(tell.days)}${describeWindow(tell, day)}`;
    case "clear-limit": return `Remove the limit on ${kind(tell.modality)} sessions${onDays(tell.days)}${describeWindow(tell, day)}`;
    case "unavailable": return `No ${kind(tell.modality)} ${span(tell.from, tell.until)}`;
    case "clear-unavailable": return `${kind(tell.modality)[0]!.toUpperCase()}${kind(tell.modality).slice(1)} again ${span(tell.from, tell.until)}`;
    case "avoid": return `No ${tell.label}${tell.from ? ` from ${day(tell.from)}` : ""}${tell.until ? ` until ${day(tell.until)}` : ""}`;
    case "clear-avoid": return `${tell.label[0]!.toUpperCase()}${tell.label.slice(1)} again`;
    case "runs": return `Runs: ${tell.runs.map((run) => `${day(run.date)}: ${run.text}`).join("; ")}`;
    case "pool": return `${tell.lengthM} m pool${tell.from ? ` from ${day(tell.from)}` : ""}`;
    case "swim-facts": return [tell.strokes ? strokesWords(tell.strokes) : null, tell.equipment ? kitWords(tell.equipment) : null, tell.without?.strokes ? `no longer ${strokesWords(tell.without.strokes)}` : null, tell.without?.equipment ? `no longer ${kitWords(tell.without.equipment)}` : null, tell.experience ? levelWords(tell.experience) : null, tell.comfortableMetres !== undefined ? `${tell.comfortableMetres} m without stopping` : null].filter(Boolean).join("; ");
    case "swim-session-goal": return `Longest swim workout total: ${tell.metres} m`;
    case "clear-swim-session-goal": return "No longest swim workout goal";
    case "focus": return `${STANCE_LABEL[tell.stance]} ${SPORT[tell.modality]}${tell.until ? ` until ${day(tell.until)}` : ""}`;
    case "clear-focus": return `${sportLabel(tell.modality)}: no stance, the coach decides`;
    case "injury": { const name = injuryName({ region: tell.region, side: tell.side ?? null, kind: injuryKind(tell.region, tell.what) }); return `${name[0]!.toUpperCase()}${name.slice(1)}, ${tell.severity}`; }
    case "injury-change": return `${tell.area ? `${tell.area[0]!.toUpperCase()}${tell.area.slice(1)}` : "Injury"}: now ${tell.severity}`;
    case "injury-resolved": return `${tell.area ? `${tell.area[0]!.toUpperCase()}${tell.area.slice(1)}` : "Injury"}: healed`;
    case "note":
    case "replace-note": return `Remember: ${tell.text.replace(ISO, (iso) => day(iso))}`;
    case "clear-note": return `Remove note: ${tell.text.replace(ISO, (iso) => day(iso))}`;
    case "no-restrictions": return "No pain or restrictions";
    case "run-schedule": return `${tell.source ? "Runs on" : "Coach plans your runs on"} ${tell.days.map((entry) => (entry.kind ? `${entry.day} (${entry.kind})` : entry.day)).join(", ")}${tell.source ? `, set in ${tell.source}` : ""}`;
    case "clear-run-schedule": return "Coach plans your runs with no set days";
    case "external-program": return `${sportLabel(tell.modality)} programmed elsewhere${tell.source ? ` by ${tell.source}` : ""}${onDays(tell.days)}${tell.minutesPerWeek !== undefined ? `, ${tell.minutesPerWeek} min a week` : ""}`;
    case "clear-external-program": return `${sportLabel(tell.modality)} planned by the Coach`;
    case "commitment": return `${sportLabel(tell.modality)} ${tell.minutesPerWeek} min a week${tell.what ? `, ${tell.what}` : ""}${tell.held ? ", every week" : ""}`;
    case "clear-commitment": return tell.what ? `Remove ${tell.what}` : `Remove fixed ${SPORT[tell.modality]}`;
    case "class": return `${tell.name.charAt(0).toUpperCase()}${tell.name.slice(1)}, ${tell.weekday} ${tell.from}–${tell.to}${tell.ignored ? ", left out of your plan" : ""}`;
    case "clear-class": return `Remove ${tell.name} on ${tell.weekday}`;
    case "athlete": return athleteLines(tell).join("; ");
  }
}

const athleteLines = (tell: Extract<Tell, { kind: "athlete" }>): string[] => [
  ...(tell.sex ? [`Sex: ${tell.sex}`] : []),
  ...(tell.birthYear !== undefined ? [`Born: ${tell.birthYear}`] : []),
  ...(tell.heightCm !== undefined ? [`Height: ${tell.heightCm} cm`] : []),
  ...(tell.trainingYears !== undefined ? [`Training: ${tell.trainingYears} years`] : []),
  ...(tell.trainingBackground ? [`Background: ${tell.trainingBackground}`] : []),
];

/** The lines a change is shown as: one for each run they told, one for each swimming detail, and one for any other change. */
export function tellLines(tell: Tell, dayLabel: DayLabel): string[] {
  const day = labelled(dayLabel);
  if (tell.kind === "swim-facts") {
    return [
      ...(tell.strokes ? [`Strokes: ${strokesWords(tell.strokes)}`] : []),
      ...(tell.equipment ? [`Equipment: ${kitWords(tell.equipment)}`] : []),
      ...(tell.without?.strokes ? [`No longer swimming: ${strokesWords(tell.without.strokes)}`] : []),
      ...(tell.without?.equipment ? [`No longer have: ${kitWords(tell.without.equipment)}`] : []),
      ...(tell.experience ? [`Level: ${levelWords(tell.experience)}`] : []),
      ...(tell.comfortableMetres !== undefined ? [`Without stopping: ${tell.comfortableMetres} m`] : []),
    ];
  }
  if (tell.kind === "athlete") return athleteLines(tell);
  if (tell.kind === "add-event") {
    const tri = tell.eventKind === "triathlon" || tell.triathlon ? triathlonOf({ triDistance: tell.triathlon?.distance, swimM: tell.triathlon?.swimM, bikeKm: tell.triathlon?.bikeKm, runKm: tell.triathlon?.runKm }, tell.name) : undefined;
    return [tellLine(tell, dayLabel), ...(tri ? [`${TRI_LABEL[tri.distance]}: ${courseText(tri)}`] : [])];
  }
  return tell.kind === "runs" ? tell.runs.map((run) => `Run ${run.movedFrom ? `${day(run.movedFrom)} → ` : ""}${day(run.date)}: ${run.text}`) : [tellLine(tell, dayLabel)];
}

/** The one week that changes most of the weeks ahead, as a label and its minutes before and after: of the next block, since a week beyond it is not given in minutes. */
export function factOf(ahead: readonly AheadWeekInput[], day: DayLabel): PreviewRecord["fact"] {
  let best: AheadWeekInput | null = null;
  for (const week of ahead) {
    if (week.outline || week.was === null || week.was === week.total) continue;
    if (!best || Math.abs(week.total - week.was!) > Math.abs(best.total - best.was!)) best = week;
  }
  return best ? { label: `Week of ${day(best.weekStart)}`, value: `${best.was} \u2192 ${best.total} min` } : null;
}

/** The lines of a reading: what was taken, then the coach's reasons for the season it drew again and how much it moves, what was refused and why, what the coach still needs to know, and what to look at before applying. */
export function readingLines(considered: Considered, unclear: readonly string[], dayLabel: DayLabel): PreviewRecord["lines"] {
  const day = labelled(dayLabel);
  const dated = (text: string) => text.replace(ISO, (iso) => day(iso));
  return [
    ...considered.taken.flatMap((tell) => tellLines(tell, day).map((text) => ({ tone: "ok" as const, text }))),
    ...considered.effects.map((text) => ({ tone: "ok" as const, text })),
    ...considered.reasons.map((text) => ({ tone: "ok" as const, text: dated(text) })),
    ...(considered.scope ? [{ tone: "ok" as const, text: dated(considered.scope) }] : []),
    ...considered.refused.map(({ tell, reason }) => ({ tone: "warn" as const, text: `${tellLine(tell, day)}: ${dated(reason)}` })),
    ...unclear.map((text) => ({ tone: "ask" as const, text: dated(text) })),
    ...considered.warnings.map((text) => ({ tone: "warn" as const, text: dated(text) })),
  ];
}

/** What a reading that holds something to apply, or something that cannot be applied, shows. */
export function previewRecordOf(considered: Considered, unclear: readonly string[], day: DayLabel): PreviewRecord {
  const activity = considered.taken.find((tell) => tell.kind === "activity-result");
  if (activity && considered.taken.length === 1) {
    const evidence = resultEvidence(activity);
    const lines = readingLines(considered, unclear, day);
    if (evidence.finishSeconds !== undefined && evidence.splitSumSeconds !== undefined) {
      const difference = Math.round((evidence.splitSumSeconds - evidence.finishSeconds) * 1000) / 1000;
      if (difference) lines.push({ tone: "warn", text: `The splits add up to ${Math.abs(difference)} s ${difference > 0 ? "more" : "less"} than the finish time.` });
    }
    return { title: activity.title, lines, blocked: considered.blocked, ahead: null,
      fact: activity.finish ? { label: "Finish time", value: activity.finish } : null,
      activity: { details: activity.details, splits: activity.splits } };
  }
  const onlyNotes = considered.taken.length > 0 && considered.taken.every((tell) => isNoteTell(tell) || tell.kind === "runs");
  const onlyRuns = considered.taken.length > 0 && considered.taken.every((tell) => tell.kind === "runs");
  const onlyPool = considered.taken.length > 0 && considered.taken.every((tell) => tell.kind === "pool");
  const onlySwimming = considered.taken.length > 0 && considered.taken.every((tell) => tell.kind === "pool" || tell.kind === "swim-facts");
  const onlyInjuries = considered.taken.length > 0 && considered.taken.every(isInjuryTell);
  const onlyHealth = considered.taken.length > 0 && considered.taken.every((tell) => tell.kind === "no-restrictions");
  return {
    ...(considered.healthOnly ? { healthOnly: true } : {}),
    ...(considered.differences?.length ? { differences: considered.differences } : {}),
    title: considered.effect === "blocked" ? "Can't apply yet" : onlyRuns ? "Runs" : onlyNotes ? "Note" : onlyPool ? "Pool" : onlySwimming ? "Swimming" : onlyInjuries ? "Injury" : onlyHealth || considered.healthOnly ? "Health" : "Plan change",
    lines: readingLines(considered, unclear, day),
    blocked: considered.blocked,
    ahead: considered.ahead.length > 0 ? considered.ahead : null,
    fact: considered.redraw || considered.reasons.length > 0 ? null : factOf(considered.ahead, day),
  };
}

const targetLabel = ["Longest swim", "Long ride", "Priority", ...Object.values(SPORT)].join("|");
const targetStart = new RegExp(`^(?:${targetLabel}): `);
const targetBreak = new RegExp(`(?<=\\.)\\s+(?=(?:${targetLabel}): )`);

/** A kept reading as the page draws it, with the weeks drawn from their minutes. */
export function previewViewOf(record: PreviewRecord, status: PreviewView["status"], day: DayLabel, undoable = false): PreviewView {
  const dated = (text: string) => withDays(text, day);
  const lines: PreviewView["lines"] = [];
  const changes: NonNullable<PreviewView["phaseChanges"]> = [];
  for (const line of record.lines) {
    if (line.tone === "warn" && !line.material && routineLoadComparison(line.text)) continue;
    const text = dated(line.text);
    // Old proposals stored their phase descriptions as dated lines. Keep
    // unrecognised lines, questions and actionable warnings in the main card.
    const phase = line.tone === "ok" && !record.phases && /^(\d{1,2}\.\d{1,2}\.(?:\d{4})?) to (\d{1,2}\.\d{1,2}\.(?:\d{4})?) — ([\s\S]+)$/.exec(text);
    if (!phase) {
      lines.push({ ...line, text });
      continue;
    }
    const parts = phase[3]!.split(targetBreak);
    const objective = targetStart.test(parts[0]!) ? "" : parts.shift()!;
    changes.push({ label: `${phase[1]}–${phase[2]}`, objective, targets: parts });
  }
  return { title: record.title, lines, ...(changes.length ? { phaseChanges: changes } : {}),
    ...(record.differences?.length ? { differences: record.differences.map((row) => ({ label: day(row.weekStart), lines: row.lines })) } : {}),
    blocked: record.blocked && dated(record.blocked), ahead: record.ahead ? aheadView([...record.ahead], day) : null,
    fact: record.fact && { ...record.fact, label: dated(record.fact.label) }, status,
    ...(record.activity ? { activity: record.activity } : {}), ...(record.build ? { build: record.build } : {}),
    ...(record.phases ? { phases: record.phases.map(({ label, objective }) => ({ label: dated(label), objective: dated(objective) })) } : {}),
    ...(undoable && status === "applied" ? { undoable: true as const } : {}) };
}

/** What is said back when a reply holds nothing to apply: why, when there is a why, and otherwise that nothing changes. */
export const NOTHING_CHANGES = "That doesn't change the plan.";
