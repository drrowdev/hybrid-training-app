import { eventLegs, eventName, isOngoingGoal, plannedEvents, relevantFrom, type EventKind, type TrainingEvent } from "./events";
import type { Modality } from "./plan-eval";
import type { LayoutSession, WeekLayout } from "./week-layout";
import type { decisionHistory } from "./planning-checks";
import { stationKeyForSlug } from "../hyrox/materialize-actuals";
import { sharedSeedCatalog } from "./seed-catalog";
import type { CoachPart, PartMovement } from "./session-parts";
import { mondayOf, weeksBetween, type SkeletonKind } from "./progression-skeleton";

/**
 * What coaches do for the weeks to an event, as data: the least sessions of a sport a week has, how many hard sessions it has by how near the event is, and what changes as it nears. A named default and not a fact about the athlete
 * (`GUIDELINES` in `plan-guidelines.ts` checks a layout against it and shows what it departs from, DC-K4). Several events share a week: the least sessions of a sport is the most any one of them asks and never their sum, and a session serves
 * every event it suits, so a ride is for a 70.3 and for a long ride alike. Sources: Mosley (MyProCoach, 26 Feb 2025) and Trindall (19 Feb 2026), read in full: Mosley gives two swims, two rides, two runs and two short lifts a week, a bike week of
 * intervals and a long ride, and a run week of one quality run and one long; Trindall 2 to 3 swims, 2 to 3 rides with one long, 3 runs, base 40 to 50% of a plan, build 30 to 40%, peak 10 to 15%, a taper of 1 to 3 weeks and two quality
 * sessions in a week. The IRONMAN 70.3 16-week guide (Newsom, 4 Aug 2026), read for its sessions per sport (two is enough to finish, three the sweet spot) and its 80/20 split, and from a research pass for its phases (base 16 to 13 weeks
 * out, build 12 to 9, specific 8 to 5, a taper of 10 to 14 days). From a research pass and not read in full: Onward Physical Therapy's 16-week HYROX plan (11 May 2026), Lycan Strength (2026) and Centr (24 Feb 2026) for the station work and the
 * simulations, and the ROUVY 12-week long-distance plan (11 Dec 2026) for the long ride. The wiki page `coach-programming-practice.md` has each with what it says.
 */
export type Phase = "base" | "build" | "specific" | "taper";

/** Weeks to an event: from 13 on is base, 9 to 12 build, 3 to 8 specific and the last 2 a taper. The sources' own windows differ by a week or two, so the edges are a default. */
export const phaseOf = (weeksOut: number): Phase => (weeksOut <= 2 ? "taper" : weeksOut <= 8 ? "specific" : weeksOut <= 12 ? "build" : "base");

/** The least sessions a week of each kind that an event is trained for has. Runs are only asked when the athlete's runs are not set by someone else. */
const SESSIONS: Record<EventKind, Partial<Record<Modality, number>>> = {
  general: {},
  hyrox: { hyrox: 1 },
  ride: { bike: 2 },
  run: { run: 2 },
  swim: { swim: 2 },
  triathlon: { swim: 2, bike: 2, run: 2 },
};

/** The shortest a session of a kind is taken to be: a sport whose minutes in the week cannot make this many sessions of it is not asked for them. */
const SESSION_FLOOR: Partial<Record<Modality, number>> = { swim: 20, bike: 30, hyrox: 20, run: 20 };

/** A repeated easy drill is a question about specificity, not evidence of recovery. */
export function singleEasyDrill(layout: WeekLayout, modality: Modality) {
  const sessions = Object.values(layout.days).flat().filter((session) => session.modality === modality);
  if (!sessions.length || sessions.some((s) => s.held || s.intensity !== "easy" || !s.parts?.length)) return;
  const drills = new Set(sessions.flatMap((s) => workSlugs(s.parts!)));
  return drills.size === 1 ? [...drills][0] : undefined;
}

