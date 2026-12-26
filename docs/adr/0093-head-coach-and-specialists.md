# ADR 0093: A head coach with specialists, and the running specialist

Date: 2026-11-23
Status: The separate specialist remains an evaluation tool. The app's head
coach now plans running in the same calls as the rest of training. Nothing
here shows a run is physiologically right for anyone.

## In-app running (2026-12-26, DC-K4, DC-R3, DC-D3)

The Season run form distinguishes who plans running from the athlete's
preferred days and session types. An explicit outside assignment still
reserves runs. Handing running back requires a season redraw even on older
plans that stored only reserved minutes. A week remains a separate proposal.
Changing ownership or preferred days invalidates a draft made before it.

The saved choice is dated even when the athlete clears all preferred days.
It takes precedence over older conversation, including messages from the
same day. When running comes back to the Coach, strip inherited running
targets before combining the phases. A complete transfer needs an explicit
target for each remaining phase (including zero for a pause). Use the
existing correction opportunity once; if the draft is still incomplete,
keep the original assignment and season together. This checks completeness,
not the size of the target. A temporary external schedule does not replace
the athlete's separately recorded preferred days.

When a sport returns to the Coach, a guide for that race leg can join
the accepted guides for the other legs. Keep each earlier comparison;
changing who plans running is not a reason to change the swim or bike
guide. Missing guidance remains unknown, not an inferred minimum.

The season writer receives dates, distances, intensity and estimated time
for upcoming workouts from the active swim plan within the detail window.
They count inside the swim allocation. An unusable optional correction can
leave a checked first revision and its warnings in place. A missing run
target is not a checked revision. If the watch no longer shows the old
provider's volume, the transfer still releases the earlier reservation
and keeps any independent booking.

Compare new race demands against the proposed build weeks, not only the
old weekly totals. A sport the athlete is starting can be missing without
any decrease in minutes. If a newly required leg has no build time despite
an available week, flag it for the same correction pass and warn if it
remains absent. No minimum is imposed. Exclude outside programs, pauses,
unavailable weeks, non-racing goals and events the athlete only fits in.

The season, weekly review and layout share the same running context:
reported preferences, recent app workouts and dated watch evidence in their
respective consent tiers. Missing watch weeks are not zero training. Accepted
intervals are not evidence that the athlete completed them. A run logged
today counts against the remaining work and time, without being copied into
the record of elapsed days.

At acceptance, check the current export again for runs on the athlete's
local day. A watch activity can arrive without a calendar revision. If
another Coach run would actually be inserted today, show the completed
run in the existing overlap review. Its confirmation covers the observed
runs and schedule together. The database commit still checks its own
schedule revision. Explicit double runs remain possible; outside runs and
preserved calendar slots are not new Coach runs.

Only a run explicitly added after an earlier one carries the confirmation
time in its prescription. Automatic matching must not mark that new run
done using the earlier activity. When one run is logged in the app and
the other on the watch, similar durations cannot merge them across that
confirmation or transfer an effort rating. Explicit recording links still
take precedence. Ordinary workouts and historical entries
remain matchable as before. When filling in past days, read from local
midnight on Monday, which can fall on Sunday in UTC.

For an app workout, the total distance and pace require a distance on
every block. A watch run's recorded duration counts toward weekly work;
its moving time, when available, can give a different pace in session
detail. Label the two clocks separately. Do not combine an app distance
with a watch duration to manufacture a pace. Preserve the clock in the
review evidence as well. For repeated sessions of one sport on the same
day, group the observations by a reference local to the week so selecting
citations out of order does not separate a measurement from its rating.

The next review and layout keep the accepted run and ride instructions,
including conditions for starting and whether a run followed a ride.
These belong to the proposed work, not the observed sessions. A held run
does not carry a Coach prescription.

Keep each session note and cardio cue whole up to the workout compiler's
500-character allowance. A longer instruction goes back for correction
instead of cutting off the condition at the end. The overall weekly
layout size guard still applies.

The session instruction also travels with a lift or mixed workout. It
appears once above the work in Today, details and the logger, or with
the opening structured cardio. Keep the movement's own instructions.
For transition review, runs and ergs inside a circuit count by the
catalogued modality. Different movements with an explicit zero rest can
link across rounds. A warm-up, a rest or a repeated run is not a link.

For cycling, the weekly writer accepts up to the logger's ten-hour
range, not the baseline generator's eight-hour long-ride target. A long
session still warns, and lower athlete limits still apply. The calendar
has two program slots per day: a reserved run uses one and a ride/run
brick uses both. Issued pool workouts use the separate swim calendar.

Use the existing week correction opportunity for missed preferences, a
duplicate run today, unsupported pace or heart-rate targets, and hard work
without preparation, recovery or an easy finish. The preceding ride can
prepare a brick. Surface remaining differences on the proposal. An absence,
limitation or athlete-stated limit still takes precedence. Do not import the
prototype's volume ceilings, pace assumptions or extra calls into production.

## Why

The coach wrote every run as a placeholder ("Coach quality slot") because the
owner's intake said a running coach would set the runs, and the owner has no
running coach and no physio. The plan's run sessions were a title and a few
minutes. Sport knowledge lived in prompt rules, one model call wrote the whole
plan, and the quality work so far (ADR 0092) polished strength sets, the lowest
layer, rather than the structure above it.

## Decision

