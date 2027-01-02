import { addDaysISO } from "../../../packages/domain/src/swimming";
import { loadableMaxes } from "./strength";
import { answerLine, booked, changedGoals, days, goalSports, historyWeeks, labels, linkedWorkout, loggedMinutes, observations, recalledAnswers, relevantGoals, reminderLines, sameSession, sessionDate, skipped, sports, weekOf, workoutLink, type Evidence, type Journal, type Plan } from "./training";

const terms = (value: string) => new Set(value.toLowerCase().match(/\p{L}{3,}|\d{4}-\d{2}-\d{2}/gu));

/** Prefer the newest match on ties. Rare terms (an exercise, a course) carry more weight. */
function related<T>(rows: T[], question: string, describe: (row: T) => string, count: number) {
  const query = terms(question);
  const frequency = new Map<string, number>();
  const matches = rows.map(row => {
    const shared = [...terms(describe(row))].filter(t => query.has(t));
    for (const term of shared) frequency.set(term, (frequency.get(term) ?? 0) + 1);
    return { row, shared };
  });
  return matches.reverse().filter(m => m.shared.some(t => t.length >= 5 || sports.some(s => s === t)) || m.shared.length >= 2)
    .map(m => ({ row: m.row, score: m.shared.reduce((sum, t) => sum + 1 / frequency.get(t)!, 0) }))
    .sort((a, b) => b.score - a.score).slice(0, count).reverse().map(m => m.row);
}

type Sport = typeof sports[number];

function mentions(words: Set<string>, sport: Sport) {
  const label = labels[sport].toLowerCase();
  for (const word of words) if (word.startsWith(sport) || word.startsWith(label)) return true;
  return false;
}

export function demand(goal: Evidence["goals"][number], sport: string) {
  const course = goal.course;
  if (course && goal.sport === "triathlon" && goalSports(goal).includes(sport)) {
    const metres = sport === "swim" ? course.swimMetres : 1000 * (sport === "run" ? course.runKm : course.rideKm);
    return { metres, basis: course.from };
  }
  if (goal.sport !== sport) return null;
  const target = goal.eventRecord?.targetDistanceKm;
  if (target) return { metres: target * 1000, basis: "event target" };
  return goal.distanceKm ? { metres: goal.distanceKm * 1000, basis: "stated distance" } : null;
}

export function sportPractice(recent: Evidence["history"], sport: string) {
  const practice = recent.filter(s => s.sport === sport);
  const farthest = practice.filter(s => s.metres).sort((a, b) => (b.metres ?? 0) - (a.metres ?? 0))[0];
  const longest = practice.filter(s => s.minutes && !s.mayBeSetSpan).sort((a, b) => (b.minutes ?? 0) - (a.minutes ?? 0))[0];
  return { farthest, longest, latest: practice.at(-1) };
}

/** Use the decision at hand, not the frequency of a sport in the log. */
export function planningTopics(athlete: Evidence, state: Journal, question: string) {
  const current = state.accepted ?? state.archive.at(-1)?.plan;
  const phase = changedGoals(athlete, state) ? undefined : current?.phases.find(p => p.through >= state.week);
  const goals = relevantGoals(athlete.goals, state.week);
  const bookings = booked(athlete, state.week);
  const sessions = [...(current?.sessions ?? []), ...(state.pending?.sessions ?? [])];
  const words = terms([question, ...state.reminders, ...athlete.preferences].join(" "));
  const active = new Set([
    ...goals.flatMap(goalSports),
    ...(phase?.outlook?.sports ?? []).map(s => s.sport),
    ...sessions.map(s => s.sport), ...bookings.map(s => s.sport),
    ...athlete.external.map(s => s.sport), ...Object.keys(athlete.fixedMinutes ?? {}),
  ]);
  return sports.filter(s => active.has(s) || mentions(words, s)).map(sport => {
    const names = [...goals, ...sessions, ...bookings].filter(s => s.sport === sport).map(s => s.title);
    names.push(...sessions.filter(s => s.sport === sport).flatMap(s => s.lifts?.map(l => l.exercise) ?? []));
    if (sport === "strength") names.push(...loadableMaxes(athlete.maxes).map(m => m.exercise));
    return { sport, names: [...terms(names.join(" "))].filter(word => word.length >= 5) };
  });
}

