# Coach programming practice

What current coaches and published plans do for a week and for the weeks to an event, for the sports the Coach plans (swim, ride, run, HYROX and strength). The Coach's weekly guidelines (`apps/web/src/lib/coach/plan-guidelines.ts`) and the demands of a week (`practice.ts`) are written from this page, and each figure in them is a named default, replaceable when a better source is found (DC-K4: warned of, never refused). Written 2026-12-16 from three research passes, and checked by reading the sources marked **read** below.

## How to read this page

- **read**: the page was opened and the figure read in it. **part**: only some of the page was read. **pass**: the figure is from a research pass and the page was not opened for it; check before relying on it.
- Practice is what named coaches write. A study is cited only as a check on it, and the evidence for polarised against pyramidal training, ramp rates and concurrent training is mixed (see the gaps below).

## Sessions of a sport in a week

| Source | What it says | |
|---|---|---|
| [IRONMAN, "IRONMAN 70.3 Training Plan: A Practical 16-Week Guide"](https://www.ironman.com/training/race-prep/ironman-703-training-plan-practical-16-week-guide), John Newsom, 4 Aug 2026 | Two swims, two rides and two runs a week is enough to finish a first 70.3; three of each is "the sweet spot" for most age-group athletes; four is for advanced athletes, with every fourth week easy and at least one full day off. About 80% of the time easy, about 20% hard. | part |
| [MyProCoach, "Ultimate Busy Triathlete Plan"](https://www.myprocoach.net/blog/no-time-to-train-for-triathlon-heres-the-ultimate-busy-triathlete-plan/), Phil Mosley, 26 Feb 2025 | The 2-2-2-2 pattern: two swims (technique), two rides, two runs, two short strength sessions. Two rides are the minimum: a midweek interval ride of 30 to 60 minutes and a long ride. Runs: one interval, tempo or hill session and one long easy run. Avoid back-to-back intense sessions. At least one full rest day a week; active recovery is listed apart. | read |
| [Coach Trindall, "The Ultimate Guide to Planning Your Triathlon Training Program"](https://trindalltrifit.com/blog/ultimate-guide-planning-triathlon-training-program), 19 Feb 2026 | Swim 2 to 3, ride 2 to 3 with one long, run 3 a week. 80% easy. Phases: base 40 to 50% of a plan, build 30 to 40%, peak 10 to 15%, taper 1 to 3 weeks cutting volume 40 to 60% and keeping some intensity. A week with two quality sessions, Monday a rest or recovery day. Recovery week every 3 to 4 weeks, 30 to 40% less. Strength twice a week in base, once in build and peak. | read |
| Karen Talley Mead, 200-mile gravel plan (TrainingPeaks) | 8 to 10 hours a week, 5 rides: 2 interval, 2 easy, 1 long. | pass |
| [ROUVY, long-distance cycling plan](https://rouvy.com/blog/long-distance-cycling-training-plan), Lauren Wolff, 11 Dec 2026 | 12 weeks to a 200 km ride, 7 to 10 riding hours in most build weeks, the longest ride 180 km (7 to 7.5 hours) in week 9, a 130 km ride then 2 hours easy the next day in week 10, a two-week taper. Recommends a separate block for 300 km. | pass |
| [Onward Physical Therapy, free 16-week HYROX plan](https://onwardphysicaltherapy.com/free-hyrox-training-plan-16-weeks-to-race-day/), 11 May 2026 | Sled work inside one lift and one station session a week; a quarter simulation in week 4, a half in week 9, a full in week 13; taper weeks 15 and 16 with short race-pace touches and no further full simulation. Two lifts a week. | pass |
| [Lycan Strength, HYROX simulations](https://lycanstrength.co.uk/guides/hyrox/hyrox-simulation-workouts/) | Mini simulations every 1 to 2 weeks in build, halves every 2 to 4 weeks, one or at most two full simulations at least 10 days out. | pass |
| [Centr, HYROX program guide](https://centr.com/blogs/features/hyrox-for-women-program-guide), 24 Feb 2026 | Two station days a week, 3 to 4 runs, 3 strength elements; partial simulations in weeks 8 to 9 and a full one in week 10 of 12. | pass |
| [Rox Lyfe, compromised running](https://roxlyfe.com/your-guide-to-compromised-running/), Greg Williams | Compromised running (a station straight into running) at least weekly in preparation, more as the race nears. | pass |

## Hard sessions and intensity

| Source | What it says | |
|---|---|---|
| [Coach Trindall](https://trindalltrifit.com/blog/ultimate-guide-planning-triathlon-training-program), 19 Feb 2026 | Two quality sessions in a week: swim technique plus some intensity or run intervals on Tuesday, run or swim intensity on Thursday, with bike endurance or tempo on Wednesday. | read |
| [Mosley](https://www.myprocoach.net/blog/no-time-to-train-for-triathlon-heres-the-ultimate-busy-triathlete-plan/), 26 Feb 2025 | A bike week of one interval session (30 to 60 minutes) and one long ride; a run week of one interval, tempo or hill session and one long easy run. Neither source is specific to a 70.3. | read |
| [JustZone2, "How many hard sessions"](https://www.justzone2.com/research/how-many-hard-sessions), 2026 | One hard session for someone new to intensity, two for many recreational athletes, three selectively. A common default is 48 to 72 hours between hard endurance sessions. | pass |
| Rosenblat et al., Sports Medicine, 2025 (individual-participant meta-analysis) | No overall difference between polarised and pyramidal training for time trial or VO2max; 52 of 348 participants were women. | pass |
| Silva Oliveira et al., Sports Medicine, 2024 | A small polarised advantage for VO2peak and none for time trial; some risk of bias in the randomised studies. | pass |

No source fixes a count of hard sessions for each phase. Easy training is most of the week in every one, and "80/20" is a share of time, not of sessions.

## Phases

The IRONMAN guide (per a research pass) puts base at 16 to 13 weeks out, build 12 to 9, specific 8 to 5 and a taper of 10 to 14 days; Trindall's shares of a plan and Onward's HYROX plan give about the same shape. The Coach uses base from 13 weeks out, build 9 to 12, specific 3 to 8 and a taper in the last 2 (`phaseOf`), a default that sits between them.

## Lighter weeks and taper

| Source | What it says | |
|---|---|---|
| Trindall 2026 | Every 3 to 4 weeks, 30 to 40% less volume, keeping short efforts. | read |
| [Roadman Cycling, recovery week](https://roadmancycling.com/blog/cycling-recovery-week-what-to-actually-do), Anthony Walsh, 2026 | 40 to 60% less as a starting point. | pass |
| Moody (TrainingPeaks) | To 50 to 60% of the previous week. | pass |
| Friel, Dixon, Fink; Bell et al. 2023 | Every 2 to 5, 3, 4 and 4 to 6 weeks; cuts of 20 to 50%. | pass (from the ADR) |
| Wang et al., PLOS ONE, 2023 (taper meta-analysis) | Tapers of up to 21 days with volume down 41 to 60%, keeping intensity and frequency. | pass |

## Gaps: what no source gives

- A weekly allocation for **5 to 8 hours** across two lifts, HYROX work, swim, ride and runs. Published 70.3 plans assume 9 to 14 hours; the Coach reasons from the shared minimums and says where it departs.
- A **300 km** plan. The sources are for 200 km and 200 miles, so the long-ride progression is extended from them.
- A **hard-session count for each phase**, and the **frequency of HYROX sessions**: the published plans differ, and some count station work inside a lift.
- A single **depth for a lighter week**: sources cut 20 to 60%. The season plans 25%.
- How hard a **run that someone else sets** is. The app's own word for the week's main run, "quality", covers easy, tempo and intervals, and Runna has no feed. The Coach reads what the watch recorded of the runs on that day instead (`run-kind.ts`: the workout's steps, the kinds of split, then the time in each heart-rate zone) and counts the run as one of the week's hard sessions on its day unless the runs on that day clearly were not hard. The cut-offs are named defaults that were set from the literature's description of the work and looked at on one athlete's record; they are not a calibration, and they are the first thing to change when a reading is wrong.
- A **run-only or swim-only event** (a running race, an open-water swim). The sources are for triathlon and ride events, so an event told as a run or a swim is asked for two sessions of that sport a week (the least any source gives for it) and, for a run, one quality and one long run (Mosley); the rates it grows at, how far it may rise and the swim's first session are a convention shared with the other kinds (`KIND_PROFILES`), and nothing says what it should taper to. A **lifting event** (a meet) is not a kind: a lifting build progresses in load and intensity and not in minutes, and the volume checks (`flat_volume`, `weak_build`) would flag every plan for it, so it stays under `general` until that is designed.
- Whether **polarised** beats **pyramidal** for this athlete, and the **10% weekly rise** (no link to injury in 5,205 runners, Frandsen et al., Br J Sports Med 2025).

## Where it is used

- `practice.ts`: the least sessions of a sport (shared between events, never added up), the least hard sessions, the phase of each event and what changes as it nears.
- `plan-guidelines.ts`: `rest-day`, `sport-frequency`, `quality-sessions`, `lighter-week` (`lighter-week.ts`).
- `run-kind.ts`: what a run or a ride was, from the watch's record of it, and what the runs on each weekday have been.
- ADR 0096, "What coaches do, and the week laid out against it".
