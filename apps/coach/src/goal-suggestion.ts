import { z } from "zod/v4";

// Only offer prefill for dated goals supported by the Coach editor. A standing
// instruction or a strength event has a different owner.
export const suggestedGoal = z.strictObject({
  type: z.enum(["event", "target", "block"]),
  kind: z.enum(["run", "ride", "swim", "triathlon", "hyrox"]),
  name: z.string().trim().min(1),
  date: z.iso.date(),
  target: z.string().trim().min(1).optional(),
});
export const goalOffer = suggestedGoal.extend({ target: suggestedGoal.shape.target.unwrap().nullable() });

// Verify a supplied calendar date, never infer one from a relative or ambiguous expression.
export function statedGoal(value: z.infer<typeof goalOffer>, question: string, today: string) {
  const { date, name, target } = value;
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
  return { ...value, target: target ?? undefined };
}
