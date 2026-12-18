# ADR 0122: A swim the coach proposed is as hard as the main set it holds

Date: 2026-12-18
Status: Built and tested offline. No prompt is changed and the real model is not involved. No migration: the hardness is one optional field of the stored preview.

## Why

The GPT-6.3 Astra audit confirmed that the swims of a swimming plan the athlete has not accepted yet were all given the hardness `moderate` in the week's layout, whatever they held (it ran a preview with a sprint set in it). The layout is made around them and the guidelines that space hard days read the hardness, so a week with a sprint swim was read as having none. The swims of an active plan were already read from their main sets (`intensityOfSwim`); only the preview had no hardness of its own.

## Decision

- The hardness of a swim is the hardest effort named in its main set (easy; steady and brisk are moderate; threshold and sprint are hard), and moderate when the main set names none. It is one function, `intensityOfEfforts` in `swim-block.ts`, which the active plan's swims and the preview's both use.
- It is worked out when the preview is kept (`storedPreviewOf`, from the module's own effort labels for the steps of the main set) and kept with each swim as `intensity`. `proposedSwimWeek` reads it. A plan kept before this has no `intensity` and its swims stay moderate. The digest that tells whether a preview is the one that was shown leaves it out, as it does the minutes.

## Evidence

`swim-choice.test.ts` (the hardness of a stored swim is the hardest of its main set's efforts; a sprint in the warm-up does not make it hard; moderate without a main set), `swim-plan.test.ts` (a proposed swim is read as the hardness it was kept with, and moderate when the plan was kept without one; the active plan's tests of the same mapping are unchanged).

## Limits

- The mapping from an effort to a hardness is a convention with no source, the same one the active plan used.
- A swim's load on a region is still not read: the catalog has no movement for a swim and nothing says what a swim loads.
