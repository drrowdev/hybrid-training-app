import { addDaysToYmd } from "../dates";
import { withDays } from "./labels";
import { seasonView } from "@/components/coach/coach-view";
import { headOf, type Revision } from "./accepted-roadmap";
import type { RoadmapState } from "./coach-state";
import { courseText, eventName, TRI_LABEL, withOngoingGoals } from "./events";
import { injuryName, type ActiveInjury } from "./injuries";
import { commitmentListFromIntake, isExternallyProgrammed, notesFromIntake, runScheduleFromIntake, runSourceFromIntake, watchRulesFromIntake } from "./intake";
import { avoidFromIntake, describeWindow, sessionLimitsFromIntake, unavailableFromIntake } from "./limits";
import { seasonInputOf } from "./page-model";
import { planningHorizon, rangeLabel } from "./planning-horizon";
import { DAYS, type Day } from "./plan-eval";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import type { SkeletonKind } from "./progression-skeleton";
import { longestSwimByWeek } from "./roadmap-candidate";
import type { StoredWeekProposal } from "./reply-store";
import { SEASON_LABEL, type DetailEdit, type SeasonBlockView, type SeasonDayView, type SeasonDetailGroup, type SeasonDetailRow, type SeasonModality, type SeasonPageModel, type SeasonRaceView, type SeasonSessionView, type SeasonSportView, type SeasonWeekView } from "./season-view";
import { focusFromIntake, outcomeOf, sportPlanOf } from "./focus";
import { planPoolM, planShapeOf, poolLabel, statedPoolFromIntake } from "./swim-facts";
import { kitWords, latestPool, levelWords, statedPoolFromProfile, strokesWords } from "./swim-profile-facts";
import { SWIM_KIT, SWIM_STROKES, type SwimProfile } from "../settings/swim-profile";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []);

export type SeasonPageInput = {
  roadmap: RoadmapState | null;
  intake: Row;
  enabled: boolean;
  today: string;
  day: (ymd: string) => string;
  weekday: (ymd: string) => string;
  weekProposals: readonly StoredWeekProposal[];
  injuries: readonly ActiveInjury[];
  /** The athlete's active swimming plan, as the app holds it. */
  swimPlan: Row | null;
  /** What they keep in their profile of how they swim, and whether the database has a place for it: where it has none, nothing of it can be changed. */
  swimProfile?: { available: boolean; profile: SwimProfile | null };
  resumes: string;
};

/** The weeks of a block that build, and the modalities whose minutes rise across them: a rise of at least a seventh and ten minutes from the first of them to the highest. A lighter week does not count. */
const RISE_SHARE = 1 / 7;
const RISE_MINUTES = 10;
export function buildingOf(weeks: readonly { kind: SkeletonKind; minutes: ModalityMinutes }[]): SeasonModality[] {
  const built = weeks.filter((week) => week.kind === "build");
  if (built.length < 2) return [];
  return MODALITIES.filter((modality) => {
    const first = built[0]!.minutes[modality];
    const peak = Math.max(...built.map((week) => week.minutes[modality]));
    return peak - first >= RISE_MINUTES && (first === 0 || (peak - first) / first >= RISE_SHARE);
  });
}

const KIND_TITLE: Record<SkeletonKind, string> = { build: "Build", deload: "Lighter week", taper: "Taper", recovery: "Recovery", return: "Return" };

/**
 * The season's weeks in blocks: a run of building weeks with the lighter week that follows it is one block, and a taper, a recovery and a return each stand alone. A kind that comes more than once is numbered, so that a block can be told from the one before it.
 */
