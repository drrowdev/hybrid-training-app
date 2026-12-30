import { z } from "zod/v4";
import { addDaysISO } from "../../../packages/domain/src/swimming";
import { ProposalError, stepFacts } from "./proposal-repair";
import { goalSports, mentionedSports, trainingHistory } from "./recall";
import { fullDate } from "./record";
import { prescribeLifts } from "./strength";
import { booked, checkOutlook, committedTime, days, labels, liftProgress, observations, optionsForDay, outlook,
  outlookTime, outside, plan, recordedSet, relevantGoals, session, sports, timingsFit, type Evidence, type Journal, type Plan } from "./training";

const text = session.shape.steps.element;
const sport = session.shape.sport;
const omissions = {
  paused: z.array(z.strictObject({ sport, reason: text })),
  restReason: text.nullable(),
};
const cues = {
  steady_speed: "the last rep moves as smoothly as the first",
  consistent_range: "you keep the same range of motion on every rep",
  stable_technique: "your position stays stable through every rep",
  even_sides: "both sides move together on every rep",
};
const cue = z.union([z.enum(Object.keys(cues) as (keyof typeof cues)[]), recordedSet.shape.rpe.unwrap()]);

const words = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const dose = /\d\s*(?:kg|lb|%|[x×]\s*\d)/iu;
const absoluteLoad = (value: string) => /(?:^|[^\p{L}])(?:kg|kilogram|lb|pound)s?(?!\p{L})/iu.test(value.normalize("NFKC"));
const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" });
const weekdays = new Set(days.flatMap((day, i) => [day.toLowerCase(), weekday.format(i * 86_400_000).toLowerCase()]));
const namesDay = (value: string) => words(value).split(" ").some(word => weekdays.has(word));

export const explanation = z.strictObject({
  basedOn: z.array(z.strictObject({ date: z.iso.date(), sport })).max(2),
  why: text.max(320), tradeoff: text.max(320),
});

/** Keep schedule claims out of the two qualitative clauses. Render measurements
 * from unique observations, never from model-authored numbers or a guessed match. */
export function proposalMessage(value: z.infer<typeof explanation>, athlete: Evidence, state: Journal, proposal: Plan) {
  const { basedOn, why, tradeoff } = value;
  if ([why, tradeoff].some(line => mentionedSports(line).length || namesDay(line) || /\p{N}/u.test(line) || absoluteLoad(line)))
    throw new ProposalError("schedule_mismatch", "Use qualitative reasons without sport names, numbers or loads. Reference observations in basedOn.", ["message"]);
  const history = basedOn.length ? trainingHistory(athlete, state) : [];
  const lifts = new Set(proposal.sessions.flatMap(s => s.lifts?.map(l => l.exercise) ?? []));
  const cited = new Set<string>();
  const records = basedOn.map(({ date, sport }) => {
    const key = `${date}:${sport}`;
    const matches = history.filter(row => row.date === date && row.sport === sport);
    const [row] = matches;
    if (!row || matches.length !== 1 || cited.has(key))
      throw new ProposalError("evidence_reference", "Reference each recorded workout once. Omit a reference if its date and sport do not identify one workout.", ["message"]);
    cited.add(key);
    const loads = [...lifts].flatMap(name => {
      const kg = row.sets?.flatMap(s => s.exercise === name && s.kg !== undefined ? [s.kg] : []) ?? [];
      if (!kg.length) return [];
      const low = Math.min(...kg), high = Math.max(...kg);
      return [`${name} ${low === high ? low : `${low}–${high}`} kg`];
    });
    return [`${fullDate(date)} · ${labels[sport]}`, row.minutes && `${row.mayBeSetSpan ? "about " : ""}${row.minutes} min`,
      row.metres !== undefined && `${row.metres} m`, row.effort !== undefined && `effort ${row.effort}/10`, ...loads].filter(Boolean).join(" · ");
  });
  return [`${why} ${tradeoff}`, ...records.map(line => `Logged: ${line}`)].join("\n");
}

// Use the actual saved labels. A longer accessory name can share words with a main lift.
function namedLift(value: string, names: readonly string[]) {
  const line = ` ${words(value)} `;
  return names.find(name => {
    const at = line.indexOf(` ${name} `);
    if (at < 0) return false;
    return at === 0 || /\d/u.test(line.slice(0, at)) || dose.test(value.normalize("NFKC"));
  });
}

