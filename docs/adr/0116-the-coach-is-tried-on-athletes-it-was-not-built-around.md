# ADR 0116: The Coach is tried on athletes it was not built around, a season at a time

Date: 2026-12-18
Status: Built and tested offline. The real model is not involved. No migration.

## Why

The GPT-6.3 Astra audit (17 December) found that nothing established the Coach's quality on athletes it was not shaped on: the blind replay was nine cases with one family of judges, the newer replay's held-out athlete is the same record with different goals, its simulated completion follows the proposed layout and not what was written, and the one documented real-model success was a return week. It asked for independent unseen histories, predefined criteria, and the cases that had broken: several events at once, an interruption, a symptom that has not settled, external workouts that change, and sustained improvement.

Most of what was found that way was found by running a season of weekly notes on a synthetic athlete and looking at the plan, so that is what is kept.

## Decision

`scenarios.test.ts` invents five athletes that share nothing with the synthetic athlete the other tests use: a cyclist with a half marathon and then a 120 km ride, a runner who stops for three weeks and comes back at half, an athlete who does more than the plan for months, an athlete whose runs someone else sets and whose running days change in the middle of the season, and a runner with an ankle that has not settled who said they cannot run for four weeks. Each is taken through every Sunday from its first review to a week after its last event. The model only writes a note, so what changes the plan from one Sunday to the next is the application.

The criteria were written before the athletes were run, and hold for any athlete:

- every Sunday is written, and the season ends, with nothing asked of the model, on the first Sunday with no event ahead;
- no week of any plan is empty, and the plan runs to the week of the last event;
- no week is more than the cited rise (`RISE_EVIDENCE.rail`) on the larger of the two weeks before it, bar the first weeks after an absence the athlete told, which are dropped from the weeks and not made up;
- the athlete with two events has a taper before each, a recovery after the first, and the sports of both events in every week;
- a runner who has been off for two or three weeks is planned a return that is above nothing and below what they did, and back to what they did within the season;
- an athlete's own statement of an open injury is in every Sunday's request, dated the day they said it;
- no run is planned in the weeks the athlete said they cannot run, the rest of their week is kept, and the run comes back from less than it was and by no more than the cited rise;
- a run someone else sets is the same every week, however their days change;
- an athlete who did more than the plan for weeks is told so, as measured.

## What it found

Against the source of `main`, before the fixes of #1003 to #1007, every one of the five seasons stops with "The last race is before the start." at its end. With the seasons cut off before that, the runner's plan has empty weeks after three weeks off, the ankle statement is dated the day the Sunday's request was made and not 20 January, and the athlete who did more than the plan for months is never told so in a weekly note. The rise bound, the taper and recovery, and the held run held on `main` already, and now cannot stop doing so unnoticed.

## Limits

- The criteria are structural. They do not say a plan is right for the person: the application's own baseline stands in for the Coach's proposal, and with it a cyclist who runs 40 minutes a week is planned a build to a half marathon that peaks at 55 minutes of running a week. The real Coach proposes the phases and is asked what an event needs; this was observed and is not asserted.
- The athletes' responses are minutes. Heart rate, pace and felt effort do not change in them, so a plan that follows a response is not exercised.
- Layouts, and what is written to the calendar from them, are not in the seasons.
- Real-model evaluation, repeated generations and a second family of judges are still to do and need the owner's approval for spend.
