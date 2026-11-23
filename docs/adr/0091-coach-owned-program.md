# ADR 0091: Coach-owned program

Date: 2026-11-23
Status: Chosen by the owner on 2026-11-23. The conversion, the preview and apply
actions, the consumers it touches and a review screen at `/app/coach/apply` are
built and tested offline; the screen takes a plan pasted as JSON and is not linked
from the navigation, and no plan has been applied to a hosted database.

## Why

The coach's weeks differ from one another: a run grows from 45 to 50 to 55
minutes, a deload week drops the intervals, the first week after an illness is a
different week. A program built in the program builder repeats one weekly
template, so a coach plan cannot be expressed there without losing what makes it a
plan. The coach also rewrites the weeks ahead whenever the athlete's data changes,
which would collide with an athlete editing the same template.

## Decision

An approved plan becomes a **coach-owned program**: a hybrid-kind training block
with `program_id = "coach"` in which every coach session is its own planned
workout, with its own exercises, loads and intervals. The builder stays for the
programs the athlete writes.

- **No migration.** `program_id` is free text and the schedule commit is generic
  over it, as it already is for other engines. The block takes the athlete's
  hybrid slot, so applying a plan asks which hybrid program to replace and shows
  any overlap with other programs, exactly as the builder does.
- **One workout per session.** The detailed weeks of the plan become rows keyed by
  week, day and slot (`coach:<week start>:<day>:<am|pm>`); two sessions on a day
  are AM and PM. Each row carries the compiled exercises, so logging, warm-ups and
  history work as they do for any authored workout. The coach's own record of the
  session (minutes, intensity, modality) is kept in the row's `meta.coachSession`.
- **The plan stays with the program.** `program_instances.instance` holds the plan
  the athlete is following, so the next review starts from exactly that.
- **Nothing is guessed.** A strength, HYROX or run session must carry exercises
  from the movement catalog; one that does not, names an unknown movement, would
  break a limitation or holds a third session in a day stops the whole plan, and
  the preview says which. Swims are left to the swimming module and sessions
  already in the past are left out, both listed in the preview.
- **Explicit approval.** Applying is an action the athlete takes after a preview
  bound to the schedule revision and the plan; a repeated request is answered from
  its receipt. This is a `start_next_block` action and is never automatic.
- **Adaptation reuses the forward-only rewrite.** A later review replaces untouched
  future rows and keeps anything the athlete started, moved, skipped or edited,
  by the same rule the builder uses. That change is not built yet.

## Consumers

A coach program is not editable in the builder and has no engine, so the Plan
header names it "Coach", workout titles are shown as written, and completing a
workout does not fail for lack of an engine.

## Not decided here

Where the plan comes from inside the app (a screen that asks the coach, and how a
call that takes minutes is run; until then the plan is pasted), how the athlete
edits a single coach workout, and how swims from a plan reach the swimming module.
