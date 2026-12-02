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

/** How many planned sessions the answer says were marked done. */
export function linkedIn(body: unknown): number {
  if (typeof body !== "object" || body === null) return 0;
  const answer = body as { kind?: unknown; linked?: unknown };
  return answer.kind === "matched" && typeof answer.linked === "number" ? answer.linked : 0;
}
