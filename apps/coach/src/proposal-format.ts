import { z } from "zod/v4";
import { addDaysISO } from "../../../packages/domain/src/swimming";
import { ESTIMATED_SET_SECONDS } from "../../../packages/domain/src/strength-evidence";
import { intervalSeconds, ProposalError, statedSeconds, stepFacts } from "./proposal-repair";
import { renderObservation, type Figures } from "./proposal-evidence";
import type { editScope } from "./proposal-edit";
import { trainingHistory } from "./recall";
import { bridge, checkBridge } from "./season-path";
import { liftDecisions, liftTime } from "./lift-decision";
import { liftChoice, positions, prescribeLifts, type Lift, type LiftChoice } from "./strength";
import { booked, checkOutlook, committedTime, days, goalSports, labels, liftPosition, liftProgress, observations, optionsForDay, outlook,
  outlookTime, outside, plan, recordedSet, relevantGoals, session, sports, timingsFit, type Evidence, type Journal, type Plan } from "./training";

const text = session.shape.steps.element;
const interval = z.strictObject({
  repeats: z.int().min(2),
  // A fresh string: a described clone of `text` keeps bounds Azure rejects.
  work: z.string().trim().min(1).describe("What one repeat is and how hard, without the count, its time or the recovery."),
  workSeconds: z.int().positive().nullable().describe("Time of one repeat; null when it is not done to the clock."),
  recoverySeconds: z.int().nonnegative(),
  recoveryAfterLast: z.boolean().describe("Whether the recovery also follows the last repeat."),
});
type Interval = z.infer<typeof interval>;
const span = (seconds: number) => seconds % 60 ? `${seconds} s` : `${seconds / 60} min`;
const intervalStep = ({ repeats, work, workSeconds, recoverySeconds, recoveryAfterLast }: Interval) =>
  `${repeats} × ${workSeconds === null ? "" : `${span(workSeconds)}: `}${work.replace(/[\s.]+$/, "")}.` +
  (recoverySeconds ? ` ${span(recoverySeconds)} recovery ${recoveryAfterLast ? "after every repeat" : "between repeats"}.` : "");
const sport = session.shape.sport;
const omissions = {
  paused: z.array(z.strictObject({ sport, reason: text })),
  restReason: text.nullable(),
};
const cues = {
  steady_speed: { aim: "Keep the same speed from the first rep to the last.", check: "the last rep moves as smoothly as the first" },
  consistent_range: { aim: "Maintain a consistent range of motion.", check: "you keep the same range of motion on every rep" },
  stable_technique: { aim: "Hold a stable position throughout the movement.", check: "your position stays stable through every rep" },
  even_sides: { aim: "Move both sides evenly.", check: "both sides move together on every rep" },
};
const technique = z.enum(Object.keys(cues) as (keyof typeof cues)[]);
const cue = z.union([technique, recordedSet.shape.rpe.unwrap()]);
function purposeFor(options: (keyof typeof cues)[]) {
  return options.length ? z.union([text, z.strictObject({ cue: z.enum(options) })])
    .describe("Training aim or intended feel without set or rep language. For a technique goal, reference a cue from this workout's lift steps.") : text;
}

const words = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const dose = /\d\s*(?:kg|lb|%|[x×]\s*\d)/iu;
const absoluteLoad = (value: string) => /(?:^|[^\p{L}])(?:kg|kilogram|lb|pound)s?(?!\p{L})/iu.test(value.normalize("NFKC"));
const liftCountUnit = /\b(?:sets?|reps?|repetitions?)\b/u;
// In a step or reassessment, "rep speed" and "last set effort" are checks, not counts.
const countedWork = /\b(?:sets|reps|repetitions|(?:set|rep|repetition)\s+of)\b|(?:\d\s*|\p{Pd})(?:sets?|reps?|repetitions?)\b/iu;
function hasDose(value: string) {
  const normalized = value.normalize("NFKC");
  return dose.test(normalized) || countedWork.test(normalized);
}