function coverage(athlete: Evidence, state: Journal, available: Set<string>) {
  const external = new Set(outside(athlete, state).map(row => row.sport));
  const accounted = new Set([...external, ...booked(athlete, state.week).map(row => row.sport),
    ...observations(athlete, state.week).map(row => row.sport),
    ...state.results.filter(r => r.minutes > 0).map(r => r.session.sport)]);
  const used = committedTime(athlete, state);
  const eligible = new Set([...available].filter(s =>
    athlete.weeklyLimit === null || used.minutes < athlete.weeklyLimit || used.reserved.some(r => r.sport === s && !r.outside)));
  return (rows: { sport: string }[], paused: { sport: keyof typeof labels; reason: string }[], rest: string | null,
    from: string, path: PropertyKey[], through?: string) => {
    const active = new Set(rows.map(r => r.sport));
    const covered = through ? external : accounted;
    const excluded = new Set(paused.map(p => p.sport));
    if ((rest && active.size) || paused.length !== excluded.size || paused.some(p => active.has(p.sport)))
      throw new ProposalError("schedule_mismatch", "Do not mark scheduled sports as paused or a training schedule as rest.", path);
    const unavailable = (s?: string) => through && (through < from ||
      athlete.absences.some(a => (!a.modality || a.modality === s) && a.from <= from && a.until >= through));
    const empty = !active.size && !covered.size && (through ? !unavailable() : eligible.size > 0);
    if (empty && !rest) throw new ProposalError(through ? "empty_phase" : "empty_week",
      "Give a restReason for deliberately leaving all work out, or include the intended training.", path);
    const goals = relevantGoals(athlete.goals, from).filter(g =>
      (!g.startsOn || g.startsOn <= (through ?? addDaysISO(state.week, 6))) &&
      [g.statedPriority, g.eventRecord?.priority].some(p => p === "A" || p === "B"));
    const priority = new Set(goals.flatMap(goalSports));
    for (const s of sports) {
      if (!priority.has(s) || active.has(s) || covered.has(s) || excluded.has(s) || rest || (!through && !eligible.has(s))) continue;
      if (unavailable(s)) continue;
      throw new ProposalError("priority_omitted", `Include ${labels[s]} or explain the omission in paused.`, path);
    }
    return [rest, ...paused.map(p => `${labels[p.sport]}: ${p.reason}`)].filter(Boolean).join(" ");
  };
}