The target is a head coach that owns the goal, the cycles and the week, and
specialists that own a discipline, each checked in code and reviewed by a second
model. The head coach decides which days the athlete runs, how long each run is
and how hard it may be; a specialist writes the run.

The running specialist is built first.

- **`run-profile.ts`** reads the athlete's own Garmin runs: weekly minutes, the
  longest run, usual and fastest pace, the fastest kilometre lap, heart rate
  against the highest ever recorded, the pace the athlete actually ran at each
  heart-rate band, and how far that evidence goes (none, thin, usable). With no
  run at a hard heart rate the profile says so, and the plan has no tempo or
  interval pace.
- **`run-specialist.ts`** gives the specialist the head coach's run slots, the
  phase each week belongs to, what else is in the week (and the running inside
  it), and the limits a week's running must respect, in tiers that follow the
  consent rules: slots always, pace and volume with Garmin consent, heart figures
  with health consent too. Its reply is cardio parts the app already runs.
- **`run-checks.ts`** judges the reply in code: a week rises at most 10% over
  the larger of the two weeks before it (never counted below half the athlete's
  peak); no run over 15% longer than the longest the athlete or the plan has
  held; hard efforts at most 25% of a week's running and easy at least 65%; no
  hard or long runs on consecutive days; hard efforts have a warm-up, a
  cool-down and recovery programmed between them; no pace faster than the
  athlete has run and no easy heart rate above the easy band; the first hard run
  is a calibration when the data cannot support paces; no hard run the day
  before a race or a long one after; a return from 14 days off starts with a
  short easy run and has no hard efforts for two weeks; the specialist never
  adds minutes to the head coach's slot and never exceeds its intensity.
- **A failed check goes back once** with the failures and the specialist's own
  reply; the better of the two is kept (`run-orchestrate.ts`).
- **A second model reviews** the runs against six criteria (`run-judge.ts`),
  as in ADR 0092.

## The loop and what it found

Seven cases on the fictional athlete: a plain plan, illness with a trip, a
stalled lift, a lift that climbs, a hard 6 km on file (usable evidence), four
weeks without running, and a race the day after a hard run. Generate, check,
read the reviewer, change the instructions or the checks, repeat.

| Iteration | Change | Check failures | Reviewer mean (of 5) | High / medium problems |
| --- | --- | --- | --- | --- |
| 3 | first instructions; reviewer findings turned into rules | 0 | 3.48 | 5 / 30 |
| 4 | recovery between efforts must be an interval; notes on the first part; effort before numbers | 12 | 3.57 | 6 / 31 |
| 5 | an interval always has a duration | 1 | 3.57 | 2 / 26 |
| 6 | one correction round on failed checks | 0 | 3.64 | 3 / 27 |
| 7 | the athlete reads notes, not flags; fallbacks as fixed doses | 0 | 3.69 | 6 / 25 |
| 9 | a note is at most 400 characters (after the first run on real data produced notes of about 1,000) | 0 | 3.67 | 5 / 28 |

The reviewer's first round found what the rules did not: reference heart-rate
bands presented as tested, hard minutes added against the phase, a recovery with
no duration, a long run two days after a race, threshold work two weeks after a
month off. Each became a rule or a check; the check for recovery then caught the
same fault in earlier replies. The first run on the owner's real plan (about $0.13, with his consent to send run and Garmin data) passed every check, put an easy range and a heart-rate reference from his own runs on every run, flagged that the easy pace would feel slower than his usual runs, and wrote notes of about 1,000 characters each, too long to read before a run. A note is now limited by the prompt and by a check (warning above 400 characters, failure above 650).

Two failures of the checks were the model's:
a hard run the day before a race, and a recovery with no duration, both fixed by
a correction round. What the reviewer still raises is mostly the chain of
conditions ("what if last week's run was skipped"), a head-coach concern (phase
totals that do not match a layoff) and a heart-rate range on thin data.

## When another coach programs the runs

The owner follows the Runna app for his runs. The coach cannot see what Runna plans: his Garmin export has no activity names, workout ids or scheduled workouts, so a Runna run cannot be told from any other. He chose to keep to completed runs and review after the fact, so the head coach does not write his runs. With `--external-runs` it reserves a run on each day he usually runs (`usualRunDays` and `typicalRunMinutes` from his watch data, in `external-runs.ts`), marked `external: true`, and plans strength, HYROX and swimming around them. The apply step lists them as "Programmed elsewhere" instead of refusing a run with no exercises. The weekly review now flags a week of running that rose more than 15% over the larger of the two before it, whoever programmed it, and the head coach is told to lighten the lower-body and HYROX work around the run days rather than touch the runs. The running specialist stays for runs the coach does write: those inside HYROX sessions, or if he stops using Runna.

## What this does not show

- That a run is right for a body. A running coach would still have to read it.
- That it works on real data: the owner's profile has not been sent, and the
  fictional athlete's heart-rate figures are thin by construction.
- That the head coach's allocation is sound. The specialist cuts minutes to stay
  within limits and flags it; nothing yet sends that back to the head coach.
- The reviewer is a model and always finds something; its mean moved little.

## Consequences

- `pnpm --filter @hta/web coach:run <case> [--race=date] [--judge] [--send |
  --replay]` fills a saved head-coach plan and prints every finding. A case costs
  about $0.10, with the review $0.20.
- A new specialist (readiness, swimming, strength) follows the same shape:
  data profile, brief, instructions, checks, one correction round, reviewer.
