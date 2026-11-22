export type ActionKind =
  | "move_future_swim"
  | "swap_accessory"
  | "change_main_lift"
  | "reschedule_hybrid_workout"
  | "start_next_block"
  | "edit_started_or_completed_workout"
  | "delete_history";

export type CoachAction = {
  kind: ActionKind;
  /** Days between the current and the proposed date, for moves. */
  shiftDays?: number;
  sameWeek?: boolean;
  /** The item is a clinician-prescribed movement the athlete has said must stay. */
  protectedItem?: boolean;
};

export type AutoRule = { kind: ActionKind; maxShiftDays?: number; sameWeekOnly?: boolean };

export type AuthorityPolicy = {
  auto: readonly AutoRule[];
  /** Applies to the whole week, across every action kind. */
  maxAutoChangesPerWeek: number;
};

export type Verdict = "auto" | "ask" | "forbidden";

/** Never delegable, whatever the policy says. */
const ALWAYS_FORBIDDEN: ReadonlySet<ActionKind> = new Set(["edit_started_or_completed_workout", "delete_history"]);

/** Nothing is automatic until the athlete grants it. */
export const DEFAULT_POLICY: AuthorityPolicy = { auto: [], maxAutoChangesPerWeek: 0 };

/**
 * The app, not the model, decides what happens without asking. A grant is a narrow rule with a
 * cumulative weekly cap, so many small automatic changes cannot add up to a large one.
 */
export function authorize(action: CoachAction, policy: AuthorityPolicy, autoChangesThisWeek: number): Verdict {
  if (ALWAYS_FORBIDDEN.has(action.kind)) return "forbidden";
  if (action.protectedItem) return "ask";
  if (autoChangesThisWeek >= policy.maxAutoChangesPerWeek) return "ask";
  const rule = policy.auto.find((entry) => entry.kind === action.kind);
  if (!rule) return "ask";
  if (rule.sameWeekOnly && action.sameWeek !== true) return "ask";
  if (rule.maxShiftDays !== undefined && (action.shiftDays === undefined || Math.abs(action.shiftDays) > rule.maxShiftDays)) {
    return "ask";
  }
  return "auto";
}