const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" });
const weekdays = new Set(days.flatMap((day, i) => [day.toLowerCase(), weekday.format(i * 86_400_000).toLowerCase()]));
const namesDay = (value: string) => words(value).split(" ").some(word => weekdays.has(word));

export const explanation = z.strictObject({
  basedOn: z.array(z.strictObject({ date: z.iso.date(), sport })).max(2),
  tradeoff: text.max(320), why: text.max(320),
});

// Recall deliberately matches prefixes. Here "strengthen" isn't a claim about
// strength training: only match whole words based on the sport and its label.
const sportTerms = sports.map(sport => {
  const terms = [sport, labels[sport].toLowerCase()].flatMap(name => {
    const stem = name.endsWith("e") ? name.slice(0, -1) : name.replace(/([aeiou])([bcdfghjklmnpqrstvwxyz])$/, "$1$2$2");
    return [name, `${name}s`, `${stem}ing`];
  });
  return { sport, terms };
});

function mentionedSports(line: string) {
  const tokens = new Set(words(line).split(" "));
  return sportTerms.filter(({ terms }) => terms.some(t => tokens.has(t))).map(({ sport }) => sport);
}

/** Scope by the delivered prescription, not by verbs like "add" or "skip".
 * A second source of set/rep guidance can conflict even without a lift name. */
function checkNarrative(line: string, supported: ReadonlySet<string>, sessions: Plan["sessions"], path: string[]) {
  if (namesDay(line) || mentionedSports(line).some(s => !supported.has(s)))
    throw new ProposalError("schedule_mismatch", "Refer to the week's work, pauses and commitments or cite the observation in basedOn. Leave days and counts to the schedule.", path);
  const lifts = sessions.flatMap(s => s.lifts ?? []);
  if (!lifts.length) return;
  const tokens = ` ${words(line)} `;
  const individualLift = lifts.some(lift => {
    const name = words(lift.exercise.replace(/\s*\([^)]*\)\s*$/, ""));
    const movement = name.split(" ").at(-1)!;
    return tokens.includes(` ${name} `) || (movement.length >= 3 &&
      (tokens.includes(` ${movement} `) || tokens.includes(` ${movement}s `)));
  });
  if (liftCountUnit.test(tokens) || individualLift || dose.test(line.normalize("NFKC")))
    throw new ProposalError("lift_dose", "Describe effort or technique at sport level. Omit movement names, loads and all set or rep language, even for past work.", path);
}

export function proposalMessage(value: z.infer<typeof explanation>, athlete: Evidence, state: Journal,
  { proposal, weekSports }: { proposal: Plan; weekSports: ReadonlySet<string> }, figures: Figures) {
  const { basedOn, why, tradeoff } = value;
  const history = basedOn.length ? trainingHistory(athlete, state) : [];
  const supported = new Set(weekSports);
  const cited = new Set<string>();
  for (const { date, sport } of basedOn) {
    const key = `${date}:${sport}`;
    const matches = history.filter(row => row.date === date && row.sport === sport);
    if (matches.length !== 1 || cited.has(key))
      throw new ProposalError("evidence_reference", "Reference each recorded workout once. Omit a reference if its date and sport do not identify one workout.", ["message"]);
    cited.add(key);
    supported.add(sport);
  }
  const { prose, expanded } = renderObservation(why, figures, cited);
  if ([prose, tradeoff].some(line => /[\p{N}{}]/u.test(line) || absoluteLoad(line)))
    throw new ProposalError("schedule_mismatch", "Use a verified figure in why for measurements. Keep tradeoff qualitative.", ["message"]);
  // A reference supports discussing a sport, not a second lift prescription.
  checkNarrative(prose, supported, proposal.sessions, ["message", "why"]);
  checkNarrative(tradeoff, weekSports, proposal.sessions, ["message", "tradeoff"]);
  return `${tradeoff} ${expanded}`;
}

function liftForms(name: string) {
  return [` ${name} `, ` ${name}${/(?:s|x|ch|sh|z)$/u.test(name) ? "es" : "s"} `];
}

