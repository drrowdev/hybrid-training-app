# 0125. Give assessment and correction independent deadlines

**2026-12-21.** Extends ADRs 0096 and 0124. Migration 0179.

A season assessment used 192 seconds and the resulting correction ran out
of time after 94 seconds. A longer browser request cannot give both calls
their own function lifetime. After interpretation, queue season and block
assessments for the configured owner. Other chat requests remain synchronous.
Each queue delivery gets 300 seconds including 20 seconds reserved for
persistence and session cleanup. No change to model tier, context, spending
cap, validation, approval or automatic correction count (DC-K4).

`coach_reviews` keeps one temporary review per Coach state. `user_id` binds
ownership and erasure; `id` identifies one delivery and changes on handoff
or manual resume. `status` is the atomic claim condition and `updated_at`
determines stale claims and expiry. `outcome` is the safe failure for the
page. Only the server can read or write `checkpoint`: normalized request,
state version, proposal reference, local day, and when needed the correction
reason, validated findings and calculated draft. No export, credentials,
raw response or model prompt is stored. Remove this table if the queue is
retired; its columns have no meaning on the accepted plan.

Only the opaque delivery ID goes to Vercel Queues. The private consumer
uses the scheduled note's owner session and RLS for the export and replies.
Re-read the record for each stage and reject a changed plan, day or pending
proposal. Record the completed call's cost before handing off. A repeated
delivery cannot claim the same work. A transient failure or an abandoned
six-minute lease permits an explicit resume, not automatic paid retries.
Normal completion deletes the row. Terminal errors discard the checkpoint;
after 24 hours a dormant review is no longer resumable and the next daily
cleanup removes it. Deleting the Coach state cascades immediately.

Deploy the queue trigger and application before applying 0179. For rollback,
stop new dispatches, let active work finish and allow paused work to expire
before running `0179_coach_reviews.down.sql`. It refuses outstanding work.

**2026-12-22 — assessment length.** A completed correction was rejected for
the length of its prose before phase validation. Prose length now controls
presentation and storage, not whether proposed training can be evaluated.
Keep short recommendations on the change card and longer ones with the
assessment. The plan still needs valid evidence, a matching decision and
all the normal phase, race, prescription and approval checks.

Store assessment sections once. Reconstruct the plain answer for history,
including older rows with both representations. Write the statement and
answer together in one insert. Above the inline budget, keep a parent with
the pagination and lookup fields plus numbered `reply-part` rows of at most
12 KiB of UTF-8 content under the same owner and author kind. Reassemble
only complete sets. This respects the existing 16 KiB JSONB constraint
without dropping paragraphs, questions or evidence.

**2026-12-22 — rolling horizons.** Anchor the review to the first planning
week, not the first proposed edit. The current week and next three show
specific changes. Weeks 5–12 use approximate weekly volume by block, rounded
outward in half-hour steps. Later phases show purpose, direction, priorities
and a review point. These are replaceable planning conventions, not claims
about adaptation or limits on what the athlete can do.

Keep the full simulation for event readiness comparisons, explicit constraints,
the approval fingerprint and weekly recalculation from completed training.
Do not buy a rewrite for a projected weekly cut or a distant estimate gap
alone. Internally check worsening preparation gaps, review a sport disappearing
for a whole phase, and retain race consistency, safety and approval checks.
Reproject old pending comparisons against their matching accepted revision
without rewriting a saved proposal or changing previously accepted training.

Weekly reviews use phase transitions, event reports, block observations,
changes in training response and near-term conflicts as decision points.
Compare swim time with measured pace including rests and scheduled workouts,
supporting rides with time outside the long ride, and accepted lifts with
exercise and rest estimates. Missing sessions are unknown. These checks
inform the Coach, never silently change a week (DC-K4).

**2026-12-23 — apply the horizon before approval.** Bound new dated
prescriptions and phase commitments to the same four weeks. End recurring
checks at the boundary without bringing later milestones forward. Keep phase
targets for simulation. As weeks enter detail, reassess the forecast against
completed training and feedback in the normal weekly review. Keep planner
warnings internal, including on old proposals; show the actual change,
questions and blockers, not a list of diagnostics in the assessment.
Eligible swim changes go to the linked workout proposal for separate approval.

