# ADR 0123: How fast a week rises is warned of and never cut or refused

Date: 2026-12-18
Status: Built and tested offline (focused unit tests, the five-athlete scenario suite, full Coach suite). One sentence of the roadmap prompt was rewritten and has not been run against the real model. No migration.

## Why

The owner's decision, after the GPT-6.3 Astra audit questioned it: "Change it to warnings. That study is in no shape or form relevant to my situation but I understand the risk of suddenly having 30%+ WoW increases."

Until now a roadmap's weeks were held in code to the highest rise one study supports (ADR 0095, 2026-11-25): a week no more than 30% above the larger of the two weeks before it, and no more than 1.3 times the mean of the last four weeks with itself in them. `reconcileCandidate` cut a week to that, `withStops` cut the weeks after a told stop to it, and a roadmap with a week above it was refused (`riseFail`). The 30% comes from 874 novice runners and running distance (hazard ratio 1.59, 95% CI 0.96 to 2.66, p = .07); the 1.3 from team-sport cohorts. Neither is about this athlete's mixed training, and the cut was the thing that decided how fast a season could build.

## Decision

- **A rise is a warning (DC-K4).** `reconcileCandidate` takes no rise policy unless one is passed, and the application passes none, so a phase's weeks step in a straight line from where the athlete is to the phase's targets and are not cut for how fast they rise. `withStops` holds the weeks after a told stop to no rise. The roadmap is judged with `riseFail: RISE_WARNS_ONLY` (`Infinity`), so every ramp finding is a warning and none refuses a roadmap, a revision or a rebase.
- **What warns is unchanged.** A rise above 15% (10% for running) on the larger of the two weeks before it, a hard-minutes rise and a week above 1.3 times the mean of the four weeks before it, each said to be a convention with no source. The athlete sees them with a proposal and in the roadmap's warnings.
- **The coach is told it.** The roadmap prompt no longer says a week never rises more than 30% or cites the study. It says how fast a week rises is the coach's to propose from the athlete's record, that the application does not cut or refuse a week for it but warns of a rise past the guidelines, and that a phase that climbs faster says why in its objective. A phase too short for its targets climbs faster than it should: the coach is told to make phases long enough to arrive.
- **The accounts say what was done.** A `ramp` reconciliation in a revision kept before this is shown as "held to at most 30%", past tense.
- **AGENTS.md** says a rise only warns, and that a limit that cuts a week in code is one the athlete stated or accepted.

## What still cuts a week

The weekly time the athlete gave, the longest session and the riding share of a long ride, what is held for someone else's sessions, what they asked of a sport, and the week the athlete accepted as a ceiling for the same date (ADR 0117). The code-built fallback season keeps its conventional steps. The note's reading of the week the athlete lived still reports its rise against the study's figure, as a flag and not a finding.

**Correction, 2026-12-19:** `withAbsences` removes training only on the dates and in the sports affected. There is no automatic climb after a stop, and a missed week does not cap a subsequent deload, recovery or taper. Carry-forward uses the effective accepted weeks, before the date deduction on affected weeks so that it is applied only once. New rises are shown before acceptance and those in the next four weeks are shown in the weekly review. A change to a later phase can be proposed independently of those four weeks. The final review keeps the last revision as history rather than advancing it; the next season starts from fresh training and upcoming events.

## Consequence seen in the scenarios

After two unplanned weeks off the runner's next planned week is the week the athlete had accepted for it (320 minutes, 73% above the weeks off as the plan reads them), with a warning; before, it was held to 30% above them. After three weeks off it is the returning level and the climb back is warned of week by week. The coach is told of an interruption in its note and may propose a lower return; nothing in code now does it for it.

## Evidence

`accepted-roadmap.test.ts` (a proposal asked at four times its targets is accepted, has no week cut for its rise, has a week past 30% and a warning for each; the first week after a break and a first week on minutes not on a five are warned of and not refused; a season held to the stops loses no roadmap to a rise: some of those stops fail under the old bound and none under this), `rise.test.ts` (a 45% rise for running is a warning when a rise never fails, and a failure by default and under the old bound), `scenarios.test.ts` (in all five seasons every week, bar taper and recovery weeks, more than 30% above the two before it is warned of; the runner's climb back from two and from three weeks off is warned of; the ankle's run builds back with its rises warned of), `week-account.test.ts`. The tests of `heldToRamp` with a policy are unchanged: the function still holds a week when a caller asks it to.

## Limits

- The rewritten roadmap sentence is not run against the real model. Whether the coach now proposes steeper seasons than it did when a bound cut them is not known; five real seasons are owed.
- A first week after unplanned time off can now be the plan's full week. The warning says so; it does not lower it.