type Topics = ReturnType<typeof planningTopics>;

// How much of what the athlete said before the latest exchanges travels with every request.
const RECENT_STATEMENTS = 40;
const RECENT_CHARACTERS = 8000;
// Lasting statements travel however old they are, newest first within this.
const LASTING_CHARACTERS = 6000;

/** What the coach's replies recorded about the athlete's statements, by position in the journal.
 * Positions are stable because messages are only ever added. */
function statementLinks(messages: Journal["messages"]) {
  const replacedBy = new Map<number, number>();
  const replaces = new Map<number, number[]>();
  const lasting = new Set<number>();
  messages.forEach((m, i) => {
    if (m.role !== "athlete") return;
    const earlier = (m.replaces ?? []).filter(j => j < i && messages[j]?.role === "athlete");
    for (const j of earlier) replacedBy.set(j, i);
    if (earlier.length) replaces.set(i, earlier);
    // Whatever replaces a lasting statement is now what lasts.
    if (m.lasting || earlier.some(j => lasting.has(j))) lasting.add(i);
  });
  return { replacedBy, replaces, lasting };
}

/** Leave room for a different sport even after many reports on the same workout.
 * An explicit lookup still gets first choice. Return the evidence in journal order. */
function recallForPlan<T>(rows: T[], question: string, active: Topics | undefined, describe: (row: T) => string,
  workout?: (row: T) => { sport: Sport; nearby?: { sport: string }[] }) {
  const requested = related(rows, question, describe, 3);
  if (!active?.length) return requested;
  const candidates = rows.toReversed().flatMap(row => {
    const session = workout?.(row);
    const words = terms(describe(row));
    const topics = active.filter(({ sport, names }) =>
      sport === session?.sport || mentions(words, sport) || names.some(word => words.has(word)));
    if (!topics.length) return [];
    const family = session?.sport ?? topics.map(t => t.sport).join(":");
    return [{ row, family, priority: topics.length > 1 ? 2 : session?.nearby?.length ? 1 : 0 }];
  }).sort((a, b) => b.priority - a.priority);
  const chosen = new Set(requested.slice(-1));
  const families = new Set<string>();
  for (const { row, family } of candidates) {
    if (chosen.size === 3) break;
    if (families.has(family)) continue;
    chosen.add(row);
    families.add(family);
  }
  for (const row of [...requested.toReversed(), ...candidates.map(c => c.row)]) {
    if (chosen.size === 3) break;
    chosen.add(row);
  }
  return rows.filter(row => chosen.has(row));
}