export function blocksOf(head: Revision, day: (ymd: string) => string): SeasonBlockView[] {
  const weeks = head.skeleton.weeks;
  const spans: { from: number; to: number; kind: SkeletonKind }[] = [];
  weeks.forEach((week, index) => {
    const last = spans.at(-1);
    const previous = weeks[index - 1];
    const joinsBuild = last !== undefined && last.kind === "build" && previous?.kind === "build" && (week.kind === "build" || week.kind === "deload");
    const continuesRun = last !== undefined && last.kind === week.kind && (week.kind === "return" || (week.kind === "taper" && previous?.race === false));
    if (joinsBuild || continuesRun) last!.to = index;
    else spans.push({ from: index, to: index, kind: week.kind });
  });
  const total = (kind: SkeletonKind) => spans.filter((span) => span.kind === kind).length;
  const seen = new Map<SkeletonKind, number>();
  return spans.map((span) => {
    const number = (seen.get(span.kind) ?? 0) + 1;
    seen.set(span.kind, number);
    const first = weeks[span.from]!;
    const intent = head.intents.find((entry) => entry.role === span.kind && entry.from <= first.weekStart && first.weekStart <= entry.until);
    const held = weeks.slice(span.from, span.to + 1);
    const protects = (intent?.protect ?? []).filter((modality): modality is SeasonModality => (MODALITIES as readonly string[]).includes(modality));
    return {
      id: `block-${span.from}`,
      title: total(span.kind) > 1 ? `${KIND_TITLE[span.kind]} ${number}` : KIND_TITLE[span.kind],
      from: span.from,
      to: span.to,
      rangeLabel: `${day(first.weekStart)} – ${day(addDaysToYmd(weeks[span.to]!.weekStart, 6))}`,
      purpose: intent ? withDays(objectiveOf(intent.objective), day) : "",
      building: buildingOf(held),
      protects,
    };
  });
}

