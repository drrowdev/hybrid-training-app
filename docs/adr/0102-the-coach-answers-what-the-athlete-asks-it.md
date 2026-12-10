# ADR 0102: The coach answers what the athlete asks it

Date: 2026-12-10
Status: Built and tested offline (unit tests, the real model on the owner's export and season, a real browser on the fixture page at phone and desktop widths). No migration. The hosted app is not verified.

## Why

The owner asked the coach for a 70.3 with no race in mind. The coach asked how many weeks, or a date. The owner answered "What do you recommend? I want 2 full body strength days included in the program". The coach kept a note card ("Remember: Include two full-body strength days per week in the program") and said nothing else: no recommendation, no plan, and the question was never answered. The reader of the athlete's words was told it does not answer the athlete, and it had nowhere to put an answer.

## Decision

- **The reader of the athlete's words may answer, in `reply`.** When they ask something, ask what the coach recommends, or leave a choice to it, the reading carries a short answer (at most 3 sentences, 700 characters, cut at the last whole sentence) beside the changes. It is the second person and says where every number comes from (told, measured, worked out, assumed or not known) and what it depends on; when what it is given does not answer, it says what is missing and goes no further. It never says the athlete can or cannot do an event or that a target is enough, and a figure from a standard plan is said to be a convention. When they asked nothing and left no choice it leaves `reply` out.
- **A choice left to the coach is made as a change.** For a goal with no date the coach gives the weeks (the existing `weeks` on a goal, turned into a date in code); the athlete takes or leaves the card as for any change. The coach does not say that it waits, and a note is only what the athlete said: the coach's own choice is never recorded as one.
- **The answer is kept and shown with the words it answers.** It is kept as an observation (`reply-says`, no schema change) beside the statement; in the conversation it stands between the card it suggests and the words, with the coach beside it. Words that only ask something keep no "That doesn't change the plan" line. Words held back because the week's note is not written still get the answer, with the line that says why the change waits.
- **The next words are read with it.** What the coach answered is given to the reader of the next words in the last 12 hours (`coachAnswered`), so that "yes" takes up what it suggested and "make it 30 weeks" changes the figure.
- **Not changed:** the checks and bounds on every change, the rule that nothing is applied until the athlete says so (DC-K4), the season redraw, forms (they have no reader), and the coach's weekly note.

## Limits

- The reader is given a thin record (workouts completed, not their minutes), so a question about the record is often answered "I can't tell". A question about the plan would be better answered by the coach with the whole record.
- A preference such as "2 full-body strength days" is still a note: it is recorded and does not move the season.

## Follow-up (2026-12-10)

The first card the answer produced showed three things the owner could not use. Fixed:

- **A question on a change can be answered from the change.** The card showed "Do you have any current injuries or training restrictions the coach should account for?" with only Apply and Not now. Each open question on a change now has an Answer button that quotes it in the field, as the questions in a note and the swimming plan's do; what the athlete writes is read with the question it answers.
- **The reader no longer asks about health.** The interpreter was given the context's own "limitations unreadable" question along with the athlete's words. It is now told to put under `unclear` only what it cannot read the words without, never to ask about health, injuries or limitations unless the words name one (what the coach holds is `state.injuries`), and that the context's questions are not its to ask. Not shown to change anything: in 11 runs on the owner's export where the words named no injury, without the sentence the reader never asked it, so the one the owner saw was rare; the sentence is a guard. An injury named in the words is still asked about (severity, kind), in two held-out cases.
- **The weeks on a change say where they begin.** The card said "Next four weeks" over weeks that began on 5 July, because a change that moves the season shows the first weeks it moves. It now says "Four weeks from 5 Jul".

*Evidence.* Unit tests: the caption, the Answer button on an open change only and only where the athlete can reply, the prompt's three clauses. In the browser: the card at phone and desktop widths with the Answer button, and the quote and the field after pressing it. Not verified: the hosted app.

*Evidence.* Unit tests: the answer is read, cut at a sentence and left out when empty or not text; the interpreter is told when to answer, to give the basis of each number, never to judge whether they can do an event and to leave `reply` out when nothing is asked; the answer is kept beside the words with no card when it holds no change, beside the card when it does, and with the question it left open; the same words with no answer keep none; the answer is not kept when memory cannot be written; the week gone by keeps the answer and the reason; the next words are given what was answered and it is found for the right words only; the thread has the card, the answer and the words in that order, with dates as the athlete reads them, and nothing for a form. The real model on the owner's export and season: the 2-turn case gives a recommended number of weeks with what it rests on and a goal card in each of 6 runs; the same words without the question give no answer; held out and not tuned against: whether a 70.3 is realistic (says what is missing, never can or cannot), a question the record does not hold (says it cannot tell), a choice of another kind (a weekday, which sessions to drop), a statement with no question (asks a question, no answer), "yes" and "make it 30 weeks" after an answer (the goal, with the weeks given). In the browser: the answer, with the coach beside it, between the card and the words at phone and desktop widths. Not verified: the hosted app; how often the real model answers a question with a basis the record does not hold.
