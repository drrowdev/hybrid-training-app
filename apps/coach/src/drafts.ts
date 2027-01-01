import { fullDate } from "./record";
import type { Action } from "./training";

export type Drafts = Record<Action, string>;
/** The week each draft was written for, and the text it was filled with, if any. */
export type Aims = Partial<Record<Action, { week: string; prefill?: string }>>;
export type Kept = { text: string; action: Action; week?: string | undefined };

/** A kept request as it is sent, so the Coach reads the week it was written for. */
export function dated(week: string, text: string) {
  const prefix = `Week of ${fullDate(week)}: `;
  return text.startsWith(prefix) ? text : prefix + text;
}

/** A workout question as it is sent. It names its workout once the athlete has replaced the
 * prompt that did. */
export function named(about: string | undefined, prompt: string, text: string) {
  const prefix = `${about}: `;
  return !about || text.includes(prompt) || text.startsWith(prefix) ? text : prefix + text;
}

/** Takes a planning request written for another week out of its action. What the athlete typed
 * is kept as a message; it is never sent against a week they did not write it for. */
export function retarget(drafts: Drafts, aims: Aims, targetWeek: (action: Exclude<Action, "discuss">) => string) {
  const moved = (["plan", "adjust", "next"] as const)
    .filter(action => drafts[action] && aims[action] && aims[action].week !== targetWeek(action));
  if (!moved.length) return undefined;
  const next = { ...drafts }, nextAims = { ...aims };
  const others: Kept[] = [];
  for (const action of moved) {
    const text = drafts[action], { week, prefill } = aims[action]!;
    next[action] = "";
    delete nextAims[action];
    if (text === prefill) continue;
    if (next.discuss) others.push({ text, action: "discuss", week });
    else {
      next.discuss = text;
      nextAims.discuss = { week };
    }
  }
  return { drafts: next, aims: nextAims, others, moved };
}
