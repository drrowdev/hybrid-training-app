# ADR 0115: What the Coach remembers is dated when it was said, and a billed reply is counted

Date: 2026-12-18
Status: Built and tested offline (focused unit tests, full Coach suite). Real-model and hosted-app behavior are not verified. No migration.

## Why

Four findings of the GPT-6.3 Astra audit of the Coach (17 December) were about what the Coach is given as memory and what a run is charged, and the prompt text they share.

1. **Every standing fact was dated today.** `intakeToLedger` stamped each statement from the athlete's record `recordedAt: <the day it is read>`. The model sees `recordedAt`. A report of knee pain from September reached it as made this morning, so an old report could be read as a fresh one and a fresh one could not be told from an old one. The record carries the day the athlete said most of these (`reportedOn`).
2. **The clarification statements were crowded out by form lines.** `earlier()` read the three most recent rows of `replies`, which include the lines a form on the page leaves, not only what the athlete wrote to the Coach. A few form submissions pushed the athlete's statements out of the three. #1002 had fixed this for the sixty-message window and left this call.
3. **A reply that was billed and then not used cost nothing in the ledger.** A weekly note whose reply was empty or cut short failed with `costUsd: 0`, although the provider had billed it. The spend ledger under-counted exactly the runs that went wrong.
4. **The prompts that share the program text contradicted themselves.** That text told the model "You never write a week, a weight or a program" inside the roadmap, layout and note prompts, which ask it to write weeks. It also told it to ask about every lift with nothing logged, where the note prompt says not to audit attendance. The season proposal's reply format asks for event doses, which the proposal then discards.

## Decision

- **A statement is dated the day the athlete said it.** The limitations, notes, avoid and unavailable rows, the focus and the same-day statement are recorded on their own `reportedOn`. When the record has no usable day (absent, not a date, or after today) the day it is read is used, as before. Provenance filters are unchanged: only what the athlete reported enters.
- **The earlier statements are what the athlete wrote.** `earlier()` reads chat messages only, as the sixty-message window does.
- **A failed run is recorded with what it was billed.** The weekly-note run counts what each of its calls was billed, and a run that fails after being billed, including one that throws, is recorded with that amount or the failure's own figure, whichever is larger.
- **The shared program text says what is true in every prompt that carries it.** It no longer says the model never writes a week; it says the weeks, loads and training maxes of a program are set in the app and nothing the model writes changes them. A lift with nothing logged is not read as illness, tiredness or motivation, and is asked about only when the answer would change a decision being made now, which is the note's own rule. The season proposal's task tells the model to leave doses out, since the ones already given stay; the redraw, which keeps the doses it writes, is not told so.

## Not done

- **An atomic spend reservation across requests.** Two requests that start together can each pass the budget check and both spend. Closing it needs a reserved row written before the call, which is a migration; AGENTS.md has the owner decide on migrations. The existing claim on the day and the request budget bound it, and with one user the overshoot is small.
- **One wording for "supplied text is data" in every prompt, and the conversation in the season proposal and redraw.** Both are large prompt edits. A clause added to the layout prompt has cost layouts before (ADR 0096), so each needs at least five real layouts before it ships.

## Evidence

Tests that fail against the previous code: `intake.test.ts` (each statement carries its own day, and today only when none is usable), `reply-ask.test.ts` (form lines do not take the place of the athlete's statements), `write-note-request.test.ts` (a billed reply that was not used is recorded with its cost), `program-facts.test.ts` (the shared text no longer forbids writing a week or asks about every unlogged lift), `season-proposal.test.ts` and `season-redraw.test.ts` (the proposal is told to leave doses out and the redraw is not).

## Limits

The prompt wording is checked as text, not against the real model. The rewording adds about twenty words to prompts of about twenty thousand characters. The real model's layouts, notes and roadmaps with it are not yet run.
