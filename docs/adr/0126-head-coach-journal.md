# 0126. Keep Head Coach decisions in a versioned journal

## 2026-12-30: one selected planner, one calendar

This supersedes the shadow-only UI and automatic reviews below. After
configuration (`HEAD_COACH_ENABLED=1`, `HEAD_COACH_AZURE_ENABLED=1`,
the approved model target, owner and monthly ceiling), the owner can
choose Head Coach or S×C in Settings without a deployment. Configuration
does not select a planner. Missing `definition.planner` means S×C.
The sharing switch and cost ledger are still separate. Neither selection
nor opening, focusing or syncing a page requests an inference. The live
route no longer serves trial, forecast or comparison requests; old
automatic requests are refused. A review needs the explicit review action.

The setting is metadata on the existing journal, not intake, and is never
part of a training brief. A change compares the selection generation the
owner saw and replaces only the journal version the server read. A legacy
request claims a short-lived slot in that document before working, and
releases it in `finally`. Slots overlap for queue handoffs. A switch
conflicting with work in progress must be retried; abandoned slots expire
after ten minutes, longer than the functions run. A queued review from
an earlier selection is stale even after switching back. Head Coach uses
the same compare-and-swap for its decisions and claims, including the
signed-in session insert. No migration or change to access policies.
Drain pre-cutover functions before making selection available.

An unstarted shadow journal stays in `definition.prior` outside the new
conversation. A fresh plan targets the next local Monday and keeps the
athlete's usual days, delegated sports and reminders. Accepted weeks,
including the current week archived by early acceptance of the next,
are read into Today and Plan. No planned row is created. S×C's outstanding
work stays stored but is not offered while inactive. Independently owned
programs, diary results, Garmin sync and booked swims keep their own paths.

The accepted item's server UUID is the native session id. Start checks
the current approval, owner, sharing, local day, booking, limitation,
result and maxes; a retry resumes only that same open log. Actual
sets use catalog movement ids, the approved weight and optional slots.
Text-only accessory instructions remain cues. Timed cardio uses the
session-level log; mixed workouts finish through the strength logger.
On the next record read, only an unambiguous matching log reference for
the same sport and week can link the outcome. An explicit unlink sticks.
Switching back changes visibility, not the diary or either planner's
approved history. The simulation retains its own theme and local record.

### Direct changes to goals

`/api/head-coach/goals` uses the same evidence projection as the live
journal, with source information kept outside the brief. Only unambiguous
reported Coach events, targets and ongoing blocks are editable. The owner
changes one goal by id, not the intake document. Settings events, matches
across both sources and free-text goals are read-only here.

The edit version binds the journal, pending proposal, evidence, Settings
events and exact intake timestamp. `/api/head-coach/limits` uses the same
protocol for weekly time, doubles, dated absences, session limits,
reservations and weekly minutes for sports planned elsewhere. Planning
blockers lead to Availability or Health & limitations without starting
a consultation. A journal lease excludes competing decisions and planner
switches while an intake-only conditional update uses the 0178 timestamp
protocol. A lost update releases the lease with the original proposal.
A successful edit marks an open proposal stale without changing approved training
or requesting a consultation. These are separate writes: after an interrupted
response, refresh rather than replaying the change. An abandoned lease
expires and the normal live read reconciles changed evidence.

### Reading the record and proposals

My profile opens from each Coach section. The goal editor and the
standing-instruction and schedule editors have separate saves. Opening
or cancelling one is not a preference change. A stale or unconfirmed
goal edit needs a fresh read before another save. The conversation draft
stays in the same shell. Shared editors return to the originating profile
section and Coach tab. Dated strength events use Events; an ongoing
strength preference is a standing instruction, not an invented event.
Planner changes require confirmation in Coach settings. Sharing and monthly
spending use the existing Settings controls.

The profile orders goals chronologically. Usual days and sport ownership
are preferences, not a list of programs. Show outside time only for
sports still planned elsewhere; time reserved for training is a separate
commitment. Each applicable sport has its own planner choice. Keep its
preferred days visible when Coach plans it. A scheduled S×C swim appears
on its day in My plan, with its estimate and a return link. Training
notes stay distinct from individually
editable instructions. The journal does not date when each instruction
was saved. An optional `reminderExpiry` associates the saved line with its
last valid local day. Expired instructions follow the same withdrawal
rules as forgotten instructions, including when planning a future week.

My plan (`view=training`), Ask Coach (`view=chat`) and Progress
(`view=results`) share the signed-in shell. Open My plan for an approval
or proposal, otherwise Ask Coach. Explicit links take precedence.
The conversation retains drafts across sections. A reply can lead to a
review; only a separate decision accepts the proposal. The initial
decision covers the season and the first week. A phase range starts
after the preceding milestone or at its first recorded plan week.
The review criterion belongs to the displayed week, not a scheduled call.
Only the display separates exact recorded-workout phrases and groups
of rounded lift loads; unrecognized prose stays in order. Compare the
proposed or approved prescription with its preceding approval, not a
declined proposal. Compare weeks by date and distinguish a same-week
revision. Identical headings open both prescriptions, including exact
working loads, steps and qualifications. The decision reason is shown
only when recorded. With `X-Head-Coach: 2`, stale proposals remain
readable and can be declined or explicitly updated, never accepted.
Older clients do not see stale work as actionable. Approval rechecks
the prescription, comparing each lift's resolved position rather than
the order in which mixed loading positions were assembled.

Progress uses `weekReview` for approved weeks that have started, including
the week archived by an early acceptance. Unmatched activities contribute
to logged time by sport, not to confirmed workout counts. For each goal,
show practice in the last twelve weeks through the athlete's local day.
Compare logged times only at the same distance and reported effort,
with compatible measurement types and recorded conditions. Pool swims
need moving time and matching pool length. Compare sets of the same lift,
load and reps. Show shared comparisons once and keep a target-specific
gap with its goal. Without a pair, use dated goal-distance practice or
the season brief's farthest and longest timed sessions, with each
triathlon leg separate. Avoid a readiness verdict. Without goals the
four full calendar weeks before the athlete's current week use the same weekly
grouping as `performance`. Missing, estimated and untimed work stay
distinct. The training log and Coach's access to history are unchanged.
A started workout can't be marked as skipped. The cardio logger's View in
Coach link targets its approved workout, which offers Resume workout while
the log is open; opening a link never reports a skip or requests a review.

### 2026-12-31: from conversation to a draft

Manual discussion can opt in with `suggestActions: true`. The same
structured answer may suggest one eligible action or none. The model
interprets intent, not a list of trigger words. It answers hypotheticals
as discussion and asks when intent is unclear. An open question takes
precedence. Check the proposed week, including fixed bookings, limitations
and the athlete's time limit, before offering an action. With a pending
draft only an adjustment to that draft is eligible (DC-D5, DC-K4).

`suggestedAction` belongs only to that response, never the journal, GET,
sync or an older client's snapshot. A tap sends `fromDiscussion: true`
on an ordinary manual planning request using the original athlete line,
the displayed journal version and training revision, and the target's
existing days. Check the last exchange and eligibility again before
claiming the journal. This requests a proposal, not approval. Direct
planning shortcuts and answers still use their own calls, without a
routing request. An interrupted send is reconciled against the saved
exchange, not replayed. A lost response can lose the optional shortcut.
Withdrawing the original line excludes both replies and the saved
rationale from conversation recall.

An interactive `X-Head-Coach: 2` discussion can also send `suggestGoal:
true`. The same response can offer one new dated event, target or block
instead of a planning action. The model interprets intent. Use only a
name and optional target quoted in the athlete's message and a full
calendar date present there (ISO or named English month and year).
An unresolved question, conflicting actions or an occupied goal date
precludes a suggestion. The optional `suggestedGoal` is not in the
journal, URL or readback. Review opens the normal editable form with a
fresh goal version. Only Add goal writes; cancellation returns to chat.
Unsupported goals keep their existing editors.

New proposals lead with the decision and trade-off, then the checked
basis. Existing evidence phrases, saved replies and prescription checks
are unchanged. Delegated sports are Coach's to plan. A booked app swim
is a fixed workout, not a second session or an outside program.

## Original shadow journal

**2026-12-27.** Migration 0181. Extends ADRs 0096 and 0124. DC-K4.

The signed-in Coach needs a durable decision history across devices. The
existing memory ledger is append-only and limits entries to 16 KiB. Neither
that stream nor the current roadmap should carry a second planner's state.