**2026-12-23 — athlete-facing explanations.** The strategy and any corrected
advice include a short explanation per relevant sport. Publish the explanations
that belong to the selected plan, not the analysis of a discarded draft.
Keep the distinction between the accepted plan, logged performance and the
recommendation explicit. Give one next review point. Exercise checks, dose
floors and individual follow-ups stay with the plan for workout generation
and later evaluation. Existing proposals can compare saved weekly allocations
where the accepted baseline still matches; never infer a sport total from
an exercise frequency or a minimum.

**2026-12-22 — following decisions through to the record.** Phase
`commitments` describe the intended action and premise, expected response,
review trigger and any deliberate compromise. They are proposals, not new
athlete limits. A check can cover minutes, frequency, riding outside the
longest ride, workout distance or a movement, including a specific day,
sequence, sets, reps and rest. They travel with the phase through approval,
carry and undo. The approval fingerprint includes them in stable key order;
older plans without them retain their original fingerprint.

Only compare within the rolling detail window. A phase-end check waits
until the last week. A weekly budget cannot establish exercise selection
or frequency. Compare the calculated plan with available accepted sessions
and pool workouts, then check the final calendar-ready week including work
already done. Use the existing single correction opportunity, deadline
and spend ledger. An invalid replacement for a usable week does not
discard that week. Check shortfalls, lost decisions, unknown evidence
and deliberate trade-offs before approval. Free prose is not proof that
a target was specified, scheduled or met.

Reconstruct the previous four weeks from the revisions in force at the
time, accepted workouts and dated, deduplicated logs. An incomplete week,
absent record, or unavailable exercise order or rests cannot prove delivery.
Weekly advice links to the latest matching observation. The application
supplies its figures; model-written values do not replace them. Prior advice
is context, not evidence. Completing the work does not establish improvement.
Subsequent proposals and workout writers use the comparisons and the
athlete's feedback; changing the plan still requires approval.

**2026-12-22 — selective commitment repair.** A successful assessment
contained invalid commitment data. Rewriting the entire answer exhausted
the correction deadline. Assessment calls now request a closed JSON schema
via [Responses `text.format`](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/structured-outputs).
Unused optional fields and omitted modality targets use null, never an
invented zero. The ledger reserves for the schema too. An explicit HTTP 400
unsupported-format rejection permits one send without the schema within
the same deadline. Other errors do not trigger this fallback.

If only commitments need structural repair, validate the findings, evidence,
phase boundaries, race focus and calculated revision independently. Save
the typed draft, valid decisions and indexed repair items in the existing
private checkpoint. Only the affected items, their phase objectives, roles
and targets go into the repair brief. No second export or conversation is
sent to the provider. The repair uses low reasoning effort, the original
model tier, and the existing single correction slot. Require a one-to-one
patch, preserve valid fields and recheck the assembled revision. No partial
draft can be approved. Log only positions, allowlisted field names and fixed
error codes. Old checkpoints without a draft cannot reconstruct one.

