# ADR 0088: Coach memory and proposal storage

Date: 2026-11-21
Status: Storage work requested by the owner on 2026-11-21. Migration 0171 is
additive and unapplied to any hosted database; applying it needs separate
approval. Nothing reads or writes these tables yet, and no model is connected.

## Decision

The AI coach needs memory of what the athlete says and what it does, and its
proposals must be reviewable and approvable exactly once. Two user-owned tables
hold that, and the database enforces the parts that must not depend on the
coach behaving.

`coach_memory` is an append-only ledger. Each entry has one of six kinds and
exactly one legitimate author:

| Kind | Author | Meaning |
|---|---|---|
| `statement`, `decision` | athlete | What the athlete said or chose. |
| `observation`, `action` | app | What the app recorded or did. |
| `hypothesis`, `proposal` | coach | What the coach inferred or suggested. |

A check constraint pins that table, so a coach inference can never be stored as
something the athlete said. The `authority` topic, where the athlete grants what
the coach may do unasked, accepts only the athlete as author. A correction names
the entry it replaces; a composite foreign key requires the same owner and the
same topic. Entries are never edited, and the athlete may erase them.

`coach_proposals` stores each proposal once, keyed by the digest of its basis
and items. The digest is what an approval names, so a retry finds the same row
and a changed proposal cannot be approved under an old one. A proposal is
decided once and is then final.

## Schema discipline

Top-level columns are the ones the application reads without opening a blob;
everything else is in `data` or `items`.

| Column | Purpose and removal |
|---|---|
| `id` | Entry identity and the target of a correction; account deletion removes it. |
| `user_id` | RLS and account cascade boundary. |
| `kind`, `source` | The authorship rule above; observable by the application. |
| `topic` | Which memory an entry is about; bound to corrections. |
| `recorded_at` | When the entry was made; ordering and display. |
| `valid_from`, `valid_until`, `standing` | Whether a statement is in force on a date; a standing entry never expires. |
| `supersedes` | The earlier entry this one corrects. Cleared if that entry is erased. |
| `data` | Entry content, at most 16 KB. |
| `digest`, `basis` | The proposal's identity and the version it was derived from. |
| `status`, `decided_at` | Pending, approved, rejected, stale or superseded, and when. |
| `items` | The proposed changes, their verdicts and reasons, at most 64 KB. |

Derived state, such as which statements are currently active, is computed by
`apps/web/src/lib/coach/memory.ts` and is not persisted.

## Security posture

Both tables are RLS-protected with `user_id = auth.uid()` policies and granted to
`authenticated` only. `coach_memory` has no update policy or update grant. A
trigger rejects edits for every role, including the service role; the only
permitted change is clearing `supersedes` when the referenced entry is erased,
which the foreign key performs. A proposal's content cannot change, and a
decided one cannot be decided again.

The database cannot tell a human action from a model action that runs with the
same session. Approval and grants therefore must be reachable only through
explicit user actions in server code. The memory ledger records both the
decision and the resulting action so a reviewer can audit them.

## Account data

Both tables cascade on account deletion, are included in the data export, and
the athlete can erase entries individually. The down-migration refuses while
either table holds rows, because dropping them would erase an athlete's memory.

## Not decided here

How the app applies an approved proposal, which model provider is used, and what
health data may be sent to it. Each needs its own approval.
