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
