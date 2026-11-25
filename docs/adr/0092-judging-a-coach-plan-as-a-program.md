# ADR 0092: Judging a coach plan as a program

Date: 2026-11-23
Status: Built and run offline on a fictional athlete. Nothing here has judged a
plan for a real athlete except by reading it locally; the coach has not been
shown to produce good programs for people other than the fictional one.

## Why

The plan audit (macro, meso, micro) judges a schedule: weekly minutes, taper,
rest days, hard days, limitations. It passed a plan whose exercises the owner
could not follow: warm-up sets at "RIR 6", weights that were not the weights the
coach had designed, a lift the athlete logs every week missing from the plan. A
schedule can be sound while the program inside it is not.

## Decision

Quality is measured in code, every time the coach changes, on a fictional
athlete with a known answer, and the coach is improved against the measurements.

- **`program-quality.ts`** judges a plan's exercises against the athlete's own
  logged sets (`lift-history.ts`). It fails or warns on: reps in reserve above 4,
  or on a hold or a jump; a weight beyond what the athlete has lifted, or for an
  exercise they have never logged; a ramp that is missing or steps more than
  30%; rest that is too short to lift again; notes that are timing arithmetic; a
  lift's weight or weekly working reps jumping from week to week, several things
  rising together, or nothing changing for three build weeks; a week with no
  lower body, press or pull; heavy legs before a hard or long run; a lift the
  athlete logs that no detailed week has; too few HYROX stations close to a race.
- **Adaptation scenarios** on the fictional athlete: a plain plan, return from an
  illness with a trip, a new severe symptom, a stalled lift with recovery
  slipping, and a lift that keeps climbing. Each has checks on what a good coach
  would do (an easier week, a held weight, the signals named).
- **An independent reviewer** (`plan-judge.ts`): a different, cheaper model reads
  the plan with the athlete's data against a rubric and lists what is wrong. It
  finds what rules cannot, such as a missing horizontal pull; it is a second
  opinion, not a gate, and it always finds something.
- **The coach is told the rules** as standing instructions
  (`PRESCRIBING_RULES`), and is given what it needs to follow them: the last set
  and how many sets the athlete did, for 30 lifts.

## The loop and what it found

Generate on the fictional athlete, score, read the failures, change the
instructions, the data the coach sees or the checks, and repeat. Checks were also
corrected when a failure was the check's fault: a stalled lift is eased by less
lifting, not only less total time, and an athlete whose first goal is a race may
hold a climbing lift.

| Iteration | Change | Result |
| --- | --- | --- |
| Before | none | 12 to 46 failures a plan: reps in reserve of 5 and 6 on warm-ups, kilograms for lifts never logged |
| 1 | prescribing rules, more lifts and the last set in the data | 0 failures in 4 plans |
| 2 | reps-in-reserve rules for holds and jumps, volume jump, weekly ramp limits | 3 plans clean; the illness plan failed on a doubled calf-raise week and a run missing |
| 3 | keep logged lifts, runs are runs, bodyweight work has no load | 0 failures in 6 plans |
| 4 | ramp of two or three sets, carries start light, no more than two things rising in a week | ramps fixed (16 warnings to 0); rest cut to fit minutes |
| 5 | rest of at least two minutes on a main lift | 0 failures in 5 plans, at most 3 warnings each |

The reviewer's scores on eight criteria rose from 3 and 4 to mostly 4. What it
still raises is mostly about the fictional case: how a hip with a limitation can
be shown fit for race stations, a physio dose that is not in memory, and "hard"
running with no pace to anchor it.

Two faults were in the harness: the fictional athlete logged a row under a name
the catalog does not have, so the coach could not prescribe it; and a plan's
own narrative was cut at 1,000 characters before the reviewer read it.

## What this does not show

- That a plan is physiologically optimal. A running coach and a physio would
  still have to read it.
- That it works for anyone else: one fictional athlete, five scenarios, about
  six runs each at most, from one model.
- That the checks are right. They encode a coach's rules of thumb, and several
  were adjusted after seeing a plan. Each has a test that says why.
- That it adapts over months. Adaptation is tested a week or two after a change.

## Consequences

- `pnpm --filter @hta/web coach:adapt <scenario> --parts [--judge] [--send]`
  runs a scenario and prints every score; `coach:quality` scores a plan against
  a real export locally and sends nothing.
- Changing the coach's instructions, its data or the checks means re-running the
  scenarios; a model run costs about $1 and a review about $0.10.
- The provider retries a dropped connection like a busy service. It failed with
  no HTTP status twice during the loop and nothing retried it.
