# ADR 0119: A report the coach asked about stays in view until it is answered, and the season is drawn knowing what the athlete wrote

Date: 2026-12-18
Status: Built and tested offline (focused unit tests, request tests, full Coach suite). The real model is not involved: one sentence was added to the roadmap prompt, which is not run against it. No migration.

## Why

The GPT-6.3 Astra audit found that unresolved health information had no durable place. An injury report that lacks where it is or how bad it is is deliberately not filed (the interpreter asks one question and leaves the change out), and what the athlete wrote then expired in three ways: the interpreter's reader of recent turns looks back twelve hours, the note's conversation is the sixty latest messages behind the last three notes, and each message was cut at 400 characters. A report that was asked about on Monday and answered on Friday was, by Friday, no longer in front of the interpreter that would file it. Season proposals and redraws were given no conversation at all, so a change to the season could be drawn without what the athlete had just written about a shoulder or a knee.

## Decision

- **What the coach asked about and was not answered stays in front of the interpreter for a month.** `unanswered` reads the athlete's chat words of the last thirty days that the coach asked a question about and that have no answer recorded, other than those the twelve-hour reader already gives, the last three of them, and the interpreter is given them with the day each was said and the question asked. It reads the whole period and not its latest few, so a burst of other messages does not push the report out. An answer, read with the statement in front of the interpreter as before, ends it. This keeps the existing rows (no new store, no migration): the unfiled report is the statement and the coach's own question, which are already kept.
- **A message is given whole up to 1,000 characters,** not 400: enough for a report of an injury with where it is, what brings it on and how long.
- **A change to the season is drawn knowing what the athlete wrote.** A season proposal made after a note, a retry of one, and a redraw for events the athlete told in chat are given the same conversation as the note, in the brief's `revising.conversation`, with one sentence in the roadmap prompt saying how to read it (a later statement overrides an earlier one on the same matter; what they wrote of an injury, pain or illness stays open until a later statement ends it).

## Evidence

`reply-ask.test.ts` (the unanswered reader: a report from nine days ago stays after fifty later messages, an answered one and one with no question do not, a statement from forty days ago does not and does with a longer read, the last one only when asked for one, only this athlete's; and through a request, an unanswered report from five days ago is in the interpreter's brief with its day and its question), `conversation.test.ts` (an injury report of about 700 characters is given whole, a longer one is cut at 1,000), `season-proposal.test.ts`, `season-redraw.test.ts` and `write-note-request.test.ts` (the conversation is in the brief when there is one and absent when there is none; through the note, what the athlete wrote since is in the season call).

## Limits

- An unfiled report is not a limitation on the injuries list until it is complete, and so does not change what a layout may ask for. Until then it is in front of the interpreter and the coach, not enforced by a check.
- The 1,000 characters at the 60 messages a note reads cost at most about 15,000 input tokens a call if every message were that long; at the owner's message rate it is a few cents a month.
- The new roadmap sentence is not run against the real model.
