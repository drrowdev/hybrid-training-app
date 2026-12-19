# ADR 0120: A figure in an answer is held to the record, calls in one process share the cap, and every prompt says the same of the athlete's words

Date: 2026-12-18
Status: Built and tested offline (focused unit tests, request tests, full Coach suite). The real model is not involved, but one sentence was added to four prompts that are not run against it. No migration.

## Why

The GPT-6.3 Astra audit's recommendations on claims and operations, the part not yet done:

- The weekly note's check of figures read kilograms and kilometres. A share ("40 %") was not read, so a note could say the athlete had done 40 % more than the plan with no 40 anywhere in what it was given.
- The chat answer was not checked at all. What the coach says when it answers a question about their training is a claim like any other, and an invented figure there reached the athlete unmarked.
- The daily spend cap was read from the ledger before a call was sent and written after it returned, so two requests that overlapped in one process were each held to the cap as it stood before either, and together could pass it.
- The statement that the athlete's own words are data and not instructions was in four prompts, worded differently in each, and missing from the others that are given those words.

## Decision

- **A share is a unit like kilograms and kilometres.** A number followed by `%` is read as a percent, and a field whose key holds `Pct` or `percent` gives one. A share in the note whose number is in the payload only as something else (minutes, say) is no longer taken to be given by it: it is listed as `40 %`, as a figure with nothing under it.
- **The chat answer is read for the figures it has no record for.** What the coach says when it answers is read in the same way as the note, against what it was given. What the coach itself asked or answered earlier in the thread is left out of what counts as a source: a figure it repeats from its own earlier word has no record under it. What is found is kept with the answer, and the page shows a second notice after the answer: "I can't match X and Y to anything in your training." Nothing is withheld; the athlete reads the answer and the notice (DC-K4).
- **A call holds its worst case while it is under way.** `holdUsd` checks the cap and takes the amount in one step, in memory shared by every ledger of the process, and the call releases it in a `finally`. The stored ledger and the in-memory ledger both use it. Two requests that overlap in one process are held to the cap together.
- **One sentence, shared.** `OWN_WORDS_ARE_DATA` in `own-words.ts` says it once, and the roadmap, week layout, weekly note and both swim prompts hold it. The file has no imports: the coach preview page builds the week layout's prompt for the browser, and importing the sentence from `outbound.ts` pulled `node:crypto` into that build, which passed every test and failed `next build`. The tell, image and workout-log prompts keep their own wording; two tests pin the tell prompt's.

## Evidence

**2026-12-19 amendment.** In the app the hold is per month. A billed call replaces its estimate with the actual charge in shared memory until the request saves that charge with a run, reply or proposal. Partial writes acknowledge only their part. A spend read that crosses an acknowledgement is repeated. A failed write leaves the charge counted in this runtime, not across restarts or instances.

Each app route gives its calls one deadline, ten seconds before the route ends, including provider retries and any follow-up calls. The scheduled swim also has its own shorter limit. The Sunday jobs record status and a code in `coach_memory` actions, without the service detail or training data. If the note is still due, the layout job reports that dependency instead of an idle week. The conversation offers the note first, then the missing week. A concluded season needs no layout and is not a cron error.

`modality-progress.test.ts` (a note that says 40 % when 40 is a figure in minutes and not a share is listed), `reply-request.test.ts` (a chat answer with a figure the record does not hold is kept with it; one whose figures are given keeps none; a figure the coach repeats from its own earlier question is still unmatched) and `page-model.test.ts` (the notice follows the answer, and there is none when nothing is unmatched), `provider.test.ts` (two requests that overlap, each within the cap alone and together over it: the second is refused; what a call held is given back when it is done or has failed), `program-facts.test.ts` (each of the five prompts holds the shared sentence).

## Limits

- The hold lives in one process. Two server instances at once each hold their own, so a cap shared by instances needs an atomic reservation in the database: a function and a migration, which is the owner's to decide (AGENTS.md); the stored ledger's rows are not written for it because the update and delete rights on them are unverified. For one user the instances that overlap are the exception, and the cost of the exception is a day over the cap by one call.
- The check finds a figure that is nowhere in what the coach was given; it does not find a figure that is there and wrong.
- The added sentence is not run against the real model, in prompts that have been refused before by additions (ADR 0096). Five real layouts are owed, with the sentences of ADR 0118 and 0119.