export function proposalFormat(athlete: Evidence, state: Journal, carry: Plan["phases"], exercises: ReadonlyMap<string, string>) {
  const dates = [...new Set(relevantGoals(athlete.goals, state.week).flatMap(g => g.date ? [g.date] : []))].sort();
  const example = z.strictObject({ ...outlook.shape, ...omissions }).superRefine(checkOutlook)
    .refine(value => athlete.weeklyLimit === null || outlookTime(athlete, state, value).minutes <= athlete.weeklyLimit,
      { message: `Keep the week including fixed and outside commitments within the stated ${athlete.weeklyLimit} minutes.` });
  const phase = plan.shape.phases.element.extend({ outlook: example });
  const milestones = z.array(phase).min(1).describe(`In date order. Include every goal date as a phase end: ${dates.join(", ")}.`);
  const lifts = [...exercises.keys()];
  const names = [...new Set([...lifts, ...exercises.values()].map(words))].filter(Boolean).sort((a, b) => b.length - a.length);
  const step = z.strictObject({ exercise: z.enum(lifts), restSeconds: z.int().positive(), cue });
  const steps = lifts.length ? z.array(z.union([text, step])).min(1) : session.shape.steps;
  const stepMinutes = session.shape.stepMinutes.unwrap().nullable();
  const workoutsFor = (choices: (typeof sports)[number][]) => {
    const workouts = z.array(z.strictObject({
      sport: z.enum(choices), minutes: session.shape.minutes, purpose: text, steps, stepMinutes,
    }));
    return athlete.allowsDoubles === false ? workouts.max(1) : workouts;
  };
  // Share identical days in the wire schema without changing their allowed sports.
  const byChoice = new Map<string, ReturnType<typeof workoutsFor>>();
  const available = new Set<string>();
  const slots = days.flatMap(day => {
    const choices = optionsForDay(athlete, state, day);
    if (!choices.length) return [];
    for (const s of choices) available.add(s);
    const key = choices.join();
    const workouts = byChoice.get(key) ?? workoutsFor(choices);
    byChoice.set(key, workouts);
    return [[day, workouts] as const];
  });
  const week = z.strictObject(Object.fromEntries(slots));
  const progress = liftProgress(athlete, state);
  const fields = {
    progression: plan.shape.block.max(320).describe("Block length, adaptation and progression. No timetable or sport names."),
    reassess: plan.shape.reassess, intent: z.array(sport), ...omissions, week,
    ...(lifts.length && (progress.repeatWeek
      ? { returnToLifting: z.enum(["continue", "repeat", "lighter"]) }
      : { recoveryWeek: z.boolean() })),
  };
  const schema = carry.length ? z.strictObject({ revision: plan.shape.revision.unwrap().nullable(), milestones: milestones.nullable(), ...fields })
    : z.strictObject({ milestones, ...fields });
  const explain = coverage(athlete, state, available);
  function build(value: z.output<typeof schema>) {
    if (mentionedSports(value.progression).length || namesDay(value.progression))
      throw new ProposalError("schedule_mismatch", "Describe the adaptation and how it progresses. Leave sports and days to the schedule.", ["proposal", "progression"]);
    if (absoluteLoad(value.progression))
      throw new ProposalError("lift_dose", "Keep loads in the main lift steps.", ["proposal", "progression"]);
    if (absoluteLoad(value.reassess))
      throw new ProposalError("lift_dose", "Use basedOn for recorded loads and the main lift step for proposed loads.");
    const change = "revision" in value ? value.revision : null;
    if (carry.length && (change?.scope === "season") !== !!value.milestones)
      throw new ProposalError("season_review", "Only a season revision replaces the remaining milestones.");
    const choice = "returnToLifting" in value ? value.returnToLifting : undefined;
    const loading = {
      week: progress.repeatWeek && choice !== "continue" ? progress.repeatWeek : progress.week,
      recovery: choice === "lighter" || ("recoveryWeek" in value && value.recoveryWeek === true),
    };
    const sessions = slots.flatMap(([day]) => value.week[day]!.map(({ stepMinutes, ...s }, i) => {
      const path = ["proposal", "week", day, i];
      const selected = s.steps.flatMap(item => typeof item === "string" ? [] : [exercises.get(item.exercise)!]);
      if (selected.length && s.sport !== "strength" && s.sport !== "hyrox")
        throw new ProposalError("lift_sport", `Name lifts only for strength or HYROX sessions, not ${labels[s.sport]}.`);
      if (selected.length > 4 || new Set(selected).size !== selected.length)
        throw new ProposalError("lift_selection", "Use at most four main lifts per workout, one step per lift.");
      if (absoluteLoad(s.purpose) || (dose.test(s.purpose.normalize("NFKC")) && (selected.length || namedLift(s.purpose, names))))
        throw new ProposalError("lift_dose", "Keep main lift doses out of the workout purpose.", [...path, "purpose"]);
      const prescribed = selected.length ? prescribeLifts(athlete.maxes, selected, loading) : [];
      const steps = s.steps.map((item, j) => {
        if (typeof item === "string") {
          if (absoluteLoad(item) || namedLift(item, names))
            throw new ProposalError("lift_dose", "Use a structured main lift or relative effort for accessory work. No absolute loads in text.", [...path, "steps", j]);
          return item;
        }
        const exercise = exercises.get(item.exercise)!;
        const { setsMin, setsMax } = prescribed.find(l => l.exercise === exercise)!;
        const check = typeof item.cue === "number" ? `effort stays at or below RPE ${item.cue}` : cues[item.cue];
        const rest = `${exercise}: Rest ${item.restSeconds} s between sets.`;
        return setsMin === setsMax ? `${rest} Check that ${check}.`
          : `${rest} After ${setsMin} sets, add one at a time (up to ${setsMax} total) only if ${check}.`;
      });
      if (stepMinutes && (!timingsFit(steps, stepMinutes, s.minutes) || s.steps.some((item, j) => {
        const { seconds } = stepFacts(item);
        return seconds !== undefined && seconds !== stepMinutes[j]! * 60;
      })))
        throw new ProposalError("step_minutes", "Step times must match the workout.", [...path, "stepMinutes"]);
      return { ...s, day, title: labels[s.sport], steps, ...(stepMinutes && { stepMinutes }), ...(prescribed.length && { lifts: prescribed }) };
    }));
    if (value.intent.length !== sessions.length || sessions.some((s, i) => value.intent[i] !== s.sport))
      throw new ProposalError("schedule_mismatch", "Match the intended sports to the new workouts in day order.");
    const from = state.week > athlete.asOf ? state.week : athlete.asOf;
    const reason = explain(sessions, value.paused, value.restReason, from, ["proposal"]);
    let start = from;
    const phases = value.milestones?.map(({ outlook: { paused, restReason, ...outlook }, ...p }, i) => {
      const why = explain(outlook.sports, paused, restReason, start, ["proposal", "milestones", i, "outlook"], p.through);
      if (p.through >= start) start = addDaysISO(p.through, 1);
      return { ...p, outlook, rationale: [p.rationale, why].filter(Boolean).join(" ") };
    }) ?? carry;
    return plan.parse({
      phases, ...(change && { revision: change }),
      block: [value.progression, reason].filter(Boolean).join(" "), reassess: value.reassess, sessions,
      ...(sessions.some(s => s.lifts) && { loading }),
    });
  }
  function repairStep(value: unknown) {
    if (!lifts.length) return text;
    const match = typeof value === "string" && namedLift(value, names);
    if (typeof value === "string" && !match) return absoluteLoad(value) ? z.union([text, step]) : text;
    const label = match ? lifts.find(name => words(name) === match || words(exercises.get(name)!) === match)
      : z.object({ exercise: step.shape.exercise }).safeParse(value).data?.exercise;
    if (label) return step.extend({ exercise: z.enum([label]) });
    return step;
  }
  return { format: schema, build, components: {
    step: repairStep, phase, phaseFields: phase.shape, outlook: example, milestones, purpose: text, explanation, sport, mentionedSports,
    progression: fields.progression,
  } };
}
