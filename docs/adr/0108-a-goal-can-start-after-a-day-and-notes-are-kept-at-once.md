# ADR 0108: A goal can start after a day the athlete names, and what they tell the coach to remember is kept at once

Date: 2026-12-12
Status: Built and tested offline (unit tests; the real model on the owner's export and season, with the season drawn again). No migration. The hosted app is not verified.

## Why

The owner asked for a 70.3 plan with no race, "a duration that starts after my next Hyrox Race". The coach asked how the goal sits with the events on the calendar, the owner said "yes, alongside", and the coach put a note on a card: "Start a 16-week block for 70.3 fitness after the 20 December 2026 HYROX Doubles ...". The owner had to apply it, and after applying it the coach did nothing more. His words: it stops again after it asks to confirm a memory; it should continue, and not ask him to confirm what he just said in chat.

Two causes, both in what the app allowed:

- **A goal could only start this week** (ADR 0098, ADR 0103). The interpreter was told a goal is trained for from this week and never to put it after an event, so a goal that follows an event was something none of its kinds held. It fell back to a note, which holds what the athlete said and changes no plan. The first message was rightly answered with the question of how the goal sits with the other events; the answer to it, on the real model, was a note in 4 of 4 runs.
- **Every reading was a card to apply**, including one that only records what they asked the coach to remember.

## Decision

- **A goal can say what it starts after.** `add-event` with `goal` takes `after` (YYYY-MM-DD), the last day before it starts. Its weeks are counted from the first Monday after that day (`goalDateFrom`, whichever day of the week `after` is), and the day it is ready by, the Sunday that ends the last of those weeks, is worked out in code from `weeks` and `after`, as it already was from `weeks` alone, and not by the model. An `after` that is not a calendar day, or is before today, is not read and is put to the athlete as something that could not be taken. Nothing is stored beyond the day the goal is ready by: the season is drawn for the events as they are, with the other events kept, and the athlete sees the weeks it comes to and applies them, as for any change to the season.
- **The prompt changes in two places.** A goal is trained for from this week unless they said it starts after something, and then it is given with `after`; a goal that starts later is never a note. The rule that the goal is never put after an event, and the rule that the weeks are never chosen to put it after one, now say "an event they did not say it follows": a goal after an event is only ever one they asked for.
- **What they tell the coach to remember is kept at once.** A reading whose changes are all notes, or the taking away of a note, that is not refused anywhere and moves nothing of the season, is applied when it is kept (`keptAtOnce` in `reply-request.ts`, using `applyRequest`, so that it is checked and undone as any change is). The card stays, applied, with Undo. A reading with anything else in it, a form's change, and a note that cannot be applied are left as they were: a card to apply. Words from a form are not applied here, since the form applies its own.

## Evidence

- **Real model, the owner's export and season (today 5 Dec, the plan's own week), the answer "yes, alongside" given the first message, the coach's answer and its question.** Before: a note in 4 of 4 runs. After: a goal "70.3 fitness", half, ready by 11 April 2027 (16 weeks from Monday 21 December) in 5 of 5 runs. With the season drawn again by the plan model, 2 of 2 further runs came to a change of the weeks ($0.17 and $0.18 a run) whose reasons put the 70.3 work after the Doubles ("After Doubles, I'm building toward steadier swims and longer rides for 70.3 fitness"), and reasons that protect the Singles.
- **Held-out, three runs each.** "alongside my other events", with nothing about when it starts: a goal ready by 21 March, the weeks counted from this week. The same words with "starting after the Doubles on 20 December": ready by 11 April. An Olympic distance goal of 12 weeks "starting from 4 January": ready by 28 March, which is 12 weeks from Monday 4 January. "I train best in the evenings, so please keep sessions there when you can": a note, read as only a note.
- Unit tests: the day a goal that starts after a day is ready by, for each day of the week the day can be and for the Monday itself, and one input changed at a time (`after` present, absent, null, today, yesterday, not a day, not a string, on something that is not a goal); the prompt; a note kept at once with its undo, taking one away, and the cases that are left to apply (a note beside a change to the plan, a form's change, a write that is not kept).

## Not verified, and limits

- The hosted app and the owner's screen.
- **A goal's start is not stored or enforced.** The season runs from this week to the day the goal is ready by, with the other events kept and the weeks drawn by the coach: the first weeks are the Doubles', and the 70.3 work starting after them is what the coach's reasons said in the runs above, not something the checks hold. The card says the day it is ready by, not the day it starts.
- **A goal that ends close to a race.** A goal ready by 11 April followed by the Singles on 16 April was drawn by the real model with reasons that protect the Singles ("keeping the fitness check light so it doesn't take freshness away from Singles", "keeping ... Singles taper in place"), in 2 of 2 runs; the checks on the weeks passed. Other plans may not.
- **A note kept at once is the model's text, kept unreviewed.** The prompt says a note is only what they said and never the coach's own choice, which the 16 weeks of the case above was, put there for lack of a goal that could start later. The note shows on a card and can be undone, and a coach's own choice that is meant to change the plan is now a goal. Nothing in code checks that a note's figures are theirs, as it does for what they say of how they swim.
- **Other readings still wait to be applied**, including what they say of an injury, a pool or an absence. Only notes were asked about.