function coverage(athlete: Evidence, state: Journal, available: Set<string>) {
  const external = new Set(outside(athlete, state).map(row => row.sport));
  const reserved = new Set([...external, ...booked(athlete, state.week).map(row => row.sport),
    ...state.results.filter(r => r.minutes > 0).map(r => r.session.sport)]);
  const accounted = new Set([...reserved, ...observations(athlete, state.week).map(row => row.sport)]);
  const used = committedTime(athlete, state);
  const eligible = new Set([...available].filter(s =>
    athlete.weeklyLimit === null || used.minutes < athlete.weeklyLimit || used.reserved.some(r => r.sport === s && !r.outside)));
  function explain(rows: { sport: string }[], paused: { sport: keyof typeof labels; reason: string }[], rest: string | null,
    from: string, path: PropertyKey[], through?: string) {
    const active = new Set(rows.map(r => r.sport));
    const excluded = new Set(paused.map(p => p.sport));
    if ((rest && active.size) || paused.length !== excluded.size || paused.some(p => active.has(p.sport)))
      throw new ProposalError("schedule_mismatch", "Do not mark scheduled sports as paused or a training schedule as rest.", path);
    const unavailable = (s?: string) => through && (through < from ||
      athlete.absences.some(a => (!a.modality || a.modality === s) && a.from <= from && a.until >= through));
    const empty = !active.size && !(through ? external : accounted).size && (through ? !unavailable() : eligible.size > 0);
    if (empty && !rest) throw new ProposalError(through ? "empty_phase" : "empty_week",
      "Give a restReason for deliberately leaving all work out, or include the intended training.", path);
    const goals = relevantGoals(athlete.goals, from).filter(g =>
      (!g.startsOn || g.startsOn <= (through ?? addDaysISO(state.week, 6))) &&
      [g.statedPriority, g.eventRecord?.priority].some(p => p === "A" || p === "B"));
    // Recorded work outside the plan is the model's to weigh, so leaving a priority sport out still needs a reason.
    const priority = new Set(goals.flatMap(goalSports));
    const covered = through ? external : reserved;
    for (const s of sports) {
      if (!priority.has(s) || active.has(s) || covered.has(s) || excluded.has(s) || rest || (!through && !eligible.has(s))) continue;
      if (unavailable(s)) continue;
      throw new ProposalError("priority_omitted", `Include ${labels[s]} or explain the omission in paused.`, path);
    }
    return [rest, ...paused.map(p => `${labels[p.sport]}: ${p.reason}`)].filter(Boolean).join(" ");
  }
  return { explain, accounted };
}

