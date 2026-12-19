# 0124. Commit a Coach change against the version it read

**2026-12-19.** Extends ADRs 0088 and 0096.

Two tabs can apply or decline the same proposal, or edit the plan while a note
is being written. Reading the version a second time before a write still
leaves a gap. Migration 0178 makes PostgreSQL advance `coach_state.updated_at`
on every update, even for two writes in the same millisecond. Pass the exact
timestamp string back; converting through a JavaScript Date loses precision.

- `coach_finish_note` conditionally writes the plan and finishes a running
  claim in one transaction. A stale result keeps neither. The caller records
  the failed attempt and its cost as before.
- `coach_keep_change` locks the matching state before approving the owner's
  pending intake or season proposal, or marking an approved one undone.
  An intervening decision, a stale version or a duplicate undo cannot change
  the plan. An error rolls back both writes. These are service-only invoker
  functions. The optional signed undo recipe still follows acceptance; a
  missing or oversized recipe means there is no undo to offer.
- Bringing the plan back to this week and replacing an import use
  `coach_replace_plan` with the version read. A first import inserts rather
  than replacing a concurrent creation.
  Sharing changes only the setting. A lost carry stops the request.

Injuries and swim facts remain writes with the athlete's client and existing
RLS. Injury compensation checks the version returned by the mutation and
filters the restoring write itself; earlier signed recipes remain readable.
Profile writes compare the version read before the change. These requests
are **not** in the service transaction. A crash between calls, or an edit
partway through a multi-row undo, can leave a partial change. A single
transaction across these clients would require a separate authorization
decision. Calendar, workout and swim-plan modules keep their own writers.

## Why a column

An accepted revision includes evidence and both skeletons. The 4 MiB check
on `roadmap` should bound the active plan, not the number of decisions.
On a full write `roadmap` holds the head and `revision_archive` its exact
ordered JSONB prefix. Old rows start with an empty prefix and are read as
before. The store reads both in one snapshot, reassembles the logical
chain for comparisons, undo and note readers, and splits it anew on write,
including after a rewind. Intake-only edits leave both intact. This is
not a limit on read or request size: the complete history still travels
between the database and the server.

The history is observable outside the engine in past comparisons. Replacing
or rewinding the plan replaces its chain; erasing the state or account
removes the archive with it. The column shares the original row's policies
and lifetime. The athlete-writable memory ledger is unsuitable for trusted
plan history and has a 16 KiB entry limit. No new table, policy, export
section or data sent to the model. The personal download did not include
`coach_state` before 0178 and still does not.

## Rollout and reversal

Do not apply without owner approval. Apply 0178 in one transaction and
refresh the API schema cache. Existing rows need no backfill. The original
five-argument `coach_finish_note` stays in place for unsplit rows. Drain
old requests, including scheduled runs and imports, before switching on
new writers: old readers see only the head once a plan has been split.

The first write with a nonempty archive fences subsequent legacy plan
and intake updates on that row, including an old note that was already
running. The trigger checks the locked row. Versioned functions request a
fresh timestamp with `updated_at = NULL`. The legacy fence runs first by
trigger name, then the timestamp trigger supplies the non-null version.
This avoids a custom function setting rejected by the Supabase migration
role. The marker identifies the writer protocol, not the caller's privileges.
A rejected legacy finish rolls back
the note too. Sharing can still change. A server released before 0178 can
read unsplit rows but stops guarded changes when the archive column is
absent. Missing RPCs never cause a fallback to the older protocol.

To reverse, drain writers again and run the down migration as one
transaction before switching back. It locks the table and checks every
reconstructed roadmap against the original constraint. If any will not
fit, it refuses before changing anything: keep 0178 and its matching
server. Do not truncate or discard evidence for a downgrade. Otherwise it
joins each prefix to its head and removes the new functions and column,
leaving the original RPC unchanged.

`packages/db/integration-tests/coach-state-rehearsal.mjs` exercises this
on a fresh disposable loopback PostgreSQL cluster with synthetic rows.