/** `fresh` leaves out the coach's chat and proposals that weren't accepted. The athlete's words stay. */
export function conversation(state: Journal, question: string, active?: Topics, fresh = false) {
  const keys = reminderLines(state);
  const { answers, hidden } = recalledAnswers(state, keys);
  const { replacedBy, replaces, lasting } = statementLinks(state.messages);
  // A line the athlete pinned from the chat is still their statement: it can be replaced like any other.
  // Pins typed as preferences have no statement and stay as they are.
  const pins = new Map(state.reminders.map(line => [line, keys.findLastIndex((key, i) =>
    state.messages[i]!.role === "athlete" && (key === line || state.messages[i]!.text === line))]));
  for (const i of pins.values()) if (i >= 0) lasting.add(i);
  for (const [i, earlier] of replaces) if (earlier.some(j => lasting.has(j))) lasting.add(i);
  const standingInstructions = state.reminders.filter(line => !replacedBy.has(pins.get(line)!));
  const forgotten = (i: number) => {
    const m = state.messages[i];
    return m?.role === "athlete" && (m.withdrawn || hidden.has(i));
  };
  // A correction always comes later, so one pass from the newest settles every chain.
  // Forgetting a correction doesn't bring back what it corrected.
  const gone = new Set<number>();
  const latestWord = new Map<number, number>();
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const next = replacedBy.get(i);
    if (next !== undefined) latestWord.set(i, latestWord.get(next) ?? next);
    if (forgotten(i) || (next !== undefined && gone.has(next))) gone.add(i);
  }
  const omitted = (i: number) => gone.has(i);
  const withheld = new Set<string>();
  const messages = state.messages.flatMap((m, i) => {
    // A confirmed request has two replies to the same athlete line: discussion, then proposal.
    const prior = state.messages[i - 1];
    const hiddenRequest = omitted(i - 1) || (prior?.role === "coach" && prior.action === "discuss" && omitted(i - 2));
    if (m.role === "coach" && (hiddenRequest || m.withdrawn)) withheld.add(`${m.week}:${m.text}`);
    if (m.withdrawn || omitted(i) || (fresh && m.role === "coach") || (m.role === "coach" && (hiddenRequest ||
      (omitted(i + 1) && keys[i + 1] !== state.messages[i + 1]?.text)))) return [];
    return [{ m, i }];
  });
  const recent = messages.slice(-12).map(({ m }) => m);
  const earlier = messages.slice(0, -12).filter(({ m, i }) => m.role === "athlete" &&
    !state.reminders.includes(m.text) && keys[i] === m.text);
  const older = earlier.flatMap(({ m }) => m.action === "discuss" && (!active || m.week) ? [m] : []);
  const historicalStatements = recallForPlan(older, question, active, m => `${m.week} ${m.text}`);
  // A recalled statement can have been corrected in words that share nothing with the question, so the
  // latest statements travel together, as do each recalled one and what was said right after it.
  const kept = new Set(historicalStatements.flatMap(m => older.slice(older.indexOf(m), older.indexOf(m) + 3)));
  let characters = 0;
  for (const m of older.toReversed().slice(0, RECENT_STATEMENTS)) {
    if ((characters += m.text.length) > RECENT_CHARACTERS) break;
    kept.add(m);
  }
  const earlierConversation = older.filter(m => kept.has(m));
  const since = addDaysISO(state.week, -historyWeeks * 7);
  // A planning request can explain a result. Do not recover it from ambiguous or discarded advice.
  const planningNotes = earlier.flatMap(({ m, i }) => {
    if (!m.week || m.week < since || !m.action || m.action === "discuss") return [];
    const reply = state.messages[i + 1];
    if (reply?.role !== "coach" || reply.withdrawn) return [];
    const matches = state.decisions.filter(d => d.week === m.week && d.reason === reply.text);
    return matches.length === 1 && matches[0]?.outcome === "accepted" ? [{ i, week: m.week, text: m.text }] : [];
  }).slice(-historyWeeks);
  // A saved rationale is a second copy of the coach's reply, which may quote the withdrawn message.
  const decisions = state.decisions.filter(d => fresh ? d.outcome === "accepted" : d.outcome !== "superseded").map(d =>
    d.reason && withheld.has(`${d.week}:${d.reason}`) ? { ...d, reason: undefined } : d);
  const relevant = related(decisions.slice(0, -3), question, d => `${d.week} ${d.proposal.block} ${d.reason ?? ""}`, 2);
  const recentDecisionWeeks = new Set(decisions.slice(-3).filter(d => d.outcome === "accepted").map(d => d.week));
  const olderDecisions = decisions.slice(0, -3).toReversed().filter(d => {
    if (d.outcome !== "accepted" || recentDecisionWeeks.has(d.week)) return false;
    recentDecisionWeeks.add(d.week);
    return !!d.reason;
  }).slice(0, 3).toReversed();
  const recentAnswers = answers.slice(-4);
  const latest = new Map(answers.map(a => [a.text, a]));
  const olderAnswers = answers.slice(0, -4).filter(a => latest.get(a.text) === a);
  const historicalAnswers = recallForPlan(olderAnswers, question, active, a => `${a.week} ${a.text} ${a.answer}`);

  // Each statement keeps its position, so a reply can say which ones it replaces. Its status travels
  // with it wherever it is shown; only the latest exchanges can go without one.
  const label = (i: number, latest = false) => {
    const status = replacedBy.has(i) ? "replaced" : lasting.has(i) ? "current" : latest ? undefined : "historical";
    return { statement: `s${i}`, ...(status && { status }),
      ...(replacedBy.has(i) && { replacedBy: `s${latestWord.get(i)}` }) };
  };
  const statement = (m: Journal["messages"][number], latest = false) => {
    const { lasting: _, replaces: __, ...said } = m;
    return said.role === "athlete" ? { ...said, ...label(state.messages.indexOf(m), latest) } : said;
  };
  const indexOfAnswer = (a: Journal["answers"][number]) => keys.lastIndexOf(answerLine(a.week, a.text, a.answer));
  const latestShown = new Set(recent.map(m => state.messages.indexOf(m)));
  const answered = (rows: Journal["answers"]) =>
    rows.flatMap((a): (Journal["answers"][number] & { status?: string; statement?: string; replacedBy?: string })[] => {
      const i = indexOfAnswer(a);
      return i < 0 ? [{ ...a, status: "historical" }]
        : omitted(i) ? [] : [{ ...a, ...label(i, latestShown.has(i)) }];
    });
  // Messages shown elsewhere in the brief, and what links them to a current or replaced statement.
  const shown = new Set([...recent, ...historicalStatements, ...earlierConversation].map(m => state.messages.indexOf(m)));
  const carried = new Set<number>();
  let lastingCharacters = 0;
  for (const i of [...lasting].reverse()) {
    if (replacedBy.has(i) || omitted(i) || state.reminders.includes(keys[i]!)) continue;
    if ((lastingCharacters += keys[i]!.length) > LASTING_CHARACTERS) break;
    carried.add(i);
  }
  for (const i of pins.values()) if (i >= 0 && !replacedBy.has(i) && !omitted(i)) carried.add(i);
  // One step each way: the latest word on what is shown, and what a shown correction last replaced.
  // Long chains are never walked into the brief.
  for (const i of [...shown, ...carried, ...[...recentAnswers, ...historicalAnswers].map(indexOfAnswer)])
    for (const j of [latestWord.get(i), replaces.get(i)?.at(-1)])
      if (j !== undefined && !omitted(j)) carried.add(j);
  const carriedStatements = [...carried].filter(i => !shown.has(i)).sort((a, b) => a - b)
    .map(i => ({ week: state.messages[i]!.week, text: keys[i]!, ...label(i) }));
  // Dates go with the instructions actually sent, so a replaced line doesn't come back through its date.
  const validThrough = state.reminderExpiry?.filter(e => standingInstructions.includes(e.line));
  return {
    standingInstructions,
    ...(validThrough?.length && { instructionsValidThrough: validThrough }),
    conversation: recent.map(m => statement(m, true)),
    planningNotes: planningNotes.map(({ i, ...note }) => ({ ...note, ...label(i, latestShown.has(i)) })),
    recentAnswers: answered(recentAnswers),
    historicalAnswers: answered(historicalAnswers),
    historicalStatements: historicalStatements.map(m => statement(m)),
    ...(earlierConversation.length > 0 && { earlierConversation: earlierConversation.map(m => statement(m)) }),
    ...(carriedStatements.length > 0 && { carriedStatements }),
    ...(olderDecisions.length > 0 && { earlierAcceptedDecisions: olderDecisions.map(d => ({
      week: d.week, reason: d.reason,
    })) }),
    decisions: [...relevant, ...decisions.slice(-3)].map(d => ({
      week: d.week, outcome: d.outcome, block: d.proposal.block, reason: d.reason,
      sessions: d.proposal.sessions.map(({ day, sport, minutes }) => ({ day, sport, minutes })),
    })),
  };
}