One `user_id` binds the journal to Coach ownership and erasure. `version`
identifies the specific journal a device reviewed; every change replaces it
and a stale write affects no rows. `definition` is the versioned JSON document
for the conversation, standing instructions, questions, proposed and accepted
plans, decisions, outcome references and review status. These fields change
together. No separate copy of the raw training export or credentials is kept.
Remove the table if independent shadow coaching is retired. Rollback refuses
a nonempty table; preserve the journal before retiring it.

Read through the signed-in client under RLS. Server writes are scoped to the
verified owner and accept commands, not client-authored journals. A model
response is a proposal, never approval. Neither accepting nor declining a
proposal writes S×C's schedule. Local simulator history is not promoted.

Record access is independent of model availability. The server reports
whether consultations are configured; when they are off it still syncs
records and preserves due reviews without claiming a model request.
The shared brief includes the prior twelve weeks of dated session summaries
and the latest fourteen workouts in detail, supplemented by the last two
recent sessions and last four set records per sport where available. They are views
of the same work, not additional load. The most recent set record per sport
remains available even outside that window. Follow-up retrieval uses both
the open question and the answer. The combined watch and manual brief uses
the Garmin sharing tier under ADR 0096.

The signed-in reader exhausts the history pages or fails the read. A
total matching one page is not evidence of truncation. Keep the cap
check for bounded exports. In the model's context summary, separate
fitness deadlines and ongoing blocks from competition counts, just as
in the detailed goals.

Ongoing goals retain their original block dates without adding a race.
Course distances carry their stated or standard basis. The signed-in
reader uses dated swim profile facts alongside reported intake, keeping
continuous distance separate from total session distance. For endurance
history before the twelve-week window, include the longest duration and
distance per sport in the rest of the last 52 weeks and in earlier years.
These dated examples are background, not current capacity or extra load.
Season proposals should explain how the sports progress together and give
conditional checkpoints, not infer readiness from the event date.

For each new phase the Coach proposes a representative training week
toward its end, separately from the actual workouts and the event itself.
Per-sport frequency, minutes, longest outing and intensity share one
weekly time budget. A checkpoint explains what to observe and when to
change course. These are conditional estimates, never a second schedule.
Use the same per-sport maximum for standing commitments and outside
programmes in remaining example weeks. Show only the uncovered portion
as reserved, and respect delegation. A dated booking or a recorded
session is not a standing commitment.

Check that the example could fit the athlete's usual days (DC-K4).
When the athlete rules out doubles, reserve named outside days once,
then try the remaining sports together on distinct days. A long ride
and a long swim cannot both use the only uncapped day. Count neither
the outside programme twice nor a delegated programme as outside.
Without a stated ban on doubles, check the longest outing against the
available caps without inventing a session count ceiling. The dated
week and the example share the tightest applicable per-session limit,
not a coaching rule. For the example use only limits covering the
remaining phase, starting next week if the phase continues beyond this
week. Leave one-off availability, bookings and absences to dated work.
Keep no placement. A correction replaces only the affected example
and must pass the checks again.

An approved phase can carry through ordinary weekly updates. If a remaining
phase no longer fits the regular calendar or time limits, or misses a current milestone,
the next proposal must address that conflict. The prior approval stays in
place until the athlete decides. Earlier plans without these estimates
still load and retain their original rationale.

An ordinary week need not propose the current block again. Read its
original purpose, checkpoint, evidence weeks and end from the latest
accepted revision within the same remaining season. Do not carry it past
its end or a replacement season. A declined adjustment does not replace
the accepted block.

For a single owner-authorized trial, `HEAD_COACH_AZURE_ENABLED` must be
`0`. `HEAD_COACH_TRIAL_BINDING` is the SHA-256 of the JSON array of the
current scope, record revision and non-null journal version. The authenticated
`trial` command takes no text, plan or budget. Only an unchanged first-plan
journal can claim that version. The claim consumes the authorization before
inference, including on failure. A stale binding cannot start another call.

The provider still enforces the monthly ledger. A separate $0.50 guard
checks the serialized request size and full output allowance before each
send, at conservative EU Sol rates, with no network retries. At most one
correction can follow confirmed usage. The proposal remains pending for
the owner. Remove the binding after the trial.

Only a completed HTTP 200 response from the configured model with
positive input and output counts within the reservation can clear
the meter for a correction. If reported, the total must agree with
those counts. Otherwise the upper charge stays unknown.

## A prospective evaluation after a superseded first trial

`forecast` is a separate, response-only request for the next Monday
on the athlete's local calendar. It cannot rerun the expired week or
select dates, instructions or a model. It requires the original request
and advice with one superseded decision, no active plan, proposal, open
question, subsequent conversation or journal outcomes. The first trial
and normal consultation gates are unchanged.

With ongoing coaching off, bind `HEAD_COACH_TRIAL_BINDING` to the
SHA-256 of the JSON array `["forecast", scope, revision, version, week]`.
Use a fresh owner-scoped read and the current journal version. The
evidence may be newer than the journal: use it without committing a
sync. Keep regular availability, delegation and reminders; leave the
old advice out of the request. Check limitations and reserved time for
the prospective week before claiming the version.

Atomically replace the journal version before inference, keeping the
same definition. This consumes the binding even on failure. There is
no journal write after inference that could discard a paid result.
Only the version and normal spend accounting change. The
same EU endpoint, one-shot proposal, output and cost bounds apply.
Never retry uncertain usage. Retire the binding after the evaluation.

The private owner GET reports `X-Head-Coach-Forecast` only for an
eligible week with the EU target configured and ongoing coaching off.
`bound` means the selector matches this exact snapshot; `unbound`
includes a missing or stale selector. The read does not claim a version,
check provider connectivity, reserve budget or disclose configuration.
The POST repeats the checks against a fresh record.

For any live next-week request, mark the current week as still in
progress. Show its remaining bookings separately from completed work
and the new week's reserved time.

Starting a scheduled swim creates an unfinished session. Keep the
booking on its scheduled day while the linked session is open and
the plan is active. Do not count it as performed training. Drop the
reservation when the workout is skipped or the session is completed
or deleted. The session link stays out of the model brief.

For a booked swim, group main-set distance by prescribed effort in
the pool's own unit. This describes the work already inside the time
reservation. It is not measured effort. Omit the breakdown when the
lengths disagree or the main effort is unknown. Keep the original
title, drills and set instructions out of the brief.

## Matched prospective comparisons

For each of two consecutive prospective weeks, the operator reserves
$1.50 of the $3 experiment budget before binding that week. The server
does not schedule runs or keep a new experiment ledger. With regular
coaching off, the signed-in owner can probe `GET /api/head-coach?comparison=1`.
It returns only `eligible`, `week`, `selector` and the header
`X-Head-Coach-Comparison: bound|unbound`. This read neither checks
provider connectivity nor reserves monthly spend.

Set `HEAD_COACH_TRIAL_BINDING` to that one selector, verify `bound`,
then POST `{}` to the same URL with the app's origin and JSON content
type. The selector binds the comparison, owner scope, evidence revision,
journal version, week, intake and underlying records, not the capture
clock. Recheck on POST and atomically rotate **only** the journal version
before any inference. Clear the selector after the attempt. Never rebind
the same week following a timeout, failure or partial result.

Use the forecast gate, including DC-D5 and DC-K4. Compare only matching
availability, goals, bookings, restrictions and activity records. A run
assigned elsewhere needs existing delegation; remove that ownership on a
copy, keeping preferred days. Both planners get the same dated training
totals, with walking and other time separate. Keep their native details.
Use no previous advice. S×C starts with a fresh baseline, validates a
redrawn season and lays out the week in memory. Neither arm writes a plan,
proposal, decision, calendar entry or workout.

Both arms share the route deadline and monthly accounting. EU Sol only:
$0.50 for Head Coach and $1 for S×C including corrections. Check the
complete UTF-8 wire bound before each send. Unconfirmed usage stops
further sends; an already in-flight request can finish. HTTP 200 reports
`complete`, `partial` or `failed`, not acceptance. Each arm reports
`attempts`, `upperMicros` (null if unknown), and its proposal or failure.
Keep the full reservation on uncertainty. The two-week limit is enforced
by the operator's two reservations and exact one-use selectors.

## One historical comparison instead of the second prospective week

The owner replaced the remaining prospective comparison with one replay.
Reserve **$3 for this replay only**, including corrections: $1.10 for
Head Coach (two sends) and $1.90 for S×C (three sends). Keep the EU Sol
target, identity checks, 120,000 input bound per send, monthly ledger,
deadline and stop on uncertain usage. The ordinary trial and prospective
limits do not change. This is not authorization for another future run.

