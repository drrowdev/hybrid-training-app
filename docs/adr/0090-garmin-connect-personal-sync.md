# ADR 0090: Garmin Connect personal sync for the coach

Date: 2026-11-22
Status: Accepted by the owner on 2026-11-22. Migration 0172, the sync client, the
cron route, the export sections, the coach summary and the `garmin-ai` consent are
built and tested offline. The migration is unapplied and no live pull has run.
Amended on 2026-11-25: daily health (sleep, resting heart rate, HRV, stress) is no
longer pulled or kept; see "Amendment" at the end.

## Why

The app holds only part of what the athlete has done. Runs, swims, HYROX
sessions and daily recovery are recorded by the watch, and the head coach needs
them to plan and to adapt. Garmin re-opened its Connect Developer Program in
October 2026 with a free Personal tier that gives an individual instant access
to their own activities (JSON and FIT) and health data (JSON), by pull only.

## Decision

Read-only. The server pulls the owner's activity summaries and daily health from
the Garmin Connect Personal API into the database, and the coach reads from
there. Nothing is written back to the watch; pushing workouts stays with ADR 0079.

**Scope is one athlete.** Garmin states the Personal API is for an individual's
own data and not for commercial applications serving several users. The key
therefore belongs to the owner. Before anyone else connects, the integration
moves to a Developer Program tier with per-user OAuth and token storage, which is
a new ADR.

**Credentials stay out of the database.** The Personal API key is a server
environment variable (`GARMIN_PERSONAL_API_KEY`) and `GARMIN_PERSONAL_USER_ID`
names the one account it serves. Each sync run exchanges the key for a bearer
token at the token endpoint; tokens last 24 hours, have no refresh and are never
stored. The key is shown once by Garmin and expires after 30 days, 90 days, 180
days or a year, so `GARMIN_PERSONAL_KEY_EXPIRES_ON` lets the sync report a key
that is close to expiring.

**Sync.** A cron route, `/api/cron/garmin-sync`, authorised by `CRON_SECRET` like
the existing ones, writes with the service role. Each run:

1. Requests a token, then lists activities since the last sync minus a three-day
   overlap (the last 90 days on the first run) and fetches the detail of the
   newest 40 of them, which carries the splits and the watch's own effort rating.
2. Requests daily sleep, HRV, stress and the V2 daily summary (the only source of
   resting heart rate) for the last 14 days, or the last 27 days on the first
   run, in windows of at most 28 days. After a gap it reaches back to three days
   before the last day it stored, up to 90 days.
