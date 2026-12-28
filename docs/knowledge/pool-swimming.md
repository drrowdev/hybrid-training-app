# Native pool swimming

## Concurrent edits and replacement - 2026-09-25

Pending release: migrations 0159/0160 add prescription revision checks and an
atomic swimming replacement operation. Program editors retain the revision they
opened; a conflicting save keeps the draft and requires an explicit reapply.
Swimming keeps its existing plan/workout revision checks. The New program
chooser can replace the selected active or paused Swimming program after the
same confirmation used for other program types. The transaction finishes the
old plan, creates the new one and records an idempotent receipt. Issued workouts,
completed results and old rehab bindings remain with the old plan; primary
programs are not ended or rewritten (DC-K4, DC-SW5, DC-SW7, DC-SW8).

Both migrations are additive functions/triggers, with no row backfill, new
top-level column, RLS policy change or relaxation of migration 0158. Apply
0159 then 0160 with owner approval before deploying the new app; the old app
continues to work during that interval. Rolling back requires the old app first,
then the written 0160 and 0159 down scripts in reverse order. Retain revision
metadata, lifecycle history and receipts; down does not undo a user's replacement.
No production migration, merge or deployment is authorized by this change.

Prescription writer inventory: authored program/workout and template slot/link
edits use schedule CAS plus the editor's opening revision. Planned add/remove/
swap, single-item swaps and active-session/HYROX swaps use row CAS. Deload and
autoregulation/limitation rewrites compare their loaded prescription before
updating; calendar swaps already compare the complete prescription. Swim course,
pool and week writers retain plan/workout CAS. Inserts and immutable issued/log
snapshots are not editor overwrites. The existing production0156-0158 updater
remains closed to the expanded journal; its historical CI fixture is separate
from the full current-journal migration rehearsal.

## Explicit imported outcomes - 2026-09-23

[ADR0086](../adr/0086-standalone-swim-import-outcomes.md) adds owner-confirmed
Completed / Stopped early outcomes for standalone workouts, independently of
native measurements and primary programs. Original recording dates and claims
survive corrections, rematches and plan end. Shared status drives Swimming,
Home, calendar, next selection and activity history; export retains all receipts.
New confirmation is default-off; historical reads and removal remain available.
Migrations0156-0158 and the corrected independent-program model passed disposable
SQL and native acceptance at `cb2f9812` (native run35930183440, 18/18).
Hosted changes still require separate owner approval. Release preparation now
supersedes the closed0156-only updater with an exact, manually guarded0156-0158
batch; it does not authorize migration, flag activation, merge or deployment.

## Editable programme and workout pools - 2026-09-12

The owner approved a 50 m initial default with individual 25 m workout choices,
then separately approved the database-rule extension and disposable synthetic
testing only. [ADR 0082](../adr/0082-editable-swimming-pools.md) defines the
development implementation. Pool editing requires migration0151 and default-off
`SWIM_POOL_EDITING_ENABLED`; it is not deployed to an existing account.

Each repeat keeps its exact distance, with no rounding of incompatible sets.
Today's and future unstarted workouts can be reviewed and changed; programme
changes preserve explicit individual choices. Original prescriptions, previous
issued work and original setup units remain intact. Later week edits retain
the issued pool, and a 50 m assessment cannot supply a 25 m pace target.
The pool controls are not a general set editor or the replacement training model.

## Programme rebuild and swimming-only feedback - 2026-09-12

The owner rejected the separate-program UI and the legacy progression model,
and approved planning/building an externally grounded replacement. Goals must
be selectable when creating a programme; the owner's current goal is endurance
and fitness alongside strength. See the
[implementation and evidence plan](../design/swimming-programme-rebuild.md).
A finite coach-authored source is selected for private import, not activated.
Unspecified coaching decisions remain manual. [ADR 0083](../adr/0083-private-swimming-courses.md)
defines a reviewed prepared-file import and future-workout editing without
generic regeneration. Migration0152/default-off`SWIM_PRIVATE_COURSE_ENABLED`
are development-only. The owner-supplied PDF, private preparation, installation
and existing-account release remain outstanding; no paid commissioning is authorized.

The owner approved an opt-in connection that sends only swimming evidence from
the existing local dashboard to getsxc, then separately approved additive
account-owned pairing/import/link storage and synthetic isolated development
tests, including cross-account isolation and a history-preserving down plan.
This does not authorize live data access, transfer, Garmin calendar writes,
existing review/production migrations or deployment. [ADR 0081](../adr/0081-swimming-import-connection.md)
now defines the development-only connection and immutable observation storage.
Migration 0150 and its empty-only down are implemented but not applied to an
existing account database. The isolated synthetic Postgres contract passed
at0961b7ac/run34693878236; native Auth/PostgREST/browser proof remains separate.

The owner also approved explicitly matching an existing recording to a chosen
workout. [ADR0084](../adr/0084-explicit-swimming-recording-matches.md) defines the
isolated-development implementation: user-selected date/workout, immutable
match/correction/removal history, same-owner FKs/RLS and prescription snapshots.
Matching does not establish completion or add pace, workload or progression.
New matching requires migration0153 and default-off `SWIM_IMPORT_MATCHING_ENABLED`;
history/export/undo remain accessible when new matching is disabled.

A local cache-only reader now selects only swimming fields from explicitly
provided SQLite/detail paths and dates, with bounded batches and no dashboard
initialization or network requests. Synthetic Python checks run through the
normal web test suite, including an actual Python-to-TypeScript contract check.
Pairing actions, a bounded receiver and owner-visible import history/export are
implemented behind a default-off flag. The separate preview-first local sender
now adds explicit authenticated sending, exact HTTPS destinations, bounded
execution and safe aggregate receipts. Only synthetic checks are authorized;
automatic synchronization and live account transfers remain unfinished.
Captured revisions are not planned-workout
completion, shared workload or evidence for an automatic pace change.

The first correction makes unrecorded workouts unknown rather than missed.
Explicit skips remain misses. Unknown outcomes retain planned distance, but
withhold adherence and automatic week recommendations; partial swims count as
actual work, not full completion. Evidence rule version `swim-prog-2` records
this distinction without changing legacy numerical training thresholds or
rewriting prior decisions. It is not the replacement training model.

## Garmin-first owner workflow - 2026-09-11

**Current product requirement, not implemented Garmin functionality.** The
owner will review and edit plans in getsxc and perform workouts on a Garmin
Forerunner 970, not log the swim in the app. Generated programs must publish
their dated workouts to the Garmin Connect training calendar so the scheduled
workout can be followed on the watch. This supersedes earlier "Garmin later"
scope statements below. The goal covers generated programs generally; swimming
is the first end-to-end delivery slice, not a claim of support for every
program or Garmin activity type.

The plan-review/editing application passed frozen26 at
`c1f25d2b2704d710f83c1e5be2d14839d1a545fe` in run34645293193. App-equivalent
`da91ab606680d5436591d7fe51446f184147602e` is deployed to the existing isolated
review after successful guarded refresh34675114561. That evidence remains valid
for its source and scope, but does not establish Garmin delivery or owner
acceptance of a watch-first workflow. The historical checkpoints below remain
source-specific.

### In-app swim logging removed - 2026-09-12

The owner explicitly removed in-app workout logging from the swimming product,
not merely made it optional. Workout pages show the prescription and any saved
historical result, without Start, repeat checkboxes/counters, result entry,
Finish, result editing or local logging drafts. Old result-edit URLs open the
read-only workout. Skipping a scheduled swim, future-week/date editing and plan
lifecycle controls remain available. Empty history no longer prompts logging.
Other sports' logging is unchanged.

No saved results, issued prescriptions, browser drafts or database rows are
deleted by this UI removal. Existing atomic result storage, legacy queued
completion processing, ownership, export and trash/restore paths are retained;
the current swimming UI creates no new completion requests. This does not add
Garmin imports or infer completion, effort, pace or progression from the
calendar.

This is a new application change after the accepted review deployment above,
not yet deployed there. The historical frozen26 suite exercises the removed
logging UI and is not current acceptance evidence for this behaviour change.
Keep that source/evidence intact rather than silently rewriting or skipping
its assertions. Current regression coverage must verify absent logging controls,
readable history and retained planning routes.

The removal source `1c082ee854c5b3e595ebf198b01f878e4d9fe39d` passed automatic
CI34676255050, plus focused action and synthetic browser checks. The owner
approved updating the same isolated review. A separate default-false
`refresh_swim_readonly_review` operation binds that application and the current
da91/34675114561 deployment receipt. Its summary explicitly labels the accepted
evidence `automatic_ci`, not a new frozen26 reference. Only seven inspected
tooling/documentation paths may differ. Existing spent refresh profiles,
protection, account data and all prior configuration receipt windows remain
unchanged. This source checkpoint prepares the update; a successful terminal
operation receipt is still required before calling the review updated.

### Delivery requirements

- A generated plan retains its dates and structured workout instructions when
  published to Garmin. Account authorization is explicit; no Garmin password
  collection or background transmission before consent.
- Future workout edits, rescheduling and cancellation must reconcile the same
  app-owned Garmin entries rather than creating duplicates or changing unrelated
  calendar entries. Completed results and issued history remain protected.
- Unsupported workout details must be surfaced, never silently discarded.
  Verify pool length/unit, stroke, distance, repetitions, rest and supported
  targets against approved API documentation and the actual Forerunner 970.
- Distinguish Garmin calendar acceptance from delivery to a physical watch.
  Failed or pending transfers must remain visible. A manual FIT download alone
  does not satisfy automatic calendar delivery.
- Prove one dated swim on the owner's watch, then an edited/rescheduled version,
  without requiring in-app workout logging. Extend the same delivery contract
  to other generated program types only with their own supported mappings.

### Offline app and programming first

The owner subsequently clarified the execution order: finish the app,
especially its programming, **offline with synthetic data before live Garmin
or production work**. Missing Garmin API approval does not block this work.
Browser-assisted calendar entry remains a possible later assisted route, not
automatic synchronization or current permission to inspect an account or send
workouts. Any live pilot needs a separate explicit go-ahead.

New-plan setup now has a local, read-only preview of every dated week and
structured workout. Preview and creation share generation, setup validation,
current safety checks and strength-day confirmation. Editing setup clears the
preview; obsolete responses cannot restore it. Creation still rechecks current
conditions and is the only save action. Existing direct creation remains
available.

Saved plans also have local preview/apply controls for a chosen future week's
main-repeat count, including before any results exist, and for moving an
individual future swim within its assigned training week. Both paths recheck
current limitations and revisions, retain original prescriptions and history,
and record the explicit choice and reason. Date previews show current
strength-training and other-swim conflicts; changed conflict context requires
another preview. A resumed plan uses its reviewed resume anchor, including
partial weeks, rather than assuming calendar-Monday weeks.

At this historical checkpoint the database locked all setup, including pool
changes, to a new plan. The development-only pool extension above preserves
original setup while adding explicit pool choices; goals and other setup still
require a new plan. Dates cannot silently move
work into another training week or add catch-up volume.
These changes are published on PR805 and passed the existing frozen26
standalone reference at `c1f25d2b2704d710f83c1e5be2d14839d1a545fe`
(run34645293193, all26 once, all11 stages and both cleanups). New preview/edit
controls also have focused action and hydrated-client coverage; frozen26 does
not independently exercise every new control against the database. The review
site serves app-equivalent `da91ab60`, and Garmin delivery remains unimplemented.

The owner approved updating that existing isolated review with the accepted
plan-editing application. A separate default-false `refresh_swim_plan_review`
operation pins the current deployment and alias receipt from34625326276 and
requires application equivalence to `c1f25d2b`. It reuses the bounded refresh
state machine without changing the original operation's pins. Only the
existing branch BUILD_SHA override, one exact-source Preview and the existing
review alias may change. Account, data, configuration and protection remain
unchanged; production and Garmin are outside this approval. Guarded run34675114561
completed with source verification and all eight operation stages accepted.
Both safe records were consumed once. The fixed protected review points to
READY deployment `dpl_3vfgXX3bpYQ9BL5JhA6F8U3Qwy73`; the original alias UID,
Auth, protection, isolation and storage-readiness checks passed. This operation
is spent and must not be reused for a later application change.

Programming integration also preserves the original declared weeks when a
saved plan is reconstructed, including empty earlier weeks in a resumed review
cohort. A later first swim no longer shortens the event's planning horizon;
edit previews still show the current reviewed resume dates. Event feasibility
does not depend on input week order. Explicit slot budgets must be finite and
positive, and uncalibrated prescriptions leave time for swimming beyond their
known rests and turnarounds. None of this infers pace, event-prep consent or
completed training.

### Future Garmin delivery access

