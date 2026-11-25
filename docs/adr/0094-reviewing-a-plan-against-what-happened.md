# ADR 0094: Reviewing a plan against what happened, and reading recovery

Date: 2026-11-23
Status: Built and run offline on a fictional athlete (four cases, three
iterations). The recovery analyst has been read against a real export locally;
no review has run on real data, and nothing here is reachable from the app.

## Why

The coach could write a plan and, from a saved reply, re-write it. It had no
record of what it decided or why, nothing that compared the plan with what the
athlete then did, and a review regenerated the plan: the same days, retitled,
with different wording, so the athlete could not tell what had changed or why.
The owner asked for a coach that adapts to performance and trends and
remembers, not one that starts again each time.

## Decision

- **`plan-vs-actual.ts`** compares the planned sessions with the watch's
  activities (a session a day early or late counts), lists what was missed and
  what was done that nobody planned, adherence by week, session effort against
  the weeks before, and flags with fixed thresholds: HRV down 10% or more,
  resting heart rate up 4 or more, sleep under 6.5 h, effort up a point, low
  adherence, ahead of plan.
- **`readiness.ts`** turns HRV, resting heart rate, sleep and the last week's
  load into ready, caution, recover or unknown, with the numbers behind it and a
  load factor, and suspects an illness when HRV falls and resting heart rate
  rises over three days. With fewer than three recent days it says unknown.
- **`roadmap-state.ts`** keeps the current plan as a versioned roadmap with an
  append-only decision log: what the coach said it was doing, what it rested on,
  and what changed, counted by code from the two plans (`plan-diff.ts`).
  The coach reads its last decisions before it reviews.
- **A review answers with changes, not a plan** (`weekly-review.ts`). The reply
  names the sessions it replaces, adds or removes, the weeks it writes in full
  because the plan does not yet hold them, and a reason for each change. Code
  applies it, so what the reply does not name is unchanged by construction, and a
  change to a week that has started or to a session that is not there is an
  error. Runs the reply leaves alone keep their written parts, and only changed
  runs go back to the running specialist.
- **Checks on a review**: a plan that is working is not changed (the share of
  sessions left alone), every changed week is named with a reason, two or more
  recovery signals (or a readiness of recover) mean a week at least 10% lighter
  with no hard session, missed sessions are not made up, a steady athlete is not
  cut by more than 20%, an athlete ahead of plan takes at most one 10% step, and
  neither a week that has started nor a race day is touched.
- **A simulated athlete follows a plan** (`follow` on the fictional athlete):
  every session done or skipped, session effort, and recovery steady, slipping or
  good, so a review has something to respond to.

## What the loop found

| Run | What | Result |
| --- | --- | --- |
| Whole plan back | four cases: followed, missed, overreached, ahead | the decisions were right (285 min a week to 281, 275, 200 and 293), but 12 of 14 sessions in the followed case were retitled or reworded, and a changed week was not named |
| Changes only | same four cases | followed: 0 sessions changed; overreached: 285 to 209 min (27% lighter), no hard session; ahead: 1 session changed; missed: 285 to 132 min, a 54% cut with recovery steady |
| Over-cut rule | missed again | 285 to 281 min, the plan taken up where it was, no make-up, 4 sessions changed |

All four cases then pass the review checks, the plan audit and the exercise
checks. Across the cases the reviewer raised the same safety gap every time:
the Saturday HYROX sessions had no start and stop rule for the athlete's hip,
where the running specialist's runs did. The head coach is now told to put one on
every session that loads an area with an active limitation.

## What this does not show

- That the thresholds are right for the owner. They are common practice, not
  calibrated. Back-tested on his export, the watch's recovery data starts at the
  end of October, so a 28-day baseline is only just forming; a decline that lasts
  longer than the baseline is invisible to it.
- That a review is right for a real athlete: one fictional athlete, four cases,
  one model. Why a session was missed is not known to the coach unless the
  athlete says; it asks.
- A cheap reviewer always finds something; its scores did not move much.
- Nothing is stored. The roadmap is a pure structure; keeping it needs a table,
  which needs the owner's approval.

## Consequences

- `pnpm --filter @hta/web coach:review <followed|missed|overreached|ahead>
  [--judge] [--send | --replay]` runs a case; the plan under review is the base
  plan written with `coach:adapt base --parts --specialists --send`. A case costs
  about $1.1 for the head coach, $0.1 for the running specialist and $0.1 for the
  review.
- `pnpm --filter @hta/web coach:backtest <export.json>` prints what the recovery
  analyst would have said on each Sunday of a personal export. It sends nothing.