function workSlugs(parts: NonNullable<LayoutSession["parts"]>) {
  return parts.flatMap((part) => part.kind === "circuit" ? part.movements.filter((m) => m.role !== "warmup").map((m) => m.slug) :
    part.kind === "movement" && part.role === "warmup" ? [] : [part.slug]);
}

export function practiceToRevisit(practice: Practice | null, previous: WeekLayout | undefined, earlier: WeekLayout | undefined) {
  if (!practice || !previous || !earlier) return [];
  const sports = new Set(practice.events.filter((event) => event.phase === "specific")
    .flatMap(({ kind }) => Object.keys(SESSIONS[kind]) as Modality[]));
  return [...sports].flatMap((modality) => {
    const drill = practice.sessions[modality] && singleEasyDrill(previous, modality);
    return drill && drill === singleEasyDrill(earlier, modality)
      ? [{ modality, drill, prescribedWeeks: [earlier.weekStart, previous.weekStart] }] : [];
  });
}

/** A plan with different titles, durations or machines can still omit the
 * same preparation. Compare the work, never infer completion from a booking. */
export function eventWorkToReview(practice: Practice | null, history: ReturnType<typeof decisionHistory>,
  previous?: WeekLayout, earlier?: WeekLayout) {
  if (!practice) return [];
  return practice.events.flatMap((event) => {
    if (event.phase !== "specific" && event.phase !== "build") return [];
    return eventLegs(event).flatMap((modality) => {
      const limitedAllocation = practice.belowGuideline?.includes(modality);
      if (!practice.sessions[modality] && !limitedAllocation) return [];
      const recent = history.filter((entry) => entry.decision.modality === modality &&
        ["movement", "sequence", "longRide", "longestMetres"].includes(entry.decision.metric));
      const unresolved = recent.filter((entry) => entry.coverage === "complete" && entry.delivery !== "stated absence" &&
        entry.logged.status !== "fulfilled" && !recent.some((later) => later.weekStart > entry.weekStart &&
          later.decision.metric === entry.decision.metric && later.decision.slug === entry.decision.slug &&
          later.decision.then === entry.decision.then))
        .map(({ weekStart, decision, scheduled, logged }) => ({ weekStart, metric: decision.metric, slug: decision.slug,
          then: decision.then, scheduled: scheduled?.status, logged: logged.status }));
      const gaps = unresolved.filter((entry) => entry.logged !== "unknown");
      const unverified = unresolved.filter((entry) => entry.logged === "unknown" && entry.weekStart === previous?.weekStart);
      const isolated = modality === "hyrox" && previous && earlier &&
        [previous, earlier].every((layout) => isolatedPractice(layout, modality));
      if (!gaps.length && !unverified.length && !isolated && !limitedAllocation) return [];
      return [{ ...event, modality, gaps, ...(unverified.length && { unverified }),
        ...(limitedAllocation && { belowFrequencyGuide: true }), ...(isolated && { isolatedWeeks: [earlier.weekStart, previous.weekStart] }) }];
    });
  });
}

