# 0126. Isolate the Head Coach journal from the live calendar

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
recent sessions and set records per sport where available. They are views
of the same work, not additional load. The most recent set record per sport
remains available even outside that window. Follow-up retrieval uses both
the open question and the answer. The combined watch and manual brief uses
the Garmin sharing tier under ADR 0096.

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
An approved phase carries through ordinary weekly updates. Earlier plans
without these estimates still load and retain their original rationale.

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

**Comparison (2026-12-28).** The owner authorized one second proposal after
a changed record superseded the first. The same `trial` command accepts
`HEAD_COACH_COMPARISON_BINDING`, the SHA-256 of the JSON array of
`comparison:` followed by the scope, the record revision and the journal
version. Coaching stays off. The journal must hold only the first request,
its reply and that one superseded proposal, and the planned week must not
have started. The model gets the same question with the current record,
days, delegated sports and standing instructions, without the first reply,
proposal or follow-up question. Success adds the new proposal and its
messages and, like any proposal, clears a pending review flag. The claim writes `comparison` into
`definition` and every later write keeps it, so a journal is compared once,
whether or not that attempt succeeded. The $0.50 guard and monthly ledger
apply unchanged. Code from before this change cannot read a journal that
carries the field.