Use `GET /api/head-coach?comparison=historical&cutoff=YYYY-MM-DDTHH:mm:ss.sssZ`
with each key exactly once, in either order, and no other parameters.
For GET and POST, validate the values after one URL decoding pass:
Next can serialize `:` as `%3A`. The cutoff must still match the exact
UTC form above; double encoding is invalid. The instant must precede
the request in the same UTC billing month. Its local day and today's must
also fall in that month, and its next Monday must start the week now
underway. Check the real journal against today's record first, including
the superseded trial's date, DC-D5 and DC-K4. Start afresh at the cutoff
with regular availability and delegation, not the trial's conversations,
decisions or advice. Recheck constraints there.

Both arms use one historical projection. Exclude later sessions, logs,
observations and max updates. Use watch start plus duration, not the
refresh timestamp. A booking on an existing active plan linked to a
session performed later is scheduled again without that link or result.
Omit other completed bookings. An edited record is not a version history.

GET adds `cutoff` and `fingerprint` to the comparison metadata. Before
binding, independently run `readHeadCoachRecord` on the private frozen
tables with the original intake, `new Date(cutoff)` and `"historical"`.
Compare `historicalFingerprint(source, intake)` with GET. It covers the
instant, original intake and narrow tables, including exercise order,
profile, limitations and issued bookings, not swim revision counters.
**Do not bind on missing evidence or any mismatch.** This check is the
operator's; never upload the export or substitute current facts.

The separate selector binds that fingerprint, cutoff, protocol and caps,
live owner scope, revision, journal version and planning inputs. Recheck
`bound` and POST `{}` once to the identical URL, same origin and JSON
only. POST repeats both reads before the same atomic version claim. Only
that version and normal cost accounting can change. Remove the binding
after the attempt, including on failure or timeout.

## One prospective comparison of the revised Head Coach

`revision/v1` is a separate, single-use authorization for the planning
week starting 2027-01-04, only while that is the next local week. Accept
only `GET /api/head-coach?comparison=revision` and a same-origin JSON
`POST {}` to that exact route. No date, cutoff, record or budget comes
from the caller. Use the ordinary prospective eligibility, owner, sharing,
matching and limitation checks (DC-D5, DC-K4), with ongoing coaching off.

Bind the protocol version, authorized week, arm limits and attempt counts
to the current owner scope, journal version, evidence, intake and planning
inputs. Recompute on POST and rotate the journal version before either
arm sends. Retire this binding after the one attempt, including on failure.
Do not rebind this week or either prior comparison. No plan is persisted.

Reserve at most $3 total: $1.10 for Head Coach (two sends) and $1.90
for S×C (three sends), including corrections. Keep the same input bound,
monthly ledger, deadline and stop on uncertain usage. The historical
selector, original prospective selector and ordinary caps are unchanged.

## Constraining and correcting a proposal

Send one strict JSON schema in Responses `text.format`, not in the
instructions. Use closed objects, required nullable fields and shared
definitions. Keep the ordered milestones alongside the revision, not
inside it: only a season replacement changes the carried phases. This
keeps both workouts and outlooks within five object levels. Zod checks
dates, lengths and numeric bounds independently of Azure; the schedule
checks still require every dated goal and enforce the athlete's limits.
The on-device grammar stays inline. Count the format in the reservation;
a rejected format never authorizes another send or a downgrade.

Azure does not enforce string lengths or numeric bounds. Copy character
limits and inclusive or exclusive numeric bounds into field descriptions
before omitting unsupported schema keywords. Skip implicit safe-integer
limits. Name known bridge terms in a correction of the affected example
week: `maxStepMinutes` must exceed zero; `easierWeeks` can be zero. Use
null when there is no specific increase. Never infer a step from a bad
value or include rejected values in the diagnostic.
If only the season comparison or path is invalid, correct `seasonReview`
with the existing decision as its only option, including on a question.
Keep the week, message and question in memory and recheck the decision
against the reconstructed response. An overlong question or block
progression can likewise be corrected alone.

Keep a readable draft only in memory. When a fault is isolated, ask for
just the lift step, step times, purpose, example week or phase in a closed
object. A known lift selection stays fixed. Only the application chooses
where that correction goes. In `repairContext` include checked calendar
bounds, sport codes, time constraints and the affected step order, not
draft prose. Message-only corrections also receive the locked minutes
and lift choices by index into `strengthChoices.continue`, or the source
and destination of each move. Check single whole-minute cues against their time slots.
Multiple component times are hints, not the elapsed time of a repeat.
Recheck the reconstructed answer in full before preview. Request a
complete replacement only for unreadable or
inseparable failures. In either case send the original evidence and
bounded feedback, never the rejected draft. Malformed model text is a
format error, not permission to replay a failed provider request.
Do not start a correction without the same runway as a season rewrite.

Use the commitment review's diagnostic pattern: record the attempt, issue
count and a short list of known fields and codes. A comparison keeps these
in its response even when a later guard stops the correction. No raw keys,
values, exception text or draft content in diagnostics. A meter refusal is
not a connection failure or a billable attempt. The monthly and per-arm
limits, evidence sharing, one-correction rule and approval gates stand.

## Accounting for work and pauses

The model declares the intended new sports in calendar order. Compare
that list, including repetitions, to the workouts. Show the schedule
from the workouts, not a second model-written timetable. Reserve the
block progression for the adaptation, technique, terrain, intensity and
block length; the calendar owns sport and weekday assignments. Name
the week's proposed, paused, recorded and committed sports naturally
in the trade-off and progression. Check the structured work and pauses
first: naming a paused sport or reserved time does not add a workout.
The observation in `why` can also refer to
a previous sport selected by `basedOn`. Each date and sport must resolve
to one workout; never choose between two same-day recordings. Keep these
references internal, not a list appended to the athlete's reply.
The `why` clause can use `{{key}}` from `figures` for a referenced
workout. Share the figure-expansion primitive with S×C. Resolve only
whole, unique tokens from this brief and check the final length. The
app supplies the date, measured duration and distance, and reported
workout effort when known. A span between sets is an estimate. Never
substitute a set rating for the athlete's workout effort.

Recall's broad prefix matches are not evidence of a scheduling claim.
Use whole sport terms. When the week includes a main lift, reserve its
prescription for the workout, including set and rep guidance that
doesn't name the lift. A reference supports discussion of the sport,
not a second prescription. Apply the same rule to the observation and
trade-off: even a historical set or rep mention needs a message-only
correction to qualitative language about effort or technique. Never
change the selected dose or silently remove part of the reply.
Questions and keep decisions can still use ordinary text. `followUp` signals a
prerequisite, not punctuation in a sentence.

These checks cannot establish the truth of a narrative, recognise
every paraphrase or resolve times hidden in ambiguous interval prose.
Reject absolute mass units in workout text regardless of the exercise
label. Keep accessory work at relative effort.

For the week and each newly estimated phase, require a reason for
deliberate rest or an omitted, available A/B goal sport. A scheduled
sport cannot also be paused. Account for already recorded, booked and
outside work, the days still open and the time still available. Giving
Coach ownership of an outside sport removes its outside coverage. One-off
bookings do not cover later phases. Put reasons in the existing block
and phase explanations. This isn't a minimum dose or a change to an
approved plan (DC-K4). A prerequisite question belongs in a standalone
clarification, not alongside a new draft. The one-shot path still needs
a complete, unconditional proposal.

Offline replay from `apps/web`: `pnpm exec tsx scripts/head-coach-replay.ts <folder> steady`
(or `hard` / `partial`). Save each synthetic reply as `<key>.reply.json`
beside its request and rerun. The key binds the exact request bytes.
Question turns report booked time separately, with no planned duration
or longest run. A proposal with no new workouts can still include bookings.
A proposal accompanied by an optional question counts as a proposed
week, retains the question and continues the replay.

## Editing only the requested work

Give editable workouts references local to the version being reviewed.
Use the pending week when present, otherwise the approval. Omit fixed,
elapsed, skipped and completed work. A date-only response contains
`moves` (references and destination days) and `reassess` for the new
ordering. Ask for a workout-based criterion, not a weekday. Validate
it like a full edit rather than copying or rewriting old review prose.
Even the first pending draft can be
moved if its own season still fits. Retain its proposed phases without
marking them approved or requiring a `seasonReview` of a nonexistent
approval. A performance answer cannot use moves. The application copies
those sessions, including their load, and compares them again after
validation. A broader edit must name every replaced or removed reference
and explain the change.
Only replacements and additions go in the model's week. Copy everything
else from the source. Show changes from the actual before and after
workouts, not a model claim. The complete merged week must fit the same
calendar, safety and time checks, and still needs approval (DC-K4).

## Counting reserved time