/** Ordinary weeks carry the season, not a second copy of the decision that changed the block. */
export function approvedBlock(athlete: Evidence, state: Journal, current = state.accepted ?? state.archive.at(-1)?.plan) {
  if (!current || changedGoals(athlete, state)) return;
  const remaining = (p: Plan) => JSON.stringify(p.phases.filter(phase => phase.through >= state.week));
  const season = remaining(current);
  for (let i = state.decisions.length - 1; i >= 0; i--) {
    const { outcome, proposal, week } = state.decisions[i]!;
    if (outcome !== "accepted") continue;
    if (remaining(proposal) !== season) return;
    const { revision } = proposal;
    if (!revision) continue;
    if (revision.blockThrough < state.week || (athlete.live && revision.blockThrough < athlete.asOf)) return;
    return { ...revision, week, block: proposal.block, reassess: proposal.reassess };
  }
  return undefined;
}

export function prescribedMinutes(plan: Plan) {
  return plan.sessions.reduce((sum, s) => sum + s.minutes, 0);
}

export function lastEndedWeek(athlete: Evidence) {
  const previous = addDaysISO(weekOf(athlete.asOf), -7);
  const observed = observations(athlete, previous);
  const logged = Math.round(loggedMinutes(athlete, observed, []));
  const untimed = observed.filter(s => s.minutes === null).length;
  const estimated = observed.some(s => s.mayBeSetSpan);
  return { week: previous, sessions: observed.length, logged, untimed, estimated };
}

