# ADR 0114: A run the coach writes is a workout the app can run, and what a session asks is read from what is in it

Date: 2026-12-18
Status: Built and tested offline (unit tests, including a held-out athlete's week). No migration. Not run against the real model: the layout instructions changed for runs and need five layouts before they are merged.

## Why

An audit of the Coach (GPT-6.3 Astra) found two things about what the coach writes. First, the layout instructions asked for a run as steps, and a session written as steps has no exercises: the program writer leaves it out (`no_parts`), so a run the coach wrote could not be run from the app, as a ride written as one cardio part can. The owner's runs are another app's today, so the gap shows only when runs are handed to the coach; the owner asked whether it should then be fixed, and it is. Second, a session's hardness was whatever the model labelled it: a swim from the swimming plan with no stated intent, and a standalone plan's preview, were all "moderate", and a ride or run whose own intervals were hard could be labelled easy and read as easy by the week's spacing.

## Decisions

**A run of the coach's is one cardio part on a running movement, as a ride is one on a cycling movement.** Its warm-up, work and cool-down are the intervals of that part and their seconds add up to the session's minutes. It is checked as a ride is: one part and no steps, a movement that is running, what the athlete said they cannot do on its day. A run written as steps is read as it was, as a ride is. The program writer builds it as a workout (`weekToRows` already did for any session with parts). A run someone else sets is unchanged: held, with no detail.

**A ride or run whose own intervals are hard is a hard session.** A part's intensity of threshold, VO2 or alactic, or any interval of effort hard, makes the session hard for the week's spacing and its hard-session count whatever the label said; the athlete is told ("Sunday's run has hard work in its intervals, so I counted it as a hard session"). A label that is already hard, and a session with easy or steady intervals, are left as they are: nothing is lifted to moderate. It is a convention with no source, read the way the planner reads a ride's hard.

**A swim the swimming plan did not give an intent is as hard as its main set.** The hardest effort of its main set decides: threshold and sprint are hard, steady and brisk moderate, easy easy; moderate when none is named. What the plan says of the day stays its word. A standalone plan's preview holds no efforts and its swims stay moderate.

**A hard Monday after the hard Sunday that closed last week is back to back.** The week's own spacing checks stopped at the week's edge. Last week's accepted layout says whether its Sunday was hard, and a hard Monday after it is warned of like any two hard days in a row.

## Not changed

A limit on sessions written as steps is still a warning, for the reason in ADR 0113: the steps of a swim or a mobility session stay text. The week's stress is still the hard-session count and spacing; no load model is added, since none is sourced.
