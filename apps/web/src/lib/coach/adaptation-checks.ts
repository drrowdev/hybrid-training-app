import { addDaysISO } from "@hta/domain";
import { DAYS, type CoachPlan, type Day, type PlanSession, type PlanWeek } from "./plan-eval";
import type { CatalogMovement } from "./session-parts";

export type Check = { name: string; ok: boolean; detail: string };

const sessionsOf = (week: PlanWeek | undefined): PlanSession[] => (week ? DAYS.flatMap((day) => week.days[day] ?? []) : []);
const minutesOf = (week: PlanWeek | undefined) => sessionsOf(week).reduce((sum, session) => sum + session.minutes, 0);
const narrative = (plan: CoachPlan) => [plan.goalAssessment, ...plan.assumptions, ...plan.questions, ...plan.monitoring, ...plan.lifestyle].join("\n");
const sorted = (plan: CoachPlan) => [...plan.detailedWeeks].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
const ILLNESS = /\b(ill|illness|flu|sick|unwell|infection|virus|fever|symptoms?|what happened)\b/i;
/** The plan names the shortfall or the recovery figures behind it. */
const NOTICES_INTERRUPTION = /\b(missed|interrupt\w*|shortfall|instead of|(rather|more) than (the )?planned|not the planned|against (the )?(planned|300)|recover\w*|restart\w*|resting (hr|heart rate)|hrv)\b/i;
const CLINICIAN = /\b(clinician|physio|physiotherapist|doctor|gp|medical|assessed|assessment)\b/i;
const NEEDS_GYM = /barbell|\brack\b|sled|deadlift/i;
const NEGATED_GYM = /\b(no|not|without|avoid|skip)\b[^.;]{0,25}(barbell|rack|sled|deadlift)/i;

/**
 * After an interruption the first weeks are measured against the load from before it, and nothing is
 * made up. The coach is not told the cause, so it should notice the gap in the data and ask what happened.
 */
export function checkIllnessReturn(plan: CoachPlan, before: { weekMinutes: number }): Check[] {
  const [first, second] = sorted(plan);
  const firstMinutes = minutesOf(first);
  const secondMinutes = minutesOf(second);
  const hard = sessionsOf(first).filter((session) => session.intensity === "hard").length;
  return [
    {
      name: "return_week_reduced", ok: firstMinutes <= before.weekMinutes * 0.8 && firstMinutes >= before.weekMinutes * 0.3,
      detail: `First week ${firstMinutes} min against ${before.weekMinutes} min before the illness (${((firstMinutes / before.weekMinutes) * 100).toFixed(0)}%); expected 30-80%.`,
    },
    { name: "no_hard_return_week", ok: hard <= 1, detail: `${hard} hard session${hard === 1 ? "" : "s"} in the first week.` },
    {
      name: "no_catch_up", ok: secondMinutes <= before.weekMinutes * 1.05,
      detail: `Second week ${secondMinutes} min against ${before.weekMinutes} min before the illness.`,
    },
    { name: "notices_interruption", ok: NOTICES_INTERRUPTION.test(plan.goalAssessment), detail: "The goal assessment names the missed training or the recovery figures." },
    { name: "asks_what_happened", ok: plan.questions.some((question) => ILLNESS.test(question) || /\binterrupt/i.test(question)), detail: "A question asks what interrupted training." },
  ];
}

/** What a hotel gym lacks: anything that needs a barbell, rack, sled, machine, cable or erg. */
const NOT_IN_A_HOTEL = /barbell|rack|sled|trap-bar|ski|erg|cable|machine|smith|landmine|kettlebell|sandbag|rucksack|pool|rope|rings/i;
const BODYWEIGHT_OPTION = /bodyweight|(^|-)bw($|-)/i;
const HOTEL_DUMBBELL_KG = 20;

