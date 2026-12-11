# ADR 0106: Today shows the live Garmin status and the watch's workouts

Date: 2026-12-11
Status: Built and tested offline (unit tests; browser tests on the fixture page at 1280 px and 375 px). No migration, no new column, no new request to Garmin beyond the sync the app already makes. The hosted app is not verified.

## Why

The owner asked for the live Garmin status on Today, "but not as a card", and then why, if the sync worked, the This week list had none of the workouts the watch recorded. Later: any workout, planned, custom or from the API sync, should be in the week, "otherwise it doesn't reflect an accurate view".

Reading the code found three causes:

- Today's only Garmin line was the first sentence of the last stored weekly note ("Your Garmin record ends on 3 December"), written when the sync was down. It stayed after the relay (ADR 0090) fixed the sync.
- The sync made when the app is opened runs after the page has rendered (`POST /api/coach/match`). The page was shown again only when a planned session was marked done, so a sync that stored new activities changed nothing on screen.
- The This week list on Today (`TodayWeek`, fed by the schedule snapshot) holds the planned sessions of the active programs, the swimming module's workouts, and every session of the athlete's in the app that is not in the Trash and that no planned session or swim holds (quick workouts, repeated sessions, cardio logged by hand, workouts begun and not finished). It holds nothing from `garmin_activities`. A watch activity reached the list only when the watch-match marked a planned cardio session done. The owner's runs are another coach's, not in a program, and a ride or swim done off the plan has no planned session, so none of their watch workouts showed.

## Decision

- **A line of text in the header, not a card.** Beside the date eyebrow: a 6 px dot and one sentence in the muted text colour, with no border, background, icon or control (`data-testid="today-garmin-status"`). `garminLine(health, today, labels)` (`garmin-health.ts`) gives it from the same read as the Coach page's notice (`readGarminHealth`, the athlete's own client):
  - the last run went through: `Garmin synced 13:04` when it ran today, on the athlete's clock and in their time format, and `Garmin synced 10 Dec` (their date label) when it ran on an earlier day;
  - the last run failed and the newest activity stored is from before today: `Garmin hasn't synced since 3 Dec`, or `Garmin hasn't synced` when nothing is stored, in the warning colour. It does not say why;
  - nothing when there is no sync state, when the status or the time of the run is not known, and, as for `garminNotice`, when the last run failed but an activity from today is already stored. Unknown is shown as nothing.
