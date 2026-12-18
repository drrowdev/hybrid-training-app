# ADR 0118: What a layout loads is read from its content, and what the athlete did not say is shown as a guess

Date: 2026-12-18
Status: Built and tested offline (focused unit tests, request tests, full Coach suite). The real model is not involved: the reworded layout instructions are not run against it. No migration.

## Why

Three recommendations of the GPT-6.3 Astra audit were about a layout being read by how it was written and not by what is in it.

1. **A run or a ride written as steps had no limitation check.** The checks read the movements of a session's parts against what the athlete said they cannot do. A run written as steps names no movement, so a hard run on a day with an active knee limitation passed the generation checks and the acceptance re-check with no word about it.
2. **External runs were taken as the schedule they were guessed to have.** The days the athlete's runs are on come from what they said and, when they said nothing, from the days their record shows. Both reached the coach and the checks as the same list, and a run the athlete told of on a day outside that list could not be placed at all, since a held run is honoured only on a listed day.
3. **Heavy leg work was a main squat, hinge or Olympic lift in a strength session.** A station session of sled work and lunges was not counted, nothing read heavy legs against a hard run, and Monday was not read against the Sunday that closed last week.

## Decision

- **A run or a ride with no movement named is read from the movements of its sport.** The catalog's running (or cycling) movements are checked against what the athlete said they cannot do on the day. When every one of them is ruled out the session is refused, as a part that names one is; when some are, it is warned of ("lists no movements, so I can't tell whether it has hill sprints in it"); a run someone else sets, which the coach cannot change, is warned of when any are. The catalog having no movement of the sport says nothing and is not a finding. A swim has no catalog movement to read, so it stays read by the words of its steps, which is a warning.
- **A run the athlete told of is a day of their runs, and is not left out.** Its day is among the days a held run may be on, and a layout that leaves it out is refused as one that leaves out a day they said. The days only their record suggests are told to the coach as `guessed`, are not required, and a run placed on one is shown to the athlete as the guess it is ("only where your runs usually are. You haven't said there is one this week").
- **Heavy leg work is counted from the exercises.** A main squat, hinge or Olympic lift, or ten working sets of leg work (a movement whose main region is the knee, groin, hamstring or calf, warm-ups left out, a circuit counted by its rounds), in a strength or a station session. Ten sets is a named default with no source.
- **Heavy leg work next to a hard run is a guideline of its own** (`leg-spacing`, a convention with no source, the Coach's earlier rule for athletes whose runs someone else sets): it is said of the day before a hard run, of the same day, where nothing says which comes first, and of Monday when last week's accepted layout ended on it. A run is read as hard where the layout writes it as hard or the athlete called it a quality run; a session with no exercises listed is not known to be heavy. It warns and never refuses (DC-K4).

## Evidence

`week-layout.test.ts` (a run and a ride as steps are refused when everything of the sport is ruled out, and not for another region, another day, or a statement that has ended; warned of when some are; a held run is warned of), `week-layout-request.test.ts` (a told run on an unusual day is shown, required and refused when left out; guessed days are shown, not required and warned of when placed; Monday against Sunday through an accepted layout), `plan-guidelines.test.ts` (ten sets of leg work in a station session, not nine, not warm-ups, circuits by rounds; heavy legs before a hard run, same day, with a day between, an easy run, a quality run someone else sets, across the week boundary, and not without the catalog). The earlier test that a stored layout still fits from the Sunday on was moved to a day after its runs, since an injury now holds against them.

## Limits

- A swim's load on a region cannot be read: the catalog has no swimming movement, and no source maps swimming to the body's regions.
- The new layout sentence (`runs.guessed`) and the new guideline line are in a prompt that has been refused before by additions: five real layouts (about $0.65) are owed before this is relied on.
- Station work that is not leg work (carries, ski erg) is not counted as heavy legs, and what a hard day costs the next is still read from labels, intervals and these counts and not from a load model, for which there is no source.