// This checks the prescribed order, not whether the athlete did the transition
// or whether it was at race pace. A movement's rest follows its work.
function linksStations(parts: readonly CoachPart[]) {
  const catalog = sharedSeedCatalog();
  const entry = (slug: string) => catalog.find((move) => move.slug === slug);
  const modalityOf = (slug: string) => {
    const modality = entry(slug)?.modality;
    return modality === "run" || modality === "row" || modality === "ski" ? modality : null;
  };
  const station = (move: PartMovement) => move.role === "warmup" ? null :
    modalityOf(move.slug) ?? stationKeyForSlug(move.slug) ?? (entry(move.slug)?.pattern === "carry" ? "farmers-carry" :
      move.slug === "burpee-broad-jump" ? move.slug : null);
  const cardio = (part: Extract<CoachPart, { kind: "cardio" }>, edge: number) => {
    const interval = part.intervals.at(edge);
    return interval && interval.effort !== "recovery" && !/\b(?:warm[-\s]?up|cool[-\s]?down)\b/i.test(interval.label)
      ? modalityOf(part.slug) : null;
  };
  const distinct = (a: string | null, b: string | null) => a !== null && b !== null && a !== b;
  return parts.some((part, index) => {
    if (part.kind === "circuit" && part.movements.some((move, i) => {
      const next = part.movements[i + 1] ?? (part.rounds > 1 ? part.movements[0] : undefined);
      return next && move.restSeconds === 0 && distinct(station(move), station(next));
    })) return true;
    const next = parts[index + 1];
    if (!next) return false;
    const first = next.kind === "circuit" ? next.movements[0] : next;
    if (!first) return false;
    if (part.kind === "cardio") {
      return next.kind !== "cardio" && distinct(cardio(part, -1), station(first));
    }
    const last = part.kind === "circuit" ? part.movements.at(-1) : part;
    if (!last || last.slug === first.slug) return false;
    return last.restSeconds === 0 && distinct(station(last), next.kind === "cardio" ? cardio(next, 0) : station(first));
  });
}

export function isolatedPractice(layout: WeekLayout, modality: Modality) {
  const sessions = Object.values(layout.days).flat().filter((s) => s.modality === modality);
  return sessions.length > 0 && sessions.every((session) =>
    !session.held && !!session.parts?.length && !linksStations(session.parts));
}

/** The least hard sessions of cardio or station work in a building week, by phase: one in base, two from 12 weeks out, one short one in a taper. */
const QUALITY: Record<Phase, number> = { base: 1, build: 2, specific: 2, taper: 1 };

type Lines = Partial<Record<Phase, readonly (string | { sport: Modality; text: string })[]>>;
const LINES: Record<EventKind, Lines> = {
  general: {},
  run: {
    base: ["One quality run and one long run each week."],
  },
  swim: {
    base: ["The swims are technique and endurance."],
  },
  hyrox: {
    base: ["One station session a week, and sled work inside a lift. A quarter simulation can come early in the block."],
    build: ["Running straight out of a station at least once a week, the runs someone else sets counting. A mini simulation every 1 to 2 weeks."],
    specific: ["Race-pace stations and running. A half simulation every 2 to 4 weeks, and one full simulation at least 10 days before the race."],
    taper: ["Short race-pace touches and much less volume. No further full simulation."],
  },
  triathlon: {
    base: [{ sport: "bike", text: "A harder ride (hills or intervals) and a long ride each week." },
      { sport: "swim", text: "The swims are technique and endurance." }],
    build: ["Intervals and race-pace work come in a little at a time.", { sport: "bike", text: "The long ride keeps building." }],
    specific: [{ sport: "bike", text: "Race-pace bike work." }, { sport: "swim", text: "Keep the swim sessions." }],
    taper: ["Volume down by a third to a half over 10 to 14 days, with the intensity kept."],
  },
  ride: {
    base: ["At least two rides a week: one of intervals or tempo, and a long ride that grows week by week."],
    build: ["The long ride keeps growing. A second long day straight after it, easy, is an option in some weeks."],
    specific: ["The longest ride comes about 3 weeks before the event."],
    taper: ["Two weeks, with volume down 40 to 60% and the intensity and the number of rides kept."],
  },
};

export type EventPhase = { event: string; kind: EventKind; phase: Phase } & ({ weeksOut: number } | { ongoing: true });

/** What a week owes the events it trains for. */
export type Practice = {
  belowGuideline?: Modality[];
  /** The least sessions of a kind the week has: the most any one event asks, not the sum. Absent for a kind nothing asks for, or whose minutes in the plan are too few for that many sessions. */
  sessions: Partial<Record<Modality, number>>;
  /** The least hard sessions of cardio or station work the week has; a run someone else sets as a quality run counts. */
  quality: number;
  events: EventPhase[];
  /** What changes as each event nears, in its phase, each said once. */
  lines: string[];
};