Use the same weekly calculation as the existing planner. For each
sport count the greater of the work already accounted for (observed,
booked and newly proposed), the athlete's outside-program minutes, and
the sum of commitments the athlete marked fixed. Do not add a booked
swim on top of a weekly swimming commitment. A regular preference
without a fixed commitment does not reserve time. A missing duration
stays unknown. Delegation releases the outside program's reservation,
not a separate fixed commitment. Only the same sport can use its
reserved minutes; no day or completed workout is inferred.

The signed-in athlete can withdraw delegation and edit reminders
even when an outside sport's time is unknown. Save only selections
for current outside programmes. Missing time is a planning constraint,
not a reason to prevent preference changes.

## Main lift weights

The model names main lifts from the maxes marked loadable (external-load
compound movements with a saved max in kilograms). Code sets sets, reps,
percent and weight from the saved max; nothing tests a max. Choose
continue, repeat or lighter independently for each lift, consistently
across its sessions. Continue uses the earned step; repeat uses the
previous working step; lighter leaves the earned step unused. A lift
advances only when each session prescribing it has its own logged or
confirmed result showing at least the minimum sets, reps and weight.
A missed or unverified lift does not hold another lift back. A record
never counts for two sessions. Keep the common week position for earlier
approvals, with optional `byLift` positions only for mixed weeks.
A name shared by two saved maxes is not loaded, nor is a max
so small that the lighter week rounds to nothing. `lifts` and `loading` are optional,
so earlier journals read unchanged. Other work stays prescribed by effort.

The signed-in model's response schema lists lift choices separately
from the brief. Apply the same identity removal to both, including
corrections. Resolve a unique shared label back to the original lift
locally. If two names coincide after removal, keep the reported maxes
as context without offering either as a load choice.

Use the same comparison as S×C for a particular movement and rep count:
give the latest measured load, and compare it with an earlier date at
the same set RPE only when both ratings exist. `previousStep` is the
prior wave position; `previous` is only a comparable observation. A
new step can reduce the weight. `lastExposure` retains the actual work
even when its reps differ from the next working prescription. Compare
its final set only with the same reps and set effort. Count consecutive
lighter prescriptions per lift, not elapsed weeks or inferred completions.
When continuing lighter work, ask for an observable condition for
resuming versus holding in `reassess`, not a mandatory progression date.
Keep the detailed sets
and workout effort separately. The record lacks the full export's set
roles and load frames, so do not manufacture a maximum or a trend from
them. Render the selected action, its basis and the rounded dose from
the same calculation as the workout.

Required rests must leave time for the work in both the lift's timed
slot and the whole workout, including other explicit elapsed steps.
Count rests between required sets, never after the last set. A timing
conflict can correct only the rest interval, not the load or exercise.
S×C's shared estimated seconds per set is a guess: flag an estimated
overrun but never reject or reduce a workout on that basis.

### Choosing sets within the wave

A free-text cue could contradict the prescribed load, and a second
model decision about fixed versus ranged sets could invalidate the
whole plan. Instead select the exercise, rest in seconds and a check
on rep speed, range, position, symmetry or a model-selected RPE ceiling.
Use comparable sets and feedback; without them acknowledge the gap
and choose a technique check. The app alone renders the selected
wave's bounds and asks about another set only for a range. Reject a
named main lift prescribed in a text step. Accessory work remains text.

For a main lift, a workout purpose can state a qualitative aim in plain
text or refer to a technique cue selected in that same workout. Render
the aim from that cue before returning the usual text purpose. A numeric
effort ceiling is not a technique cue. Don't guess whether a modifier of
“reps” is a quality or a count. Ask for just the purpose, offering only
the workout's selected technique checks alongside plain text. Leave the
steps, timings and dose locked. This option does not extend to `why`,
`tradeoff` or `progression`; keep those at sport level even when citing
past work. A verified measurement still comes from `figures`.

Check new weekly pause, rest, reassessment, revision and edit reasons
as well as progression, workout purposes and sibling steps. An absolute
weight or a competing set or rep count for a saved lift calls for a
correction of that field alone. Keep technique and effort checks. Match
whole shared or original exercise labels, excluding longer recorded
accessory names without ignoring the rest of the instruction.

Recognising a conflict is not permission to load a movement. Only a
unique lift label, optionally with numeric notation, can turn a text
step into a structured lift in a strength or HYROX workout with room
for it. Ambiguous prose and duplicate mentions get text-only repairs.
Keep the existing single correction and recheck the entire proposal;
never send the rejected text or rewrite a prior approval (DC-K4).

Convert the step in place to text before returning the proposal. This
keeps timed steps aligned and carries guidance into approval, transfer
and later review without changing old trials, journals or browser
readers. The condition is advice, not another progression gate (DC-K4).
Synthetic replies exercise missing evidence and a timed two-lift HYROX
session; they verify delivery, not the quality of model judgement.

## The training record view

My record and the first-plan card label `blockThrough` as a fitness block.
A dated `targetOnly` goal is a fitness deadline, not an event. A goal
without a date shows no date. My record
lists the stated session limits and absences, and the maxes `loadableMaxes`
returns, so it shows exactly the maxes that can be loaded. It reads only the
evidence already in the record and edits nothing; the live view links to the
training maxes settings.

## Reviewing a return to training

Older outcomes in the four-week review keep their prescribed purpose and
steps. The last twelve planning notes within the training history window
are historical context, not instructions. Only unambiguous requests tied
to accepted decisions qualify; withdrawn replies stay out.

When the last loading week was completed but the next prescription is
not for the following week, its completion alone no longer selects the
next dose. The Coach sees the calculated loads and must choose whether
to continue the wave, repeat the previous week or propose a lighter week.
A gap between prescriptions is not proof of inactivity. A max's source
and local record update date, when known, are not proof of a recent test.
For a new week the Coach can ask for missing information before proposing
any workouts. A question can carry that week's availability until the
athlete answers. It does not change the approved week or regular days.
While a proposal for that week is open, its days take precedence.
An explicit change to usual days replaces the selection; changing
only a reminder does not. Discussion never sets planning days.

The brief distinguishes scheduled events before the requested week from
recent events. A prior event in the training window is unconfirmed unless
marked complete in the athlete's record. Neither a calendar entry nor a
completion flag adds work to the log, establishes a result or indicates
recovery. Fitness deadlines remain season milestones, never races.

## What a review may keep

An automatic review waits for a prerequisite question or proposal to be resolved
before claiming the journal or contacting the provider. A review can keep
an existing week, including a proposal awaiting the athlete's decision.
It cannot keep a missing week, an outdated season or remaining work over
the athlete's weekly limit. The same availability, booking and dated
session limits apply to keeping remaining work as to proposing it.
Ask for the missing information or propose
the week instead. Elapsed prescriptions without confirmed results remain
available for comparison, separate from work that can still be done.

A separate, optional performance question can accompany unconditional
work in other sports. It identifies one recorded workout by local date
and sport, never a source identifier. A reference must be unambiguous
and not already answered. Retain the question through approval; the
athlete can answer before or afterwards. The answer may keep the work
or propose an edit scoped to that sport without displacing the others.
A later prerequisite takes precedence. Plain questions still require
no proposal, and a one-shot request never carries an investigation.

An answer belongs to the week of the question. Even if no workouts
remain editable, the coach may propose adding that sport on an open
day. Keep elapsed, skipped and matched work with its record. Never
use the answer to reset a block or replace a season (DC-K4).

Record the answer as discussion if the week has passed, a different
week is awaiting approval, or the live record no longer identifies
one performance. Do the same if planning is blocked, the goals or
season need review, or the other sports no longer fit. A performance
answer never clears a review already due, even when it proposes an
edit. The separate review remains available after the athlete accepts
or declines that edit.

Withdrawal affects recall, not the journal of past decisions. Omit the
reply to a withdrawn message from the brief, including any copy saved as
the decision rationale. When a corrected answer is withdrawn, earlier
answers to that question stay out of recent chat as well as answer recall.
If the athlete later gives the same answer to the same question in
the same week, use the new exchange only. Match replies in journal
order; when older entries cannot be paired, keep ambiguous withdrawn
answers out. Saving a reply again restores only the selected message.

Keep a draft reply through a refresh of the same open question, but
never transfer it to a new one, even if the wording repeats. A draft
workout note belongs to the confirmed sources, not just the prescription.
Changing the match starts a new note. Neither draft enters the journal
before the athlete submits it.

If a manual message loses its response, use the normal signed-in
readback, including the existing review-in-progress refresh. A claim
alone is not a reply. Clear the unchanged composer only for the exact
new exchange in the same owner's journal and evidence revision, with
the same action, week and selected planning days. Keep an ambiguous
draft for inspection after a successful read. Never resend automatically.
This does not authorize a trial retry or infer a provider charge.