3. Upserts by Garmin's own identifiers, so a repeat changes nothing.
4. Records a status code, never content. A rejected key, rate limiting or an
   outage ends the run with that status and keeps the previous checkpoint; a
   refusal of one request (an activity's detail, or one health source) is skipped
   and named in the response.

The cron runs once a day at 05:30 UTC, which any Vercel plan allows. The response
carries counts, the skipped parts and the days left on the key.

**Stored, and not stored.** Summaries only: sport, time, duration, distance, heart
rate, lap splits and recovery numbers. No GPS tracks, no FIT files, no notes (names
of workouts are kept since 2026-12-16; see the last amendment). A row needs an activity id and a start time, and everything else is kept
only as a number or a short upper-case status word. Flags, names, notes, places,
and device and account identifiers are dropped by key whatever Garmin sends,
including any key that names a user or ends in an identifier suffix. Sleep is
limited to a fixed list of figures, because Garmin's sleep response carries
account and advice fields. Laps keep a fixed set of numeric fields.

The owner's first live pull (76 activities, 28 days) showed what Garmin sends:
activity summaries carry heart rate, training effect, heart-rate zones and
sport-specific numbers (sets and reps for strength, pool length and SWOLF for
swims, power and running dynamics for runs); sleep carries no resting heart rate,
only the average during sleep; the first version stored an account identifier
from the sleep response, so the key filter and the sleep list were added and the
rows were pulled again. The Personal API has no splits endpoint: an activity's
splits come back in its detail as `splitSummaries`, and resting heart rate is in
the V2 daily summary (`heartRate.restingValue`), so the sync reads those. The
sync response names any part Garmin refused or returned empty with its HTTP
status, such as `laps:404`, and each run writes one content-free log line with
the same counts.

## Schema

All three tables have `user_id uuid not null references auth.users on delete
cascade`. Following plan section 6.8, a top-level column exists only where the
application filters or orders by it; everything else sits in `summary`.

| Table | Columns | Why they are columns |
|---|---|---|
| `garmin_activities` | `id uuid pk`, `user_id`, `garmin_activity_id bigint`, `started_at timestamptz`, `sport text`, `duration_s integer`, `distance_m real`, `summary jsonb` (at most 64 KB), `fetched_at timestamptz`; unique `(user_id, garmin_activity_id)` | Windowing by date, filtering by sport, load totals. |
| `garmin_daily_health` | `user_id`, `day date`, `summary jsonb` (sleep, resting heart rate, overnight HRV, stress), `fetched_at`; primary key `(user_id, day)` | Daily lookups. |
| `garmin_sync_state` | `user_id pk`, `last_activity_at timestamptz`, `last_health_day date`, `last_run_at timestamptz`, `last_status text` | Where the next run resumes and what the last one did. |

Removal: each column is dropped with its table, and the tables go with the
account. All are observable from outside the engine through the coach summary and
the data export.

**Row-level security.** Every table enables RLS with `user_id = auth.uid()`.
`authenticated` receives SELECT and DELETE only, so the athlete can read and erase
their rows; INSERT and UPDATE are granted to no role but the service role, which
the cron uses. A two-user test proves one athlete cannot read, change or insert
another's rows.

## Relation to existing data

No merge with `sessions` or `cardio_logs` in version one. The coach reads Garmin
rows directly. When an in-app session starts within 30 minutes of a Garmin
activity they count as one session: the coach summary marks the Garmin activity
`inApp`, keeps the app's log as the record of sets, and leaves it out of the
watch-only weekly load, so nothing is counted twice. Strava is not involved; its
imported rows are excluded from the coach because its API policy bars feeding
them to an AI, and a Garmin activity is therefore never matched against one.

## What the coach receives

A `garmin` field of the model payload holds the last four weeks of activities
(sport, duration, distance, pace, laps and whether the app also logged it) and
twelve weeks of watch-only minutes by modality. Heart-rate and training-effect
figures per activity, and daily sleep, resting heart rate, HRV and stress with
seven- and twenty-eight-day averages, are health information and need health
consent as well. HYROX laps become station and run splits when the activity
records them. Both tables are in the data export, its format document and its test.

## Garmin's terms

Garmin's developer agreement allows processing by AI systems when the privacy
policy carries an AI transparency statement and the user gives explicit
consent, withdrawable at any time, before processing starts. So any Garmin-derived
data reaches the model only under a separate Garmin consent kept in the same
ledger as health consent, under its own topic, and the manifest of every call
records whether Garmin data was sent or held back. Disconnecting means deleting the key and erasing
the Garmin rows if the athlete asks. Garmin attribution follows its brand
guidelines wherever Garmin-derived data is shown. The repository has no privacy
policy yet, and one is required before anyone but the owner uses the coach. The
Personal tier's own terms are read when the key is created, since this design
rests on the template agreement.

## Build order

1. Migration 0172 with RLS, the rollback and `rls.mjs` cases for the two-user
   test. Done; checked on a real Postgres engine with an `auth.uid()` shim.
2. Token and paging client, tested against a fake Garmin server, including key
   expiry, a 401 mid-run and range limits. Done.
3. The cron route, idempotent and content-free in its logs and errors. Done.
4. Export section, format document and test. Done.
5. Coach summary from the export, the Garmin consent and the duplicate rule.
   Done; `coach:plan --garmin` previews what would be sent.
6. A live pull by the owner, reported as counts only. Waiting on the key.

## Consequences

- The owner creates the key on Garmin Connect and sets three variables; nothing
  else touches Garmin credentials.
- The key expires and needs renewing at least once a year.
- Outbound calls stay governed by the manifest and daily cap of ADR 0089.
- Moving to more than one athlete needs a new ADR.

## Amendment (2026-11-25): daily health is not pulled or kept

The owner decided that sleep, overnight HRV, resting heart rate and stress are not
needed by the coach: he judges his own recovery and has those figures on his
watch, and a reading the plan was not meant to follow is only a risk of it being
followed. The app therefore asks Garmin for activities and their laps only.

- The sync, the backfill and the cron route no longer request or store daily
  health, and the client has no way to ask for it.
- Migration 0173 drops `garmin_daily_health` and `garmin_sync_state.last_health_day`,
  which deletes every stored row (approved by the owner). Its rollback recreates
  the table and column empty, with the same row-level security; the rows are not
  recoverable.
- The data export no longer has a `garmin_daily_health` section, and the coach
  reads nothing of sleep, HRV, resting heart rate or stress. What the watch
  recorded of an activity (average and maximum heart rate, training effect,
  the athlete's own effort rating) stays, with the consent it already needed.
- The `readiness_stale` question and the weekly review's watch-based easing are
  gone with it. Recovery reaches the coach only through what the athlete tells it.

## Amendment (2026-12-07): a failure names the request, and the token endpoint refuses valid keys from AWS

**What stopped the sync.** From 3 December the app's Garmin sync reported `unavailable` and stored nothing after 3 December 14:36. Garmin's developer forum has an open bug report for exactly this (CIQQA-4964, acknowledged by Garmin): since the night of 3 to 4 December the token endpoint answers HTTP 500 with an empty body to a valid Personal API key sent from AWS, while an invalid key from the same host gets 401 and the same valid key gets 200 from a residential connection and from a Cloudflare Worker. Reported from Vercel in eu-west-1 (Dublin), from AWS Lambda and CloudShell in eu-west-2, and from an OVH VPS; still failing on 7 December, and one reporter saw it from a Windows desktop the same day. The request it describes is the one this client makes (`POST` to the documented token path with `Authorization: ApiKey <key>` and no body), and this project's functions run in `dub1`, which is AWS eu-west-1. Nothing in the client, the key or the configuration was found to be at fault: a missing, malformed or expired key is a 401 or a `key_missing` and not a 500. The edge is Cloudflare, and an invalid key from a home connection gets a 401.

**What the app did not say.** Every failure was `unavailable` with no status kept, and a network error looked the same as an HTTP 500, so it could not be told which request failed or why. A failed request now carries the stage (`token`, `activities` or `detail`), Garmin's HTTP status, the ray id of Garmin's edge (a plain token of at most 48 characters, the one Garmin's support asks for) and, for a request that got no answer, the code of the network error. It is in the sync's log line, in the cron route's response, and in a log line for the syncs made when the athlete opens the app, and nowhere else: nothing is stored, no migration, and the athlete is told only that Garmin is down. The key, a token, a URL and anything Garmin sent are never in it; a header or error code that is not a plain token is dropped.

**What is not done.** The restriction is Garmin's, and the supported way to call the Personal API from a cloud host is not known: the options are to wait for Garmin's fix, to relay the token request through a Cloudflare Worker (the Worker sees the key), to mint a token on the owner's own machine and give it to the app each day (a token lasts 24 hours), or to let the owner's machine push the activities. Each is a change of this ADR's rules on credentials and needs the owner's decision.

## Amendment (2026-12-10): a relay of the owner's own, and a longer pause after a failure

**Why.** Garmin had not fixed CIQQA-4964 three days later (still acknowledged, no fix), the sync had stored nothing since 3 December, and the owner asked for a way round that does not depend on their own machine. Of the options above the forum reports that a Cloudflare Worker is answered (and a home connection is), so the relay is a Worker.

**What it is.** `relay-worker.ts` is a Cloudflare Worker, deployed on its own from `apps/web/garmin-relay/wrangler.toml` to the owner's own account. It passes on only the three requests the sync makes (the token exchange, the activity list and one activity's detail, by GET or POST) to `personal.connectapi.garmin.com`, forwarding the credential and the `accept` header and nothing else, and gives back Garmin's status, body, content type and its ray id (`x-upstream-ray`, since the relay's own response carries the relay's). It keeps and logs nothing. A request without its secret, or when it holds none, is answered 511, a status Garmin does not give, so that a refused secret is not read as a refused key; Garmin not being reachable from it is 502; any other path or method is 404. The secret is compared without stopping at the first difference.

**Rules on credentials.** The Personal API key stays in the app's environment and nowhere else. It and then the token pass through the relay in each request, so the relay's code is the one place outside the app that sees them; the relay stores none and holds only `RELAY_SECRET`, which says that a request is from the app and is no credential for Garmin. With `GARMIN_RELAY_URL` and `GARMIN_RELAY_SECRET` both set in the app (an https address and a secret of at least 24 characters; anything else is ignored and Garmin is called directly) every client the app makes goes through the relay; with neither, nothing changes. Taking the two variables away puts it back.

**A failed sync is left alone for longer.** A sync made because the athlete opened the app left a failed one alone for five minutes; Garmin limits a key that keeps failing to get a token (a forum report is a 429 for about 20 hours after five), and a request every five minutes while it is down is the way to be limited. It now leaves a failed one alone for 30 minutes (`OPEN_SYNC_FAILED_GAP_MS`); the note and the week still ask when they are asked for, and the daily sync is unchanged.

**Setting it up (the owner's).** From `apps/web`: `npx wrangler login`; `npx wrangler deploy --config garmin-relay/wrangler.toml`, which prints the Worker's address; make a secret (`[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))`) and give it to the Worker with `npx wrangler secret put RELAY_SECRET --config garmin-relay/wrangler.toml`; then set `GARMIN_RELAY_URL` (the address) and `GARMIN_RELAY_SECRET` (the same secret) in the Vercel production environment and redeploy. The next sync, from the cron or from opening the app, goes through it.

*Evidence.* Unit tests: the relay is the one the environment names, with its address as an origin and path; none for a missing or short secret, a non-https address or one with a query; every request of a client goes to the relay with its secret while the credential is as it was and the secret never stands in for the key; the ray named is Garmin's and a refused secret is told from a refused key; the relay passes on a token request, a list and one activity with only the credential and `accept`, gives back status, body, content type and ray and drops the rest, answers 511 without or with a wrong secret and asks Garmin nothing, refuses other paths, look-alike paths and other methods, and answers 502 without the error; a failed sync is left alone for the longer pause and asked again after it, and one that worked for the shorter. The Worker bundles with wrangler (2.3 KiB), and run on Node against Garmin with an invalid key it answers 511 for a wrong secret and Garmin's 401 with its ray for the right one. Not verified: the Worker deployed on Cloudflare, and that Garmin answers a valid key through it from there; the hosted app.

## Amendment (2026-12-11): the relay is deployed and Garmin answers through it

The "Not verified" sentence above is left as it was written. What is now verified:

- The Worker is deployed to the owner's own Cloudflare account. With its secret set, the token exchange, the activity list and one activity's detail made through it were each answered 200 by Garmin, observed in `wrangler tail` while the app synced because the owner opened it on 2026-12-11. Without the secret the Worker answers 511, as the unit tests say it does.
- `GARMIN_RELAY_URL` and `GARMIN_RELAY_SECRET` are set in the Vercel production environment, and production was redeployed. The secret is not written here or in the repository.

Not observed: a run of the cron's daily sync through the relay (the one watched was the sync made on opening the app), and how long Garmin goes on answering the key and the relay.

## Amendment (2026-12-16): the workout's name and steps, the kind of each split, and the title are kept

The owner decided that the names of workouts are kept ("Keep workout names"), where the rules above said no names, so that what a run or a ride was can be read from what the athlete did and not guessed from a label the app does not hold. What changed, and what did not:

- **Kept.** The title of an activity (`activityName`, plain text of at most 80 characters, control characters and line breaks removed) and, for a run or a ride made from a workout, the workout's name, sport and steps (`summary.workout`: each step's role, what ends it and what it aims at; a repeat is a step that names the step it returns to and the number of repeats). The kind of each split Garmin summarises (`splitType`: `INTERVAL_ACTIVE`, `INTERVAL_WARMUP`, `INTERVAL_REST`, `INTERVAL_RECOVERY`, `INTERVAL_COOLDOWN`, `RWD_RUN`) with the number of splits it covers (`noOfSplits`). The names and notes of the steps, the description, the place and the coordinates are still dropped.
- **Where it comes from.** `GET /activity-service/activity/{id}/workouts`, which the Personal API lists as the workout performed during an activity, with its name and steps; an empty list when the activity was not made from one. The activity's detail returns split summaries and not each lap: one entry for all the splits of a kind, with how many it covers. Runna sends its workouts to Garmin Connect as structured workouts, so a run started from the watch should return its Runna workout; that is not yet observed for the owner's runs. The Personal API has no endpoint for workouts that are scheduled and not yet done, so next week's sessions are still what the athlete says.
- **How it is asked.** One more request for each new run or ride, within the same newest 40 of a run as the detail. A refusal or a limit on this request ends it for the rest of the run, and the sync is still ok, with `workouts:404` or `workouts` named; any other failure ends the run as it does for the detail. A scheduled run (not one made because the app was opened) also reads the workout of up to 12 earlier runs and rides of the last 60 days, newest first, until each has been read once: a row is marked `workoutRead` when asked, whether or not it had a workout.
- **What the coach is given.** The workout's name goes with the other training figures. What a run was (`run-kind.ts`) is read from the heart as well as from the steps, so it goes with the heart figures, with health consent. The free-text title is not sent to the model: it is the athlete's own words and can name other people. The athlete can still see it in the app.
- **The relay.** The Worker passes on a fourth path, `/activity-service/activity/{id}/workouts`. Until the owner deploys it (`npx wrangler deploy --config garmin-relay/wrangler.toml` from `apps/web`) the relay answers 404 to it, the sync names `workouts:404` and goes on without workouts, and nothing else changes.
- **No migration.** The summary is JSONB with a size bound of 64 KB, which the sync keeps to (60,000 bytes); a workout that would not fit is dropped and the mark kept.