/** A planned week against the last calendar week that has ended. A difference needs two complete, measured totals. */
export function weekChange(athlete: Evidence, week: string,
  planned: { minutes: number; unknown: boolean; estimated: boolean }) {
  const prior = lastEndedWeek(athlete);
  const comparable = prior.sessions > 0 && !prior.untimed && !prior.estimated && !planned.unknown && !planned.estimated;
  return {
    ...prior,
    includesLogged: observations(athlete, week).length > 0,
    difference: comparable ? planned.minutes - prior.logged : null,
  };
}

export function weekReview(week: Journal["archive"][number], athlete: Evidence, state: Journal) {
  const observed = observations(athlete, week.week);
  const sessions = week.plan.sessions.map(s => {
    const entry = week.results.find(r => sameSession(r.session, s));
    const actual = linkedWorkout(athlete, state, week.week, s);
    const missed = skipped(state, s);
    return {
      day: s.day, sport: s.sport, plannedMinutes: s.minutes, purpose: s.purpose, steps: s.steps, stepMinutes: s.stepMinutes, lifts: s.lifts,
      status: actual ? "linked" : missed || entry?.minutes === 0 ? "skipped" : entry ? "completed" : "unknown",
      actualDate: actual?.date, actualMinutes: actual?.minutes ?? entry?.minutes ?? (missed ? 0 : null),
      mayBeSetSpan: actual?.mayBeSetSpan,
      effort: actual?.effort ?? entry?.effort ?? null, unverifiedLogRpe: actual?.unverifiedLogRpe,
      feedback: actual ? workoutLink(state, s)?.feedback : missed?.reason ?? entry?.feedback,
      sets: actual?.sets ?? entry?.sets, skippedMain: actual?.skippedMain, blocks: actual?.blocks, metres: actual?.metres, watch: actual?.watch, watchStrength: actual?.watchStrength,
      setting: actual?.setting,
    };
  });
  return {
    week: week.week, block: week.plan.block, reassess: week.plan.reassess, sessions,
    observed,
    events: [...athlete.goals.filter(g => !g.targetOnly), ...(athlete.recentEvents ?? [])]
      .filter(g => g.date && g.date >= week.week && g.date <= addDaysISO(week.week, 6)),
    prescribedMinutes: prescribedMinutes(week.plan),
    untimed: observed.filter(s => s.minutes === null).length,
    recordedMinutes: loggedMinutes(athlete, observed, week.results),
    unreportedBookings: booked(athlete, week.week).filter(b => !athlete.live || b.date < athlete.asOf),
  };
}

const recentSessions = 14;
const comparisonSessions = 2;
const setTrendSessions = 4;
const pastSeasonWeeks = 52;
const reviewWeeks = 4;

type TrainingEntry = Evidence["history"][number] & { coachPurpose?: string };

/** Only a confirmed match gives a recording a Coach target. */
export function withCoachPurpose(athlete: Evidence, state: Journal, entries: TrainingEntry[]) {
  const purposes = new Map<TrainingEntry, string>();
  for (const { week, plan } of [...state.archive, { week: state.week, plan: state.accepted }]) {
    for (const s of plan?.sessions ?? []) {
      const actual = linkedWorkout(athlete, state, week, s);
      if (actual) purposes.set(actual, s.purpose);
    }
  }
  return entries.map(e => purposes.has(e) ? { ...e, coachPurpose: purposes.get(e) } : e);
}

function liftSessions(history: TrainingEntry[], exercise: string) {
  return history.filter(s => s.sets?.some(set => set.exercise === exercise));
}

export function previousSets(athlete: Evidence, date: string, exercise: string) {
  if (!loadableMaxes(athlete.maxes).some(max => max.exercise === exercise)) return;
  // Accessory work of a lift says nothing about where its main sets stand.
  const working = (s: TrainingEntry) => s.sets?.filter(set => set.exercise === exercise && !("accessory" in set && set.accessory)) ?? [];
  const entries = athlete.history.filter(s => s.date <= athlete.asOf && s.date < date && working(s).length);
  const latest = entries.reduce((day, s) => s.date > day ? s.date : day, "");
  if (!latest) return;
  return { date: latest, sets: entries.filter(s => s.date === latest).flatMap(working) };
}