If the connection also drops during readback, hide the record and keep
the composer in memory until the same owner reconnects. A refresh may
sync changed evidence but does not request a consultation. Reconcile the
interrupted exchange only after a successful read. Discard the draft if
access is refused or the owner changes. Nothing is saved in browser storage.

For each eligible main lift the brief also keeps the last four sessions
within those twelve weeks containing that exact exercise, across sports.
Keep at least the last two when available even if older. The two latest
results can be identical after very different training histories, even
before the first approved week. A session already in
the detailed history appears there only once. Before an unmatched lift,
Today can show the sets from its most recent earlier training date.
These are dated measurements, not substitutes for a missing load or
proof that the athlete can progress.

Only the model brief counts consecutive identical sets together (`n`).
Different exercise, reps, load, effort, time, distance or missing values
start a new row. The journal, load progression and workout display still
use the individual observations.

## Missed workouts

A block or season change can cite a week with a reported skip even
when nothing was logged. A skip is evidence of a missed prescription,
not training. An unreported workout or a withdrawn skip cannot support
the change. Use the date of the approved workout, not the reporting date.

An athlete can mark an approved workout as skipped on or after its
local day, including in a past week. The optional journal entry holds
the workout reference and an optional reason. It is not a result, a
watch match or evidence of effort. The workout stays in the approved
plan but reserves no time. Marking or undoing a skip makes any open
proposal stale and leaves the training due for review.
Undo before matching a late result; unlink before reporting a skip.
The model sees the prescription and reason, not the reference.

A confirmed link can hold an athlete's workout note. It accompanies the
measured results only while the link resolves to one workout. If a later
sync splits the sources, the note remains visible to the athlete for
review, but is not presented as feedback on either result. Check for a
split across the entire observed record before filtering by sport or
week. A single corrected result can still match by source. Unlinking
removes the note after confirmation. It does not edit any underlying
measurement, imply an effort rating or start a model call.

Beyond the four most recent archived weeks, a question or planning
decision can retrieve up to three relevant workout notes or reported
skips. Use the current journal and recheck the result against today's
record. Include the date and observed summary for a match. A skip
has a prescription and optional reason, never an observed result.
A correction, unlink or undo takes effect on the next request.

Manual plans, automatic reviews and planning follow-ups also look up the
sports in play, without needing the athlete to ask about them. As in
S×C's review history, select across relevant families before filling
the remaining slots. Prefer evidence about combinations, including other
sports recorded on the same or adjacent dates. Those dates do not prove
an order, an interval or a cause. Keep the best direct lookup and return
the selection in journal order. Older discussion statements and answered
questions each retain their own three slots and withdrawal filters.
This is lexical and record-based selection, not semantic search. A
discussion alone still looks up only what was asked.

## Workout rehearsal in the local simulator

The simulator keeps an unfinished workout beside the journal in browser
storage, never inside it, so it is not sent to the model or the signed-in
app. It holds what was typed, checked steps and the time a rest ends. It
becomes a result only on Save, with entered actual minutes and only the
logged sets; missing weight and effort stay unknown. A tab whose copy is
out of date cannot write. This adds no signed-in workout logging.

## Comparing endurance sessions

The watch projection selects moving duration, pool length, elevation
gain and average power individually, alongside the existing effort
rating. Keep moving time separate from recorded time; only the latter
counts towards weekly time. Compare pool swims by course length and
keep open water separate. A ride can include measured average watts,
not normalized power in their place. An absent measurement is unknown.
The brief carries these facts with the session in recent weeks,
matched outcomes and older endurance examples, without a route or
heart-rate fields.

On runs and rides, reuse the split-based interval criteria in `run-kind`.
Read only the split type, count, duration and distance for activities
with work splits. Read those fields in batches up to the importer's
limit, never the whole lap payload. Report work totals only for a
known repeat count with recovery and complete measurements in that
unit. A split pattern does not establish effort. A missing pattern
does not establish an easy workout, and a programmed repeat is not
evidence it was performed.

Keep one measured recovery or rest duration separate from timed work
when both fit the recording. Do not add potentially overlapping recovery
summaries, estimate rest from the remainder or count it as more training.
Reject a work distance above a known recording total, as for duration.
Recovery seconds affect the server's evidence revision and the model
brief. Keep the existing interval fields on browser reads and command
responses so an already-open tab can continue reading its journal.

Completed Quick HYROX circuits and runs with stations have a single
cardio log. The Head Coach reads the format tag and the corresponding
timed block together to recognise mixed work, never the workout title
or prescribed station targets. A plain run or row stays separate.
Watch classification rules still take precedence. One mixed workout
does not establish how many reps or how much load the athlete performed.

## Workout effort and set ratings

The session completion function in migration 0148 can fill `session_rpe`
with a load-weighted average of rated sets, including warm-ups. The stored
value has no source flag. If those inputs are present, keep the fallback
value as `unverifiedLogRpe` and leave workout effort unknown. A separate
watch rating or athlete response still supplies workout effort. Individual
working-set ratings remain attached to the sets.

The same completion routine can store the interval between the first
and last non-skipped set as the session duration. With two or more
such sets and no paired watch, flag a positive log duration as
`mayBeSetSpan`. The record cannot distinguish an edited duration from
that interval. Keep the logged minutes in weekly arithmetic, mark the
time and totals as estimates, and do not infer that a workout was cut
short. Watch durations take precedence; unknown time stays unknown.

## Event priority and targets

Carry only priorities and expected durations explicitly reported in the
intake. The previous planner's date-order priorities and assumed cycling
speed are not athlete statements. A saved event can contribute its own
priority and structured targets, kept separate from the intake and from
results. Match by date, name and compatible sport. When the sources
conflict, the Coach can ask rather than treating a default as a decision.
No event notes, result details or arbitrary lift names are selected.

An athlete-confirmed activity result in the intake is distinct from
the saved event's free-form result. Recheck the associated recording
before using its corrected sport or result. Attach the competition
flag, stated finish and ordered split times to that workout, without
its source identifier, free-form details or an extra dose of training.
Only a reported competition finish matching the event's local day,
sport and name resolves an otherwise unknown finish. Keep recent
reports and the two latest competitions per sport available in the
detailed history, outside weekly totals when older.

Interactive planning can ask before a first week, a new week or a
replacement for an approved week. A manual request can open a standalone
question only when no proposal or question is pending. It carries the
selected days for that week only. An answer can leave the approval in
place or lead to a draft for review. The one-shot trial still requires a
proposal, since there is no follow-up consultation under that authorization.

When effort stays unexpectedly high after easing off, apply the same
investigation principle as S×C: check intent, format, recorded effort
and the athlete's latest explanation. Ask only for a missing fact that
would change a specific decision. Do not repeat an answered question or
prescribe a workout to find out instead.

My record shows the stated expected time and saved event targets. If
the priorities differ, it names both sources. The signed-in view links
to Events for edits to the event record.

## Planning preflight

Check the existing limitation and weekly time gates against the target
week before claiming the journal. An automatic review that cannot plan
syncs the new evidence and stays due. A direct planning request returns
422 with the reason, not a provider error or a copy of the record.
If completed training and unavoidable commitments together already
exceed the athlete's limit, show the total and limit before inference.
A recorded overrun alone still permits removing remaining sessions.
At the limit a reserved sport can still use its own time.
Discussion does not prescribe work and remains available when enabled.
The preview's blanket limitation gate is stricter than DC-D5; this
changes when the check runs, not what training it allows.

Today and Training check the remaining approved work against the
current record even when no result arrived and coaching is off. A
conflict warns without scheduling a consultation or changing the plan.
Elapsed, skipped and already observed work is not rescheduled.

If the remaining signed-in week or a phase example no longer fits,
offer the same review as for a goal change. Use the decision about
whether the approved week can be kept. Do not mark new results,
start a consultation on sync or offer to revise an elapsed week.

Roll out the optional `approvedGoals` journal reader before the writer.
It preserves a later approval's goal basis across unrelated edits.
The reader alone does not infer the goals of an earlier approval.

## What the approved season was for

On acceptance, keep the goals used for that week and beyond once in the
journal, separate from the model's proposal. Compare remaining goals
without regard to order. Replacing or removing an event, changing a
priority, target or course, or changing between an event and a fitness
deadline can invalidate a season even when its milestone dates still fit.
Label the former goals as previous, withhold the old block as guidance,
and require new phases before the old season can be replaced. A goal
edit alone offers review without starting a consultation. Declining
leaves the approved plan and its original goals intact.

