# ADR 0095: A volume skeleton the head coach writes inside, and the athlete it knows

Date: 2026-11-24
Status: Built and measured offline on a fictional athlete. Run on real data
only locally (the skeleton printed, nothing sent). A Garmin backfill dry
run has been made by the owner; nothing has been written to the database. Nothing here is reachable from the app.

## Why

The owner asked whether the head coach plans micro, meso and macro cycles with
progressive, sustainable overload in total and per modality, and why it answers
differently each time. Measured on six synthetic plans (log, 2026-11-24): the
phase structure was stable, but the plans built only 2 to 10% above the
athlete's recent load over 12 to 15 weeks, deloads were 4 to 12% lighter, weekly
totals differed 2 to 3% between runs, per modality up to 25%, and the phases
carried hours and text only. The model deployments accept no `temperature`,
`top_p` or `seed`, so consistency has to come from the design. Separately, the
coach had never been given the athlete's sex, age, height or years of training.

## Decision

- **The coach knows who it is coaching.** `intake.athlete` (sex, birth year,
  height, years of training, and the disciplines those years were in) becomes an
  `athlete` memory entry with the age as a two-year range, never the birth year.
  The profile's sex and declared experience tier join bodyweight in
  `biometrics`. All of it sits behind health consent. A prompt rule says what it
  is for: age and training years set how fast load rises and how much recovery
  follows, sex, height and bodyweight set loads and station targets, and years
  of training apply only to the disciplines named.
- **Code owns the volume** (`progression-skeleton.ts`): minutes per modality for
  every week to the last race, from the athlete's own recent weeks. The typical
  week is the median of the last six weekly totals split by their mix, so one
  illness week or one huge week does not set it. Building weeks grow at fixed
  rates (strength 1.5%, running 4%, HYROX 6%, up to twice that), paced so the
  ceiling (1.25 times the typical week, at most 8 h) is reached at the end of the
  build and not early. Blocks of three or four building weeks are closed by a
  deload at 75%; each race gets a taper and a race week; a non-final race gets
  a recovery week and a stepped climb back. A first week is stepped up from the
  weeks just done and from the readiness load factor, never started at a level the
  athlete was not at.
- **The head coach writes inside it** (`skeleton-plan.ts`). It is given the
  skeleton under the training tier (and the readiness signals under the health
  tier when they eased the start), writes phase names, emphasis and reasons, and
  sessions whose minutes add up to each week's budget within 10%. Code puts the
  skeleton's dates and weekly hours on the phases, so they cannot drift, and
  checks each detailed week. A detailed week may differ for a reason in the data
  (illness, a stalled lift, poor sleep, travel) if it is listed under
  `adjustments` with the reason; weeks that are not detailed are never
  adjusted, and phase text never states minutes or hours.
- **The skeleton is held to the existing judges.** A test grid of athletes
  (three mixes, steady and irregular recent weeks, two readiness levels, plan
  lengths 8 to 24 weeks, one or two races) must pass `evaluateProgression` and the
  macro and meso checks of `auditPlan` with no finding. The easier-week rule in
  the evaluator now judges a week against the larger of the two before it, as
  its ramp rules do, and a later phase level with an earlier peak is not a peak
  that came too early.

- **Effort, not minutes.** The watch records Garmin's training load for every
  activity (heart rate and duration, EPOC-based), and minutes mislead badly: in
  the owner's own history a 20-minute HYROX-style session scored 91 against 34
  for an 83-minute class, and his Wednesday-evening gymnastics (52 to 88 minutes
  at 102 to 118 bpm) mostly scored 10 to 35. Two things follow. What a
  session was now comes from what the athlete said (`watchClassification` in the
  intake, read by `classifyActivity`): indoor cardio inside the named slot, by
  the athlete's own time zone, is the class, and any other indoor cardio is
  HYROX-style work. And the skeleton plans in effort: each modality is
  weighted by what its minutes cost against an ordinary moderate minute
  (`effortWeights`, from the watch load; 1 where there is too little to tell, so
  an athlete whose watch records no load is planned exactly by minutes), the
  baseline, the ceiling, the ramps and the acute:chronic limit are judged in
  effort, and the result is turned back into minutes the coach can prescribe,
  then held to the evaluator's rules in minutes. A cheap class no longer
  inflates the typical week or uses up room that hard work needs.
  **Reversed 2026-11-25 (owner's decision): the plan is by minutes again.** The
  watch's load is not validated across sports, does not follow lifting (rank
  correlation 0.04 with the kilos lifted) and moved all 32 weeks of the fallback
  plan (bike peak 220 against 185 minutes). `effortWeights` and the per-modality
  load series (`LoadWeek.load`) are removed; the held class is fixed time, so
  weights bought little. What the activity was is still read from what the
  athlete said; the watch's effort is shown to the coach for running and riding
  only, as a fact, never as a weight.
- **What the coach plans, and what the year shows.** With 23 months of
  history in hand, a named class is its own modality (`class`) and is the skeleton's
  mobility; what the coach does not plan (cycling, hiking, skiing, racket sports,
  HIIT) is left out of the skeleton's weeks, so a ski trip is not read as
  mobility. What a minute costs comes from the whole history, not the last
  weeks. `demonstratedPeaks` finds the most the athlete sustained in each
  modality (the best four weeks in a row over the last year), a modality may be
  built up to that, and one far below it is rebuilt faster, up to three times its
  usual rate. The whole week's ceiling still decides how much room there is.
- **A history backfill, written and tested** (`garmin/backfill.ts`,
  `garmin:backfill`). A first dry run by the owner (nothing written) found that
  Garmin returns nothing before 30 December 2024: 13 empty windows, then 106
  activities and 131 health days by 10 May 2025, when it hit a rate limit. About
  23 months of history exist, not three years, against the three months the
  database holds. The routine now waits out a rate limit (30, 60, 120 s) and
  fetches the window again. The routine sync reaches 90 days of activities and 27 days
  of health on its first run; those are our settings, not Garmin's limit. The
  backfill walks 28-day windows oldest first with the sync's own idempotent
  upserts, never touches the sync state, saves each window whole, and on a rate
  limit, key or outage failure stops and prints the date to resume from. It
  defaults to a dry run that needs only the Garmin key and shows how far back
  Garmin serves; `--write` also needs the account and service-role settings of
  the target project.
- **What the athlete states beats what the watch suggests.** The intake holds
  `runSchedule` (the days the athlete runs, as reported) and `commitments`
  (minutes a week in a modality, as reported: the class, the swims). The first plan
  on the real history reserved Wednesday and Saturday for the runs another coach
  programs, because the watch showed those days, and planned a typical week with the
  class and the swims below what the athlete does. Stated run days now replace the
  watch-derived ones, and a commitment raises that modality in the typical week, paid
  for by the modalities above their own commitment, so the week is no bigger than the
  recent weeks show. The runs another coach sets count as part of the typical week
  (run days times the usual run) and ease with it.
- **A booked session is held.** A commitment marked `held` (the class) is in every
  week at its length, however light the week, and the rest of the week gives way for
  it in minutes. Without it the second plan put the class back after the skeleton had
  eased it, and its detailed weeks ran 23% over their phases.
- **What the athlete said is current, and the coach does not ask for it again.** The
  fourth real plan still asked the athlete to update a two-a-days setting that no
  screen shows (the value came from the active program), to share the Runna calendar
  (Runna has no data feed), whether an old injury had changed, and about activity the
  athlete had already called occasional. Now: the athlete's statement of two-a-days
  replaces the program's value wherever the coach reads it; a dated report that nothing
  restricts them (`restrictions` in the intake) confirms an empty limitation record
  until they say otherwise (it lapsed after 30 days until 2026-12-16, when the owner said
  that what they have confirmed is not to be asked for again), and never overrides a recorded
  limitation; it also stops confirming once they say, after it, that they cannot do
  something that still holds (`avoid`), so one question about it can follow, and their
  answer, dated later, confirms again. A limitation recorded from an injury is not
  affected: the record reads as having active limitations then, and the earlier dated report
  stays beside it in what the coach is given; saying so to the coach, whether or not it asked, writes that report with
  the day (the tell `no-restrictions`), kept at once like a note and put back by Undo;
  the intake keeps resolved injuries as history, out of what is sent; the
  rules say that memory is current, that the athlete is never asked to change an app
  setting or record, and that an old injury is not mentioned. The runs another coach
  programs carry their kind from the athlete (`runSchedule.days` as `{ day, kind }`,
  quality or long) and their length from the runs on that weekday; the coach reviews
  each run on the watch afterwards instead of asking for the plan. A reserved run the
  day before a race is noted in the audit, not counted against the plan.
- **A review works inside the skeleton too.** `resumeSkeleton` takes the skeleton the plan
  was written in and works it out again from a later week, from what the athlete did and
  how they are recovering, and keeps the layout, the peak and every week the plan had. A
  week is as planned unless the athlete's own weeks or their recovery do not allow it, and
  then it is eased as far as they require and climbs back to the plan at the evaluator's
  pace: the evaluator's ramp rules against the larger of the two weeks before it, the
  readiness load factor (at least a tenth while recovery is slipping, the rule the review
  check already holds) on the first week, a step from the eased week while climbing, and a
  taper, recovery or easier week as much lighter as the athlete's level is below the
  plan's. A planned easier week is left out while the athlete is below the level it would
  ease from, unless that would leave more than four building weeks before the next easier
  one. Nothing is ever planned above the original: an athlete ahead of the plan gets the
  same weeks back. An athlete who followed the plan gets exactly the weeks they had, so a
  review that finds nothing to change changes nothing. The roadmap keeps the skeleton with
  the plan; the review is shown the weeks it may change (`brief.training.skeleton`), writes
  the sessions inside them, lists a week it departs from under `adjustments`, and is
  checked against them (`checkSkeleton`). The review rules say the skeleton governs where
  they differ on how much a week holds.