- **The page is shown again after a sync that ran.** `syncOwnerGarmin` says `ran: true` when Garmin was asked in the call: not when the key is not the athlete's or not usable, not when a run within the gap (5 minutes, 30 after a failure) was taken as current, and not when the client could not be made. The route adds `sync: "ok" | "failed"` to its answer, including the 503, when it ran. `askWhenOpened` calls `show()` when planned sessions or swims were linked, or when a sync ran, whichever way it ended, so that the status line and the week are read again. `WatchMatch` is mounted in the app layout (`app/app/layout.tsx`), so it is on Today and on every other page of the app. A sync left alone within the gap says nothing and shows nothing again.
- **The watch's workouts are rows in the week** (`lib/today/week-watch.ts`). For the current Monday to Sunday, up to today in the athlete's time zone, a watch activity is a row when it is at least 10 minutes, is not a walk (`classifyActivity`, so a hike, which the watch's sports take for a walk, is left out), and is not a session of the athlete's in the app. It is one when `watchLinks` pairs them (the one place the two are taken to be the same session), or when any session of theirs that is not in the Trash starts within 30 minutes of it, finished or not and from Strava or not. A planned session the watch marked done, a swim recorded as a swim of the plan, a quick workout and a workout still going are all sessions and cover their activity. A swim the swimming module imported covers the activity with the same number (`swim_imports.activity_id`). So a workout is one row: a session of the app is a row because the week already lists it, and the activity that is the same workout adds none.
- **The row.** The day as the other rows have it; the name by sport (`Run`, `Cycling`, `Swim`, `Strength training`, `HYROX`, `Row`; for a class the athlete named in what they told the coach, its name, else `Class`; any other sport a readable name from its key, `Padel`, `Cardio`, `Yoga`); the minutes; a check, as a done row has; after the planned and logged rows of the day, in order of when each started. Not a link: there is no session to open. No marker for where it came from. A day with only watch rows is not a rest day. The only text is the name and `42 min`.
- **In progress.** A planned or logged workout that was begun and not finished shows `In progress` under its name, with no check, as it did not before (`TodayWeekWorkout.started`, from the snapshot's `started` state).
- **Where.** `TodayWeek` on Today and `TrainingWeek` on the Schedule page (`/app/plan`, the default view), both from the same `loadWeekWatch`. Today shows the week also to an athlete with no program when something was done in it.
- **What it reads.** With the athlete's own client: the week's activities, the sessions of the same days with their cardio and sets, the swim imports of those activities, and what the athlete told the coach about their sports, at most 200 rows of a kind, and the rest only when there is an activity of 10 minutes to list. When any read fails the week has no watch rows, since a row beside the session it is would be a worse view than none.
- Nothing about sleep, heart-rate variability, resting heart rate or stress is read or shown (DC-P4).

## Limits

- **The rail is not what Today shows.** `RailList` and `ThisWeekRail` (documented as the single "This week" rail for Today and Plan) are rendered on no page: Today mounts `ThisWeekRail` with `showRail={false}` for its drawer, and the Plan page does not mount it. The "N / M done" counter and bar live only in `RailList`, so no watch row is counted in them. The Month view and the per-program Plan view (`PlanRedesign`) do not list watch workouts.
- **Two rows for one workout are possible.** A session of the app and its activity that started more than 30 minutes apart, and are not a cardio session and an activity of one sport on one day with lengths within 1.5 times, are two rows. A session in the Trash no longer covers its activity, so the watch row appears.
- **The swim import number is assumed** to be the Garmin activity number that `garmin_activities` holds (both are a Garmin Connect activity id; the import's evidence says `activityId`). It has not been compared on a real import.
- **10 minutes and 30 minutes are conventions with no source.** The label by sport is a naming, not a classification.
- **`Garmin synced 13:04` is when the app last asked Garmin and was answered**, not when the watch last recorded something. The run time is stored for failures too, so the line reads `hasn't synced since` for those.
- **Not verified:** the hosted app, and the owner's own week with their real activities. The first sync after this is deployed is what will show them.

## Evidence

Unit tests:

- The line: each case, each condition varied alone (status, whether it ran today or earlier, whether an activity from today is stored, no state, no run time), and the day boundary where the athlete lives against UTC.
- The rows, as pure functions and as read: the week's Monday and today at their edges and in two time zones, the 10-minute edge, a walk and a hike, a watch activity alone, a planned session the watch marked done, a quick workout, one still going, one from Strava, one in the Trash, a cardio session logged at another time of the day for about the same length and for another length, a swim recorded as a swim of the plan, a swim import by number, two on one day in order, and each label including a class and an unknown sport; the reads (only the athlete's own rows, none beyond the week, nothing when any read fails, the rules asked for only when there is a row).
- The week as markup: rows after the planned ones on their days, not links, a day of only watch rows not a rest day, the current day still marked, nothing changed without watch rows, in progress with no check, a logged workout once and linked, the header line with each tone and none; and on the Schedule page the same rows.
- The sync: `ran` for a sync that asked Garmin, ok or failed, and not for one within the gap, a key that is not the athlete's, a key not usable, a client that could not be made; the route's `sync` for each, including the 503; the client showing the page again for a sync that ran and not for one left alone.

Browser tests on the fixture page (`/dev/today-preview`), at 1280 px and 375 px: the status is one plain line with no box, beside the date, in the warning colour when failing, and absent without a state; the watch rows are on their days, are not links, are at least 44 px tall and inside the screen; a day of only watch rows is not a rest day; nothing runs off the side of the page.