Past events and elapsed fitness deadlines drop out on both sides.
An ongoing goal stays in the brief and the approval after its first
block ends. Passing that date alone does not require a new season,
but removing or changing the goal still calls for review. A journal
without an approval basis still uses the date and time checks until
the next acceptance. No backfill. A rollback after a new acceptance
must retain the reader for the optional `approvedGoals` field.

## Manual workout transfer

Copy the dated instructions and prescribed loads of a current or
upcoming approved workout from Today. Do not copy workout identifiers,
saved maxes, prior sets or feedback. The signed-in view does not offer
transfer while syncing or reviewing, for a pending proposal, a matched
or skipped session, or when limitations need review. A denied clipboard
write exposes the same selectable text as the scheduled swim control.
This is a manual handoff, not an upload to a watch or calendar.

The planner can provide `stepMinutes` for a fully timed session.
Each step needs one positive whole-minute duration, including any
repeats and rests. Reject mismatched counts or totals before approval.
Review, Today and manual transfer share the same elapsed ranges.
Keep the timing with the prescription in later reviews. Never infer
durations from prose or divide the session evenly when they are absent.

## Returning after a gap

When the approved week is past, Today shows the current local week’s
logs, bookings and external training instead of presenting the last
prescription as upcoming work. An empty day is not prescribed rest.
The previous plan stays in Training for review and matching. A change
of local date resets the day selection without rewriting the journal.

Approving next week early keeps the current local week's workouts on
Today until Monday. Read that week's approval, including its original
workout identities, for matches, skips and manual transfer. Recheck
dated constraints without applying next week's availability. The next
approval is accessible by date; switching weeks is a local view change.

## Evidence before approval

A draft of the athlete's own week shows its planned total, the same one
as the heading, beside the minutes logged in the last calendar week
that has ended, both dated. The difference is stated only when both
weeks are fully timed, neither is estimated and something was logged.
It carries no limit or verdict (ADR 0123, DC-K4). The earlier plan's
review gives only Coach's planned time, named as such, and the log,
"so far" while that week is unfinished. Proposed main lifts show the
sets logged before their session date, or that none were found.

The live planner and draft comparison share the last calendar week
that ended. Keep untimed and estimated work visible; no timed work
means an unknown baseline, not zero training. Committed minutes include
this week's reservations. Bookings just before or in the week after
the proposal inform spacing only, not its budget or completed work.

Keep earlier reassessment criteria with the outcomes and phase checks
with the approval in force when the phase ended, including across gaps.
These are historical intentions, not current goals or evidence that
the athlete passed a check.

## Reviewing the remaining season

Use `preparation` to compare the remaining calendar with dated practice
and event demands for each relevant sport. Count available weeks outside
event weeks over an analysis window of up to 104 weeks. Share S×C's
`keySessionLosses` calculation to compare a provisional equal-step path
with one lost opportunity. This is neither a quota nor a readiness test.
When the coach explicitly claims a maximum increment and easier weeks
between consecutive increasing longest outings, check that arithmetic
against the open weeks. Reconcile only impossible claims, not the size
of an increase itself. A null `bridge` makes no such claim. Render a
verified bridge in the phase rationale, not a second stored schedule.

Keep the checked sport, maximum step and easier-week count with the
outlook, alongside the previous phase's end date and estimated longest
outing. The app supplies those last two fields. Older journals need no
conversion: never reconstruct terms from prose. Recalculate the margin
from the current calendar at review time, not from a saved week count.

Give the coach both the regular training days and the days still
available this week, starting with the first request. A temporary
change must not become the schedule for later weeks.

Counting weeks alone can miss a limit that rules out early increases.
For an explicit bridge, take the most generous session limit across
eligible days of each week, in order. An uncapped day leaves the step
unconstrained by time. From the previous estimate, allow at most one
step per week up to that limit, retaining the previous high through
shorter weeks. Check the easier-week count separately. This upper
bound can disprove a proposed progression, not establish readiness.

Check new proposals against free days. Offer a review if an approved
future progression no longer fits even allowing for same-sport
bookings. Where free days are capped or absent, show the coach the
booking dates and estimated minutes (null if unknown), without
identifiers. A booking may allow a longer outing under the athlete's
limit on that date. Its estimate is not a cap. Free days and bookings
together allow at most one step per week. A booking is neither free
time nor completed work. Keep approved work until the athlete accepts
a replacement (DC-K4).

Once the phase starts, compare with the longest timed outing in the
last recorded week, if known. This is a hypothetical restart, not a
loss of fitness: check earlier comparable work after a lighter week.
Elapsed weeks give only a lower bound on easier weeks still needed.
Neither this comparison nor missing evidence forces a change.

When the approved phases still fit the stated goals and time limit,
require a season comparison in the same model response before keeping
or proposing a week. Compare dated outcomes with the remaining example
weeks and checkpoints. Explain the path from the actual work through
the block to those estimates, or where the path breaks. Missing evidence
can leave the assessment uncertain. No numerical trend forces a revision.

Keeping the season or changing only the block carries the estimates
forward. A decision to replace them needs a season proposal, not a
block reset. A mismatch uses the existing single correction. The
assessment is model-only; the athlete gets the decisive comparison in
the explanation, and the normal approval boundary applies. A changed
goal or conflicting time limit still follows the separate rebuild path.

## One matched Head Coach adaptation evaluation

`adaptation/v1` is authorized once on 2026-12-30, ending at 20:06:10
Europe/Helsinki. It does not reopen `revision/v1` or any earlier budget.
With routine inference off, the signed-in owner can inspect
`GET /api/head-coach?comparison=adaptation`. The private, no-store result
includes eligibility, a selector, real history count, benchmark and
decision weeks, the five hypothetical doses and day selections, and
the spend ceilings. GET neither calls the provider nor reserves funds.

Check the snapshot and monthly headroom before binding only that selector
in `HEAD_COACH_TRIAL_BINDING`. Verify `X-Head-Coach-Comparison: bound`.
POST `{}` once to that same URL with JSON content type and same origin.
Rebuild the inputs and check owner, sharing, dates, journal version,
source tables, intake, evidence, delegation, availability and protocol
before atomically rotating only the version. Clear the binding after the
attempt. Never retry or rebind, including on timeout or a partial result.

Use the prospective week without old advice. Honor the explicit running
handover on a copy and retain preferred days. Choose the latest feasible
timed run or ride in the recent window with distance and reported effort
allowing a three-point increase. Avoid bookings and events; respect
availability, limits and limitations (DC-D5, DC-K4). The benchmark ends
that Sunday. It supplies no invented season outlook. Use the ordinary
interactive next-week decision on five independent copies of the record:

- Repeat the measured time, distance and effort under comparable conditions.
- Report that prescription skipped instead of adding a workout.
- Raise effort by three on the same ten-point scale, holding work fixed.
- Cover 5% more distance, rounded to metres, in the same time at the same effort.
- Keep the repeat unchanged but remove one open day for the target week only.

These are simulation inputs, not coaching rules. Label the simulated
date, plan, outcome and temporary availability. Leave all other outcomes
unknown, notably booked swims. Persist no advice, workout or journal
content. Return the decisions (including questions), simulated differences,
sanitized failures, attempt counts and cost bounds, not the source record.

Reserve $3 total in five non-transferable $0.60 shares. Each permits
one EU Sol call and at most one validation correction, no transport
retries. Before each send check the full UTF-8 request plus framing,
output ceiling, target and identity. Hold the remaining share against
the real source month's ledger, not the simulated month. Unconfirmed
usage stops new sends; let in-flight calls settle under the earlier of
the route deadline and authorization expiry. A null `upperMicros` means
retain the reservation, not zero spend. A completed decision may be a
question rather than a proposal; completion is not quality evidence.

## 2026-12-31: one week across review, chat and Progress

My plan opens on the schedule. A proposed week shows its differences
against the approval in force. A season replacement must be opened in
the season view, where old and new phases and dates precede acceptance.
An outdated proposal can be inspected or declined, never accepted.
Discussion, requesting an update and accepting it remain separate actions.

`weeklyView` joins the week's approved or proposed workouts, native
bookings and logs for display. One source-linked result counts once;
an extra recording contributes time, not another completion. A date
can reserve a pool slot but cannot prove the athlete swam. The week
uses logged time plus remaining work and the same reservation calculation
as the planner. The active calendar never projects a proposal.

The v3 response adds display-only native swim history and profile details
outside the athlete evidence. The original issued budget is not elapsed
time. The session reference must resolve to one visible swim in history;
the result itself stays in the normal training fingerprint. Neither the
display metadata nor opening a tab changes a plan. The existing booking
reader, historical cutoff and approval checks still apply.