export type PracticeOptions = {
  /** Someone else sets the athlete's runs: the week is not asked for runs. */
  externalRuns?: boolean;
  /** Kinds of training someone else programs (the runs among them): the week is not asked for sessions of them. */
  external?: readonly Modality[];
  discretionary?: ReadonlySet<Modality>;
  /** The week is an event's race week: nothing is owed beyond the race itself. */
  race?: boolean;
  /** The week's plan, by kind: a kind whose minutes cannot make the sessions asked for is not asked for them. */
  planned?: Partial<Record<Modality, number>>;
};

/** The events the week is trained for: planned (A or B), not yet past, of a kind that asks for something, and, for a goal that starts later, from its first week. */
export const activeEvents = (events: readonly TrainingEvent[], weekStart: string): TrainingEvent[] =>
  plannedEvents(events).filter((event) => event.kind !== "general" && relevantFrom(event, weekStart) && !(event.goal === true && event.from !== undefined && event.from > weekStart));

/**
 * What the week owes, or null when no event asks for anything. A lighter week keeps its sessions and has no hard ones owed; a taper keeps its sessions and owes one short hard one; the weeks after an event and its race week owe nothing. A goal
 * with no race has no taper, and an open-ended goal (a `horizon`) has no day to count down to, so it stays in base. A taper phase belongs to a taper week: the week before a smaller race is a building week and is read as specific.
 */
export function practiceOf(events: readonly TrainingEvent[], weekStart: string, weekKind: SkeletonKind, options: PracticeOptions = {}): Practice | null {
  const active = activeEvents(events, weekStart);
  if (active.length === 0) return null;
  const phased = active.map((event): EventPhase => {
    if (isOngoingGoal(event)) return { event: eventName(event), kind: event.kind, ongoing: true, phase: "base" };
    const weeksOut = Math.max(0, weeksBetween(weekStart, mondayOf(event.date)));
    const timed = phaseOf(weeksOut);
    const phase: Phase = timed === "taper" && (event.goal === true || weekKind !== "taper") ? "specific" : timed;
    return { event: eventName(event), kind: event.kind, weeksOut, phase };
  });
  const quiet = weekKind === "recovery" || weekKind === "return" || options.race === true;
  const sessions: Partial<Record<Modality, number>> = {};
  const below = new Set<Modality>();
  const assigned = (sport: Modality) => !(sport === "run" && options.externalRuns) &&
    !options.external?.includes(sport) && !options.discretionary?.has(sport);
  const sports = (entry: EventPhase) => Object.keys(SESSIONS[entry.kind]) as Modality[];
  const applicable = phased.filter((entry) => sports(entry).some(assigned));
  if (!quiet) {
    for (const entry of applicable) {
      for (const [modality, asked] of Object.entries(SESSIONS[entry.kind]) as [Modality, number][]) {
        if (!assigned(modality)) continue;
        const floor = SESSION_FLOOR[modality] ?? 0;
        if (options.planned !== undefined && (options.planned[modality] ?? 0) < asked * floor) {
          below.add(modality);
          continue;
        }
        sessions[modality] = Math.max(sessions[modality] ?? 0, asked);
      }
    }
  }
  const quality = quiet || !applicable.length ? 0 : weekKind === "build" ? Math.max(...applicable.map((entry) => QUALITY[entry.phase])) : weekKind === "taper" ? 1 : 0;
  const lines = weekKind === "build" || weekKind === "taper" ? [...new Set(applicable.flatMap((entry) =>
    (LINES[entry.kind][entry.phase] ?? []).flatMap((line) => typeof line === "string" ? [line] : assigned(line.sport) ? [line.text] : [])))] : [];
  return { sessions, quality, events: phased, lines, ...(below.size ? { belowGuideline: [...below] } : {}) };
}
