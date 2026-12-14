# ADR 0112: Swim milestones run with the season, workouts come in blocks

Date: 2026-12-14
Status: Built and tested offline (focused unit tests and desktop/mobile browser captures). Real-model and hosted-app behavior are not verified. No migration.

## Why

A 16-week season should plan swimming for the same season as the other modalities, not stop at a four-week swim plan. At the same time, exact daily workouts far ahead would be false precision: the coach should use the athlete's current swimming and record when it writes each block.

The distance the athlete asked for also needed to mean what they said: the total distance of the longest complete workout, not continuous swimming and not a permanent ceiling. A phase target must guide the swim blocks without forcing every swim to that distance or preventing later progression.

## Decision

- **The season roadmap owns swim progression.** When the Coach plans swimming, every phase has an endpoint for the longest complete workout's total distance. The roadmap prompt uses the athlete's recent measured longest workout, their stated milestone and the season's progression. It does not substitute the distance they can swim without stopping.
- **A milestone is not a cap.** A stated target such as 2,000 m is the total distance of the longest workout at the relevant phase endpoint. The swim specialist is told to work toward that total across the complete workout; later phases may set higher totals when the season calls for it. It does not prescribe a 2,000 m continuous swim or make every workout 2,000 m.
- **The full season has milestones; the next block has detail.** The season view shows phase-end milestones across the accepted roadmap. Weekly longest-workout targets are interpolated from the recent measured workout or preceding phase target, and only the next block is shown as weekly detail. The Coach's week-planning flow requests any needed swim plan first and lays out the week around it; the swim specialist writes the short block from those targets, the athlete's current swim record, available time, pool and phase type. The athlete does not create swims separately from the Coach's planning flow.
- **Each block follows the roadmap and the current record.** The swim request includes the roadmap's weekly longest-workout targets alongside the week's purpose and available swim time. The generated plan is checked against those targets; a shortfall is reported for review rather than silently treated as met or used as a hard refusal. A later block can use more recent performance while staying within the season roadmap.
- **External ownership is respected.** If the athlete says swimming is programmed elsewhere, the Coach neither proposes swim milestones nor supplies Coach-owned swim targets.
- **No new schema.** The athlete's swim goal is held in the existing Coach intake JSON, and phase milestones live with the existing roadmap proposal.

## Evidence

Focused tests cover phase-target requirements, interpolation from recent swim distance and across phase endpoints, external swim ownership, roadmap-to-block target transfer, total-workout rather than continuous distance, progression beyond a milestone, shortfall reporting, and season-page display. The `/dev/season-preview` browser capture shows phase-end milestones at desktop and mobile widths without horizontal overflow.

## Limits

- The roadmap is an outline beyond the next block; it does not prescribe every swim workout for all 16 weeks in advance.
- A milestone guides the specialist but does not guarantee that each generated block reaches it. Any shortfall is surfaced for review.
- Real-model generation and the hosted app were not verified.
