import { z } from "zod/v4";

// Only offer prefill for dated goals supported by the Coach editor. A standing
// instruction or a strength event has a different owner.
export const suggestedGoal = z.strictObject({
  type: z.enum(["event", "target", "block"]),
  kind: z.enum(["run", "ride", "swim", "triathlon", "hyrox"]),
  name: z.string().trim().min(1),
  date: z.iso.date(),
  target: z.string().trim().min(1).optional(),
  distanceKm: z.number().positive().optional(),
});
export const goalOffer = suggestedGoal.extend({
  target: suggestedGoal.shape.target.unwrap().nullable(),
  distanceKm: suggestedGoal.shape.distanceKm.nullable(),
});

// Verify a proposed measurement, never extract one from a goal title or a performance target.
function statedDistance(km: number, question: string) {
  const distances = [...question.matchAll(/(?<![\w.,+-])(\d+(?:[.,]\d+)?)\s*(km|kilomet(?:er|re)s?|m|met(?:er|re)s?)\b(?!\s*\/)/gi)];
  return distances.length === 1 && distances.every(([, amount, unit]) =>
    Number(amount!.replace(",", ".")) / (unit!.toLowerCase().startsWith("k") ? 1 : 1000) === km);
}

// Verify a supplied calendar date, never infer one from a relative or ambiguous expression.
export function statedGoal(value: z.infer<typeof goalOffer>, question: string, today: string) {
  const { date, name, target, distanceKm, ...fields } = value;
  if (date < today || !question.includes(name) || (target && !question.includes(target))) return;
  const text = question.toLowerCase().replaceAll(",", "").replace(/\s+/g, " ");
  const dates = [date];
  for (const month of ["long", "short"] as const) {
    for (const locale of ["en-GB", "en-US"]) {
      dates.push(new Date(`${date}T12:00Z`).toLocaleDateString(locale, {
        timeZone: "UTC", year: "numeric", day: "numeric", month,
      }).toLowerCase().replaceAll(",", ""));
    }
  }
  if (!dates.some(d => new RegExp(`\\b${d}\\b`).test(text))) return;
  return { ...fields, date, name, target: target ?? undefined,
    ...(distanceKm && ["run", "ride", "swim"].includes(fields.kind) && statedDistance(distanceKm, question) && { distanceKm }) };
}