/** What a phase is for, as the athlete reads it: the first sentence, to a length a line holds. */
const OBJECTIVE_WORDS = 25;
function objectiveOf(objective: string): string {
  const first = (objective.replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+(?=[A-Z"'\u201C\u2018(])/)[0] ?? "").trim();
  const words = first.split(" ");
  return words.length > OBJECTIVE_WORDS ? `${words.slice(0, OBJECTIVE_WORDS).join(" ").replace(/[,;:\s]+$/, "")}\u2026` : first;
}

/** The week's layout the page shows: the one the athlete accepted, else the newest still open. A declined or replaced one is not shown. */
function layoutOf(proposals: readonly StoredWeekProposal[], weekStart: string): StoredWeekProposal | null {
  const mine = proposals.filter((entry) => entry.weekStart === weekStart && (entry.status === "approved" || entry.status === "pending"));
  return mine.filter((entry) => entry.status === "approved").at(-1) ?? mine.at(-1) ?? null;
}

const hoursOf = (minutes: number): string => (minutes % 60 === 0 ? `${minutes / 60} h` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`);
const sentence = (value: string): string => (value === "" ? value : `${value[0]!.toUpperCase()}${value.slice(1)}`);
const listOf = (items: readonly string[]): string => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const dayNames: Record<number, string> = { 0: "Sun", 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat" };

export function blockOutlook(weeks: readonly SeasonWeekView[], block: SeasonBlockView, outlookUntil: string, day: (date: string) => string) {
  const future = weeks.slice(block.from, block.to + 1).filter((week) => week.outline);
  if (!future.length) return block;
  const range = rangeLabel(future.filter((week) => week.start <= outlookUntil).map((week) => week.total));
  const review = day(addDaysToYmd(future[0]!.start, -7));
  return { ...block, outlook: range ?? `Review the workload the week of ${review}.` };
}

/** The season page as the athlete sees it, from what the coach keeps. */
export function seasonPageOf(input: SeasonPageInput): SeasonPageModel | null {
  if (!input.roadmap) return null;
  const head = headOf(input.roadmap.roadmap);
  const skeleton = head.skeleton.weeks;
  if (skeleton.length === 0) return null;
  const { day, intake, today } = input;
  const found = skeleton.findIndex((week) => week.weekStart <= today && today <= addDaysToYmd(week.weekStart, 6));
  const now = found >= 0 ? found : today < skeleton[0]!.weekStart ? 0 : skeleton.length - 1;
  const swimOwned = !isExternallyProgrammed(intake, "swim");
  const { detailUntil, outlookUntil } = planningHorizon(skeleton[now]!.weekStart);
  const swimTargets = swimOwned ? longestSwimByWeek(head.intents, skeleton, head.facts.swimming) : new Map<string, number | null>();
  const weeks = skeleton.map((week, index): SeasonWeekView => ({
    start: week.weekStart, startLabel: day(week.weekStart), kind: week.kind, minutes: week.minutes, total: week.total,
    ...(week.weekStart > detailUntil ? { outline: true } : {}),
    longestSwimMetres: swimOwned && index >= now && week.weekStart <= detailUntil ? swimTargets.get(week.weekStart) ?? null : null,
  }));
  const blocks = blocksOf(head, day).map((block) => blockOutlook(weeks, block, outlookUntil, day));
  const roleCounts = new Map<SkeletonKind, number>();
  const roleNumbers = new Map<SkeletonKind, number>();
  for (const intent of head.intents) roleCounts.set(intent.role, (roleCounts.get(intent.role) ?? 0) + 1);
  const swimMilestones = swimOwned ? head.intents.flatMap((intent) => {
    if (intent.longestSwimMetres === undefined || intent.until > outlookUntil) return [];
    const number = (roleNumbers.get(intent.role) ?? 0) + 1;
    roleNumbers.set(intent.role, number);
    return [{
      id: intent.id,
      label: roleCounts.get(intent.role)! > 1 ? `${KIND_TITLE[intent.role]} ${number}` : KIND_TITLE[intent.role],
      dateLabel: day(intent.until),
      metres: intent.longestSwimMetres,
    }];
  }) : [];

  const races = withOngoingGoals(head.facts.events, intake, head.facts.start).map((event, index): SeasonRaceView => ({
    id: `race-${index}`, name: eventName(event), date: event.date, dateLabel: day(event.date), priority: event.priority, goal: event.goal === true, ...(event.horizon ? { horizon: true } : {}),
    ...(event.horizon && event.date < today ? { blockEnded: true } : {}),
    course: event.triathlon ? `${TRI_LABEL[event.triathlon.distance]}: ${courseText(event.triathlon)}` : null,
    becomes: event.goal === true
      ? { eventKind: event.kind, ...(event.triathlon ? { triathlon: { distance: event.triathlon.distance, ...(event.triathlon.basis === "stated" ? { swimM: event.triathlon.swimM, bikeKm: event.triathlon.bikeKm, runKm: event.triathlon.runKm } : {}) } } : {}) }
      : null,
  }));
  // Where the races and today fall along the weeks, and the rows their labels take so that none sits on another: the Coach page's season card works the same out.
  const placed = seasonView(seasonInputOf(input.roadmap, today)!, day);

  const kept = layoutOf(input.weekProposals, skeleton[now]!.weekStart);
  const runSource = runSourceFromIntake(intake);
  const thisWeek = kept
    ? {
        startLabel: day(kept.weekStart),
        days: DAYS.map((name, index): SeasonDayView => {
          const date = addDaysToYmd(kept.weekStart, index);
          return {
            date, weekday: input.weekday(date), dateLabel: day(date), today: date === today,
            sessions: kept.layout.days[name].map((session): SeasonSessionView => ({ modality: session.modality, title: session.title, minutes: session.minutes, held: session.setBy === "swim_plan" ? "Swim plan" : session.held ? (session.modality === "run" && runSource ? runSource : "Fixed") : null })),
          };
        }),
      }
    : null;

  const goals = isRow(intake["goals"]) ? intake["goals"] : {};
  const main = typeof goals["main"] === "string" && goals["provenance"] === "reported" && goals["main"].trim() !== "" ? goals["main"].trim() : null;
  const saidOn = typeof goals["reportedOn"] === "string" ? goals["reportedOn"] : typeof intake["receivedOn"] === "string" ? intake["receivedOn"] : null;

  return { rangeLabel: `${day(skeleton[0]!.weekStart)} – ${day(addDaysToYmd(skeleton.at(-1)!.weekStart, 6))}`, weeks, now, nowAt: placed?.nowAt ?? 0, swimMilestones, blocks, events: placed?.events ?? [], races, thisWeek, said: main ? { text: main, on: saidOn ? day(saidOn) : null } : null, sports: sportsOf(head, intake, skeleton[now]!.weekStart, day), details: detailsOf(input, head), resumes: input.resumes, enabled: input.enabled };
}

/** The sports the season holds and the ones the athlete said something of, with what the plan does with each from the week they are in; the ones they said something of first. */
export function sportsOf(head: Revision, intake: Row, from: string, day: (ymd: string) => string): SeasonSportView[] {
  const told = new Map(focusFromIntake(intake).map((focus) => [focus.modality, focus]));
  const rows = MODALITIES.flatMap((modality): SeasonSportView[] => {
    // A stance whose last day has passed is no longer one the plan is held to, and is not shown as what they ask.
    const said = told.get(modality);
    const stance = said && !(said.until !== undefined && said.until < from) ? said : null;
    const plan = sportPlanOf(head.skeleton, modality, from, stance?.until);
    if (!stance && plan.peak <= 0) return [];
    const outcome = outcomeOf(stance?.stance ?? null, plan, head.facts.held?.[modality] ?? 0, day, stance?.until);
    const later = plan.peakWeek && plan.peakWeek > planningHorizon(from).detailUntil && stance?.stance !== "pause";
    return [{ modality, label: SEASON_LABEL[modality], stance: stance?.stance ?? null,
      plan: later ? `${plan.now} min this week, building later in the season` : outcome.text, misses: outcome.misses }];
  });
  return [...rows.filter((row) => row.stance), ...rows.filter((row) => !row.stance)];
}

/** What a thing the athlete told the coach rests on, in a few words: that they told it, and when when it is known. */
const toldOn = (item: Row | null, day: (ymd: string) => string): string | null => {
  if (!item || item["provenance"] !== "reported") return null;
  return typeof item["reportedOn"] === "string" ? `You told it · ${day(item["reportedOn"])}` : "You told it";
};

function detailsOf(input: SeasonPageInput, head: Revision): SeasonDetailGroup[] {
  const { intake, today, day } = input;
  const groups: SeasonDetailGroup[] = [];
  const swimInSeason = head.skeleton.weeks.some((week) => week.minutes.swim > 0);

  const swim: SeasonDetailRow[] = [];
  const kept = input.swimProfile?.profile ?? null;
  const keepable = input.swimProfile?.available === true;
  const profilePool = statedPoolFromProfile(kept);
  const toldPool = statedPoolFromIntake(intake);
  const stated = latestPool([profilePool, toldPool]);
  const swimming = isRow(intake["swimming"]) ? intake["swimming"] : {};
  const planPool = input.swimPlan ? planPoolM(input.swimPlan) : null;
  const given = (on: string) => `You told it · ${day(on)}`;
  if (stated) swim.push({ id: "pool", label: "Pool", value: poolLabel(stated.poolM), basis: stated === profilePool ? given(kept!.pool!.on) : toldOn(isRow(swimming["pool"]) ? swimming["pool"] : null, day), edit: { kind: "pool", lengthM: stated.poolM } });
  else if (planPool !== null) swim.push({ id: "pool", label: "Pool", value: poolLabel(planPool), basis: "From your swim plan", edit: { kind: "pool", lengthM: planPool } });
  else if (swimInSeason) swim.push({ id: "pool", label: "Pool", value: null, basis: null, edit: { kind: "pool", lengthM: null } });
  const definition = input.swimPlan && isRow(input.swimPlan["definition"]) ? input.swimPlan["definition"] : {};
  const setup = isRow(definition["setup"]) ? definition["setup"] : {};
  const planStrokes = SWIM_STROKES.filter((stroke) => strings(setup["knownStrokes"]).includes(stroke));
  const planKit = Array.isArray(setup["equipment"]) ? SWIM_KIT.filter((item) => strings(setup["equipment"]).includes(item)) : null;
  // What a form changes: each fact as it is held, from their profile and, for the strokes and the equipment, from the plan they have.
  const edit: DetailEdit | undefined = keepable ? { kind: "swim", strokes: kept?.strokes?.value ?? (planStrokes.length > 0 ? planStrokes : null), equipment: kept?.equipment?.value ?? planKit, experience: kept?.experience?.value ?? null, comfortableMetres: kept?.comfortableMetres?.value ?? null } : undefined;
  const fact = (id: string, label: string, held: { value: string; on: string } | null, fromPlan: string | null) => {
    if (held) swim.push({ id, label, value: held.value, basis: given(held.on), ...(edit ? { edit } : {}) });
    else if (fromPlan !== null) swim.push({ id, label, value: fromPlan, basis: "From your swim plan", ...(edit ? { edit } : {}) });
    else if (swimInSeason || kept) swim.push({ id, label, value: null, basis: null, ...(edit ? { edit } : {}) });
  };
  fact("strokes", "Strokes", kept?.strokes ? { value: strokesWords(kept.strokes.value), on: kept.strokes.on } : null, planStrokes.length > 0 ? strokesWords(planStrokes) : null);
  fact("equipment", "Equipment", kept?.equipment ? { value: kitWords(kept.equipment.value), on: kept.equipment.on } : null, planKit !== null ? kitWords(planKit) : null);
  fact("level", "Level", kept?.experience ? { value: levelWords(kept.experience.value), on: kept.experience.on } : null, null);
  fact("distance", "Without stopping", kept?.comfortableMetres ? { value: `${kept.comfortableMetres.value} m`, on: kept.comfortableMetres.on } : null, null);
  if (input.swimPlan) {
    const shape = planShapeOf(input.swimPlan);
    if (shape.weekdays.length > 0) swim.push({ id: "swim-days", label: "Swim days", value: `${listOf([...shape.weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((value) => dayNames[value]!))}${shape.sessionMinutes ? `, up to ${shape.sessionMinutes} min` : ""}`, basis: "From your swim plan" });
  }
  if (swim.length > 0) groups.push({ title: "Swimming", rows: swim });

  const time: SeasonDetailRow[] = [];
  const weekly = head.statedWeeklyMinutes;
  if (weekly !== undefined) time.push({ id: "weekly", label: "Weekly time", value: `Up to ${hoursOf(weekly)}`, basis: "You told it", edit: { kind: "weekly", hours: weekly / 60 } });
  else time.push({ id: "weekly", label: "Weekly time", value: null, basis: head.facts.maxWeeklyMinutes ? `Planned at ${hoursOf(head.facts.maxWeeklyMinutes)}` : null, edit: { kind: "weekly", hours: null } });
  for (const limit of sessionLimitsFromIntake(intake, today)) {
    const days = limit.days ?? [];
    const window = { ...(limit.from && { from: limit.from }), ...(limit.until && { until: limit.until }) };
    const dates = limit.from || limit.until ? `-${limit.from ?? ""}-${limit.until ?? ""}` : "";
    time.push({
      id: `limit-${limit.modality}${days.length > 0 ? `-${days.join("")}` : ""}${dates}`, label: "Session length", value: `${SEASON_LABEL[limit.modality]} up to ${limit.maxMinutes} min${days.length > 0 ? ` on ${days.join(", ")}` : ""}${describeWindow(limit, day)}`, basis: "You told it",
      edit: { kind: "limit", ...limit, days }, remove: { label: "Remove", tells: [{ kind: "clear-limit", modality: limit.modality, ...(days.length > 0 ? { days } : {}), ...window }] },
    });
  }
  const away = unavailableFromIntake(intake, today);
  for (const [index, entry] of away.entries()) {
    time.push({
      id: `away-${index}`, label: "Away", value: `${entry.from === entry.until ? day(entry.from) : `${day(entry.from)} – ${day(entry.until)}`}${entry.modality ? `, no ${SEASON_LABEL[entry.modality].toLowerCase()}` : ""}`, basis: "You told it",
      edit: { kind: "away", modality: entry.modality ?? null, from: entry.from, until: entry.until }, remove: { label: "Remove", tells: [{ kind: "clear-unavailable", from: entry.from, until: entry.until, ...(entry.modality ? { modality: entry.modality } : {}) }] },
    });
  }
  groups.push({ title: "Time", rows: time, adds: [{ id: "add-limit", label: "Add a session limit", form: { kind: "limit" } }, { id: "add-away", label: "Add days away", form: { kind: "away" } }] });

  const fixed: SeasonDetailRow[] = [];
  const runs = runScheduleFromIntake(intake);
  const source = runSourceFromIntake(intake);
  const external = isExternallyProgrammed(intake, "run");
  if (runs.length > 0 || external) {
    const days = listOf(runs.map((run) => run.kind ? `${run.day} (${run.kind})` : run.day));
    fixed.push({
      id: "runs", label: "Runs", value: [external ? source ?? "Another plan" : "Coach", days].filter(Boolean).join(" · "), basis: "You told it",
      edit: { kind: "runs", external, source: source ?? null, days: runs }, remove: { label: "Remove", tells: [{ kind: "clear-run-schedule" }] },
    });
  }
  for (const entry of commitmentListFromIntake(intake)) {
    fixed.push({
      id: `commitment-${entry.modality}${entry.what ? `-${entry.what.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` : ""}`, label: SEASON_LABEL[entry.modality], value: `${entry.minutesPerWeek} min a week`, basis: [entry.what ? sentence(entry.what) : null, entry.held ? "Every week" : null, "You told it"].filter(Boolean).join(" · "),
      edit: { kind: "commitment", modality: entry.modality, minutesPerWeek: entry.minutesPerWeek, what: entry.what, held: entry.held }, remove: { label: "Remove", tells: [{ kind: "clear-commitment", modality: entry.modality, ...(entry.what ? { what: entry.what } : {}) }] },
    });
  }
  const rules = watchRulesFromIntake(intake);
  const sports = rules.map((rule) => ({ key: rule.sport, label: sentence(rule.sport.replace(/_/g, " ")) }));
  for (const rule of rules) {
    for (const slot of rule.classes) {
      fixed.push({
        id: `class-${slot.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${slot.weekday}`, label: sentence(slot.name), value: `${slot.weekday} ${slot.from}–${slot.to}`, basis: [slot.ignored ? "Left out of your plan" : null, "You told it"].filter(Boolean).join(" · "),
        edit: { kind: "class", name: slot.name, weekday: slot.weekday as Day, from: slot.from, to: slot.to, sport: rule.sport, sports, ignored: slot.ignored === true }, remove: { label: "Remove", tells: [{ kind: "clear-class", name: slot.name, weekday: slot.weekday as Day }] },
      });
    }
  }
  groups.push({
    title: "In your week", rows: fixed,
    adds: [...(!external && runs.length === 0 ? [{ id: "add-runs", label: "Add run days", form: { kind: "runs" as const } }] : []), { id: "add-commitment", label: "Add a regular session", form: { kind: "commitment" as const } }, ...(sports.length > 0 ? [{ id: "add-class", label: "Add a class", form: { kind: "class" as const, sports } }] : [])],
  });

  const told = new Map(focusFromIntake(intake).map((focus) => [focus.modality, focus]));
  const stances: SeasonDetailRow[] = MODALITIES.flatMap((modality) => {
    const focus = told.get(modality);
    if (!focus || (focus.until !== undefined && focus.until < today)) return [];
    const until = focus.until ? ` until ${day(focus.until)}` : "";
    return [{
      id: `stance-${modality}`, label: SEASON_LABEL[modality], value: focus.stance === "build" ? "Build" : `${focus.stance === "maintain" ? "Keep where it is" : "Pause"}${until}`, basis: focus.on ? `You told it · ${day(focus.on)}` : "You told it",
      edit: { kind: "stance", modality, stance: focus.stance, until: focus.until ?? null }, remove: { label: "Remove", tells: [{ kind: "clear-focus", modality }] },
    }];
  });
  const unset = MODALITIES.filter((modality) => !stances.some((row) => row.id === `stance-${modality}`));
  groups.push({ title: "What you want", rows: stances, ...(unset.length > 0 ? { adds: [{ id: "add-stance", label: "Add a sport", form: { kind: "stance" as const, modalities: unset } }] } : {}) });

  const avoided = avoidFromIntake(intake, today);
  if (avoided.length > 0) {
    groups.push({
      title: "Cannot do",
      rows: avoided.map((entry) => ({
        id: `avoid-${entry.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, label: sentence(entry.label), value: entry.from || entry.until ? `${entry.from ? `From ${day(entry.from)}` : ""}${entry.from && entry.until ? " " : ""}${entry.until ? `${entry.from ? "until" : "Until"} ${day(entry.until)}` : ""}` : "No end date", basis: "You told it",
        remove: { label: "Remove", tells: [{ kind: "clear-avoid", label: entry.label }] },
      })),
    });
  }

  if (input.injuries.length > 0) groups.push({
    title: "Injuries",
    rows: input.injuries.map((injury) => ({
      id: `injury-${injury.id}`, label: sentence(injuryName(injury)), value: sentence(injury.severity), basis: `You told it · ${day(injury.startedOn.slice(0, 10))}`,
      edit: { kind: "injury", id: injury.id, name: injuryName(injury), severity: injury.severity }, remove: { label: "Healed", tells: [{ kind: "injury-resolved", id: injury.id, area: injuryName(injury) }] },
    })),
  });

  const athlete = isRow(intake["athlete"]) && intake["athlete"]["provenance"] === "reported" ? intake["athlete"] : null;
  const text = (key: string): string | null => (athlete && typeof athlete[key] === "string" && athlete[key].trim() !== "" ? athlete[key].trim() : null);
  const figure = (key: string): number | null => (athlete && typeof athlete[key] === "number" && Number.isFinite(athlete[key]) ? athlete[key] : null);
  const you: DetailEdit = { kind: "you", sex: text("sex"), birthYear: figure("birthYear"), heightCm: figure("heightCm"), trainingYears: figure("trainingYears"), trainingBackground: text("trainingBackground") };
  const basics = [text("sex") ? sentence(text("sex")!) : null, figure("birthYear") !== null ? `born ${figure("birthYear")}` : null, figure("heightCm") !== null ? `${figure("heightCm")} cm` : null].filter(Boolean);
  const history = [figure("trainingYears") !== null ? `${figure("trainingYears")} years` : null, text("trainingBackground") ? sentence(text("trainingBackground")!) : null].filter(Boolean);
  const stamped = athlete && typeof athlete["reportedOn"] === "string" ? `You told it · ${day(athlete["reportedOn"])}` : athlete ? "You told it" : null;
  groups.push({
    title: "You",
    rows: [
      { id: "you", label: "Basics", value: basics.length > 0 ? basics.join(", ") : null, basis: basics.length > 0 ? stamped : null, edit: you },
      { id: "history", label: "Training background", value: history.length > 0 ? history.join(", ") : null, basis: history.length > 0 ? stamped : null, edit: you },
    ],
  });

  const notes = notesFromIntake(intake);
  groups.push({
    title: "Notes",
    rows: notes.map((note, index) => ({ id: `note-${index}`, label: "Note", value: note.text, basis: typeof note["reportedOn"] === "string" ? `You told it · ${day(note["reportedOn"])}` : "You told it", remove: { label: "Remove", tells: [{ kind: "clear-note", text: note.text }] } })),
    adds: [{ id: "add-note", label: "Add a note", form: { kind: "note" } }],
  });
  return groups;
}
