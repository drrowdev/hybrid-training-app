const KEY = "hta-coach-match";

/** A named default: how often a tab asks again whether a planned session was done by a watch activity. */
export const ASK_EVERY_MS = 10 * 60 * 1000;

/** Whether this tab is due to ask, and if it is, that it has now: asking is once in {@link ASK_EVERY_MS} for a tab. A tab that cannot remember is not asked for. */
export function dueToAsk(storage: Pick<Storage, "getItem" | "setItem">, now: number): boolean {
  try {
    if (now - Number(storage.getItem(KEY) ?? 0) < ASK_EVERY_MS) return false;
    storage.setItem(KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

/** How many planned sessions and watch swims the answer says were marked done or recorded. */
export function linkedIn(body: unknown): number {
  if (typeof body !== "object" || body === null) return 0;
  const answer = body as { kind?: unknown; linked?: unknown; swims?: unknown };
  const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0);
  return (answer.kind === "matched" ? count(answer.linked) : 0) + (answer.kind === "matched" || answer.kind === "none" ? count(answer.swims) : 0);
}
