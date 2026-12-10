/** What the athlete said a little while ago and what the coach asked them and answered after it, as the interpreter and the workout reader are given it: `on` is the athlete's own day. */
export type EarlierWords = { on: string; said: string; asked: readonly string[]; /** What the coach answered them. */ answered?: string };

/** What a brief holds of the earlier words: nothing at all when there are none, so that a brief without them is the brief it always was. */
export function earlierOf(earlier: readonly EarlierWords[] | undefined): Record<string, unknown> {
  if (!earlier || earlier.length === 0) return {};
  return { earlier: earlier.map((entry) => ({ on: entry.on, said: entry.said, ...(entry.asked.length > 0 ? { coachAsked: [...entry.asked] } : {}), ...(entry.answered ? { coachAnswered: entry.answered } : {}) })) };
}