**Access checked 2026-12-28.** There is no confirmed Training API grant.
The [Personal API](https://developer.garmin.com/gc-developer-program/personal/swagger-docs/)
used by [ADR 0090](../adr/0090-garmin-connect-personal-sync.md) reads completed
activities. Reading an activity's workout is not permission to write a plan.
The [developer program](https://developer.garmin.com/gc-developer-program/)
lists Training separately under Starter access. Its updated
[FAQ](https://developer.garmin.com/gc-developer-program/enterprise/program-faq/)
includes individual developers and describes an application, developer
portal and OAuth 2.0. Confirm eligibility, terms and the specific grant
before committing to a connector.

The signed-in Head Coach links each booked swim to its existing workout.
On an active plan, **Copy workout** copies the issued, scheduled swim as
plain text for manual entry. It does not create an import file or send
anything to Garmin. Drafts and recorded outcomes are not exported.

The [Training API](https://developer.garmin.com/gc-developer-program/enterprise/training-api/)
can publish a workout to the Connect calendar. Connect then handles device
sync. For manual transfer, create the workout in Connect under Training &
Planning → Workouts, then choose [Send to Device](https://www8.garmin.com/manuals/webhelp/GUID-025D75CF-3445-49E1-8D81-1AA74AB4E00F/EN-US/GUID-D6E80F0C-F319-47D1-AF95-0884F3386635.html).

An alternative for investigation is a [FIT workout](https://developer.garmin.com/fit/articles/file-types/workout.html)
and a separate [Connect IQ app](https://developer.garmin.com/connect-iq/articles/core-topics/Downloading_Content.html)
that imports it on the device. This is not calendar sync. Before using an
SDK, review its licensing. Before promising delivery, check a real device
with a synthetic workout: match pool units, lengths, repeat order, equipment,
rest versus send-off, and any pace targets against the approved prescription.
Unsupported steps must not be silently changed. A free-text workout cannot
be assumed to encode these fields exactly.

The Forerunner 970 manual documents
[custom workouts and editing](https://www8.garmin.com/manuals/webhelp/GUID-025D75CF-3445-49E1-8D81-1AA74AB4E00F/EN-US/GUID-54A017B7-95D1-4C96-A39F-AEA91B7ACE29.html)
and its [training calendar](https://www8.garmin.com/manuals/webhelp/GUID-025D75CF-3445-49E1-8D81-1AA74AB4E00F/EN-US/GUID-F5EB9C7C-A74E-4A26-BFB5-1E6DA4399067.html).
Calendar sync replaces the watch's calendar with the Connect schedule; therefore
preserving unrelated Connect entries matters. These manuals are not proof of
our connector or of every swim-step mapping on the physical device.

Before implementing an official connector, obtain an eligible, owner-approved
access route and its detailed API contract. The swim delivery slice needs
explicit ownership, reconciliation and failure behavior. Do not invent API payloads or ship a
success-shaped sync control while access is missing. Bringing completed
activities back into getsxc is a separate Activity API/consent and matching
decision; calendar publication alone must not drive completion or progression.
No HRV/sleep integration is included.

Existing review data, prior source-specific acceptance evidence and all
safety/history constraints remain intact. In-app swim logging is no longer an
optional fallback. No provider
application, new credentials, user-data migration, RLS change, production
release, paid service, combined-program activation or backup work is authorized
by this planning update.

### Current source — standalone integration — 2026-09-10

Standalone ships first. The combined foundation described below is deferred,
removed only from the active schema/migration chain and its specific contracts,
and retained at immutable
[`064aea85c10efd057e9d2485a5957734dee78c36`](https://github.com/drrowdev/hybrid-training-app/commit/064aea85c10efd057e9d2485a5957734dee78c36).
Main `672e4202792da122281639e3db810029432573f5` is integrated without rewriting
history. Its shipped 0145 seed stays unchanged; standalone, request identity,
shared completion and deferred movement references move byte-for-byte to
0146/0147/0148/0149. Normal total remains150. Identity146/147/148 are function
state labels, not journal ordinals; five phases/four DDLs/15 contexts/Auth36
and frozen26 remain unchanged. The current identity round trip uses 0148 down,
0147 down, 0147 up, 0148 up. Historical ordinals below refer to their saved sources.

One exact-commit feature dispatch now gates isolated acceptance on successful
core and identity jobs. Prior accepted full34495520676attempt1@064aea is evidence
for that source only; integrated acceptance, owner usability review and release
approval remain pending. App rollback comes first, then downs149→148→147→146.
The base down refuses issued plans/results/history; if safe rollback cannot
proceed, retain schema/data. Production approval remains separate.

### Deferred source — dormant primary-cardio foundation — 2026-09-10

The owner supplied accepted standalone26 at `8c58917f14aaee22e224f257e91dd9c2ff76897f`,
full34490583441 attempt1 after exactcore34489951509: all26 once, no unexpected/
flaky/skipped; all nine standalone gates covered. Earlier entries below describe
historical sources/runs, not current runtime acceptance of this new migration.

[ADR0079's dormant foundation](../adr/0079-pool-swim-track-and-calendar.md#dormant-primary-cardio-foundation--2026-09-10)
adds only the owned unique nullable primary-cardio slot identity, with a CHECK
forbidding every non-null binding. Parent deletion clears only that identity,
not the owner or swim history. The guarded down requires no bindings and restored,
validated dormancy; later activation owns its non-destructive rollback dependency.
Retained source provenance, atomic shared start/completion, selected unstarted
cardio-only replacement and pause/resume coordination remain activation work.
Normal migration total is now150; identity definitions146/147/148, Auth36 and
frozen26 remain unchanged. HANDOFF lists source-only checks; no new DB/browser
execution or production authorization is claimed. DC-SW5/SW7/SW8/SW9 apply.

### PR805 standalone A7 source — 2026-09-10

Coordinator accepted full34460014574 attempt1 at exact0a0e64fec61074d05651246bb9b6eb1e964d1820:
all24 once, zero unexpected/flaky/skipped,159461ms; all11 main stages,
empty failure ledger and both cleanup verified. Native16/normal149/catalog/
identity5phases4DDL15contexts/Auth36HTTP/single-FK controls/core passed.
Reference102815361640/projectpr802-34460014574-1 followed exactcore34459459983.
Accepted22 remains valid; failed first24 remains failed. The8c9 A5/A6 corrections
and0a0e A3 observations stay intact; no proven A3 causal fix is claimed.

One A7 is appended for [DC-SW7/DC-SW9](./hybrid-training-design-constraints.md#sw-native-pool-swimming-adr-0079-2026-09-05):
real post-Start limitation UI, retained local draft and canonical historical result/
receipt/shared load, blocked different Start, and rejected reviewed resume-date
application with exact unchanged state. The limitation uses a real muscle and
region derived from issued exposure. Primary training is protected against the
post-limitation baseline, not against a falsely immutable pre-limitation baseline.
No product change, new safety rule, annotation point or scenario matrix.
Closed25 retains the exact24 prefix, same six files2/4/7/8/3/1 and A7 index24.
HANDOFF records local checks; private collection is not browser acceptance.
Coordinator exact-head core then ONE guarded full25 must prove A7 at runtime.
Concurrency/stale scheduling/proposal acceptance is outside this task. Combined,
production reconciliation/migration authority and deferred backups remain gated.

### PR805 A3 observation remainder — 2026-09-10

Coordinator's accepted22 source is full34450901183 at
`89f63bdd0d6661841eeb24d6f8cc8172299b831d` (22 once, 86.599s, zero skips/flaky,
all11 main stages and both cleanup passed). First24 full34454551886 attempt1
at `306f1ae3a865ce76bb2309617715ae967528cc69` failed A3 first Finish,
A5 post-purge reload and A6 identity helper (21pass/3fail); cleanup is not acceptance.
Saved `8c9e2f9ebfec6814af600c315db6fa1d43933f99` A5 navigation and A6 pinned
encoder corrections are inspected and preserved. A3 now adds only two finite
index20 first-Finish observations, without gating/extending its UI assertion.
This is not a causal fix. Exact-head core and ONE guarded full24 remain required;
see HANDOFF for actual local command results. No private worker evidence inferred.

Authority: [ADR 0079](../adr/0079-pool-swim-track-and-calendar.md) and
[DC-SW1 through DC-SW9](./hybrid-training-design-constraints.md#sw-native-pool-swimming-adr-0079-2026-09-05).
The standalone track is separate from primary programs. Filling an existing
program's cardio slots is the next slice, not part of this implementation.

## Latest acceptance checkpoint — 2026-09-09

[Run34351260981](https://github.com/drrowdev/hybrid-training-app/actions/runs/34351260981)
at exact `fdf01d865dc09f38e551925266fa604c56a3d40e` completed12:34:10Z SUCCESS.
All15 passed once, zero unexpected/skipped/flaky, including B3/B4/B5 and C2/C3;
the failure ledger is empty. Normal149/catalog/Auth5phases4DDL15contexts/
all36HTTP/Native16/single-FK down/up controls and UPDATE integrity/core/main/
final cleanup passed. GitHub metadata corroborates the coordinator's milestone.
The original first setup case passed in21,892ms, but its earlier Pool-length
timeout remains **unexplained**; the semantic-HOLD fix is not a demonstrated cause
of recovery. This closes progression-branch work, not all standalone/release gates.

### Latest frozen22 checkpoint — 2026-09-10 — A4 DIAGNOSTICS ONLY

Coordinator full34448179711@8d16, reference102777539397: ALL22 once,
**21passed/1failed/0skipped/0flaky,89988ms**. A2/A3 pass5556/9493ms;
B6/B7 pass2035/3330ms. Only A4 fails8343ms at original lifecycle1180
reconnect-to-Edit-result visibility; its prior offline receipt/archive/equality
steps pass. Native16/normal149/catalog/identity/Auth36HTTP/FK/core and both
cleanup phases pass. **Failed main retained.** No raw historical cause is known.
The independently proven flusher correction stays; no causal link to either
the earlier failures or A4 is asserted.

Source checkpoint `b2d1046bab5aa3d250ff92cee0f5fd7d048e6975`,
tested tree `a003709fa29026cbd846a141c5b3a290f14b7e5d`, adds only
`a4-replay` and `a4-replay-transport` observations under
[DC-SW7/SW8/SW9](./hybrid-training-design-constraints.md#sw-native-pool-swimming-adr-0079-2026-09-05).
Existing six-key/160-character/max16 grammar and caseINDEX21 projection distinguish
sample-time canonical receipt completion, recognized UI/alerts, and exact original
request transport. HTTP2xx does not prove completion; request absence is not SQL
failure. Original request bytes remain only in test memory for unchanged replay.
The original5s UI assertion owns the window; bounded read-only sampling,
AbortController/no SDK retries, owned cleanup and primary-error preservation
add no post-failure sample or product behavior change. All other21 cases and
A4's before/after-window proofs remain byte-identical.

Existing8suites/**687tests** pass, including deferred source/SDK mocks and strict
reader tests; installed private Playwright1.60.0 actual --list confirms exact22/
sixfiles2/4/4/8/3/1, zeroexecution/errors,0700 directory/exactcleanup and unchanged
reader0600 contract. Lint/types/offline docs/diff and source secret scans pass;
published native cloud/GitHub identities verified. CodeQL returned zero alerts
but no usable analysis (Actions failed; JavaScript database too large).
See [HANDOFF](../../HANDOFF.md) for exact commands and scope.
**Diagnostics only, not a fix or runtime pass.** No historical logs/private
transcripts, live browser/SQL/Docker, hosted data, dispatch or delegation.
Coordinator inspection/exact-head core then ONE new-head full22 remain pending.
All runtime/Auth/FK/identity/cleanup safeguards and separate migration approval
requirements below remain unchanged.

### Historical frozen22 correction — 2026-09-10 — then new-head runtime pending

Full22 run34440810700@6d17df0, job102755279732, executed all22 once:
17 passed,5 failed,0 skipped/flaky; original15 plus E2/A4 passed. Core34440481521
passed. Native16, normal149/Auth36HTTP/identity/FK proofs and both cleanup
phases passed; the main browser failure remains failure.

Source-only corrections under [DC-SW1–SW9/DC-K4](./hybrid-training-design-constraints.md):
B6/B7/B8 now use scoped combobox accessible names rather than exact wrapped
label text; A3 awaits exact destination and selected state before reload and
checks both afterward. E1's consented yard result lacked the nonblank
`provenance.deviationReason` required by the existing SQL validator and canonical
form constructor; add only that reason, preserving observations and assertions.
This proves a fixture defect, not the unavailable underlying historical error.
No SQL/product changes or live execution. Existing source-executing regression
machinery passes; private Playwright1.60.0 collection confirms unchanged22
identities/six files2/4/4/8/3/1 and exact cleanup, not browser acceptance.
See HANDOFF for tested tree, exact commands/counts and immutable provenance.
Coordinator inspection/current-head core then one guarded new-head full22
remain required. No case expansion, production authority or backup work.

### Historical frozen source cohort — 2026-09-10 — then live22 UNRUN

PR805 continues exact `1b3653d33442776be18a1923cca0c1813fefcf1e`, basee2758dad,
with code/test checkpoint `e42ec6900e0cfe33aadded2aa033229eac1cd5cc`,
tested tree `dc8d621d20c7f75080ec3019d20a29ade8ab70b8`. Only the lifecycle spec
was imported from immutable `4122e86b527b2ad6f4fe863ee64d3366457b1d23`,
original blob `954b8718785068a8e18df4292a38d5011bf6d438`; no PR811 history,
other files or future tip. Original A1/A2/helpers/shared fixture remain intact.

[DC-SW7/SW8/SW9](./hybrid-training-design-constraints.md#sw-native-pool-swimming-adr-0079-2026-09-05)
A3 covers real old-plan completion/start, archive and replacement50m setup while
preserving history/issued work/primary training. A4 covers offline Finish,
second-context archive before queue replay, stable receipt and identical POST
replay, one history/result/session/load contribution and no late progression.
The lower canonical daily-load/EWMA helpers remain the ledger oracle.

Validation demonstrated two imported-case defects: literal16 lengths was partial,
so A3/A4 now complete the issued target without relaxing completion/normalization;
late started work counts for canonical adherence but not progression, so A4
expects adherence=true while retaining the strict history/load/progression
checks. Final lifecycle blob: `c98b79eb99b1a6c94c40140c7c3bf6bc882f159f`.
Seven start-day unit checks reproduce both semantics using canonical source.

Original20 identities/order, including E1/E2, remain. A3/A4 append at20/21:
lifecycle4/5/20/21, persistence2/3/18/19, B6/7/12–17, C2index9. Same six files,
counts **2/4/4/8/3/1**, mapped by exact identity. Old4/6/8/11/12/15/18/20 fixtures
remove A3/A4 first, E1/E2 only for <=18, then historical B/C filters, asserting
actual totals/retained identities. Same-total A substitutions fail alongside
existing B/E/C/duplicate/retry/skip/privacy/source-attribution checks. Closed
failure ledgers require22; no new annotations or closure changes.

Measured validation: **11 web files/607 tests**, domain **103**, engine **58**,
scoped lint/web typecheck/offline doc drift/diff passed. Existing private installed
Playwright1.60.0 CLI `--list` independently verified22 exact identities/six files,
counts2/4/4/8/3/1, zero executed results/errors and exact cleanup. No worker report
was assumed. Secret scan clean; CodeQL skipped trivial changes, not an analysis
pass. Published native cloud author/GitHub committer and full130-commit stack
check match the unchanged identity policy. Exact commands, tested tree and
observed red corrections are in
[HANDOFF](../../HANDOFF.md#pr805-frozen-a3a4-integration--2026-09-10--live22-unrun).

**Freeze22: no browser acceptance from list mode. Live20/live22 remain UNRUN.**
Last full reference is still15/15 above. Coordinator inspection/current core and
ONE new-head22 full reference are next; no dispatch/browser/SQL/Docker/hosted
query or production/cost/backup work occurred here. All deadlines, Auth/FK
controls, normal149 versus identity146–148 and exact cleanup remain unchanged.
Production145 seed versus unshipped swim145–148 ordering reconciliation is still
required outside this task before main/production integration. Nine standalone
gates before combined; Garmin later; swimming stays inside getsxc.app.

### Historical twenty-case source checkpoint — live20 UNRUN

PR805 code/test checkpoint
`a5a631caed5a91a03b1421b05a2f17a55c584f60`, tested tree
`556b03bc3c93378e433fd6627ab7c72568e900a8`, imports only the persistence spec
from immutable `fee3751810f2b835b221a430a1eabde627daca3d`, exact blob
`2e8f7aca4f21b8a4e0849d29acf0dfbcec207cfd`. E1 proves native25m/25yd weekly
analytics and compatible bests/history; E2 proves ordinary manual200/400-like
results remain generic/native history without inferred calibration
([DC-SW1/SW2/SW6](./hybrid-training-design-constraints.md#sw-native-pool-swimming-adr-0079-2026-09-05)).
These are authored assertions, not measured browser acceptance. Fixture-owned
freshUser cleanup is retained, with no redundant per-case deletion.

Original18 identities/order and original persistence bodies remain intact.
E1/E2 append at18/19; persistence2/3/18/19, B6/7/12–17 and C2index9 keep
identity-based mapping. Same six files/counts2/4/2/8/3/1. Old4/6/8/11/12/15/18
rejection fixtures now remove E1/E2 before historical filters and assert actual
totals/retained identities. Same-total E replacements are rejected; failed
ledgers expand to20 without new annotation memberships or privacy exceptions.
The existing source closure already fingerprints the persistence spec.

Actual GitHub-runner validation: four web files **522 passed**, domain swimming
**103 passed**, engine swimming/budget **58 passed**, scoped lint/typecheck and
offline doc drift passed. Installed Playwright1.60.0 `--list` through the existing
private collector verified20 exact identities/six files/zero executed results
and errors, then cleanup. Secret scan clean; CodeQL skipped trivial changes,
not an analysis pass. Source and published checkpoint have approved native
cloud author/GitHub committer. Exact commands, import provenance and corrections
are in [HANDOFF](../../HANDOFF.md#pr805-pinned-e1e2-integration--2026-09-09--live20-unrun).
No source-worker test report was assumed.

Last full reference remains the15/15 run above; live18 was never accepted.
Old core34392005044 at030160 does not cover the integration head. No CI dispatch
or browser/DB/hosted-data/production work occurred. Coordinator inspection of
the exact artifact/current core precedes a bounded full reference. Existing
deadlines, normal149/identity146–148, Auth and single-FK controls are unchanged.
MAIN/production's0145 seed migration and unshipped145–148 must be reconciled
before merge/deploy, outside this source task. All nine standalone gates precede
combined implementation; Garmin remains later.

### Historical eighteen-case source checkpoint — never runtime-accepted

Code/test checkpoint
`8fecc50c5f4cdd2349d2d1e425d47d90003707e9`, tested tree
`24ae63d66b5b23a1cb794482abf2af952be32af6`, appends B6/B7/B8 under
[DC-SW1/SW2/SW3](./hybrid-training-design-constraints.md#sw-native-pool-swimming-adr-0079-2026-09-05):

- B6 creates a calibrated native50m freestyle/no-equipment plan through the real
  setup form at10minutes, comparing exact persisted setup/calibration/schedule
  and whole-length prescriptions with canonical generation and a larger-budget
  reference. It checks literal units/budget, smaller volume, fully accounted
  time within the limit, easy start/main purpose/easy finish and UI/row reload
  stability. Derived accounted time is recomputed after scaling.
- B7 proves a different supported verified200/400 calibration has a minimum
  whole-session budget above10minutes. The form-scoped alert offers nonempty
  correction options, preserves entries and writes no plan/workout. Only the
  budget changes before successful creation, with no duplicates and canonical
  whole-length/reload checks. Invalid calibration candidates were discarded.
- B8 submits zero comfortable lengths with no strokes, timing or verification.
  Nonempty canonical learning guidance appears in the form's status region;
  entries remain, and authenticated actor-owned plan/workout/session counts
  stay zero. Guidance is not a completion, load or progression event.

Existing actor/onboarding/auth/UTC, today's valid date and UI helpers are reused.
The two-week Monday schedule comes from `standaloneWeekRequests`; no six-workout
fixture is imposed. No create RPC substitutes for the UI action, no injected
state, mocked action, HTML bypass, invented calibration or UI-copy change.
Private equality comparisons are inline boolean assertions, not object dumps.

Original15 identities/order, bodies/fixtures and B1–B5/helpers remain unchanged.
B6/B7/B8 append at15/16/17, same six files/counts2/2/2/8/3/1. Noncontiguous B
identities and C2index9 retain exact mapping. Reader regressions reject old4/6/8/
11/12/15 cohorts and same-total substitutions/duplicates. Old12 removes all
B3–B8, old15 only B6/B7/B8, keeping the B file. Original annotation/privacy
rules are preserved; the three new cases have no new annotation protocol.

GitHub source checks: **472 reader/collection tests and58 engine swimming/budget
tests passed**, plus scoped lint, web typecheck, diff and secret checks. Seven
pure-fixture regressions validate all possible start weekdays with existing
parsing/calibration/generation. The actual installed Playwright1.60.0 `--list`
in existing private isolation collected18 exact identities/six files, **zero
executed results/errors** and verified cleanup. This is not live18 acceptance.
CodeQL skipped test-only changes as trivial, not an analysis pass. Terminal
commit author/committer and remote identity are Copilot223556219, with both AI
trailers. Exact commands, tested tree and scope are in the
[historical handoff](../../HANDOFF.md#pr805-b6b7b8--eighteen-case-source-proof-live-acceptance-unrun).

The owner reports production access now works through the getsxc connector;
this worker did not use it. No hosted data, SQL/Docker/browser execution, CI
dispatch, production writes, product/DB/permissions/workflow changes or extra
model/review chain. Only the seven allowed source/test/documentation paths
change. Further standalone lifecycle/analytics/concurrency/regional-load
variants and live18 remain; free-plan backup/recovery, production migration
ordering and monitoring remain separately gated. All bounds remain30s/case,
300s global,330s command,590s phase,410s server,35m total/3m cleanup,45m job.
Eighteen nominal maxima do not guarantee fit; measured overruns must fail.

### Historical checkpoints before the measured fifteen-case success

The following pending-runtime and connector-authorization statements describe
their earlier checkpoints, not the current state above.

[Run34339663834](https://github.com/drrowdev/hybrid-training-app/actions/runs/34339663834)
at exact `bb9aa524f3132ac392b963fc9166f2cc90acfcf3` completed10:25:00Z SUCCESS.
All original12 cases passed once, zero unexpected/skipped/flaky; measured total
**63,937ms**. C2 real app deletion and C3 linked Auth deletion, owner integrity and
survivor checks passed. Native16/normal149/catalog/Auth five phases/four DDL/
fifteen contexts/all36HTTP/core/main/final cleanup passed. Single-FK down/up,
baseline23503/set-logs, candidate Authdelete1 plus forced success,
UPDATE23503/set-logs with row1 plus forced checking, and full schema/fixture
restoration passed. This coordinator-supplied safe record **closes the
account-deletion blocker**, superseding historical pending statements below;
it does not close all standalone requirements or authorize release.

**First fifteen-case runtime:** [run34345964317](https://github.com/drrowdev/hybrid-training-app/actions/runs/34345964317)
at exact `da81baacb2a72c5471863ea40cd5b60302b07c0b` ended11:36:23Z:
all15 ran once,12 passed/3 failed, no skips/flaky cases. B3 plateau Reject passed.
B4 failed at shared `same()` helper69 (2,955ms); its precise calling comparison
is unknown from the retained safe output. B5 reached its dose/issued/revision/
provisional checks and failed the modifications count at856 (2,434ms).
The original first setup case timed out selecting Pool length at19 (30,077ms)
after the program-page Pool swimming link. Its cause remains **unknown**.
The other11 original cases, including C2/C3, passed. Normal149/catalog/
Auth5phase4DDL15contexts/all36HTTP/Native16/core/single-FK controls/UPDATE
integrity/main/final cleanup passed. Safe15 records retained; raw logs consumed
once and discarded, not reread. No unchanged-head retry.

**Separate source fixes**, code `61ab8c36d9536257351330d4b7ff0cb0ba1a1621`,
tested tree `7515548bf7c643a5cb5bb82f64b7b0558b53b2c0`:

- `futureUpdates` uses existing pure `prescriptionsEquivalent`: nested JSONB key
  order cannot fabricate prescription modifications. Equal eligible HOLDs may
  still confirm provisional work/revision. Actual dose/pace/array changes append
  exactly one previous issued version and its decision association. Progression
  and benchmark scopes, started/past freezes, original and existing history remain.
- B4 preserves exact chosen `SwimBudget.minutes`, not prior derived `accountedMs`.
  The canonical `applySwimProposal` result still matches the complete issued
  workout, including newly accounted time; that time must be lower than the
  suggested and prior targets. Unchanged rows retain full prior equality.
  Its private boolean comparisons now have individual executable call sites
  without exposing private values. This is a source-proven oracle correction,
  **not** identification of the helper69 runtime call or proof of complete B4 repair.

Eight added typed action cases and strengthened benchmark assertions cover
confirmation, untouched equal/non-provisional/out-of-scope targets, nested key
reordering, existing history, real dose/pace/array-content/array-order changes.
Five reordered-HOLD variants failed before the comparator replacement.
Current GitHub source validation: **693 web tests +55 engine tests passed**,
scoped lint/typecheck/diff/secret checks passed. Pinned collection still finds15
exact identities/six files, zero executed results/errors. CodeQL did not complete:
Actions analysis failed; JavaScript database too large, not an analysis pass.
Explicit terminal author/committer and remote identities are Copilot223556219;
both AI trailers retained. The checkpoint is unsigned after a signing-service error.
Exact commands and limitations are in the
[current handoff](../../HANDOFF.md#pr805-first-fifteen-case-run--two-source-fixes-corrected-head-runtime-pending).

The **corrected-head fifteen-case cohort has not executed**. The complete
`swimming-mobile.spec.ts` remains byte-identical and mandatory next time; its
timeout is neither explained nor fixed here. B1/B2/B3/B5, shared helpers, fixtures,
all identities/order/bounds and B5's strict modification assertion remain.
No SQL/Docker/browser execution, dispatch, hosted access or credential work.
The owner confirmed production projectgrhet; MCP authorization is unresolved
and unrelated. Account12 remains complete, but there is **no fifteen-case
acceptance, standalone completion or production claim**.

**Initial B3/B4/B5 source/collection checkpoint (historical):**
Code `b29c9cc399e4db21341eea2dbf96969485a3105e`, tested tree
`c7e14f0b844f0faefd527f013479bbb5f880ef73`, appends three cases to the existing B
spec and describe, reusing the existing local actor and canonical helpers:

- **B3 / DC-SW4/SW5:** both settled source swims complete at moderate RPE7;
  literal hold12×2/rest25. Real Review/Reject preserves issued/original work,
  exact consulted-input/version audit, history and reload/re-review idempotency.
- **B4 / DC-SW4/SW5/K4:** one past swim never started, the other natively
  completes partial18/35 lengths at RPE9; literal reduce11×2/rest25,33 total.
  Only integer repeats are editable, so a reduction between11 and12 is
  impossible. Choosing8×2/rest25,27 total, is the nearest downward alternative
  that exceeds the seven-length advisory cap and produces the existing warning.
  The canonical generator validates it before UI submission. Audit and warning
  association persist; only the eligible target changes, never catch-up.
- **B5 / DC-SW4/SW5:** completed work with null effort holds12×2/rest25,35 total.
  Real Accept retains missingness and no calibration, permits canonical issue/
  revision/provisional changes, freezes the started target, and remains stable
  after reload/re-review.

Literal outcomes accompany full canonical audit/projection comparisons. All
three retain IDs/dates/chosen budget minutes/counts and source actuals. B1/B2 and all existing
fixtures are unchanged. Original12 casebook identities/order remain exactly:
C2index9,Dindex10,C3index11; B3/B4/B5 append at12/13/14. The same six files now
contain2/2/2/5/3/1 cases. Grouped B/C results must be matched by exact identity,
not contiguous ledger position. Old4/6/8/11/12 cohorts and same-total new-case
substitutions fail the reader; no attempts/skip/flaky/privacy/annotation waiver.

Initial GitHub workspace validation:431 reader/collection tests and55 existing engine
tests passed; scoped lint, web typecheck, diff and secret checks passed.
The actual pinned Playwright1.60.0 `--list` collected15 exact identities in six
files, zero executed results/errors, with existing isolated private cleanup.
CodeQL skipped the test/metadata-only change as trivial, not a full analysis pass.
Exact commands and commit-identity verification are in
[HANDOFF](../../HANDOFF.md#pr805-b3b4b5--sourcecollection-checkpoint-live-fifteen-case-acceptance-pending).

No live browser/DB/Docker/SQL, workflow dispatch, hosted credentials or Auth
changes in this source task. Production OAuth reauthentication is unrelated.
Corrected-head live15 acceptance is later; lifecycle/analytics/scaling/concurrency variants
remain. No standalone gate closes from source/collection. Limits stay30s/case,
300s browser global,330s command,590s phase,410s server,35m total including3m
cleanup and45m job. Nominal case maxima exceeding global300s are not a case-count
cap or fit guarantee; future measured over-budget execution must fail.

## Evidence and its limits

The workouts are original compositions. The following sources support the
direction of the rules, not a copied workout catalogue or validated dosing model.

| Source | Supported interpretation | What it does not establish |
| --- | --- | --- |
| [Nikitakis et al., 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6359490/) | A 200/400 m critical-speed field estimate can inform repeat-swim pacing in trained swimmers. | Universal maximal lactate steady state, adult-novice suitability, native-yard validation, or pace inferred from session elapsed time. The study involved trained boys and adolescents; some could not sustain continuous swimming at the estimate. |
| [Feijen et al., 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC6961642/) | Monitor individual swimming exposure and shoulder symptoms; volume associations differ across age groups. | A universally safe distance, ramp percentage, or individual injury probability. |
| [Tovin, 2006](https://pmc.ncbi.nlm.nih.gov/articles/PMC2953356/) | Shoulder mechanics and equipment such as paddles/kickboards matter when modifying training. | Quantitative equipment risk multipliers or an automatic injury diagnosis. |
| [Arsoniadis et al., 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC8953612/) | Recovery between resistance and swim sessions matters; both orders can improve performance. | One universally optimal order or separation interval for all swimmers. Existing platform constraints still apply. |
| [Swim England adult learning framework](https://www.swimming.org/learntoswim/swim-england-adult-learn-to-swim-awards/) | Water confidence and independent swimming precede stamina work. | A reason to require a maximal assessment from someone unable to swim a length. |
| [USMS beginner guidance](https://www.usms.org/fitness-and-training/articles-and-videos/articles/best-swimming-workouts-for-beginners) | Rest-based work and easy preparation/finish are useful organizing principles. | Exact beginner doses or progression coefficients for this app. No workout content is reproduced. |
| [USMS elbow guidance](https://www.usms.org/fitness-and-training/articles-and-videos/articles/what-to-know-about-swimmers-elbow) | Elbow exposure should not be omitted from structured swimming. | A numeric elbow risk ratio. |
| [USMS course measurement procedures](https://www.usms.org/volunteer-central/guide-to-local-operations/event-management/top-10-and-records-and-tabulation/pool-length-form-and-measurement-procedures) | Course identity matters for comparable pool performances. | A requirement that an app use rational storage; that is our engineering choice. |

## Measurement rules

The swimming modules in `packages/domain/src/` own native data, validation,
totals, formatting and compatibility projection. `packages/engine/src/swimming.ts`
owns deterministic prescriptions and next-week recommendations. Neither performs
I/O or depends on React or the database.

A course is a reduced positive rational `{ numerator, denominator, unit }`.
Lengths are integers and observations retain integer milliseconds. Converting
yards to metres for a generic summary does not change the native course. A
100/3 m pool is not a 33.33 m pool. The database's kilometre and second fields
are rounded compatibility summaries, never a source for swimming benchmarks.
Custom pool entry accepts decimal or fractional lengths, including `33 1/3`,
through `swim-pool-input.ts`; the stored rational is not exposed as separate
numerator/denominator controls.

The optional paired assessment requires exact 200 and 400 native units under
matching conditions. Its estimate in milliseconds per 100 native units is
`(t400 - t200) / 2`. Original observations and calculation version remain
available. A yard estimate is mathematically valid but lacks equivalent
physiological evidence. Unverified swimming uses effort and rest. Total elapsed
time, which includes rest, is never automatically converted into a pace update.

## Prescription and adaptation rules

The generator consumes explicit dated slot intents. Empty or lower-frequency
weeks produce less work, not overdue work. The standalone calendar supplies
those intents; a later primary-cardio adapter can supply different slots without
changing the swim model.

Whole-length workouts preserve easy preparation, key main work and an easy
finish. Time without verified pace is a stopping budget. It does not claim the
distance can be completed at an invented speed. A budget that cannot support a
valid session returns a conflict.
Each slot retains its own time budget when future work is reissued, including
slots that could not fit a workout. A plan-wide default must not replace that
slot's accepted limit.
The limit is `SwimBudget.minutes`; `accountedMs` is derived known
rest/turnaround/verified swimming time and changes when prescribed work changes.

Future weeks are provisional. Recommendations use settled issued targets and
actual work, with explicit effort missingness and compatible course data.
Accept/reject/override decisions retain consulted inputs and rule versions.
Started targets are frozen; accepting a new benchmark cannot rewrite them.
Prescription equality ignores object-key order, not array order. Confirmation
alone must not append an unchanged prescription as a modification; existing
issued histories are never normalized or rewritten.
Missed work never increases a later session.

## Poolside controls

`swim-workout-progress.ts` groups sets from their structural identities while
retaining the existing per-repeat progress IDs. The workout shows each set once,
with mark-next, undo and optional individual-repeat controls. Split times use
optional length/time rows; partial drafts keep what the swimmer typed. Completed
results show native distance alongside lengths and elapsed time. Failed form
submissions retain the entered values.

## Heuristics and revision policy

Exact starting doses, rest durations, completion cutoffs and progression caps are
**versioned engineering heuristics**, not research-derived safe limits. Their
authoritative values live with the generator version, rather than being repeated
in the UI. Changing them requires a new version and updated deterministic
fixtures, not rewriting issued workout history.

For an opt-in non-production evaluation, compare matched-course completion,
reported effort, next-week skipped sessions and accepted-versus-rejected changes
over successive weeks. Revisit a dose or progression rule if more than 20% of
accepted increases are followed by under-80% completion or effort at least 8/10
over 20 evaluable decisions. Revisit the starting-dose/rest rule if more than 20%
of first weeks fall below 80% completion over 20 evaluable first weeks. Missing
effort is missing data, not a favorable outcome. These thresholds are themselves
engineering review triggers, not injury prediction or clinical validation.
Any reported pain or new limitation is handled by the existing limitations
workflow independently of these aggregate review thresholds.

Regional exposure uses existing primary/secondary workload weights. Stroke and
equipment decide which regions participate; no additional equipment multiplier
is introduced. Review attribution if repeated same-condition logs and the user's
reported restrictions disagree. Generic historical swim rows keep the old
attribution because their native conditions are unknown.

## Persistence, rollout and privacy

Swim plans/workouts do not create a primary program, block or season. Starting
links an ordinary session; actual work has one structured cardio summary.
Completion and its receipt share a transaction. Native results cannot coexist
with a contradictory generic cardio addition. The existing durable offline
outbox owns replay.

Pausing removes unstarted future exposure. Resuming requires reviewed new dates,
not catch-up. Started work can finish after pause/archive and still counts as
actual load. Session trash retains its target link; account deletion cascades.
Export includes both swim tables and structured cardio results. No swim or
limitation payload belongs in telemetry.

New setup is disabled until explicitly enabled and the additive schema is
available. Disabling setup must not strand existing history or queued finishes.
The migration is not authorization to alter production. Rollback must refuse to
remove populated swim storage.

Release proof requires genuine two-user database and mobile/offline runs on a
confirmed dedicated non-production environment. Pure and mocked tests do not
substitute for those acceptance runs.

`pnpm test:coverage` uses the existing Vitest runner for the complete domain and
engine packages, enforcing the repository's 80% minimum for lines, statements,
functions and branches. Coverage does not substitute for database acceptance.

### Dedicated acceptance environment

Keep credentials outside the repository and load them only into the test
process. The migration runner uses `DATABASE_URL`; the test web app uses
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and
`POOL_SWIMMING_ENABLED=true`.

RPC acceptance requires `SWIM_RPC_TEST_NONPRODUCTION=true`,
`SWIM_TEST_PROJECT_REF`, `SMOKE_SUPABASE_URL`, `SMOKE_SUPABASE_ANON_KEY` and
`SMOKE_SUPABASE_SERVICE_ROLE_KEY`. Mobile acceptance requires
`E2E_SWIM_NONPROD=1`, the same `SWIM_TEST_PROJECT_REF`, explicit
`E2E_SUPABASE_URL`, `E2E_SUPABASE_ANON_KEY`,
`E2E_SUPABASE_SERVICE_ROLE_KEY`, `E2E_REQUIRE_SEED=1` and
`PLAYWRIGHT_BASE_URL`. The owner can supply one public client key and one admin key;
map those into the runner-specific variables in memory, not duplicate files.
The preflight checks reject missing/template values and URLs that do not match
the acknowledged project. Do not use the generic E2E fixture's app-credential
fallback for swimming.

A separate, narrower mode exists for a disposable, synthetic, **loopback-only**
Postgres/Auth/REST stack (for example a local Supabase-compatible stack run on
a CI/sandbox runner, never a hosted project): set `SWIM_RPC_TEST_LOCAL=true`
(RPC) or `E2E_SWIM_LOCAL=1` (Playwright) alongside
`SWIM_TEST_PROJECT_REF=local` as an explicit acknowledgement. In this mode the
target URL must use `http:` and a loopback host (`127.0.0.1`, `localhost` or
`[::1]`) with no path, query, fragment or embedded credentials. If
`NEXT_PUBLIC_SUPABASE_URL` is supplied, its normalized origin must exactly
equal the fixture origin, including the port; loopback aliases are not
interchangeable. Supply that same origin at app build, startup and fixture
execution. The existing
hosted-ref/URL guard is otherwise unchanged and still applies whenever this
local flag is absent. This never accepts arbitrary URLs and never silently
falls back — both the local flag and `SWIM_TEST_PROJECT_REF=local` must be
set together, or the existing hosted guard runs as before.

Before applying any migration, independently pin `DATABASE_URL` to the same
acknowledged project: the direct database hostname, or the project-qualified
username on an official pooler hostname, must identify that project. A valid
test API URL alone does not make a database connection safe. Never print the
connection string or keys.

The dedicated database needs the existing migrations and official movement
catalog, including `swim-easy` and `swim-intervals`, before migration 0145's
acceptance run. Applying 0145 requires the privileges to create its restricted
writer role. The private session-source trigger keeps table-owner execution
solely to invalidate revisions during service-role purges; it is not callable
by app or service roles. Since purge has already cleared the session links,
that trigger conservatively invalidates swim plans belonging to affected
session owners, including their archived plans.

Drizzle cannot describe a column-specific composite `SET NULL` action.
Migration 0145's `ON DELETE SET NULL (session_id)` is authoritative: review any
future generated migration that touches this foreign key rather than replacing
it with a whole-key null or `NO ACTION`.

### Per-case RPC report on the disposable local reference stack

The swim smoke file lives under `apps/web/src`, so use **web
`vitest.config.ts`**, not `test:rpc-smoke` or `e2e-rpc/vitest.config.ts`.
The web config selects `src/**/*.test.ts`, with 20,000 ms test and hook
timeouts. Tests are sequential by default; files may run in parallel.
The command below selects only the swim smoke file and explicitly disables
file/test concurrency and retries without changing either timeout.
`--passWithNoTests=false` overrides the web default. The Node/tsx validator
requires the exact smoke-file identity, at least 30 unique cases, every assertion
passed, and consistent explicit Vitest 2.1.9 counters. Suite totals include nested
`describe` blocks; they are not the number of files. There is no JSON
`numSkippedTests` counter: skipped/pending/todo assertions are rejected directly.

Run only after the official Supabase CLI/Docker stack is healthy and the
full checked-in migration chain and movement catalog have been applied to
that disposable instance. Load both `SMOKE_SUPABASE_*_KEY` values only from
that local CLI instance, never inherited application or hosted credentials.
The API origin below must be the instance's actual loopback origin.

```sh
REPO=/home/runner/work/hybrid-training-app/hybrid-training-app
cd "$REPO/apps/web"
umask 077
OUT=$(mktemp -d /tmp/swim-acceptance.XXXXXX)
: "${SMOKE_SUPABASE_ANON_KEY:?Set the disposable local anon key}"
: "${SMOKE_SUPABASE_SERVICE_ROLE_KEY:?Set the disposable local service key}"
TESTED_SHA=$(git -C "$REPO" rev-parse HEAD)
CONFIG_SHA256=$(sha256sum "$REPO/apps/web/vitest.config.ts" | cut -d ' ' -f 1)
{
  printf '%s\n' "$TESTED_SHA"
  git -C "$REPO" status --short
  sha256sum "$REPO/apps/web/vitest.config.ts"
  node --version
  pnpm --version
  pnpm exec vitest --version
  printf '%s\n' 'web config; test/hook 20000ms; concurrency false; retry 0'
} > "$OUT/manifest.txt"
rpc_status=0
env -u NEXT_PUBLIC_SUPABASE_URL -u NEXT_PUBLIC_SUPABASE_ANON_KEY \
  -u SUPABASE_SERVICE_ROLE_KEY \
  SWIM_RPC_TEST_NONPRODUCTION=true SWIM_RPC_TEST_LOCAL=true \
  SWIM_TEST_PROJECT_REF=local SMOKE_SUPABASE_URL=http://127.0.0.1:54321 \
  pnpm exec vitest run --config vitest.config.ts \
  src/lib/swim/__tests__/storage-rpc.smoke.test.ts \
  --passWithNoTests=false \
  --fileParallelism=false --sequence.concurrent=false --retry=0 \
  --reporter=verbose --reporter=json --outputFile="$OUT/rpc.json" \
  > "$OUT/rpc.log" 2>&1 || rpc_status=$?
printf 'RPC exit: %s\n' "$rpc_status" >> "$OUT/manifest.txt"
ledger_status=0
pnpm exec tsx src/lib/swim/__tests__/storage-rpc-report.ts \
  "$OUT/rpc.json" "$TESTED_SHA" "$CONFIG_SHA256" > "$OUT/ledger.json" \
  2> "$OUT/ledger-error.json" || ledger_status=$?
cat "$OUT/ledger.json" "$OUT/ledger-error.json"
test "$rpc_status" -eq 0 && test "$ledger_status" -eq 0
```

Keep the original JSON, runner log (including hook/file-level errors) and
manifest in the private ephemeral directory; scrub secrets before reading or
publishing diagnostics. Do not print or upload raw logs. The ledger includes the
tested SHA, config path/hash, suite, totals and per-case statuses, but omits raw
failure messages. Missing/unreadable/empty/malformed reports fail closed.
JSON records every collected
case's identity, status and failure messages; timeout failures are failures,
not skips. Missing JSON or zero collected tests is a blocked run, not a pass.
All 30 current cases must execute and pass, including the isolated DC-SW8
ownership/FK/uniqueness cases; skipped tests never satisfy the gate.
The historical 19/24 report lacks three non-passing case identities and is
not a substitute for this fresh ledger.

A Vitest timeout does **not** cancel an in-flight RPC. Before retrying a failed
run or relying on `afterAll` user deletion, inspect the synthetic stack's
`pg_stat_activity`, `pg_locks` and blocker PIDs. Bound diagnostic database,
REST and app-client requests independently; do not raise test timeouts or
patch grants to obtain a pass. If requests/cleanup remain stuck, stop and
dispose of this run's local stack rather than reuse it or mask the failure.
SQL/schema/RLS/grant changes require a separately approved additive migration
and rollback proposal. Mobile and actual shared-load-ledger acceptance remain
blocked until the real RPC suite is fully green.

### Reversible movement-reference candidate — historical source checkpoint before bb9aa acceptance

The pending statements here record the earlier source checkpoint. The latest
twelve-case/down-up/account milestone above supersedes those evidence gaps.

[ADR 0080](../adr/0080-deferred-custom-movement-references.md) records the
owner-approved two-FK maximum, now narrowed to the measured minimum: change only
the set_logs movement reference from RESTRICT/not-deferrable to NO ACTION
DEFERRABLE INITIALLY DEFERRED, with a guarded inverse. GoTrue does not issue SET
CONSTRAINTS. Both table locks precede exact catalog checks; bounded waits and
normal validation scans fail closed, without cleanup, cascade, SET NULL or retry.
Table/column/index/owner/ACL/RLS state and all other relationships remain.
The unmerged0148 up/down files are edited in place; prior candidate stacks were
disposable and destroyed. session_movements is never dropped/added/altered and
must always have its original RESTRICT/not-deferrable definition and OID.
Both guards reject an unexpected two-deferred-FK database without normalization.

Latest coordinator-supplied safe evidence:
[run34336292485](https://github.com/drrowdev/hybrid-training-app/actions/runs/34336292485)
at `0b3b7401ec2a485ee1ea1f0304d2d3e0f09544a8`, ended09:47:27Z, passed normal149
migrations/catalog, original Auth5phase4DDL15contexts/all36HTTP, Native16 and core.
Initial candidate snapshot, whole down file, original snapshot, whole up file
and restored candidate snapshot all passed (`initial/down/up=true`).
The first set-logs-only partial candidate succeeded: Auth session/current role
matched, exactly one Auth row deleted and forced ALL checks completed.
Fresh schema restoration and fixture absence passed. The two-FK guard correctly
stopped for minimum-scope narrowing; no second necessity,
UPDATE integrity or browser12 case executed. Main/final cleanup verified.
Safe14 records retained; raw logs consumed once and discarded, not reread here.

The earlier run34333221283 at65050755 returned an unavailable catch default.
The shared catalog CTE's `matched` column collided with PL/pgSQL `matched`
variables in `$guard$`/`$setup$` and `$update_integrity$`.
[PG17's default conflict rule](https://www.postgresql.org/docs/17/plpgsql-implementation.html#PLPGSQL-VAR-SUBST)
requires qualification or distinct naming. Source repair
`28db9073897243d68ac3873e443bcec6e25c694a` changes only the shared aggregate to
`bool_and(props.matched)`. Snapshots lack the variable scope; durable up/down
use a direct expression. Their successful execution did not exercise the
ambiguous composed blocks. The first guard is outside tuple capture, consistent
with the catch default; runtime SQLSTATE was not observed (no safe-log42702 claim).
The qualification is retained. The newer measurement is a valid outcome, not
unavailable; it requires narrowing the migration itself, not relaxing the
two-FK guard to accept excess scope.

Run34321670984 at `1bb56` (07:03:52Z) measured baseline and immediate23503/set-logs;
both deferred references allowed exactly one Auth deletion plus forced ALL
constraints. Every transaction rolled back and restoration/fixture absence
passed. Native16/normal148/catalog/Auth5phase4DDL15contexts/all36HTTP/core/cleanup
passed; intentional nonqualifying stop, original12 unrun. No independent measured
proof for the second FK, GoTrue equivalence or application success follows.

Normal migration count is now **149**, not identity definition level148. The
five identity phases, four DDL files, fifteen service contexts and all36HTTP remain.
The temporary rollback-only helper/mode are removed. The ordinary browser call
follows a durable exact-source down/up proof and exactly two controls:
`baseline` restores only set_logs via exact down SQL and requires23503/set-logs;
`candidate` uses the single-deferred schema without DDL and requires success,
one Auth row and completed forced ALL checking. Each is fully rolled back with
both references present in the same intact graph. Four fresh UUIDs per fixture;
existing supabase_admin setup and tested Auth SESSION AUTHORIZATION; fresh
candidate/other-relationship/absence verification after each attempt. Semantic
comparison normalizes only the set_logs FK OID and changed mode bits.
session_movements retains its full tuple including OID and all bits in unchanged
metadata. Recreating or deferring it fails proof. Safe evidence excludes raw schema and IDs.
No Drizzle journal manipulation or compensating user-data deletion.

Deferral changes set_logs INSERT/UPDATE/DELETE timing globally to transaction completion
or forced checking; committed orphans remain forbidden. Reconfirmed coupled
0061/0144 SQL routines propagate failures and wrappers consume request results.
Original148 has no FK catch-and-continue dependency (sole exception handler:
unrelated0115 duplicate_object); app23503 rehab handling, 23505 idempotency and
0138 repoint-before-delete are unrelated/unchanged. External SQL clients were not
audited. A discovered timing dependency blocks, rather than widens, this work.

**Verification method resolved by65050755 without permission changes:** session_movements has no UPDATE/ALL RLS policy
(0059;0063 explicitly documents blocked real updates despite its UPDATE grant).
C3's existing-client UPDATE-to-absent cannot reach the FK. The coordinator
directed separate proofs at the actual layers, with no RLS/grant/role or migration
change. C3 keeps the four reachable23503 requests; its separate owned composite-key
UPDATE requests a representation and requires no error and exactly zero returned
rows, then fresh unchanged records and missing-parent-reference absence.
This is RLS denial, not an authenticated23503 claim.

After the two baseline/candidate controls, the owned bootstrap SQL connection
separately tests current-candidate FK UPDATE integrity. The shared four-ID fixture
is created in one ROLLBACK transaction. Candidate metadata, reference existence
and absence of a movement at the generated set UUID are checked before UPDATE;
setup constraints are forced outside the narrowly captured mutation attempt.
The exact set_logs UPDATE, filtered by generated set/session/original-movement
IDs, must affect one row, then forced ALL checking must reject
23503/set-logs. Fresh separate-connection schema/other-metadata/absence
checks remain mandatory after success/error/disconnect. The strict
`updateIntegrity` result starts not-attempted and cannot qualify without rejection,
one row, forced checking and verified restoration. It is neither another
control mode nor a thirteenth browser case; no owner impersonation or
compensating deletion is used.

C3 also adds referenced movement DELETE and orphan INSERT/UPDATE checks through
the existing linked authenticated client, with fresh four-record preservation and
exact orphan-key absence reads after rejection. All native-control/Auth404/linked
preservation/actual-deletion/absence assertions remain, as do C2 and the other ten
cases. Both C2/C3 must actually pass on the normal candidate head; structural
proof cannot replace them. Earlier source validation and twelve-case collection
are recorded in [HANDOFF](../../HANDOFF.md):1148 targeted tests passed, typecheck/
scoped lint passed, pinned collection12 identities/six files/zero executed results.
SQL qualification repair tested tree `918154ca482ede5dc1a6cdc17c2b620b69861919`:
existing durable-helper/main suites **498 passed** (92/406), scoped lint and web
typecheck passed. The added generated-SQL regression covers both snapshots,
both necessity strings and UPDATE integrity, retaining each affected DO block's
`DECLARE matched` and all prior assertions. Secret/diff checks passed; CodeQL
incomplete (Actions failed, JavaScript database too large), not an analysis pass.
No SQL, Docker, browser execution/collection or workflow dispatch by this worker.
Latest source validation is in [the log](./log.md). Next exact-head live result
is coordinator-owned and pending: narrowed baseline/candidate controls,
UPDATE integrity, authenticated RLS denial and C2/C3 remain **unproved**.
Normal149/catalog/Auth36 and durable down/up passed at0b3b7401 before the
single-FK narrowing, not full candidate acceptance. Production remains separately gated.

### Rollback-only FK diagnostics — temporary source route

**Historical, superseded by ADR 0080 above.** The following describes prior
source/authority states and preserves their148 evidence, not a route to rerun.

The owner-approved PR805 diagnostic is source-pinned ON, separately from the
exhausted Drizzle evidence mode (still OFF). It runs after the unchanged
normal148/catalog/Auth five-phase, four-DDL, fifteen-context/36HTTP prerequisites,
then stops before all twelve existing UI/API cases. Native16 still precedes main.
No browser source, workflow, grant, trigger, RLS policy, application/Auth action,
migration, snapshot or journal changes. The ordinary limits remain CLI2.116,
default12, private0700/0600, 30s case/300s global/330s command/590s phase/410s
server/35m total/3m cleanup/45m job.

[`swim-fk-rollback-probes.ts`](../../apps/web/scripts/swim-fk-rollback-probes.ts)
receives the existing supervised command callback and validated owned DB
container; it never imports the executable runner or opens another venue.
Each probe has transaction-local 5s statement, 1s lock and 5s idle-in-transaction
timeouts under a 15s supervised command deadline and the unchanged total cap.
There is no retry, abandoned command, compensating delete or DDL repair.

One fresh owned connection records the original full target `pg_constraint`
tuples and other-movement-FK fingerprint. Exact names, endpoints, keys, validation,
update/match/delete modes and unexpected relevant FKs are guarded before candidate
DDL. Every later comparison uses that original snapshot. After each probe,
including command failure/disconnect, another owned connection verifies unchanged
schema and absence of every generated UUID in Auth/profile/movement/session/set,
cardio and reference tables. Unverified restoration aborts; only the ordinary
exact-resource cleanup may destroy the disposable stack.

All synthetic data is created inside each rollback: Auth user (no email/password
or identity), its normal profile trigger, user-owned movement, non-swim session,
set log and session-movement link. Current custom values come from C3's
`arrangeReferencedCustomMovement`; profile behavior is migration0001 and the
two RESTRICT movement FKs are migration0003/0059. This is a structural
four-reference reproduction, **not full native C3 or an identical GoTrue
transaction**. A successful bare DELETE neither blames GoTrue nor exonerates
every schema interaction.

The image's existing `supabase_admin` bootstrap connection performs setup; catalog-only `pg_roles`
checks the issuing owner and existing Auth role against the pinned reference.
The tested DELETE uses transaction-local SESSION AUTHORIZATION
`supabase_auth_admin`, checking both `session_user` and `current_user`. No fake
JWT, new role/grant or restoration of elevated authorization is used. Role
fidelity is not full GoTrue equivalence: RI trigger ownership is independent
of the issuer, and role session defaults are not asserted to be applied by SET.

1. **Baseline:** current RESTRICT schema. Unless the exact-user DELETE rejects
   with23503 on one of the two expected FKs and rollback/absence are verified,
   neither candidate runs. Other baseline delete outcomes are inconclusive.
2. **Immediate:** change only those FKs to NO ACTION NOT DEFERRABLE, preserving
   names/endpoints/update/match/validation, insert a fresh same-shape fixture,
   attempt DELETE and roll back.
3. **Deferred:** same, but NO ACTION DEFERRABLE INITIALLY DEFERRED. Every mode
   uses `SET CONSTRAINTS ALL IMMEDIATE` inside the captured attempt before
   rollback; success requires exactly one affected Auth row. Deferred failures
   cannot disappear silently at rollback.

Setup failures are distinct from tested DELETE rejection; lock timeout means
unavailable and gates remaining probes. Only SQLSTATE/constraint name are read
from captured exceptions, immediately mapped to fixed safe labels. Public
records allow only `diagnosticMode="rollback-only"`, `qualifying=false`, closed
aggregate/mode/outcome/SQLSTATE/constraint enums and six boolean checks.
The prerequisite-attribution remainder appends one strict `prerequisites` union:
`{ observed: false }` before commands/parsing, or
`{ observed: true, matched: boolean, mismatched: FlagId[] }` after complete safe
validation. The existing manifest assignment and publisher carry the entire
record unchanged. Unknown fields/IDs, duplicate/unordered IDs and more than
26 IDs are rejected. `matched:true` requires no mismatches; the converse is not
required. The same original four-boolean conjunction supplies `matched` and the
prerequisite assertion, including fixture absence.

The private snapshot keeps its first six positions and appends a seventh,
26-boolean array. Its source-closed order is:
`owner-session`, `owner-current`, `owner-super`, `auth-role-present`, `auth-login`,
`auth-not-super`, `auth-not-inherit`, `auth-create-role`, `auth-not-create-db`,
`auth-not-replication`, `auth-not-bypass-rls`, `fk-count`, `fk-identity`,
`fk-confrelid`, `fk-conkey`, `fk-confkey`, `fk-confdeltype`, `fk-confupdtype`,
`fk-confmatchtype`, `fk-convalidated`, `fk-condeferrable`, `fk-condeferred`,
`fk-conislocal`, `fk-coninhcount`, `fk-conparentid`, `fixtures-absent`.

Each existing atomic predicate is defined once as a property and referenced
by its original composite and diagnostics. The FK guard retains exact count
two and COALESCE-false around row-wise `bool_and` of the conjunction, never
separately aggregated property flags. Diagnostics mark only observed FALSE,
not NULL; an unchanged fail-closed composite can therefore report
`matched:false, mismatched:[]`. Unique role names and non-null pinned role
attributes permit factoring, while EXISTS still rejects missing roles without
removing the snapshot row. Target selection, full tuples, other-FK fingerprint,
key order and all validation/mode/inheritance pins remain unchanged.

Command-unavailable/output-invalid failures retain authored errors. Snapshot
schema or inconsistent evidence fails with a fixed authored snapshot assertion.
Safe parsing precedes assignment, so malformed tuples/flags cannot leave a
partially assigned field that masks the primary failure during final publication.
Unexecuted variants have no fabricated result. UUIDs, account identifiers,
credentials, raw SQL/errors, constraint names/OIDs and catalog material remain
out of the safe artifact. The existing marked summary publisher carries it.

Every terminal summary is nonqualifying, including success/inconclusive
measurements; genuine prerequisite/probe/source/cleanup errors precede the
intentional stop. No SQL or reference run occurred in the source task. One
future rollback-only run requires coordinator inspection of exact completed
source, real core and fresh full-path guards on the existing protected branch route. Measurements do not
choose a permanent mode or prove C2/C3/release acceptance. The temporary source
mode must be **removed**, restoring ordinary execution, before separately
approved repair-head acceptance. No migration149 is authorized.

**Observed prerequisite stop:** [run 34312943325](https://github.com/drrowdev/hybrid-training-app/actions/runs/34312943325)
at `6fd1d43cccc00d7790ea9de55ea245fc1bb5ec15` ended 05:00:59Z after parsing
the initial read-only snapshot and failing the grouped prerequisite assertion.
The safe record was failed with no probes. Native16/normal148/catalog/Auth
five-phase/four-DDL/fifteen-context/all36HTTP/core and main/final cleanup passed.
No baseline, synthetic fixture or candidate DDL ran. This is neither setup-failed
nor a measured deletion/role/FK cause. Migration0003/0059 agree with the expected
two inline RESTRICT declarations; repository source does not pin image-owned
owner/Auth-role attributes. Neither observation identifies which pin failed.

The attribution-only code/test checkpoint is `2749a1c227ebd44833296c1c8b20260b93fe1112`,
saved tree `005d8bdf9ce54169141a516768a7c75759938765`, not a tested tree.
Focused mocked coverage was added; no local tests/build/lint/typecheck, runtime
SQL, Docker/stack/browser, hosted access, raw log content access or CI dispatch
occurred in this correction. Diff/secret checks passed; CodeQL was incomplete
(Actions failed; JavaScript database too large). Main runner and tests remain
unchanged. The bootstrap correction below supersedes that checkpoint's pending
consultation requirement, not its core/fresh whole-path gates.
Attribution buys no guaranteed deletion measurement: if a pin fails, stop again
with its property; never lower the guard or switch authorization.

#### Bootstrap identity correction — 2026-09-09

[Run 34316110081](https://github.com/drrowdev/hybrid-training-app/actions/runs/34316110081)
at `b9806ec695640c7c8c837d11bd0086e22e4a561e` ended 05:48:27Z:
`observed:true, matched:false, mismatched:["owner-super"]`, `probes:[]`.
The initial session/current user was `postgres`, not a superuser. No baseline,
fixture or candidate DDL ran; this is not an application deletion cause.
Native16/normal148/catalog/Auth5phase4DDL15contexts36HTTP/core/main/final cleanup
passed. Safe15 records remain; official raw logs were consumed once and discarded.

The accepted correction uses only the existing bootstrap login from the observed
`public.ecr.aws/supabase/postgres:17.6.1.165`, digest
`sha256:28f0e16a019e648089fc1a6d333549a55548f6019c15ae4bd7cd58b989027518`.
Read-only evidence at official tag commit `73119f8bfae2bfb07ddfa18240ab8e5f56f737a8`:
- [Dockerfile-17](https://github.com/supabase/postgres/blob/73119f8bfae2bfb07ddfa18240ab8e5f56f737a8/Dockerfile-17) sets `POSTGRES_USER=supabase_admin` and installs the Docker configs and standard initialization scripts.
- [Initial schema](https://github.com/supabase/postgres/blob/73119f8bfae2bfb07ddfa18240ab8e5f56f737a8/migrations/db/init-scripts/00000000000000-initial-schema.sql) configures the existing bootstrap as SUPERUSER. Do not execute copied bootstrap SQL.
- [Docker HBA](https://github.com/supabase/postgres/blob/73119f8bfae2bfb07ddfa18240ab8e5f56f737a8/ansible/files/postgresql_config/pg_hba.conf.j2) permits `local all supabase_admin trust`, bounded by OS/container access; [pg_ident](https://github.com/supabase/postgres/blob/73119f8bfae2bfb07ddfa18240ab8e5f56f737a8/ansible/files/postgresql_config/pg_ident.conf.j2) maps root/postgres/ubuntu to postgres without making it superuser.
- [CLI v2.116.0 NewContainerConfig](https://github.com/supabase/cli/blob/997a1e69a4a83466964ed874d3a604c88a7b3866/apps/cli-go/internal/db/start/start.go) retains the image bootstrap/HBA and local socket; its [schema template](https://github.com/supabase/cli/blob/997a1e69a4a83466964ed874d3a604c88a7b3866/apps/cli-go/internal/db/start/templates/schema.sql) does not override bootstrap/superuser/HBA. Separate native-stack examples are not this Docker venue.

[PostgreSQL17 SESSION AUTHORIZATION](https://www.postgresql.org/docs/17/sql-set-session-authorization.html)
requires the originally authenticated user to be superuser to select another
user. One source-owned constant now binds local psql `-U`, both snapshot identity
pins and both setup identity guards. `--no-password` adds no password/env/network
fallback; the validated owned DB ID, PrivateCommand supervisor and implicit
Unix socket are retained. Missing/non-super bootstrap fails closed without
trying another login. The tested DELETE remains under the existing
`supabase_auth_admin`, with session/current proof, not SET ROLE. No role attribute,
ACL, owner, policy, config or account-deletion implementation changes.

There are four generated UUIDs per fixture and 26 diagnostic flags, not 26 UUIDs.
All original absence checks, Auth/FK pins, NULL semantics, baseline23503 gate,
three rollbacks, forced ALL checks, tuple/fingerprint restoration and error
primacy remain. Bootstrap RLS bypass/catalog visibility is not application-path
evidence; minimal-graph/GoTrue/nonqualification limits above remain binding.
Code/test checkpoint `1b691eeb082be47af789d2ed3d5204bd9ae69b45`, tested tree
`fafaf4479d0857584a37b067b6ed2fa9ae08955a`: targeted probe/main Vitest 493 passed,
scoped lint and web typecheck passed in the GitHub workspace (commands in
[`HANDOFF.md`](../../HANDOFF.md)). CodeQL was incomplete, not passed.
The accepted synchronous Opus consultation needs no further model review.
Coordinator exact-source/core/fresh whole-path checks precede one corrected run;
no runtime dispatch, same-head rerun or identification-only experiment here.
Rollback-only stays ON/nonqualifying, original12 unrun, no permanent149 or
production authorization.

### Manual Actions reference acceptance

Implementation authority:
[PR802 comment 5560014710](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5560014710),
UTF-8 SHA-256 `51de59db9fafb423c94af16ae4afb611ddf509ae0ef672984f4c897787330e5a`
(CRLF preserved). This path is implemented; run 34059019498 reached all 30 RPC
cases but did not pass application acceptance (see safe diagnostics below).
The coordinator reviews the complete committed path and obtains independent
code review before manually dispatching existing `ci.yml` on the reviewed head
branch, with `swim_acceptance=true`, `expected_sha=<reviewed 40-character SHA>`,
`migrate_production=false` and `allow_undeployed=false`. Compare the resulting
run's actual `head_sha` and branch to that review; a branch is not immutable.

[`apps/web/scripts/swim-acceptance.ts`](../../apps/web/scripts/swim-acceptance.ts)
rechecks the manual Actions context and checkout before resource creation.
The job is independent of core CI, has read-only contents permission and no
hosted-secret fallback. Its first step rejects conflicting production inputs
before checkout/install. Normal CI remains enabled; a green swim job does not
override a failed identity check or make the entire workflow green.

The runner uses official CLI 2.116.0, the pinned/published Linux archive digest,
one run-labeled loopback bridge on local Docker ≥28, and unchanged default
services. Separate private `bin/`, `project/` and process-home directories live
under runner temp outside checkout. Repository dotenv files and inherited
database/platform/proxy overrides are rejected, not silently redirected.
Startup is attempted once. Effective Docker publications, membership, image
digests and API/DB health are checked; this is not external reachability or
egress-policy proof. A repeated `EAI_AGAIN` is a failure, not permission to
change networks, services or SQL.

The existing migration/catalog commands run only against the validated disposable
URI. Their source baseline is
[`packages/db/package.json@a7c652b`](https://github.com/drrowdev/hybrid-training-app/blob/a7c652bcc5e94935b4cf86582a45f10a662465b1/packages/db/package.json);
the seed entrypoint is
[`packages/db/seeds/run.ts@a7c652b`](https://github.com/drrowdev/hybrid-training-app/blob/a7c652bcc5e94935b4cf86582a45f10a662465b1/packages/db/seeds/run.ts).
All 146 migrations, seed-slug consistency and migration drift are checked.
Source/config hashes are compared before and after.

The runner imports the unchanged
[`storage-rpc-report.ts@a7c652b`](https://github.com/drrowdev/hybrid-training-app/blob/a7c652bcc5e94935b4cf86582a45f10a662465b1/apps/web/src/lib/swim/__tests__/storage-rpc-report.ts)
directly with a fresh private report path. It requires both successful process
exit and the positive canonical ledger for the complete current file, at least
30 unique passing cases. Web config, individual 20-second limits and no-retry
selection are unchanged. Pure helper tests do not execute RPCs.

Bounds: job 45 minutes; main runner 35 minutes including a 3-minute cleanup
reserve; startup ≤20 minutes; RPC process ≤12 minutes (also limited by remaining
total time). Near an RPC process timeout, bounded read-only activity/lock
diagnostics are retained privately before cancellation. No repair or retry.
`finally` cleanup and an `always()` verification step remove only recorded,
ownership-checked resources/process groups; reused/unidentifiable PIDs are not
killed. Cleanup failure preserves the original failed stage. Forced cancellation
without observed cleanup remains **unconfirmed**.

`GITHUB_STEP_SUMMARY` retains stage results and a sanitized manifest/case ledger.
Raw logs, status keys, reports and diagnostics stay private and ephemeral;
nothing uploads them. This job does not waive the broader ADR0079/DC-SW1–SW9
release inventory, authorize combined implementation, deployment or merging.

### Pinned-default service contract

Our prior **13-service default assumption was wrong**: it included optional
imgproxy. [PR802 authorization 5561453075](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5561453075)
(verified UTF-8 SHA-256 `5789b863f0c9f345491bb9b9d412491340019803f4cd40bcb40a1badfe33c1eb`)
corrects the harness, not the acceptance criteria.

Official CLI v2.116.0 resolves to commit
`997a1e69a4a83466964ed874d3a604c88a7b3866`. The native init chain is
[`init.handler.ts@997a1e6`](https://github.com/supabase/cli/blob/997a1e69a4a83466964ed874d3a604c88a7b3866/apps/cli/src/legacy/commands/init/init.handler.ts#L29-L40)
→ [`project-init.ts@997a1e6`](https://github.com/supabase/cli/blob/997a1e69a4a83466964ed874d3a604c88a7b3866/apps/cli/src/shared/init/project-init.ts#L301-L322)
→ [`project-init.templates.ts@997a1e6`](https://github.com/supabase/cli/blob/997a1e69a4a83466964ed874d3a604c88a7b3866/apps/cli/src/shared/init/project-init.templates.ts#L1-L156).
That template disables `db.pooler` (43–44), comments image transformation
(131–132), and enables the required core sections. Its
[`renderCliConfigTemplate`](https://github.com/supabase/cli/blob/997a1e69a4a83466964ed874d3a604c88a7b3866/apps/cli/src/shared/init/project-init.templates.ts#L467-L472)
only substitutes project ID and OrioleDB version.
[`start.gates.ts@997a1e6`](https://github.com/supabase/cli/blob/997a1e69a4a83466964ed874d3a604c88a7b3866/apps/cli/src/legacy/commands/start/start.gates.ts#L116-L172)
gates imgproxy on image transformation. The Dockerfile lists possible images,
not the enabled default service set.

The exact pinned set is **db, kong, auth, inbucket, realtime, rest, storage,
pg_meta, studio, edge_runtime, analytics, vector**. Before startup, the runner
checks the actual fresh config section by section: api/auth/realtime/local_smtp/
studio/storage/edge_runtime/analytics enabled, db.pooler disabled, and no active
storage.image_transformation section. Missing, duplicate or malformed relevant
sections/flags fail; comments and other sections cannot satisfy a gate.
`storage.vector` remains at its native true default; it is not a container gate.
No flag is rewritten to pass. Inherited overrides remain forbidden and generated
config hashes are compared before/after. Optional features or a CLI bump require
a separately reviewed contract update, not silent omission of configured services.

Current post-start inspected expected/observed/missing/unexpected container names
are retained before the exact-set assertion, separately from historical startup
snapshots. Missing services, extras (including imgproxy), leftover bootstrap jobs,
unhealthy/foreign containers and unsafe publications remain failures.
All existing health requests are unchanged:
[`health-check.ts@997a1e6`](https://github.com/supabase/cli/blob/997a1e69a4a83466964ed874d3a604c88a7b3866/apps/cli/src/legacy/shared/db-bootstrap/health-check.ts#L237-L256)
uses HEAD for `/rest-admin/v1/ready` and `/functions/v1/_internal/health`
(path constants at 44 and 58). GET `/auth/v1/health`, `/rest/v1/` and
`/storage/v1/status`, authentication, redirect rejection, body cancellation
and status checks remain.

[Run 34051805797](https://github.com/drrowdev/hybrid-training-app/actions/runs/34051805797)
at `9257aeb20582edf681aac49b2a00d3a5f9efc226` passed core/identity, official
startup and cleanup, but failed the old service-set assertion before application
migrations/catalog/RPC. Historical snapshots showing 12 permanent names and an
earlier temporary job are not current membership evidence; exclusive runtime
causation remains unproven. No new runner/DB/workflow execution occurred in this
correction turn. All 146 migrations/catalog and 30 actual RPC cases, followed by
the frozen standalone release inventory, remain required; helper tests are not
acceptance. Coordinator delta review precedes the next exact-head run.

### Safe RPC failure diagnostics

[Run 34059019498](https://github.com/drrowdev/hybrid-training-app/actions/runs/34059019498)
at `418beb8f662a7f8267609d73fac9c4b32a7452f3` passed official
12-service readiness, all existing HTTP probes, all 146 unchanged migrations,
catalog seed/consistency and cleanup. All 30 authenticated RPC cases executed:
**2 passed, 28 failed, none pending/todo, no process timeout**. Diagnostics were
complete with zero invalid records. All 28 failures share SQLSTATE `42501`,
category `permission`, one fingerprint and `swim_create_plan`. One common
permission failure is known; its denied object is not. Migration 0145's static
grants are not runtime privilege evidence, and missing `P0001` does not establish
that `auth.uid()` completed.

Implemented [authorization 5561913579](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5561913579),
verified API body SHA-256
`7431dc1bbb483fb71a571569e040e6398ca246b4382d8d77dbb7e7899c8119c2`.
`apps/web/scripts/swim-rpc-diagnostics.ts` uses Vitest 2.1.9 `onFinished` alongside
the existing verbose/JSON reporters. The runner supplies only
`SWIM_RPC_DIAGNOSTICS_PATH` inside its existing private directory. The reporter
creates a fresh exclusive 0600 regular JSONL sidecar; publication checks location,
file type, mode, freshness, size, exact fields and allowed values without following
symlinks. Raw messages/details/hints/stacks, environment and sidecar contents are
never published.

The sanitized manifest groups counts by exact SQLSTATE/PostgREST code, fixed
category and SHA-256 fingerprint of message data after UUID/number/quoted-literal
normalization. Associations retain canonical-verified case identity, phase and
allowlisted RPC; hook/collection records use a fixed suite identity.
[Authorization 5562164313](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5562164313)
expands compile-time identifiers anchored in migration 0145's objects and
creation/validation path, plus the existing `extensions` schema vocabulary.
Whole-token exact membership and exact non-interpolated exception literals remain.
The optional closed `deniedKind` is required only for code `42501`, from that
code-bearing cause's bounded message start: table, function, schema, sequence,
column, type, rls-policy, role or unknown. It appears only in associations, never
the group key. `unknownPermissionKinds` counts unsupported/incomplete permission
classification separately from collector failures and invalid records; absence
means a different/no code. Names still come only from the identifier allowlist.
Unmatched context is omitted, not guessed; fingerprints are grouping evidence,
not a database diagnosis.

Collection bounds: 8 cause levels, 1,024 tasks with depth 16, 256 error records,
8 KiB per message/identity, 2 KiB per JSONL record and 1 MiB per file. Cycles and
overflow are explicit partial evidence. Collector failure or missing/unreadable/
invalid files are unavailable evidence; invalid-record counts are explicit.
Without canonical cases, no unverified names are published. Diagnostic completeness
cannot make a failing run pass or a passing run fail: canonical JSON, the positive
30-case ledger and process result remain authoritative, including on report errors.
The existing sanitized publisher and cleanup path are unchanged.

All 458 targeted reporter/helper/report/config tests, web typecheck and scoped
lint passed. Synthetic helper and actual Vitest-reporter fixtures prove only
reporting behavior. No database/container run, workflow dispatch/rerun, migration
or repair was performed. Independent exact-head delta review precedes the
coordinator's one new-head run through the unchanged reference workflow. If the
richer result still cannot identify the object, even with a known denial kind,
stop this approach and propose bounded read-only privilege evidence: no third
vocabulary pass, guessed grant or identical rerun. Any access-policy/schema/grant/
user-data remedy needs owner approval and an additive migration with rollback.
All standalone DC-SW1–SW9 gates still precede combined implementation.

### Shared completion integration — current 148 status

**2026-09-08 current status:** [run 34283532254](https://github.com/drrowdev/hybrid-training-app/actions/runs/34283532254)
at `9fe3e4da` passed 10/11 original UI flows, including A1/B1/D, A2, offline
recovery and export. Only C2 failed (7402ms, account source line 479): real Account
POST HTTP5xx headers, Account location and the exact synthetic Auth user still
present at the bounded later sample. This is not an observed Auth error code,
SQL cause or exact throw site, and does not exclude every post-delete/app-side
possibility. Native16/normal148/catalog/5phase4DDL/15contexts/36HTTP/core/main/final
cleanup passed.

Code `bc4ce939ea610563ac515540ac46371eb4572d77`, tested tree
`a247d1df538a01c76cb1ac329837d989fa95e860`, adds the positive lower-layer C3 case:
**eleven original UI flows plus one direct Auth-API acceptance case**, twelve
identities across the same six files (2/2/2/2/3/1). The original eleven registry
identities/order remain; C2 stays index9, D index10, C3 appends at index11.
Fresh native-only and native-plus-custom-reference accounts use the unchanged
C2 arrangement helpers. Exact owned records are read before deletion; each user
gets one existing harness Auth admin deletion, mandatory no-error/Auth404/row-
absence assertions, and the linked user/data must survive the control deletion.
Separate inline 5xx booleans and no-error assertions use existing safe source-line
projection, not messages/codes/bodies or a new protocol. C1/C2/D, teardown, product,
schema, runtime configuration and source-fingerprint mechanism remain unchanged.

All 414 targeted helper/collection tests passed, including actual pinned
Playwright 1.60.0 `--list`: twelve exact identities/six files, zero executed
results/errors, checked private cleanup. Web typecheck/scoped lint/secret scan
passed. **C3 has not executed; no deletion success is claimed.**

Interpret only observed positive-boundary outcomes:
- Control passes, linked deletion fails: reproduction below the app for this data
  shape, supporting investigation but naming no constraint.
- Both direct deletions pass while C2 fails: investigate app boundary/configuration/
  timing, not speculative database repairs.
- Arrangement or control fails: no custom-reference comparison is proved.
- C2 and C3 pass: current acceptance only; historical failures remain unexplained.

If C2 and C3 fail at deletion after the control passed, keep both red and preserve
other results; reproduction is not release acceptance. No branch authorizes a
migration, grant, RLS/trigger change, ordered purge or production action; any needed
change requires source review and applicable owner/operator confirmation.

**Earlier eight-flow milestone:** `95cbfb537884e65e2ec3ba6b67cf3c7ff303628a` is the
immutable eight-flow milestone.
[Core 34258052509](https://github.com/drrowdev/hybrid-training-app/actions/runs/34258052509)
and [full 34258502119](https://github.com/drrowdev/hybrid-training-app/actions/runs/34258502119)
passed; full terminal was 17:44:42Z. All eight passed once, no unexpected,
skipped, retried or flaky-labelled cases, in
5039/2831/4215/7711/4466/5175/3274/4474ms (37185ms total).
Native16/all148/catalog/5phase4DDL/15contexts/36HTTP, core, main and final cleanup
passed. The prior A1 Preview click timeout remains **unexplained**; the shared 5s
readiness checkpoint is not a cause/fix proof. Preserve it and all eight flows.
PR806 was closed unmerged as superseded; source branch `32947ae5eb9e99070006e3a74b5c4df0a33dce60`
and exact B blob `f16b37ee260135344db8adf171f33f57640eef75` remain retained.

PR805 code checkpoint `2e831c2313689f44424811aa3ff439be35ebac22`, tested tree
`3ab5bd91777c36b62916f556be7ad635c38751a3`, imports two byte-for-byte specs:

- PR807 C head `327444f02c1849e26b89051c9c755411a0fb760a`:
  `swimming-account-mobile.spec.ts`, blob `045205b5852cbd36f613286cad7465531f7ba03b`.
- PR808 D head `bddddd16e355ce5df5a9dcbf50e81c272503b583`:
  `swimming-assessment-mobile.spec.ts`, blob `a2f19c74c1cac7534fed57c67bb7a83e068e5011`.

That checkpoint kept the original eight identities in order, followed by C1/C2/D: eleven closed
identities/six files, counts 2/2/2/2/2/1. Attribution adds only account, assessment
and swim-storage IDs; privacy, the two-location cap, durations, ignored
annotations and alert-v2 are unchanged. All six declared paths enter the existing
single tracked-source fingerprint call. The owned Next start command alone gets
a new environment object with the canonical service-key alias from its validated
local snapshot, never from a later-mutated target or shared/build/browser env.

That integration checkpoint was **source-only**, not eleven-flow acceptance. At `d5936320`,
one targeted helper/collection/fingerprint/stage run passed 771 tests but failed
the actual pinned Playwright 1.60.0 `--list` regression through the same dedicated
config: `success=false`, exit 1, loader code unknown, account-spec source attribution.
Eleven exact triples/six files, no report results/errors and successful checked
private cleanup are not proved by that failure. No causal loader/import claim
was established by that failure. Exact imports and strict rejection were preserved;
no alternate config, loader, source weakening or app/SQL repair was attempted.
Web typecheck, scoped lint and secret
scan passed. CodeQL was incomplete: Actions failed, JavaScript database too large.
No live browser/app/server/DB/Docker/CI invocation or additional worker occurred.

**Collection passed after the media-scope correction:** source commit
`e2e4862bed308e4ea1270b50d6aaac9bac565ba6`, tested tree
`84f95c16324bdeb903ad5acbc49b539817233f24`, relocates only the same account privacy
comment/options to file scope and removes the obsolete three-line header.
Playwright 1.60.0 disallows these worker-scoped media options inside `describe`.
The ordered trimmed non-empty comparison against `d5936320` passed (439 lines);
exact expected bytes matched and the actual diff was inspected. C is now
`911c4ca2c32bea51e6b709311f7752aac34a25af`; D's exact blob remains unchanged.
The existing dedicated pinned `--list` regression passed eleven exact triples/six
files, zero executed results/errors and checked private cleanup; safe summary
`success=true`, exit 0, `loaderCode=unknown`, `sources=[]`. Web typecheck/scoped lint
passed. Neither collection attempt executed cases or observed an app/account-
deletion/cascade failure. All fixtures, bodies, guards and configured workers/
retries remain unchanged; file-level media overrides protect generic collection
too, only for this file. No identical-worker-hash or zero-recycling guarantee.

C1/C2 cover authenticated in-memory export and real account deletion; C2 retains
the user-owned custom movement plus set-log/session-movement references until
Delete. **C2 remains OPEN**; teardown is not product proof. A future failure must
be mapped to its exact arrangement/export/UI/deletion/survivor checkpoint before
claiming a cascade or foreign-key cause. D preserves rejected native trials,
history, future-only acceptance, exact decisions/revisions, original/started
targets and both reloads
([DC-SW2/SW5/SW6/SW8](./hybrid-training-design-constraints.md#sw-native-pool-swimming-adr-0079-2026-09-05)).
A's DC-SW7/SW9 lifecycle/regional proof remains intact. All nine standalone gates
remain incomplete: broader progression (plateau/missed/high-effort/reject/override/
scaling), concurrency, analytics, lifecycle and safety/load variants still need
evidence. No production readiness or combined-swimming claim.

Limits stay 30s/case, 300s global, 330s command, 590s phase, 410s server,
35m total/3m cleanup, 45m job; CLI 2.116/default12, private 700/600, source pins and
exact resource cleanup remain. Twelve nominal 30s maxima total 360s, not a promise
of fit within the 300s global cap. There is no ten-case physical limit or permission
to increase caps. If evidence shows overrun, choose a coherent proof-preserving
split, never raise caps, retry blindly or drop regressions. A global timeout can
leave missing cases or empty results and strict `browser-report-schema` rejection
without a ledger; schema failure or wall clock alone proves neither timeout nor
corruption. No numeric timeout-case threshold is asserted.

The coordinator next owns actual Astra START+TERMINAL/artifact even on failure,
then one complete integration+remainder exact-head Opus review and core-only CI.
Accepted full head/core, fresh head/base, no-writer/no-CI guards and full
execution-path review are required before one normal Native16/14836/twelve-case
reference via existing workflow `279507729` branch route, exact `expected_sha`,
both production flags false. PR807/808 remain frozen source artifacts, not merge
candidates; coordinator-only closure unmerged may follow eventual live acceptance.
PR803/native stack804 are unchanged.

**Earlier PR803/805 wiring and recovery:** the original four browser cases and normal
148 migrations / 15 service contexts / 36 HTTP cases passed in
[run 34176424048](https://github.com/drrowdev/hybrid-training-app/actions/runs/34176424048)
at `4f2aa4af480f61df83bbc38b09f29afbbbf5729b`. Opus 5 turn 19 accepted integration;
turn 20 accepted both A source cases.

PR805 checkpoint `3c060e3d` wires exactly six cases: the original four unchanged,
plus A1 lifecycle ([DC-SW7](./hybrid-training-design-constraints.md#sw-native-pool-swimming-adr-0079-2026-09-05))
and A2 regional load (DC-SW9). The closed catalog supplies exact file, per-file
identity/count and total gates; no wildcard selection. All six must pass once,
retry 0, errors 0. Safe ledgers project bounded measured final-attempt `durationMs` with
`attempts`, not retry totals or a promise of test duration. The 30-second case
and all other execution limits remain unchanged.

The expanded [run 34182254665](https://github.com/drrowdev/hybrid-training-app/actions/runs/34182254665)
at `a67123db2f237b82b378c1eb0b9070adb45155c1` passed normal 148 / 15 service
contexts / 36 HTTP cases and the original four browser cases, with verified
cleanup. A1 failed at the checked `deleteUser` error assertion in 8.596s; A2
failed at Log swim visibility after Start in 7.809s. Neither was a test timeout;
actual error values and causes remain unknown.

Narrow recovery `4e778395809c88504cd2379b0c189712af642547` uses exactly one
existing global `bench-press-flat` row for A1 without catalog writes, preserving
all five nonempty snapshots and checked cleanup. Start swim gates on readiness;
its specific SSR-disabled regression failed before the fix and passes afterward.
A2 now polls the owned saved workout for `started` plus a nonempty session link
before the unchanged Log swim assertion and native/region/oracle comparisons.
The readiness hole is real, not a proven exclusive cause of the observed A2
failure. **Custom-movement account-deletion regression remains OPEN in C as a
privacy/release concern**, not fixed or passed by this fixture correction.

265 targeted component/pure tests, web typecheck, scoped lint and secret scanning
passed on the GitHub runner. CodeQL analysis was skipped (database too large).
No live browser/server/DB/Docker run, credential access or CI dispatch occurred
in this recovery. Its pending six-case reference was subsequently satisfied by
the e46 milestone above. All nine standalone gates and production acceptance
are not established.

**Earlier PR803 wiring checkpoint:** the coordinator confirmed the database
milestone passed. PR803 wired the first four-case mobile execution, preserving R1's
safe failed-case ledger and single-use report ticket. The stage seals only after
the writer command settles, keeps process failures primary, validates the pinned
installation before app work, and scopes the cache override to Playwright.
Source hashing includes the consumed app/workspace roots and only the two swim
specs plus their fixtures/setup. Both commands remain awaited; ten seconds of
shutdown delay is observational, not a completion guarantee or a failure alone.

Code checkpoint `230f09b0`: all 575 focused stage/acceptance/helper tests, web
typecheck and scoped lint passed on the GitHub runner. Real browser reference
execution remains pending combined R1+R2 exact-head review and core CI in
parallel, then the coordinator's **one normal-148 + four-browser-case reference**
after all gates and fresh checks. No browser/database execution, dispatch/rerun
or merge occurred in this slice. This does not establish full standalone
[DC-SW1–SW9](./hybrid-training-design-constraints.md#sw-native-pool-swimming-adr-0079-2026-09-05)
or production acceptance.

The remaining checkpoints below are historical.

**Earlier anonymous ACL correction:** nonqualifying
[run 34154417199](https://github.com/drrowdev/hybrid-training-app/actions/runs/34154417199)
at `4b1f51afffa4976c26016097ca939661e9417112` produced complete `P0001` at
migration 147, statement 0, with `SCID` acl/pre/shared `ftfttttt`. This proves
direct `anon` and `PUBLIC` grants and matching grantor/EXECUTE/no-grant-option
shape, not the absence of other grantees. The exact prior normalized set now
includes both; 0147 up revokes both and down restores both. Unknown extra or
missing grantees and wrong grantor/options still abort. No raw ACL ordering
guarantee, helper/body/RLS/journal change or broader cause is claimed.

The completion caller now short-circuits positively absent identity (including
the official missing-session error) to its existing auth result. Other Auth
errors preserve the cookie-bearing RPC path; signed-in permission errors remain
transient and the post-RPC empty-result identity check is unchanged.
Normal acceptance is restored in source with the unchanged diagnostic branch
dormant. 522 focused static tests, web typecheck and scoped lint passed.
Five phases, four DDL steps, 15 service contexts, same-level restoration and all
36 HTTP cases remain unchanged. At that checkpoint, runtime acceptance awaited exact-final-head review
and the coordinator's ordinary 148 run. No database/container execution,
workflow dispatch/rerun or merge occurred in this correction.

**Earlier syntax-only checkpoint:** nonqualifying
[run 34137048733](https://github.com/drrowdev/hybrid-training-app/actions/runs/34137048733)
at `07ef1d5e4a695352621d1c945050d137c2aa3413` localized complete structured native
SQLSTATE `42601` to phase `migrate`, migrationIndex `147`, statementIndex `0`,
without SCID. Shutdown and main/final cleanup closed; Core CI passed; no HTTP
cases executed. Parenthesizing only the shared-body-hash IF CASE in up/down
prevents its internal THEN from ending the PL/pgSQL condition. Historical hash
reconstruction preserves every other byte outside the existing diagnostic RAISE
expressions. No body, attribute, ACL or journal change is involved, and no ACL
cause is established. Normal acceptance is restored in source with the diagnostic
branch dormant and unchanged. Ordinary acceptance remains pending exact-head
review and coordinator-owned execution; the following integration checkpoints
are historical, not runtime proof of this repair.

The [approved remainder](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5569058128)
is implemented on accepted `b338e0d7`, with HTTP/proof checkpoint `df790b09`.
No accepted runtime, migration, rollback, observer, timeout or permission logic
was changed. All three counts remain 148. Closed expectations distinguish 146
(helper absent/original bodies), 147 (private helper/original shared routine),
and 148 (authenticated own-ID helper access/amended shared routine, anonymous
shared completion denied). The exact five-phase round trip applies **0147 down,
0146 down, 0146 up, 0147 up**, comparing same-level restoration at 147 and 148,
with **15 isolated service contexts** across initial148/first147/rolled-back146/
restored147/restored148. These synthetic service contexts are not HTTP/Auth/RLS proof.

The original 30 HTTP cases, payloads and assertions remain unchanged. The
previously additive authenticated helper denial is replaced by exact Alice/Bob
own-ID assertions; anonymous denial and service UUID-or-null success remain.
Added shared HTTP cases cover a ready non-swim owner's completion, identity,
durable receipt and same/new-entry replay; another user's empty result with
unchanged owner session/log data; and anonymous shared non-invocability at restored148.
They reuse real Auth/session fixtures and a seeded movement, not replacement catalog
rows. All six helper/shared names are mandatory in the existing suite:
**36 unique cases collected only**, with 33 literal `it` declarations plus three
`it.each` rows. Denials still accept only 401/403 with 42501 or 404/PGRST202;
404 proves non-invocability, not ACL correctness. Catalog proof and successful
endpoint calls remain required. The 20-second per-test limit and no retries remain.

New negative fixtures exercise each of the 11 shared fields at 146/147/148,
both 147↔148 mismatches, and boundary-independent restored147/restored148 drift.
**526 focused migration/helper/round-trip/config/report tests**, web typecheck
and scoped lint passed. Static fixtures do not prove runtime repair.
At that checkpoint, the 148 integration **had not run against the real temporary stack**.
The then-last [147 run 34096598017](https://github.com/drrowdev/hybrid-training-app/actions/runs/34096598017)
was **24/33 passed**; `40001` and remaining completion behavior were not proved
resolved. Independent exact-head review precedes the coordinator's temporary run.
No database/Docker/Supabase/workflow execution or merge occurred here.
All [DC-SW1–SW9](./hybrid-training-design-constraints.md#sw-native-pool-swimming-adr-0079-2026-09-05)
standalone acceptance remains required before combined swimming; Garmin is later.

The following Slice A/B sections describe historical checkpoints, superseded by
the current status above; their outcomes are not new successes.

### Identity integration — Slice A current status

Core `5e3c938f23fcefcca5e51f09937e93ee68d92664` is independently accepted:
0146, its rollback, journal and core tests remain unchanged. The approved
service-role caller compatibility is part of that core.
[Slice A](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5566040440)
now requires all 147 migrations in the journal, SQL-file count and manifest.

The existing private read-only observer retains its 5-second SQL/10-second
command bounds, 8 MiB capture cap and no-throw projection. Added evidence is
closed: four service baseline capabilities, the helper's exact attributes/body
and permitted callers, and all ten functions' pinned attributes/original/up body
matches. Helper absence is explicit and preserves the other evidence; only a
caller-owned rolled-back expectation permits it. NULL function ACLs are expanded
with `acldefault`: default PUBLIC EXECUTE is an unsafe boundary, not absence.
No raw bodies, ACLs, settings, arbitrary names or backend errors are published.

`manifest.authBoundary` records matched/unavailable/mismatched before RPC.
Enforcement waits until the original canonical RPC stage has been attempted.
RPC failure remains primary, boundary failure is separately recorded, and an
otherwise successful run fails if the boundary is unavailable or mismatched.
The canonical positive ledger and cleanup gates are unchanged.

All 315 focused helper tests, web typecheck and scoped lint pass, using synthetic
evidence and pinned source contracts only. This is **not repair acceptance**.
Last actual [run 34063418887](https://github.com/drrowdev/hybrid-training-app/actions/runs/34063418887)
was at `1af9874f7e88700a2b8687beadffd79b28818d59`: **2 passed, 28 auth-schema
failures**. The original 30 RPC cases were not changed or executed in Slice A.
Slice B is now implemented below; real 147-migration/native-RLS/RPC/service/down-up
proof remains pending.

### Identity integration — Slice B current status

[Slice B assignment](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5566424679)
implements the [reviewed contract](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5566040448)
on accepted Slice A `45533beb`, with runtime checkpoint `39519785`.
Core SQL/down/journal/core tests remain unchanged.

After normal 147 migrations and seed, the same owned private postgres channel
executes exactly one tracked down file and one tracked up file, each as unchanged
source-hash-verified whole-file `psql -c`. Command-local statement/lock timeouts
are 30s/5s, with a 30s command maximum clipped by the existing deadline.
The 147 ledger is untouched; restored catalog/body/attribute evidence and normal
`db:check`, not a no-op migration rerun, supply consistency checks.

All three honest phases (initial-up, rolled-back/before-reapply, restored-up)
record closed boundary/ACL-comparison/caller outcomes and counts. Normalized ACL
comparison material for the ten fixed signatures stays private. Each phase has
three separate read-only service-role transactions: missing identity and two
synthetic subjects, both claim settings reset, native identity checked before
both invokers, and full rollback. Up states also compare helper/native identity.
Date checks use the same request; they prove executability, not identity
sensitivity. The missing-identity safety case handles only P0001 with the exact
authored domain message. No application/Auth rows or replacement catalog rows
are created, and these SQL contexts are not real user/RLS acceptance.

DDL/consistency failure stops before RPC and leaves cleanup unchanged. Ordinary
metadata/probe failure cannot preempt the RPC attempt after restoration; failed
proof is enforced afterward, separately from any primary RPC failure.
The original 30 HTTP cases are unchanged, with three additional required cases:
anonymous/authenticated helper non-invocability and service UUID-or-null return.
Denials accept only 401/403 with 42501 or 404/PGRST202; a 404 is not ACL proof.
The canonical validator/config remain unchanged; an additional runner assertion
requires the three named cases and at least 33 total cases.

Focused synthetic helper/config/report tests, web typecheck and scoped lint are
not migration proof. No database/container/Supabase/workflow execution or merge
occurred; last actual run 34063418887 remains **2 passed / 28 auth-schema failures**.
Independent review of the exact complete integrated head precedes the
coordinator-only temporary run. Full standalone
[DC-SW1–SW9](./hybrid-training-design-constraints.md#sw-native-pool-swimming-adr-0079-2026-09-05)
acceptance remains required before combined swimming; Garmin remains later.

### Earlier read-only auth privilege evidence

[Run 34061180463](https://github.com/drrowdev/hybrid-training-app/actions/runs/34061180463)
at `fc364e2534e361c378e0f88a887c3504b44bc009` supersedes the denied-object
uncertainty above: all 28 failures identify schema `auth`, with complete
diagnostics, zero invalid records and zero unknown permission kinds. Core/identity,
official default services/readiness, 146 unchanged migrations, catalog consistency
and both cleanup paths passed. RPC remains **2 passed, 28 failed, none
pending/todo, no timeout**. Actual owners, grant options, role membership and
effective privileges have not yet been observed.

[Authorization 5562400372](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5562400372)
adds `apps/web/scripts/swim-auth-privileges.ts` and one call from the existing
runner, after successful migration/catalog checks and before RPC. The fixed query
uses the already verified owned `target.dbId` and private postgres psql channel.
It begins READ ONLY, sets a 5-second statement timeout and rolls back. The command
uses both capture and allowFailure, with a 10-second maximum still clipped by the
existing deadline and cleanup reserve. The existing 8 MiB stdout cap and child
termination behavior are unchanged; logs stay private.

Only fixed catalog objects are resolved: postgres, swim_writer, supabase_admin,
auth/public schemas, `auth.uid()` and
`public.swim_create_plan(date,date,jsonb,jsonb,jsonb)`. OID predicates are guarded
against missing roles/objects; owner lookup is restricted to those objects.
The strict projection reports connection identity as postgres/other, role flags,
membership/inherited access, effective schema/function privileges and grant
options, three closed owner classifications, and the exact creation function's
SECURITY DEFINER/stored row_security classification. Unknown owners become
`other`; missing owners do not. Duplicate row_security entries or required NULLs
are unavailable, not false privileges or an assumed setting. Raw config, ACLs,
function bodies, arbitrary names, user data and backend errors are not published.
No auth or swimming function is executed as a probe.

`manifest.authPrivileges` is either available with the validated observation or
unavailable with a fixed reason: command-failed, timeout-or-output-limit,
invalid-output, or missing-or-ambiguous-catalog. A timeout/overflow discards even
otherwise valid captured data. Diagnostic failure never replaces the original
RPC result, alters the 30-case gate or skips cleanup.

Migration 0145's authored grant is not proof of grant authority at runtime.
Effective EXECUTE includes PUBLIC and inherited privileges; a true swim_writer
result for `auth.uid()` does **not** establish that this migration granted it.
Schema USAGE and grant-option evidence discriminate the current failure.
The observed image is `ghcr.io/supabase/postgres:17.6.1.165`, digest
`28f0e16a019e648089fc1a6d333549a55548f6019c15ae4bd7cd58b989027518`.
Do not substitute an older baseline or infer catalog facts from a fingerprint.

All 293 targeted acceptance-helper tests, web typecheck and scoped lint passed;
fixtures establish reporting behavior only. This implementation did not execute
Docker, a database, Supabase or a workflow, and changes no access policy, migration,
runtime feature, service, network, dependency or canonical RPC report.
Independent exact-head review and fresh guards precede one new-head manual run
through the unchanged workflow. If evidence remains insufficient, record exactly
what is missing and reassess, with no identical rerun or diagnostic expansion.
Any access correction requires a specific owner decision and independently
reviewed additive migration/rollback, not a repeated grant or privilege bypass.
Full standalone [DC-SW1–SW9](./hybrid-training-design-constraints.md#sw-native-pool-swimming-adr-0079-2026-09-05)
acceptance still precedes combined implementation.

### PR805 B6/B7 display checkpoint — 2026-09-10

Coordinator's full34442610426@32e0f40f ran frozen22 once:20passed/2failed,
no skips/flaky. B8/E1/A3 now pass; B6/B7 reach the exact course display assertion.
Their course checks now use the existing first-summary-section convention and
await the stored workout's exact URL. Existing SSR machinery proves duplicate
course/step text globally versus one course in the summary for both generated
budget workouts. All22 identities and reload/storage assertions are preserved.
Local567 tests and private Playwright1.60.0 collection passed; new-head browser
acceptance remains pending. Exact source tree, commands and limitations are in
the appended B6/B7 checkpoint in `HANDOFF.md`; prior checkpoints remain historical.

### PR805 initial-Finish coordination checkpoint — 2026-09-10

Previously omitted source9419d815 scopes B6/B7 reload equality to the unique
whole workout page `main.cp-main > main`, preserving exact budget/course and
DB equality. Coordinator full34445940362@9419d815 ran frozen22 once:
20passed/2failed/0skips/0flaky,124710ms; **B6/B7 now pass3131/3350ms**.
A2 fails its initial-Finish result assertion at745 (7711ms), before editing;
post-start observation reached, a2-edit unreached. A3 fails initial-Finish
Edit result visibility at1003 (8213ms). Other20 including A4 pass; core/native16/
normal149/catalog/identity/Auth36HTTP/FK and both cleanup phases pass. No raw
historical evidence establishes a cause. Main browser failure stays failure.

Under DC-SW8, the real shared flusher now joins concurrent callers and honors
overlapping triggers with fresh FIFO snapshots before settlement. Deferred-promise
regressions on unchanged source demonstrate two stranded native completions
(initial/final empty-snapshot boundaries) and loss of completion notification
at a replaced auto-flush subscription: corrected baseline12pass/3fail, fixed15pass.
Expanded21 flusher tests protect all modalities, single send per lease, transient
STOP (including new batches), occupied leases, offline recovery, exact receipts,
shared failure recovery and subscription cleanup. No UI, canonical view,
completion action, ownership, bounded retry or dead-letter policy changes.

Source3385edb3, tested tree81ea3eba3308f356b37d4f59e76f40931783c689:
12 existing suites653passed; private installed Playwright1.60.0 actual collection
preserves exact22/six files2/4/4/8/3/1/zero execution/errors/private modes/cleanup.
Scoped lint/web types/offline docs drift/diff and secret scans pass. CodeQL
returned no alerts but no usable analysis (Actions failed; JavaScript too large).
HANDOFF's latest top checkpoint records exact commands and evidence limits.
These controlled source failures are **not proof of historical A2/A3 causation**
or new-head browser acceptance. B6/B7 fixes, B2/A4 and all22 acceptance sources
are unchanged. Coordinator inspection/exact-head core/ONE new-head full22 remain;
no live browser/data work, delegation, dispatch, timeout increase or broader scope.

### PR805 A7 bounded Finish observations — 2026-09-10

Latest full34467283585attempt1@632 ran frozen25 once:24pass/1fail,
0flaky/skipped,134031ms; only A7 failed9112ms at first-Finish summary.
Restored exact Notes/draft now passed; canonical completion/future rejection
remainder was not reached. Core34466774500, original24, first10 non-browser
stages and both cleanups passed. Main remains failed, not25/25.

Owner's “Allow two bounded observations (Recommended)” is a narrow exception:
only a7-finish/a7-finish-transport at index24, original five-second assertion,
same25 and limits. Source c4f7a6fe (early checkpoint6af346d0) adds exact original
request/session/owner/receipt pairing, one abortable no-retry receipt read and
one finite closed UI snapshot; original assertion/error stays primary.
Duplicate/foreign/stale/unavailable evidence cannot imply success; HTTP2xx is
not canonical completion. A3/A4, all original24 and remaining A7 oracles are
unchanged. No product cause/fix, schema/RLS change or broader diagnostic approval.
Under [DC-SW7/SW8/SW9](./hybrid-training-design-constraints.md#sw-native-pool-swimming-adr-0079-2026-09-05),
1132 affected tests, scoped lint/types and private Playwright1.60.0 collection
passed (25/sixfiles2/4/7/8/3/1, no execution). CodeQL returned no usable analysis.
Exact commands/limits are in HANDOFF. Coordinator source/model/ref inspection,
exact-head core then ONE full25 remain pending; diagnostics-only future success
is not a causal product-fix claim. Seven of nine gates covered; A7/concurrency
and separate combined/production approvals remain open. No raw logs fetched.

### PR805 B9 source after accepted25 — 2026-09-10

Coordinator accepted full34481788221attempt1@60e5:25 passed once,0 unexpected/
flaky/skipped,143518ms, all11 stages and both cleanups, after core34481195293.
Eight of nine standalone gates now have runtime evidence. Historical failed25,
accepted24 and accepted22 remain separate. Under DC-SW5/SW7/SW8, B9 alone adds
two same-user UI stale-decision phases: recommendation Accept and existing
Pause → Preview dates → Accept dates and resume. Original requests, one winner,
explicit stale rejection, winning reviewed schedule and retained issued/
primary/history state are checked before both pages reload. Strict26 preserves
the accepted25 prefix; sixfiles2/4/7/9/3/1. Private collection passed, not runtime.
Coordinator exact-head core then one frozen26 remains required. No product,
storage/RLS/workflow/deadline changes or new UI; combined and production remain
owner-gated. HANDOFF carries the exact evidence boundaries.

## 2026-09-11 — Standalone usability repairs (PR805)

Swimming-first onboarding saves the existing completion marker after common
profile fields, without strength equipment, assessment, training maxes or a block.
Swimming is a native choice within New plan and remains accessible in Edit plan.
Defaults consult the active primary plan's materialized strength dates using the
planner's calendar conversion, including native and fixed/explicit schedules.
One domain helper selects spaced free weekdays and derives overlaps; unavailable
reads fail closed. Submit reloads the schedule and requires current-context
confirmation for overlap, recording the override in existing decision JSON.
Issued snapshots now supply canonical stroke-specific drill, effort and focus
guidance without changing prescriptions, saved targets or calibration.

Contracts: [DC-K4, DC-SW2/SW3/SW5/SW7/SW9](./hybrid-training-design-constraints.md).
The existing first blockless E2E case now traverses actual onboarding and New
plan; frozen26 is unchanged. Offline unit/type/lint and collection evidence are
recorded in HANDOFF; no fresh runtime acceptance, account access or deployment
is claimed. Combined programming remains deferred.