- **The goal shapes the mix, and a modality that does not grow comes back.** Two things
  the first real plans showed. A swim or a class, which have no growth rate, stayed
  where the climb back after a race left them (85% of the athlete's usual week) for
  the rest of the build, below what the athlete said they do; they now return to their
  usual week at the ramp's pace. And for a race of stations (`goal: "hyrox"`, from the
  last race's name) the lifting is held at the athlete's usual week and station work may
  step up ten minutes a week where a tenth of it is less, within the twenty the
  evaluator allows. On the owner's history the peak is 400 min against 405 with the general
  profile, with lifting at 105 instead of 125 and station work at 70 instead of 55; the
  swim is 80 in every building week instead of 65. The constants are heuristic.
- **The season is replayed against the skeleton.** `replaySeason` lives a season week by
  week, reviewing every Sunday, with the athlete able to do only part of a week
  (an illness, a trip) or a tenth more than they are given, and a test holds the weeks as
  lived to the evaluator. Findings from the first replay: (1) deloads were kept when the
  athlete was far below the plan, where they only cost training; weeks below 90% of the
  athlete's usual week (the median of their last twelve) now count as rebuilding, not
  building, in both the evaluator's run of building weeks and the review's own count;
  (2) a roadmap that stored the latest review's skeleton would have ratcheted the plan
  down, since each review could only go lower; the roadmap keeps the skeleton the plan was
  written in and every review starts from it. Replayed on a 24-week plan with weeks 6-7
  ill, a trip and a poor recovery week, or four weeks at half, the weeks as lived have no
  ramp, acute-to-chronic or easier-week finding; the athlete is back to at least 95%, 95%
  and 85% of the plan's peak before the taper, and the taper is kept.
- **With a skeleton the task no longer asks the plan for a taper 20% below the
  build.** The application sizes every taper; the clause made the model report a
  conflict.

## What the loop found

| Run | What | Result |
| --- | --- | --- |
| Baseline, three plans | same prompt, no skeleton | 8 phases each, hours differ 0.07 to 0.14 h, weekly totals 266 to 279 min, session slots 17 to 81% alike; 3, 3 and 1 progression warnings (weak build, shallow deload) |
| Skeleton, three plans | same prompt, skeleton | 6 phases, identical dates and hours, weekly totals and every modality's minutes identical (0% difference), no progression finding, no audit warning |
| Skeleton, stall case | readiness not yet in the skeleton | the model followed the fixed volume and failed 3 of 5 adaptation checks the unconstrained model passed |
| Skeleton, stall case, readiness in | load factor 0.7 starts the plan at 210 min and climbs back | passes 5 of 5 in both runs; one run moved minutes from strength to swimming and listed why under adjustments |
| Real history, first plan | the owner's 23 months of watch data, athlete profile, Runna runs, skeleton | 9 phases, 4 weeks, totals honoured by moving minutes between modalities with reasons; but runs on Wednesday and Saturday (the watch's days, not the stated ones), the class and swims below what he does, and a taper clause the skeleton contradicted |
| Real history, second plan | stated run days and commitments, class not held | stated days used; every light week over its budget because the fixed class and runs had been eased (detailed weeks 23% off their phases, 3 audit warnings) |
| Real history, third plan | class held in every week, effort kept | no skeleton or progression finding; audit warned of a shallow final taper (81% of the build) and race week, because 75 held class minutes cost little but count in minutes |
| Real history, fourth plan | the class held in minutes, the week no bigger in minutes | audit 0 fail, 0 warn; no skeleton or progression finding; the detailed weeks follow the skeleton, with the reserved Runna runs (58 min) listed as a placeholder against a 20 to 45 min allowance |
| Review, synthetic athlete, followed / missed half of a week / overreached | the base plan written inside its skeleton, a review resuming from it, the model writing the sessions | followed: 0 of 14 sessions changed, 0 fail, 0 warn, an empty sessions list; missed: the next two weeks 5% lighter by one session shortened, the skeleton's weeks met, 0 fail, 0 warn; overreached (HRV down 12%, sleep short, effort up): the next week 225 min against 325 planned, climbing 255, 190 (the easier week, lighter), 290, every modality within the skeleton, 0 fail, 0 warn, no hard session |
| Judge, one plan each | cheaper model, rubric | progression fell from 4 to 3 when the model used adjustments to rewrite future weeks and restated minutes in phase text; both are now disallowed and checked, and a later run listed no adjustments |

## Events of more than one kind

The skeleton was built for races of one kind. The owner then added a 300 km ride
(9 July 2027) to the HYROX races, to be trained for at the same time and more as it
nears, and asked that he can tell the coach such things and have the macro, meso and
micro plans follow.

- **Goals are data.** An event has a kind (`general`, `hyrox`, `ride`), a priority (A,
  B or C) and a date; a ride has the time it takes (hours given, or distance at 22 km/h).
  `eventsFromIntake` reads them from what the athlete reported. Nothing about a sport is
  written into the planning, only into what a kind asks for (`KIND_PROFILES`).
- **Emphasis over time.** Each event asks for its kind's growth, peak and step, weighted
  by how near it is (a ride from 30 weeks out, from 20% of its weight to all of it); the
  rates of a week are the most any event asks. A plan given only race dates is planned
  exactly as before (DC-K4: the same weeks).
- **Riding is led by a target, not a rate.** A rate of growth from a few minutes of riding
  never arrives, so riding goes in a straight line from the athlete's week to a target (70%
  of the event time, within the hours the athlete has), held back only by the step a week
  allows. The weekly long ride rises towards 55% of the event time (at most 8 h), a step at
  a time, easier in an easier week, and never most of the riding of its week.
- **Easier phases are measured against their block, in minutes.** A block that rises steeply
  ends far above its own average, and the evaluator and the audit read a phase as a mean. A
  deload, a taper and a recovery are therefore also at most
  80%, 76% and 72% of the mean of the building weeks they follow, judged in minutes after
  the ramps and the held classes have had their say, and the builds after them are held to
  the ramps again from the weeks as they now are.
- **The event is told what it asks for.** `rideCapacity` compares the longest long ride
  the skeleton reaches with what the event asks, and the brief carries it
  (`longRideEnough`); the coach says so and asks for the hours the athlete has, instead of
  promising a result the weeks do not build. A race day counts in the hours of its week as
  at most 90 minutes, and a long ride is allowed to be as long as the skeleton's.
- **Telling the coach** (`coach:tell`, `applyTell`, `compareSkeletons`): an event, the
  hours a week or a note is recorded as reported, dated, and replaces what it contradicts;
  the plan is worked out again before and after and what changes is shown for the macro
  (where the plan ends, its peak), the meso (peak minutes by modality, the long ride) and
  the micro (the next four weeks), with a warning when the week the athlete is in would
  change by more than 10% (DC-K4). Nothing is recorded without `--apply`.
- **What the athlete has ridden** (`ridingFromExport`, `withRiding`): the rides of the last year,
  indoors and out, with the longest three, go to the coach in the training tier, so it judges
  the distance to the event by what the athlete has done and not by their last weeks.
- **The brief and the audit** carry the events, the long ride of each week and the
  capacity; the audit takes the race's modality and a peak allowance from the skeleton
  that builds to a long event on purpose. A ride is not written into the app's program: it
  has no parts, and is left to the watch like a run another coach sets.
## Telling the coach in words

The first version of telling the coach took flags, and the plan asked the athlete for the
hours they have: a sentence in the prompt that told the coach to ask, which is the coach's
behaviour written in advance. The owner asked for the opposite: tell the coach what cannot
be done or fitted in, in plain words, and have the plan follow.

- **The model reads, the code decides.** `coach:tell --say="..." --send` gives the athlete's
  words to the routine model as data (with today's date, what the coach already holds and the
  movement catalog) and gets back changes from a closed set: add or remove an event, the hours
  a week, the longest session of a kind on some days, a movement or kind of work that cannot
  be done for a period, and a note. Each change is checked in code before it counts: a date
  that has passed, a limit out of range, or a movement that matches nothing in the catalog is
  refused with its reason, never recorded as something that would not apply. What the model
  cannot place goes back as "unclear", never invented. About two cents a time.
- **Where it lands.** A session limit shapes the long ride (it rises to the athlete's limit
  and no further, and `rideCapacity` says how far that is from what the event asks), goes to
  the coach in the brief, and is a failure in the audit when a session is over it on its
  day. A movement that cannot be done becomes a limitation like any other (the parts check,
  the title check and the prompt), from the day it starts to the day it ends, and is respected
  for the weeks a plan details when it starts within them. The athlete's hours replace the
  assumed ones, and the coach is told which it is. Everything is also written into the plain
  record the coach reads.
- **The coach assumes and says so.** The prompt no longer asks for the hours or anything else
  that can be an assumption: a question is for what would change the weeks being written and
  is held by neither memory nor data.
- **Measured on the owner's history.** "I can't ride more than 2 hours on any day, I can only
  train 10 hours a week, and my wrist rules out burpees for three weeks" was read into three
  changes; the plan written after it held the long ride to two hours, planned no burpee work,
  asked nothing about hours, and said that with the cap the event is out of reach and a
  shorter course or deferral is better supported. The audit passed with 0 fail and 0 warn.
  "I can't do sled push or wall balls in January" became a dated limitation for the sled
  and an unclear note for wall balls, which the catalog does not hold.
## What is derived from the athlete, and what is still a written rule

The owner's rule is that nothing dynamic is written into the code. An audit of the coach found
what was an assumption standing in for something the athlete's own record or words hold, and
changed it:

- **The time a week** was 11 hours for a plan with a long ride, a figure with nothing behind
  it: the owner's best four weeks in a row are 7.1 hours (428 minutes), his best single week
  10.6. The time is now what he said, or failing that his best four weeks in a row with the
  growth a plan adds to a usual week (x1.25), and the brief says which it is
  (`bestFourWeeksInARowMinutes`, `weeklyMinutesStatedByAthlete`). The plan for the ride is
  lower for it: weekly riding peaks at 225 minutes and the long ride at 160, not 275 and 195.
- **How long a ride takes** was a pace of 22 km/h. It is now the pace of the athlete's own long
  rides (all rides of two hours or more with a distance in the last year, at least three), and
  the brief says whether the length was stated, taken from their rides, or assumed. The
  owner's is 22.1 km/h, so 300 km is 814 minutes.
- **The rules about racing HYROX** (the Doubles format, the stations to rehearse) are only in
  the prompt of an athlete with a HYROX event.
- **The name of the app that programs the runs** was written into the prompt and into the
  titles it asks for; it is now what the athlete called it (`runSchedule.source`), and
  External when they did not say. The day of the long ride was Sunday by default and is now
  the day with the most room for it given their schedule and limits.
- **The price of a model deployment** follows the deployment chosen in the environment.

Still written rules, by decision and not by oversight: the ramps and easier-week rules the
evaluator and audit enforce (DC-K4 safety rails), the weekly layout of a block, and the
vocabulary of what an athlete can tell the coach. Still written, and to be replaced by what
the athlete's record and words hold: what each kind of event asks of training (`KIND_PROFILES`;
a marathon or a triathlon is planned as a general event; amended 2026-12-17: an event the athlete tells as a run or a swim is its own kind, and a triathlon has been since ADR 0098), the growth, taper and easier-week
shares, which are not fitted to how this athlete has responded to past blocks. Readiness is
no longer one of them: see below.
## Review of this design by a second model (2026-11-24)

The owner asked why coaching judgment was written into constants and for the plan to be
criticised by another model. The review's findings, and what was done with them:

- **The mistake.** The skeleton fixed a real problem (volume with no owner across weekly
  reviews) by freezing coaching judgment into constants, then was tuned together with its own
  audit. "0 fail, 0 warn" showed they agree with each other, not that the plan is good
  coaching. The review's correction: keeping one authoritative plan was right; what failed was
  giving ordinary reviews no legitimate way to revise its strategic commitments.
- **The direction (not yet built).** The model proposes priorities, phase objectives, target
  ranges and the trade-offs between events; code builds or reconciles the weekly budgets from
  them and derives the phases, so there is one version of the plan and not three. The present
  skeleton stays as a named fallback and as a baseline to compare with; a disagreement with it
  is a question, not a rejection. An ordinary review is a patch against an accepted, immutable
  revision, with the evidence, scope and expiry of each change, and the cumulative change by
  modality kept by code; a rebase (a changed goal, calendar or durable availability) is a
  separate operation. The checks that gate a revision must not be satisfiable by the model's
  own words: an explanation is not proof, and a model cannot grant an override.
- **A verdict withdrawn.** The coach told the owner that the hours available do not prepare him
  for 300 km and a shorter course is better supported. That rested on the planner's own
  constants (a weekly time derived from all training, strength and station work held after the
  HYROX race, fixed riding steps from 20 minutes, a long ride of 55% of the event), and the
  plan's biggest riding week and longest ride were below what he has already done. The prompt
  no longer asks for a conclusion about whether an event can be done: the brief carries the
  longest ride the draft reaches, the longest he has recorded in the last year and the
  expected length with its basis, and the coach names what the draft assumed. The readiness
  message no longer says "within your own range", which was never checked.
- **A bug found.** A session limit whose days the model got wrong (for example "Monday")
  silently held on every day. A days list that is not entirely weekdays is now refused.
- **Order, revised.**
  1. The claims and the accounting: separate an event's target, its expected elapsed time and
     its training load, and show an unknown race length as unknown.
  2. An acceptance harness before any planner change: no unauthorised change across 30 calm
     reviews, constraints survive a restart, one changed fact moves only what it should, a
     correction replayed twice commits once.
  3. A thin slice of an accepted roadmap, with a hand-authored candidate, and one dated change
     to it, before paying for model-written roadmaps.
  4. Readiness as one evidence service (the weekly review repeats the thresholds in another
     place), judged against the athlete's own variation with missing days handled.
  5. Events by stable identity with explicit roles; dated constraints (a cancelled class, a
     closed pool); weekly time checked in clock minutes; one rulebook in place of three.
  The ride is planned as two candidates (keep the other commitments; give time to riding after
  the HYROX race) and the 230 minutes a week and the 271-minute ride are evidence of past
  exposure, not today's starting dose.
- **Reported by the review, to be confirmed before they are changed:** the weekly cap is
  converted to effort and back and is not checked in clock minutes; an event is identified by
  its date; the prompt, the evaluator and the audit give different ramp rules; the four-week
  detail window is also an enforcement boundary; bike and swim sessions carry no parts, so
  their minutes cannot be checked against the workout; an external run defaults to 40 minutes
  in the prompt and can be estimated as zero in code; matching of watch sessions to planned
  ones is greedy.
- **The guard.** AGENTS.md now has a coach-policy rule and a coach-claims rule: no athlete
  fact or coaching decision in code, prompts or validators; a policy change needs a behaviour
  test that varies one input and a held-out case; every number or verdict to the athlete
  carries its basis. Neither a judge's score nor the planner's own audit is acceptance.
## First steps of the revised order, built and measured (2026-11-24)

- **An event's time is not training time.** A phase's weekly hours, the audit's checks and the
  skeleton's easier-week sizing are in training minutes only; a race day (a session marked as
  one) is outside them, and the 90 minutes that had stood in for every race day are gone. The
  coach is told an event's length is its `expectedMinutes` when it has them (stated, from the
  athlete's own rides, or an assumed pace, and which), otherwise its own estimate with what it
  rests on; a hoped-for finish time is a goal and not a length. The old accounting had been
  hiding a flaw in a check: the audit held every week to its phase's mean within a quarter, and
  a taper that steps down by design (80%, 65%, 50%) is outside that, which the race day's
  minutes happened to cover. A phase whose every week is detailed is now judged as the mean it
  is (within a quarter, as a single week is: a first version of this check allowed a tenth, and the
  first real plan, whose weeks were each inside what the budget check allows, was warned for it);
  a phase only partly detailed is judged week by week as before.
- **A commit gate for reviews** (`commitReview`). A reviewed plan becomes the roadmap only if no
  check failed, so a reply that explains a failure does not pass it; a review sent again
  commits once; a review made against an older version of the roadmap changes nothing. The
  review script uses it.
- **An acceptance harness** (`coach-acceptance.test.ts`) that does not ask whether the planner
  agrees with its own audit:
  - thirty calm weekly reviews commit once each, change no session already planned, keep every
    decision and the skeleton, and come out the same after a restart in the middle;
  - a change nobody explains, a week that has started, a cut of a steady week however it is
    explained, work added to make up for missed sessions and a moved race day are each refused,
    and the roadmap is left as it was;
  - every kind of thing the athlete can tell the coach is the same when told twice, and plans
    exactly as before after being saved and read back;
  - one changed fact moves what it should: a tighter limit on the longest ride, told in the
    athlete's way, never gives a longer one; fewer hours never give a bigger week; an athlete who
    rides more now never starts lower; adding a ride event brings riding in and a plan without
    one has no long ride; an event of any length costs its week's training hours nothing;
  - five athletes the planner was not tuned on (a beginner with a 100 km ride, a big-week runner
    and rider with a general race and a 200 km ride, an athlete back from a layoff, a ride six
    weeks after a HYROX race, an athlete with few hours and a long ride) all produce plans that
    hold together.
  Breaking the gate, or the way a stated limit reaches the plan, fails the harness.
  What it does not show is that the plans are good coaching: that needs a judge that is blind to
  the planner's own scores and, in the end, results.
- **Readiness is judged against the athlete''s own variation, in one place.** HRV, resting heart
  rate and sleep over the last seven days are set against the usual spread of the athlete''s own
  seven-day means over the weeks before (`own` in the watch summary, from up to 90 days and at
  least 20 windows), and flagged at 1.5 of their own variations, with a floor of what the watch can
  tell apart (2 ms, 1 bpm, a quarter of an hour). An illness is a sudden change, so the last three
  days are set against the 28 days just before them, at 2 variations; a decline of weeks is a
  sustained low reading, not an illness coming on. With too short a record the old fixed
  thresholds apply and the reasons say so (`basis`). The weekly review took its own copy of the
  thresholds; it now takes the flags readiness raised. The 1.5 and 2 are defaults with no
  calibration; what changed is that they are measured in the athlete''s own variation, so the
  same drop is a flag for an athlete whose HRV hardly moves and not for one whose HRV swings.
  On the owner''s record this reads his resting heart rate, which varies by under a beat, 1.6
  above his usual: with last week''s load at twice the three before it, the state is recover and
  the first week is eased to 70%, where the fixed thresholds gave 85%.
## Days the athlete cannot train (2026-11-24)

A class that is cancelled, a pool that is closed, a trip: the athlete says the dates, and the plan follows.

- **Told in words, kept as dates.** `unavailable` and `clear-unavailable` take a kind of training
  (or none, for all of it) and a first and last day. Saying the same kind and dates again
  replaces them; a day that has passed is dropped when the record is read. An absence is at most
  180 days, and a stop of all training at most 28: that is the four weeks the plan reads a week
  against, and a longer stop changes where the plan starts from, so what the athlete can do now
  is what to say.
- **The skeleton takes the minutes out and does not make them up** (`withAbsences`). A week the
  dates fall in loses the share of the week they cover, per kind, and nothing moves to another
  day, kind or week. The weeks after are the skeleton resumed from the weeks the athlete could
  train in, the way the weekly review resumes it, so after a stop the plan climbs back from where
  they were and not from the stop. Phase hours are those of the weeks they could train in.
- **The evaluator and the audit read those weeks apart.** A week the dates fall in is not judged
  and is not one of the weeks another is read against, except that a kind counts in a week unless
  that kind was the one absent. Race week is read against the last week the athlete could train
  in on every day. Without this the same plan was judged as a drop and a jump back, and a plan
  that did what the athlete said was flagged for it (a test shows both).
- **A session on a day they cannot is a failure in the audit**, whatever the coach says about it.
  The coach is told the dates and that none of it is moved; how it eases back in is the coach's
  to say in its adjustments.
- **Evidence.** The acceptance harness has the pool closed for a fortnight, three days of one
  kind in a week, a trip with no training, two stretches in one season, the athlete's own words
  read, kept and read back, and three athletes it was not tuned on taking a fortnight off in the
  middle of the build; a plan that trains in the closed weeks or makes the swimming up after is
  refused. Removing the reduction, the climb back or the reading of those weeks fails it. On the
  owner's record, "the pool is closed for two weeks from 7 December and I am away skiing 4 to 10
  January so no training at all" was read correctly for $0.02, and the plan ($1.06) has no swim
  on 7 to 20 December and says "January 4-10 is completely off ... nothing is banked"; the audit
  had no failure.
- **What is not done.** The coach writes four weeks at a time, so a trip beyond them is seen by
  the skeleton and not yet by the weeks the coach writes. A stored roadmap does not yet take a
  newly told absence in: the skeleton is built again at plan time, and the review resumes the
  roadmap's own. How hard to return after a stop is the review's resume rules, which are
  defaults with no calibration.
## Two checks that no longer depend on what the coach says (2026-11-24)

- **A reason eases a deviation and no further.** A week that left the skeleton was reported as
  information whenever the plan listed a reason, however far it had left it. A deviation beyond
  the failing margin now stays a failure with the reason shown beside it, so how far a plan may
  leave the skeleton does not depend on what the plan says of itself. What the athlete tells the
  coach in dates and limits is in the skeleton already, so it needs no reason. The prompts say so.
- **The time the athlete said they have is held in clock minutes.** The skeleton was held to it as
  effort at the cost per minute of the athlete's usual mix, so a week with more swimming and
  mobility than usual ran over: with a stated 6 hours the owner's skeleton reached 400 minutes. It
  is now held to the cap on the clock as well (a test with two different mixes fails without it),
  and the audit fails a week over what they said by more than a tenth (and at least half an hour,
  which is as far as the skeleton itself can pass a small cap) and warns above it. An assumed time
  is not held against the plan.
## The accepted roadmap, a thin slice (2026-11-24)

The owner approved the direction the second-model review recommended: the coach proposes what each
stretch of the plan is for and where the athlete's typical week should be at its end, and code
works the weeks out, so that there is one version of the plan. This slice builds the mechanism
with hand-written candidates, before any model is paid to write one.