function summary({ date, sport, minutes, metres, effort, unverifiedLogRpe, watch, watchStrength, skippedMain, blocks, mayBeSetSpan, statedTime, setting, coachPurpose, ...rest }: TrainingEntry) {
  const maybeRecorded = "maybeRecorded" in rest ? rest.maybeRecorded : undefined;
  return { date, sport, minutes, ...(mayBeSetSpan && { mayBeSetSpan }), ...(statedTime && { statedTime }),
    ...(maybeRecorded && { maybeSameAs: maybeRecorded.time }),
    ...(setting && { setting }), ...(coachPurpose && { coachPurpose }),
    ...(metres !== undefined && { metres }), ...(effort !== undefined && { effort }),
    ...(unverifiedLogRpe !== undefined && { unverifiedLogRpe }), ...(watch && { watch }),
    ...(watchStrength && { watchStrength }), ...(skippedMain && { skippedMain }), ...(blocks && { blocks }) };
}

/** Keeps a week's summary bounded; the detailed sets are carried with the recent sessions. */
const WEEK_EXERCISES = 20;

/** A week's lifting from logged sets, with watch totals and undetailed sessions kept apart. */
function strengthWork(entries: TrainingEntry[]) {
  const lifting = entries.filter(s => s.sport === "strength" || s.sets?.some(set => set.kg !== undefined));
  if (!lifting.length) return;
  const exercises = new Map<string, NonNullable<TrainingEntry["sets"]>>();
  for (const set of lifting.flatMap(s => s.sets ?? [])) {
    const sets = exercises.get(set.exercise) ?? [];
    sets.push(set);
    exercises.set(set.exercise, sets);
  }
  const counted = lifting.flatMap(s => !s.sets?.length && s.watchStrength ? [s.watchStrength] : []);
  const total = (values: (number | undefined)[]) => {
    const known = values.filter(v => v !== undefined);
    return known.length ? known.reduce((sum, v) => sum + v, 0) : undefined;
  };
  const watchTotal = (key: "sets" | "reps", values: (number | undefined)[]) => {
    const known = values.filter(v => v !== undefined).length;
    // A total that covers only some of the counted sessions says how many.
    return known ? { [key]: total(values)!, ...(known < values.length && { [`${key}From`]: known }) } : {};
  };
  const undetailed = lifting.filter(s => !s.sets?.length && !s.watchStrength).length;
  const byWork = [...exercises].sort((a, b) => b[1].length - a[1].length);
  const listed = byWork.slice(0, WEEK_EXERCISES), unlisted = byWork.slice(WEEK_EXERCISES);
  return {
    sessions: lifting.length,
    ...(listed.length && { logged: Object.fromEntries(listed.map(([exercise, sets]) => {
      const kg = sets.flatMap(s => s.kg === undefined ? [] : [s.kg]);
      return [exercise, [sets.length, sets.every(s => s.reps !== undefined) ? total(sets.map(s => s.reps)) : null,
        kg.length ? Math.max(...kg) : null]];
    })) }),
    ...(unlisted.length && { unlisted: { exercises: unlisted.length, sets: total(unlisted.map(([, sets]) => sets.length)) } }),
    ...(counted.length && { watchCounted: { sessions: counted.length,
      ...watchTotal("sets", counted.map(c => c.activeSets ?? c.totalSets)),
      ...watchTotal("reps", counted.map(c => c.totalReps)) } }),
    ...(undetailed && { withoutSetDetail: undetailed }),
  };
}

/** Keep older experience separate from recent load, including a more recent season than a lifetime best. */
function enduranceHistory(history: TrainingEntry[], since: string, week: string) {
  const year = addDaysISO(week, -7 * pastSeasonWeeks);
  const longest = new Map<string, TrainingEntry>();
  for (const entry of history) {
    if (entry.date >= since || !["run", "bike", "swim", "row"].includes(entry.sport)) continue;
    for (const field of ["minutes", "metres"] as const) {
      const key = `${entry.sport}:${entry.date >= year}:${field}`;
      const value = entry[field];
      if (value && value >= (longest.get(key)?.[field] ?? 0)) longest.set(key, entry);
    }
  }
  return [...new Set(longest.values())].sort((a, b) => a.date.localeCompare(b.date)).map(summary);
}

