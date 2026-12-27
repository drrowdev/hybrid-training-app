# ADR 0117: A week is not planned above what the athlete kept for it

Date: 2026-12-18
Status: Built and tested offline (focused unit tests, the five-athlete season suite, full Coach suite). The real model is not involved. No migration.

## Why

The GPT-6.3 Astra audit found that the weekly carry-forward could raise the weeks ahead without a proposal the athlete accepted, although the weekly note tells the coach that it does not (ADR 0103: "the application does not raise the weeks ahead for it"). The carry-forward works the proposal out again from the week the athlete last lived, so an athlete who did more than the plan started higher, and the weeks that followed were stepped from there towards the phase's targets. The doc of `rebaseRoadmap` said they climb "no higher than it was going to be"; that held for an athlete who did less and not for one who did more.

The five-athlete season suite (ADR 0116) shows it: on `main`, in every one of the five seasons some week was planned above what the Sunday before had for it, for an athlete who did exactly the plan as much as for one who did more.

## Decision

- **The weeks the athlete kept are a ceiling.** The carry-forward gives the reconciliation the weeks of the revision it carries on from, before absences are taken out of them (`plain`), and no modality of a week, nor its longest ride, is put above what that revision had for the same week. A week the athlete did less in still falls, and climbs back by the cited rise; a week they did more in earns nothing.
- **A proposal they accept is what raises.** Revising the season from a proposal (`reviseRoadmap`) does not take the ceiling: what they accept becomes the plan to be kept, and the next carry-forward is held to it. A change they tell the coach (time they have, a longest ride) is worked out from the facts as before, since the athlete has said it.
- **The cut is said.** A week held to what was kept is recorded as a cut "accepted plan", and the season and week accounts say so in the same plain words as any other cut.

## Evidence

`accepted-roadmap.test.ts` (an athlete who did 60% more than the plan for four weeks: no modality of any week is above what the kept plan had, the cut is recorded, and a proposal that raises the targets does raise a week). `scenarios.test.ts` (no week of any of the five athletes is planned above what the Sunday before had for it; where an athlete told an absence only the plan before absences is held to it, since an absence moves the weeks after it). Both fail against the previous code.

## Limits

- The ceiling is per modality and per week, from the plan the athlete kept. It is not a statement that the athlete cannot do more, and the weekly note still tells the coach what they did above the plan so that it can propose raising it.
- An athlete who is held below what they now do for weeks gets the proposal only if the coach makes it; the real model is not yet shown to do so.

## Amendment 2026-12-26 — Availability and comparable weeks

A closed date is not a proportional deduction from a week. Retain the allocation for rescheduling unless the entire remaining week is unavailable for that sport. Respect earlier accepted reductions when carrying a plan forward. Newly available time alone does not increase an accepted prescription. Compare both higher and lower logged work with the accepted layout where known, keeping lighter weeks in context without using them as missed builds. The Coach may propose a different allocation; approval still precedes an increase.

## Amendment 2026-12-27 — Advance the calendar, not the prescription

This supersedes the one-sided ceiling above. On ordinary review, keep the accepted minutes and long ride **by date**, drop elapsed weeks and refresh observations. Do not fit another curve from the last logged week. Neither missing nor extra training is permission to change a future week. Keep the original swim distance progression when the beginning of a phase elapses. Report missing coverage separately. Performance-based increases, reductions and redistributions all require a proposal.

The Coach may give a phase endpoint or a series of minutes per sport, one entry per Monday with a numeric endpoint. An earlier null uses interpolation; zero is deliberate. Keep the endpoint numeric for older readers. Preserve the series through corrections, approval and calendar advancement, and keep unchanged sports when revising one. An explicit mobility series can prescribe exercises beyond classes; the following phase can continue them. Cancelling fixed class time releases that reservation, not the exercise work or a new allocation to another sport. Actual absences, fixed commitments, external ownership and stated time limits still apply.

An outside programme's measured volume, its historical estimate and its accepted time on a particular date can differ. Preserve the accepted slot on that date through review, a change of availability or a proposal for another sport. A new measurement is evidence for review, not a replacement booking. A newly stated duration takes effect exactly, even when it matches the old estimate. Transferring ownership to the Coach releases the reservation.

The same Monday-indexed choice applies to `longRide` (minutes) and `longestSwimMetres` (whole workout). A numeric endpoint remains readable by existing clients. An explicit value, including zero, takes precedence over the projection. Project unspecified weeks from a fixed phase origin rather than repeatedly stepping from the previous projected week. Preserve the origin when earlier dates roll out of the window. Only the application may supply an origin from an accepted phase. Do not rewrite a saved curve merely because the projection rule changed. When the Coach deliberately changes cycling minutes, fit the requested session to the new allocation on the affected dates. A previous constraint is not the Coach's new choice. Weekly writers receive the effective value and its basis.