- **A candidate** (`roadmap-candidate.ts`) is a list of phases from the start to the last event:
  a role (build, deload, taper, recovery, return), dates, an objective in the coach's words, the
  typical week by modality at the phase end, an optional long ride, and where its numbers come
  from (stated, measured, derived, assumed or unknown). Code never reads the objective, so it
  cannot argue a phase past a check. A candidate that leaves a gap, ends before the last event
  or does not say what its numbers rest on is refused with why.
- **Code reconciles it** into weeks and keeps what it changed: a week steps from where the athlete
  is towards the targets, no faster than the ramps the evaluator allows (read on the part of the
  week that is not held, since a booked class is someone else's to set), never over the time they
  have in clock minutes, never under what is held, and an easier week is never heavier than the
  week before it. Each change is recorded as proposed, used and why, so the proposal is never
  silently rewritten. The phases are derived from the weeks, not copied.
- **It is accepted** (`accepted-roadmap.ts`) only if the weeks pass the evaluator and the audit's
  macro and meso checks; any failure refuses it whole, and warnings are kept with the revision.
  When it is refused, the skeleton code builds is the roadmap, with the reasons kept. A season
  with no taper, or an event week not lighter than the week before it, is the athlete's call: it
  is accepted and warned of (`audit/no_taper`, `audit/race_week_not_reduced`, and
  `taper/shallow_taper` where the evidence applies), never quietly rewritten.
- **A change is a new revision.** Revisions are never changed: each names its parent and its
  cause, and the roadmap is the list. Dates the athlete cannot train arrive as a patch against
  the head: committed once however often it is sent, refused if made against an older revision
  or if its weeks fail a check, and the drift from the first revision is counted by code, per
  modality, so a series of small changes cannot add up unseen.
- **What it shows.** The tests: a hand-written candidate whose easier weeks fall where it
  put them (not where the planner's own rule does) is accepted inside the athlete's time, longest
  ride and held minutes; a tighter time and a shorter ride hold whatever is proposed; a proposal
  that asks for four times the volume is brought to what the ramps allow; each refusal; what the
  candidate says of itself changes nothing; the fall back to the skeleton; a patch as revision two
  with revision one untouched; a patch told twice is one revision and one against an old revision
  is refused; and a candidate for an athlete it was not written for. Removing the fail gate, the
  stale or duplicate check, the time cap, the easier-week rule or the ramp fails them.
- **A real model wrote two candidates** on the owner's record (`coach:roadmap`, $0.82 and $0.87;
  the prompt names no sport or event and says what is measured, stated and assumed). The first was
  refused with three failures that were defects in how code reconciled a proposal, not in the
  coaching: the week after a light first week climbed 31% because held minutes (a class, the runs
  another coach sets) lifted the athlete's weeks above what the ramp allowed, and a two-week taper
  written as one phase left the event week no lighter than the week before. Held minutes are now
  folded into the athlete's typical week with the rest giving way, and a phase's weeks step the way
  to its targets, down as well as up. The same reply was then accepted, with six warnings, four of
  them shallow deloads: the prompt had not said how deep the checks want an easier phase, so it now
  says, in the numbers the checks use. The second candidate was accepted with four warnings.
- **The two differ, and the skeleton does not.** Peak riding was 280 minutes a week with a
  195-minute long ride in the first and 215 and 150 in the second; the skeleton has 210 and 145,
  against an event estimated at 814 minutes and a longest recorded ride of 271. A roadmap is
  therefore chosen once and then patched, not written again each time, and which of several
  candidates to keep is not decided.
- **What it does not show.** That the reconciled weeks are better coaching than the skeleton's
  (not measured; the ride is still held back by the ramps, and when they bind the biggest modality
  gives way, not the one the athlete is training for); that the objectives are accurate (the first
  candidate's quoted minutes the application had since changed, so the prompt now says to state
  none, which has not been run again); and that a plan written inside it is better. It is not
  wired into `coach:plan`, the review or the in-app flow.
- **Sessions are written inside it** (`coach:plan --roadmap`). The weeks are the accepted revision's,
  the coach is given each phase's reason in the words the roadmap was written in (and no minutes),
  and the existing plan checks run unchanged. A roadmap that is not accepted leaves the skeleton and
  says why. A third roadmap, asked for with the prompt that says to state no minutes, was accepted
  with four warnings ($1.02); its phase objectives quote none. The sessions for the first four weeks
  ($1.05) had no audit failure and no deviation from the accepted weeks, no riding in December as the
  roadmap decided (the skeleton had some), and phase text that follows the roadmap's reasons.
  Still not measured: whether this plan is better than the skeleton-only plan, which also had no failures.
- **What the athlete tells the coach reaches the roadmap as its next revision** (`patchRoadmap`).
  The time they have, the longest ride they can fit in, what is held, and the dates they cannot
  train change the weeks, not the proposal: the coach's phases are worked out again against the
  new facts, so the same words always give the same weeks. A change is named by the revision it
  was made against and the facts, so sent twice it is one revision; it is refused if made against
  an older revision, if its weeks fail a check (with why), or when nothing the plan is worked
  out from changed. An event added, moved or removed, or the plan starting on another day, is a
  change of what the plan is for: it is not patched, it says what changed and asks for a new
  proposal, which (`reviseRoadmap`, `coach:roadmap --revise`) passes the same gate as the first
  and is the next revision, and a refused proposal leaves the roadmap as it was. Drift from the
  first revision is counted by date, so a plan that gains or loses weeks is still counted.
  `coach:tell` says what the words do to the kept roadmap and keeps the revision with `--apply`;
  `coach:plan --roadmap` works the kept roadmap out again for anything told since, and falls back
  to the skeleton, saying why, when it cannot.
- **What to protect is the coach's call.** When the athlete's time is shorter than the plan, minutes
  were taken from the biggest modality, so a stated 6 hours cut the riding by 425 minutes over a
  season built for a 300 km ride. Code now takes them from everything above what is held in
  proportion, and a phase may name what it protects (`protect`, validated against the modalities,
  never read for its reasons): those give way only when the others have nothing left. The model
  protected the station work in the HYROX phases and the riding in the cycling phases, and the
  same 6 hours then cost 55 minutes of riding, with the cuts in strength (145) and swimming (175).
  Tests: a protected modality keeps at least what it kept unprotected, the week stays within the
  time, a floor is never broken, and breaking any of them fails.
- **Time passes** (`rebaseRoadmap`, reached by a change that starts the plan on a later day). The coach's
  phases stay as proposed, those that are over are dropped and the one under way continues from the
  next week; the weeks ahead are worked out from where the athlete is now, the last week they
  lived, so a plan that was followed gives the same weeks back (within 15 minutes a modality, at
  nine points of the season) and one that was lived light climbs back from there and never above
  what it was going to ask. Events that are over are dropped; one that came or went in the weeks
  ahead is not carried, it needs a new proposal. The first week of a carried-on plan is read
  against the larger of the last two weeks lived, not the typical week, which made every plan
  begun after a lighter stretch fail as a jump; and a rise of half an hour or less is no longer a
  jump in the audit's first-week check, as it already was not in the week-to-week ramp. The
  tests include an athlete the plan was not written for, six weeks in, lived as planned and lived
  light; removing the start from where they are, the cut of the phase under way, the dropping of
  past events or the check of events ahead each fails one.
- **A blind comparison of the two seasons** (`season-judge.ts`, `coach:judge`). A model reads the
  athlete's facts and each season as the same plain table of weeks, with nothing that says where
  either came from and no reasons from either, and it is asked in both orders, since a judge that
  prefers whichever it reads first says nothing about the plans. On the owner's record the kept
  roadmap's season beat the skeleton's in both orders, twice ($0.62 each), with high confidence and
  the two orders picking the same plan on every criterion they both named. It was better at the
  taper for the B event, recovery after each race, the riding built for the 300 km (a 170-minute
  longest ride against 145) and how it is progressed from the little riding the athlete has done,
  at keeping the class and the externally set runs, and at leaving room in the week; the skeleton
  was better at preparing for the April solo race (the roadmap takes the station work out of its
  last weeks) and at keeping strength and swimming through the cycling block. Both were named as
  falling far short of an event estimated at 814 minutes with a 170-minute and a 145-minute longest
  ride. It is one candidate judged by one model reading tables only: it says nothing about the
  sessions, and another candidate may be worse.
- **What the judge found in the skeleton, which the planner's own checks had not.** The first
  comparison named the held runs and the class: the skeleton let them fall below their fixed
  minutes in the weeks climbing back after a race, because the steps that hold a week to the
  ramps trimmed the biggest modality, and the class was sometimes the biggest. The runs another
  coach programs were also treated as easing with the week, against the brief's statement that they
  are held. Both are fixed: those runs are held like a booked class, and a final step puts what is
  held back in every week with the rest of the week giving way, never making the week bigger. A
  test through a recovery and a return fails without it. The second comparison, with both seasons
  holding them, was the same verdict.
- **How the athlete is recovering eases the first week of a carried-on plan.** A rebase read the
  readiness load factor nowhere: the weeks ahead were worked out from the last week lived, however
  worn the athlete was. The first week's flexible minutes (not the class, not the runs another coach
  sets) are now brought towards what is held by that factor, to a floor at 30 percent of the
  flexible minutes, inside the reconciliation, after the ramp step, so every later week climbs back
  from the eased one as far as the ramps allow and none is a jump from it; none is ever heavier than
  it would have been, and the held minutes stay. A week with a race in it is not eased, and a change
  that is not a later start eases nothing, since the roadmap's own first week was written with how
  the athlete was. The factor is part of the change's name, so the same change with a different
  recovery is a different change and the same one sent twice is still committed once. The eased
  minutes are kept on the revision with the reason "readiness". The 30 percent floor and the
  straight-line easing are defaults, uncalibrated. Removing the easing, ignoring what is held, the
  floor, or easing every week rather than the first each fails the test.- **What the season reaches is told against what the coach asked** (`season-account.ts`, printed by
  `coach:roadmap` and `coach:tell`). The roadmap's own assumptions and tradeoffs are the coach's words
  about its proposal, and code works the proposal into weeks; on the owner's record the coach wrote
  of a 265-minute peak in riding with a 235-minute longest ride, and the weeks the athlete would
  follow reach 240 and 170. The account is counted from the revision, never from what the coach said:
  where each modality's busiest week and the longest ride fall short of the highest the coach asked
  for by 10 minutes or more, what cut it (the largest cut to the week meant to be the peak), and the
  event's estimated length with where that figure comes from (stated, the pace of the athlete's own
  long rides, or an assumed pace) against the plan's longest ride as a share, with no verdict on
  whether the athlete can do it. It also found a wrong label: a long ride held to its share of the
  week's riding was recorded as a ramp cut, and is now "riding share" and marked as the long ride's
  own. The 70 percent share a long ride may be of a week's riding is still a written default.
  Tests vary the longest ride that fits and the time in a week, and fail if the long ride is not
  marked, the label reverts, the smallest cut or the lowest week is read as the cause, the basis is
  dropped or the share is left out.- **How much of a week's riding a long ride may be comes from the athlete's rides, not a written 70
  percent** (`longRideShareFromExport`). The account above showed the plan's longest ride was held to
  170 minutes by a fixed rule that a long ride is at most 70 percent of its week's riding, while the
  owner's own record has single long rides at 100 percent of their weeks several times (271 in a
  271-minute week, 382 in a 512-minute week). The share is now the middle of the longest ride's
  share of the week, over every recorded week with a ride of two hours or more, when there are at
  least three such weeks; it only raises the allowance above the 70 percent default, never lowers
  it, and says whether it was measured or assumed. It travels on the skeleton and the roadmap's
  facts (so the same change with another share is another change, committed as the next revision),
  the roadmap prompt is told it, and the weeks the athlete cannot ride keep it. A second finding on
  the way: putting what is held back into a week after an absence could leave a long ride longer
  than the riding left in that week; it is now cut to what the week allows. On the owner's record
  the roadmap's longest ride goes from 170 to 235 (what the coach asked), the code's changes of the
  proposal from 30 to 7 numbers, and the code-built season's longest ride from 145 to 210; the
  riding peak is still 240 against 265 asked, held by how fast a week can build. The 15 percent
  step a week can climb and the 70 percent default are still written; the three-week minimum
  and taking the middle are defaults. Ten mutations (the share lowering the allowance, two weeks
  being enough, the maximum instead of the middle, the reconciliation, the skeleton, the resume
  step, the held-floor cut, the facts, the patch and the brief each ignoring it) fail a test.- **A fifth real roadmap, with the share in the brief, and the blind judge on it** ($0.98 and $0.72).
  Told the share, the coach wrote a season whose longest ride is 275 minutes (the earlier
  roadmaps' 170 and 235) and whose riding peaks at 280 a week inside the 535-minute ceiling, with
  11 of its numbers changed by code (30 before); it was accepted with the same four warnings. Read
  blind in both orders against the code-built season, the roadmap's won again, the two orders
  agreeing on every criterion, with medium confidence: better for the 300 km ride, cycling
  progression from the little riding the athlete has done, recovery, weekly time and room; the code's
  season was better for arriving rested for the April singles race and for keeping strength and
  swimming through the build. The worst problem the judge named in the roadmap's season is the
  consequence of the share: the peak week's riding is one long ride (275 of 280 minutes), so a
  shift change could remove most of that week's riding. That is how the athlete's own long weeks
  have been, and nothing here says whether it suits a build for a 13-hour ride; it is for the
  owner to say (a limit on riding days or a minimum of rides a week is not something the coach can
  be told yet). The longest ride is 34 percent of the estimated 814 minutes, and the judge again
  called both seasons short of that event.- **The coach states what each event asks, as a minimum and a recommendation** (`EventDose`,
  `readDoses`, the account). The owner asked to be told the minimum and recommended doses for the
  300 km ride rather than asked how many days he can ride. Code holds none: the coach gives, for each
  event of priority A or B and the modality it is done in, a least and a recommended level of the
  longest session, the busiest week and the sessions in it, with a basis and its reason in plain
  words. A dose is advice: it never refuses a proposal, the weeks are not worked out from it (a
  test fails if they are), and one that cannot be read (a past or unknown event, a bad modality or
  basis, a figure out of range, a minimum above the recommendation, no reason) is left out with the
  fact on the revision's warnings and is not repaired. The account counts, from the weeks before
  each event, what the plan reaches against the two levels (below the least, at the least, at what
  is recommended), leaves what the plan does not set (sessions in a week, session lengths other
  than rides) to the athlete, and adds the minutes a week the dose comes to with what is fixed in
  the rest of the week, against the time the plan allows and whether the athlete said it. On the
  owner's record the sixth real roadmap ($0.96) had the coach say, for the 300 km ride, a least of a
  360-minute ride and 480 minutes of riding in the busiest week, and a recommendation of 540 and 720,
  from the athlete's own 814-minute estimate and 271-minute longest ride; the season it wrote reaches
  210 and 210, below its own least, and a week with the least comes to 613 minutes against the 535 the
  plan allows (assumed from his best weeks; his best four weeks in a row are 428). The doses are
  the model's reading, labelled derived: nothing here has validated them as a coach would, and the
  sessions a week cannot yet be told to the coach (no way yet to say how many days a week can be
  ridden). Ten mutations (the doses never read, one repaired, a past event kept, a minimum above its
  recommendation allowed, the weeks after the event counted, the least ignored, sessions treated as
  set, doses lost in a rebase, doses of past events reported, doses not read from the reply) and
  three of the time line fail a test.- **The athlete picks the level to be built towards, and the coach is held to its own doses.**
  A new tell, `build-to` (the least, what is recommended, or none, for an event by its date;
  `coach:tell --build-to=<date>:<level>` or in words), is kept on the event in the record, passed to
  the roadmap prompt, and treated like a change of the event itself: a season proposed before it is
  not carried over, the change says what the new level is, and each level is its own named change.
  When the coach proposes again it is shown the doses it gave before and told to keep them unless
  the athlete's record or words changed and to say why, so that a proposal cannot meet a chosen level
  by lowering it. The account reports how many of the figures the plan sets reach the chosen level,
  which fall short and by how much, and when the time the level needs with what is fixed in the week
  exceeds the time there is. The owner chose the least for the 300 km ride and about 10 hours a week;
  that was told to the coach as 10.25 hours (615 minutes), the least needing 613. The seventh real
  roadmap ($0.96) asked for 420 minutes of riding and a 360-minute ride in the busiest week and
  said so in its tradeoffs (480 minutes of riding, the class and the runs would leave 2 of 615 minutes
  for everything else); the weeks code worked out reach 260 and 260 (ramps and the share of the week's
  riding cut 36 of its numbers), so the least is reached on none of its two figures. What stops it
  is not the athlete's time: the coach builds riding from about 45 minutes a week up to April for
  the singles race and rides at the steps a week allows afterwards. Choosing between the April
  race and the ride for the winter's riding is the owner's call and is put to him. Eleven mutations
  (the level not read, not cleared, any level or an unknown event accepted, the interpreter taking
  any level, a level change not a change or not in the change's name, the brief leaving out the
  level or the earlier doses, the account leaving out the level or counting every figure as
  reached) fail a test.- **The coach is given the athlete's last year by modality and their best weeks, because twelve
  weeks made a rider of him who was only resting** (`longHistory`, `roadmap.history`). The owner
  said the winter riding the coach offered (43 to 73 minutes a week through January, in three
  successive roadmaps) was far too low, and asked why instead of having it raised. Code had cut no
  winter riding week: the numbers were the coach's own targets. What it was shown was twelve weeks of
  riding (27, 89, six zeros, 41, then zeros); his record has weeks of 215 to 233 minutes in January
  and February 2026 and of 465 and 512 in July 2026 and 2025, which the coach never saw. The brief
  now carries, per modality, the last 52 complete weeks week by week, the best week and the best
  four weeks in a row over the whole record, and the number of weeks with any (all measured), and the
  prompt says a recent gap is not the same as never having done it. With that the only change
  between the eighth and ninth real roadmaps (the coach's note about winter riding was in both,
  $0.96 each), the coach's winter riding went from 50 to 65 minutes in December and January to 55 to
  90, 100 to 145 in February and March and 155 to 220 in March and April; the longest ride reaches
  360 minutes (the least), the busiest riding week 380 against a least of 480, and code lowered
  riding in four weeks by at most 10 minutes. The coach's own reading, in its assumptions, is that
  the record is reason to rebuild a base and not evidence that peak riding is sustainable now. One
  run, so this says what the longer record changed and not that the new numbers are right. The 15
  percent a week that riding may climb (the same as strength and swimming; running is stricter) is a
  written default, not fitted to him, and in this run it cost four weeks at most 10 minutes. Six
  mutations (the best week taken from the series only, the whole record as the series, newest first,
  zero instead of nothing for a modality never done, the brief leaving it out, an incomplete week
  counted) fail a test.- **A weekly time nobody gave is no longer a ceiling.** The owner asked why he had a hard cap of 615
  minutes a week all year, and said capacity should rise with the training. There were two
  causes, and both were mine. His record had no time limit at all; the 615 was written when I turned
  his choice of a level to be built towards (the least for the 300 km ride, which needs about 10
  hours) into "at most 10.25 hours a week, as you said", which he had not said. Before that the
  roadmap was held to 535, which was his best four weeks in a row (428) times a written 1.25. Now the
  roadmap's facts carry a weekly limit only when the athlete gave one; their best four weeks in a row
  go to the coach as what they have sustained so far, not a ceiling, and the prompt says so and asks
  the coach to say how much time a week it planned for and why. The judge's brief and the account
  follow (the account says "you have not set a weekly limit" and no longer compares against an
  assumed one). A new tell, `clear-weekly-hours` (`coach:tell --clear-weekly-hours`, or in words),
  takes a limit away; the one I had written was removed from his record. On the tenth real roadmap
  ($0.95) the coach said it planned about 6 to 7 hours in the opening weeks, about 10 at the April
  peak and about 12 in the June peak week, and called those proposed availability and not a load he
  has sustained; the weeks reach 700 minutes in the week of 21 June (before, 610), riding 460 against
  a least of 480 (before, 380), and code cut four numbers, all by the climb steps. Six of the 32
  weeks are over the old 535. This does not show that 700 minutes a week is sustainable: his best four
  weeks in a row are 428 in total, and what now holds a season back is the steps a week can climb,
  which are written numbers. The code-built season (the fallback when a proposal is refused, and the
  other season the blind judge reads) still has its ceiling of 1.25 times his best weeks, and the
  weekly review's flow still reads the time it was built with. Eight mutations (a derived time
  becoming a limit again, a default cap in the reconciliation, the brief or the judge being told a
  limit that was not given, clearing leaving the limit or allowed with none, the interpreter
  dropping it, the account inventing one) fail a test.- **How the athlete tapers for an event is held to the evidence, and what is not evidence is said
  to be a guess.** The owner asked whether the written numbers (a 15 percent weekly climb, deload,
  taper and recovery shares, four building weeks, the watch cut-offs) were grounded in anything.
  They were not: the code's own comment says "heuristic, no calibration data: common practice".
  Outside evidence, from search summaries and not the full papers: the 10 percent rule did not
  reduce injuries in a randomised trial of 532 novice runners, and a cohort of 874 novice runners
  found more injuries after rises of over 30 percent, borderline; a 2025 review found fewest
  injuries between 0.8 and 1.3 times the recent average load, while critics say that ratio is
  statistically unsound; deloads have expert agreement and no trial or percentage; sleep of 7 or
  more hours is a consensus recommendation for adults; HRV-guided training shows a small, not
  significant, benefit. Only tapering has a quantified answer: a meta-analysis (Bosquet et al. 2007,
  mostly endurance sport) found the best taper is about two weeks with training volume cut 41 to 60
  percent across them, intensity and frequency kept. `taper.ts` holds that, with its source. The
  roadmap's judge now warns when the two weeks up to an event of priority A are cut by less than 41
  percent against the larger of the two weeks before them; for an event of priority B nothing in the
  evidence says how much to cut, so the coach judges and says why. The roadmap prompt says what the
  evidence is and that it is endurance evidence, so applying it to HYROX is an assumption the coach
  states; it no longer carries the written "taper at most 80 percent" (which, in the roadmap flow,
  was only ever in the prompt: the audit's own check of it never fires for a plan with a race
  week). Removing it also removed the coach's only hint of a refusal rule (the phase holding an
  event must average fewer hours than the build before it), so the first proposal after the change
  was refused for it; the prompt now states that rule. On the owner's record the coach's season
  (the twelfth real roadmap, $0.90) tapers April by 41.5 percent and July by 48 percent over two
  weeks, and says the HYROX application is an assumption. The hand-written test candidate's April
  taper, two phases cut 38 percent, is warned about. The code-built season is not judged by this
  check (its taper depends on how it climbs, and the shares it uses for the last event cut the last
  two weeks by 42.5 percent), and its other taper shares, the deload and recovery shares, the
  climb rates and four building weeks remain written defaults with no source. Seven of eight
  mutations (the threshold direction is an equivalent mutant at the exact boundary) fail a test.
