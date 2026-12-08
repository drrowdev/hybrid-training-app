# ADR 0097: What the athlete holds true of their swimming is kept with them, not with a plan

Date: 2026-12-08
Status: Built and tested offline (migration 0177 run in a real Postgres engine, PGlite, up, twice, and down). The migration is applied by the owner, after the release that reads it is live. The coach reading and writing the facts is a later step ("Not built yet" in ADR 0096).

## Why

The pool, the strokes, the kit, the experience and the distance an athlete swims without stopping were asked for at the setup of each swimming plan and kept inside that plan (`definition.setup`). So changing the kit meant writing a plan again, the coach asked the same four questions each time it wrote one, the pool was kept twice (in the plan and in what the coach was told) and no page of the app could change any of it. Strength equipment already lives in Settings (`profiles.equipment`, migration 0040) and is read by whatever needs it.

## Decision

- **One column, nullable, with no backfill.** `profiles.swim_profile` (jsonb, migration 0177) holds a JSON object of at most 4 KB (`profiles_swim_profile_object`): `pool` (the course the swimming module already uses: a numerator, a denominator and a unit), `strokes`, `equipment`, `experience` and `comfortableMetres`, **each with the day it was given** (`on`). A fact never given is not there and is unknown to every reader; one that was given says when. It is a column and not part of a plan's definition because it is read from outside the engine (Settings, the swimming setup, the coach) and nothing removes it but the athlete or the account (plan §6.8). RLS is the existing `profiles` self policy through `id = auth.uid()`: no policy edit and no grant. The rollback refuses while any profile holds one.
- **A plan keeps what it was set up with.** Changing a fact changes no plan; the plan's own setup, and every swim already done, stay as they were.
- **Deploy order is app first, database second**, as the repo's CI does it. Until the column exists the application reads nothing of it (`readSwimProfile` takes an undefined-column error as "no place for it yet"), shows no Swimming card in Settings, and the setup starts from its own first choices; a write says it cannot be kept yet and writes nothing.
- **Settings → Swimming** (`/app/settings/swim`) holds each fact as a card, saved as it is changed, with when it was given; one that cannot be saved says so in words and puts the choice back.
- **The swimming setup starts from what is held** (strokes, kit, experience, distance, pool) and, once a plan is made, keeps what the plan was set up with that is true of the athlete, dated that day. A fact the athlete had already given as the same value keeps its own day. What a plan is for (days, minutes, weeks, goal, event) stays with the plan.

*Evidence.* Migration 0177 in PGlite: applied twice, an array, a scalar and an object over 4 KB refused, an object kept, the rollback refused while data is held, then run twice. Unit tests: each fact read as it is held and one that cannot be read left out and never repaired (one input at a time), a change giving a fact its day and one that changes nothing keeping the old day, the setup's defaults for each pool, the writes (once, none for no change, none and a word when the database has no place for it, put back only while unchanged) and the settings action. In the browser (fixture page, phone and desktop): each fact shown with when it was given or as not set, each saved on its own, none is none, a failed save says so and puts the choice back, nothing runs off the side and every control meets the touch floor. Not verified: the hosted app, and the page against a database that has the column.

## Not built yet

The coach reading these facts and not asking for them again; telling the coach a new pool, kit, strokes or level and having it kept here with Undo; offering to write the swims again when kit or strokes change as it does for a pool (ADR 0096, "A running swim plan written for another pool"); changing them with a form on the Season page. Settings has no way yet to take every fact away at once.