[Azure background mode](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/responses#background-mode)
requires `store=true` and polling by response ID. The provider documents
30-day default storage of responses. Keep `store=false` and the independent
queue deadlines. Changing provider retention would require a separate
privacy decision and a design for polling, deletion and spend reconciliation.

**2026-12-23 — finish a season strategy without filling slots.** Use a
variable-length list of material decisions instead of twelve nullable slots
per call. One continuation can finish a long strategy. Keep the existing
output-token, deadline and spend guards; never infer completion from a row
count. A repeated `more` is a terminal incomplete plan, not a parser error
or a reason to publish a prefix. Preserve only the separately generated
athlete findings on terminal strategy exhaustion. A resumable failure
remains private so that saving a message cannot invalidate the input digest.

Deduplicate identical dated decisions after applying the rolling horizon.
Conflicting prescriptions still need resolution. Compare strength work by
the weeks it covers, not identical date boundaries. Keep full phase objectives
and send every affected phase's safe field hints in the single correction.
The proposal still has to fit the existing database limit.

**2026-12-23 — checkpoint advice before prescriptions.** A production
strategy consumed its full 8,200-token response allowance in 122 seconds.
Keep the strategy response to the decision, direction and advice. Only a
revision needs the additional prescription call. Persist the validated
decision in the existing private checkpoint, then give related checks one
sport, date range and rationale. Expand them through the individual
commitment validators. A continuation or manual resume cannot rewrite the
decision. Keep the existing one-continuation and explicit retry safeguards.

The prescription and programme calls each have 12,000 output tokens,
including reasoning. A manually resumed strategy or prescription gets
14,000. Each call reserves its own cost and uses the existing deadline.
Use shared reason references when sending checks to the next writer and
when the ordinary season proposal would exceed the 60,000-byte guard.
Read older rows directly. Reconstruct and validate the measurements before
approval; the approval fingerprint still covers the expanded plan. No
schema change, rewrite of stored plans or increase in the storage limit.

**2026-12-23 — independent repairs.** A complete prescription can lack
return checks and contain competing decisions at the same time. Keep the
validated rows, request additions only for the missing sport-weeks, then
resolve remaining conflicts by reference. Each repair has one automatic
opportunity. A shape correction cannot consume either. Never accept edits
outside the missing dates or omissions of uncontested work. Revalidate the
whole strategy before programme generation. Overlapping ranges with the
same qualifiers, rationale and timing can be merged locally; phase-end
milestones on different dates remain separate.

An explicit `more` means unfinished, not evidence of token exhaustion.
Request all sports together and identify only outstanding return checks
on continuation. Keep the single continuation, ledger reservations, retry
limits and claim checks. Never publish a partial plan to save a call.

**Decision and delivery.** For changed or explicitly promised sport-weeks
and each flagged return, strategy names one primary measure and minimum,
or an explicit pause or optional choice. Leave unchanged training alone.
The prescription writer owns session length and exercise detail. Read each
primary measure back from the selected programme after correction. Its dated
target, reason and trade-off replace the independent sport paragraph; never
publish a missing or contradictory decision. A mismatch
uses the existing coverage repair with the affected accepted weeks, not
another planning pass. The first flagged return week sets the review date
even after a programme correction. These checks compare structured data;
they cannot prove that every sentence in free text is true.

Freeze the current week's logged minutes at proposal creation. Compare
each sport using the greater of completed and allocated minutes on both
sides, without changing the allocation or claiming completed work was
planned. In a mixed week, only future sessions can violate a new pause.

**2026-12-24 — one writer for advice and dated checks.** This supersedes
the separate prescription call and continuation rules above. Two short
responses requested continuation without a provider cutoff. A model's
pagination hint is not a completeness check. New strategies return advice
and grouped dated prescriptions together, without a second list of weekly
targets or a `more` field. Keep and ask have no prescriptions. The strategy
uses the existing 12,000-token writer allowance, with 14,000 on explicit
resume after a provider output limit. The first reservation is larger; a
successful revision no longer needs a second full-context translation.

Check advice first. If only the checks are invalid, retain the advice and
use the bounded check repair. Verify independently flagged return weeks and
strength work, then resolve competing rows before choosing a weekly summary.
All checks remain binding; a summary is not a second source of targets.
Continue reading old private checkpoints with their original declared
minimums and settled rows. Do not create new partial pages. An explicit
provider cutoff still stops generation; free text alone cannot establish
whether a promise was omitted. No change to approval or storage limits.

**2026-12-24 — distinguish a decision from workout detail (DC-K4).**
The analytical stage retains performance, recent work, feedback, goals,
counterexamples and uncertainty. Dated workload figures come from the
existing athlete-profile periods. A missing comparison is not replaced by
an older period. The model still decides what the evidence means.

For staged reviews, the application maps inclusive week IDs to the rolling
calendar, ending the last week at the event if earlier. Keep valid groups
on a shape retry. When only dates are wrong, retain the original measure,
dose and reason and use only the corrected range. External ownership
requires reconsidering the advice, never another prescription for that
sport. An unresolved conflict or missing explicit promise cannot publish.
Overlapping inherited decisions yield only for the affected measure and
weeks; a pause or optional choice supersedes other work for those weeks.

Return reductions are comparisons, not required prescriptions. Reconsider
unexplained reductions against calculated weeks and warn if unresolved.
An unusable advisory estimate cannot replace an accepted guide. Strength
minutes reserve time without implying frequency. Keep explicit counts even
without durations, disclose unknown fit, and let the weekly writer select
work and check time including rests. Feed scheduled and observed counts back
alongside effort and performance, keeping incomplete logs unknown.

Material checks remain in saved preview lines and the schedule key for
integrity, including on older proposals. They are not a display instruction.
Show the recommendation, actual changes, decisions, questions and blockers;
keep planning diagnostics out of the card and its details. A saved proposal
is not a fresh assessment of training after proposal creation.

**2026-12-24 — distinguish findings, commitments and time set aside.**
Keep the independent athlete assessment and its evidence on a successful
staged revision, separately from the selected programme. Read the detailed
weeks back from the bound commitments, not only the strategy's primary
rows. A programme-only commitment is visible even if the strategy recorded
only exceptions for that sport. Show the review condition for optional
work. Omit a broad programme addition in a dated optional or paused week;
do not discard a directly conflicting promise in its entirety.

`fullBodyDays` counts distinct days with at least one qualifying full-body
session. A session count and a generic lifting-day count do not prove that.
Preserve those older measures and never infer a different commitment from
the headline. Positive allocations can be optional; they are not evidence
of scheduled or completed work. Older open assessments can show saved
decisions, but findings that were not stored cannot be recreated.

**2026-12-24 — ground the recommendation in the selected allocation.**
For staged revisions with detailed allocation changes, use the same
completed-work basis as the comparison for the headline, saved suggestion
and approval history. This describes time set aside, not guaranteed sessions.
Keep the athlete findings and rationale separate. Group repeated trade-offs
by their exact text and dates. In the strategy and check repair schemas,
select the sport before its measures, restricting swim distance, long rides
and full-body work to the corresponding sports. Preserve runtime validation
for older responses and unstructured fallbacks. An overlap choice receives
the recommendation and only the relevant sport explanations.

**2026-12-24 — distinguish optional exposure from delivery (DC-K4).**
Resolve commitments against the week and revision they govern. Optional
time remains visible but does not create a deficit, an event frequency
requirement or a reason to displace a required workout. Preserve issued
swims and externally set sessions. Keep event guidance for the legs still
being coached. Flag a build objective that depends on optional or paused
practice for review, without inventing a required dose.

Review the latest week for each measure, retaining concurrent doses.
Separate incomplete coverage, no log, stated absence and logged exposure.
An optional session can support an adjustment without proving compliance.
Progression needs a fulfilled commitment and measured evidence; judging
comparability and the response remains the Coach's responsibility.

**2026-12-24 — separate coverage, frequency and observation (DC-K4).**
The staged writer chooses session or day counts independently of full-body
coverage. Resolve those choices to the existing measures before any repair.
Neither minutes nor prose can promote an unrestricted day to full-body work.

A strategy can set a dated observation for a sport without prescribing
extra training. Resolve its week against the supplied calendar, carry it
through corrections and phase replacements, and include it in approval.
Only an accepted observation enters workout planning and the review of
the elapsed week. It is a question to investigate, never personal evidence.
The first overall review and individual sport checks may fall on different
dates. No extra model call or background job is required.

**2026-12-24 — require a frequency decision alongside lifting time.**
The first live follow-up put a weekly time budget in the plan but left
the requested frequency in prose. Strength groups now choose frequency
before additional checks, or explicitly say why the count is deferred.
Unknown duration does not erase a known count. Older inline frequency
checks still read as written. Combining assessment stages retains each
writer's reference limit independently. Programme refusals log a fixed
failure category, never the writer's text.

**2026-12-24 — reconsider newly missed minimums (DC-K4).** A general
trade-off written before the weeks are calculated is not proof that
the Coach considered an allocation below its own minimum. Use the
existing correction opportunity for a new or worsened calculated gap
in a staged assessment. Compare against the same week and measure,
not a change in rationale. Preserve deliberate compromises with warnings
when a correction offers no improvement. Keep all checks for delivery,
but show only the strongest simultaneous unqualified weekly minute
floor, distinguishing milestones and fixed days.

If a weekly minimum already covers an equal or lesser end milestone for
that sport, show the weekly floor once. Keep both outcomes in history
and identify the shared minutes. An allocation alone never hides a
milestone. Frequency deferral is a writer decision, not athlete-facing
copy; put genuine uncertainty in the training rationale.

**2026-12-25 — carry a weekly decision through approval (DC-K4).**
Treat an adjustment as a summary plus dated commitments and follow-ups.
The weekly writer identifies the next review, what would justify rebuilding
and what would prolong the hold. The season writer can adjust the allocation,
not silently exchange an immediate dose for a phase-end target. A failed
adjustment leaves independently valid weekly analysis intact and reports a
failed proposal. Existing text-only changes remain readable.

Bind the preview and the resulting weeks to the approval. Keep the dated
review even for unchanged volume. An unchanged retry can reuse the decision;
changed intake or newer athlete statements invalidate automatic reuse. A
specific lift can be checked by its working weight and ordinal training day,
independent of calendar ordering. Missing logged load remains unknown.

Keep dated conversation context for the same 120-day horizon as answered
proposals, still limited to 60 athlete messages. Identical commitments in
previous advice or forecasts can refer to an observation or phase already
in the brief. Outcomes, effort and evidence stay separate. Use the training
plan's long-text allowance for expanded explanations and keep the existing
figure validation, reference counts and total payload limits.

**2026-12-25 — distinguish the work from the time estimate (DC-K4).**
Read elapsed time alongside dated session effort by sport, sets, intervals,
spacing and response. Missing ratings are not easy sessions. A small excess
over an allocation does not require less work elsewhere. Keep actual athlete
limits and external commitments. Ask once about a material unplanned rise
above recent volume; like a repeated easy drill during specific preparation,
this is a reason to reconsider or explain, never a new refusal.

An exact strength change can name the entire ordered working-set sequence,
including unchanged sets. Use the saved loading wave by default. An approved
matching exception takes precedence with a warning when it exceeds that
week's prescription. Do not report a lone final set as the full sequence.
Pool time includes rests at recent elapsed pace. A genuine availability
conflict goes through the existing swim replacement preview, not a second
calendar workout. Infeasible bookings do not count as delivered practice.

Standing preferences and their corrections remain in intake. In addition to
recent conversation, retrieve dated season choices independently by outcome,
retaining the latest six choices and up to twelve declines. Treat earlier
coach explanations as history, not athlete evidence or reasons for rejection.
Never apply a suggestion automatically. Retry an unsupported race attribution
once. If an optional correction is unavailable, recheck the complete first
draft and surface its tradeoffs; a contradictory commitment cannot fall back.

**2026-12-25 — distinguish exposure from evidence of adaptation (DC-K4).**
The reference skeleton still estimates time using history and event defaults.
Its optional weights are not individual effort measurements. Only stated
weekly availability enters roadmap facts as a maximum. Carry-forward keeps
the accepted envelope until a revision is approved. A small difference in
elapsed time should not hide a comparison or prove that a dose was delivered.
Use the weekly time comparison convention for that comparison only. Review
within-sport effort against prior complete weeks using the existing rating
sample and difference conventions, not a common score across sports.

For each active event leg review recent concrete commitments independently
of the frequency guide. Separate verifiable gaps from missing evidence. A
short allocation does not remove the sport from review. In station builds
look for linked work, not just varied exercise names. This is a prompt to
consider a substitution or explain a hold, not a requirement to progress.
Never treat a scheduled transition as proof it was performed.

The v2 longitudinal protocol reads compiled prescriptions. Ordered sets,
explicit weight, session effort, missed work and elapsed time are distinct.
Scenario effort, pace, rest and carry-over assumptions are synthetic test
inputs, not estimates of this athlete or a fitness model. Compare feedback
with silence using the same workload and only observations through the
question date. A changed request invalidates cached model evidence. Fixed
workout fixtures test input delivery, not how the model would respond.

**2026-12-25 — preserve the decision through delivery (DC-K4).**
An ordered strength prescription can include redundant summaries only when
they agree with every set. Keep the sequence through corrections. A relative
effort cannot verify kilograms: ask once for the approved weight in an
editable draft, never infer a missed load from an incomplete log. A known
wrong load is not a better correction. Keep assistance and station cues as
instructions rather than inventing an absolute load.

Keep usual volume as context. Only fixed commitments and stated external
volume reserve otherwise unscheduled time against a stated weekly maximum.
Count issued workouts once. Linked station practice is a property of the
written order and rests; warm-ups, recovery and variants of the same carry
do not establish a transition. This says nothing about execution or pace.

**2026-12-26 — compare the workout written with the work recorded (DC-K4, DC-R3).**
The Coach catalogue includes the four shared stations installed by migration
0107, without changing the accessory picker or reseeding the database. Preserve
loads, rests and notes on executable cardio stations. Count matching strength
sets within one session regardless of grouping; exact doses follow round order.
Check new replies for ambiguous units without discarding previously saved parts.

The longest ride's usual share is a planning reference, not a ceiling on a
Coach proposal. Warn about concentration. A proposed ride still fits the week's
riding, stated session availability and the accepted plan when carrying it
forward. Within mixed workouts, timed work and explicit rests between efforts
give a lower bound, not an estimate of the time to complete unknown distances.

Use the completed session's Coach modality to distinguish station work from
generic strength recordings, respecting athlete corrections. Preserve distance
sets in both midweek planning and retrospective review. A logged load does
not prove the distance copied from the prescription, and a round marker does
not prove a station split. Without measured rest, report matching work
separately: it can inform adjustments but cannot establish progression.

**2026-12-26 — resolve missing movements before accepting the week (DC-K4, DC-V1).**
Resolve a unique catalogue name or identifier after formatting normalization.
Do not infer identity from similarity. For an otherwise usable draft, spend
at most the existing correction attempt on movement options. Invalid, late or
missing options leave the draft available for an explicit library choice.
An independent programming error still gets the normal correction attempt.

A pending movement review is not executable. A proposed addition needs a
matching supported strength reference for equipment, anatomy and loading,
and explicit athlete approval. Do not create a new movement for uncertain
mechanics, specialised loading or high-strain work. Store approved entries
in the existing owner's movements table with private instructions in metadata.
Do not write the shared catalogue or global instruction table. Recheck current
limits and the executable remaining week. An approval to add an exercise is
not approval to schedule the week: save a new pending proposal, supersede the
old one and keep calendar acceptance separate. If the library write succeeds
but the draft write fails, an identical retry reuses the saved exercise.

**2026-12-26 — preserve station sets and strength context (DC-R3, DC-K4).**
An independent distance station is not a circuit. Keep its sets consecutive,
each with a distinct cardio log identity, and show the prescription once.
Preserve an explicit per-hand or per-implement kilogram amount and its unit
without doubling it. Running and machine intervals still use cardio parts.

The review and week writer receive the previous accepted strength parts in
order, separately from completed sets. A prescribed rest is not a measured
rest. When a strength movement commitment is due, compare the checked draft
with comparable prior sessions in training order. Grouped and split sets
are equivalent. A targeted change does not excuse other changes in order,
sets, load, reps or rest. Use the existing correction opportunity to ask for
restoration or a `strength-continuity` explanation, not an extra round.
Show remaining differences with the reason, or flag its absence. Never
silently copy old work over a new prescription or hard-block a departure.
