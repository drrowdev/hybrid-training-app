# ADR 0121: A change to the season the coach proposes is read by a second model before the athlete is shown it, when it is turned on

Date: 2026-12-18
Status: Built and tested offline (scripted models: focused unit tests, request tests, config test). It is off unless `COACH_REVIEW=1`, and it has not been run in the application against the real model. No migration.

## Why

The GPT-6.3 Astra audit found no independent reviewer of the coach's consequential changes, and recommended a targeted one rather than more autonomous coaches: "Retain useful specialist capabilities, but consolidate around the production pipeline. Do not add four more autonomous coaches. A targeted independent review of consequential changes would offer more value."

A reader of that kind already existed, offline (`revision-reader.ts`, run by `coach-roadmap.ts --read`): a different model is shown what the athlete said, what they did and every week a revision changed, and says which change is argued for by those and whether the coach's account matches the weeks. On a four-week backtest it found a revision that cut riding by 40 to 60 % on the strength of one lived week, which the checks had accepted (the log's entry on the second reader). Nothing in the application used it.

## Decision

**Amendment 2026-12-19 (supersedes the original reporting rules below).** The optional reader gets the writer's roadmap brief, including conversation, ratings and response, plus the measured changes and the writer's account. Athlete words are data. Findings ask the athlete to check a change rather than declaring they gave no reason. All findings are considered; figures unsupported by the computed changes are withheld. A failed, unreadable or incomplete review produces a warning without changing the candidate or blocking acceptance. Still off by default; tested with scripted calls only.

- **The offline reader is the production reader.** A change the coach proposes to the season after a note, or again when the athlete edits it, is read by `REVISION_READER_SYSTEM`, with the same brief and parser as offline, after the checks of the weeks have accepted it and before it is kept. Nothing new is written for the reader to say.
- **It is shown and nothing more (DC-K4).** What no word of the athlete's and nothing they did argues for (a line that names the weeks and the change and ends "nothing you said or did argues for it.") and what the coach's account says that the weeks do not show are added to the proposal's warnings, three lines at most. The proposal stays as the checks accepted it and the athlete accepts or declines it. A reader that fails, cannot be read, or lists no change for weeks that differ (it has checked nothing) leaves the proposal as it was.
- **A figure the reader states that nothing it was given holds is said so beside it,** with the sentence the chat answers use (`noRecordOf`): the reader's lines are claims too.
- **It is a different model from the one that wrote the change.** The application's coach is at the routine tier, so the reader is at the plan tier's deployment (`gpt-6-3-astra`), at high effort unless `COACH_PLAN_EFFORT` says otherwise, with 8,000 tokens of output, asked once, inside the month's limit and the ledger of the request.
- **It is off until turned on.** `COACH_REVIEW=1` asks for it; any other value, or none, does not. It is asked only when the request has at least 45 seconds left (`MIN_REVIEW_MS`): the season change takes most of a request, and a read that would end in a timeout is paid for and shows nothing.

## Not done

- **Week layouts are not read by a second model.** A layout is already held to the checks of `checkLayout`, the guidelines and the athlete's stated runs; a reader of one would be a new prompt with no offline record, and the audit asked for a targeted reviewer, not one on every output.
- **The season the coach draws again for events the athlete told in chat is not read.** The athlete wrote the change in their own words and is shown the phases before accepting.
- **A change argued for by one lived week** is `arguedBy: lived` in the reader's reading and is not shown as a line: the reader says in `restsOn` how many weeks it rests on, but that field is free text and nothing in code reads it.

## Consolidation

The running specialist (`run-orchestrate.ts`, `run-specialist.ts`) writes the run slots of a whole `CoachPlan` and is called by four evaluation scripts and its tests; the application writes a week's runs in the week's layout. It is kept and marked offline in its header, and no second path is added.

## Evidence

`season-proposal.test.ts` (the reader's lines beside the change in the athlete's day format, its cost counted, and the reader is sent the weeks that changed with the coach's account and none of the athlete's sleep, heart rate or stress; a figure nothing holds is said so, and no more than three lines; a reader that throws, cannot be read, or lists nothing is the change as it was; none is asked for a change that is nothing, refused or stopped; through a retry of the proposal, the reader is asked after the season call, from the plan tier's deployment), `write-note-request.test.ts` (after the note's proposal, with `COACH_REVIEW=1`, from the plan tier's deployment at 8,000 tokens, asked once; never with the flag absent, 0, `true` or empty; not asked when less than 45 seconds are left, and it fails if that limit is removed), `config.test.ts`.

## Limits

- Not run against the real model inside the application. The reader and its prompt were run offline against a backtest (the log's entry on the second reader), as the routine tier. The first real use is owed: five season changes read, looking at whether its lines are things the athlete would want to see. Its cost at the plan tier has not been measured; a note's is about thirty cents there.
- Whether the plan tier at high effort finishes inside the 45 seconds or more a request has left is not known. A read that times out is paid for and shows nothing.