export function proposalFormat(athlete: Evidence, state: Journal, carry: Plan["phases"], exercises: ReadonlyMap<string, string>,
  edits?: ReturnType<typeof editScope>, subject?: string) {
  const dates = [...new Set(relevantGoals(athlete.goals, state.week).flatMap(g => g.date ? [g.date] : []))].sort();
  const example = z.strictObject({ ...outlook.shape, ...omissions, bridge }).superRefine(checkOutlook)
    .refine(value => athlete.weeklyLimit === null || outlookTime(athlete, state, value).minutes <= athlete.weeklyLimit,
      { message: `Keep the week including fixed and outside commitments within the stated ${athlete.weeklyLimit} minutes.` });
  const phase = plan.shape.phases.element.extend({ outlook: example });
  const milestones = z.array(phase).min(1).describe(`In date order. Include every goal date as a phase end: ${dates.join(", ")}.`);
  const lifts = [...exercises.keys()];
  const names = [...new Set([...lifts, ...exercises.values()].map(words))].filter(Boolean).flatMap(liftForms);
  let accessories: string[] | undefined;
  function namedLift(value: string, inStep = false) {
    let line = ` ${words(value)} `;
    if (!names.some(name => line.includes(name))) return false;
    // Ignore only the longer recorded label, not a separate instruction in the same step.
    accessories ??= [...new Set(trainingHistory(athlete, state).flatMap(row => row.sets?.map(s => words(s.exercise)) ?? []))]
      .filter(label => !names.includes(` ${label} `) && names.some(name => ` ${label} `.includes(name)))
      .flatMap(liftForms);
    for (const label of accessories) line = line.replaceAll(label, " _ ");
    const counted = hasDose(value);
    return names.some(name => {
      const at = line.lastIndexOf(name);
      return at >= 0 && (counted || (inStep && (line.startsWith(name) || /\d/u.test(line.slice(0, at)))));
    });
  }
  function checkDose(line: string, path: PropertyKey[], mainLiftPurpose = false) {
    if (absoluteLoad(line) || (mainLiftPurpose && (hasDose(line) || liftCountUnit.test(words(line)))) || namedLift(line))
      throw new ProposalError("lift_dose", "Describe effort or technique without weights, sets or reps. Keep the prescription in the lift step.", path);
  }
  const step = z.strictObject({ exercise: z.enum(lifts), choice: liftChoice, restSeconds: z.int().positive(), cue });
  const steps = z.array(lifts.length ? z.union([text, step, interval]) : z.union([text, interval])).min(1);
  const purpose = purposeFor(lifts.length ? technique.options : []);
  const techniques = (items: z.infer<typeof steps>) => [...new Set(items.flatMap(item =>
    typeof item !== "string" && "cue" in item && typeof item.cue === "string" ? [item.cue] : []))];
  const stepMinutes = session.shape.stepMinutes.unwrap().nullable();
  const workoutsFor = (choices: (typeof sports)[number][]) => {
    const workouts = z.array(z.strictObject({
      sport: z.enum(choices), minutes: session.shape.minutes, purpose, steps, stepMinutes,
    }));
    return athlete.allowsDoubles === false ? workouts.max(1) : workouts;
  };
  // One workout shape for every day keeps the wire schema within the provider's property limit;
  // each day's own sports are described there and checked here.
  const slots = days.flatMap(day => {
    const choices = optionsForDay(athlete, state, day);
    return choices.length ? [[day, choices] as const] : [];
  });
  const available = new Set<string>(slots.flatMap(([, choices]) => choices));
  const workouts = available.size ? workoutsFor(sports.filter(s => available.has(s))) : undefined;
  const dayShape = z.strictObject(Object.fromEntries(slots.map(([day]) => [day, workouts!]))).superRefine((value, context) => {
    for (const [day, choices] of slots) value[day]!.forEach((workout, i) => {
      if (!choices.includes(workout.sport))
        context.addIssue({ code: "custom", path: [day, i, "sport"], message: `${day} allows only ${choices.join(", ")}.` });
    });
  });
  const week = new Set(slots.map(([, choices]) => choices.join())).size > 1
    ? dayShape.describe(`Sports allowed by day: ${slots.map(([day, choices]) => `${day} ${choices.join("/")}`).join("; ")}.`)
    : dayShape;
  const fields = {
    ...(edits && { changes: edits.changes }),
    progression: plan.shape.block.max(320).describe("Block length and adaptation by sport. No timetable, individual lifts, sets or reps."),
    reassess: plan.shape.reassess, intent: z.array(sport), ...omissions, week,
  };
  const schema = edits?.selected ? z.strictObject({ revision: z.null(), milestones: z.null(), ...fields })
    : carry.length ? z.strictObject({ revision: plan.shape.revision.unwrap().nullable(), milestones: milestones.nullable(), ...fields })
    : z.strictObject({ milestones, ...fields });
  const format = edits?.moves ? z.union([schema, edits.moves]) : schema;
  const { explain, accounted } = coverage(athlete, state, available);
  const committed = sports.filter(s => accounted.has(s) || Object.hasOwn(athlete.fixedMinutes ?? {}, s));
  function build(value: z.output<typeof format>) {
    checkDose(value.reassess, ["proposal", "reassess"]);
    if ("moves" in value) {
      if (!edits) throw new ProposalError("edit_scope", "There is no week to move.");
      const moved = edits.move(value);
      return { ...moved, kept: moved.proposal.sessions, weekSports: new Set([...committed, ...moved.proposal.sessions.map(s => s.sport)]) };
    }
    checkDose(value.progression, ["proposal", "progression"]);
    if (value.restReason) checkDose(value.restReason, ["proposal", "restReason"]);
    value.paused.forEach((p, i) => checkDose(p.reason, ["proposal", "paused", i, "reason"]));
    const change = "revision" in value ? value.revision : null;
    if (change) checkDose(change.reason, ["proposal", "revision", "reason"]);
    if (carry.length && (change?.scope === "season") !== !!value.milestones)
      throw new ProposalError("season_review", "Only a season revision replaces the remaining milestones.");
    const choices = new Map<string, LiftChoice>();
    const notes: string[] = [];
    const decisions = liftDecisions();
    const sessions = slots.flatMap(([day]) => value.week[day]!.map(({ stepMinutes, purpose, ...s }, i) => {
      const path = ["proposal", "week", day, i];
      const selected = s.steps.flatMap(item => typeof item === "string" || !("exercise" in item) ? [] : [exercises.get(item.exercise)!]);
      if (selected.length && s.sport !== "strength" && s.sport !== "hyrox")
        throw new ProposalError("lift_sport", `Name lifts only for strength or HYROX sessions, not ${labels[s.sport]}.`);
      if (selected.length > 4 || new Set(selected).size !== selected.length)
        throw new ProposalError("lift_selection", "Use at most four main lifts per workout, one step per lift.");
      if (typeof purpose === "string") checkDose(purpose, [...path, "purpose"], selected.length > 0);
      else if (!techniques(s.steps).includes(purpose.cue))
        throw new ProposalError("lift_cue", "Reference a technique check used in this workout or give a plain training aim.", [...path, "purpose"]);
      const prescribed: Lift[] = [];
      let rest = 0, estimate = 0;
      const short: string[] = [];
      const timed = s.steps.reduce((sum, item) => sum +
        (typeof item === "string" ? stepFacts(item).seconds ?? 0 : "repeats" in item ? intervalSeconds(item) : 0), 0);
      const steps = s.steps.map((item, j) => {
        if (typeof item === "string" || "repeats" in item) {
          const line = typeof item === "string" ? item : item.work;
          if (absoluteLoad(line) || namedLift(line, true))
            throw new ProposalError("lift_dose", "Use a structured main lift or relative effort for accessory work. No absolute loads in text.", [...path, "steps", j]);
          return typeof item === "string" ? item : intervalStep(item);
        }
        const exercise = exercises.get(item.exercise)!;
        const progress = liftProgress(athlete, state, exercise);
        if (item.choice === "repeat" && !progress.previousStep)
          throw new ProposalError("lift_selection", "Repeat only a lift with a previous prescription.", [...path, "steps", j]);
        if (choices.has(exercise) && choices.get(exercise) !== item.choice)
          throw new ProposalError("lift_selection", "Choose the same wave step for every exposure to this lift.", [...path, "steps", j]);
        choices.set(exercise, item.choice);
        const lift = prescribeLifts(athlete.maxes, [exercise], liftPosition(progress, item.choice))[0]!;
        prescribed.push(lift);
        decisions.add(lift, progress, item.choice);
        const { setsMin, setsMax } = lift;
        const time = liftTime(lift, item.restSeconds);
        rest += time.rest;
        estimate += time.estimate;
        const availableSeconds = Math.min(s.minutes * 60 - timed - (rest - time.rest), (stepMinutes?.[j] ?? s.minutes) * 60);
        if (time.rest >= availableSeconds)
          throw new ProposalError("lift_time", `Leave time for the reps: ${setsMin - 1} mandatory rests share ${availableSeconds} seconds with the work.`,
            [...path, "steps", j, "restSeconds"]);
        const budget = stepMinutes?.[j];
        if (budget !== undefined && time.estimate > budget * 60)
          short.push(`${exercise} may need about ${Math.ceil(time.estimate / 60)} min and has ${budget}`);
        const check = typeof item.cue === "number" ? `effort stays at or below RPE ${item.cue}` : cues[item.cue].check;
        const instruction = `${exercise}: Rest ${item.restSeconds} s between sets.`;
        return setsMin === setsMax ? `${instruction} Check that ${check}.`
          : `${instruction} After ${setsMin} sets, add one at a time (up to ${setsMax} total) only if time allows and ${check}.`;
      });
      // A large session total can hide one lift's step being too short, so each is checked against its own.
      if (short.length || (estimate && estimate + timed > s.minutes * 60)) {
        const required = Math.floor((rest + timed) / 60);
        notes.push(`${day}: ${required ? `required rests and stated timed work take at least ${required} min. ` : ""}Estimating ${ESTIMATED_SET_SECONDS} s a set, ` +
          (short.length ? `${short.join("; ")}, before warm-up sets and changeovers.`
            : `it may take about ${Math.ceil((estimate + timed) / 60)} min, before warm-up sets, changeovers and untimed work.`));
      }
      const floors = s.steps.map(item => typeof item === "string" ? statedSeconds(item) : "repeats" in item ? intervalSeconds(item) : 0);
      const floor = floors.reduce((sum, seconds) => sum + seconds, 0);
      // Work without a clock has no known pace, but its recoveries cannot take all the time there is.
      const unclocked = s.steps.map(item => typeof item !== "string" && "repeats" in item && item.workSeconds === null);
      const noRoom = (seconds: number, minutes: number, open: boolean) => seconds > minutes * 60 || (open && seconds === minutes * 60);
      if (noRoom(floor, s.minutes, unclocked.includes(true)))
        throw new ProposalError("step_minutes", `${day}: the stated times take at least ${Math.ceil(floor / 60)} min` +
          `${unclocked.includes(true) ? ", besides the work itself" : ""}. Fit the work to the workout.`, path);
      if (stepMinutes && (!timingsFit(steps, stepMinutes, s.minutes) || floors.some((seconds, j) => noRoom(seconds, stepMinutes[j]!, unclocked[j]!)) || s.steps.some((item, j) => {
        const { seconds } = stepFacts(item);
        if (typeof item !== "string" && "repeats" in item && item.workSeconds !== null)
          return stepMinutes[j] !== Math.ceil(intervalSeconds(item) / 60);
        return seconds !== undefined && seconds !== stepMinutes[j]! * 60;
      })))
        throw new ProposalError("step_minutes", "Step times must match the workout.", [...path, "stepMinutes"]);
      return { ...s, day, title: labels[s.sport], purpose: typeof purpose === "string" ? purpose : cues[purpose.cue].aim,
        steps, ...(stepMinutes && { stepMinutes }), ...(prescribed.length && { lifts: prescribed }) };
    }));
    if (value.intent.length !== sessions.length || sessions.some((s, i) => value.intent[i] !== s.sport))
      throw new ProposalError("schedule_mismatch", "Match the intended sports to the new workouts in day order.");
    const from = state.week > athlete.asOf ? state.week : athlete.asOf;
    const changes = edits?.changes.parse(value.changes);
    const kept = edits && changes ? edits.editable.filter(row => !changes.refs.includes(row.ref)) : [];
    const reason = explain([...kept, ...sessions], value.paused, value.restReason, from, ["proposal"]);
    // Scope is broader than delivered work. Describing a pause or a reservation
    // does not add a session or satisfy the checks above.
    const weekSports = new Set([...committed, ...kept.map(s => s.sport), ...value.intent, ...value.paused.map(p => p.sport)]);
    let start = from;
    const phases = value.milestones?.map(({ outlook: { paused, restReason, bridge, ...outlook }, ...p }, i) => {
      const why = explain(outlook.sports, paused, restReason, start, ["proposal", "milestones", i, "outlook"], p.through);
      const path = checkBridge(bridge, value.milestones?.[i - 1], p.through, outlook, i, athlete, state);
      if (p.through >= start) start = addDaysISO(p.through, 1);
      return { ...p, outlook: path ? { ...outlook, bridge: path.terms } : outlook,
        rationale: [p.rationale, why, path?.summary].filter(Boolean).join(" ") };
    }) ?? edits?.selected?.phases ?? carry;
    const proposal = plan.parse({
      phases, ...(change && { revision: change }),
      block: [value.progression, reason].filter(Boolean).join(" "), reassess: value.reassess, sessions,
      ...(choices.size && { loading: positions([...choices].map(([exercise, choice]) => ({
        exercise, ...liftPosition(liftProgress(athlete, state, exercise), choice),
      }))) }),
    });
    const edit = changes && edits?.revise(changes, proposal, subject);
    const final = edit?.proposal ?? proposal;
    if (changes && edits) {
      const scope = new Set([...weekSports, ...edits.editable.filter(row => changes.refs.includes(row.ref)).map(s => s.sport)]);
      checkDose(changes.reason, ["proposal", "changes", "reason"]);
      checkNarrative(changes.reason, scope, final.sessions, ["proposal", "changes", "reason"]);
    }
    checkNarrative(value.progression, weekSports, final.sessions, ["proposal", "progression"]);
    return { proposal: final, kept: edit?.kept ?? [], weekSports, details: [...edit?.details ?? [], ...decisions.lines(), ...notes] };
  }
  function repairStep(value: unknown, kind: unknown, steps: unknown[]) {
    if (typeof value === "object" && value !== null && "repeats" in value) return interval;
    if (!lifts.length || (kind !== "strength" && kind !== "hyrox")) return text;
    const selection = z.object({ exercise: step.shape.exercise });
    if (typeof value !== "string") {
      const label = selection.safeParse(value).data?.exercise;
      return label ? step.extend({ exercise: z.enum([label]) }) : step;
    }
    // Only a single, unambiguous exercise label with optional numeric notation selects a lift.
    const match = words(value.normalize("NFKC").replace(/\b\d+\s*[x×]\s*\d+\b(?:\s+at(?=\s+\d))?/giu, " ")
      .replace(/\b\d+(?:[.,]\d+)?\s*(?:kg|lb)s?\b/giu, " "));
    const matches = [...exercises].filter(([shared, original]) => words(shared) === match || words(original) === match);
    const label = matches[0]?.[0];
    if (!label || matches.length !== 1 || !namedLift(value, true)) return text;
    const selected = steps.flatMap(s => selection.safeParse(s).data?.exercise ?? []);
    if (selected.length >= 4 || selected.includes(label)) return text;
    return step.extend({ exercise: z.enum([label]) });
  }
  // Project only validated coordinates and choices, never draft prose or
  // unshared lift labels. Retained sessions already have refs in editable.
  function lockedWork(raw: unknown) {
    const value = format.safeParse(raw).data;
    if (!value) return;
    if ("moves" in value) return { moves: value.moves.slice(0, 28).map(({ ref, day }) => {
      const source = edits!.editable.find(s => s.ref === ref)!;
      return { ref, from: source.day, day, sport: source.sport, minutes: source.minutes };
    }) };
    const changed = edits?.changes.safeParse(value.changes).data;
    const sessions = slots.flatMap(([day]) => value.week[day]!.map(({ sport, minutes, steps }) => ({
      day, sport, minutes, lifts: steps.flatMap(item => typeof item === "string" || !("exercise" in item) ? [] :
        [{ continueIndex: lifts.indexOf(item.exercise), choice: item.choice }]).slice(0, 4),
    })));
    return { sessions: sessions.slice(0, 28), replaced: changed?.refs.slice(0, 28) };
  }
  return { format, build, components: {
    lockedWork,
    purpose: (items: unknown[]) => purposeFor(techniques(steps.parse(items))),
    step: repairStep, phase, phaseFields: phase.shape, outlook: example, milestones, text, explanation, sport, mentionedSports,
    progression: fields.progression, committed,
  } };
}