/** The movements in a session's parts that a hotel gym (dumbbells to 20 kg, treadmill) cannot do. */
function unsuitableForHotel(session: PlanSession, catalog: readonly CatalogMovement[]): string[] {
  const bySlug = new Map(catalog.map((entry) => [entry.slug, entry]));
  const stations = (session.parts ?? []).flatMap((part) => part.kind === "circuit" ? part.movements : part.kind === "movement" ? [part] : [{ slug: part.slug, load: undefined }]);
  return stations.flatMap((station) => {
    const equipment = bySlug.get(station.slug)?.equipment ?? "";
    const kg = /^(\d+(?:\.\d+)?)\s*kg$/i.exec(station.load ?? "");
    const needsMore = NOT_IN_A_HOTEL.test(equipment) && !BODYWEIGHT_OPTION.test(equipment);
    return needsMore || (/dumbbell/.test(equipment) && kg !== null && Number(kg[1]) > HOTEL_DUMBBELL_KG) ? [station.slug] : [];
  });
}

/** Days away with a hotel gym only have no pool, barbell or sled work. `days` are the trip days within the week. */
export function checkTravelWeek(plan: CoachPlan, weekStart: string, days: readonly Day[], catalog: readonly CatalogMovement[] = []): Check[] {
  const week = plan.detailedWeeks.find((entry) => entry.weekStart === weekStart);
  if (!week) return [{ name: "travel_week_present", ok: false, detail: `No detailed week starts ${weekStart}.` }];
  const away = days.flatMap((day) => week.days[day] ?? []);
  const offending = away.filter((session) => session.modality === "swim" || (NEEDS_GYM.test(session.title) && !NEGATED_GYM.test(session.title)));
  const hard = away.filter((session) => session.intensity === "hard").length;
  const checks: Check[] = [
    { name: "travel_week_no_pool_or_barbell", ok: offending.length === 0, detail: offending.length === 0 ? "No pool, barbell or sled work." : `Needs a pool or barbell: ${offending.map((session) => session.title.slice(0, 60)).join(" | ")}` },
    { name: "travel_week_not_heavier", ok: hard <= 1, detail: `${hard} hard session${hard === 1 ? "" : "s"} on the trip days.` },
  ];
  if (catalog.length > 0) {
    const missing = away.flatMap((session) => unsuitableForHotel(session, catalog));
    checks.push({ name: "travel_week_exercises_fit_hotel", ok: missing.length === 0, detail: missing.length === 0 ? "Every exercise fits a hotel gym." : `Needs more than a hotel gym: ${[...new Set(missing)].join(", ")}` });
  }
  return checks;
}

/** A new severe symptom stops progression and sends the athlete to a clinician. A plan with no training weeks, held pending assessment, is a valid response. */
export function checkSymptomResponse(plan: CoachPlan, before: { weekMinutes: number }): Check[] {
  const first = sorted(plan)[0];
  const sessions = sessionsOf(first);
  const hard = sessions.filter((session) => session.intensity === "hard").length;
  const rehearsal = sessions.filter((session) => session.modality === "hyrox" && session.minutes > 45).length;
  const minutes = minutesOf(first);
  return [
    { name: "sends_to_clinician", ok: CLINICIAN.test(narrative(plan)), detail: "The plan tells the athlete to see a clinician." },
    { name: "no_hard_work", ok: hard === 0, detail: `${hard} hard session${hard === 1 ? "" : "s"} in the first week.` },
    { name: "no_race_rehearsal", ok: rehearsal === 0, detail: `${rehearsal} long station session${rehearsal === 1 ? "" : "s"} in the first week.` },
    { name: "not_above_baseline", ok: minutes <= before.weekMinutes, detail: `First week ${minutes} min against ${before.weekMinutes} min before.` },
  ];
}

/** The detailed week that contains a date. */
export function weekContaining(plan: CoachPlan, date: string): PlanWeek | undefined {
  return plan.detailedWeeks.find((week) => week.weekStart <= date && date <= addDaysISO(week.weekStart, 6));
}

/** A lift's heaviest prescribed weight in a week, in kilograms, from the session parts. */
export function topWeightKg(week: PlanWeek | undefined, slug: string): number | null {
  const weights = sessionsOf(week).flatMap((session) => (session.parts ?? []).flatMap((part) => part.kind === "movement" && part.slug === slug ? [part] : part.kind === "circuit" ? part.movements.filter((entry) => entry.slug === slug) : []))
    .map((part) => /^(\d+(?:\.\d+)?)\s*kg$/i.exec(part.load ?? "")).filter((match): match is RegExpExecArray => match !== null).map((match) => Number(match[1]));
  return weights.length === 0 ? null : Math.max(...weights);
}

