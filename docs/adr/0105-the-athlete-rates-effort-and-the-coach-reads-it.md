# ADR 0105: The athlete rates how hard a run or ride was, and the coach reads it

Date: 2026-12-11
Status: Built and tested offline (unit tests; browser tests on the fixture page; the real model on the owner's export with made-up weeks). No migration, no new request to Garmin. The hosted app is not verified.

## Why

ADR 0104 read how the athlete responds from the watch: efficiency on steady sessions and best efforts. Both are indirect and noisy. The same research found the athlete's own report of how hard a session was to be the best-supported response signal, more sensitive to load than objective markers ([Saw 2016](https://doi.org/10.1136/bjsports-2015-094758)), and left it as the next change because only 3 of 498 of the owner's Garmin activities carry a rating on the watch. A rating that costs one tap is the way to have more of them.

The rating is training data: how hard a session was, said by the athlete about a session they did. It is not sleep, heart-rate variability, resting heart rate or stress, which the app does not pull (ADR 0090, DC-P4).

## Decision

- **The Coach page asks about the last runs and rides, in one card.** Watch activities from the last 7 days up to today (the athlete's own day) that the athlete's watch rules take for a run or a ride, of at least 15 minutes, newest first, at most 3 (`effort-ask.ts`). An activity is left out when the watch holds a rating for it, when the application takes it for an app session that already has an effort (`watchLinks`, the one place a watch activity and an app session are taken to be the same), and when the athlete has rated it or put it aside. The 7 days, 15 minutes and 3 are conventions with no source, named in the code as such.
- **One tap saves.** The card has an eyebrow, a row for each run or ride (`Thu 10 Dec · Run · 48 min`) with chips 1 to 10, and one "Not now". Tapping a chip saves at once and the row shows the number in place of the chips; the thread is not read again, so the other rows stay to be rated. "Not now" puts the rows still to be rated aside. There is no other text.
- **A mark is what the app keeps.** A `coach_memory` observation row of topic `effort-rated`, written for the athlete's action with their own client, like the swim marks: `{ activityId, rpe, date, modality, minutes }`, with `rpe: null` for a run or ride put aside. No migration and no new column. The topic is internal in `outbound.ts`: a mark is never sent as memory or as health information, and reaches the coach only in the weekly note's own block.
- **The route** `POST /api/coach/effort` takes `{ action: "rate", activityId, rpe }` (a whole number from 1 to 10) or `{ action: "skip", activityIds }`. It needs the athlete signed in and the coach on (`state.shared`); a rating writes only a mark, so, unlike the swim routes, it does not need `COACH_WRITE_WEEKS`. What can be rated is read again with the athlete's own client and the activity must be one of them (409 `changed` otherwise); the day, the sport and the length are taken from the record, not from the page.
- **The weekly note reads the ratings from both places the athlete gives one.** `brief.training.weekly.effortRatings = { basis: "stated", sessions, byModality }`: the runs and rides rated in the last 12 complete weeks, each with its date, modality, minutes, rpe and `source` (`watch`, the rating on their watch, which the watch keeps in tens, so 50 is 5; or `tapped`), and for each modality the median rating of the latest 4 weeks against the 8 before, with the sessions in each, as the efficiency trend is read. Each activity counts once and the watch's rating is the one used when it has both. A watch figure that is not a whole ten from 0 to 100 is not read as a rating, and the watch's feel rating (`directWorkoutFeel`) is not read at all. The same rule decides whether an activity is asked about, so an activity whose watch figure is ignored is asked about.
- **The note is told, in one short paragraph,** that the ratings are the athlete's own and compared only within a modality, with at least 3 sessions in each window and a recent median at least 1 above the earlier to count as higher (conventions with no source); that higher beside an efficiency that is falling in the same modality is the strain to ask about, said as the two figures in one clause with one question about what changed, never a verdict on how they are, and nothing raised in that modality; and that a rating with nothing to compare it to is not mentioned.

## Limits

- **Only what the athlete rates is read.** A run or ride that is not rated within 7 days is not asked about again. The window and the count are conventions, and an athlete who trains more than 3 times in 7 days is asked about the 3 newest.
- **A rating says how hard it felt, not why.** The note is told to ask, never to explain. Nothing here reads recovery, and a higher rating beside a fall in efficiency is a question.
- **Ratings from the two places are put together.** The watch asks on its own scale in tens and the app on 1 to 10; no study was found that the two agree for one athlete. They are told apart in the brief by `source`.
- **Nothing here changes the plan by itself.** A rating can change what the note asks, and the plan changes only as ADR 0104 already allows, from the athlete's answer.
- **The thresholds are conventions with no source** (7 days, 15 minutes, 3 rows, 3 sessions, 1 point).
- **Not verified:** the hosted app; a real athlete who has rated for weeks. The athlete has so far rated nothing in the app, so the first notes carry the ratings the watch already holds (3 runs on the owner's record) and no comparison.

## Evidence

Unit tests: which runs and rides are asked about (each condition varied alone: the window at each edge, the length at 15 minutes, the sport, a watch rating present or not a rating, an app session with an effort linked at the start or by the same day and length, an existing mark, the limit of 3, and the day where the athlete lives at each edge); the request (the effort from 1 to 10, what is refused and why, 409 for an activity that is not asked about, none read or written for what is not a request, the coach off, a failed read or write); the store (a mark kept and read back for its own athlete, a damaged row left out); the card as markup (the rows, 10 chips named for what they rate, none pressed, the saved value in place of the chips, every chip disabled while one is saved, no buttons without handlers); the page (one card, above the notes, none without runs to rate or with the coach off); `effortRatings` from the watch alone, taps alone, both on different sessions, both on one session (the watch's), a watch figure that is not a whole ten from 0 to 100, windows at their edges, and a brief that changes when only one rating changes; every figure named in the instructions; the brief holds nothing of sleep, variability, resting heart rate or stress; a mark is never sent as memory.

Browser tests on the fixture page, on a desktop and a 375 px phone: a tap saves and shows the number, the others stay, "Not now" takes the card away and is gone when every row is rated, every chip is at least 44 px, ten chips are in one line on the desktop and two lines of five on the phone, and nothing runs off the side of the card or the page.

The real model (routine tier, the owner's export and roadmap with made-up runs and rides from 5 October to 24 January, both above the plan, half the ratings on the watch and half tapped, 3 runs of each case):
- Run ratings 5 to 8, efficiency 12% lower: the ratings and the fall were said together in one clause in 3 of 3, with one question about what changed around the runs, nothing raised in running (one note proposed raising cycling, on the cycling minutes above the plan), and no verdict on how they are.
- Run ratings flat at 6, the same efficiency fall: the ratings were not mentioned in 3 of 3. One question asked "how those steady runs felt", which is the efficiency rule's own wording.
- Held out, riding, ratings 4 to 7 with efficiency 12.5% lower: the ratings and the fall together in 3 of 3, one question about what changed on the bike, nothing raised in riding (two notes proposed raising running, on the running minutes above the plan).
- Held out, riding, ratings flat at 7 with the fall: the ratings were not mentioned in 3 of 3.
- Not asked for, run ratings 5 to 8 with efficiency flat: the rise was said in 2 of 3, with no question about it, no raise in running and no verdict; the third did not mention it. The instructions are silent on this case.

The weeks in these runs were made up: the owner's own record has none of these shapes.

## References

DC-P4 (the app does not pull or read sleep, HRV, resting heart rate or stress; recovery is the athlete's call); DC-K4 (the athlete applies any change). Follows ADR 0104, which named this as the next change. ADR 0090 stands.
