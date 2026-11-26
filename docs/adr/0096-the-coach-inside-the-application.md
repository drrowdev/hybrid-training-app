# ADR 0096: The coach runs inside the application

Date: 2026-11-26
Status: Accepted. Migration 0175 is applied to production (2026-11-26) and the Coach page reads real data. The coach is off until the
owner turns it on in Settings, and the model is not reachable until `COACH_AZURE_BASE_URL` and `COACH_AZURE_API_KEY` are set in Vercel.

## Why

The coach works (ADR 0093 to 0095), but only from scripts: the owner downloads an export, runs a command against
files on his machine, and reads the result in a terminal. The roadmap the coach keeps, what the athlete has told it
and what it has spent live in a local folder. A built-in coach needs those in the database, and needs the weekly
note to be written by the application from the athlete's own record, once a week, within a limit on what it may cost.

## Decision

**Two tables, written only by the server.** `coach_state` holds, for one athlete, what they have told the coach
(`intake`), the accepted roadmap it carries forward each week (`roadmap`, with what it said of it) and the one choice
to share their training data with the model provider (`shared`). `coach_runs` holds each time the coach was asked to
write a note: running, done or failed, the note, and what the call cost. As for the Garmin tables (ADR 0090), the
athlete can read and erase their own rows and nothing else; a signed-in user cannot change the roadmap, mark a note
done or hide a cost. `coach_finish_note` writes a finished note and the roadmap revision it was written with in one
transaction, callable by the service role alone, so that a week is never carried forward without its note or noted
without being carried forward. Schema discipline (plan 6.8): `intake` and `roadmap` are JSONB because nothing outside
the engine reads their fields; `shared` is a top-level column because it is a choice the athlete can see and change.
Rollback refuses while either table holds rows.

**The week is carried forward by code and written up by the coach.** `writeWeekNote` carries the roadmap forward from
what the athlete did (the same patch the scripts keep with `--keep`), has the model write the note from the weekly
brief (ADR 0095), and returns the note and the new roadmap. It keeps nothing itself. `runWeekNote` claims the day first,
so that two requests do not both ask the model (one note a day that is running or done, enforced by a partial unique
index); a claim that comes to nothing is given up; a failure is kept as a short code with what the call cost; and the
note and roadmap are kept together or not at all. A run lost with its function is failed after 20 minutes so that the day
can be tried again. Whether runs are held by someone else (his are Runna's) is read from the intake and not passed as a
flag.

**One choice to share, for the lot.** The owner is the only user. The consent the scripts take as `--consent --garmin`
is one setting, `coach_state.shared`: when it is off the coach asks the model nothing and carries nothing forward; when
it is on, everything the coach is given may go, health and watch alike, as the scripts send it with both flags. This
settles a finding of ADR 0095, that minutes by modality in the always-sent training tier are fused from the watch and so
reached the model without the Garmin consent: with one choice there is nothing to recompute per source. The per-source
consent ledger of ADR 0088 stays in the schema and is not used here. Whoever else uses the application later needs the
per-source version, which is a new decision.

**A month's cap, kept in the runs.** The provider asks a ledger for the spend of a day against a cap. The ledger is the
stored runs, answering with the month the day falls in, so the cap is a month's and holds across restarts and across
functions. A call is refused before it is made when the month's spend plus the call's worst case would pass it. The
default is $5 and `COACH_MONTHLY_CAP_USD` names another. A note is written at the routine tier (about a quarter of the
plan tier's price per token); a failed call still costs what it cost and is counted.

**Read with the athlete's own client.** The export the coach reads is the personal export (`buildPersonalExport`, lifted
unchanged out of `GET /api/me/export` and pinned by its contract test), which relies on row-level security to scope every
read to the athlete. The coach runs from the athlete's session and not from a scheduled job with an admin client, which
would have to filter every table by user itself.

## The page

**A Coach tab, shown only where there is a coach.** The tab sits between Programs and Stats (More on a phone) and is an
option of the shell: the layout shows it when the athlete has a `coach_state` row, with a dot while their newest note has not been opened. It is a conversation: the week's note arrives
as a message, with what the athlete did against the plan, the weeks ahead against what they were, the questions it asks and
one suggestion; the season sits beside it, under it on a phone, as the weekly volume over the phases with the events along
it; one field writes to the coach. A card on Today carries the first sentence of a note not yet read.

**The switch to share is in Settings and nowhere else.** It sits with the month's spend. The Coach tab shows a card with
a link to Settings when the coach is off and never a control, so nothing about sharing stays on screen while the athlete
reads. The page shows no provider or region, no narration of what the coach is doing, and no reassurance about what did
not change.

**Built against sample data first.** `/dev/coach-preview` renders every state from fixtures (development and the CI
browser run; a 404 on a deploy). Motion is CSS only and stops for a reader who asked for less. Unit tests cover the view
logic and the states; browser tests cover answering a question, previewing and applying a change, a change that cannot be
applied, the coach being off, and the 44 px touch floor.

**On real data.** `/app/coach` reads the athlete's own rows (state, the finished notes, the newest run, the month's spend) with
their own client, and the page model (`page-model.ts`, pure and tested) turns them into what is drawn: the newest note, up to
six earlier ones, the season from the kept roadmap, and a line for a failed run or a reached limit. Writing a note is
`POST /api/coach/note`; the browser is told what happened and never the note, which it reads back from where it is kept. A
request that is not shared, not configured or failed is one line on the page. While a run is open the page asks for what the
coach has kept every six seconds, so a note written from another device arrives without a reload. The note records the latest
complete week, by modality, so the page draws it as bars rather than the coach repeating the minutes.