The goal editor stores stated distances separately from titles. Progress
and recall use the structured distance for the relevant sport, preserving
event targets and individual course legs. Previous approvals with the
same distance in the title remain valid. Goal offers are transient and
bound to the originating record. Remember opens an editable instruction;
the athlete explicitly chooses ongoing or temporary before saving. A
temporary instruction requires an inclusive last day. Edited text
retires the original statement from recall without removing chat history.

Season approval shows the reason for revising the season separately from
the week's workout changes. A change to an example week shows the changed
sport, dose or review point even when the phase dates stay the same.
Progress associates each comparison with its goals and distinguishes the
approved week from a pending alternative. Active limitations pause planning,
not discussion; opening the limitations editor does not clear that gate.

Season and week share a single approval. Whether opened from chat or the
schedule, the final decision follows the season reason, phase differences,
week dates, totals and workout changes. New weeks open in full. A profile
reload keeps the draft in the editor and never retries a write. A new
version can be used only after checking that the original target is still
the same; for indexed schedule entries that means the entire ordered list.
If the distance changes without an edit to the performance target, the
athlete reviews the original wording rather than having it rewritten.

For a combined decision, the week carries its own explanation when it
differs from the season rationale. First and newly added phases show
the example sport volumes before the decision. Compare loads, purpose,
steps and step durations independently of the day and workout length.
Both reviews use the same comparison. Each change is either a paired
difference or a full removed or added prescription. Ambiguous workouts
stay separate. For additions, removals and moves or resizes that also
change the prescription, the compact week offers review rather than
acceptance until the comparison is open. Returning from a conflicting
schedule edit requires choosing an entry again when the ordered source
list changed.

In the combined review, show a shared example week once only when the
sport counts, durations and time accounting agree across phases. Keep
phase-specific rationale, checkpoints and training evidence with their
phase. Section links move focus without adding entries to tab history.
The decision stays after both the season and the affected week.

An expanded, editable workout can open a separate change draft in Ask
Coach. The athlete sends a manual adjustment, not a calendar edit. Before
claiming the journal, re-resolve its ID and date against the same version,
training revision, proposal or approved week, availability and eligible
sessions. A session already opened in the logger is not a target. The v4
read uses existing session rows for this check, outside the training
fingerprint. The model receives the selected editable reference rather
than a log ID. Moves, replacements and removals must name that reference
alone. The resulting week must change the selected workout and preserve
the others, including their identities and calculated prescriptions.
An invalid reply leaves the previous proposal open without a correction
call. A clarification continues as discussion, not permission to change
the whole week. After an explicit answer, show the full request and
answer together in an editable draft only for the unchanged workout and
plan. Require a separate send, including after a refresh prevented the
original submission. Keep overlength text for editing. A
confirmed workout refusal permits an in-place retry only if the refreshed
journal differs by its lease version alone. A stale or unconfirmed
request cannot use that path. Drafts live only in component state.
A valid proposal still needs the full review. When revising a proposal,
also compare the selected workout to the new one only if the superseded
plan matches and all other workout IDs and prescriptions are accounted
for. Do not infer that link from a matching title.

Progress groups dated evidence by goal, linking repeated comparisons to
one set of workouts. Strength goals use exact catalogue keys from logged
main sets rather than display names. The v4 view locates those sets in
the full history before filtering by date. These display coordinates do
not enter the planning fingerprint or the model brief.

## 2027-01-01: sourced planning context

The live provider brief includes explicitly saved equipment and experience,
and reported training years and background with their date. It passes through
the existing identity scrubber. Inferred legacy equipment defaults and
future-dated background are not athlete facts. This live-only context does
not alter historical captures or the profile-only approval fingerprint.

Regular days carry their confirmation basis. A different week selection, or
an explicit edit signal from the existing control, is a week override, not
confirmation of usual availability. The journal retains that signal with a
draft or prerequisite question; protocol v5 exposes it, while earlier views
remove the added fields. An unchanged unconfirmed seven-day default stays
unknown. Changing usual days retires the old question's week-edit signal.

An outside running programme's legacy days do not enter model preferences.
Dated notes and current structured constraints remain available; newer
corrections take precedence without language-specific instruction matching.
A reported competition finish marks an event only with a unique title,
sport and date linkage in both directions. Punctuation, spacing and case can
vary, but additional words do not establish identity. Differing names retain
their separate reported result without asserting event completion. Recorded
duration stays independent of reported finish time.

Bounded older athlete discussion and accepted decision rationales supplement
query-based recall for generic questions. They are historical context, not
standing rules. Withdrawal and expiry use the existing journal paths, and
withdrawn quoted replies cannot return through decision rationales.
Synthetic provider-wire, journal and replay tests cover these boundaries.
Independent programme calendar and duration recovery are a separate increment;
Linux integration and owner acceptance remain outstanding.

## 2027-01-01: dated independent workouts and time recovery

The signed-in reader uses the shared schedule's authoritative active dates
for independent primary workouts. Read failures remain errors, not empty
calendars. It excludes inactive or deleted programmes, Coach shadow rows,
rest, paused, skipped and completed work, and keeps a started session booked
only while its linked log remains unfinished. Existing swim bookings and
actuals are not added a second time. Historical replay does not read the
current independent calendar.

Use Plan's autoregulated prescription, then its applied date-specific
modifications, before the shared display-duration estimate. Label the result
estimated. Any untimed cardio segment leaves the whole commitment unknown,
not partially priced. Attribute a single unambiguous effective modality from
the prescribed items, including explicit cardio modality in a hybrid programme;
mixed or unknown items retain an unknown mixed modality. Programme titles and
movement names never establish a sport. Existing dated bookings reserve the day and
participate in the same per-sport reservation floor and weekly time accounting.
Private programme titles, row identifiers and booking bindings do not reach
the provider.

DC-D5 and DC-K4 still block planning with unknown reserved time and an
athlete-stated weekly limit before any provider request. Discussion remains
available. Through the existing Availability editor the athlete can save,
correct or clear minutes for one workout. Bind that value to its parent,
planned row, active date, scheduled slot and effective prescription. Moving, replacing or
removing the workout invalidates the binding. Store only this scoped reported
value in existing intake JSON, using the existing profile lease/version check
and draft invalidation; no schema, auth or RLS change. Limits protocol v3 opts
into the workout rows; older snapshots retain their strict shape.

The separate reported-competition context keeps at most twelve most recent
projected results. A title variant does not become proof of event identity.
Withdrawing a newer decision rationale cannot revive an older rationale for
the same week.

Synthetic coverage exercises dated taper and autoregulation, unknown-time
blocking and unrestricted requests, actual serialized provider context,
rescheduling and replacement, scoped save/correction/clear, stale versions
and older protocol views. The existing form was exercised in a synthetic
browser at 390px and 900px with screenshots. These are local development
checks, not Linux/Postgres acceptance or owner approval.

### Integrated hold-out corrections

A hybrid programme with only explicit running cardio is running work, not a
second generic reservation. Synthetic run, bike and row variants check the
reservation floor; same-sport bookings remove that day's new-start option.
Conflicting or missing modality remains unknown, including a misleading title
or movement identifier.

Validate a started Head Coach log before checking new-start bookings, retaining
sharing, limitations, origin, prescription and journal-version checks. An
independent booking can refuse a new start but cannot strand a valid resume.
The workout page disables a conflicting new start and reuses the existing
booking notice; a started log remains reachable.

Availability puts untimed and athlete-stated commitments first and collapses
estimates. Scheduled AM/PM slots and existing date formatting distinguish
same-day workouts; same-slot twins receive local ordinal labels, never private
titles. Editing still targets the opaque binding. Athlete-stated minutes have
no estimate prefix in booking rows or weekly totals; legacy estimated bookings
keep theirs. Synthetic browser checks exercise each twin's edit/clear path,
estimate expansion and the actual weekly view at 390px and 900px.

## 2027-01-02: what a recording can and cannot show

The provider saw durations and efforts beside a plan with no statement of
which recordings that plan had asked for. An unplanned workout could read as
an easy prescription that felt hard, and watch-recorded lifting arrived as
minutes only.

**Intent.** A recording carries `coachPurpose` only through the confirmed
one-to-one link (or a reported result) for a Coach session. Unlinking removes
it. Without one the intent is the athlete's statement, from the existing
conversation and feedback, or unknown. Nothing assumes that other or future
work comes from elsewhere. The prompt tells the coach that high effort on
intentionally moderate or hard work, one rating, back-to-back sessions,
duration or time lifting are not by themselves grounds to ease or hold back,
and to ask when the answer would change advice. No validator decides this.
The recording's own activity type adds `setting` (`indoor` or `off-road`)
for same-sport comparison; absence is unknown.