export function trainingHistory(athlete: Evidence, state: Journal) {
  const history: Evidence["history"] = [
    ...withCoachPurpose(athlete, state, athlete.history.filter(s => s.date <= athlete.asOf)),
    ...[...state.archive, state].flatMap(w => w.results.filter(r => r.minutes > 0).map(r => ({
      date: sessionDate(w.week, r.session.day), sport: r.session.sport, minutes: r.minutes, coachPurpose: r.session.purpose,
      ...(r.effort !== null && { effort: r.effort }), sets: r.sets, feedback: r.feedback,
    }))),
  ].sort((a, b) => a.date.localeCompare(b.date));
  return history;
}

export function weeklyPerformance(history: Evidence["history"], before: string, asOf?: string) {
  const weekly = new Map<string, Evidence["history"]>();
  const since = addDaysISO(before, -historyWeeks * 7);
  for (const item of history) {
    if (item.date < since || item.date >= before) continue;
    const monday = weekOf(item.date);
    const week = weekly.get(monday) ?? [];
    week.push(item);
    weekly.set(monday, week);
  }
  const currentWeek = asOf && weekOf(asOf);
  return Array.from({ length: historyWeeks }, (_, i) => {
    const week = addDaysISO(before, (i - historyWeeks) * 7);
    const items = weekly.get(week) ?? [];
    const sessions = items.map(summary);
    const totals = new Map<string, number>();
    for (const s of sessions) {
      if (s.minutes !== null) totals.set(s.sport, (totals.get(s.sport) ?? 0) + s.minutes);
    }
    const strength = strengthWork(items);
    return { week, ...(week === currentWeek && { inProgress: true }), sessions,
      minutes: totals.size ? Object.fromEntries([...totals].map(([sport, n]) => [sport, Math.round(n)])) : null,
      ...(strength && { strength }) };
  });
}

/** The brief compares lifting by what was done. Minutes only schedule it. */
function comparedByWork(week: ReturnType<typeof weeklyPerformance>[number]) {
  if (!week.minutes) return week;
  const { strength: _, ...minutes } = week.minutes;
  return { ...week, minutes: Object.keys(minutes).length ? minutes : null };
}