- **Sleep, heart-rate variability and resting heart rate no longer move a plan.** The owner said he
  can read his own recovery and his watch and asked whether they only add noise. The project's own
  design constraints already dropped them from the engine (DC-P4, and "the engine must not depend
  on these"); the coach code had built on them anyway. His record shows why: the readiness verdict
  that cut his first week to 70 percent came from a resting heart rate 1.1 bpm above his average
  (1.6 of his own variations, on a resting rate of 42) and last week's training, with his HRV down
  1 percent and sleep at 7.9 hours. The watch verdict (`state`, `loadFactor`) no longer eases the
  code-built season's first week, a roadmap carried on after time has passed, or the plan coach's
  brief, and the roadmap prompt and the plan prompts no longer give sleep, HRV or resting heart
  rate as a reason to change a week; the roadmap coach is told they may be in the payload as
  information only and that what the athlete tells it and what he did (minutes trained, how
  sessions felt) move the plan. The readings are still computed and printed. A test gives one
  athlete a week of the worst watch readings against the same athlete's normal ones, for two sets
  of events, and finds the same plan, facts and change name. The older weekly review flow still
  eases from the watch and fails a review that does not (`reviewLoadFactor`, `isSlipping`,
  `review_does_not_ease`, its prompt); it is not used against his record and is next to change.
  Two mutations (the verdict easing the season again, the verdict in a change's name) fail a test.- **Watch health removed (2026-11-25).** The owner asked for sleep, HRV, resting heart rate and
  stress not to be ingested at all and approved deleting what was stored. Migration 0173 drops
  `garmin_daily_health` and `garmin_sync_state.last_health_day`; the sync, backfill and cron
  route pull activities only, and the client cannot ask for more. The coach side lost everything
  that read them: `readiness.ts`, the roadmap brief's watch tier, the `readiness_stale` question,
  the weekly review's watch signals and automatic easing (`reviewLoadFactor`, `isSlipping`,
  `review_does_not_ease`, `review_hard_while_slipping`) and the replay's readiness input, now
  `easeTo`, the share the athlete asks a week to be eased to. A review reads only the athlete's
  own session ratings (`rpe_up`) and what was done and missed; easing a week is the athlete's
  say. This supersedes the previous bullet's remark that the older review still eased from the
  watch. Tests: a client with no way to ask for health, a sync that throws if it asks for
  anything but activities, a summary and a review given stored readings that come out the same
  as without them, and an export that holds no such section. Mutations (the client asking again,
  the summary or the review reading them, the plan's start moving with them) fail a test.
- **How fast a week may rise (2026-11-25).** `rise.ts` is the one place the numbers live. A
  roadmap's weeks are now held only to what a source supports: a week no more than 30% on the
  larger of the two weeks before it (Nielsen et al. 2014, 874 novice runners: more than 30%
  went with more distance-related injuries than under 10%, hazard ratio 1.59, 95% CI 0.96 to
  2.66, p = .07, exploratory, running only; 10% to 30% was no worse than under 10%) and no more
  than 1.3 times the mean of the last four weeks with itself in them (a pooled 22 cohorts, BMC
  Sports Sci Med Rehabil 2025, and Gabbett 2016: team sports, wide uncertainty, contested). The
  old 15% a modality, 10% for running and 15% for the whole week had no source and were the thing
  cutting his season; they remain as warnings, and the evaluator, the audit, the taper, deload,
  recovery and build-length findings now each say the figure is "a convention with no source".
  The coach is told this and proposes how fast to build below the bounds from his record, the
  doses and the modality. The roadmap is judged with the same bound (`riseFail`), so what code
  allows is not then refused. What the code-built fallback season holds a week to is unchanged,
  and is the conventional policy. I tried to measure his own sustained rise and could not: over
  109 weeks his totals include breaks to zero and rebounds, and only nine rises were followed by
  two weeks at the same level (median 1.23, largest 3.56), which is too erratic to read a rate
  from, so none is claimed. Real runs ($0.74 and $0.85): the first, held to the 30% step alone,
  rose his riding 29%, 29% and 20% in three weeks running (240, 310, 400, 480 minutes); adding the four-week
  bound gave 275, 345, 410, 480 and a busiest week of 780 minutes in all against 700 before,
  riding at the 480 minutes he chose to build towards, a longest ride of 360, tapers of 42% and
  45% (above the 41% the evidence gives). Tests: a week is held to the policy it is given and
  to the convention when given none, the four-week bound is read with the week in it, a 27% rise
  in running fails by default and warns under the roadmap's bound while 45% fails under both, a
  swimmer who runs (not written for) is held to the same bounds, and the labels are pinned.
  Seven mutations (the policy ignored, the roadmap not passing it, the judge not using it, the
  bound moved, the audit or the evaluator keeping their fixed fail, the four-week bound removed
  or mis-written) each fail a test. Still written with no source: the code-built fallback's
  growth, peak and ride numbers and its 1.25, the plan coach's own 15% / 10% / 2.5% to 5% / 20%
  figures, and the 85%, 75% and 80% shares and the 3 to 4 week block, which now warn as
  conventions.
- **Carrying the roadmap forward from what was done (2026-11-25).** `coach:week` (`scripts/coach-week.ts`)
  says what the athlete did against the weeks the kept roadmap had for them (`lived-vs-roadmap.ts`, measured
  from the record, the app and the watch together, with no reading of why), carries the roadmap to the next
  week with the rebase that already existed and, with `--keep`, keeps the result as the next revision;
  `--asof` reads the export as it stood on a day, so weeks that have since gone by can be walked one at a
  time. A real-data backtest: a roadmap built from the export as it stood on 25 October ($0.73), then carried
  through the four weeks he trained after it (14%, 143%, 61% and 142% of what was planned: an ill week, then
  swings), kept as four rebases. It found a defect: when the runs another coach sets are held above what he
  ran the week before (he ran 25 of the 45 held), the plan's forced 45 read as an 80% rise, failed the
  judge and the roadmap stayed on its old revision, which would have sent the plan back to the skeleton. A
  held minimum is now where a rise is read from at the least (`held` on the evaluator and the judge), so only
  a rise the plan chose is judged. Tests: the evaluator with and without the held level, a rise beyond it
  still found, a modality not held still read as before, and a rebase over skipped runs that now commits;
  four mutations (the floor removed, doubled, not passed by the judge or the contract) each fail a test.
  What the walk shows and nothing yet acts on: he did no riding in any of the four weeks the roadmap asked
  for some (25 to 60 minutes) and overshot strength and swimming; the coach is not shown this and is not
  asked, so the weeks ahead keep asking for the riding. The baseline warning now says its 70% is a
  convention.
- **The coach's weekly note (2026-11-25).** With `coach:week --send` the coach is shown what he did against
  the roadmap (`lived`), the weeks the application has now worked out (`ahead`, with what the same week
  held before), the season (events, what each coming phase is for, what it said each event asks), what is
  held and the dates he cannot train (`weekly-note.ts`), and writes him a note: what happened, what it
  would like to know, and a suggestion that is not applied. It is told the record says what happened and
  never why, that recovery is his to say, to ask about a pattern that needs explaining and say what it
  would do with each answer, and to give no number that is not in the payload. It does not change the
  plan; a change to the season still goes through the roadmap's gate. Real run on the four-week backtest
  ($0.24): it reported 484 against 340 planned, lifting 197 against 55 and swimming 117 against 40, HYROX 20
  of 65 and no riding of 60, asked what led to it and said it would not lower December on one week, and
  suggested trading some lifting or pool time for station practice towards the 90-minute HYROX week it had
  said Doubles asks for; the figures check against the record and the plan. Not tested: that his answer
  to such a question moves the weeks (the `tell` path exists but was not exercised for this question), and
  the note is one model reading, not judged against another.
- **A told stop is followed, not refused months later (2026-11-25).** Telling the coach on the backtest
  that he would not ride until the new year (`coach:tell --asof`, $0.02) was understood correctly
  (cannot ride 22 November to 31 December, with a note of why) but the roadmap refused to follow it: the
  weeks after a stop are worked out again by the code-built season's own climb back, and that left a
  riding week in April 32% above the weeks before it, past the 30% bound. A roadmap's weeks after a stop
  are now held to the same bound week by week, from his own weeks and then from the plan's, as they are
  when first worked out (`withStops`, one place for every roadmap flow); the codes for the code-built
  season are unchanged. A held-out athlete showed a second cause: the phase average (a convention at 30%)
  refused weeks that were each within the bound, since weekly rises each under 30% can average more across
  a phase, so under the cited weekly bound a phase average only warns. After the fix the roadmap carries
  on (r4 to r5): the busiest week 825 to 620 minutes, since riding restarts from nothing in January and
  the bounds apply. Tests: 126 stops (three modalities, fourteen starts, three lengths) on his kind of
  athlete, some of which gave a week past the bound without the hold and none with it; the same on an
  athlete it was not written for; a rebase over stops; a told stop in a kept roadmap. Mutations (the hold
  removed, the steps read from the wrong weeks, the phase average failing again, the helper not passing
  the bound) fail a test. Not covered: the four-week bound after a stop never binds in these cases, so
  removing it is not caught, and the absence-only patch of a roadmap is not exercised by a case that
  breaks the bound without the hold.
- **Answering the coach's suggestion (2026-11-25).** A revision used to ask the coach for a whole new
  season without telling it the one it wrote. `coach:roadmap --revise` now shows it the phases it
  proposed that are still to come, what he did against them, and why it is asked in the words it was
  given (`--because="..."` for what he said, `--suggestion` for what it suggested in its latest weekly
  note); it is told to keep a phase that has no reason to change exactly as it is, to say in its
  trade-offs what it changed and what it left alone, and not to move its doses. The words are kept on the
  revision (`because`), so what changed the season is not lost. What a revision changed is stated against
  the roadmap carried on to the same week, so that the week having gone by is not counted as the
  coach's change. Real run on the four-week backtest ($0.75): his words were "Yes. Trade some lifting
  and pool time for HYROX station work in the build, and keep a short easy ride in the lighter
  weeks"; the coach's phases answer them, nine of 33 weeks differ from the carried-on roadmap, the
  busiest week of every modality is the same, and the doses are identical to the revision before. Tests:
  the phases still ahead (dropped, clipped, kept), what the coach is shown with and without a change
  asked for and with no week gone by, the reason kept only when there is one, the account of what
  changed; seven mutations fail a test. A request against the evidence ("the biggest weeks right before
  the April race, a very long ride in race week and no taper", $0.72) was met with the part it could do
  (the biggest HYROX weeks in March and April, the longer ride before the taper) and both taper weeks
  kept, with its reasons in the trade-offs (a 44% cut, and the ride would add saddle time when the
  priority is running well). Decided by the owner (DC-K4: override and warn, hard blocks for safety):
  "warn but allow it if I insist". The code used to refuse any season with no taper (`no_taper`)
  and a race week not lighter than the one before, and the candidate check required the event's
  week to be in a taper phase; those findings are now warnings (`THE_ATHLETES_CALL`) and the
  phase role is not checked, so a refusal is left only for a plan that fails a rise bound, a stated
  time or a session limit. The coach's part is two steps: asked for less taper than the evidence
  supports, it keeps the taper, does what the evidence supports and says in its trade-offs that it
  will plan it their way if they confirm (it is shown what it said before, as
  `yourEarlierTradeoffs`); when they confirm or repeat, it does it as asked and says what it costs.
  Real runs on the four-week backtest: the request above ($0.97) kept both taper weeks and said so;
  "No, I still want it without a taper" ($0.70) was accepted as r6 with `no_taper`,
  `race_week_not_reduced` and a 7% rise where the evidence supports a 41 to 60% cut, and the coach
  stated the cost (six building weeks in a row, leg fatigue in the later runs); only the two April
  weeks differ from the revision before. The first of the two runs also lowered the December build
  and the January return from what he had lived the week before, which is more than he asked for;
  the model's words have not been read by a second reader. A stray colon in the reply format
  (`"phases"::[`) that shipped with the previous change is fixed and a test guards the prompt for it.
  A side effect of the change: a weekly limit so low that only a taper fails (120 minutes against
  a 5-hour history) is now accepted with warnings rather than refused; a limit under the held
  sessions still is.
- **A second reader for a revision, and what it found (2026-11-25).** `coach:roadmap --revise --read --send` has a different model
  from the one that wrote the revision (the routine deployment, not the plan one) read it: it is shown his words, what he did against
  the weeks that have gone, every week the revision changed (measured by code, before and after) and the coach's trade-offs, and says
  for each change whether his words, what he did or neither argue for it, and whether the coach's account matches the weeks. Code counts
  the unargued changes and the mismatches itself and calls a reading that lists nothing for changed weeks unread; the reading is shown
  with the revision and changes nothing. Tested: the weeks that differ, the brief (keys the prompt names, nothing shown empty), the
  reading as written and as refused, the count. Six real runs of the no-taper request and the in-line request on the four-week backtest
  ($0.04 to $0.09 a reading) found three things, and a change to how a revision is written followed from them:
  - **A revision cut riding by about half from December to March on one lived week** (the January return from 125 to 48 bike minutes,
    the February build from 185 to 100), for a request about April, and the checks accepted it. The reader named the changes as not argued
    for and resting on one lived week. The coach was asked again with what the reader found, four times; the second answer was never
    better in what it changed (4 weeks differing became 7, 7 became 11, 0 became 4, and once it changed nothing; the first two with the next fault still in the weeks),
    so that loop was not kept.
  - **A revision that changed nothing already differed from the roadmap carried on in 7 weeks** (HYROX 40 to 75 minutes in the week of
    2026-11-30). A revision worked the weeks out from the athlete's typical week and a rebase from the week he last lived; every
    "what this changed" line, and the reader, blamed the coach for the code's own difference. A revision made at a later start is now
    worked out as a rebase is (`carriedFacts`), and a test pins that an unchanged revision gives the weeks the rebase gives, and that the
    weeks start from the last lived week.
  - **Written as the phases it changes.** A revision asked for the whole season again to change a little of it. It is now written as the phases it changes
    (`overwritePhases`), standing in for whole phases, so every other phase is the same phase by construction and not by the model's
    copying, and the reply is shorter (about 10,000 tokens out against 12,000 to 17,000). No copying drift was seen in these runs; this
    makes the guarantee structural. A change that starts or ends inside a phase is refused with why, since cutting a phase short makes its
    weeks climb faster to the same target: the first version allowed it, and a real run showed weeks changed that the coach had not changed.
  - **The coach's account overstated what it did.** Asked to trade lifting and pool time for station work, it said it cut five minutes
    from each and added ten to stations; the weeks show a single five-minute swim cut. And a change to one phase's end target moves every
    week in that phase (a long ride 100, 125, 145, 150 to 105, 145, 170, 180 for a change said to be of one week), which its account did not
    say. Nothing yet makes the account exact; the reader names it.
  Not yet done: the reader is one model, run on one athlete's record, and nothing reads the reader; a reading does not stop a revision.
- **Modality-aware progress (2026-11-25).** The coach saw minutes by modality and nothing of how each lift or sport was moving. It now also sees, in `roadmap.progress` and the
  weekly note: for each main lift (`lift-progress.ts`) the weekly best estimated maximum from the logged main and back-off sets (the app's own `conservativeEstimate`, to ten reps:
  Reynolds 2006, PMID 16937972), the change between the earlier and later half of the weeks read against the lift's own week to week scatter and against what a one-rep-max test
  repeats to (median CV 4.2% over 32 studies: Grgic 2020, PMID 32681399), and the stored max beside the best estimate from sets logged near failure only (RPE 8.5 or more, a guess,
  labelled), since an estimate from a set stopped short is a floor and says nothing of how far the max is. The weight of a bodyweight lift is read as body plus added load, which the
  program's own prescription shows (the share prescribed times the working max, which is the stored max times its training-max percent, against what was logged); a lift whose
  weight cannot be matched is named and not shown. For running and riding (`effort-facts.ts`) it sees the watch's own training load by week and per minute, with how many sessions had
  one, in the tier that needs the Garmin and health consents. Each behaviour was mutated and every mutation fails a test, but for one date pattern whose removal changes nothing the tests can see.
  What was measured on his record first: the watch's load for a lifting session has rank correlation 0.04 with the kilos moved and 0.06 with the sets (0.34 with the session's own
  RPE times its minutes), against 0.80 with the minutes for a ride; no independent validation of the load was found and wrist heart rate in the water is 13 to 56 beats off a strap (Sensors 2022, PMID
  35808223), so the watch's effort is shown for running and riding only, never added across sports, and the sets are the strength measure. His RPE is logged on every main set
  but in five values; no set is an AMRAP, so the app's AMRAP-based max suggestion never fires for him; four of 27 Garmin strength sessions in 12 weeks are not in the app log, so Garmin
  exercise sets are not fetched. His bench: the stored max is 112% of the best near-failure estimate and the weekly estimate is flat within its scatter over 16 weeks; his weighted
  pull-up reads +60% in the older lift summary because only the added load was counted, which is fixed. Real runs: a weekly note ($0.27 to $0.57) and a revision about stalled lifts
  ($0.66) used the figures with their limits (within scatter is not no progress, the max is for him to change in the app, a harder set would tell), and the note's numbers were all in
  what it was given (`numbersNotGiven`, dates left out). An independent critique found six blocking faults in the first version; five are fixed: the watch figures went with the training
  tier and now need both consents; the training-max percent was ignored; a lift was matched to the max now held with no room for it to have moved, and one that did not match vanished (it is
  now named); the adjacent-step scatter read a step down as a fall (what a test repeats to is now the least a change must beat); and an estimate from a set stopped short was read as a gap
  to the max (only near-failure sets are). The sixth, below, is left for the owner. It also found the older lift summary contradicting the new block, fixed. Limits left: a deload week inside
  the window can pull the later half down, and sets of zero added load are dropped. Not done, in order of value: (1) done: the coach is now shown the program he runs (next bullet); (2) done: sets prescribed against sets logged for each main lift, and swim metres and moving pace (the bullet after next); not done: tonnage (on his record it only repeats the prescription) and HYROX progression (the watch logs one indoor-cardio activity and no valid measure was found);
  (3) decided and done: the fallback builder weighted a minute of each modality by the watch's load, unvalidated across sports and for lifting and swimming; it now plans by minutes
  (his peaks: strength 120, run 60, hyrox 55, swim 80, mobility 75, bike 185, total 545); (4) a single run longer than the longest in the last 30 days went
  with more injuries (HRR 1.5 to 2.3, observational, 5,205 runners: Frandsen 2025, PMID 40623829) where weekly ratios did not, so the run specialist's unsourced 10% and 15% limits
  should be replaced by it; (5) `--asof` replays read today's max and body mass; (6) done: migration 0174, applied to production on 2026-11-26 with the owner's approval, strips the body battery, respiration, sweat-loss and metabolic keys from `garmin_activities.summary` for rows stored before the
  allowlist (it matches key names, keeps `trainingStressScore`, and its rollback is a no-op because the values are gone); the sync is the Garmin Connect Personal API (ADR 0090), not the unofficial login that broke on 2026-03-17, so there is nothing to replace there.
- **The coach is shown the program he runs (2026-11-26).** `program-facts.ts` gives each active program: its family (what the app calls it, never what the athlete typed), the week the date falls in
  (counted from the Monday of its start, in the athlete's own time zone, as the app counts), what each week prescribes (type, sets, reps, share of the training max), the sessions completed against it
  per week (a session linked to Strava, deleted or unfinished is not counted; other training reaches the coach from the watch), and the Test week with, for each main lift, the load as the app shows it,
  the one-rep max that load for those reps implies (lowest equation) beside the stored max and the best near-failure estimate, and whether the app proposes a new max from a logged test set. The load is
  resolved by `resolveTargetLoadKg` from the prescriptions stored on the sessions, so an authored program's share of the one-rep max, the 2.5 kg snapping and a weighted bodyweight lift's added load are the
  app's own. On his record: 13 of 30 sessions in weeks 1 to 5 were logged against the program; the Test week now asks 5 reps at 122.5 kg on bench (implying 137.8 against 121.5 stored and 108.5 from his
  hard sets) and 45 kg added on weighted pull-ups (147.4 against 130 and 114.9), and no test set proposes a new max. An independent review of the first version found faults, all fixed: it took the
  training-max percent where an authored program takes the one-rep max, so the coach was told 121.5 kg and 130 kg where he is shown 122.5 kg and +45 kg; free text the athlete wrote (program name, notes)
  would have gone to the model without consent; a load that rounds to zero threw; a Strava-linked or unfinished session counted as logged; the day was UTC; a stored max was dropped for a lift with no recent
  sets; and a max-proposal was described as an automatic change. `lift-progress` made the same basis assumption in its frame detection and now reads the basis each set records. Real runs used the figures
  and wrote no weights: a weekly note $0.29 and a fresh roadmap $0.80. Since #879 a new Test week is one open-ended set ("1+") at 87.5% whose logged reps the max follows: the facts mark such a week and lift `openEnded`, show its reps with a plus, give no implied max for it (that depends on the reps he does), and give the fixed-increase step and the lower-body step. Limits: `--asof` replays read today's program, maxes and body mass; week shapes come from the program definition and the Test week's
  loads from the stored sessions.
- **Sets against the program, and swims (2026-11-26).** The coach saw "13 of 30 sessions" and a trend in a lift's best set, not which lift was missing, and swim minutes without metres or pace. `program.liftSets` now gives each main lift's
  sets prescribed (the main and back-off items stored on the planned sessions, optional extra sets left out) against the main and back-off sets logged in the sessions completed against them, by calendar week over the latest eight weeks that
  are over; a session linked to two planned sessions is counted once. On his record bench and weighted pull-up were done as prescribed in all five program weeks (17 of 17 sets each) and zercher squat in 6 of 14 (4/4, 0/4, 2/3, 0/3), the program
  then prescribing front squat in week 5, which he did (3/3); the coach asked him what happened to the squat in the weeks of 26 October and 9 November and read nothing into the blank. Tonnage is not given: his bench tonnage repeats the
  prescription (4 sets of 5 at 75% is 1,800 kg, 3 of 3 at 85% is 915 kg), so it follows the program and not him. `swim-facts.ts` gives swims by complete week from the watch: swims, open-water swims, metres, the time recorded, the time spent
  swimming, the share of the recorded time that was rest, pace per 100 m over the pool swims, and the pool lengths; and a recent against earlier pace within one pool length with the spread of one swim from another. Pace is from Garmin's
  `movingDuration` and not the recorded duration: on his 21 pool swims rest was 13% to 58% of the recorded time (0% to 2% in open water), so pace from the recorded time carried that rest and varied with how the session was built. I first read a slowdown
  from the recorded time (149 to 224 s per 100 m in November); on moving time his pool pace is flat all year (111 to 131 s per 100 m) and what changed was the rest in the sessions (13% to 45%). Open water has no pace (no walls; about 305 s per
  100 m against 120 in the pool), pace in a 25 m and a 50 m pool is not set against each other, and there is no fallback to the recorded time. Swim figures are the watch's distance and time, not heart-rate figures, and travel in the `garmin` tier
  with the Garmin consent alone. An independent review found faults, all fixed: a back-off counted as done but not prescribed; a session linked to two planned sessions counted twice; the eight-week window taken after empty weeks were dropped;
  the week window of swims and of the watch's effort read on the UTC day of the export and not the athlete's own; the comparison pool chosen from swims that had a pace, so a later 50 m swim without one left it on the old 25 m pool; a pace
  built from an empty list; a moving time a rounding above the recorded one giving a negative rest; the check on a note's numbers reading "3,600" as 3.6 and a comma in a JSON list as a decimal; and the outbound manifest not counting a brief's own
  Garmin facts. Real runs: a weekly note `$0.42` and a fresh roadmap `$0.85` used both, gave swim pace in the range with no earlier same-pool swim to compare, and wrote no weights. Found, not fixed, and for the owner: (1) the minutes by modality
  in the always-sent training tier (the roadmap's recent weeks and history, the weekly note's lived weeks) are fused from the watch and the app, so they reach the model without the Garmin consent; this was there before and has to be decided
  before the coach runs in the app, and (2) swims logged in the app itself are not read (his record holds none) and the fused minutes class an app-only swim as other.
- **Garmin kept by name (2026-11-25).** `parse.ts` kept every numeric field Garmin sent bar a denylist of names; it now keeps a list of effort fields and drops the rest, so a figure Garmin
  adds later is not kept until it has been decided to be effort. Body battery, stamina, respiration, recovery and resting heart rate, hydration and metabolic estimates are no longer
  kept for new activities, and the detail no longer asks for stamina or recovery heart rate.
- **Next, in order.** Several candidates judged against each other, to choose between them; and
  putting the roadmap in the weekly review (a rebase each week from what the athlete did).

## Not done

- **The modality mix still follows the athlete's history, not the goal.** An athlete
  who runs and does station work little gets a skeleton that keeps them small.
  The head coach can move minutes in the detailed weeks with a reason, but a
  goal-driven target mix (a short, voted macro step before the skeleton) is the
  next piece.
- **Effort is weighted per modality, not per session.** A hard session and an
  easy one of the same modality weigh the same in the plan; intensity is held
  down by the labels and the hard-minutes rule. Per-session effort is used for
  history only.
- **Session layout still varies between runs** (which day a session lands on, how
  hard it is labelled). Volume does not. The plan is stored once and patched, so
  this matters for the first plan only; best-of-three for it is not built.
- **An athlete already near the 8 h cap cannot build volume**, and the evaluator
  says so (flat volume, weak build) by design. Intensity would have to carry the
  progression, which the skeleton does not plan.
- **Two races less than four weeks apart** are not handled as separate tapers.
- **A ride plan is limited by how little the athlete rides now.** From a few minutes a
  week the steps the evaluator allows reach about 5.5 h of riding and a 3.7 h long ride
  by mid-June, against the 7.5 h the event asks for; the plan says so rather than
  hiding it. Riding is cut with everything else around a HYROX race: sparing it was tried
  and broke the recovery contract and squeezed the station work.
- **After a lost month the climb back is slow** (the acute:chronic limit counts the weeks
  that were lost), so a disturbance in winter leaves the long ride shorter at the event;
  `rideCapacity` on the resumed skeleton says by how much.
- **Some things told are only a note**: anything outside the closed vocabulary (a change to what a class
  holds, equipment they do not have, how hard they want to push) is remembered as a note and the coach
  adjusts with a reason, but nothing in the skeleton changes for it.
- **The review, the illness and symptom paths and the in-app weekly check-in do not yet
  pass the events** to the brief; `coach:plan` and `coach:tell` do.
- **The weekly review resumes the skeleton; the illness and symptom reviews do not yet**,
  and an athlete who is ahead of the plan is not moved up by it: the plan is the ceiling a
  review works to. A review that eases weeks changes the weekly hours of the phases that
  hold them, so a phase's hours describe its weeks less closely until the weeks come back
  to the plan.
- The constants are heuristic, as elsewhere in the coach: no calibration data,
  not tuned to the owner. The baseline is the last six weeks of the backfilled
  history; the best four weeks in a row over a year only cap and speed a rebuild.
- **The runs another coach sets are an estimate** (run days times the usual run,
  eased with the week) until the athlete shares what the other coach has programmed;
  the plan asks for it.

## References

DC-K4 (override and warn: a differing week is allowed with its reason on the
record); plan section 6.9 (a derived value has one canonical function: the
baseline the audit reads is the skeleton's, the load factor is readiness's).

## Amendment 2026-12-10

"An athlete who is ahead of the plan is not moved up by [the carry-forward]: the plan is the ceiling a review works to" stands for the application's own carry-forward, which still never raises a later week by itself. An athlete ahead of the plan is now moved up by proposal: the weekly note is told what they did above the plan for three building weeks running and may propose raising the weeks ahead, which the athlete applies (ADR 0103).

## Amendment 2026-12-18

Two states the carry-forward did not handle, found by an audit (GPT-6.3 Astra) and checked in code.

**Correction, 2026-12-20.** The 40% rule below classified repeated short workouts as weeks off and replaced their measured volume with a guessed restart. Only consecutive covered weeks with zero logged minutes in the planned sports now qualify. This is a gap in the record, not evidence of detraining. A nonzero week ends that run, including when another sport accounts for all the work. Ignore older restart estimates contradicted by the recorded weeks. The restart shares remain assumptions; a rise warns, never caps (ADR 0123).

**Weeks the athlete did not train.** "The weeks ahead start from the last week the athlete lived" is kept for a week that is light. For two or more weeks in a row that were each under 40% of the athlete's typical week before them it gave a plan of nothing: the rise bounds read a step from the last weeks and a week against the mean of the last four (`rise.ts`), so from weeks of nothing the first has no room and the second is a share of zero. Three weeks off set every week of the season to zero and four stopped the weeks being worked out ("A skeleton needs some recent training to start from"). `interruption.ts` reads such a stretch as the week they return from for the arithmetic of the bounds and for where the weeks ahead start: 60% of the typical week before it for two or three weeks off, 50% for four to seven, 40% for eight or more. What they did stays as it was in `facts.recent`, and the stretch is kept in `facts.returning` so that one longer than the weeks kept (twelve) is still read. The thresholds and shares are named defaults, heuristic, with no source; the coach is told them as assumed (`roadmap.interruption`, `weekly.interruption`) and may propose lower or higher inside the same bounds. A single light week is unchanged, which is what the decision above rests on, and what is told as a stop (`unavailable`) is read as it was. The earlier statement that this "goes the safe way" held for one light week and not for a stretch.

**After the last event.** `buildSkeleton` refused a start after the last event, so the weekly note, the chat and the layout threw, and a change to the events waited for a note that could not be written. `athleteSkeleton` now says `ended` and builds the week of the last event; the note stops with `season_over` and asks nothing; the gate that holds a change to the events until the week's note is written does not apply to a season with no event left (`seasonOver`, `noteWritable` in `note-start.ts`); and an event told then is worked out from the week the weeks ahead start, with the season drawn for it as for any change of events. A season with no event ahead is not given a made-up one. The retrospective of the last week is not written.