**What the athlete has read is a cookie, not a table.** `coach_seen` and `coach_dismissed` (httpOnly, `/app`, a year) are
read on the server, so the tab's dot and the first reveal of a note are right on the first paint. A second device shows the
note as new, which is no harm for one athlete. A coach that is not there, or a database not migrated yet (this repository
deploys the application first), takes nothing else with it: the summary read returns nothing on any error.

**Settings.** The switch and the month's spend sit above the hub; it saves through a server action that changes a row only
if the athlete has one, and the month's limit is `COACH_MONTHLY_CAP_USD` (default $5).

**Import.** `pnpm --filter @hta/web coach:import <intake> <roadmap-state>` moves the intake and the roadmap kept in files into
`coach_state`. It is a dry run unless `--write`, leaves the choice to share off, and refuses a coach that already holds a
roadmap or intake unless `--replace`.

**A limit to watch.** Each weekly note adds a revision to the stored roadmap (about 70 KB on the owner's), and the column is
capped at 4 MB: at weekly notes that is about a year. Trimming old revisions is not built.

## The reply

**No new table.** A reply reuses `coach_memory` and `coach_proposals` (ADR 0088, migration 0171), written with the athlete's
own client under the policies that already exist. The words are a `statement` (topic `reply`); a reading that changes
nothing is an `observation` (`reply-reading`); the cost is an `action` (`model-call`); a change to confirm is a
`coach_proposals` row holding the tells, what was shown, and the basis it was worked out against. `coach_state` is written
only by the server, and only if its `updated_at` is still the one that was read.

**The model reads the words; code applies them.** `POST /api/coach/tell` checks the text (at most 1,000 characters) and
that a quoted question is one in the stored note, reads it with the routine tier into the closed set of tells
(`tell-interpret.ts`), and applies each in code: the intake changes (`intake`), or the roadmap gets a revision from
`patchRoadmap` against the skeleton before and after (`revision`), or the reply is `none` or `blocked`. The browser is
told only that there is a preview, nothing, a stop or a failure, and reads the preview from where it is kept. An answer
that explains what happened is kept as a note with the weeks it is about; an answer that explains nothing changes nothing.
Replies are sent without the health tier (`granted: false`).

**Apply re-derives.** `POST /api/coach/apply` takes only the proposal id, re-reads the tells from the stored row, derives
them again against the current state, and writes intake and roadmap together in one conditional update. A proposal whose
basis (the head revision plus a hash of the canonical intake; jsonb reorders keys) is no longer the current one is marked
stale and the page says "The plan has changed since. Send it again." A write that loses to another one (a second tab applying the same change) is not decided, so the other's approval stands. Not now rejects it.

**Held back, with the reason said.** A reply that would move or add an event is stopped ("the season has to be redrawn")
with no Apply. A reply is not worked out against a season whose head week is behind the current one: a real run showed the
carry-forward mixing into the preview (400 to 495 minutes), so the reply stops with "A week has gone by since the last note.
Write this week's note first." before the model is asked, and the words stay in the field. An athlete with too little
recorded training is told so rather than crashing the skeleton.

**Spend.** A reply's cost is recorded as it is billed, including a reply that was paid for and then refused or cut short, and `spentInMonth` adds it to the notes', so the monthly limit holds for both.

**Checked.** On the owner's record with the routine tier at medium effort a reply costs about $0.02. The prompt was tuned in
three rounds and checked on phrasings it had not been tuned on: refusals, an injected instruction (no change), Finnish, an
event move (blocked), several changes in one message, and a non-answer ("Dunno"). In a browser against a local stand-in for
the database and the model: a preview and its Apply, Not now, a blocked change, a reading with nothing to change, an answer
to a question, a plan that changed meanwhile, a week behind, the failure and limit lines, the cost counted in Settings,
and the phone. An independent review of the change found six defects, all fixed with a test that fails without the fix: a
reply sent before the first note was written was not drawn, a date the model wrote that is not on the calendar (`2027-13-01`)
was taken as a date and a refused change holding one crashed the preview, the last message was drawn again by every later refresh, a reply paid
for and then cut short was not counted, the newest replies dropped off past twenty, and a lost race could mark an applied
change stale.

## Not built yet

A scheduled run; the first roadmap written in the application and an event move (the season redrawn in the application);
trimming old roadmap revisions.

## Evidence

Migration 0175 was run in a real Postgres engine (PGlite) with the roles Supabase uses: applied twice, malformed runs
refused, one running or done note a day per athlete with a failed one not blocking a retry, the finish function writing
the note and roadmap together and refusing a done run, another athlete's run or a missing state, each athlete reading
only their own rows, no signed-in user writing a row or calling the function, anon reading nothing, erase limited to
one's own rows, and the rollback refusing with rows and removing everything when empty. The same checks are in the RLS
integration suite. The runner is tested on the synthetic athlete with a canned model; the store against an in-memory
stand-in for the client; every mutant tried was caught. On the owner's record the routine tier wrote the week of 24 November
in 26 seconds for $0.05 (the plan tier took about $0.30), with every number in the note in what the coach was given, the
Zercher gap and the swim pace read as before, and no weight written.
