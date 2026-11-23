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
