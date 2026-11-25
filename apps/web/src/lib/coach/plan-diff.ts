import { DAYS, type CoachPlan, type Day, type PlanPhase, type PlanSession } from "./plan-eval";

type PlanLike = Pick<CoachPlan, "phases" | "detailedWeeks">;

export type SessionField = "modality" | "title" | "minutes" | "intensity" | "parts" | "race";

export type SessionChange =
  | { kind: "added"; where: string; after: PlanSession }
  | { kind: "removed"; where: string; before: PlanSession }
  | { kind: "changed"; where: string; before: PlanSession; after: PlanSession; fields: SessionField[] };

export type PhaseChange = { kind: "added" | "removed" | "changed"; name: string; fields: ("name" | "startDate" | "endDate" | "weeklyHours" | "emphasis" | "rationale")[] };

export type PlanDiff = {
  sessions: SessionChange[];
  phases: PhaseChange[];
  /** Weeks present in only one of the plans. */
  weeksAdded: string[];
  weeksRemoved: string[];
  /** Sessions that are the same in both plans, among the weeks both hold. */
  unchangedSessions: number;
  comparedSessions: number;
};

const FIELDS: SessionField[] = ["modality", "title", "minutes", "intensity", "parts", "race"];
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function changedFields(before: PlanSession, after: PlanSession): SessionField[] {
  return FIELDS.filter((field) => !same(before[field], after[field]));
}

/**
 * What a review changed in a plan, session by session. Sessions are matched by week, day and position in
 * the day, so a session that moves to another day is a removal and an addition.
 */
export function diffPlans(before: PlanLike, after: PlanLike): PlanDiff {
  const sessions: SessionChange[] = [];
  let unchanged = 0;
  let compared = 0;
  const afterWeeks = new Map(after.detailedWeeks.map((week) => [week.weekStart, week]));
  const beforeWeeks = new Map(before.detailedWeeks.map((week) => [week.weekStart, week]));
  for (const week of before.detailedWeeks) {
    const other = afterWeeks.get(week.weekStart);
    if (!other) continue;
    for (const day of DAYS as readonly Day[]) {
      const was = week.days[day] ?? [];
      const now = other.days[day] ?? [];
      for (let index = 0; index < Math.max(was.length, now.length); index++) {
        const where = `${week.weekStart} ${day} #${index}`;
        const b = was[index];
        const a = now[index];
        if (b && a) {
          compared++;
          const fields = changedFields(b, a);
          if (fields.length === 0) unchanged++;
          else sessions.push({ kind: "changed", where, before: b, after: a, fields });
        } else if (b) { compared++; sessions.push({ kind: "removed", where, before: b }); }
        else if (a) { compared++; sessions.push({ kind: "added", where, after: a }); }
      }
    }
  }

  const phases: PhaseChange[] = [];
  const length = Math.max(before.phases.length, after.phases.length);
  for (let index = 0; index < length; index++) {
    const b: PlanPhase | undefined = before.phases[index];
    const a: PlanPhase | undefined = after.phases[index];
    if (b && !a) phases.push({ kind: "removed", name: b.name, fields: [] });
    else if (!b && a) phases.push({ kind: "added", name: a.name, fields: [] });
    else if (b && a) {
      const fields = (["name", "startDate", "endDate", "weeklyHours", "emphasis", "rationale"] as const).filter((field) => !same(b[field], a[field]));
      if (fields.length > 0) phases.push({ kind: "changed", name: a.name, fields });
    }
  }

  return {
    sessions, phases,
    weeksAdded: after.detailedWeeks.filter((week) => !beforeWeeks.has(week.weekStart)).map((week) => week.weekStart),
    weeksRemoved: before.detailedWeeks.filter((week) => !afterWeeks.has(week.weekStart)).map((week) => week.weekStart),
    unchangedSessions: unchanged, comparedSessions: compared,
  };
}

/** Share of compared sessions a review left exactly as they were; 1 when there is nothing to compare. */
export function unchangedShare(diff: PlanDiff): number {
  return diff.comparedSessions === 0 ? 1 : diff.unchangedSessions / diff.comparedSessions;
}