export function performance(athlete: Evidence, state: Journal, question: string, active?: Topics) {
  const history = trainingHistory(athlete, state);
  const since = addDaysISO(state.week, -historyWeeks * 7);
  const recent = weeklyPerformance(history, state.week, athlete.live ? athlete.asOf : undefined).map(comparedByWork);
  // Keep comparable efforts even when a more frequent sport fills the recent window.
  const selected = new Set(history.slice(-recentSessions));
  const approvals = state.archive.slice(-reviewWeeks);
  const reviews = approvals.map(w => weekReview(w, athlete, state));
  const reviewedSets = new Set(reviews.flatMap(w => w.sessions.map(s => s.sets)));
  function includeSets(entries: TrainingEntry[]) {
    for (const s of entries.slice(-comparisonSessions)) selected.add(s);
    // Leave earlier matched sets alongside their prescription instead of moving them into raw history.
    for (const s of entries.slice(-setTrendSessions, -comparisonSessions)) {
      if (s.date >= since && !reviewedSets.has(s.sets)) selected.add(s);
    }
  }
  for (const sport of new Set(history.map(s => s.sport))) {
    const entries = history.filter(s => s.sport === sport);
    const active = entries.filter(s => s.date >= since);
    for (const s of entries.filter(s => s.reportedResult?.competition).slice(-comparisonSessions)) selected.add(s);
    for (const s of active) if (s.reportedResult) selected.add(s);
    const latestSets = entries.findLast(s => s.sets?.length);
    if (latestSets) selected.add(latestSets);
    for (const s of active.slice(-comparisonSessions)) selected.add(s);
    includeSets(active.filter(s => s.sets?.length));
  }
  // A recent strength session may not include the lift under consideration.
  for (const { exercise } of loadableMaxes(athlete.maxes)) {
    includeSets(liftSessions(history, exercise));
  }
  const last = history.filter(s => selected.has(s));
  const earlier = related(history.filter(s => !selected.has(s)), question,
    s => `${s.date} ${s.sport} ${s.sets?.map(set => set.exercise).join(" ") ?? ""} ${"feedback" in s ? s.feedback : ""}`, 4);
  const previous = reviews.at(-1);
  // The detailed history and the matched result point to the same recorded sets.
  const shownSets = new Set([...last, ...earlier].map(s => s.sets));
  const trends = reviews.map((w, i) => {
    const { sessions } = w;
    const unreportedSessions = sessions.filter(s => s.status === "unknown").map(({ sport, day }) => ({ sport, day }));
    // Only the approval in force at the transition owns the checkpoint, even across a gap.
    const next = approvals[i + 1]?.week ?? state.week;
    const phaseCheckpoints = approvals[i]!.plan.phases.flatMap(({ through, focus, outlook }) =>
      through >= w.week && through < next && outlook ? [{ through, focus, checkpoint: outlook.checkpoint }] : []);
    return {
      week: w.week,
      ...(w !== previous && { reassess: w.reassess }),
      ...(phaseCheckpoints.length && { phaseCheckpoints }),
      outcomes: sessions.filter(s => s.status !== "unknown").map(s => ({
        sport: s.sport, day: s.day, status: s.status, actualDate: s.actualDate,
        minutes: s.actualMinutes, planned: s.plannedMinutes, effort: s.effort, unverifiedLogRpe: s.unverifiedLogRpe,
        mayBeSetSpan: s.mayBeSetSpan,
        metres: s.metres, watch: s.watch, watchStrength: s.watchStrength, skippedMain: s.skippedMain, blocks: s.blocks, setting: s.setting,
        ...(s.feedback && { feedback: s.feedback }),
        ...(w !== previous && { purpose: s.purpose, steps: s.steps, stepMinutes: s.stepMinutes, prescribedLifts: s.lifts }),
        ...(w !== previous && s.sets?.length && !shownSets.has(s.sets) && { sets: s.sets }),
      })),
      unreported: unreportedSessions.length, unreportedSessions,
    };
  });
  // Compare recorded combinations even when the athlete didn't name the other sport.
  const byDay = new Map<string, Set<string>>();
  if (active?.length && state.archive.length > reviewWeeks) {
    for (const { date, sport } of history) {
      if (!active.some(t => t.sport === sport)) continue;
      const onDay = byDay.get(date) ?? new Set<string>();
      onDay.add(sport);
      byDay.set(date, onDay);
    }
  }
  // Read the current note, not a copy made when the week ended. A later sync can invalidate a match.
  const olderNotes = state.archive.slice(0, -reviewWeeks).flatMap(w => w.plan.sessions.flatMap(s => {
    const plannedDate = sessionDate(w.week, s.day);
    const missed = plannedDate <= athlete.asOf ? skipped(state, s) : undefined;
    const note = workoutLink(state, s)?.feedback;
    const actual = note && linkedWorkout(athlete, state, w.week, s);
    if (!missed && !actual) return [];
    const date = actual ? actual.date : plannedDate;
    const nearby = [-1, 0, 1].flatMap(offset => {
      const day = addDaysISO(date, offset);
      return [...(byDay.get(day) ?? [])].filter(sport => sport !== s.sport).map(sport => ({ date: day, sport }));
    });
    return [{ plannedDate, sport: s.sport, title: s.title, plannedMinutes: s.minutes,
      ...(nearby.length && { nearby }),
      ...(actual ? { status: "linked", actual: summary(actual), feedback: note } : { status: "skipped", reason: missed?.reason }) }];
  }));
  const historicalFeedback = recallForPlan(olderNotes, question, active, s =>
    `${s.plannedDate} ${s.sport} ${s.title} ${"actual" in s ? `${s.actual.date} ${s.feedback}` : s.reason}`,
    s => s);
  return {
    recent, last, earlier, trends, pastEndurance: enduranceHistory(history, since, state.week),
    ...(historicalFeedback.length && { historicalFeedback }),
    previousWeek: previous ?? null,
    thisWeek: days.map(day => ({ day, date: sessionDate(state.week, day) })),
  };
}
