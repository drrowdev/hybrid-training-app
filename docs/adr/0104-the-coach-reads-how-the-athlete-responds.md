# ADR 0104: The coach reads how the athlete responds, not only how much they did

Date: 2026-12-11
Status: Built and tested offline (unit tests; the real models on the owner's export with made-up weeks; the facts computed on the owner's real record at several dates). No migration, no new request to Garmin. The hosted app is not verified.

## Why

The owner asked whether the coach can adjust the plan over a longer period, for better or worse than expected, and doubted that plain minutes are the right measure. The coach compared minutes done with minutes planned. ADR 0103 added a rule that, after three building weeks well over the plan, lets the weekly note propose raising the weeks ahead. That is a rule about how much they did, not how they responded.

Research was done before anything was built (sport science, coaching practice, and what Garmin's personal API offers). What it found, with the strength of each:

- **Dose is not response (strong).** More than the plan is not being ahead of it: 11 of 23 triathletes became overreached after a 3-week overload, and those fatigued but not overreached supercompensated more ([Aubry 2014](https://doi.org/10.1249/MSS.0000000000000301)); a taper that cuts volume 41–60% gave the best performance in 27 studies ([Bosquet 2007](https://doi.org/10.1249/mss.0b013e31806010e0)). For lifting the dose unit is hard sets near failure, not minutes ([Schoenfeld 2017](https://doi.org/10.1080/02640414.2016.1210197)).
- **Minutes are still the best-recorded dose (strong).** Duration is the most reliable number a watch gives (self-report against recording r = .99, [Sylta 2014](https://doi.org/10.1123/ijspp.2013-0203)), coaches plan in hours and mileage, and volume tracks performance across cohorts ([Doherty 2020](https://doi.org/10.1016/j.jsams.2019.09.013)). No study found minutes worse than intensity-weighted load at predicting adaptation, and none found Garmin's load better.
- **Coaches re-set targets from performance, not the calendar (consensus).** A race, a test, or a pattern across several key sessions (Daniels, Friel, TrainerRoad, Runna), over a 3–4 week block, with retests every 4–8 weeks. When ahead they raise targets, not hours. When behind they apply rules by length of gap and do not make up missed volume.
- **The trend signals a watch gives are noisy (moderate).** Heart rate at a given pace varies about 3 beats a minute day to day under control and more in heat; self-paced efforts repeat to 2–3%; a training gain over 8–16 weeks is of the order of 1.5–8%. A few sessions often cannot tell a change from scatter.
- **Overnight HRV, resting heart rate and sleep would not improve the decision (moderate).** HRV-guided training has a small group effect, about 0.2 SD with a confidence interval that includes zero, mostly from doing fewer hard sessions ([Manresa-Rocamora 2021](https://doi.org/10.3390/ijerph181910299), [Düking 2021](https://doi.org/10.1016/j.jsams.2021.04.012)). A Garmin watch's nightly HRV disagreed with an ECG strap by about 10% ([Dial 2025](https://doi.org/10.14814/phy2.70527)), as large as the day-to-day variation, and no composite Garmin score (Training Readiness, Body Battery, HRV Status) has been validated against performance. The athlete's own report was more sensitive to load than objective markers ([Saw 2016](https://doi.org/10.1136/bjsports-2015-094758)). ADR 0090's decision not to pull them stands.

## Decision

- **How they responded is read from what is already stored of each run and ride** (`response-facts.ts`, nothing fetched). The latest 4 complete weeks are set against the 8 before them:
  - **Efficiency** on steady sessions (at least 20 minutes, 80% or more of the time in the watch's heart-rate zones 1 to 3): metres per heartbeat on grade-adjusted speed for running, normalised power per heartbeat for riding. The change of the middle of the recent sessions from the earlier ones is set against the athlete's own session-to-session scatter (robust, never below 1% of the figure): rising or falling beyond twice what that allows, within noise otherwise, too few sessions below 3 recent or 4 earlier. Too few is told as no reading, not as a flat line.
  - **Best efforts:** the fastest 1 km and 5 km of a run and the best 20 minutes of power of a ride, better only beyond 3%. A best that is no better, or an effort not tried, says nothing of fitness and is not read as a decline.
  - These go to the weekly note in the tier each belongs to: efficiency derives from heart rate and travels with the Garmin and health consents; best efforts with the Garmin consent. Swimming and lifting keep their own readings.
- **The weekly note is told how this decides what the plan does with what they did.** More than the plan is what they took on, not evidence they are ahead. When the plan was met or exceeded and efficiency (or a main lift) is falling, the note says the figures and asks one question about what else changed (heat, illness, travel, a heavy week elsewhere, how they feel), proposes easing only when what they told it or did since argues for it, and raises nothing in that modality. A better response with the plan met leaves the weeks as they are. A week below the plan with efficiency rising is kept, not made up. With no reading or one within noise, the minutes are all there is, and the note says so when it proposes anything from them.
- **A modality whose response has fallen is left out of the ahead-of-plan fact in code** (`fallingModalities`, `aheadOfPlan(..., except)`), so the note is not offered it. This changes ADR 0103's rule: more than the plan counts as a capacity signal (they tolerated it), a proposal to raise rests on that and on a response that is not falling, and the athlete still decides (DC-K4). The rise limits and the carry-forward are unchanged.

## Limits

- **The plan holds minutes and week types, not paces, power or loads, so a better response cannot raise a target.** It can only leave the weeks as they are, or, with the minutes above the plan, support a proposal to raise them. Raising intensity from response needs targets in the plan or in the week layout, which is not built.
- **Detection is coarse.** With scatter of 4–6% and a handful of sessions, only changes of about 10% read as rising or falling. Most realistic changes read as within noise, which is the honest reading. On the owner's real record in the week of 5 December the readings are too few sessions: the latest 4 complete weeks hold 5 steady runs and the 8 before them 2.
- **Conditions are not corrected for.** Heat, wind, hills beyond the grade adjustment, a hard day before and wrist heart-rate error all move the figure; the coach is told, and a fall is a question, never a verdict. The device temperature is stored for 9 of 498 activities, so heat cannot be flagged.
- **The thresholds are conventions with no source** (the zones and length of a steady session, 3 and 4 sessions, twice the scatter, 3%, 1%), as ADR 0103's are. The coach is told they are.
- **Not built:** within-session heart-rate drift (needs a FIT download per activity, which Garmin may strip fields from, and extra requests while the token endpoint is unreliable from cloud hosts); the daily VO2max and lactate-threshold estimates (individual error of about ±10 ml/kg/min and conflicting direction against a 3–5% gain); the athlete's effort rating after a session (only 3 of 498 activities carry one on the watch; it is the next change).
- **Not verified:** the hosted app; a real athlete with a falling or rising response; the sources for coaches' practice are in part secondary (Seiler, Magness, Lorang, parts of Friel and Daniels).

## Evidence

Unit tests: which sessions are steady (each condition varied alone, grade-adjusted over plain speed, power for rides, complete weeks only, swims and lifting ignored); rising, falling and within noise with only the size of the change varied, the 1% floor, too few sessions, and another athlete's paces and heart rates the sizes were not set from; best efforts better only beyond 3% and not tried is not a decline; the tiers; every figure named in the instructions; the modalities named as falling (efficiency and lifts); `aheadOfPlan` leaving out a named modality.

The facts on the owner's real record at other dates: June 2026 +5.3% over 6 against 13 sessions read rising; August within noise (+4.2%, scatter 5.8%); September 2025 −7% over 7 against 9 read falling.

The real model (routine tier, the owner's export and roadmap with made-up rides and runs from 28 December to 24 January, 3 runs of each case):
- Ride above the plan three weeks running, watts per heartbeat 12% lower: no change proposed in 3 of 3, the fall stated with its figure, one question about what changed in the riding or how it felt.
- The same with 12% higher: a proposal to raise cycling in 3 of 3, resting on the minutes and the better response.
- The same with no steady rides to measure, and with a 1% change (within noise): a proposal to raise in 3 of 3 each, each saying the minutes are all it has to go on.
- Plan met with efficiency 12% higher: no change in 3 of 3, said to have matched the plan and the response better.
- Plan not met (rides at 50–60% of it) with efficiency 12% higher: no change in 3 of 3, and "no need to make up bike time" in the first.
- Held out, running with the runs no longer set elsewhere: 12% lower, no change and a question in 3 of 3; 12% higher, a proposal to raise running in 3 of 3.

The weeks in these runs were made up: the owner's own record has none of these shapes.

## References

DC-K4 (override and warn; the athlete applies a change); DC-P2 (block direction is adjusted from weekly and block signals, not a daily one). Amends ADR 0103 (the ahead-of-plan rule). ADR 0090 (daily health is not pulled) stands.