**Lifting.** Garmin `activeSets`, `totalSets` and `totalReps` reach the
provider as `watchStrength` when no working sets were logged for the session.
They are counts, not proof of working sets, load, effort or a prescription.
Logged non-warm-up sets take precedence, so paired sources are counted once.
Weekly and phase comparisons use sets, reps and load, not minutes; minutes
remain for scheduling. The weekly exercise list is capped at 20.

Synthetic serialized requests with a stub transport cover linked and unlinked
records and a pending-plan refresh. How the real model responds has not been
run.

## 2027-01-02: planning anew without earlier advice

An explicit `plan` request not drafted from a discussion leaves the coach's chat
and unaccepted proposals out of the provider input, whether or not a draft is
open; the open draft itself is not changed or declined. The athlete's messages,
corrections, instructions and answers, their bookings and recorded work, and
approved plans stay. `adjust` keeps the conversation as before. A question the
coach asked earlier stays too, so it is not asked again.

## 2027-01-02: approved steps that no longer fit are stated

An approved progression that the remaining weeks cannot carry is stated under
the reply, with what the same step and easier weeks would reach. Nothing is cut
or blocked (DC-K4). A week away or blocked is not counted as an easier week or a
taper; where counting it would change the margin, that figure is shown apart as
an assumption. The reachable figure is the best over which open weeks are held,
and losing a week uses the worst one to lose. Later targets are checked from the
reachable figure of an earlier shortfall, and a first phase from the recorded
work. Lifting minutes are not a progression path. Indoor recordings are left out
of the run and ride event-time arithmetic, and the setting used is stated.

## 2027-01-02: order, gear and what a session time covers

Same-day sessions happen in listed order. A replacement takes the place of what
it replaces, additions follow and a moved session goes after those staying. No
sport order is assumed and no text is parsed.

An empty equipment list reaches the provider as `not recorded`, not as none.
The coach gives an alternative or asks when a workout depends on unlisted gear.

The lifting time note separates the rests and timed work that must fit from the
estimate using 40 s a set, and names what neither counts (DC-K4: advisory).
Where steps are timed, each lift is checked against its own step, so a large
session total cannot hide a short one. Strength and HYROX workouts are asked for
step times with or without saved maxes. Free-text steps are not parsed for load
or duration beyond a single stated time.

A weekly watch total covering only some of its sessions says how many
(`setsFrom`, `repsFrom`). A zero or invalid watch count is treated as missing.

## 2027-01-02: programming without prompting, and keeping approved work

DC-K4, DC-D5. Replaces the earlier behaviour where the two differ.

**Autonomy.** Planning, review and chat do not ask for effort or intent as a
matter of routine and do not presume fatigue. Programming follows the phase,
what the athlete said and same-sport evidence; effort supports a decision and
never holds or cuts on its own. An unknown intent is acceptable. An optional
question does not withhold its sport from a proposal or block other suggestions,
changes or reviews. A reply to a question that has expired or does not match is
discussion only. A manual new plan can rebuild the season from the record while
a draft is open; it carries no old phases and keeps bookings, history and limits.

**Record freshness.** A changed record alone does not retire a draft or raise a
review on an accepted week. Changes to goals, limits, limitations, schedule,
bookings, dates, prescription, loads or started logs still do. A draft keeps a
hash of the standing inputs, not a copy of them. A draft saved without one whose
record has already changed needs an update, because the difference can't be
told. Older code rejects a journal carrying the new `standing` or `times` fields.

**Matching.** Time or distance never identifies a workout. An unlinked log
counts once beside the plan and does not block starting or editing approved
work. Only a confirmed or native link reserves it. Which sports the calendar
leaves open on a day is separate from which can be placed there. Where doubles
are explicitly off, a day with recorded activity can take nothing: its approved
workout stays visible, counted and movable, is flagged as a conflict and can
only be left exactly as it is. A copy under a new identity is new work. Where
doubles are not ruled out, a log rules out adding its sport but not keeping or
changing a workout of that sport already approved or drafted there.

**Missing time.** A duration is asked for only when an explicit limit needs it.
A stated or uniquely linked time is used for one log, stays marked as stated or
estimated and can be corrected or cleared. An unknown time under a cap stays
unknown and keeps the guard.

**Season baseline.** The starting point is the longest timed session in a
representative week among the last three recorded weeks within six
(`BASELINE_WEEKS`, `BASELINE_SPAN_WEEKS`). Of two, the longer is used, and a
shorter latest week is stated beside it. Older peaks across a gap are not used.

**Lifting evidence.** Success, unknown and missed are separate. A set is missed
only on contrary detail: fewer reps or less weight once the prescribed weight
was reached, or every set lighter when all are known. Missing rows are unknown
and the athlete may mark the prescribed work done, which is reported as their
statement, not as recorded sets. No sets are inferred.

**Comparisons.** Distances within 5% and ascent within 5 m/km count as similar
(`SIMILAR_DISTANCE`, `SIMILAR_ASCENT_M_PER_KM`). These are reading assumptions.
Different settings, pool lengths or intervals are not compared, and a missing or
different effort or ascent is named.

Synthetic checks only; the real model was not run.

## 2027-01-02: audit corrections

DC-K4. Changes to existing functions; no new stores or model calls.

**Evidence.** A guessed watch/app match does not cross a recorded completion,
and a Head Coach workout is not guessed to be a recording that was over before
it was started. In Head Coach matching, the same day and a similar length no
longer join a log and a recording: both are kept and counted, and the log is
marked as one that may be that recording. Saved watch links still join them.
Journal links never do, because a match confirms one record only, so a link
naming both is left from an automatic merge and must be checked again. Measured
mixed-station work keeps its recorded order. A saved max that no longer supports
a lift is raised in review before Start, and late lift results reconsider a
repeat that was waiting on them.

**Memory.** The coach's reply says whether the athlete's own message is lasting
and which earlier statements it replaces; only statements actually sent to the
model can be named. The marks are kept on journal messages. Lasting statements
travel however old they are, within the size bound, and current or replaced
status travels with each statement. Forgetting a correction does not restore
what it corrected. A replaced chat-pinned line is not sent as an instruction;
typed preferences are unchanged. Older unmarked statements whose later context
is missing are shown as uncertain. Reported free-text goals stay, with the date
they were stated. A rebuild with next week already proposed leaves out the old
block and its criterion.

**Season.** A partial week does not lower established capacity. Recorded work
and stated booking lengths use the shared weekly time. A blocked phase limits
what is reported for that phase, not the evidence carried to the next. Goals
the progression cannot check, or dates past the season, are named. When rising
sports cannot share the dated weeks, counting days, time and bookings, the
season says so. It warns and cuts nothing. The loads tried are illustrative,
steps the season does not state are not assumed, and no schedule is optimised.

**Intervals.** A step may state repetitions, work and recovery, including
whether the last recovery counts. It is written into the ordinary readable step.
Timed work must add up to the step and workout; work with no clock, such as
distance, must leave more time than the recoveries take. All days share one
workout shape in the model's reply format to stay within the provider's schema
limits, and each day's permitted sports are checked by the server.

**Planning.** Leaving out priority training for an incidental activity needs a
reason. Step times that cannot fit the workout are refused. Reordering a day is
a change to approve. Approving a week's plan settles the question that blocked
it. A first draft survives the Monday it starts. Adding, changing or removing a
booking after the drafted week does not retire the draft. A booked swim is
counted once.

**This week beside next week.** With next week drafted or approved, a remaining
workout of this week can be moved, changed or removed, named by its ID and date.
A move writes the accepted plan directly. A change or removal is a proposal like
any other and needs approval. While it is open, next week's proposal is set
aside and returns as it was, or stale if this week's change, or a preference or
booking changed meanwhile, affects it. An approved next week is never altered, and a change left open when its week ends
lapses. A question the athlete would rather not answer can be dismissed, with no
answer recorded, and does not block a direct change to a selected workout.

**Bounds.**

- A change to this week is reasoned without next week's sessions, and next
  week's loading is not derived again.
- An ordinary chat message, with no workout selected, still goes to next week.
- A draft saved before this change is retired once by a changed or removed later
  booking.
- A workout logged after the fact that the watch also recorded counts twice,
  labelled, until the extra log is deleted or a watch link is saved. Head Coach
  has no control that merges the two.
- Memory depends on the model linking a correction to what it replaces.
- A proposal held before this change, with no stored draft, is not marked stale.
- Intervals written only as free text get just the plain time or one
  `N x M min` check.

Synthetic checks only; the real model was not run.