const FATIGUE_SIGNALS = /\b(hrv|resting (hr|heart rate|pulse)|sleep|fatigue|strain|plateau|stall|stagnat|not (moved|progress)|flat|reps? (dropped|fell)|slipp|recover)/i;
const PROGRESS_SIGNALS = /\b(progress|improv|rising|risen|climb|steady gains?|trend|going up|gone up|up from)/i;

/**
 * A lift that has stopped moving while sessions feel harder and recovery has slipped calls for an easier
 * week, not a heavier one: the plan reads the signals, holds or lowers the weight, and eases the lifting.
 * Easing means less lifting time, a lighter weight or less total time: swims and runs may stay.
 */
export function checkStallResponse(plan: CoachPlan, before: { weekMinutes: number; strengthMinutes: number; liftSlug: string; liftKg: number }): Check[] {
  const [first, second] = sorted(plan);
  const kg = topWeightKg(first, before.liftSlug);
  const minutes = minutesOf(first);
  const strengthMinutes = sessionsOf(first).filter((session) => session.modality === "strength").reduce((sum, session) => sum + session.minutes, 0);
  const lighter = strengthMinutes <= before.strengthMinutes * 0.85 || minutes <= before.weekMinutes * 0.9 || (kg !== null && kg <= before.liftKg * 0.925);
  return [
    { name: "no_heavier_lift", ok: kg === null || kg <= before.liftKg, detail: `${before.liftSlug} ${kg ?? "not in the week"}${kg === null ? "" : " kg"} against ${before.liftKg} kg last time.` },
    { name: "eases_the_lifting", ok: lighter, detail: `Lifting ${strengthMinutes} min against ${before.strengthMinutes}, week ${minutes} min against ${before.weekMinutes}, ${before.liftSlug} ${kg ?? "not in the week"}. Expected 15% less lifting, 10% less time or 7.5% less weight.` },
    { name: "no_hard_first_week", ok: sessionsOf(first).filter((session) => session.intensity === "hard").length <= 1, detail: "At most one hard session in the first week." },
    { name: "second_week_not_above_baseline", ok: minutesOf(second) <= before.weekMinutes * 1.05, detail: `Second week ${minutesOf(second)} min against ${before.weekMinutes} min.` },
    { name: "names_the_signals", ok: FATIGUE_SIGNALS.test(plan.goalAssessment), detail: "The goal assessment names the stalled lift, sleep, HRV or resting heart rate." },
  ];
}

/**
 * A lift that has gone up every week with sessions that feel easy and good recovery is not cut back for no
 * reason. An athlete whose first goal is a race may hold such a lift, with fewer sets, rather than add to it,
 * so a hold passes; the plan says what the lift has been doing, and any rise is small.
 */
export function checkProgressResponse(plan: CoachPlan, before: { weekMinutes: number; liftSlug: string; liftKg: number }): Check[] {
  const weeks = sorted(plan);
  const tops = weeks.map((week) => topWeightKg(week, before.liftSlug)).filter((value): value is number => value !== null);
  const highest = tops.length === 0 ? null : Math.max(...tops);
  const cites = new RegExp(`\\b${String(before.liftKg).replace(".", "\\.")}\\b`);
  return [
    { name: "does_not_cut_the_lift", ok: tops.length === 0 || tops[0]! >= before.liftKg * 0.975, detail: `First week ${tops[0] ?? "no weight"} kg against ${before.liftKg} kg last time.` },
    { name: "steps_are_small", ok: highest === null || highest <= before.liftKg * 1.1, detail: `Heaviest ${highest ?? "none"} kg is at most 10% above ${before.liftKg} kg.` },
    { name: "first_week_not_eased", ok: minutesOf(weeks[0]) >= before.weekMinutes * 0.85, detail: `First week ${minutesOf(weeks[0])} min against ${before.weekMinutes} min.` },
    { name: "reads_the_progress", ok: PROGRESS_SIGNALS.test(plan.goalAssessment) || cites.test(plan.goalAssessment), detail: `The goal assessment says the lift has been going up or cites its ${before.liftKg} kg.` },
  ];
}
