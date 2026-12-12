# ADR 0110: The coach reads none of the app's settings, and a class is called a class

Date: 2026-12-12
Status: Built and tested offline (unit tests; the real model on the owner's export and season, four runs of a season drawn for a 70.3 goal). No migration. The hosted app is not verified.

## Why

Two things on the plan-change card did not make sense to the owner.

- **"Two-a-days are off in your app settings."** The coach was given the app's own settings as facts about how the athlete trains: days a week (`profiles.training_days_per_week`), whether two sessions in a day are allowed (a flag on the profile or on the programs the athlete runs, read by `twoADaysSetting`) and the morning and evening training windows. The two-a-days flag has no screen any more, and the athlete's own word on it was already given priority, but when they had said nothing the coach read the flag and could be told "no" by a setting nobody had chosen. The owner: the coach must not be limited by, or decide from, what the app's settings are.
- **"Mobility".** The coach plans six kinds of training: strength, run, HYROX, swim, bike and a sixth called `mobility`. It holds the athlete's own classes, and what the watch records as a class, as minutes of that sixth kind: the owner's Wednesday-evening gymnastics class is `mobility` (`skeleton-plan.ts`, `by(week, "class")`). The coach programs no mobility session for it (the Coach view has said so since ADR 0096) and nothing in the plan is added for a 70.3. The name is the problem: a gymnastics class is not mobility work, and "mobility" on the card and in the coach's own sentences read as training the coach had chosen to add or take away.

## Decision

- **The coach reads no setting of the app.** `CoachContextInput` has no `profile`: days a week and the two-a-days flag are gone, with `twoADaysSetting`. The context's `schedule` holds the athlete's own statement on two-a-days (null when they have made none), the days until their programs end and the planned workouts of the next two weeks, which are their record. The summary sent to the coach (`TrainingSummary.schedule`) is `{ twoADays }`, null from the export and filled in from the athlete's statement when the payload is made, as before. The training windows are not sent. What the athlete tells the coach is the only source: unknown is unknown.
- **What is still read of the profile, and is not a setting of how to train:** the athlete's declared experience, their sex and their body weight, with the consent they were already behind. They describe the athlete and limit nothing.
- **A class is called a class.** The athlete is shown `Classes` where the sixth kind was called Mobility: the legend of the Coach view's bars, the Season page, the account of what an event asks, the words of a focus or a week, and the lines of a change ("Classes 75 min a week, …"). The coach is told in the brief and in the roadmap prompt that `mobility` is the athlete's classes and walks, which the application does not plan, and to write classes to the athlete. The key stays `mobility` everywhere in data and in what the coach is given (no migration, no change to a stored plan).

## Evidence

- Unit tests: the context input read from an export is the same whatever the profile or a program holds (days a week, a two-a-days flag on either, a morning window, a program with two sessions in one day), has no `profile`, and gives `twoADays` null until the athlete says it, then their word, true or false; the summary's schedule is `{ twoADays: null }` and the payload gives the athlete's statement when there is one; the words for the sixth kind in each place that says them.
- The real model, the owner's export and season, 4 runs of the season drawn for a 70.3 goal after the Doubles ($0.15 each): none of the reasons or phase objectives said mobility (one of two runs earlier in the day said "trimming extra gym and mobility work"); none said classes either, since nothing about them changed.

## Not verified, and limits

- The hosted app and the owner's live plan. In the owner's copy of the intake the class is a fixed commitment of 75 minutes a week, so the plan should never hold it below that; the bars on the plan card the owner showed hold it at about 35 to 45 minutes. His live record may not hold the class as fixed. This change does not decide which.
- **The model may still say mobility.** It is told not to; a sentence it writes about the athlete's classes is its own.
- **The coach may still write a session of the sixth kind** in a week it lays out, with steps: the week's prompt allows it. It is then called a class in the words of the app. Whether the coach should ever write one is not decided here.
- **The planner (the program generator) still has its own two-a-days setting** when the athlete builds a program. That is the planner's: the coach does not read it.
