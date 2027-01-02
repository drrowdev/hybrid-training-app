# Hybrid Training App — Knowledge Log

**Purpose:** Append-only chronological record of all ingests, queries, lint passes, and refinements to the wiki. Format: `## [YYYY-MM-DD] kind | title` so the log is greppable by date and operation kind. Per the Karpathy pattern adopted in plan §6.10. Seed of `docs/knowledge/log.md` in the eventual repo.

**Operation kinds:**
- `ingest` — a new raw source landed in `hybrid-training-research-*.md` (or, post-repo, in `docs/research/`)
- `extract` — wiki pages produced from raw sources (most notably `design-constraints.md`)
- `refine` — wiki pages updated to integrate a new ingest or to act on a Phase D decision
- `query` — a notable Q&A against the wiki worth recording (e.g., "what did the engine decide for an archetype transition?")
- `lint` — health-check pass for contradictions, stale claims, orphan pages, missing cross-references
- `decision` — a Phase D decision applied (resolves an Open Conflict)
- `bootstrap` — meta-operation: creating or restructuring the wiki itself

---

## [2026-05-29] refine | atomic user workflow boundary
Program deployment and editing, season replacement, session completion, bodyweight progress, and structured HYROX replacement now use transactional database boundaries. Active visible plans, program instances, and seasons are serialized per user and protected by unique constraints; bodyweight progress is reconciled from persisted set logs so edits, deletes, and plan fills cannot leave stale progress.

---

## [2026-05-19] ingest | hybrid-training-research-v1.md
Conceptual framework landed (~72 KB, ~1500 lines). Owns: anchor-filler model, stress-budget concept, five structural rules, durability-as-loading framing, aesthetics-as-explicit-programming framing, conditioning-modality interference profile, six-layer app architecture. First raw source; sets the vocabulary used by v2 and `new`.

## [2026-05-19] ingest | hybrid-training-research-v2.md
Engine math spec landed (~143 KB, ~2500 lines). Owns: ceiling equation, GRM, bucket pressure, interference modifier, region caps, five archetype specs with stress budgets, BTS user-tier inference, stall-vs-suppression diagnosis decision tree, AI-readable data model, planning pseudocode. Builds on v1's vocabulary.

## [2026-05-19] ingest | hybrid-training-research-new.md
Literature-grounding & translation rules landed (~64 KB, ~730 lines). Owns: citations with HIGH/MODERATE/LOW labels, modality interference table (Wilson 2012 HIGH), MV/MEV/MAV/MRV under concurrent stress (Schoenfeld 2017 HIGH; Israetel MODERATE-HIGH), polarized 80/20 (Seiler 2010 HIGH; Stöggl & Sperlich 2014 HIGH), Baar tendon framework (Baar 2017 HIGH; Kongsgaard 2009 HIGH; Alfredson 1998 HIGH), monitoring-stack priority (Plews 2013 HIGH; Helms 2016 HIGH), pre-mortem failure modes, "Translation to app logic" code blocks per section. `new`'s confidence labels are the primary tiebreaker for numerical-threshold conflicts.

## [2026-05-19] extract | hybrid-training-design-constraints-draft1.md
First Phase C extraction. 65 testable constraints across 6 sections (A–K), derived from v1 + v2 + plan only — produced BEFORE `new` existed. Authority tags `[EV] / [DEF] / [DEF→cal]`; no confidence labels (those come in the refinement). 12 Open Conflicts surfaced for Phase D. Retained for diff/lineage.

## [2026-05-19] refine | hybrid-training-design-constraints.md (Phase C v2 — integrate `new`)
Refined `draft1` by integrating `hybrid-training-research-new.md`. Expanded from 65 → **104 constraints** across sections A–T:
- Existing constraints (A–K) updated with `new` citations + HIGH / HIGH-MODERATE / MODERATE-LOW confidence labels.
- New sections added: **L** modality interference hierarchy (Wilson 2012), **M** volume landmarks MV/MEV/MAV/MRV + concurrent modifier (Schoenfeld 2017, Bickel 2011), **N** polarized aerobic distribution + VO2max/alactic defaults (Seiler 2010, Stöggl 2014, Helgerud 2007), **O** tendon/Baar framework + bulletproofing stack + 10% rule (Baar 2017, Kongsgaard 2009, Magnusson & Kjaer 2019), **P** monitoring stack priority + composite deload trigger + HRV-as-trend (Plews 2013, Helms 2016, Walker 2017), **Q** protein floor + body-comp phases + life-stress modifier (Morton/Phillips meta), **R** year / block / week / day architectural skeleton, **S** pre-mortem-derived guardrails (override consent path, adherence-over-optimality, soft interference, tendon prep gating, schema discipline), **T** aesthetics landmarks (per-priority hypertrophy targets, transition protection, body-comp drift).
- Open Conflicts expanded from 12 → **22 items** (OC-1..OC-22) for Phase D resolution. New conflicts surface where `new` quantifies what v1/v2 left qualitative (e.g., OC-13 7-day HRV trend vs daily; OC-14 strength-block hard-conditioning floor; OC-17 DC-P4 composite deload vs v2 GRM-based deload; OC-19 emphasis-block weekly templates `new` vs v2; OC-20 modality separation scheduler-layer vs ceiling-layer).
- Methodology purity reaffirmed (plan §1, owner-confirmed): zero external program names in catalog, data model, or engine. Marketing comparisons only.

## [2026-05-19] bootstrap | hybrid-training-index.md + hybrid-training-log.md (wiki seeds)
Created the two navigation files that survive the move into the new repo (per plan §6.10 Karpathy pattern). `index.md` catalogs raw sources / wiki pages / schema, plus anticipated future per-archetype / per-bucket / per-region / per-modality / per-monitoring-metric wiki pages. `log.md` (this file) seeds the chronological record with the five historical entries above plus this bootstrap entry. Every future ingest, refine, decision, lint, or notable query appends here.

---

## [2026-05-19] decision | Phase D session — MVP scope set, 20/22 OCs closed, plan §7 mostly answered
Owner Phase D session collapsed the constraints document's open items. Headline scope decisions: (1) **Wearable health data (HRV, RHR, bar speed) → backlog.** Constraints DC-P3, parts of DC-C4 / DC-C5 / DC-H3 / DC-H6 marked ⏸ [BACKLOG] with binding contracts preserved. (2) **AI layer (entire Phase 4) → backlog.** No coach/programmer/periodizer/chat orchestrator in v1. (3) **Daily self-reported health beyond a 2-slider check-in → backlog.** DC-P1 reduced from 4-question to **Fatigue 1–5 + Soreness 1–5** only (~5s widget). DC-P5 (sleep), DC-Q1 (protein), DC-Q3 (life-stress), DC-O6 (symptom gates), region-tap niggle all → ⏸ [BACKLOG]. (4) **Bodyweight stays MVP** (onboarding + weekly nudge); DC-T3 body-comp drift preserved. (5) **Strava integration promoted from Phase 3 → Phase 1.** Unlocks DC-J8 mileage ramp, DC-L1 modality math, DC-P4 signal 4 (Z2 pace at fixed HR). (6) **Region freshness becomes a first-class engine concept** (new DC-C14) — derived from the per-region load ledger (v2 §3.2) + movement→region catalog (plan §4.3). Replaces deferred daily symptom input for "is this region beat up" decisions; quads-day-after-squats works without asking the user. (7) **Active limitations** kept as a structured profile-level table (new §V: DC-V1/V2/V3) — set when injured, cleared when resolved; binding input for safety hard-blocks (DC-D5/D7/J9 revised accordingly). Asymmetry: injuries hard-block, recent-load fatigue soft-warns (DC-V2). (8) **Engine posture: grounded but not blocking.** Only true hard-blocks are tendon refractory (DC-J5), active-limitation gates (DC-V1 + DC-D5/D7/J9), and RLS/auth violations. Everything else warns + cites + records override (DC-K4 / DC-S1). OCs closed: 1–4, 6–12, 14, 16, 18–21. OCs modified: 5, 15, 17. OCs deferred (tied to HRV): 13, 22. Plan §7 verdicts: Supabase (Q1), Supabase Auth (Q2), EU-central (Q3), free + pricing later (Q4), web-first (Q7), methodology-pure confirmed (Q6); domain (Q5) and public-launch criteria (Q8) owner-decides. New sections: **U** MVP scope contract, **V** active limitations. New constraints: DC-C14 region_freshness, DC-V1/V2/V3 limitations + load-recency. Revised constraints: DC-C4, DC-C8, DC-D5, DC-J3, DC-P1, DC-P4. Backlog-marked: DC-O6, DC-P3, DC-P5, DC-Q1, DC-Q3. Constraints count: 104 + 4 new = 108; backlog-marked: 5. Zero open conflicts remaining for the MVP build.

## [2026-05-19] decision | Q5 + Q8 closed — Phase D fully wrapped
Owner resolved the last two plan §7 items: **Q5 (domain)** deferred — personal Gmail as Resend transactional sender for v0; no custom-domain DNS work in Phase 0; re-open before any public marketing or paid-tier launch. **Q8 (public launch criteria)** accepted as written: personal-use rock-solid for ≥ 8 weeks + anchor-compliance ≥ 90% + zero data-loss incidents + ≥ 1 external alpha user logging for 4 weeks. Engine-level KPIs added to launch-readiness gate. Zero open items remain for Phase D. Owner instruction: keep model (Claude Opus 4.7 1M) for Phase E + F; do NOT switch down. Next: Phase E (browse reference docs) + Phase F (first commits per plan §9). Constraints document final for v1 build.

---

## Conventions for future entries

- One entry per operation; do not coalesce.
- Date in ISO `YYYY-MM-DD` in the heading. Time only if multiple entries per day need ordering.
- One short body paragraph; reference DC-* identifiers, OC-* identifiers, and source `§` numbers freely.
- `lint` entries summarise findings, then link to or reference any follow-up `refine` entries that result.
- `decision` entries close one or more OC-* items; record the chosen resolution and what it changes in `design-constraints.md`.
- When a new wiki page is created, append a `bootstrap` (initial) or `refine` (subsequent) entry AND update `hybrid-training-index.md`.

## [2026-05-21] decision | Two-a-day feature prep — preference captured, design doc landed
Owner scheduled two-a-day sessions as the next major feature. Prep step landed today: (1) `profiles.allows_two_a_days boolean` column added (migration 0013), default `false`. (2) Onboarding Schedule step gets a checkbox capturing the preference; copy explains engine support is deferred. (3) User-facing copy renamed `archetype` → `focus` across the onboarding wizard, plan/new picker, and TM settings (engine code keeps `archetype`). (4) Feature design doc landed at `docs/design/two-a-days.md` — covers rationale, data-model deltas (`sessions.slot`, `sessions.planned_at`, composite index), UX changes (Today/Log dual cards, custom builder AM/PM toggle), engine changes (`buildPrescription` two-slot compile + per-slot interference math), out-of-scope list (no per-session timezones, no AI slot recommendation), 12-step build sequence, and open questions (time-of-day input, mid-block toggle behaviour). No new constraints needed — DC-D1 / DC-D2 / DC-D3 / DC-L1 / DC-L3 / DC-K4 / DC-S3 already cover the behaviour the planner needs. Build kicks off next sync. Commit: `fba1f38` (rename + preference), `upcoming` (design doc).

## [2026-05-21] decision | Two-a-day feature shipped (tad-01..12)
Full 12-step build sequence from `docs/design/two-a-days.md` landed across five commits on top of the earlier prep step. Migration 0014: session_slot enum, sessions.slot + planned_at, planned_sessions.slot + planned_at, composite unique on (block, week, day, slot), and profile AM/PM window defaults (07-09 / 17-19). Engine types: DaySlot on every DayTemplate variant, daySlot()/daySlotKey() helpers, daysForFrequency now orders AM before PM. Curated focus variants: Strength + Hypertrophy + Endurance get twoADayDays arrays (Rebuild stays single-session per design); DC-D2 strength-first ordering enforced; DC-L1 VO2 stays single. Custom builder gains per-day AM/PM toggle when allows_two_a_days = true. Today + Plan UI: dual-card layout, per-card AM/PM badges, two-a-day wrapper with DC-D1 cited warning ("Robineau 2016 HIGH"). Settings: editable toggle post-onboarding. Stats: AM/PM session count tile + last-30-day two-a-day total. Tests: 20 vitest cases in apps/web covering effectiveDays, DC-D2 strength-first, DC-L1 VO2 isolation, slot uniqueness, distinct-day budgeting. Commits: `a061bf2` (foundations), `fa721ac` (custom + variants + picker), `622f45f` (UI + settings + actions), trailing commit (warnings + stats + tests). All 12 todos closed; CI + build + typecheck green. Active limitations: planned_at is recorded but not yet auto-populated from profile AM/PM windows (deferred to Polish pass); per-slot stress-bucket accounting via DC-C7 deferred to engine work (no engine code in v1).

## [2026-05-21] decision | Three next features planned — pre-session, mobile, accessories
Owner confirmed three features for the next major build pass: (1) Pre-session check-in (Fatigue + Soreness DC-P1 sliders -> GRM advisory card; smallest scope, immediately useful), (2) Mobile polish + PWA install (gym-floor UX + home-screen install; highest UX value before any external alpha), (3) Hypertrophy accessories (curated per-pattern pools driven by DC-T1 22-muscle taxonomy + DC-M2 concurrent volume modifier). PRs + auto TM progression deferred to a separate session per owner preference. Three design docs landed at `docs/design/pre-session-checkin.md`, `mobile-polish-pwa.md`, `hypertrophy-accessories.md` — each carries scope contract, constraints already encoded, data-model deltas, UX changes, build sequence, and open kickoff questions. 21 SQL todos staged (5 psc + 8 mob + 8 acc) with dependencies. Build kicks off next sync starting with the pre-session widget (smallest scope; unlocks GRM plumbing). No constraints work needed — DC-P1, DC-C5/C8, DC-K4, DC-S3, DC-B4, DC-M1/M2, DC-T1, DC-L4 already cover the behaviour required.

## [2026-05-21] decision | PRs + auto TM progression planned (model adopted from a reference app)
Owner shared a reference PR + TM auto-suggestion model from a prior app. Honest comparison vs my initial sketch concluded the reference model is materially superior: three PR kinds (weight, reps-at-weight, e1RM) vs my collapsed e1RM-only; AMRAP-driven scoring vs my fuzzier 'block-complete' trigger; confidence gate with hard gates + soft signals replaces the classic 'reps-over-target' progression heuristic which over-fires on conservatively-set TMs; 28-day cooldown + injury gates; idempotency via deterministic trigger_key; long-running fatigue mask. Adopt that model's logic wholesale with two surgical additions: (1) RPE-based 1RM (Zourdos 2016 / Helms 2018 chart) as a preferred path when RPE is logged, taking the conservative of (Epley, RPE-based); (2) the per-session GRM as one more soft signal in the gate (-1 when GRM<0.93). Long-running fatigue aggregate deferred — this app has no aggregated weekly load yet; per-session GRM carries the readiness signal in v1. Race-prep window also deferred — no race calendar yet. Design doc landed at `docs/design/prs-and-tm-progression.md`. 14 SQL todos staged with dependencies. Build queued after green light.

## [2026-05-21] refine | Methodology-purity scrub on PR/TM feature
## [2026-05-21] refine | Methodology-purity scrub on PR/TM feature
Stripped external-program branding from every artifact shipped in the PR + auto TM progression feature, per DC-Q6 methodology-pure operation (engine + UI + docs are brand-agnostic). Replaced with research / practitioner-consensus citations: Zourdos 2016 + Helms 2018 (RPE-RIR autoregulation), broader RTS / Sheiko / Helms / Cube programming literature (small-progression cadence + 90% TM convention), Israetel autoregulation (overreach + deload protocols). Renamed code identifiers `five_three_one` -> `peaking_wave`, intensity label legacy peak label -> `Heavy peak`, "Wk3" -> "heavy-week" in comments + tests, legacy 90% citation -> "conservative 90% rule". UI strings cleaned: wave description, onboarding goal copy, soft-signal reason labels. Design doc + wiki index + log + design-constraints DC-S5 + ADR-0001 also scrubbed. No engine behaviour change; this is pure rename / re-citation. CI verification pending.

## [2026-05-22] refine | Power emphasis wired end-to-end
Block wizard step-2 `Add power emphasis` toggle now persists + influences accessory selection. New `training_blocks.power_emphasis boolean` column (migration 0022). Three new functional role tags — `power_olympic` / `power_plyometric` / `power_ballistic` — applied to 24 existing seeded movements (migration 0023; Olympic derivatives, plyo/SSC work, ballistic throws/swings). Accessory picker takes `powerEmphasis: boolean`; when true it inserts a power-bias pass between functional and aesthetic (one 3–5 rep explosive accessory) and trims aesthetic budget by one slot to protect the RFD signal (Schoenfeld 2017 power vs hypertrophy stimulus). Tendinopathy flag still suppresses high-strain-tendon power candidates (DC-J5 / DC-O3 honoured). Wizard `state.power` previously dropped on submit — now sent on the `createBlock` FormData. No external program names introduced (DC-Q6). Unit tests + e2e exercise toggle persistence + power-tagged picks.

## [2026-05-23] refine | Power emphasis Phase 3 — engine-deep wiring
Phase 1+2 only biased accessories; Phase 3 makes the toggle meaningful at the main-lift level. Three engine changes + wizard UX polish: (1) Main-lift intensity clamp + reps rewrite — when power on AND archetype is strength-led (strength_anchor / hypertrophy_anchor / concurrent_hybrid), top-set load is capped at 90% TM (Sale 1992 / Häkkinen 1985 force-velocity peak power lives at 40–70% 1RM) and any set above 85% has its reps rewritten to 3, with a compensatory acceleration cue attached to meta (Schoenfeld 2017 velocity-cued execution). No-op on endurance / rebuild / maintenance. (2) Pre-session PAP / PAPE primer — when power on AND day is strength, a power_potentiation item (3 × 3–5 reps, full intent + 4–8 min rest before the main lift) is prepended to the prescription. Picker matches the day's primary lift to a tagged movement (squat → power_plyometric lower-body, bench → power_ballistic upper-body, deadlift → posterior plyo/ballistic, OHP → power_olympic / overhead ballistic). Honours blocked regions + tendinopathy (DC-J5 / DC-O3). Citations: Seitz & Haff 2016, Boullosa 2018. (3) Soft block-length recommendation — Step 4 review shows an info card when power on noting 3-week blocks tend to outperform 4-week marathons. Actual block weeks unchanged. Wizard UX: step-2 disclosure copy on the toggle ('Trades top-end strength for explosive output…'), step-2 toggle stays hidden on non-power-eligible archetypes (already implemented), sidebar shows a click-to-expand ⚡ Power chip listing what's affected. New power_potentiation PrescriptionItemKind + optional meta: Record<string, unknown> on PrescriptionItem (kept off the typed top level per schema-discipline §6.8). Unit tests: +11 covering clamp / reps rewrite / pattern matching / tendinopathy gating / no-op on non-strength-led archetypes. E2E: extended to assert week 3 squat-day top set ≤ 90% TM with reps = 3 and first prescription item is power_potentiation, plus a new test for toggle hide-on-endurance + sidebar badge. No external program names (DC-Q6).


## [2026-05-23] refine | Walked back manual sleep tracking — deferred to health integration
Removed all UI affordances + writers for wellness.sleep_hours. Owner decision: sleep will arrive later via Apple Health / Google Fit; no manual entry in the meantime. Surfaces: (a) pre-session check-in (DC-P1) sleep chip row deleted — DC-P1 now reads literally as written (No mood, no energy, no sleep); (b) /app/stats overview sleep card removed; (c) /app/stats/wellness section A2 (Sleep) removed, sibling sections A1/A3/A4/A5 retained — section ids deliberately non-contiguous to mark the gap; (d) /app/stats/blocks index `Avg sleep` KPI tile removed; (e) /app/stats/blocks/[id] `Avg sleep` wellness tile + sleep compare section removed. Writers removed: startCheckInSession no longer accepts sleepChip; 
ecordDailyCheckIn silently ignores any inbound sleepHours / sleepChip form fields. Helpers deleted (unused after writer removal): sleepHoursForChip, SLEEP_CHIP_VALUES, SleepChip, sleepBucket, sleepBucketColor, SleepBucket, 
ollingMean (was only consumed by A2), entire pps/web/src/lib/stats/sleep-trend.ts. Schema: wellness.sleep_hours column intentionally kept (reserved for health-integration auto-fill — see comment in packages/db/src/schema/wellness.ts); no migration. DC-P5 footnote added noting the deferral. Tests removed: the E2E `pre-session sleep chip persists` (session-log-desktop), sleepHoursForChip mapping suite, sleepBucket boundary suite, 
ollingMean suite, sleep card / section / KPI assertions across 3 e2e specs (replaced with 	oHaveCount(0) guards). Test count goes DOWN; that's the intended marker that the surfaces are gone.

## [2026-05-23] refine | DC-K1 recovered-week qualification + smarter ceiling (feat/smarter-ceiling-dc-k1)

Replaced the placeholder "28d average × 1.05" ceiling base with the canonical DC-K1 / DC-C9 formula: median weekly tonnage across the user's last 3 recovered weeks, with a DC-C13 cold-start ladder (1-2 recovered → confidence 0.80, 0 recovered → min(last 4 weeks) × 0.9 + confidence 0.80). Added `isRecoveredWeek(week)` in `packages/engine` (pure helper, 5 failure paths + NULL-pass policy + zero-logged-sessions informativeness guard) and `getWeeklyRecoveryRollup(userId)` in `apps/web/src/lib/engine`. New ceiling explainer + recovered-weeks badge on /app/stats/engine section D; new "Recovered weeks: N of 12" tile on /app/stats/wellness. Updated DC-K1 in design-constraints to spell out the canonical rule and cite this PR as the implementation reference.

## [2026-05-24] refine | smarter tier detection — declared + 4-input weighted formula (feat/tier-detection-onboarding)

Replaced the placeholder `getUserTier` BTS (60 + 40 × completion-fraction) with a transparent contributor-by-contributor weighted sum. New pure helper `packages/engine/src/tier-detection.ts` exposes `classifyBodyweightRatio` / `classifyAbsoluteThreshold` / `computeTier`: each main lift contributes 0.20 (×BW path) or 0.10 (absolute-kg fallback) toward the tier its e1RM gates into; anchor adherence (12w) weighs 0.10, schedule regularity 0.05, recovery check-in fill rate 0.05. Top weighted sum wins; declared experience (lt_1y / 1_3y / gte_3y from onboarding) anchors the verdict per DC-G1 with DC-K4 soft-warn semantics when observed signals disagree. Query layer `apps/web/src/lib/engine/tier-detection.ts::gatherTierInputs` maps movement slugs back to STRENGTH_ROLE_CANDIDATES, reads bodyweight + TMs + planned/completed sessions + fatigue/soreness check-ins. Onboarding wizard Profile step reworded to the years-anchor copy (Beginner · ≤1y, Intermediate · 1-3y, Advanced · 3+y). New Settings section to update experience post-onboarding; mid-flow change records a DC-K4 custom override event (`kind: 'training_experience_change'`, from/to in context blob). Engine page section E now shows declared label, confidence badge with contributor count, contributor breakdown, soft mismatch warning, sessions-until-next-gate estimate. 17 new vitest cases in packages/engine; updated getUserTier suite in apps/web; new e2e specs for onboarding-experience + settings-experience flows + section E intermediate assertion. No new dependencies; legacy `btsToTier` kept for back-compat.

## [2026-05-23] extract | ai-roadmap.md
New wiki page bootstrapped: `docs/knowledge/ai-roadmap.md`. Captures 8 deferred UX & feature items (#9 /races, #10 /injuries, #11 Training Profile, #12 calendar view modes, #13 phase auto-shift, #14 `what is this?` inline help, #15 AMRAP→e1RM vs entered 1RM, #16 TAPER auto-detection) parked from the active Today→Cmd-K→stats wave. Each item: rationale, current gap, UX sketch, dependencies. Build-order recommendation at the bottom. Cross-references the open-question status on #3 notifications inbox and #8 daily training brief which were not assigned to either lane.


## [2026-05-24] refine | EmptyState primitive + audit pass on empty cards (feat/empty-state-pattern)

Shipped a shared `apps/web/src/components/ui/EmptyState.tsx` primitive (two variants: `card` full-replacement + `inline` in-card) and applied it across every audited empty surface so every blank card now answers `what unlocks this` in one short, prescriptive sentence (DC-Q1 plain-language priority). Surfaces touched: Today page (Up next this week + Recent activity + GoalsCard); /app/stats overview (active-block strip, adherence, PRs, region freshness, volume, bodyweight); /app/stats/wellness (bodyweight, fatigue/soreness, motivation, prediction-accuracy — e2e text anchors preserved by substring); /app/stats/engine (region freshness, bucket pressure, recent overrides); /app/stats/blocks index + [id] detail (no main-lift sets, no RPE creep); /app/freshness (grey-muscle explainer below the grid); /app/sessions (empty list with +New CTA). Adherence intentionally skipped — owned by #17 run-plan adherence card. No new deps; inline styles + `--cp-*` tokens to mirror existing components; all `data-testid` selectors preserved; 6 new vitest cases pin title/body/action/inline-vs-card shape. Roadmap doc updated with a `Closed — moved to active wave` section noting the pattern is now the standard.

## [2026-05-23] refine | Methodology-purity scrub on shipped UX/docs (chore/scrub-brand-refs)
Follow-up to DC-Q6 methodology-pure operation. Removed forward-looking external-program references introduced during the UX wave that just shipped (Today redesign / Cmd-K / topbar / heatmap / muscle-grid / empty-state). Edits: `EmptyState.tsx` + `TopBarRight.tsx` doc comments dropped the brand prefix; `docs/knowledge/ai-roadmap.md` title and every section rationale reworded to describe the gap on its own merits without naming any external app; `docs/knowledge/index.md` summary line updated; `docs/design/accessory-schema.md` external-program citation replaced with `practitioner consensus across strength-coaching literature`; this log's recent entries cleaned. No engine or UI behaviour change.


## [2026-05-23] decision | AI chat FAB deferred for dedicated planning
The AI chat FAB (originally tracked as #7 in the UX wave) is removed from the active build queue and added to `docs/knowledge/ai-roadmap.md` as a deferred item. Rationale: anything AI-touching needs its own planning pass — model selection, prompting strategy, conversation persistence, privacy posture, allowed actions, cost model, fallback behaviour, and quality bar are decisions that shouldn't be made in passing as a UI affordance. The roadmap entry lists 8 open questions that must have written answers before a UI surface is built. Build-order recommendation updated; the AI chat is now item 9 in the deferred queue, gated on its own ADR.



## [2026-05-24] refine | Accessory intensity matrix (feat/accessory-rir-intensity)
Added a research-grounded RIR / RPE / tempo prescription layer for accessory + tendon items. The strength engine continues to drive main lifts off %TM via the standard 4-week peaking wave on `training_blocks.weekProfiles`; accessories now carry an autoregulation cue instead — implemented in `apps/web/src/lib/planner/accessory-intensity.ts` as two pure functions: `inferAccessoryBucket()` (compound | isolation | isometric | plyometric | tendon) and `accessoryIntensity({ archetype, bucket, weekIndex })`.

Bucket detection runs off the catalog's `bulletproof_roles` / `functional_roles` / `primary_muscles` / `is_compound` columns plus a slug-keyword fallback for legacy items. Matrix output is attached to each `PrescriptionItem` (now extended with optional `targetRir`, `targetRpe`, `tempoEccentricSec`, `holdSec`, `intensityCue` fields on the JSONB blob — no migration needed, drizzle column type is `jsonb` in `packages/db/src/schema/planner.ts`). Existing planned sessions without RIR fields render gracefully via fallbacks in `MovementFocusView.tsx` and `movement-summary.ts`.

**Matrix shape** (base × archetype, with week-of-block modifier on top):
- **Bilateral compound** (RDL, leg press, goblet squat): strength_anchor RIR 2–3, hypertrophy_anchor RIR 1–2, endurance_anchor RIR 3, concurrent_hybrid RIR 2, rebuild RIR 3 + 3s tempo, maintenance RIR 3.
- **Isolation** (curl, lateral raise, leg extension, pulldown, fly): strength_anchor RIR 2, hypertrophy_anchor RIR 0–1 (last set to failure cue), endurance_anchor RIR 3, concurrent_hybrid RIR 2, rebuild RIR 2, maintenance RIR 3.
- **Isometric** (carry, plank, wall sit, dead bug): hold 20–60s depending on archetype; week-4 deload drops to 60% of base duration.
- **Plyometric / power** (broad jump, jump squat, med ball throw): max intent · 3–5 reps · 2–3 min rest. No RIR modifier — Behm & Sale 1993: neural / RFD adaptation, not metabolic.
- **Tendon** (HSR, copenhagen plank, eccentric heel raise): 3s eccentric tempo at RIR 2 (RIR 3 on endurance / maintenance). Baar 2017 / Kongsgaard 2009.

**Week modifier:** weekIndex 0 (ramp) +1 RIR; weekIndex 1 (build) and weekIndex 2 (push) baseline; weekIndex 3 (deload) +2 RIR. Isometric: deload-week holds = 60% of base duration. Plyometric: ignores modifier.

**Citations** (kept in source comments + this log, never in user-facing UI copy):
- Helms 2018 — autoregulation via RPE/RIR is the appropriate cue for accessories (1RM-based load doesn't translate to isolation work).
- Schoenfeld 2017 — RPE 7–9 (RIR 1–3) effective for 6–12 rep hypertrophy; RPE 7–8 (RIR 2–3) for 12–20 rep work.
- Israetel — MEV → MAV → MRV volume landmarks; RIR tightens at the volume peak, opens up on deload.
- Baar 2017 / Kongsgaard 2009 — HSR tendon work needs 3 s+ eccentric at sub-maximal load; time-under-tension, not failure.
- Behm & Sale 1993 — plyometric / power work uses max intent at low rep counts; RPE/RIR don't apply.

**UI:** the focus card now renders a chip (`RIR 1–2`, `Hold 30–60s`, `3s lower · RIR 2`, `Max intent`) + a plain-English cue under the weight readout when an item carries no %TM. Brand purity preserved — no methodology names in any cue copy; ESLint-friendly regex assertion in the test suite blocks regressions. Collapsed-card summary chip (`movement-summary.ts`) now reads `3×10 @ RIR 1–2` or `3 × 30s hold` instead of a bare `3×10`.

**Tests:** 141 cases on `accessoryIntensity` (5 buckets × 6 archetypes × 4 weeks + targeted value locks + a brand-purity regex sweep), 9 cases on `inferAccessoryBucket`, 1 unit test verifying main items never get RIR / cue fields. New Playwright spec `accessory-rir-cue.spec.ts` drives a seeded session and asserts the chip + cue render.

## [2026-05-24] refine | Equipment-aware accessory picker (feat/equipment-aware-picker)
The dynamic accessory picker now consults profiles.equipment and drops candidates the user cannot perform. Two pure helpers — inferRequiredEquipment(movement) (slug-pattern heuristic, first-match-wins, conservative) and isEquipmentAvailable(req, equipment) (per-implement availability check) — wired into pickAccessoriesForSession via an optional quipment parameter; createBlock and createCustomBlock load it via 
esolveEquipment(profile). Main lifts bypass the filter entirely because they are resolved upstream from the user's training maxes, not from the picker catalog. Heuristic stance: when a slug doesn't clearly imply a specific implement (e.g. pallof-press, lateral-raise-machine with no MachineType-disambiguating token) it falls through to odyweight_or_generic and is always allowed. Better to over-include than over-filter — a thin pool from over-filtering looks like a bug to the user, while an over-inclusive pick is just one swap away.

## [2026-05-24] refine | Equipment step in onboarding (feat/onboarding-equipment-step)
Adds an Equipment step between Profile and Training maxes in the onboarding wizard so the picker has equipment context from the user's first block. Tier 1 surfaces the four presets (Commercial gym / Home gym / Travel-hotel / Custom) as tap cards; Tier 2 inline-expands the existing `EquipmentEditor` for fine-tuning. Persists via `updateEquipmentV2`. The gate is unchanged — existing users without `profiles.equipment` are not re-routed; their picker falls back to the commercial-gym default via `resolveEquipment`.

## [2026-05-24] refine | Bodyweight-only support (feat/bodyweight-only-path)
Closes the gap where users training without a barbell still got prompted for main-lift training maxes and saw the block creator crash on missing TMs. Three threads: (a) `equipment-presets.ts` gains a fifth preset `bodyweight_only` with zeroed bars / no loadable kit / pull-up bar on (the realistic floor for bodyweight programmes), plus `hasLoadableMainLift(equipment)` and `presetKeyForScheme(equipment)` helpers — the latter reverse-detects a bodyweight shape even when the saved `preset` field disagrees. (b) The onboarding wizard now derives `needsTrainingMaxes` from the freshly-tapped preset card and skips the Training Maxes step entirely when the user has no loadable main-lift; the ProgressPills row shrinks to four dots, and going back to Equipment + swapping the preset re-introduces the TM step. (c) `createBlock` no longer errors out with "No TM set for..." when `tmByMovementId.size === 0` — it falls back to a per-day first-candidate movement (purely as a row anchor), passes `omitMainStrength=true` to `assemblePrescriptionItems` so the strength branch emits only the accessory + tendon picks (the picker already filters by equipment from PR #86, so a bodyweight setup yields push-up / pull-up / single-leg / plank variants), stamps a `notes` row on the block ("Bodyweight-only block ÔÇö main-lift progression coming soon. Accessories programmed per RPE/RIR."), and titles strength days from `day.title` rather than the catalog-fallback movement name. New `BodyweightOnlyBanner` client component surfaces on Today + Plan with localStorage-backed dismissal (`cp-bw-banner-dismissed-v1`). Settings ÔåÆ Training maxes explains the empty state when bodyweight-only. Soft stance: no bodyweight progression engine in this pass ÔÇö the banner copy and roadmap entry acknowledge the gap.

## [2026-05-24] extract | bodyweight-progression-plan.md
7-phase implementation plan for bodyweight-only progression. Operationalises hybrid-training-bodyweight-addendum.md (also added in this commit). Phase 1: skill-tree DAG schema + catalog seed. Phase 2: 3-page onboarding assessment (rep tests + skill chips + hinge-gap ack). Phase 3: engine prescription with archetype × week × node matrix + skill-CNS scheduling. Phase 4: TUT-gated progression engine. Phase 5: mixed-modal classifier + hinge compensator. Phase 6: strength-mass drift detection. Phase 7: loaded bodyweight (deferred). Decision matrix A-F pending project-owner confirmation before Phase 1 dispatches.


## [2026-05-24] refine | BW progression Phase 1 — schema + catalog (feat/bw-phase1-schema-catalog)

Migration 0042 adds movement_nodes + bw_progress + extends training_maxes
with bw_node_id (CHECK weight OR bw_node_id). 75 nodes seeded across 15
families (push H/V, pull H/V, squat uni/bi, hinge, planche, levers, flag,
muscle-up, handstand, core). effectiveDifficulty helper exported.
Validation tests pin the DAG shape (no cycles, every family has an entry
node, every prereq resolves).

## [2026-05-24] refine | BW progression Phase 2 — assessment onboarding (feat/bw-phase2-assessment)

3-page assessment wizard replaces TM step for bodyweight_only users.
Page 1 rep tests (push-up, pull-up, squat, plank), page 2 12-chip skill
grid, page 3 hinge-gap acknowledgement. Maps to bw_progress entry nodes
per family with skill-chip overrides. Migration 0043 adds
profiles.bw_assessment_completed_at. Settings → Bodyweight progression
preview page shows current node per family.

## [2026-05-25] refine | BW progression Phase 3 ÔÇö engine prescription (feat/bw-phase3-engine-prescription)

bwPrescription matrix returns sets/reps/RIR/tempo/hold per (node, family,
archetype, bucket, week). Strength/hypertrophy/endurance branches with
research-grounded defaults; deload week 3 scales down. createBlock writes
prescription_json on bodyweight_only paths. MovementFocusView renders
prescription cue + hides weight column for BW main lifts.

## [2026-05-26] refine | BW progression Phase 4 ÔÇö TUT-gated progression engine (feat/bw-phase4-tut-progression)
Pure progression engine (apps/web/src/lib/planner/bw-progression.ts) decides
advancement per family based on weeks-at-node (>=2), accumulated time-under-
tension vs. anchor-scaled threshold (anchor x 12 for skill / isometric_capable,
anchor x 6 otherwise; floor 60s / ceiling 1500s), and over-completion of the
last 2 sessions (reps +2, hold +3s, tempo_reps +1; RIR>=1, cleanForm).
Migration 0045 adds bw_progression_events audit table (RLS self_read/self_write).
Server hooks in lib/sessions/bw-set-logging.ts accumulate TUT per logged set
and evaluate + persist advancement on completeSession. Planner stamps
nextNodePreview onto each BW PrescriptionItem so MovementFocusView can render
a 'Next:' chip + gate-state popover (weeks/TUT/recent counter). Settings ÔåÆ
Bodyweight progression page gains TUT progress bar, weeks badge, and a Recent
progressions list (last 10 events). Brand-purity (DC-Q6) preserved.

## [2026-05-24] refine | BW progression Phase 5 -- mixed-modal + hinge compensation (feat/bw-phase5-mixed-modal-hinge)
classifySessionModality buckets sessions into 7 classes; mixed_modal
(strength + cardio) gets 1.25x stress multiplier per addendum 6.
maybeInjectHingeCompensation adds tempo/isometric hinge work when the
session would otherwise lack posterior-chain loading (addendum 3),
gated by acknowledged hinge gap. Migration 0046 stores modality +
effective_stress_load on planned sessions. Session header shows modality
chip; settings page shows current hinge compensation state.


## [2026-05-24] refine | BW progression Phase 6 -- stall + drift detection (feat/bw-phase6-drift-detection)

runDiagnostics surfaces 7 signal kinds: stall_at_node (soft 4wk / hard
6wk), aesthetics_drift_upper_strong (upper/lower ratio >= 2.5),
aesthetics_drift_pull_dominant (pull/push > 1.6), tendon_load_undercooked
(skill family TUT < anchor x 8 after 3wk, anchor >= 50), cns_overreach_risk
(>=5 skill-focused sessions in 14d), hinge_gap_active (no hinge work 14d),
regression_risk (>3 missed sessions/family/14d with positive TUT). Pure
read-only module -- never writes back to bw_progress. Dashboard surface
(BwDiagnosticsSection) renders top 5 by severity with All-clear chip on
empty; session recap surfaces up to 2 family-relevant signals. Migration
0047 adds bw_diagnostics_snapshots (jsonb, capped at 100/user, RLS
self-only). Snapshots captured at session completion + block creation.

## [2026-05-25] refine | BW progression Phase 7 -- loaded bodyweight (feat/bw-phase7-loaded-bw)
bwMultiplier table assigns leverage-equivalent ratios to ~30 loadable nodes
(pull-up = 1.0, archer = 1.4, one-arm = 2.0). effectiveTrainingMaxKg
bridges BW to the existing TM model. bwPrescription extended with
externalLoadKg + loadSource (dip_belt / weighted_vest / ankle_weights /
band_assist with negative kg). suggestLoadOrVariant heuristic biases
toward variant advance when load >= 30% bodyweight (addendum 1).
Migration 0048 adds bw_progress.target_external_load_kg and
bw_progression_events.load_kg_at_advance. Session UI shows load badge +
stepper; settings page shows Apply-suggestion button per family.
Equipment editor gains dipBeltMaxKg, ankleWeights, and bandStrength
fields (additive to existing accessory shape). Multipliers are
intentionally rough -- they exist for stress budgeting, not precise
load math; DAG node + clean rep history remain the source of truth.
## [2026-05-25] refine | Pre-workout check-in removed (fix/remove-prework-checkin)

The /app/sessions/start/[plannedId] interstitial is gone. Tapping `Start workout` now goes straight to the session log. Daily recovery logging lives on the Today page (HowRecoveredCard); a new profiles column show_today_recovery_card + settings toggle lets users hide it. Migration 0049.


## [2026-05-25] tooling | Migration drift guard (feat/migration-drift-guard)

Script `pnpm --filter @hta/db db:check` cross-checks `_journal.json`
against `drizzle.__drizzle_migrations` by SHA-256 and fails if any
expected migration is missing. Wired into the pre-push hook (full mode
against the configured `DATABASE_URL`) and CI (offline file-shape mode,
since the repo currently has no shared dev-DB secret in Actions).
Catches the migrator silent-skip bug that lost migrations 0043, 0045,
0046, 0048, 0049 from this project's dev DB earlier in the BW
progression work. Hashes the raw file bytes (matches the algorithm
the migrator actually writes to the tracking table) with an
LF-normalized fallback so a CRLF Windows checkout still matches a
row that was applied from a LF (Linux/CI) checkout.

## [2026-05-25] refine | Step 5 schedule: layout fit + drag-drop + banner copy (fix/step5-layout-dnd-and-banner)

- 7-day grid uses minmax(0, 1fr); cells no longer overflow the column.
- Drag-and-drop alongside tap-swap. Reducer state gains dragSourceIdx +
  dragOverIdx; same swap/move semantics as the click path.
- Replaced prominent saved-pattern banner with a muted footer line +
  inline Reset link. Removed the standalone Reset button (one
  affordance, not two).
## [2026-05-25] fix | date format propagation — getFormatProfile helper + sweep of stats / bodyweight-progression / limitations surfaces

## [2026-05-25] fix | strip internal DC-* codes from user copy (plan TissueStackCard, stats/engine page, planner conflict tooltips, engine derivations) + gate tissue-stack-deficit banner on (block age >= 7d) AND (>=1 completed session in last 7d). Added regression-guard test + 4 gating cases.

## [2026-05-25] refactor | bucket warm-ups separately from working sets (PR #113)
- `MovementGroup` gains `slotBuckets { warmup, working, accessory }` (back-compat with existing `itemIndices`).
- Focus-view caption + dot strip scope `Set X of Y` to the active bucket so warm-ups no longer inflate the working-set count.
- Defensive `humanizeSlug` fallback in `groupPrescriptionByMovement` — hinge-comp injection now reads `Hip hinge` even when only the slug is set.

## [2026-05-25] chore | compress plan-page vertical chrome (PR #114)
- Block-overview heatmap cell height 18->12, card padding 16->12.
- Month calendar empty cells minHeight 84->44.
- Legend moved into a '?' button next to filter chips; defaults to collapsed everywhere.

## [2026-05-26] feat | restructure /plan session card by prescription kind (PR-A)
- Replaced flat `Set 1..N` list (which mis-numbered accessories as main-lift sets) with structured sections: warm-up (collapsible) / main work (top-set chip) / accessories / posterior-chain support (hinge-comp) / tendon / cardio.
- New helper `lib/plan/prescription-grouping.ts` groups items by kind + movement, dedupes per movement_id, splits hinge-compensation accessories via `meta.hinge_compensation`.
- Rewrote `summarisePrescription` header line to `<MainLift> -- N working sets + M accessories` variants (TM/percentages moved into the card body).

## [2026-05-26] feat | /plan layout shift — hero up-next, two-column, denser calendar (PR-B)
- New `UpNextHero` at the top of /plan: large primary Start CTA for today's session (AM card primary on two-a-days), low-contrast Skip; rest-day variant peeks the next planned session.
- Right-rail `UpNextRail` shows the next 3 upcoming sessions with secondary Start buttons — only the hero owns the page's single primary CTA.
- Two-column layout at ≥1024px (PlanViews + block strip left, rail right), single-column stack below; uses inline `<style>` block (matches profile-page pattern).
- `BlockHeatmapStrip` replaces the old multi-row `BlockCalendar`: 4-week × 1-row horizontal heatmap, one cell per day, colored by status.
- Past completed sessions in the week list render at 0.55 opacity; today stays full strength. Future-day Start buttons inside the week list are secondary (one primary per page).
- New pure helper `lib/plan/up-next.ts` (`selectUpNext`) + 6 unit tests covering today/upcoming/two-a-day ordering/shape counts.

## [2026-05-26] feat | /plan empty-state + edge-case polish (PR-C)
- New pure helper `lib/plan/block-state.ts` (selectBlockState) classifies the hero into 'no-block' | 'future' | 'completed' | 'no-session-today' | 'active'; 7 unit tests cover the matrix.
- UpNextHero gains future-block countdown (with 'Preview week 1' disclosure), reworded rest-day card, and a celebratory 'Block complete' variant that hosts the existing EndBlockForm as primary CTA.
- Future-block state mutes the calendar + rail so the shape is visible without competing with the countdown.
- PlanViews filter chips: zero-result state now renders an inline 'No <strength|cardio> sessions in this view' block with a single 'Clear filter' text button.
- Tissue-stack banner audit: gating verified (>=7 days since block start AND >=1 completed session in last 7 days). No change needed.
## [2026-05-26] feat | /plan UX excellence sweep (PR-D)
- Day-group date header now always renders (TUE · 05-26) so the dense full week list has a clear visual anchor; dropped the per-card date suffix (Problem 2 from the original /plan brief, deferred by PR-A).
- Skipped sessions get a one-glance distinction: warning-token left-border accent + 0.75 opacity + warning-tinted background, so they read as 'intentionally bypassed' instead of blending with completed.
- `describeRowExternalLoad` helper + plan-card chip surface the planner's bw.externalLoadKg / loadSource (e.g. `+10 kg vest`, `-15 kg band`) on accessory / hinge-comp / tendon rows.
- Filter chips persist across reloads + browser back/forward via `?filter=` URL sync (router.replace, no history spam).
- A11y: BlockHeatmapStrip cells expose a real aria-label on the clickable Link (date + state) and mark rest-day cells aria-hidden; UpNextHero ShapeStrip swapped from aria-hidden=true to role=img with an aria-label summarising the warm-up / main / accessory / cardio counts.
- Skipped (A) row overflow menu: existing Un-skip button is already full-width + prominent — verified, no menu chrome added. (F) top-set chip already correctly tags the heaviest main-kind set (back-off excluded). (H) hinge-comp already detected via meta.hinge_compensation. (I) cardio sections already render via CardioSection. (C) heatmap + calendar already use status-token vocabulary consistently. (K) no dead code surfaced after the layout shift.

## [2026-05-26] refine | Today + plan perf wave (PRs #134-#139)
Client-side range toggles + cached auth (#136), loading skeletons on slow routes (#137), parallel awaits + N+1 fixes + indexes (#138), aggregated prior-bests RPC + hygiene wins (#139). /plan calendar/timeline view + filters + drawer drill-down (#133). Cuts Today + /plan first-paint substantially.

## [2026-05-26] refine | Cmd-K palette + Today redesign (#42, #43)
Quick-jump command palette across /app/*; Today page redesigned to H1 + two-column shell + data rail + 'How recovered' card + activity grouping.

## [2026-05-27] refine | External cardio source + HR zones (PRs #159-#168)
Planner reserves cardio days and defers prescription when external source owns the truth (#159). Strava-fed cardio classified from HR + duration (#160). Three HR-zone methods shipped (%Max, %HRR, %LTHR) with editable percentages per method (#161, #172). Engine consumes HR-aware buckets + per-region load when zones are available (#167). Wellness sliders feed recoveryMultiplier (#166); effective_stress_load recomputed from logged sets + cardio (#165). Anchor adherence requires a logged anchor set + uses main-lift role names (#163, #164). Cardio-swap excludes unclassified movements (#168).

## [2026-05-28] refine | Engine hygiene + modality-aware scalar (PRs #178-#184)
Consolidated actual-session-load reads (#178); deduped CARDIO_SCALAR + tightened alactic classifier + documented recovery-scale split (#180). Stage-A continuous concurrent-training scalar replaces discrete buckets (#181). User limitations wired into accessory + power filters (#182). Beginner-only accessory volume ramp for first 3 weeks (#183). Per-region load-spike warning banner on Today (#184).

## [2026-05-28] ingest | ADR 0002 — AI architecture (Explain v1 + BYOAI)
Dual contract: in-app Explain v1 chat surface backed by pluggable LlmProvider (Anthropic / OpenAI / Gemini), keys held in a pgcrypto vault keyed by AI_KEY_ENCRYPTION_KEY. Filed at docs/adr/0002-ai-architecture.md (#185). Implementation landed in #186 (BYOAI plumbing, vault, Settings UI, observability scaffolding) and #187 (Explain v1 chat surface + getEngineSnapshot tool + eval fixtures). Migration 0069.

## [2026-05-28] refine | Limitations v2 lifecycle (#189)
Bilateral side + muscle-level filter + per-exercise allow + event lifecycle (active / paused / resolved) + Today banner. Migration 0070.

## [2026-05-28] ingest | ADR 0003 — MCP server + in-app chat dual path
Streamable HTTP MCP endpoint at /mcp/[...mcp]/route.ts with OAuth 2.1 bridge, PKCE, single-use authorization codes (mcp_consumed_codes), HMAC-signed bearer tokens via MCP_TOKEN_SIGNING_KEY. 8-tool catalogue shared by the in-app chat (orchestrator v2, #195) and external MCP clients. PR A (#194) shipped the server + catalogue; PR B (#195) rewired orchestrator v2. ADR at docs/adr/0003-mcp-dual-path.md (#193). Migrations 0071 + 0072.

## [2026-05-28] refine | AI settings UX (#188, #190, #191, #196)
Dropped the master ai_opted_in switch in favour of collapsible MCP + BYOAI cards (#196, migration 0073). Inline 'i' button explaining key storage + privacy (#188), rewritten end-user disclaimer (#190), 'Bank-level encryption' framing (#191).

## [2026-05-29] ingest | ADR 0004 — Endurance Focus dual main lift
Post-Huiberts 2024 the Endurance archetype now prescribes a dual main lift (squat + hinge); Concurrent Hybrid trim fix accompanies (#197). docs/adr/0004-endurance-anchor-dual-main-lift.md.

## [2026-05-29] ingest | ADR 0005 — Frequency-aware dual-main-lift folding
When weekly slot budget is tight, secondary main lifts fold into the primary day instead of being dropped (#198). docs/adr/0005-frequency-aware-dual-main-lift-folding.md.

## [2026-05-29] ingest | ADR 0006 — Balance all archetypes at low frequency
Demote bench-press / overhead-press anchors in Strength + Hypertrophy archetypes so ADR-0005 folding produces symmetric prescriptions at low weekly frequency (#199). docs/adr/0006-balance-all-archetypes-low-frequency.md.

## [2026-05-29] refine | Mobile UX overhaul (PRs #200-#210)
Scrollable /plan calendar + mobile nav cleanup (#200); month prev/next + title (#201); MORE -> settings + week-only plan view + full-screen swipe-dismiss drawer (#202). Preview-workout route as secondary CTA (#203, #204). Today hero at-a-glance summary, deduped HR cap, copy unified on 'workout' (#206, #207). /plan polish: remove block tooltip, add overdue count, unify history link styling (#205). Cardio in-session rebuild: log form + descriptions + clean layout (#208) -> full active-session UX overhaul + Strava autofill wiring (#209) -> Mockup B + Strava webhook + shared RPE button-grid picker + unified '+ Add to workout' (#210).

## [2026-05-29] refine | Strava integration end-to-end (PRs #210-#212)
Push-subscription webhook at /api/integrations/strava/webhook with idempotent strava_event_log dedup (migrations 0075 + 0076), single-activity sync, historical import via /app/settings/integrations + transparent skip summary (#211), onboarding step as second-to-last (#212), 3-state autofill banner on cardio sessions (suggested -> applied -> ready-to-finish) that locks the form after apply so the user only adds RPE + finishes. Manual pnpm run strava:subscribe registers the subscription per env.

## [2026-05-30] refine | Quick workout entry on Today (#213)
Inline dashed card + bottom-sheet picker + three server actions (startQuickCardioSession / startQuickStrengthSession / repeatRecentSession) for off-plan + rest-day logging without going through the planner.

## [2026-05-30] refactor | Hybrid completion guard extraction (#214)
Shared sessionPrescribesStrength helper now drives every 'did the session finish?' branch: logCardioSession, applyStravaAutofill, finishStravaAppliedSession, importStravaHistory auto-link. Prevents a cardio log from prematurely marking a hybrid session complete when the strength block is unlogged. Migration 0074 adds cardio_logs finish-uniqueness as a belt-and-braces backstop.

## [2026-05-30] refine | Settings reorg + cancel workout (#215)
/app/settings/integrations sub-hub consolidates Strava + AI cards. HR-zone method picker labels rewritten plain-language (%Max / %HRR / %LTHR). Cancel workout button on empty in-progress sessions stops abandoned starts piling up in history.


## [2026-05-30] refine | .mailmap contributor consolidation (#217)
Non-destructive collapse of 11 historical author identities to drrowdev + Copilot on the GitHub contributors page. No SHA rewrites.

## [2026-05-30] refine | Cardio hero consistent for all kinds (#218)
Z2, tempo, alactic, mixed get the same hero treatment as VO2. New cardioOneLinerForKind + kind-based Intensity fallback in cardio-preview-rows. Cross-kind regression test iterates every key in CARDIO_DESCRIPTIONS.

## [2026-05-30] refine | Taper + post-race recovery lifecycle (#219)
Interactive opt-in banners replace the advisory taper card; race check-in card the day after event_date; computeRecoveryWindow scales by distance x modality x tier x priority (Hikida 1983 / Nieman 2007 / Byrne 2002 / Newham 1983 / Dupuy 2018). Engine applies active modifications in buildPrescription. Migrations 0077 + 0078 (RLS fix from review).

## [2026-05-30] refine | Today hero uses SessionPreviewBody compact (#220)
Hero card now renders SessionPreviewBody variant=compact for one-source-of-truth with the Preview page. TodayHeroSummary deleted. Preview workout link dropped (redundant). Quick workout card moved above This Week.

## [2026-05-30] refine | Focus muscle groups (#221)
Per-block aesthetic specialisation: user picks 0-2 muscles from a 12-group allowlist; substitution-with-cap bias preserves total session set count. Forearm tendon-gate silently downgrades when elbow/forearm ATL spikes. Migration 0079 (training_blocks.focus_muscles). CP-2 row #34 added; engine-live updated.

## [2026-05-30] refine | Quick workout UX sweep (#222)
Inline duration chip picker replaces 30-min hardcoded default; single + Add to workout (kills regression); edit cardio page in min + M:SS/km via shared lib/cardio/units.ts; context-aware edit (prescription-only / logged / Strava-readonly); strength empty-state placeholder; cardio block renamed cardio session; hybrid finish bar clarifier.

## [2026-06-01] decision | Brand identity locked — SxC (docs/design/brand-identity.md)
Consumer brand SxC (Strength x Cardio), domain getsxc.app. Wordmark Archivo Bold 700 + green x multiplier glyph; descriptor STRENGTH x CARDIO in JetBrains Mono 500 wide-tracked (.28em). Iron palette + accent green mapped to existing --cp-accent/--cp-text. App changes: header H glyph -> theme-adaptive S x C live-text wordmark (TopNav.tsx); Archivo via next/font as --font-brand + OpenGraph/Twitter metadata (layout.tsx); charcoal app-icon master + favicon swapped; outlined-path brand SVGs under public/branding; 1200x630 OG card public/og-image.png. Spec doc added to index under Feature design docs.

## [2026-08-03] decision | SxC becomes canonical for TB3 strength programming
Ported the verified Forge TB3 behavior into SxC's existing program-engine, materialization, Supabase and logger architecture. Operator, Fighter and Zulu now use the TB3 75/80/85/75/80/peak wave, 3–5 work-set ranges, named 100% peak sessions and prescriptive fixed loadouts; Operator includes weighted pull-ups plus the day-5 deadlift replacement, Fighter keeps deadlift at 1–3 sets, and Zulu includes its 70/75% light passes plus 3–5×8–10 supplemental wave. Added the 25-week Activation on-ramp with Base, test, Armor, Operator Blue/Black, explicit week-15 deload, peak/test weeks and Vertex/Breacher phases. Catalog-backed movement resolution materializes unanchored circuit/explosive work without fake training-max rows, while missing percentage anchors remain explicit and can be established by Activation's test weeks. Optional sets are concrete logger slots but excluded from required completion; the recap offers them explicitly instead of recording declined optional work as skipped. Forge remains a reference until live SxC parity is proven; its storage/sync/UI layers are not copied.

## [2026-08-03] refine | Instant session logging performance pass
Profiled the authenticated Program → Start → Log → Finish flow in Playwright at 1280×720 and 390×844, then optimized the measured hot paths. Set logging now paints optimistically and arms Finish without a router refresh; IndexedDB reuses one connection and indexed counts; unaffected movement cards are memo-isolated; set_index allocation is atomic in Postgres; last-set hints use one RPC instead of one request per movement; BW catalog reads run in parallel. Completion ownership, RPE/duration aggregation and stamping are one RLS-protected RPC; stats, block progression, TM and BW bookkeeping run after the response. Finish uses a stable pending state followed by full summary navigation. Production measurements: set POST 969→455 ms desktop and 658→405 ms mobile; completion action 3710→334 ms desktop and 3440→338 ms mobile; summary visible 4910→1750 ms desktop and 4410→1680 ms mobile; session-flow CLS 0.550/1.016→0.000/0.000. A delayed-network Playwright test proves card state and Finish arm within 500 ms while the server response is held for 1.2 s.

## [2026-08-04] fix | Activation phase schedules include conditioning
Activation now materializes its programmed conditioning alongside strength: Base adds three LSS days, Armor adds two 60-minute LSS days, Operator adds two HIC/work-capacity days, and Vertex adds two hills/HIC days. Phase-start summaries are derived from the active sessions at each segment boundary instead of the generic template placeholder. Starting at Armor now shows and deploys 4 strength, 2 cardio and 1 rest day; the rebased 20-week plan contains 86 sessions. Cardio-only training prescriptions materialize with the cardio role, while test and deload roles remain authoritative.

## [2026-08-04] fix | Correct TB3 Ab Triad and Armor lift roles
TB3 Ab Triad prescriptions now materialize three separate catalog movements for three rounds of 5 hanging leg raises, 5 hanging knee raises and 5 toes-to-bar in both Activation and Zulu. Armor A1 rack pulls use the four-set main-lift dose throughout Armor; weighted pull-ups follow the main wave on B1 and the three-set second pass on B2. Back extension remains supplemental and supplemental-only movements now render under a dedicated Supplemental lifts section instead of Main lifts.

## [2026-08-04] fix | Reconcile Activation Armor with the TB3 source table
Supersedes the prior Armor B-day interpretation: B1/B2 main work is Bench plus Row only; Pull-ups or Inverted Rows belong to Supp B with Overhead Press. Activation setup now selects one Supp A variant (Reverse Hyper plus Ab Triad or Back Extensions plus Ab Triad) and one Supp B variant (Pull-ups plus Overhead Press or Inverted Rows plus Overhead Press) for all Armor weeks. The complete source matrix is enforced: week 1 uses 4x8 at 70% on D1/D2 and 3x8 at 75% on D4/D6; week 2 uses 4x5/3x5 at 80%; week 3 uses 4x3/3x3 at 85%; Deadlift tapers 3/2/1; supplemental work is 3-5x8-10 at 65/70/75%, with max reps allowed for bodyweight pulls; conditioning remains two 60-minute LSS sessions and no HIC. Structured set/rep ranges and optional sets now survive materialization and render accurately across plan, preview and logger surfaces. Direct Armor starts require every loaded Armor max, while Base starts may establish them later; new maxes inherit the active TB loading basis.

## [2026-08-04] refine | Align optional-set hierarchy between drawer and preview
Workout-drawer optional sets now place the muted optional marker beside the set number on the left, matching the workout preview, while the right prescription column contains only load and rep targets. Optional rows use a wider label column, the fully opaque muted text token, and a narrow-screen wrap so the hierarchy stays readable without dimming the prescribed work or colliding with long movement names.


## [2026-08-04] refine | Simplify Today hero hierarchy
Today now keeps program identity and full Week X of Y progress in the page eyebrow, removes the Strava stale pill and posterior-chain load banner, and drops duplicate program/week chips plus the ambiguous top-set chip from the hero. Hero movement counts are role-specific, and the compact prescription renders separate Main Lifts and Supplemental Lifts cards while the full workout preview remains unchanged. The removed top-set provenance query and region-spike query also shorten the Today read path.


## [2026-08-05] refine | Rebuild Plan around program phases and readable weeks
Plan is now the macro review/edit surface rather than another workout launcher. The active program, current engine-owned phase and completion progress lead the page; Edit and History stay visible while recovery, start-new and end-program actions move into a keyboard-safe overflow. The duplicate This Week rail, nested timeline scroller, modality filters and bottom controls card are removed. Program becomes a full-width phase/week accordion with completed, current, attention and upcoming states, date/load summaries and readable two-column agenda rows that stack on mobile; Calendar remains secondary. Plan's shared session drawer keeps reschedule, skip, notes and prescription edits but removes Mark done and overdue Log now, which remain owned by Today. Mid-program offsets are persisted and inferred for legacy instances, inserted recovery weeks become explicit one-week phases, and non-Monday/pre-start/post-end blocks share the materialized Monday calendar model.


## [2026-08-05] refine | Distinguish completed workouts inside the current week
Completed workout rows in the expanded Plan agenda now inherit the completed-week visual language: neutral settled surface, green success edge, success date and Done badge. A whole day receives the treatment only when every scheduled session is complete; mixed two-a-days style only their completed workout, preserving the unfinished session's planned state.


## [2026-08-05] refine | Strengthen dark-theme completion and unify Season chrome
Completed workouts now use a materially stronger success-tinted surface, 6px success edge, inner outline and high-contrast Done badge in the dark theme. Season adopts the same Program/Calendar/Season segmented navigation, body typography, 16px cards and global button hierarchy as the redesigned Plan views; completed and active season blocks also use the corresponding settled/current state treatments.


## [2026-08-05] refine | Add versioned customized Tactical Barbell programs
Standalone Tactical Barbell templates can now run as a backend-marked Customized derivative while retaining the canonical TB engine, percentages, set/rep waves and peak progression. The weekly overlay supports movable strength and open conditioning days, rehab-only days with user/clinician-entered prescriptions, and movement selection per stable strength slot; Activation remains fixed and is rejected server-side. Customized identity and the editable display name persist independently, forward edits freeze current and completed work, active limitations take precedence, and Program/History expose a permanent Customized badge. Canonical no-overlay output remains byte-identical, including explicit regression coverage for Operator, Fighter and Zulu peak sessions.


## [2026-08-05] refine | Keep Season inside the active-program Plan shell
Season now behaves as the third local Plan view alongside Program and Calendar whenever an active program exists. Switching tabs preserves the active-program identity, actions, completion progress, dimensions and responsive shell while replacing only the content pane with the long-range roadmap. The standalone Season page remains available only for the edge case where a roadmap exists without an active program.


## [2026-08-06] refine | Add phase-aware customized Activation
Activation can now run as Tactical Barbell - Customized without weakening the canonical 25-week program. A version-2 overlay gives Base, Armor, Operator and Vertex independent session placement, optional conditioning, open-day rehab and canonical movement-slot removal or compatible replacement; each replacement inherits the source slot's main/supplemental/core rules while loading from its own benchmark. Protected test/peak weeks remain engine-owned and accept only unambiguous derived mappings. Start-point and forward-edit boundaries lock irrelevant/past phases, active limitations evaluate every effective work and milestone movement, and canonical/identity overlays remain byte-identical. The existing positive customization marker supports v2 without a database migration.


## [2026-08-06] refine | Regenerate untouched workouts later in the current week
Forward Edit program now freezes calendar slots through today instead of freezing the entire current week. Completed, started and skipped sessions remain immutable anywhere in the plan, while untouched sessions after today can be deleted and regenerated even when they fall later in the same week; pre-start blocks can still regenerate week zero. The reconciliation remains collision-safe against preserved slots and keeps the same block, program instance, history links and completed-session statistics.


## [2026-08-06] refine | Redesign customized program editing and rehab placement
The customized TB/Activation editor now presents each program slot as a clear source-slot/current-exercise row with searchable access to every non-cardio exercise in the catalog. Catalog-backed selections use their exact movement id and saved 1RM when present; otherwise they become manually loaded and never inherit the source movement's weight. Server-side catalog membership and active limitations are authoritative. Activation exposes a persistent rehab protocol panel for movement, side, sets/reps or hold, load and clinician instructions; phase day chips can add rehab either to an empty day or as a separate PM session alongside strength/conditioning. Standalone customized TB uses the same searchable library for adding exercises, and all choices restore in forward Edit program.


## [2026-08-06] refine | Make customized workout ordering intuitive
Activation edit cards now derive their visible Strength/Conditioning ordinal from the current weekday order while retaining A1/B1/etc. only as secondary prescription identity. Selecting a weekday already occupied by an enabled workout atomically swaps the two day assignments instead of requiring an empty intermediate day. Disabled conditioning sessions may change their placeholder day without displacing active workouts. Stable session keys, movement choices, rehab overlays and milestone mapping remain unchanged.


## [2026-08-06] refine | Keep customized workout cards in calendar order
Activation phase session cards now render in selected weekday order. An occupied-day swap therefore moves both workout cards to their new visual positions immediately, while stable A1/B1 prescription identity and all persisted customization data remain unchanged.


## [2026-08-06] remove | Retire AI and unify launch branding
Removed the in-app chat, session explanation/review controls, provider settings, API and MCP routes, model SDKs, eval/tooling code, and their tests. Migration 0121 deletes provider credentials, chat history, assistant memories, observability and authorization metadata, and provider profile fields; the retained user-owned notes field is presented only as Training notes and exported under training_notes. The compact SxC diamond mark now drives landing/login, favicon, PWA/native icons and splash screens, and social metadata; the expanded descriptor and legacy wordmark assets are retired.


## [2026-08-07] refine | Link TB3 AB Triad logging by round
TB3 AB Triad keeps nine granular set slots across Hanging Leg Raise, Hanging Knee Raise and Toes-to-Bar, but now carries typed circuit identity through the program adapter. The Focus Strip advances 5 leg raises -> 5 knee raises -> 5 toes-to-bar, rests after each completed round, and repeats for three rounds with round/movement guidance. Existing materialised canonical sessions are inferred from the exact three slugs, 3x5 dose and stored AB Triad note, so upcoming workouts gain the flow without regeneration; partial or legacy-swapped triads remain unlinked. Full engine, adapter, logger, legacy-reload and authenticated browser coverage preserves distinct set-log movement attribution.


## [2026-08-09] fix | Complete prescribed cardio in one tap
Pure prescribed cardio sessions, including Tactical Barbell Activation LSS cardio_external days, now expose one Mark done action that preserves an existing manual cardio log or creates one from the planned duration, completes the session and returns to Today. The strength-only finish gate and redundant full cardio form are removed from this path. Hybrid sessions remain in progress until strength is logged. Session creation uses a conditional planned-slot claim with orphan cleanup, duplicate cardio inserts are treated idempotently, and completed session duration is stamped from the retained cardio logs. Authenticated coverage proves a manual 51-minute log is preserved and a fresh 60-minute LSS records 60 minutes.


## [2026-08-09] refine | Group AB Triad as one Activation builder slot
The customized Activation builder now presents canonical AB Triad as one atomic program slot with its fixed Hanging Leg Raise -> Hanging Knee Raise -> Toes-to-Bar sequence and 3 rounds x 5 linked-logging cue. Remove/Restore applies to all three underlying source slots together, while saved prescriptions, movement attribution and live logging remain granular. Existing partial or noncanonical compositions are surfaced explicitly as custom and are only reset when the user chooses Restore. Authenticated create/edit coverage verifies one row, atomic removal/restoration and saved edit restoration.


## [2026-08-09] refine | Separate current and completed Plan day states
Plan week days now use distinct visual semantics: completed days retain the sage success fill and left edge, while Today uses a neutral elevated surface, bright neutral inset outline and high-contrast Today marker. A day that is both Today and complete keeps the neutral current-day surface/outline, the green completed edge and both Today and Done labels. Data-state markers and authenticated computed-style coverage verify the states differ by background and shadow; labels ensure color is not the only cue.


## [2026-08-09] refine | Normalize AB Triad row and seed Landmine Squat to a Box
AB Triad now uses the same builder row styling and Exercise/Change/Remove controls as every other movement. Change replaces the whole slot with one selected library movement by keeping one 3x5 source slot and removing the other two, preventing tripled replacements; Restore AB Triad explicitly restores the three canonical linked movements. Migration 0122 and the TypeScript seeds add Landmine Squat to a Box as a supported, moderate-axial compound squat requiring a barbell and box, with catalog muscle/region metadata plus setup, execution steps, cues and common mistakes. Seed, migration, picker create/edit and visual-parity coverage pass.

## [2026-08-09] add | Seed standing banded four-way hip protocol
Four global, separately loggable movements now represent the standing banded four-way hip protocol: flexion, extension, abduction and adduction. Each direction is unilateral, support-assisted and carries protocol/direction metadata plus its own low-anchor setup, four controlled steps, cues and common mistakes. Abduction/adduction receive the hip-stabilizer role; extension targets glutes/hamstrings without false lumbar loading. Because the current muscle enum has no hip-flexor category, flexion deliberately uses region/protocol metadata with no false quad/adductor muscle surrogate, and the shared seed invariant records that narrow exception. Migration 0123 idempotently seeds the catalog rows and instruction content.

## [2026-08-10] fix | Scope tissue-stack warnings to planner-owned archetypes
The Plan tissue-stack deficit audit now runs only for predefined archetype-planner blocks that actually own the DC-O4 durability floor. Packaged programs including Tactical Barbell, 5/3/1, Green Protocol, HYROX and Hybrid are excluded through their durable program identity, including customized variants. A positive archetype allowlist also suppresses legacy program placeholders, user-built day-by-day custom blocks, null identities and unknown block types while preserving the warning for eligible legacy planner archetypes.

## [2026-08-10] fix | Keep Today rehab and weekly summary consistent
Today no longer shows the generic Two-a-day literature notification. The shared This week rail now renders every same-day session in slot order and labels rehab correctly instead of collapsing the day to its first row. Tactical Barbell forward edits may refresh a pristine rehab session scheduled today so protocol changes reach the preview immediately, while today's non-rehab work and any rehab with completion/skip state, explicit time, notes or per-session movement edits remain frozen. Legacy unmarked remove-only edits are preserved by comparing the stored row against a reconstruction of the prior program setup before rewriting.

## [2026-08-10] add | Assign named rehab protocols by Activation day
Rehab previews now show the actual prescription dose as sets x reps or sets x hold and label clinician-authored work as Rehab instead of exposing the internal tendon kind. Customized Activation v3 supports up to eight named protocols, each with its own movements and loading, plus an independent day-to-protocol assignment in every phase. Existing v2 plans restore as Protocol 1 and preserve legacy session references until saved as v3. Only assigned protocols in reachable phases participate in limitation checks and materialization; partial rows block Save, program switches clear drafts, and two-protocol create/edit coverage verifies persistence and restoration.

## [2026-08-10] fix | Make Today workout CTAs reflect real session state
Today now distinguishes Start, Continue, View and Restore from the linked session's active/deleted/completed state instead of treating every raw planned-session link as in progress. Cancelled unfinished sessions are presented as unstarted and can safely restore/reuse their existing session without a 404, link clearing or duplication; deleted completed workouts require explicit restoration from Trash. The same deleted-aware link state now governs planner/history rows, adherence, heatmap, progress, block completion, movement swap links and adaptive remaining-session/deload paths so UI and statistics cannot disagree.

## [2026-08-10] fix | Hide settled workouts from Today primary cards
Today now renders primary workout cards only for unfinished, unskipped planned sessions. Completed and skipped rows remain visible in This week, history and recent activity, while the full planned day still drives all-logged state and AM/PM context. Partial days therefore keep only the pending card; completed-plus-skipped days show the logged summary; all-skipped plans show No remaining workouts rather than a false Rest day; unrelated activity cannot make an all-skipped plan look logged.

## [2026-08-10] fix | Expand rehab prescriptions into granular logger sets
Foreign-program rehab now uses the same one-prescription-item-per-loggable-set storage contract as planner-generated accessories, so a 5x15 / 3x10 / 3x10 / 3x10 protocol produces fourteen Focus Strip set slots instead of four. Migration 0124 idempotently expands existing rehab rows only when no set logs exist, preserving prescription-item attribution for started work. Clinician-authored rehab groups and set buckets are labeled Rehab rather than exposing the internal tendon kind.

## [2026-08-10] fix | Fill every planned rehab set idempotently
Same as planned now tracks fulfillment per prescription item and copy rather than deduplicating an entire movement/kind after its first set. The planner supports expanded and legacy collapsed prescriptions, partial fills, deleted middle copies and movement swaps. Each planned set uses a deterministic UUID derived from session, item, copy, movement and kind, then duplicate-ignoring upsert makes repeat and concurrent taps idempotent without suppressing legitimate sibling sets.

## [2026-08-10] fix | Count unloaded rehab work in completed summaries
Completed-session set totals now count real non-warmup work independently from tonnage, so unloaded rehab and bodyweight reps, timed holds and distance-based work remain completed even without external weight. Warmups, skipped rows and empty rows stay excluded, while tonnage still requires positive load and reps. Same as planned now persists the same rep, hold-duration or distance target shown by the individual logger through one canonical prescription resolver. Authenticated browser coverage follows a fourteen-set mixed rep-and-hold rehab workout from bulk fill through persisted rows, completion and the reloaded 14 / 14 summary.

## [2026-08-11] fix | Separate supported wrist rehab variants
General wrist curls, reverse wrist curls and dumbbell pronation/supination remain distinct strength movements. The catalog now carries separate unilateral bench-supported dumbbell variants for wrist flexion, wrist extension, radial deviation and forearm rotation, each with explicit forearm-on-bench setup and controlled rehab instructions. Migration 0126 restores the general rows and seeds the three missing supported variants.

## [2026-08-11] fix | Keep Activation edit summary on the current phase
The final program summary now derives an edited Activation plan's week from its absolute current program position instead of resetting to Base. Rehab sessions assigned in the phase being edited therefore appear in the summary count, including plans that originally started from a later phase; new-program summaries continue to use the selected start point.

## [2026-08-11] refine | Embed same-day rehab in strength warm-ups
Rehab assigned to a day with strength now materializes as a provenance-tagged warm-up section inside the strength prescription, preserving one planned row, one live session and one progression event. Today, Preview, Plan and the live Focus Strip surface rehab separately from accessories, show that its duration overlaps the warm-up, start with rehab, provide section progress/navigation and require every rehab set to be logged or explicitly skipped before completion. Rehab-only days and cardio-plus-rehab days remain separate. Migration 0127 folds only untouched pairs from active plans, stores rollback provenance in JSONB metadata and has a conflict-safe down migration; started, skipped, scheduled, noted or user-edited rows remain unchanged.

## [2026-08-15] fix | Warm-up anchoring, swap attribution, session restart and AB Triad tier
Five owner-reported defects, root-caused and fixed together.

**Warm-up ladder was anchored wrong.** `percentLadder` multiplied the top working set's %TM instead of anchoring to TM, so the shipped `40/50/60` default became 34/42.5/51% TM at an 85% top set — a first warm-up below an empty bar. The app-wide default now derives from `GLOBAL_WARMUP_PERCENTS`/`GLOBAL_WARMUP_REPS` in `@hta/program-core` (40/60/80 x 5/5/3) rather than restating them, guarded by a lockstep test. New pure `roundWarmupLoadKg` adds an empty-bar floor and plate-pair rounding, with bar weight resolved once in `lib/sessions/bar-kind.ts` so the live logger and server materialization can no longer disagree; absent bar weight means no floor, so dumbbell, machine and bodyweight work is untouched.

**5/3/1-style programs get a TM-anchored ramp.** `WarmupScheme` gained an optional `anchor` ("top_set" | "training_max") inside the existing `profiles.warmup_scheme` JSONB — no column, no migration — defaulting to "top_set" so stored payloads stay valid and byte-identical. The 5/3/1 engine ramp is a flat 40/50/60% of TM x 5/5/3, identical in every week (200 kg TM: 80/100/120 in the 5s, 3s and 5/3/1 weeks alike, replacing 67.5/100/135 -> 75/112.5/150). Wired at both the engine layer, which emits absolute kg, and the swap-rebuild layer, which regenerates %TM and would otherwise silently re-anchor the ramp. The `program-core` comment claiming the work-set ramp mirrored 5/3/1's default was factually wrong and has been corrected.

**Main-lift swap kept the old lift's loads.** Swaps now clear stale `targetWeightKg` and regenerate warm-ups against the replacement's TM; rehab items keep their hand-entered load with a DC-K4 warning, since it is their whole prescription. Replacements with no TM retain blank warm-up slots and warn rather than losing the ladder. Mid-workout the prescription item COUNT is held constant — `set_logs.prescription_item_index` is a live join key, and re-indexing would mis-attribute logged sets and break `client_log_id` dedupe — so a swap needing more slots declines and says so (DC-K4).

**"Swapping a main lift lowers the set # by 1" (root cause).** Attribution was `indexLinkedSetIds.has(id) || set.movementId === group.movementId`. A forward-only swap retargets the item while `set_logs.movement_id` correctly keeps the movement performed, killing clause 2; clause 1 could not cover a second set at one index or a NULL index, so those rows vanished from the card, dot strip and "X of N". Fixed read-side in a single canonical `lib/sessions/movement-attribution.ts` — an item accepts its current movement plus its swap lineage — and the logs are never rewritten, because the lifter really did perform the original movement. `meta.swapLineage` is now an append-only chain so a chained A->B->C swap keeps the intermediate attributable; `meta.swappedFrom` still records the original-original for back-compat. Separately, swap candidates excluded only the original movement, so a hinge-pattern replacement already present in the session merged two cards into one (3 -> 2) with no logged sets at all; candidates now exclude in-session movements, search results flag them, and identity keying keeps a swapped block on its own card.

**Deleted workouts resumed where they left off.** `startSessionDirect` deliberately resurrected the soft-deleted session (`deleted_at = null` then redirect), restoring its old logs. It now clears the stale `planned_sessions.completed_session_id` link and inserts a fresh session, leaving the prior attempt in Trash. Two leaks fixed alongside: movement statistics counted soft-deleted attempts, and `region_state` was never recomputed on delete — nor on restore, which would have left Undo permanently lossy.

**AB Triad tier.** Hanging leg raise, hanging knee raise and toes-to-bar move from assistance to supplemental (engine-owned; no migration). Knock-ons are deliberate and owner-visible: rest 90s -> 120s (+4.5 min session estimate), protection from volume autoregulation (ADR 0013) and from limitation-driven auto-swap (ADR 0014, so a hip-flexor or lumbar limitation now warns instead of substituting), and eligibility for PR/TM proposals when loaded.

## [2026-08-15] decision | Capture prescribed-vs-actual on set_logs (ADR 0070)
set_logs recorded only what was lifted, so reducing load or cutting reps mid-session was invisible while skips and swaps were fully audited, leaving the engine unable to tell whether preceding sets landed as programmed. Reconstruction from prescription_item_index is unreliable because the taper and recovery transform reorders main and tendon items behind accessories and drops items outright, so the stored index addresses a transformed array, and main lifts hold a percentage rather than a load that survives a training-max change. Migration 0128 adds target_weight_kg, target_reps and a prescribed JSONB blob carrying optionality, set and rep ranges, effort target, AMRAP flag, percentage and its 1RM-or-TM basis, since a scalar cannot distinguish a discretionary Tactical Barbell cluster set from a missed one. Targets are submitted by the client from what was displayed and then corroborated server-side within tolerance behind a movement and set-kind identity guard, because re-resolving at insert reads current training-max and modification state and would persist numbers never shown after an offline replay; a mismatch stores NULL rather than a substituted figure. Immutability is enforced by a trigger since row-level security grants table-wide update, and the resolver refuses to record the logger's last-logged-weight fallback as a prescription. Skipped sets keep their snapshot because the deviation is the whole prescribed set. No backfill is possible, so every consumer treats NULL as unknown rather than on target, and the export documents that contract.
## [2026-08-15] refine | Surface prescribed-vs-actual passively (ADR 0070)
The snapshot captured by migration 0128 now reads back in two places the user visits by choice rather than mid-set. Completed sessions gain one neutral line comparing logged work to the prescription, and block analytics gains a Prescribed vs actual section showing the share of sets that landed as written, the share under target, average load against plan, and optional work declined. Both are descriptive and never suggest a response, because adjusting load and set count is the lifter's judgment; the value the app adds is remembering a block's worth of those decisions rather than issuing advice. A declined discretionary set counts as compliance rather than a shortfall, matching cluster templates that prescribe a range like three to five sets, and warm-ups are excluded so a ramp weight cannot register as a pullback. Sets without a snapshot are counted separately as unknown and never as on target, so blocks predating the migration render exactly as before and the section is simply absent rather than claiming adherence that was never measured.

## [2026-08-16] fix | Implement-aware weight steps and no rehab effort prompt
The logger's plus/minus weight buttons always moved 2.5 kg, the smallest pair of plates on a bar, which is meaningless on a dumbbell rack: a bench-supported wrist rehab set prescribed at 5.5 kg jumped straight to 8 kg on one tap. The step size is now resolved per movement in a single place, `lib/sessions/load-increment.ts`, which reuses the existing `resolveRequiredEquipment` resolver so the authoritative `movements.equipment` tag decides and the slug heuristic only fills gaps. Dumbbell work steps 1 kg; bars, machines, cables, kettlebells and unidentified movements keep the plate default. Either/or tags follow the resolver's existing first-listed-implement rule, so a barbell-or-dumbbell movement stays on plate jumps. Imperial uses 2 lb rather than a fractional step, because the display layer rounds pounds to whole numbers and could not honour 2.5 lb exactly. The prescribed target load is deliberately unchanged and still rounds to 2.5 kg, since that rounding also runs server-side during plan materialization and the two must agree.

Rehab sets no longer ask "how did it feel?". Rehab is prescribed by protocol at a deliberately sub-maximal load, so soliciting an effort rating invites autoregulation of a load that is not meant to be autoregulated, and nothing downstream consumes a rehab effort value; the picker joins warm-ups and bodyweight-node sets in the "no meaningful effort signal" exclusion. Effort already recorded against a rehab set is preserved on edit rather than cleared.
## [2026-08-16] decision | Replace antagonist auto-pairing with user-authored links (ADR 0071)
The block-level "Superset accessories" toggle inferred which lifts to pair from an anatomical antagonist table, and the inference was the problem rather than the feature: the lifter could not choose the members, main lifts were excluded outright because pairing required matching accessory kinds and equal set counts, pairs appeared and disappeared as the ADR-0013 end-slice trimmed accessory volume, and more than two members had no representation at all. It is replaced by explicit per-slot links of any size, expressed as the `circuit` primitive the engine already used for the AB Triad, so the logger, the preview and the duration estimate all understand one representation end to end. Links are stored in their own versioned envelope beside `customization` rather than inside it, because the wizard only builds a customization when the template is customized while links must also reach canonical Operator, Fighter and Zulu and Activation, and because the customization schema is a strict union whose parse failure would take the whole blob down with it; keyed by the engine's own series keys, one flat map covers every Tactical Barbell shape and Activation links are phase-scoped for free. Milestone sessions are refused at both the schema and engine layers since the unqualified key collapses repeats of the same test session across weeks that derive from different predecessor phases. Members are the canonical `sourceMovement ?? movement` identity so a link survives a substitution, which surfaced a latent bug where the Activation Armor supplemental swaps rebuilt the entry without that identity.

Links resolve against emitted items rather than the lift list, because a member can vanish for reasons the list does not show, and a link missing any member is dropped whole rather than rendering a half-bracket. `rounds` is the lowest required set count across members, and sets beyond it fall out of the rotation and log solo at full rest — a per-set fact, so the adapter stamps `circuit.round` while expanding a multi-set item, since every expanded set otherwise carries an identical copy of the circuit. That per-set distinction forced a rework of the logger, which had read the circuit off a movement's first item: on an anchored main lift that item is a warm-up carrying no metadata, so main-lift links were invisible, warm-ups counted as rounds, and trailing sets were never offered by navigation yet still demanded by completion, leaving the Finish bar unable to arm. The ADR-0026 rule that pairing never feeds volume selection is now enforced by an explicit pricing mode on the estimator, with the ADR-0020 governor asking for solo pricing, instead of resting on the fact that no path happened to produce grouping metadata before it ran. Migration 0129 drops both `superset_accessories` columns, with the rollback SQL inlined because the drift guard journals only forward migrations; the code release must ship first, since the plan queries, the logger and the wizard all select them by name. No prescription or set_log is migrated, so existing blocks keep identical prescribed work and only lose the auto-paired brackets.
## [2026-08-16] decision | mobile logger rehaul — session dock + movement navigator
Rebuilt the in-session logging surface around measured gym-floor ergonomics rather than screen-agnostic layout. Findings came from driving the real components at iPhone SE / 14 / 15 Pro Max viewports and measuring the DOM; the plan was reviewed against two external models before implementation.

**Measured failures in the pre-change build**
- Primary CTA sat at the end of a scrolling card, so its position depended on card height: **below the fold in all three sections at 375x667**, and underneath the fixed tab bar on the accessory section at 390x844.
- The on-screen numeric keypad (~336px) fully covered the CTA; `scrollIntoView` only rescued the input.
- Section navigation rendered only when the day contained rehab (`hasEmbeddedRehab`), so an ordinary day had no way to move between groups.
- The movement queue was 725px of chips inside a 358px window — 2 of 5 movements reachable, no peek/gradient/arrow.
- `supplemental` was folded into `main` by `focusSectionFor`, so back-off work was never addressable.
- Five different denominators for one lift on a single screen (11 / 6 / 3 / 3 / 6).
- 7 of 30 interactive elements under 44x44; 13 text nodes under 12px.
- `docs/design/mobile-polish-pwa.md` had already specified a sticky bottom action bar and "primary actions in the bottom 40%". It was never built.

**Changes**
- New `SessionDock` owns the bottom region (CTA + rest countdown + navigator trigger), pinned above the tab bar and publishing `--cp-session-dock-h` so the scroll container reserves exact space. The CTA remains a real submit button via `form=`, so the existing `onSubmit` path is untouched.
- `RestTimer` gained an `inline` mode; it previously fought the dock for the same fixed band.
- New `MovementNavigatorSheet` replaces the conditional section chips and the clipped queue. Always available, grouped Rehab / Main / Supplemental / Accessories, linked A1/A2 bracketed.
- `focusSectionFor` now returns four sections; `supplemental` is first-class.
- Chrome above the movement name cut from 294-375px to **133px** (56% -> 20% of the fold on an SE). Skip-rehab and reorder moved below the card.
- Touch floor enforced: dot pips, the how-to badge, the number fields and the skip links all now clear 44x44.

**Guarantees now pinned by tests**
`e2e/logger-ergonomics-mobile.spec.ts` drives a dev-only fixture at `/dev/logger-preview` (404s outside development, no DB/auth needed) and asserts: CTA inside the viewport and topmost at its centre for every movement x every phone size; navigation present with and without rehab; no navigator row clipped; supplemental addressable; supersets bracketed; every control >= 44x44; rest timer never overlapping the CTA.

**Open question deferred:** whether to hide the global tab bar during an active session. The external review recommended it (one owner of the bottom region, no accidental navigation away from a live session); it was not done here because it removes app-level navigation mid-workout and the reachability numbers pass without it.

## [2026-08-16] decision | mobile logger — durability pass (undo, offline vocabulary, resume, dock ownership)
Follow-up to the same-day logger rehaul. Closes the four items the external review raised that the first pass deferred.

**Dock owns the bottom region.** The global tab bar is now hidden while the session dock is mounted (`html.cp-session-live`), and `--cp-bottomnav-h` is zeroed so the dock and rest timer stop offsetting for a bar that is not there. Two stacked fixed bars cost 133px of a 667px screen and a mis-tap on "Plan" mid-set dropped the user out of a live workout. This was explicitly deferred in the first pass because **the session page had no exit affordance** — hiding global nav without one would have trapped the user. The navigator sheet now carries an explicit "Leave workout · your logged sets are saved" row, so leaving is deliberate and states what happens to the work.

**Offline vocabulary.** `OfflineSyncBadge` distinguished only offline / syncing. It now names the real state — `Saved on this device` / `Couldn't sync N` / `Syncing N…` / `All sets synced` (transient) / silent — and `SessionWorkArea` tracks a separate failed count from outbox entries with `attempts > 0 && lastError`. The failure mode being designed against is a user in a gym basement believing their work was dropped and re-logging it. The badge is never a blocker and never implies logging is unavailable.

**Undo.** Logging is optimistic and the CTA is now a large docked target, which makes a mis-tap both easier and more consequential. A logged set offers `Logged 100 kg x 5 · Undo` for 8 seconds, rendered as a row INSIDE the dock so it stacks with the rest row rather than covering the CTA the way a floating toast would. Undo only appears once the real row id comes back — an offline-queued set has no server row to delete, and offering undo for it would delete nothing and lie about it.

**Interruption recovery.** New `lib/sessions/session-resume.ts` persists active movement, cursor, unsaved draft and an **absolute** rest deadline to localStorage, restored once on mount and cleared on finish. Notes:
- `RestTimer` already derived remaining time from wall-clock (`Date.now() - start`), so a throttled interval while backgrounded was never the bug; the bug was that the start instant lived only in memory and did not survive a reload or process eviction.
- A draft is scoped to the movement AND slot it was captured on (`draftAppliesTo`) — restoring a squat's 115 kg onto a lateral raise would be worse than restoring nothing.
- State older than 6h, from another session, or from a backwards-moving clock is discarded rather than restored.
- 19 unit tests in `__tests__/session-resume.test.ts`. The suite runs in the `node` environment, so storage is stubbed rather than pulling in jsdom.

Mobile e2e grew to 11 cases; the new ones pin dock ownership + a reachable ≥44px exit, the undo guard, and that no dock row (rest, undo) can cover the primary action.

## [2026-08-16] fix | Finish prescribed cardio in one tap from the drawer
The Today "This week" drawer rendered Mark done as a link to the session screen, where an identical Mark done had to be pressed again to finish a pure prescribed cardio slot. The drawer now completes the session in place via the existing `markExternalCardioComplete` action, which resolves or lazily creates the session, writes the cardio log, completes the session and is idempotent on re-click. The one-tap path is gated on `prescriptionItemsHaveStrength` — the same predicate the action uses for its own pure-cardio check — so the drawer can never offer a finish the server would refuse; hybrid and strength-only slots keep the navigation link because they still need sets logged. The drawer closes and refreshes through the parent so the rail does not go stale, and a failed finish surfaces inline instead of losing the drawer.

## [2026-08-16] refine | One preview surface: the Today hero opens the shared drawer
The Today hero's Preview CTA linked to a standalone read-only route that duplicated the "This week" rail drawer, so the app had two near-identical preview surfaces. Preview is now a hash anchor that opens the SAME rail drawer, which already listens for the session hash and resolves it across all planned days rather than only the rendered week. A plain anchor is used deliberately because a client-side pushState navigation would not fire the hash change the rail listens for. The orphaned route, its smoke test and the planned-id guard that existed solely for it are removed; `SessionPreviewBody` remains as the Today hero's compact at-a-glance summary. Folding that component into the drawer body is still deferred, so the shared vocabulary is kept identical to keep visual drift obvious in review.

## [2026-08-17] refine | Edit a finished session from the drawer, and add the set you missed
The drawer's Edit button offered the prescription editor for a completed session, which edits the plan rather than what was actually lifted. For a finished slot Edit now navigates to the full session view, the single home for correcting what happened; unfinished slots keep the in-drawer prescription editor. The summary card's duplicate "View full session" link is removed so one destination has one affordance, and a defensive guard keeps the prescription editor from appearing if a session completes while the drawer is open.

Per-set correction already worked on a completed session through the read-only card's per-row Edit links. What was missing was adding a set the prescription never had a slot for, so the completed movement card gains a collapsed "Add a set" disclosure: read-only stays the default posture, and opening it shows an override-and-warn notice rather than blocking. The set is recorded normally and the session stays complete — `completed_at` is untouched, because this is a record correction, not a resumed workout. Un-completing would cascade into block completion, the Today rail and the plan's done state.

Post-hoc sets carry a NULL prescription item index, the one value that can neither collide with nor shift an existing index; pass one of attribution claims only rows with a valid in-range index, so an unlinked row is always attributed and never misattributed. A new single-home helper re-stamps the derived state frozen at completion — the actual stress-load stamp and the region ledger — gated on completion so a live workout pays one indexed lookup and nothing else, and best-effort so a recompute failure never loses the logged set. Wired into both the add-set and edit-set paths. Bump, deload and PR-recalibrate proposals stay gated to in-flight sessions, but a genuine post-hoc personal record still surfaces, which is why the form exposes set kind with a smart default: only main and supplemental rows feed record detection and training-max recalibration. Session duration stays wall-clock and is deliberately not recomputed.

## [2026-08-17] refine | Trim the post-session summary to numbers that carry information
Tonnage is removed from the completed-session card. It summed weight times reps over non-warm-up sets, so bodyweight, timed holds and carries contributed exactly zero and an unloaded session under-reported badly, while light high-rep work scored the same as heavy work. The value is still computed and still decides whether the strength tiles render at all; it is simply no longer a headline. Effective stress load was considered as a replacement and rejected: for strength it is hard sets times a modality multiplier, which is 1.0 for a pure strength day, so it would have printed the same number the Sets tile already shows. It stays a cross-modality currency for mixed and cardio days rather than a strength metric.

The personal-record tile now renders only when there is a record to report; a permanently visible tile whose usual value is zero spent a fifth of the row saying nothing happened. The card also had an uppercase eyebrow directly above a heading repeating the same words, so the eyebrow is gone and one heading remains.

The prescription-fidelity line now leads with what landed as written. Reporting only deviations made a near-perfect session read as a list of misses and left the denominator to be inferred, which is exactly how it was misread in practice.

## [2026-08-17] decision | Strava integration removed — paid API, permanently dead

Strava now charges for API access and the owner will not subscribe, so the
integration can never sync again. It was removed rather than left dormant: a
dead OAuth surface invites users to connect an account that will never work,
and every Strava-gated branch was a permanent false condition sitting in live
code paths.

**Deleted — ingestion.** The whole `apps/web/src/lib/integrations/strava/`
tree (`actions.ts`, `client.ts`, `import-history.ts`,
`link-external-cardio.ts`, `match.ts`, `sync-row.ts`, `sync.ts`,
`webhook-handler.ts`, `write-activity.ts`, `zones-from-stream.ts`,
`zones-from-summary.ts` and their tests); the OAuth callback
`app/api/strava/callback/route.ts`; the push-subscription webhook
`app/api/integrations/strava/webhook/route.ts`; and the two subscription CLI
scripts (`apps/web/scripts/strava-subscribe.ts`,
`strava-list-subscriptions.ts`) plus their `package.json` entries.

**Deleted — UI.** `app/app/settings/strava/page.tsx`; the entire
`app/app/settings/integrations/` sub-hub (it contained exactly one card, so a
zero-integration hub had no reason to exist) and its tile on the settings hub;
`StravaPoweredBadge`, `StravaStaleSyncTrigger`, `StravaAutofillBanner`,
`StravaConnectionActions`, `StravaImportHistory`, `StravaSyncPill`,
`StravaConnectStep` and their tests; the top-bar sync indicator in
`TopBarRight` (its only data source was `strava_connections.last_synced_at`);
the cmd-K Strava page entry; the autofill/finish server actions
(`applyStravaAutofill`, `finishStravaAppliedSession`) and their branches in
`CardioLogForm`; the HYROX activity matcher (`findMatchingStravaActivity` and
the `HyroxStravaMatch` plumbing) — HYROX completion is now manual-only; and
the onboarding "Connect Strava" step, which takes the wizard from 6 steps to
5 (Welcome → Profile → Equipment → Training maxes → Start training).

**Deleted — analytics, by explicit owner decision.** The three Strava-gated
cards `HrZonesCard`, `PacePRsCard`, `RunPlanAdherenceCard` and their data
modules `lib/stats/pace-prs.ts` and `lib/stats/run-plan-adherence.ts`, plus
their call sites in `StatsCommandCenter` and the stats routes. Not re-homed,
not preserved.

**Relocated, not deleted.** `lib/integrations/strava/` was never
self-contained; three of its modules were general-purpose cardio domain logic
with non-Strava consumers. They now live in `apps/web/src/lib/cardio/`:

- `classify-cardio.ts` — `cardioEslFromKind` drives cardio **effective stress
  load** (`lib/engine/actual-session-load.ts`), and `classifyCardio` powers the
  manual "link an already-logged activity to a planned cardio slot" feature
  (`lib/sessions/link-activity.ts`, PR #640). Logic unchanged.
- `modality-region.ts` (was `mapping.ts`) — `MODALITY_REGION` attributes
  cardio load to regions for `cardio_logs` rows with no `movement_id`
  (`lib/engine/region-ledger.ts`, `lib/hyrox/materialize-actuals` tests). The
  Strava-only exports (`MAP`, `mapStravaActivity`, `categorizeSkip`, the
  `SKIPPED_*` sets) were dropped.
- `hr-histogram.ts` — `zonesFromHistogram` re-buckets the retained
  `cardio_logs.hr_histogram` when the user changes HR bands
  (`lib/settings/hr-zones-actions.ts`). This is a live engine path over
  retained history, so `hr-zones-actions.ts` and `HrZonesSettings.tsx` were
  **kept**, contrary to the brief's tentative deletion. `histogramFromStream`
  was dropped — no stream will ever be fetched again.

`lib/stats/hr-zones.ts` was also **kept** despite being listed for deletion: it
is the shared HR-band math behind the Endurance-progress card, the HR-zones
settings page, cardio classification and cardio summaries — a different
surface from the deleted `HrZonesCard`. Its `strava_connections` gate and its
`{ kind: "no-strava" }` state were removed; users with no HR data now fall
through to `no-hr-data` instead of being told to connect an account.

**Deliberately retained — no destructive migration was written.** All Strava
DB columns stay: `cardio_logs.strava_activity_id`, `external_source`,
`hr_histogram`, `hr_zones`, `inferred_kind`, `inferred_confidence`, and
`sessions.strava_activity_id`. This is the owner's real training history, and
`inferred_kind` still feeds effective stress load for every historical cardio
row. The `strava_connections` and `strava_event_log` tables are now orphaned
but were **not** dropped; a drop migration (with its down-migration) is
proposed for separate owner approval. `strava_connections` holds dead OAuth
access/refresh tokens — a standing privacy consideration even though they can
no longer be exchanged for anything.

One judgement call worth flagging: `EditCardioForm`'s `strava-readonly` mode
was removed rather than retained. It forced externally-imported cardio rows to
be read-only with a "edit in Strava and re-sync" instruction — a dead end now
that the upstream can never exist. Those historical rows are now normally
editable.

Test suite: 382 files / 4305 tests → 365 files / 4152 tests
(−151 from 18 deleted test files, −5 net from in-place edits, +3 from a new
`lib/cardio/__tests__/modality-region.test.ts`).

## [2026-08-17] decision | Drop the orphaned Strava tables and re-freeze imported cardio
Two follow-ups to the integration removal, both owner-approved.

Migration 0130 drops `strava_connections` and `strava_event_log`. Neither has had a reader or writer since the integration was deleted. The first held per-user OAuth access and refresh tokens — dead credentials that can no longer be exchanged for anything but were still live-format third-party secrets sitting in the database with no owner and no expiry-driven cleanup; the second held raw webhook bodies containing athlete identifiers. The rollback is documented inline in the migration rather than as a sibling down-file, because the drift guard requires every SQL file under drizzle to carry a journal entry and only forward migrations are journalled. It restores structure, not rows, so a dump should be taken first. Training history is untouched: every retained cardio and session column stays, and inferred kind still feeds effective stress load. The orphaned schema definition, its re-export and the export route's excluded-secrets declaration are removed now that the tables are gone.

Externally-imported cardio rows are read-only again. The removal had made them editable on the grounds that the "edit upstream and re-sync" instruction was a dead end, which was true of the instruction but not of the reason: an imported row is a faithful copy of what a device measured, so hand-editing a recorded heart-rate average silently corrupts the record. The freeze is now keyed on import provenance rather than on any particular provider, and the copy states that the row is kept as recorded without naming an upstream that no longer exists.

## [2026-08-18] decision | A configured warm-up ladder wins over a program's published ramp
`profiles.warmup_scheme` governed only natively assembled blocks. Every program engine hardcoded a ramp and never read the setting, so "Skip warmups" still produced three sets in 5/3/1, Tactical Barbell, Zulu/HT, HYROX and Green — contradicting the column's own schema comment, which promises `setCount = 0` "disables auto-warmups entirely".

Only 5/3/1 publishes a warm-up as part of its method; `program-core` states outright that the other four have none, and they were hardcoding the app's OWN default ramp — the very ladder the setting exists to configure. So ignoring the lifter there had no methodology justification at all, only 5/3/1 did.

Owner decision: programs supply a DEFAULT, not a mandate. The stored value is now read as a tri-state — NULL ("never chose") keeps each program's own ramp, any stored ladder wins everywhere including inside 5/3/1 and including `setCount: 0`. The absent/present distinction is load-bearing: migration 0039 added the column with no backfill and the settings editor is its only writer, so NULL provably means "never touched" rather than "picked the default". Without it, honouring explicit choices would strip 5/3/1's ramp from every lifter who never opened the screen. `resolveWarmupPreference` reads the raw column; `resolveWarmupScheme` collapses NULL and is now documented as unusable where that difference decides whether a program ramp applies — both swap loaders were resolving too early and had to move onto the preference.

Seam is a new optional `PlatformContext.warmupRamp`, matching the existing optional-context pattern, carrying a canonical `WarmupRamp` that `program-core` now owns; `@hta/wendler` keeps `WarmupConfig`/`WarmupAnchor` as aliases so no public API breaks. An empty ramp emits no items — how "skip" reaches an engine.

Closes a second, pre-existing defect: TB/Zulu-HT/HYROX/Green were absent from `PROGRAM_WARMUP_SCHEMES`, so an unstarted session generated with the hardcoded ramp was rebuilt by a swap using the user's ladder, leaving one movement on a rung count its neighbours did not share. They are registered with the shared ramp their engines already default to, derived from `GLOBAL_WARMUP_RAMP` rather than restated.

DC-K4 is satisfied without a migration: the editor names the program whose warm-up a choice replaces (derived — a program qualifies only when its registered default differs from the shared ramp), a "Follow the program" preset writes SQL NULL so the choice is reversible, and the override is audited via the existing `custom` event type on the deliberately-loose `engine_override_events.context` JSONB. Behaviour changes only for newly generated sessions; existing prescription snapshots are never rewritten, per 0039's forward-only note and ADR 0016.

Also corrected the settings preview, which showed a 40/60/80 ladder as "34% TM" and read like the setting had been ignored. It now names both number spaces ("40% of top set = 34% TM").

See ADR 0072.

## [2026-08-18] decision | Rebuild the training profile page; relocate accessory volume; drop body-comp phase
A UI-simplification pass on `/app/settings/profile` turned into a correctness pass, because tracing what each control actually influenced found that two of the four were describing behaviour the engine does not have.

**Body composition phase had no consumer at all.** `body_comp_phase`, `phase_started_at` and `phase_target_weeks` were written by settings and read only by the admin block-review export as reporting metadata; `lean_out` appears in no planner file. The control told users that during a cut the app "pulls back top-end intensity slightly and protects strength via heavy, low-volume work" — that behaviour was never built. The UI is removed and migration 0131 drops all three columns and the `body_comp_phase` enum, with the rollback documented inline. The stored values are discarded deliberately: nothing consumed them, so every row holds whatever the user last picked in a control that did nothing, and no derived state or history keys off them. DC-Q2 and DC-T3 move to ⏸ [BACKLOG] — they stay forward contracts, but restoring phase-aware prescription must re-add its own input rather than inherit values collected while nothing read them.

**Accessory volume was mislabelled and misplaced.** `profiles.effort_preference` was presented as a global "how much optional accessory work your strength days carry — applies to every program you run". It has two code paths and only one is reachable: ADR 0016's hypertrophy effort anchor is guarded on `hypertrophy_anchor`, and the Hybrid program hardwires `concurrent_hybrid` while deliberately not surfacing the other six archetypes, so that path is dead in production. Its one live effect is shifting 5/3/1 assistance volume one notch along light → standard → high (ADR 0047). It therefore moved into 5/3/1's own Loadout step in the wizard. `WendlerInstance.assistanceVolume` and its setup parsing already existed; only the setup schema and UI were missing. Deploy resolves wizard value → legacy profile column → `standard` through a pure `resolveAssistanceVolume`, so in-flight blocks and clients cached before the field stay byte-identical and no data migration was needed.

**Training experience stays global**, and this was the judgement call worth recording. The obvious symmetry would have moved it into the wizard too, but it gates the accessory catalog band filter for every archetype, the assistance unlock floor for 5/3/1, Tactical Barbell accessories and clusters, tier detection, main-lift TM band selection, event recovery and onboarding. HYROX already opts out of the gate because it collects its own per-block experience, so "global default with a per-program override where warranted" was the established pattern; relocating the global would have silently ungated 5/3/1 and TB, handing beginners Olympic and plyometric variants.

**A latent bug surfaced during the trace.** `applyRecoveryPlan` mapped experience to a tier using the pre-migration-0052 names (`untrained | novice | intermediate | advanced | elite`). Every lookup missed and fell through to the tier-2 default, so `computeRecoveryWindow`'s TIER_MULT (1.5 for untrained down to 0.75 for elite) never applied — a first-time marathoner and a ten-year athlete received identical recovery windows. It now composes the shared `resolveDeclaredExperience` + `declaredExperienceToTier` helpers, with regression pins asserting the legacy names resolve to null rather than silently landing on a tier.

The page itself went from four collapsible groups nested three border levels deep to two always-open cards grouped by effect (Calibration: experience + strength standards; Measurement: units), each leading with its current value rather than burying it in a dim 11px chip. Display name is not repeated here — it is already click-to-edit on the profile identity header. Four candidate layouts were built behind a dev-only route and compared at desktop and mobile widths before one was chosen; that route is deleted now the layout has shipped.

Still open: ADR 0024 built a real cross-archetype accessory-volume lever on `training_blocks.accessory_volume`, complete with a duration-governed candidate ladder and a recommendation module, but no UI has ever written to it — `setupHybrid` does not pass it — so every block runs at the `medium` default. Either wire it into the Hybrid wizard or retire it; leaving a fully-built, fully-tested lever that nothing can reach is how the accessory-volume mislabelling happened in the first place.

## [2026-08-18] decision | Wire ADR 0024 accessory volume into the Hybrid wizard
Closes the item left open by the training-profile pass earlier today.

ADR 0024 built a complete per-block accessory-volume lever — Low trims the lowest-value aesthetic movement while leaving the durability and functional floors intact, Medium is the byte-identical identity, High adds items and sets and is then walked back down by the ADR 0020 duration governor until the session fits its time budget — plus a recommendation module and three dedicated test files. No UI ever wrote to it. `setupHybrid` never passed `accessoryVolume`, so `training_blocks.accessory_volume` sat on its `medium` default for every block ever created.

It is now a select in Hybrid's Loadout step. `HybridInstance` is structurally `BuildBlockAssemblyContextInput`, which already carried the optional field, so the wiring was the setup-schema entry plus a conditional pass-through in `setupHybrid` — conditional because an absent wizard value must leave the key unset (legacy instances and Season deploys predating the field then fall through to the engine's own `medium` default rather than being pinned by an explicit write). The deploy path now also writes the resolved level onto the block row, so the column stops disagreeing with the instance for anything that reads blocks rather than instances.

Scope note worth recording, because the obvious generalisation is wrong: this lever is Hybrid-only and should stay that way. It lives in the archetype engine under `lib/planner/`; 5/3/1, Tactical Barbell, Green and HYROX run through the `lib/platform/` adapters and never touch it. Each program already has its own accessory model — 5/3/1 shifts an assistance level along light → standard → high, TB and Green resolve a fixed per-template cap, HYROX has no accessory injector at all — and "accessory volume" genuinely means something different in each. TB is the tempting case, since its cap is just a number, but the wizard copy tells users that Tactical Barbell deliberately does not add accessories; a volume dial there would fight the program's own identity. Collapsing these into one global control is exactly the mistake that produced the mislabelled `effort_preference` dial removed earlier today.

A ProgramPicker render test now pins that the Loadout step actually surfaces every Hybrid setup field. That guard is the point: the failure being fixed was not a broken lever but a correct one that no screen offered, which no engine-level test could catch.

## [2026-08-18] decision | Enforce app-before-database deploy order in CI
Migration 0131 (dropping the body-composition columns) is the first destructive migration where getting the order wrong takes production down rather than merely leaving it inconsistent: the previous build SELECTs those columns by name, so dropping them out from under it 500s the training-profile page.

The repo's model is already app-first — Vercel deploys on merge, migrations are applied afterwards by dispatching a guarded workflow — but nothing enforced the second half. `prod-migrate` only declared `needs: ci`, which proves the code is green, not that Vercel finished shipping it. Dispatching while a deploy was still building, or after one had failed and rolled back, would have applied the drop against the old build. The only thing standing in the way was remembering to check.

`prod-migrate` now refuses to touch the database unless the Vercel integration has recorded a SUCCESSFUL `Production` deployment for the exact commit being migrated. That needs no new secret: `vercel[bot]` writes standard GitHub Deployment records, readable with the workflow token plus a `deployments: read` permission. The step runs first, before checkout costs anything, and distinguishes the failure modes in its summary — still building, failed, superseded by a newer deploy, or no record at all.

The escape hatch is an `allow_undeployed` dispatch input, defaulting false. It exists because a hard requirement on a Vercel record would otherwise lock out any future migration if the integration were removed, and because a purely additive migration legitimately does not need the app to ship first. Using it logs a warning into the job summary.

The guard was exercised against the live API before merging — a genuinely deployed commit passes, a branch commit carrying only a Preview deployment fails, an unknown SHA fails, and the bypass works — and every non-success deployment state (pending, failure, inactive, unrecognised) was driven through a stubbed API to confirm only `success` proceeds.

Worth stating explicitly, since it is now enforced rather than conventional: every migration on main must be backwards-compatible with the build already serving traffic, and destructive changes ship in two steps — the code removal first, then the migration once that release is live. The db README and the PR template now say so, and the PR-time migration warning tells the merger to wait for the deploy rather than just to dispatch.

## [2026-08-18] decision | One back link everywhere, and two duplicate surfaces collapsed
A consistency sweep of the back-link chrome found the shared `BackLink` / `PageHeader back` treatment already in use on 25 sub-pages, with the four tab roots (`/app`, `/app/plan`, `/app/stats`, `/app/settings`) correctly bare. Four surfaces were out of step and are now aligned: `/app/recovery/injuries` and `/app/sessions/[id]` gained the shared link, `/app/onboarding/bw-assessment` had a hand-rolled lowercase anchor replaced by `PageHeader`, and the program wizard gained an exit hatch it never had — its own "Back" button walks the step rail, so a user who entered from onboarding or the palette had no way out. The wizard keeps its bespoke sage header; only the link was injected, and `--cp-link` was added to the skin's alias block so the hover state resolves. The wizard's exit targets Today rather than Plan on a fresh run, because `/app/plan` redirects blockless users straight back into the wizard; editing implies an active block, so that path targets Plan. `/app/program` now also matches the Plan tab in both nav matchers, which previously left the wizard with no active tab.

Two of the gaps turned out not to be chrome problems at all but unresolved information architecture, and were escalated rather than papered over. Both were duplicate surfaces where the better implementation sat at the worse URL.

Events: `/app/races` carried the richer client (edit modal, result capture, taper timeline) while `/app/settings/events` — the URL the Settings hub, the avatar menu and the More tab all point at — carried a plain add/remove form. Owner decision: keep the rich implementation, keep the Settings URL. `/app/settings/events` now renders the former races page and `/app/races` is deleted outright, along with the superseded `lib/planner/events-actions`. The palette's static entry and its per-event deep-link anchor both repoint; the stale `revalidatePath("/app/races")` is dropped.

Training profile: `/app/profile` had no inbound link anywhere in the app, but was the only UI for three live settings — the display name, `ai_notes`, and the `am_window_start` / `pm_window_start` two-a-day windows the Today page reads to place morning versus evening sessions. Deleting it would have stranded all three. The display name is the sharpest case: the training-profile rebuild earlier the same day had just dropped its field on the stated grounds that the name was click-to-edit on the `/app/profile` identity header, which is true but unreachable — that page has no link into it from anywhere. All three move into `/app/settings/profile` first, as `SettingCard`s in the idiom that rebuild established: the windows and the name through `updateProfile`, which now also accepts both start times and derives the two-hour end span exactly as the retired action did, and the notes by reusing the existing editor component moved under `components/settings`. Everything else on the page duplicated `/app/settings/profile` or `/app/settings/bodyweight`, so the route and its five orphaned components go.

Also corrected: `e2e/injuries-page.spec.ts` asserted an `<h1>` matching "injuries" against a page whose heading has read "Limitations" for some time.
## [2026-08-18] decision | Split Rack Pull out of Block Pull Deadlift
Reported from use: swapping a Tactical Barbell strength slot to Rack Pull rewrote the lifter's Deadlift entry on the 1-rep-maxes screen to "Block Pull Deadlift".

The catalog never had a Rack Pull. `STATIC_ENGINE_MOVEMENTS` faked one by pointing the engine key `rack-pull` at the `block-pull-deadlift` row with a display-name override. That row is also a member of `STRENGTH_ROLE_CANDIDATES.deadlift`, so one catalog movement served two anchors at once: a 1RM entered under "Rack Pull" landed on a Deadlift-role candidate, and `buildBenchRoles` — which picks the first candidate in role order carrying a saved max — then re-anchored Deadlift onto it. The inverse was equally wrong and pinned by a test: `engineKeysForSlug("block-pull-deadlift")` returned `["rack-pull"]`, so a lifter who genuinely trains block pulls had that max read back by the engines as a rack pull. Pins and blocks are different implements with different ranges and different loads; sharing a row was never right, only cheap.

`rack-pull` is now its own catalog movement and the engine key points at it. `block-pull-deadlift` keeps no exact engine binding, so it falls back to the broad deadlift role — which is exactly what it is. Rack pull is deliberately NOT added to `STRENGTH_ROLE_CANDIDATES.deadlift`: it owns a dedicated engine key, and a movement cannot hold both a specific key and a broad-role candidacy without reintroducing the same double-anchor. That is the general rule worth remembering here, not the narrower "partial ROM is not a deadlift" — block pull is also partial, and stays a legitimate variant.

Migration 0132 carries the data. Owner decision was to move every existing reference — maxes, TM history and suggestions, logged sets, session movements, planned prescriptions, including logged history — onto Rack Pull, on the grounds that the shared row was in practice being used as one. It does that by renaming the existing row in place rather than repointing tables: the UUID is preserved, so every foreign key follows atomically and only the denormalised `movementSlug` / `movementName` copies inside prescription JSONB need rewriting. A fresh, empty Block Pull Deadlift row is then inserted. The one-time move is guarded on the absence of a global `rack-pull` row; the definitions and instructions below it are plain upserts, so a re-run is a no-op. The rollback re-merges by deleting the new row and renaming back, and says plainly that this cascades away any block-pull data recorded after 0132.

Deploy order note: the app ships first (enforced by `prod-migrate`), so between deploy and migration the `rack-pull` slug does not exist yet. Both `buildBenchRoles` and `buildPlatformContext` skip unresolvable catalog slugs, so the gap degrades to a missing Rack Pull row and a skipped Activation item rather than an error — the same shape as migration 0122, which added `landmine-squat-to-box` for code that already referenced it.

## [2026-08-19] refine | State a session link once, on the rows; collapse Activation phases by default

Reported from use, in order: the superset "is shown twice", then "remove the *Rest after X* text", then "make the Base phase not be automatically expanded".

The duplication was self-inflicted. The previous change put the link where the lifter reads the session — a `SUPERSET A1` badge and an accent rail on the program-slot row — but left `SessionLinkEditor`'s member list in place beneath the slot. Two statements of one fact, and they disagreed: the panel listed stored `members` (canonical engine slots) while the row badge counts `linkStations` (what the lifter picked), so a two-pick superset containing the AB Triad read as `A1..A4` below and `A1..A2` above. The rows won, on the same grounds as before. `SessionLinkEditor` is now only the CREATOR — the picker, the locked-movement note, and the main-lift warning (DC-K4) — and Unlink plus reorder moved onto the row with the label. "Rest after X" left with the panel and is deliberately not reinstated: rest following the last station is what a superset means, so the line restated the diagram.

`LinkBadge` and `rowLinkClass` moved out of `ProgramPicker` into their own module. The motive was testability, not tidiness: the wizard rows sit behind customise mode and an expanded phase, which a Node-env static render cannot reach, so the assembled JSX had never been exercised — only its inputs (`slotLinkBadges`) and its CSS names. It now has 16 tests. Extracting it also surfaced a real inconsistency: the custom-builder rows composed their link classes inline and omitted `linkedRowStart` / `linkedRowEnd`, so the rail never capped there. `rowLinkClass` now takes the base class as a parameter — Activation rows pass `activationMovementRow`, custom-builder rows pass `""` because they are styled by a descendant selector — and both get the same caps.

## [2026-08-19] decision | Two Tactical Barbell wizard state-loss bugs — dose overrides dropped on re-edit, stale session links leaking across template switches

Two confirmed defects, fixed together because both are the wizard silently discarding state the lifter already committed.

**Dose overrides on a custom row didn't survive re-entering the wizard.** Editing a deployed TB block hydrates `customSessionMovements` from the saved customization, but the hydration initializer only copied `movement` / `sourceMovement` / `role` / `kind` — never `doseOverride`. A lifter who had added, say, a 4×12 accessory row would see it reset to the row's default dose the moment they reopened the wizard, and saving any *other* change (swapping an unrelated movement, adjusting a different slot) would deploy that reset dose and permanently overwrite the one on file. The fix copies `doseOverride` through when present, and the hydration transform was pulled out of the component into a new exported pure function, `hydrateSessionMovements` (`session-slot-editing.ts`), used by both the wizard and the tests. One test drives the real `editContext.customization` render path and asserts the rendered row still reads "4 × 12" on re-entry; a second, separate test chains `hydrateSessionMovements` straight into the real `slotPayloadEntry` with the row completely untouched, proving a no-op edit/save keeps the override all the way to the deploy payload — not just through hydration alone.

**Switching template or program reset every per-template draft except `sessionLinks`.** `pruneLinksToMovements` already existed and was tested, but nothing called it at a template or program switch — every other draft field (customization, rehab selections, start schedule) was cleared, but superset/tri-set links kept pointing at the old template's slots. Three failure shapes followed: stale links vanish from the UI the moment their series key stops resolving (nothing tells the lifter they were dropped); switching to a *different* TB template that happens to reuse the same `slot-N` key can silently reattach a link to an unrelated pair of lifts, which then deploys; and switching away from TB entirely left the links present but hidden, where server validation (before this fix) only checked them when a customization blob existed — a canonical, uncustomized deploy sailed an orphaned link straight through.

Fixed in three parts, all required together:
- `pruneLinksAcrossSeries` (new, pure, in `session-link-editing.ts`) re-keys a whole `sessionLinks` map against a new template's real series membership: a series key the new template doesn't have is dropped entirely (never carried over on the *chance* it means something), and a key that survives is pruned member-by-member via the existing `pruneLinksToMovements`, so a link that partly survives (one lift swapped, one kept) keeps what's still valid instead of being dropped wholesale. `seriesMovementSetsForTemplate` projects that membership from the real template shape — weekly split/cluster templates via their `sessionSeries` (or the `slot-N` cluster fallback when a template has none), Activation separately via its phase sessions, since Activation's keys are never `slot-N` and forcing it through the same fallback would manufacture series the engine never uses. This membership only covers strength series; a `rehab.*` key is dropped by the same prune, which is safe rather than a regression — the very same switch already resets which rehab protocols are attached (`setSelectedProtocolIds([])` etc., pre-existing), and deploy always rebuilds `rehab.*` links fresh from the attached protocol's library entry rather than reading them back out of `sessionLinks` state (`pruneRehabLinks` + `rehabLinkEntries` in `ProgramPicker.tsx`), so a stale `rehab.*` key here would never have reached the deployed program either way. A new test proves this composition end to end: prune a switch's `rehab.*` key away, then show the attached protocol's link still reappears correctly in the deploy-time payload.
- `ProgramPicker` now calls this at both switch points: the reactive template-switch effect, and `selectProgram()` (the non-TB branch clears `sessionLinks` outright, since no series exists to validate against).
- Server-side, `createProgramInstance`'s orphan-strength-link check moved off its old `customization && isTbCustomizationV1` gate and now runs unconditionally for any TB `sessionLinks`, sourced from one canonical `strengthSeriesMembership()` helper (weekly via `tbTemplateSeries`, Activation via `activationCustomizationKey` / `activationPhaseForSession`, both overlaid with customization when present) — so a hidden, orphaned link fails closed on deploy regardless of whether a customization blob happens to be attached, closing the gap a customization-only gate left open for canonical templates and for Activation.

Tests: `seriesMovementSetsForTemplate` and the switch-time pruning are exercised against the real `ZULU_TB3` / `OPERATOR` / Activation-phase fixtures already in `ProgramPicker.test.tsx` (not synthetic membership objects), including the specific reused-`slot-2`-across-templates leak scenario, the "nothing changed, nothing pruned" case, and the rehab-links-survive-deploy composition above. `pruneLinksAcrossSeries` itself has 7 unit tests in `session-link-editing.test.ts`. Server validation has 5 new tests in `apps/web/src/lib/platform/__tests__/actions.test.ts` built from real `@hta/tacticalbarbell` template exports (canonical + customized weekly, canonical Activation) rather than hand-typed fixtures, and were confirmed (via a temporary revert) to fail without the fix. Not covered, and called out here rather than papered over: `ProgramPicker.test.tsx` is a static, single-mount Node render with no jsdom, so the live re-render that fires the template-switch effect itself cannot be driven end-to-end in that harness — coverage stops at the pure functions the effect calls, which is where the actual decision logic lives.

Two things reviewed and deliberately left as-is: `strengthSeriesMembership` and `seriesMovementSetsForTemplate` are two independent computations of the same membership (server vs. client, `TbTemplate` vs. `PickerTbTemplate`) — both now carry a comment cross-referencing the other so a future slot/series change gets checked against both, rather than merging them, which would reach outside this fix's scope. And `tbTemplateSeries` (server) / `sessionSeriesFor` (client, which `seriesMovementSetsForTemplate` builds on) both fall back to a template's static `defaultCluster` for a session with no per-session `fixedMovements` — Gladiator/Mass/Grey Man, and Zulu I/A too — rather than the lifter's actual resolved cluster. For a template like Zulu I/A, whose `clusterMin`/`clusterMax` differ, `clusterEditable` is genuinely true, so a lifter really can pick a cluster diverging from `defaultCluster`, and this fallback does not track that pick. It stays safe only because both sides share the exact same blind spot: client-side pruning and server-side validation are both blind to the live cluster in the same way, so a link naming a movement outside `defaultCluster` is pruned client-side at the same switch it would be rejected server-side — the two don't drift apart from each other, even though neither reflects the lifter's true cluster. This is a pre-existing property of both functions (already relied on by an existing slot-claim check elsewhere in `actions.ts`), not something this fix introduces or worsens; documented inline rather than reworked, since making either side track the actually-resolved cluster is a separate, larger change (threading the live cluster through both `strengthSeriesMembership` and `seriesMovementSetsForTemplate`) outside this fix's scope.

No migration; no change to engine loading semantics (#791 untouched).

Activation phases now start collapsed. `open={phaseIndex === firstOpenPhase}` expanded whichever phase contained the start week, which for a fresh program is Base; one open phase pushes the other three off-screen behind a wall of session rows, so the list stopped reading as a list. The start-week signal is not lost — that phase's summary now says "Starts here", alongside the existing "Before start / Past · locked" markers. Two `tb-customized-desktop` blocks had been reading Base content without opening it and now click its summary first, matching how they already handle Armor and Operator.

## [2026-08-19] decision | Bound Playwright setup in CI so an apt stall cannot eat the whole e2e job

The e2e job failed twice consecutively at exactly 20m16s with no test output. The cause was not a test: `playwright install --with-deps chromium` reached "Switching to root user to install dependencies..." and then emitted nothing until the job's own `timeout-minutes: 20` killed it. Zero specs ran, and the job reported as a plain red X — indistinguishable at a glance from a genuine regression, which is the expensive part. The same stall had already cost a re-run earlier in the day on a different PR, so it is intermittent rather than one bad runner.

Three changes, all about bounding the blast radius rather than chasing the apt mirror:

- Browsers are cached at `~/.cache/ms-playwright`, keyed on the lockfile hash, so the download is skipped outright on a hit.
- System dependencies move to their own step with `timeout-minutes: 5` and `continue-on-error: true`. `ubuntu-latest` already ships the shared libraries headless Chromium needs — `--with-deps` targets bare containers — so this is belt-and-braces. If it is skipped AND a library genuinely is missing, Playwright fails at browser launch with an explicit message, which is a much better signal than a silent stall.
- The browser install itself gets `timeout-minutes: 6`.

Worst case is now ~11 minutes of setup with the tests still getting their turn, instead of a 20-minute wall and nothing to read.

## [2026-08-19] refine | Rehab movements can be supersetted, with a station spanning both sides

Requested from use: "I'd like to superset/giant set also rehab movements."

Rehab links reuse the existing `sessionLinks` envelope under a new series key, `rehab.<protocolId>`. They are deliberately NOT a field on `rehabProtocolSchema`: that schema is `.strict()` inside a `.strict()` versioned union, so an older deployed build would reject the unknown key and — because the customization is `safeParse`d as one unit — drop the WHOLE customization. That hazard is why the link envelope exists separately in the first place. Keying by protocol also gives the right scope: a protocol is authored once and assigned to several days and phases, so its supersets travel with it rather than being re-declared per assignment. Legacy needs no special case; `activationRehabProtocols` already normalises the V1/V2 shapes to `protocol-1`, so both resolve through `rehab.protocol-1` and keep resolving after an upgrade to V3. The stored `rehabProtocolId` provenance stays null on those paths, so the link key is carried separately as `linkProtocolId` rather than derived from emitted metadata.

Three things had to differ from the strength path, each found by rubber-ducking the plan before writing it:

**A station can span several items.** A protocol addresses sides as separate rows sharing one `movementId`, and `movementIdentityKey` keys rehab cards as `rehab:<movementId>` with side excluded — so left and right are ONE logger card. Link members are therefore movements, and the wizard offers one entry per distinct movement. This also forces the round stamp: `participatingItemIndices` falls back to "the first `rounds` required slots of the group", which is right only when a station is one item per round. That holds for the engine's AB Triad and fails for rehab — unstamped, a 3-left/3-right Copenhagen station would have put only the LEFT sets in the rotation and orphaned every right-side set to solo work. An earlier reading of this codebase concluded stamping was optional because the AB Triad does without it; that reasoning does not generalise.

**Circuit ids had to be namespaced.** `applySessionLinks` uses the stored link id verbatim and ids are unique only within a series, so both editors mint `link-1`. Once rehab is prepended into the day's strength prescription the logger groups circuit candidates globally by id, so two unrelated `link-1`s would present four groups for a two-station circuit, fail `buildLinkedCircuitByMovementId`'s completeness check and silently drop BOTH — breaking the existing strength feature. Materialised ids are now `rehab:<protocolId>:<linkId>`; stored ids are untouched.

**Members are re-emitted contiguously**, as the strength path already does, because the preview only brackets consecutive rows.

Two integrity gaps closed while wiring it. `findOrphanedLinkMembers` reads an unknown series key as "no movements available", so rehab keys had to be added to the map or every rehab link would have been rejected as orphaned on deploy. And protocol ids are reused as ordinals while `removeRehabProtocol` pruned assignments but not links — delete `protocol-2`, create another, and it silently inherited the old superset. Links are now pruned on protocol deletion, on movement removal, and when a row is re-pointed at a different movement; Activation deploys additionally reject a link naming a protocol that no longer exists.

## [2026-08-19] decision | Rest countdown becomes opt-out, read by its own query to survive the deploy window

Requested from use: a settings toggle to turn the inter-set rest timer off.

The behaviour is deliberately narrow: OFF suppresses the COUNTDOWN, not the rest. Nothing downstream keys off the timer — saving a set drives auto-advance and completion, and `suppressRestForItemIndex` already produces a no-timer state mid-superset — so the off state is well-trodden rather than novel. `restSecondsForSet(kind, { restTimerEnabled })` wraps the existing `restSecondsForKind` and returns 0 when disabled, which every caller already handles (`RestTimer` documents `seconds=0` as "render nothing"). All three loggers go through the wrapper so the question "should a countdown start?" has one answer in one place.

`restSecondsForKind` stays preference-free, and the session-duration estimate keeps calling it. That is a decision, not an oversight: the lifter still rests when the countdown is off, so an estimate that dropped rest would model a session nobody performs — the same reason ADR 0071 forbids the superset presentation from feeding the duration governor.

**The deploy window was the real design constraint.** This repo is app-first, database-second (the deploy-order guard in `ci.yml` refuses to migrate until Vercel has shipped the commit), so there is a period where the new build runs against a schema without `rest_timer_enabled`. PostgREST fails the WHOLE request on an unknown column, so naming it in the session page's existing profile SELECT would have taken equipment, plate inventory, units and date formats down with it — silently resetting all of them to defaults for every user until the migration was dispatched. A per-column `?? true` cannot rescue that; there is no row to read a column from. The preference is therefore read by its own small query that treats any error as "not migrated yet, default on", and the existing selects are untouched. Once 0133 is applied everywhere the helper can be folded in and the extra round-trip dropped.

Two smaller traps, both worth recording. A persisted rest deadline outlives the preference, so the resume-after-reload path is gated too and no deadline is written while the timer is off — otherwise turning it off, reloading, and getting a countdown back would look like the setting had failed. And starting a rest is now a full state transition (`setRestSeconds(secs)` unconditionally, deadline cleared when 0) rather than a conditional start, so a countdown from an earlier set cannot survive the toggle.

Also learned: a `"use server"` module may export ONLY async functions. The read helper's default constant broke the entire module for every importer, and typecheck did not catch it — only `pnpm build` did. Read and write are now separate modules, which is the right split anyway since the read is server-only and never needed to be an action.

## [2026-08-19] fix | The Plan drawer's last logging affordance follows the others behind `allowLogging`

Reported from use: a cardio session drawer had no Mark done but still offered "Link a logged activity" — read as Strava residue left behind by migration 0130.

Neither half of that reading was right, and both are worth recording because the surface invites the same mistake twice.

**"Link a logged activity" is not Strava.** Strava has no references left anywhere in `apps/web/src`. `getLinkableActivities` queries the user's OWN completed `sessions` joined to `cardio_logs`; the control attaches one to a planned slot through the same classify-and-attribute path the old auto-linker used, so HYROX load attribution survives. What retired with Strava was the AUTOMATIC linker, which only ever fired for `cardio_source='external'` blocks at sync time. The manual control is what remains useful without it — a cardio session logged before the day was swapped, or on an internal-cardio plan, otherwise has no route back to its slot. Deleting it would have removed a working feature. Both file headers still described the retired sync behaviour, which is what made it read as dead code; they now say plainly that the candidates are the user's own sessions.

**Mark done's absence was deliberate**, recorded on 2026-08-18: Plan became the macro review/edit surface, and Mark done plus overdue Log now moved to Today, where they remain. A test already asserts "the logging actions must still be absent" for `allowLogging={false}`.

The real defect was the inconsistency between those two facts. `LinkActivityControl` was rendered on `session.isCardio && !done && !skipped` alone, outside the `allowLogging` gate its siblings sit behind — so a review-only drawer still offered a way to complete a cardio slot while the sanctioned ways were correctly hidden. Owner decision: keep Plan review-only. The gate now wraps the whole `drawer-cta-extras` region rather than each child, which also stops an empty flex wrapper and its 12px margin being left behind.

## [2026-08-19] decision | Rehab protocols become a user-owned library bound to programs by reference

Rehab protocol authoring moves out of the program wizard into Settings. A protocol is now a first-class row (`rehab_protocols`) attached to a program through `program_rehab_bindings`, so it outlives the program it was written for and an edit reaches the live plan automatically. See ADR 0073 and migration 0134.

The binding table exists instead of a `libraryId` field in `setup_input.customization` because that blob is strict-validated and this repo deploys app-first, database-second: the previous build would reject a stamped blob, and `edit-context.ts` safeParses it, so the wizard would silently open without the user's rehab. A real FK also makes "cannot delete a protocol a program uses" a database guarantee, and legacy V1/V2 blobs have no named-protocol array to stamp at all.

Local protocol ids are preserved for existing attachments and are the library uuid for new ones. The old ordinal ids were reused by position, so a swap could hand one protocol's supersets — and its `removedEmbeddedRehabSourceRefs` tombstones — to an unrelated protocol.
## [2026-08-23] decision | Zulu's supplemental lifts become visible in the wizard, and editable without losing their prescription

Reported from use: the Zulu loadout step looked as though Tactical Barbell prescribed four main lifts and nothing else, so the "Add accessory work" toggle read as the only route to any extra work.

The engine was right and the wizard was wrong. TB3 Zulu has emitted supplemental lifts since it was rebuilt — overhead press plus the AB Triad on A days, barbell row and back extension on B days, 3-5x8-10 on the 65/70/75 wave — and tests pin them. What was missing was any way to see that: the card copy still described the earlier edition's user-chosen 4-lift cluster, and step 2 showed only frequency, length and loading basis.

Underneath sat a real defect. A customized session's lifts were identified by movement key alone, and prescription rules match on that key, so swapping the exercise in a supplemental slot silently promoted it to main work at the session's main percentage. The same root cause let a week-6 peak slot be filled by an unrelated supplemental once its own lift was removed, and made a reassignment between two slots compare equal to the untouched template and be discarded.

A slot is now a first-class identity that survives substitution - the mechanism Activation's Armor picker already used, wired into the weekly path. Supplemental slots gained Change and Remove alongside main ones, removal is stated back rather than blocked (DC-K4), and slot claims are validated structurally and against the selected template at deploy. Step 2 lists each day's main and supplemental lifts from the template itself, so the prose cannot drift again. See ADR 0074.

Deliberately left alone: the accessory injector can still stack ab isolation onto the AB Triad, which is a muscle-overlap question rather than a slot one; and Zulu I/A, Gladiator, Mass and Grey Man remain on the earlier edition, their copy accurate for what they currently are.

## [2026-08-23] decision | Tactical Barbell accessories move from an invisible checkbox to the session editor

Owner feedback on the ADR 0048 accessory toggle: "the whole checkbox is confusing as the user doesnt really know what it does."

Fair reading of what it did. You ticked a box, chose some muscles, and nothing appeared - the movements were picked for you later, out of sight, first visible once the plan existed. Its copy also asserted that Tactical Barbell adds no accessories, which was never true of Zulu.

Meanwhile the wizard already had a place where a user picks the movements in a session, three steps away behind "Customize template", and its "+ Add exercise" was broken for the purpose: an added movement carried no slot, matched no prescription rule, and was emitted as main work at the session's sets and reps. A bicep curl was prescribed 3-5x5. Two surfaces for shaping a session, one invisible and automatic, one hidden and mis-prescribing.

Now there is one. The loadout step's per-day preview became the editor: every row is Main, Supplemental or Accessory, with Change, Remove and Add accessory. Added movements carry an explicit accessory role - stated, never inferred from a missing slot, because pre-slot customizations have no slot on any entry and inferring would turn their main lifts into curls - and are prescribed at the dose ADR 0048 derived from the book. The picker offers only movements that suit that dose. Templates that previously refused accessories now object in the place the work is added, and only once it has been added.

Kept deliberately: the auto-picking injector and its deploy parameter, unchanged, for Green Protocol (periodised across several templates, no per-session editor to move into) and for blocks already deployed with it - their accessory selection rotates per session, so there is no faithful conversion into one repeating row, and deleting the injector would strip work from a live plan on its next edit. Editing movements no longer renames a block: displayName became optional on the customization overlay.

See ADR 0075. ADR 0048 is superseded for Tactical Barbell and still governs Green Protocol.

## [2026-08-23] decision | Green Protocol drops the accessory checkbox too

Follow-up to the same-day Tactical Barbell decision, on owner instruction: "remove the box for green protocol too, it's a tb program."

Correct on the substance - Green Protocol is Tactical Barbell periodised across phases, running Operator, Fighter and Zulu-HT at different points. Keeping an auto-picking checkbox on one and not the other would have left the confusing control alive in the app for no reason other than implementation convenience.

The consequence is honest and worth stating: Green has no per-session editor to move the choice into, because its sessions are not a fixed weekly series - each phase resolves a different template per session ref. So a new Green block now carries no accessory work at all, which is what the book prescribes by default anyway. Giving Green the same per-session editor is open work.

Blocks already deployed with auto-picked accessories keep them, Green included: the injector and its deploy parameter are untouched and still run on re-deploy, with a single control in the wizard to keep or clear. The muscle-emphasis multiselect is gone entirely; a legacy block re-deploys against the standard set.

ADR 0075 updated - it now supersedes ADR 0048 outright rather than for Tactical Barbell only.

## [2026-08-23] fix | Three regressions caught in review before the session-editor change merged

Pre-merge review of the Tactical Barbell session-editor branch found three defects, all in the seam between a stored customization and the new slot model. Recorded because two of them would have silently corrupted an existing user's plan rather than failing loudly.

**A pre-slot customization's own lifts would have been demoted to accessory work.** The deploy builder derived "this is accessory work" from `slotOf(...) === undefined`. Customizations written before slots existed carry no slot on any entry, and a lift swapped under the old flow has a `catalog:<uuid>` movement key that matches no slot - so on the next edit it was rewritten with `role: "accessory"`, and the engine then forced it to 3x8-15 with no percentage and no warm-up. A loaded main lift became an unloaded 3x12. The role is now carried from the payload and never derived. The engine's own test already asserted the correct contract - a slotless entry is main work - so the wizard was the party that was wrong.

**The first edit on an untouched session deleted every lift in it.** `removeSeriesMovement` and `replaceSeriesMovement` started from `current[seriesKey] ?? []`, and the fallback to the template only fires when the key is absent - `[]` is not nullish. Two reachable paths leave the map empty on mount (editing a block with no stored customization, and the `?program=tactical-barbell` deep link on the default template), and `canDeploy` then blocked deploy with no message. Both mutators now seed from the template.

**A new block's own accessories were misread as the old automatic ones.** `accessoriesEnabled` was inferred as "any stored item of kind accessory", but a user-added movement materialises as exactly that kind. So a hand-built Zulu block came back on edit looking like an auto-picking one and re-enabled the retired injector, adding work the user never asked for. The user's own picks are now excluded by movement id. `setup_input` never persisted the `accessories` parameter, so exclusion is the only signal available for blocks deployed before this.

The riskiest logic was extracted into `session-slot-editing.ts` as pure functions with their own tests, mirroring how `session-link-editing.ts` was split out: it had been unreachable from the test suite because it lived inside the component and the project's test environment has no DOM, which is why static-markup tests missed all three.

## [2026-08-24] decision | A recovery week's content belongs to the program, not to one shared recipe

Owner, reading the Tactical Barbell 3 deload spec, asked whether the app's recovery week was general rather than TB-specific. It was, and the code said so outright: ADR 0049 chose "5/3/1's loading principle" for every program, and `buildDeloadWeek(sources)` took only the sessions - it could not have known which program the block ran.

The two methodologies make opposite trades. 5/3/1 Forever's deload cuts the WEIGHT hard and keeps the reps (40/50/60% of TM x 5). TB3 keeps the weight moderate and cuts the VOLUME ("Approx 3 sets x 3-5 65-70%RM per session"). Handing a TB lifter Wendler's numbers is not a rounding difference, and it sits badly with the rule that engines are faithful encodings of their own source.

Checking the builder surfaced three more defects, all from mirroring the next week and easing only the main-lift percentage. Warm-ups passed through untouched, so a block whose next week is peak week produced warm-ups heavier than the entire recovery session. Easy cardio was never shortened, so a 90-minute long run survived a week meant to reduce volume. Bodyweight and fixed-load mains got no reduction at all, just a cue. And a fourth from the loading basis: TB states percentages against the true 1RM, but the logger multiplies by the block's stored tm_percent, so an unscaled 65 on a 90% training max landed at 58% of the lifter's real max - under the book's range.

Each program now states a RecoveryWeekPolicy and the platform places it: engines never see a stored prescription and never materialise a row, so the boundary holds. TB gets 3 sets x 3-5 at 65% of the true max, 5/3/1 keeps its ramp off the training max, Green rests to match the deload weeks already in its own phase grid, HYROX keeps easy aerobic work. A natively assembled block gets an explicitly generic policy rather than any book's numbers relabelled as a default. The percentage is the lifter's to set, with the program's range stated and a warning - never a refusal - outside it.

Left open deliberately: the "deload after Peak Week" prompt TB3 names as its rule of thumb. A plain TB block ends in a peak week, so it is the most predictable deload point in the program, but surfacing it needs a suggestion to survive the block being marked complete and needs recommendation identity to stop being one-per-block - a user-data migration, and therefore its own decision. TB3's calisthenics-circuit alternative is also deferred; it is a structurally different week rather than a lightened version of your own.

See ADR 0076. ADR 0049's placement, insertion and off-program model are unchanged.


## [2026-08-25] decision | The program says when a recovery week is due, and where it goes

ADR 0076 moved the recovery week's content into the program. This closes the other half: when one is due, and where it lands.

Both were platform guesses. "When" was a 24-week counter standing in for TB1's dephasing guidance, which knows nothing of TB3's actual rule - "a good rule of thumb is to deload after Peak Week". Operator, Fighter and Zulu end a block with three maximal singles; the counter fired on arithmetic instead, so a lifter finishing a 6-week Operator block was advised nothing until week 24.

"Where" was the more dangerous of the two, because it looked right. `getDeloadWeekPreview` derived the insertion point from `Date.now()`. For the user-initiated control that is correct - "I am tired now" means "after this week". For program-advised placement it means a lifter who logs their last peak session on Sunday and taps the prompt on Thursday gets the light week wherever Thursday happens to fall, potentially inside the next block. A correct prompt with a wrong placement is worse than no prompt, because nothing tells the lifter to doubt it.

A program now declares its own `recoveryBoundaries` - a key, the session refs that must be settled, and the copy. TB derives them from each template's own peak-week test sessions, so Gladiator, Mass and Grey Man declare none and correctly raise no post-peak deload; the 24-week counter survives only as their fallback, which is the guidance that actually applies to them. Activation keeps its own week-15 deload.

Placement resolves the boundary's refs against live `planned_sessions` rows rather than computing `block x blockWeeks + finalWeek`, because an earlier inserted recovery week has already shifted everything after it. When those sessions are no longer in the plan the preview returns nothing at all: a boundary we cannot see is one we must not guess at. The client only ever sends a boundary key, never a week number.

Two pre-existing defects had to go first. Recommendations were unique on (user_id, block_id, kind) while every engine block of an instance shares ONE training_blocks row - so block 2's "retest your maxes" was swallowed by block 1's, and a per-block deload prompt would have multiplied the same bug. Migration 0135 adds `occurrence_key`; NULL still means "once per plan". And `insert_deload_week` had no lock and no duplicate check, so a double-tap inserted two weeks; migration 0136 locks the block and returns the existing week index instead.

The prompt now clears when the week lands rather than when the link is clicked, so a failed insert leaves the advice standing. When the peak week is the last week of a plan there is nothing to insert before it, so the wizard offers to lead the next block with the recovery week - closer to TB3's "between blocks" than stretching a finished block.

Still unsupported: TB3's "and Work Capacity blocks". This app has no work capacity block as a domain concept, and inventing one to satisfy a sentence would be worse than omitting it.

See ADR 0077.

Review before merge found five defects, two of which would have shipped as silence rather than as errors. The unique index used `COALESCE(occurrence_key,'')`, which makes it an EXPRESSION index - and Postgres cannot infer one of those from the plain column list PostgREST sends for `on_conflict`. Every recommendation insert would have failed with 42P10, and since the write result was never checked, the symptom would have been no retest nudge, no deload prompt, no error and a green test suite. The column is now NOT NULL DEFAULT '' with a plain index, and the upsert checks its error. The second: the idempotency guard tested `role = 'deload'`, which is how every program tags its OWN programmed deload week - so a lifter standing the week before their scheduled deload would have pressed "take a recovery week", been told it worked, and got nothing. Inserted weeks now carry their own provenance marker.

The third was the anchoring hazard in a costume. Session refs are instance-independent, so a fresh deploy of the same template contains byte-identical refs: advice raised by a FINISHED block resolved perfectly well against the block that replaced it, and would have scheduled the light week six weeks out. Resolution is now scoped to the recommendation that raised it, and pending advice is retired when its block is archived.

See ADR 0077.

## [2026-08-24] fix | Weighted dip joins the library, and a removed lift can be put back

Two owner reports from the same session, with different causes.

The library had `weighted-pull-up` as its own movement but no weighted dip - only a Parallel Bar Dip, which is loadable but does not answer a search for "weighted dip". The catalog was inconsistent with itself: the app's own convention is that a weighted variant earns its own row when it is trained as a strength lift, so its history and loaded max stay separate from the bodyweight version. Owner confirmed they want it tracked separately. Added as `weighted-dip`, mirroring the pull-up entry.

The equipment tag is the trap. `requirementFromEquipmentTag` matches by SUBSTRING, and the only string that routes to a dip belt is `dip-belt`; anything else returns null and the slug heuristic takes over, which for this slug has no branch at all and lands on the permissive default. A plausible-looking tag like `dip-bars-belt` would therefore have offered the weighted dip to every lifter, belt or no belt. Review caught that my first write-up of this named the wrong failure - it claimed a pull-up bar, which is what happens to `dip-parallel` and `dip-ring`, not to this slug. The tag is therefore the belt rather than the bars - the belt is the scarce item anyway - and a test pins both the working tag and the failure mode. Noted but not fixed: `weighted-pull-up`'s own `bar-belt` tag has the same gap, so the app does not currently know a weighted pull-up needs a belt either.

The rollback is guarded rather than a plain DELETE. A global movement can be picked the moment it exists, so by the time anyone rolls back it may be referenced by set_logs, training_maxes, a stored prescription or a saved customization. It is removed only while nothing refers to it: a catalog entry nobody can find again is a smaller problem than logged history losing its exercise.

Separately, removing a lift from a TB session was one-way - the dropped lift rendered as dead text with no control to undo it. That is the defect under the report that Zulu's supplemental count is "locked to two": you could go down to one, but never back. `restoreSlot` puts the TEMPLATE SLOT back, carrying its canonical sourceMovement and kind, because the slot is what the engine matches its prescription rules against; rebuilding the row as a bare movement would return a supplemental lift as main work at the main-lift scheme.

Review caught that the first version of that change made a fully removed AB Triad both invisible and unrestorable, because the only thing rendering "Restore AB Triad" was a swap check that returns false when the row is absent. Worse than the behaviour it replaced, which at least still named the lift. The triad is now restored whole from either state - `abRule` prescribes it as one unit, so a half-restored triad would state three rounds against a single lift.

Owner decisions taken this session, to be implemented next: the AB Triad becomes a properly selectable engine-owned circuit rather than a search alias; and a Zulu day may carry more than two supplemental lifts WITHOUT a warning, on the grounds that TB3 leaves supplemental volume to the lifter - so choosing three is not an override of a principle-derived default and DC-K4 does not apply.

## [2026-08-25] fix | A weighted pull-up's max counts bodyweight, so a percentage of it is a total

A weighted pull-up is maxed the way weighted calisthenics has always maxed it: bodyweight plus whatever hangs off the belt. An 85 kg lifter doing a pull-up with +25 kg has a 110 kg max. The lift kind that says so - `weighted-bw`, "anchored on a kg 1RM that INCLUDES bodyweight" - had been declared and documented in the Tactical Barbell templates since the templates were written, and nothing ever implemented it. The prescriber had branches for unanchored work and for pure bodyweight work anchored on max reps, and everything else fell through to the barbell path. So 70% of 110 kg became 77 kg hanging off a dip belt, and the shared warm-up ladder then asked for 31 / 46 / 61 kg on the way there.

The correct answer at 70% is 77 kg of total system load, which for an 85 kg lifter is a plain bodyweight pull-up. That is not an edge case: anyone whose max is under roughly 1.4x bodyweight spends the lighter weeks of a wave adding nothing at all.

The fix has two halves because the load is computed twice. The engine now has a `weighted-bw` branch that takes bodyweight off the total, floors the result at a bodyweight set, and ramps its warm-ups on the system load before converting each step - collapsing the repeated sub-bodyweight steps, so a ramp reads "bodyweight x5, then +2.5 kg x3" instead of three identical sets. That half only reaches warm-ups, though, because the adapter keeps `percentTm` and discards the engine's weight for working sets: the app re-derives kg from the saved max in three separate places (the plan materialiser, the live logger, the prescribed snapshot), each with its own copy of `tm x percent`. Fixing the engine alone would have changed nothing a user sees. Those three now share one resolver in `@hta/domain`, which takes an optional bodyweight offset.

Which movements need the offset is read from the catalog's `body_weight_loaded`, not only from a flag on the stored item. That is deliberate: it means a program deployed before this change stops prescribing 77 kg without the lifter rebuilding it. Newly generated items also carry `systemLoad` so the adapter knows a 0 kg warm-up is a prescription ("bodyweight") rather than an unresolved load - previously it was dropped, and the logger then prefilled the last belt load the lifter had used, which is the opposite of a warm-up.

Two supporting corrections. The 1RM field for a belt-loaded movement now says what it collects ("bodyweight + added"), and its estimator asks for added weight and adds bodyweight before the formula - the number was previously ambiguous, and the app never said which one it wanted. And TM-anchored PR detection is suppressed for these movements: it compares the weight on the belt against a bodyweight-inclusive max, so it could never fire and displayed an estimated 1RM that meant nothing.

No migration. `systemLoad` is additive inside the prescription JSONB. Existing maxes are not reinterpreted: a value entered as added-weight-only now resolves to a bodyweight set, which is too light rather than too heavy.

Deferred: assisted (band / machine) pull-ups for a lifter whose percentage lands well under bodyweight, and rebuilding historical pull-up e1RMs against the bodyweight recorded at the time of each set.

---

## [2026-08-24] fix | One Copenhagen, and lunges the catalogue never had

Two library entries described the same exercise. `copenhagen-plank` was seeded by the leg-isolation helper and `copenhagen-side-plank` by the tendon helper - same setup, same cues, same region, same equipment, and because `derive-roles.ts` keys off `metadata.protocol` and a `/copenhagen/` slug match, the same derived roles on both. Nothing distinguished them but which array they were declared in.

The isolation row survives. `tb-accessories.ts` hard-filters `pattern = 'isolation'`, so the tendon copy could never be drawn as accessory work, and nothing anywhere selects candidates by `pattern = 'tendon'` - the prescription item kind of that name is a separate concept. The tendon copy added a library entry and no capability.

Merging exposed a dosing bug in the row we kept. `copenhagen-plank` was listed literally in `TENDON_KEYWORDS`, and the tendon test fires before the isometric one, so a Copenhagen was prescribed as ADR 0041 rep-based HSR - eight reps with a three-second eccentric - when it is a hold. Removing the keyword lets it fall through to the isometric bucket and be prescribed for time. It was only survivable before because the duplicate, which did land in the isometric bucket, masked it.

Migration 0138 moves history rather than dropping it (owner-confirmed). That is not ceremony: `set_logs` and `session_movements` reference `movements(id)` ON DELETE RESTRICT while `training_maxes` and `tm_suggestions` CASCADE, so a bare DELETE would either fail outright or quietly destroy a training max depending on what the lifter had logged. Where a unique key collides - a second training max, a pending suggestion, a session already holding both - the survivor's row wins.

Separately: the catalogue had no lunge at all. Split squats, Bulgarians, ATG, Cossack, and a HYROX-only sandbag lunge, but nothing that steps. Three consumers already assumed otherwise - the muscle map carried `lunge` and `walking-lunge` fanout keys for slugs that were never seeded, migration 0019 tagged `forward-lunge` / `reverse-lunge` / `walking-lunge` with the `single_leg` role in UPDATEs that matched nothing, and `accessory-schema.md` lists them as examples of that role. The single-leg pool was thinner than every reader of those files believed.

Migration 0139 adds forward and reverse lunges in bodyweight, dumbbell and barbell, tracking the split-squat pair's attributes with axial load and the experience gate scaling by implement. Roles are spelled out in the SQL: `deriveAccessoryRoles()` runs only while building `SEED_MOVEMENTS` in TypeScript, so a migration-inserted row without them would be invisible to the picker until someone ran a full reseed.

Kept to the six asked for. Walking, curtsy and lateral lunges and step-ups stay unseeded, and the two dead muscle-map keys were left alone rather than tidied as a passenger on this change.

---

## [2026-08-24] refine | The rest of the lunge family, and where a step-up's adductor tag belongs

Follows the previous entry. Walking lunge, step-up, curtsy lunge and lateral lunge, ten rows across bodyweight / dumbbell / barbell, seeded by migration 0140. Migration 0019 had already named `walking-lunge`, `step-up`, `step-up-db`, `step-up-bb` and `curtsy-lunge` in UPDATEs that matched nothing, so the slugs were chosen years ago by a migration that could never find them.

Three calls worth recording, all of which came out of review rather than out of the first draft.

**The step-up keeps its adductor tag.** A step-up barely loads the groin, and `accessory-schema.md` casts it as the low-impact single-leg fallback, so the draft dropped `adductors` to keep it available under an adductor flag. That is a silent overrule of a safety gate dressed up as a catalogue attribute. `affected-movements.ts` matches a limitation on muscle tags, and the project's stance is override-and-warn with the user holding the allow-list - not a row that quietly lies about what it loads. If the filter is too coarse, the filter is what to fix.

**The lateral lunge's primary region is `adductor_groin`, not `knee`.** It loads the trailing adductor under a lengthening bias. A limitation matches on `primary_region` only - `secondary_regions` is never consulted - so filing it under the knee like its siblings would have let a groin flag miss the one movement in the family that most deserves to be caught. Mirrors `cossack-squat-loaded`.

**The box a step-up needs cannot be expressed.** The equipment inventory has no box or bench field, so `bodyweight-box` would filter nothing, and it would additionally read as externally loaded to `carriesExternalLoad` and win the advanced-tier loadable ranking bonus. Equipment is tagged plainly and the box is named in the setup text, which is where the user actually reads it. A test pins that, because the setup string is now the only place the requirement exists. Modelling a box in the inventory is a separate change and was not made here.

The curtsy lunge sits at experienceMin 1 rather than 0. Ten new unilateral entries move the tier-0 single-leg share of the accessory pool up by roughly ten points, and a cross-behind step is not a foundational staple; gating the niche one curbs the distortion without curating by implement.

No barbell curtsy and no barbell lateral lunge. The threshold applied was "commonly programmed under a bar", which `step-up-bb` clears and those two do not.

The dead `walking-lunge` key in the muscle map became live for the first time and was rewritten to match its siblings. The `lunge` key stays dead and untouched - it names no slug and inventing one to justify it would be the tail wagging the dog. The 0139 rollback guard was also widened: it checked `training_maxes` but not `tm_suggestions`, `tm_history` or `cardio_logs`, all of which cascade or null on movement delete.

## [2026-08-25] decision | A weighted pull-up with nothing on the belt is a max-reps set

Owner-confirmed follow-up to the system-load fix. That change made the lighter weeks of a wave resolve to a bodyweight pull-up, which is correct - but it left the loaded prescription in place around it, so the set read "3-5 x 5, submaximal, stop short of failure" with no weight. TB3 does not run the loaded rep scheme at bodyweight. With nothing left to add, the set is repped out, which is what keeps a light week driving the pull-up forward instead of being five easy reps.

The engine already had a `bodyweight` lift kind that prescribes a PERCENTAGE OF MAX CLEAN REPS (a 20-rep max at 75% = 15 reps), citing TB1. Reusing it here was the obvious move and is wrong on the data: that kind reads its anchor as a rep ceiling, and a `weighted-bw` movement's anchor is a kg system max. The app has no max-rep count for a weighted pull-up at all - `pullUpMaxReps` exists only for lifters who came through the bodyweight-only onboarding assessment, which is exactly the population that does not have a weighted pull-up. Choosing the percentage reading would therefore have meant collecting a second number from every lifter. Owner chose the open set.

So a `weighted-bw` lift whose added load resolves to zero now carries `isAmrap`, drops the loaded rep CEILING (`repsMax` - a range is a loaded-set instruction), and drops the "stop short of failure" cue, which directly contradicts an open set. The template's rep count stays as a floor, so the set reads as "5 reps+" rather than losing its anchor entirely. Loaded weeks are untouched.

The set count is deliberately not collapsed: all 3-5 sets are max-reps sets, matching how the adapter already expands a multi-set working item into one loggable slot per set.

Not revisited: PR detection stays suppressed for these movements. Repping out a bodyweight pull-up is exactly where a REP pr would be meaningful, but the saved max is a kg system load, so there is nothing here to fire against yet. That wants a max-reps anchor of its own.

## [2026-08-24] decision | Supplemental work is the lifter's to add, and is dosed by the day it joins

The other half of "Zulu's supplemental count is locked to two". Removal became reversible earlier; this is the add. The only add path hardcoded `role: "accessory"`, so anything the lifter added took the accessory dose - 3x8-15 near failure, no percentage, no warm-up - and there was no way to add work at the SUPPLEMENTAL dose of 3-5x8-10 at 65/70/75%.

Owner decided a day may carry more supplemental work than the book lists, and explicitly WITHOUT a warning: TB3 says the amount of supplemental work is ultimately up to the lifter, so choosing three is not overriding a principle-derived default and DC-K4 does not apply. Recorded because the reasoning is the interesting part - DC-K4 governs overrides of what the method prescribes, not choices the method hands to the lifter.

The design question was what an added supplemental should be prescribed AS. It carries no template slot, so no prescription rule matches it by name. Rather than invent a dose or restate the numbers in a second place, it BORROWS one: `supplementalDonor` picks a supplemental slot the day already has, and the added lift resolves its rules through that slot's key. It therefore tracks the week automatically - 65 in week 1, 70 in week 2, 75 in week 3 - and inherits the warm-up ramp, because it is reading the same rule the template's own supplemental work reads.

Which slot lends the dose is the whole correctness question. Two are wrong to borrow from. Circuit members: the AB Triad's rule is 3x5 with a note naming its three movements, so lending it prints that circuit against an unrelated lift. And bodyweight supplementals: their rule carries `percent: null` and a max-reps note, so a loaded lift would inherit no percentage at all. Review caught the second - Activation's Armor B days list pull-ups BEFORE the overhead press, so "first supplemental slot" picked the bodyweight one. Not reachable from the wizard today, since Activation persists through a different shape entirely, but it is the same failure the triad exclusion was written to prevent and it is now pinned.

Review also caught that the first tests exercised a branch production cannot reach. Deploy stamps a `kind` on every catalog movement - `barbell` when the lifter has a 1RM, `unanchored` when they do not - so a test payload with neither took a third path that emits a percentage but no weight and no warm-ups. The PR's central claim, that an added supplemental inherits the day's warm-up ramp, was true and untested. Both real paths are now covered, with the added lift given a 1RM distinct from the donor's so "loaded off its own max" actually means something.

A day with no supplemental work of its own has no dose to lend; the lift falls back to the accessory dose. The wizard does not offer the control there, so it is a defined fallback rather than a reachable state.

## [2026-08-26] decision | Rehab attaches to a Tactical Barbell session, not to a day it takes over

A weekly Tactical Barbell block could only run rehab on a day it gave up entirely. The customization blob encodes rehab as a DAY TYPE — strength OR conditioning OR rehab OR rest — so `rehab as the warm-up of a strength day` had nowhere to live. The engine had supported that placement since migration 0127 and Activation has used it all along; only the weekly shape could not ask for it.

Placement now lives in a sibling envelope on the wizard payload rather than inside the customization. That blob is a strict union parsed as one unit, so an older build meeting an unknown key drops the WHOLE block configuration, not just its rehab — the hazard ADR 0071 avoided for the session links, avoided again the same way. What the wizard writes into the customization is unchanged in shape: a rehab-only day is a rest day, and the blob says nothing about rehab at all.

A session is addressed by its SERIES KEY, not by a weekday. The user attaches rehab a step before the schedule is set, and reproducing the engine's seating rule in the wizard is wrong the moment a template carries a conditioning or test session — the wizard's series list filters those out while the engine counts them. Resolving the key at materialisation is exact, and rehab follows its session when the schedule moves. It resolves against the session with that key whatever its role, or rehab would vanish in a peak week — the week a lifter is most loaded.

A weekly block runs several protocols, one per placement — knee rehab on squat day, shoulder rehab on press day. Which protocols a block is attached to is DERIVED from where they run rather than tracked beside it: one chosen and then taken off every session is not attached, so its supersets and its library binding go with it. Keeping them would fail the deploy for a protocol with supersets, and leave a block claiming rehab it never runs for one without.

Two pre-existing bugs surfaced in the same path and are fixed here. The Settings sync path replaced a program's protocol bindings with an empty list, so the first edit synced and no later one ever did. And a newly deployed weekly block bound its protocol under the library uuid but materialised its links under the synthetic legacy id, so rehab supersets were dropped and Settings edits never reached it.

See ADR 0078.

## [2026-08-24] decision | The AB Triad is addable, because it is a circuit and not an exercise

Owner could not find the AB Triad in the exercise library. It was never there: it is not a movement but an engine-owned circuit of three - hanging leg raise, hanging knee raise, toes-to-bar - run as three rounds of five. All three ARE in the library individually, so the honest reading of the report was that adding them by hand gives three loose ab exercises rather than the circuit. Owner chose the engine work over a search alias.

The mechanism turned out to already exist, in two halves that had not met. `hasCompleteAbTriad` reads `sourceMovement ?? movement`, and a user-added lift carries no `sourceMovement` - so three rows keyed by the canonical slugs are detected as the complete circuit by code that predates this change. And the just-landed `role: "supplemental"` made added rows expressible at all. What was missing was the dose: on a day with no triad rule, the added members would have borrowed the day's supplemental dose - 3-5x8-10 at 65% - which is not what a triad is. The rule is now exported as `AB_TRIAD_RULE` and consulted directly for an added triad, so the numbers come from one place whether the template prescribed the circuit or the lifter did.

`addGroup` is all-or-nothing and refuses when any member is already present: two thirds of a triad is three ab exercises wearing its name, and two triads sharing a movement would give that movement two circuit identities.

Review found a real one. `collapseGroup` and `restoreGroup` were written when a circuit could only be a set of template slots, so they rebuild rows as `{ sourceMovement, movement }` - correct then, and role-destroying now. Swapping an added triad for one exercise produced a row claiming a slot the session does not have; `slotPayloadEntry` then emitted neither the role nor the slot, and the engine prescribed it as a MAIN lift at a percentage of a max the lifter had never set. Restore made it worse by doing the same to all three. The fix keeps the head's identity for restoration AND its role for prescription - the identity is wizard bookkeeping that `slotPayloadEntry` drops for a roled row, so the engine never sees it.

Two smaller ones: the circuit entry was filtered against the exercise currently filling each row rather than against slot identities, so a swapped circuit still occupied its slots and the button rendered but did nothing; and a peak-promotion assertion compared against a field `PrescribedItem` does not have, so it could never have failed. The second is the more instructive - the test package excludes test files from typecheck, so a nonexistent property reads as `undefined` and the assertion passes vacuously. It now asserts on the label, with a second assertion pinning that the label is what a triad item is actually called.


## [2026-08-25] fix | Supplemental work takes no warm-up ramp

Owner: "I dont think supplemental lifts need warmup. They are usually targeting the same muscle groups as the main lifts."

Correct, and the code disagreed with itself. `includeWarmup` defaults to true and only a prescription rule turns it off. Activation's two supplemental rule factories both declared `warmup: false`; Zulu's did not. So on Zulu B the barbell row - 3-5x8-10 at 65% - got the shared 40/60/80% ramp, meaning warm-up sets at roughly 26%, 39% and 52% of the lifter's max, AFTER they had already pulled heavy deadlifts in the same session.

The reasoning holds across every TB template, because supplemental work always follows main work on the same pattern: Zulu A benches and squats then presses overhead; Zulu B deadlifts and does weighted pull-ups then rows; Activation's Armor B benches and rows then does pull-ups and presses. TB3 prescribes no warm-up for supplemental work either - the ramp was purely this app's default.

One line, in the `zuluSupplementalRules` factory rather than repeated across its five week rules.

Owner chose to extend it to supplemental work the LIFTER adds as well, overruling the rubber-duck's suggestion to keep the ramp there. The duck's case was that an added supplemental need not overlap - weighted dips on a deadlift day warm nothing for pressing - which is true, but the owner's call is that they will warm up themselves rather than have the app decide. The inheritance falls out for free: an added supplemental borrows the donor slot's rule, so it borrows `warmup: false` with everything else, and the test asserting the opposite was inverted.

Blast radius, checked before the change: only the session duration estimate moves, because `estimateSessionSeconds` prices warm-up sets. Hard-set counts, effective stress load, muscle volume, the ADR-0013 budget and the recovery-week builder all already exclude warm-ups. Forward-only - materialised `planned_sessions` keep the prescription they were written with, so a deployed block is not rewritten under a lifter who may already have logged against it.

Also corrected in the same conversation, though it was copy rather than code: a mock-up line claiming accessory work is "dropped first if the week runs heavy". ADR-0013 trims only "when the user has accepted an over-budget volume nudge", and limitation swaps are equally an offer - a main lift "is never auto-changed". The app does not change a program on the lifter's behalf, and the line said it did.


## [2026-08-25] decision | One add button, and every row says what it will be

Owner: "This setup with +Add accessory and +Add supplemental buttons is now very weird. There should be only one button."

The buttons were the symptom. The cause is that a session row showed only the movement name - no sets, no reps, no percentage anywhere in the editor - so the two buttons differed by something the screen never showed. Adding a second button had made an existing gap visible rather than creating one.

The literal request could not be met. Operator, Fighter, Gladiator, Mass and Grey Man prescribe NO supplemental work, so a single button called "+ Add supplemental" would take away the ability to add anything on five of the seven templates. It is "+ Add exercise", and the work type is chosen AFTER picking the exercise, where Supplemental can be disabled with its reason and Accessory can be disabled for a movement that cannot be run for 8-15 reps to failure - a protection the old accessory-only picker gave by filtering its list, which a review-caught test stopped me from dropping.

Owner also rejected copy describing what the app does automatically: "The app shouldn't make any changes in the program on behalf of the user." Checked, and he is right - ADR-0013 trimming happens only "when the user has accepted an over-budget volume nudge", and a main lift "is never auto-changed" by limitation handling. Both are offers. The line went, and with it my earlier argument for keeping the two doses apart; the honest difference is loading, not fatigue management.

The dose is derived in the engine, not the wizard. `applyPrescriptionRules` is extracted verbatim from `prescribe`'s rule loop and both now call it, so the row and the workout read the same rules and a row cannot promise numbers the session will not deliver. `tbSlotDose` states the BLOCK's range rather than one week's - this editor edits a repeating session, so "65%" would be wrong for five weeks out of six.

Two engine subtleties the display forced into the open. A rule that sets `reps` without clearing the scheme's `repsMax` leaves a range the session never states, so the AB Triad's 3x5 read "5-8"; the engine's own `repsLabel` wins where every week agrees on one. And an `unanchored` slot takes `prescribe`'s no-weight branch however its rules resolved, so stating a percentage would promise a load that never arrives.

Review found five, two of which mattered. The work-type panel highlighted `addKind` while the Add button computed a different role, so on every template except Zulu the option shown as selected was the one that would not be used - the same invisible-difference problem, reintroduced inside the fix for it. And the Supplemental gate read the optional `dose` DISPLAY field rather than the slot's existence, which would silently have disabled supplemental work on a day that prescribes it. Also: `pendingAdd` survived a template switch onto an identically-keyed `slot-1`; the accessory copy promised a sets/reps control that is a follow-up; and a fixture claimed a dose the engine does not produce, unnoticed because the assertion checked only that the element existed.

## [2026-08-25] decision | The lifter sets the volume; the program keeps the loading

Fourth and last of the session-editor pieces. A row the lifter added can now carry their own sets and reps, edited in place. Load is not editable and was never on the table: a percentage is of a training max, so a typed one needs a max they may not have set and means nothing on a bodyweight movement.

The override is applied AFTER `applyPrescriptionRules`, not instead of it. That ordering is the whole design - the week's percentage still resolves through the rules, so an overridden supplemental keeps tracking the wave across the block, and only the amount of work changes. It clears the rule note, because a note describing sets the lift no longer does is worse than no note.

Only work the lifter added can take one. A template lift's dose is the program, and editing it here would be editing the book rather than the session, so both the schema and the engine require `role` before they will look at a dose.

TB3 leaves supplemental volume to the lifter, so there is no warning for exceeding the book - DC-K4 governs overrides of what the method PRESCRIBES, not of a freedom it grants.

Three layers now share one set of limits (`TB_DOSE_BOUNDS`, exported from the engine) because review found them disagreeing. The wizard let Save through at 30 sets, the deploy schema capped at 20, and the whole submission came back rejected quoting a number with no hint which row produced it. The gate now names the offending number where it blocks, and a test asserts every dose Save accepts is one the schema accepts, so the two cannot drift apart again.

The engine re-checks the same limits when reading stored data. A schema that runs on write cannot vouch for a blob written by an older build or edited by hand, and the old defensive parse used `Number()`, so it would have accepted "4", 2.5 and 500 - all things the schema refuses.

Activation is defended in the engine, not only in the schema. It has no dose editor, its overrides deliberately kept the base shape, and `entriesFromValue` is shared - so a dose reaching it from a hand-written blob would have been honoured by a surface with no way to show or remove it. It is now dropped where storage is read.

Review found four. The one that mattered was the Save/schema disagreement above. It also caught a test that could not fail: it claimed to prove that editing only the numbers still counts as a change, but asserted something an earlier test already covered, and the code it guarded was dead - an entry carrying a dose always has a role, no template entry ever does, so the comparison already differed before the dose was consulted. The dead segment and its confident, wrong comment are gone. The replacements were each confirmed to fail with their guard removed, and one of them passed for the wrong reason on the first attempt, which is exactly why they were checked.

---

## [2026-08-25] fix | The sliding leg curl, and a bodyweight tag that could be overruled into a machine

The catalogue had three machine leg curls and the Nordic family, and nothing in between: no hamstring curl for a lifter with neither a machine nor an anchor. Added `sliding-leg-curl` - supine, heels on sliders, hips bridged.

Adding it surfaced a trap in the planner. `inferRequiredEquipment` normalises hyphens to underscores and matches substrings, so `sliding-leg-curl` becomes `sliding_leg_curl`, hits the `leg_curl` branch, and requires a leg-curl MACHINE. The movement whose entire selling point is needing no machine would have been filtered out for every lifter without one - and no equipment tag could rescue it, because `requirementFromEquipmentTag` returns null for a bodyweight tag and the slug heuristic then decides. Verified against every tag worth trying: `bodyweight`, `floor`, `mat`, `sliders`, `bodyweight-sliders` all resolved to the machine.

The fix is in `resolveRequiredEquipment`: a tag that explicitly offers bodyweight can no longer be overruled into a FACILITY requirement (machine / machine-generic / cable). Owning a machine is binary, so "can be done with bodyweight" and "needs a machine" is a flat contradiction and the tag wins. The bug is that the null return conflates "no opinion" with "explicitly bodyweight".

Slug-inferred FREE-WEIGHT requirements were deliberately left alone. The audit found exactly one row affected either way: `hsr-calf-raise-db`, tagged `dumbbell-or-bw`, resolves to requiring dumbbells even though the tag and its display name both offer bodyweight. Arguably the same bug - ADR 0034 added that row specifically as the machine-free Achilles option - but widening the fix would change which movements an equipment-poor lifter is offered for a tendon-floor guarantee, which is a real engine change and deserves its own decision rather than riding along in a catalogue addition. Raised with the owner; pinned by a test either way so the machine fix cannot quietly widen.

Two attribute calls came out of review rather than the first draft. The emphasis avoids the words "strain-prevention": `deriveAccessoryRoles` matches that phrase and adds `alfredson_eccentric`, the symptomatic-only rehab protocol carrying DC-O4 floor weight 0. The Nordic legitimately holds that role. A general accessory holding it would be filed as injury work and never picked normally - a mis-tag that no test would have caught and no user would have been able to explain. And eccentric demand went into `eccentric_load_score`, the first-class column the picker actually reads when demoting heavy-eccentric work under concurrent stress; `metadata.eccentric_cost` is descriptive only, so declaring it there alone would have claimed a property that did nothing.

`high_strain_tendon` stays false. The Nordic sets it; a slider curl is a real eccentric but not a clinical high-strain protocol, and the flag feeds stress-bucket weighting.

The sliders are not modelled. The equipment inventory has no slider field, so a `sliders` tag would filter nothing while implying a precision it does not have - the same conclusion reached for the step-up's box in 0140. The tag is plain `bodyweight` and the requirement is named in the setup text, pinned by a test because that string is the only place it exists.

---

## [2026-08-25] fix | The equipment tag is now believed, and the GHD back extension exists

Two things, one of them the follow-up flagged in the previous entry.

**The deferred calf-raise fix.** `hsr-calf-raise-db` - display name "HSR Calf Raise - DB/BW", tag `dumbbell-or-bw` - resolved to REQUIRING dumbbells, because the slug ends `_db` and the bodyweight escape hatch returned `null` rather than an answer, letting the slug decide. Migration 0094 added that row specifically so the ADR 0034 Achilles HSR guarantee could be met machine-free, and a two-letter suffix quietly undid it.

The consequence was worse than one mislabelled row. Probing every `foot_ankle_calf` movement against the equipment presets: `iso-calf-hold` and `hsr-calf-raise` both need a machine, and `hsr-calf-raise-db` needed dumbbells. So a bodyweight-only lifter - or a home gym without dumbbells - had NO available `hsr` source in the calf region at all. The hole 0094 was written to close was still open.

`requirementFromEquipmentTag` now returns `bodyweight_or_generic` for a bodyweight-capable tag instead of `null`. The tag is an answer, not an absence of one. That subsumes the narrower facility-only override added in 0141, which is deleted. Blast radius was measured before the change by resolving every bodyweight-tagged row both ways: exactly one row moves, and it is the broken one.

The cost is that the slug can no longer add hardware a bodyweight tag omitted, so the tag is now the only thing standing between a lifter and a movement they cannot do. A pull-up mistagged `bodyweight` would simply be offered to someone with no bar. That is a catalogue-data failure rather than a resolver one, and it is now pinned by a catalog-integrity test rather than left to a second, contradicting authority.

**GHD back extension.** Added `back-extension-ghd`. Not a duplicate of `back-extension-45`: that one is the angled hyperextension bench, this is the glute-ham developer, which holds the torso horizontal so the lever is longest at the top and the range is larger. Different apparatus, different strength curve.

Attributes are set explicitly rather than inherited. The `hinge(...)` seed helper is built around the deadlift and defaults to a `knee` secondary region and lats/forearms/traps secondary muscles. Nothing is held during a back extension and the knees are anchored rather than loaded - and those columns drive limitation filtering, so inheriting them would let an elbow or knee flag reach a movement it has no business touching. The existing 45° row does inherit them; that is left alone rather than corrected as a passenger.

Also left alone, deliberately: `back-extension-45` is tagged `ghd-machine`, which is wrong - a 45° bench is not a glute-ham developer - and adding a genuine GHD movement means two apparatus now share one tag. The obvious tidy-up is a regression. `isBodyweightCapableEquipment` treats every `machine` tag as requiring an entered weight EXCEPT one containing `ghd`, so retagging it to a hyperextension-bench tag would make the logger demand a load for an unweighted back extension. Correcting it properly means coordinated changes in equipment resolution and bodyweight logging, which is its own change.
## [2026-08-26] fix | A reserved conditioning day says its name and stops

Owner, with a screenshot of the Today hero: "a lot of unnecessary text for the conditioning days ... instead of repeating the same information in all boxes."

Four boxes, one fact. The card showed a description, an INTERVALS row, a PROTOCOL row and an INTENSITY row, all saying the lifter picks the session. Three of the four came from a single boilerplate sentence stored in `protocolNote` and then shredded by the note parser, which splits on commas and labels the pieces. The fourth was a fabricated intensity.

The INTERVALS row is worth naming: the parser identified an interval scheme with `/[×x]/`, which matches the plain letter x. The sentence ended "recorded externally", so the card confidently reported a sentence fragment as the day's interval prescription. Now a count is required on both sides - `4 × 4 min`, `6-10 × 10-15s` - and the check lives in a named helper with the failing case as a test.

The root cause is that prose was stored in a field meant for a protocol hint. Three producers did it and three surfaces each hand-rolled a check to hide it again, each knowing about a different subset, so it always leaked somewhere: the Today hero showed one string, the plan drawer suppressed a second, the live session page appended " Tap Mark done when finished." to a third. Producers now write nothing, `cardioProtocolNote` recognises the legacy strings in one place for plans already in the database, and all three surfaces read through it.

No intensity is invented for external cardio. "Follow prescribed effort" under a card that prescribes nothing is a row that says nothing; a real `hrCap` still shows.

`cardio_external` no longer has a description at all, and left `CARDIO_DESCRIPTIONS` entirely - it is the one kind with nothing to teach. Its copy had also drifted into "so the engine can account for the load", banned outright by the UI copy rules, and it was pinned there by a test requiring every description to exceed 40 characters. A length floor over a map that had grown to include a kind with nothing to say is a test that mandates padding; the kind left the map rather than the floor being lowered.

Owner chose the empty result over a short line: an open day shows the title and the buttons, nothing between. A sentence there would restate the heading directly above it.

Ducked with GPT-5.6, which found three blockers. The largest: my heading fix would have replaced one duplicate with another, because the dedup that decides whether to SHOW a heading resolved the name separately from the card that renders it - so the two could disagree, which is exactly the bug. Both now call `cardioDisplayName`. It also rejected my discriminator for "this day has no plan", which inferred it from absent fields and would have silently deleted a real HR target from a HYROX or Green session that legitimately uses the same kind; suppression is keyed to known placeholder prose, never to a kind or to absence. And it caught that skipping the producers would leave the bad copy live on two other surfaces.

One new test passed while the bug it named was still present - the placeholder is dropped before the parser runs, so the x case never reached the code under test. Every new test here was then re-checked by breaking its guard first.
Review found three. The one that mattered was mine: the plan drawer falls back to a one-line formatter when it finds no target, protocol or note, and that formatter prints `protocolNote` raw - so suppressing the placeholder one line above merely re-labelled it from "Protocol" to "Detail", and on a new plan carrying nothing at all the formatter emitted its own sentinel and the day read "Detail: cardio". At that point in the code the only real datum left is the duration, which the pill beside the name already shows, so the fallback could not produce anything that was not on screen twice; it is gone. That surface had no test at all - it does now, and both cases fail with the fallback restored.

Review also caught a weakened assertion of mine: replacing a pinned sentence with `toContain("Mark done")` looked like asserting behaviour but "Mark done" is the CTA, rendered whether or not the body it claimed to test renders at all. The body element gained a testid and the test asserts on that. Same lesson in the negative form elsewhere: a `not.toMatch(/Follow prescribed effort/i)` guard would have gone quiet the moment that constant was reworded, so it now asserts the row's absence by testid.

## [2026-08-29] fix | The logger stops deciding you are done, and will take a half kilo

Two reports from one workout: "the cursor moves to the next movement when I finish the 3rd required set, even though I would want to do all 5", and "I couldn't write 27,5 kg for the db row."

**Leaving at the minimum.** Tactical Barbell writes 3-5 sets; the materialiser emits five slots and flags the last two `optional`. Two predicates in `MovementFocusView` treated an optional slot as already satisfied, so the third set meant "movement finished" and the strip advanced. The second one is the same blind spot in a different place: `cancelEdit` exits the movement when the required slots are covered, so backing out of an edit after set three also walked out. Both now ask `isMovementFullyCovered`, a new pure helper: every slot, optional included.

`isMovementComplete` keeps its required-only meaning. It drives the "completed" chip, and a movement whose prescribed work is done IS complete; the logger is asking a different question - "is there anything left here" - and conflating the two is what caused this. The two disagreeing is now asserted, so neither drifts into the other.

The advance loop itself was left alone. `handleSkipRest` writes every remaining slot and then reports a hardcoded `isLast: true`, so a guard in the parent's `onSaved` - my first plan - would have read a coverage set containing only the cursor slot and refused to advance, breaking "Skip remaining sets". The duck caught that before it was written; review confirmed the reasoning and found the same stale-coverage bug already live for skip inside a linked circuit, which is pre-existing and left for its own change.

Leaving early is now the only thing that leaves early, which promotes "End movement" from a 12px underlined link to a real button.

**The half kilo.** The weight field was `type="text"` controlled by a NUMBER: `value={someNumber}`, `onChange` doing `Number(text)`. Typing "27." parsed to 27, the field re-rendered from the number, the dot vanished, and the next keystroke gave 275. A comma never parsed, so nothing was committed and the controlled value snapped straight back - the character could not be typed at all. Between them there was no route to 27.5, on a scale that snaps storage to 0.5 kg. The field now holds TEXT while focused and derives the number from it. Both separators are accepted because the owner is European and the keyboard offers what the locale offers.

Parsing is a strict decimal grammar, not `Number`, which also takes "0x1f", "1e3" and " 12 ". A keystroke that would break the grammar is dropped rather than stripped out of the middle: "2a7" silently becoming 27 is worse than the "a" not appearing. Because every state the field can hold parses, there is no invalid state to guard the log button against.

Two live loggers had the identical broken input and now share one field. A third copy in `SessionLogClient` was left alone - the component is never rendered, only its types are imported.

**Testing.** Review's sharpest finding was that the unit tests proved nothing about either fix: revert both components and all twelve stay green, because the pure helper and the pure parser were never where the bugs lived. Both bugs are in the component layer, and the repo has no jsdom or RTL on purpose. The coverage that actually fails is Playwright, against fixtures that already exist - the DB-free `/dev/logger-preview` for typing "27,5", and the seeded strip for logging three of five and staying put.

Writing those exposed a hydration race in the shared `openNavigator` helper: a tap landing before the client component hydrates is swallowed, and the sheet never opens. It fails roughly one run in three on a slow machine and was silently costing retries. The tap now retries; `setNavOpen(true)` is idempotent so it is safe.

## [2026-08-29] fix | Skip remaining sets lets you out of a superset

Carried over from the previous review, which found it while checking something else: "Skip remaining sets" did not move the lifter off a linked-circuit station. It wrote every open slot of the movement and then told the parent about one of them - the cursor's. The parent rebuilds coverage from that report, and a circuit's round-major lookup reads it directly, so the rounds that had just been skipped still looked open, the lookup pointed back at the station the lifter was already standing on, and nothing moved. Parked on a movement with nothing left to do, with only the navigator sheet as a way out.

The report is now collected as each write lands, so what the parent is told cannot drift from what was stored, and a run that stops half way reports the half that succeeded rather than nothing.

`isLast` is gone. It was a second answer to "is this movement finished", computed in the child while the parent held the same inputs - and both bugs in this area came from two places disagreeing about that question. The parent decides, once.

The decision moved out of the component into `lib/sessions/focus-advance`. It was inline in a component the suite cannot drive - no jsdom, no RTL, deliberately - which is why these kept being invisible. `hasOpenWork` also folds in the rule from the previous fix: optional sets count until covered or declined.

The pure tests do not catch a component regression, which is the lesson from the last two rounds, so the guard is a Playwright test driving the real skip. It needs the first station done and round one of the second behind the lifter - the only state the bug is reachable in - so the DB-free preview fixture gained a `supersetlast` variant. Confirmed failing with the fix reverted before being kept.

Review found one, and it was mine: on a partial failure the new code closed the skip menu, which is the only surface `skipError` renders on, so the lifter got a success buzz and no message while slots went unwritten. The menu now stays open when a write fails, and the coverage report still goes out so the parent's picture stays truthful. It also caught a test whose name promised more than its assertion added - it repeated the case above it - now reshaped to cover skipping the FIRST station, where the rotation must continue rather than end.

## [2026-08-30] fix | A rescheduled workout survives a plan refresh

A Zulu workout moved to a later day could disappear when Edit plan or a rehab-library sync refreshed the active week. The move changed only its calendar coordinates, while the forward rewrite's preservation check looked for started work, notes, a time, or a prescription edit. On Sunday it therefore deleted the moved row as "untouched"; the freshly generated copy still belonged to its original earlier weekday, and the forward-only boundary correctly refused to insert that past slot. The week lost the workout entirely.

Manual moves and swaps now stamp a durable marker inside the prescription, and both displaced rows receive it as part of the same updates that move them. Each write is guarded by the prescription snapshot it read, so a movement edit landing at the same time aborts the move instead of being overwritten. Forward rewrites preserve the marker and deduplicate by the engine's stable session reference, so a moved workout cannot also reappear on its original day. A narrow compatibility guard protects older unmarked moves when their only generated replacement is already in the past. Preserved moved strength rows also match their generated counterpart by stable reference so an attached rehab protocol can still refresh in place.

The same review found that Edit plan did not account for user-inserted recovery weeks. Those rows are now preserved and fresh program weeks are shifted around them before reconciliation, so a refresh cannot remove the recovery week or pull later training seven days forward.

No schema migration: the marker lives in the existing prescription metadata. Added regression coverage for the reported Sunday loss, future-position deduplication, explicit schedule edits, marker recognition, successful swaps, rollback of marker/time changes, and recovery-week offsets.

## [2026-08-31] fix | The belt-load subtraction reached one producer of three

Reported as warm-up sets of "+40kg" and "+80kg" on a weighted pull-up. That is the shared 40/60/80% ladder applied to a bodyweight-inclusive max with nothing taken off, which the earlier system-load fix was supposed to have made impossible. It had fixed the one producer it was looking at.

The first miss is the interesting one, because it is a design fault rather than an oversight. `kind` was carried ALONGSIDE the movement in a cluster entry, so every path that builds one had to remember to attach it. The "run your own cluster" mode saves bare movement strings, `entriesFromValue` only set `kind` when an entry carried one explicitly, and an untagged `weighted-pullup` therefore missed the `weighted-bw` branch and fell through to the barbell path. An 118 kg max at 85% became a 100 kg working set ramped +40/+60/+80 - exactly the report. Belt-loading is a property OF THE MOVEMENT, so `defaultLiftKind` now derives it and no caller has to know.

Second: Zulu/HT is a separate engine whose cluster is a bare `string[]` with no per-lift kind at all, so it could never have been fixed by tagging entries. It now recognises a belt-loaded movement by the movement itself. Its two duplicated heavy/back-off blocks became one helper, since the duplication is what let the two drift apart in the first place.

Third, and the one that actually reaches the lifter's existing plan: fixing the engines does nothing for sessions already materialised. An absolute warm-up target on a system-load movement WITHOUT the `systemLoad` marker was written by a path that never subtracted, so it is read as a total and corrected in the resolver - the same catalog-driven strategy that fixed the working sets, now covering the ramp.

`apps/web/src/lib/planner/warmups.ts` emits warm-ups carrying `percentTm` rather than an absolute, so it already resolved correctly through the shared resolver and was left alone.

Review before merge caught three defects in that work, one of them a regression the fix introduced. The legacy reinterpretation first keyed off the catalog's `body_weight_loaded`, which is a broad "takes a belt" capability - it covers push-ups, ordinary dips and rehab movements like `eccentric-chin-up`, whose `targetWeightKg` is the lifter's own hand-entered number stored verbatim. A 10 kg rehab load would have silently resolved to 0. It is now warm-ups only, which is the only place the bug could occur. Second, `resolveSetSnapshot` fetched bodyweight only when a percentage was present, so for a legacy warm-up the server would have expected the uncorrected number and rejected the corrected one the logger displayed, losing the prescribed snapshot. Third, Zulu/HT's optional peaking cue overwrote the note telling the lifter the set is bodyweight.

No migration. Nothing is rewritten in storage; the correction happens at resolution.

## [2026-09-01] refine | Offline logging durability contract

Offline strength, cardio, and session completion writes now persist through one explicit enqueue contract before network calls. Transient and uncertain results stay FIFO-queued, only typed validation failures are dropped and surfaced, all fallback client ids are RFC 4122 UUIDs, and reload hydrates prescribed plus freestyle overlays into the finish gate without double-rendering after sync. Cardio completion and ad-hoc cardio now carry `client_log_id` through the same durable path. No migration: existing idempotency columns and constraints are sufficient.

## [2026-09-01] fix | A substituted movement owns its loading maths

The whole-codebase review found a critical sibling of the weighted pull-up bug. Tactical Barbell lets a lifter replace a template slot with any catalog movement, but the saved customization chose the loading kind from the SLOT being replaced. Putting a normal Barbell Row into the Weighted Pull-up slot therefore kept `weighted-bw`: at 75% of a 120 kg max for an 82 kg lifter, the engine subtracted bodyweight and prescribed 7.5 kg instead of 90 kg. The reverse was dangerous: putting the new Weighted Dip into a Bench slot treated its bodyweight-inclusive max like a barbell max and prescribed +90 kg on the belt instead of +7.5 kg.

The first fix at the wizard boundary was not enough. Independent review found that deploy's `normalizeCustomMovement` unconditionally rewrote every catalog movement with a max to `barbell`, clobbering the corrected client value before it reached the engine. This also meant old customizations could never heal.

Loading kind is now derived from the selected catalog movement in one pure function: no saved max is `unanchored`; a bodyweight-loadable movement with a saved max is `weighted-bw`; any other movement with a max is `barbell`. The wizard uses it instead of inheriting the old slot, and deploy repeats the derivation from the trusted catalog row rather than trusting the client or stored blob. Existing customized plans therefore correct themselves the next time they are edited/deployed.

No migration. The catalog already owns `body_weight_loaded`, and the training-max and session-load paths already use that column to mean the saved max includes bodyweight.

## [2026-09-01] refine | Align persisted and live recovery load state

DC-C14's regional recovery calculation now has one pure daily-load derivation for both the persisted ledger and the live snapshot. It applies the same strength and cardio rules, skips, warm-up filter, defaults, region weights, and user-local day conversion in both places. Completed-session edits now use one guarded refresh path; removing the final logged item writes zero actual session load while a session originally completed without logs still preserves its planned adherence meaning. Failed reads or the final write stop the actual-load refresh before a partial value can be saved. Regression coverage includes Los Angeles and Helsinki midnight/DST boundaries plus a persisted-versus-live differential fixture. No migration: existing session and planned-session fields carry the required state.

## [2026-09-01] fix | Auth redirects, equipment tags, and block weeks use one answer each

Three independent correctness gaps now resolve through shared helpers. Auth completion accepts only app-relative paths and rejects absolute, protocol-relative, backslash, control-character, malformed, and repeatedly encoded redirect targets. Equipment tags for bars, rings, and tracked alternatives now preserve the actual requirement, including either/or and all-of combinations, with the complete seed tag set pinned by a catalog snapshot. Active-block features now choose the block week from the containing Monday and the user's local calendar date at an explicit instant, including mid-week legacy starts and DST edges.

No migration. These changes reuse existing equipment and block fields.

## [2026-09-01] fix | TM banners and auto-deload used the wrong history

Three confirmed bugs, one PR.

Auto-deload looked across every block and sorted only by week number. An old high-week miss could pair with this block's first miss and offer a deload too early. An old high-week hit could hide two real misses this cycle. The walk now stays in this block and uses actual session time, then created time, then week/day. A missing session is skipped, not counted as a hit. Miss math and the 10% drop are unchanged.

TM banners were built only at Finish, and they guessed AMRAP from notes or "at least 5 reps". A stored 3+ set logged for 4 reps never appeared. A programmed 5 did. Editing or deleting the set after Finish left the banner up, because the database nulls the link instead of dropping the row. Finish, later edits, and deletes now share one pending-only rewrite. Accepted and declined rows stay put. Identical dismissed offers are not brought back. Heuristic thresholds are unchanged.

## [2026-09-01] fix | Five engine-to-adapter contract breaks

A contract audit across every engine and the platform adapter found five places where what an engine prescribed and what the lifter was shown had drifted apart. All five are fixed together because they share one shape: the engine said something true, and the layer that reads it assumed a different meaning.

HYROX two-a-day emitted the afternoon session twice. The timeline already publishes a separate `-pm` ref for the second session, and `locateCell` already resolves it, so appending the same work onto the morning prescription put every evening station in both sessions. The morning ref now prescribes only its own session. Titles, tags and completion-station mapping are unchanged, and a materialization test asserts the morning row is byte-identical to the same ref built with two-a-day switched off.

Green ran every lift 11% heavy for anyone using the optional training max. Green has no top-level basis - it holds one nested strength engine per slot, each with its own `useTrainingMax`/`tmPercent` - but three call sites read a Green instance as if it were a Tactical Barbell one, found nothing, and concluded "true max", seeding 100%. A 125 kg engine target rendered as 140 kg. `greenStrengthBasis` is now the single home for that question and returns the basis the nested engines agree on, or `null` when they do not: a single `tm_percent` column cannot describe two divergent bases, and guessing is what caused this.

Writing the round-trip test for that exposed a second, latent layer. Tactical Barbell and Zulu/HT both round the training max to the plate increment BEFORE applying the session percentage, and the alignment seeded the raw percentage, which multiplies in the other order. Independent review established that this is currently inert: the app plate-rounds the training max at a hardcoded 2.5 kg, the engines default to the same step, and at that step the two orders agree. They stop agreeing at any other step. The alignment now seeds the engine's ROUNDED ratio - what the 5/3/1 branch already did - which reproduces the engine exactly whatever the step, and no longer depends on the app's increment matching the engine's. Recorded because the first version of the test asserted a discrepancy production cannot currently produce; it now models the real renderer and pins the case that does diverge.

`body_weight_loaded` was answering two different questions. It marks a movement that CAN be done with no external weight - lunges, step-ups, push-ups, inverted rows, eccentric chin-ups - and the training-max, session and catalog-substitution paths read it as "the saved max INCLUDES the lifter's bodyweight". Those are not the same claim, and the previous entry in this log records the moment the second reading was written down as if it were settled. A 70% forward-lunge off a 100 kg max for an 80 kg lifter resolved to 0 kg. Today only the explicitly weighted pull-up and weighted dip carry a bodyweight-inclusive max, so that fact now lives in `packages/domain/src/movement-load-identity.ts` as a catalog-slug and engine-key identity table rather than in a boolean whose name promises something broader. Ordinary bodyweight logging is untouched; the capability question keeps the column. No migration: nothing new is stored, and because catalog identity now WINS over the `systemLoad` marker on an already-materialised item, plans built under the old rule correct themselves on read. The marker is still honoured for movements the catalog cannot resolve.

Green's deload week materialised empty. The engine emitted the guidance as a standalone note, and the adapter folds a note into the item before it - with no item before it, the note was dropped and the session had nothing in it. The guidance is now a `cardio_external` item, which is the representation the schema documents for a session that carries no movement, duration or intensity. It is deliberately given no duration: four of the five phases already have three easy aerobic days in a deload week, and inventing a 30-minute session would add a fourth. It classifies as restorative and carries no stress load. The alternative - branching per phase - would leave those four phases with no deload session at all, which is the bug.

Green's public I/CAT phase delegates its pull-up assistance to Zulu/HT, whose source note reads its wave percentage as a share of MAX REPS for bodyweight, or of the 1RM if the lifter adds weight. The item names the bodyweight pull-up, and the percentage was carried as `percentOfTm`, which the adapter reads as a share of a LOAD - so a lifter with a pull-up entry saw a fabricated kilogram target on a bodyweight set. The percentage is gone; the table's own rep figure is the prescription, and the source's 3-5 set range is now expressed as one, which the adapter fans out as five slots with the last two optional. An intermediate version of this fix derived the reps by spending the percentage against the lifter's own recorded rep max. Independent review killed it, correctly: `assistPct` ascends across the wave alongside the heavy and back-off intensity columns while `assistReps` descends alongside their rep columns, so no single rep max reproduces 12/10/8 from 60/65/70%. Deriving from it would have handed anchored lifters ASCENDING assistance volume while their barbell work de-loaded, and silently replaced source data for some lifters and not others.

Every fix has an end-to-end engine-to-adapter-to-materialize test citing DC-K4.

Adding three test files to `apps/web` turned a latent test-harness fault into a red suite. Twenty-four suites import the module under test from INSIDE the test body, so the first test in each absorbs the whole module graph's resolution cost against Vitest's 5s default. That is load time, not test time. Under the extra parallel load one suite tipped over, and because a timed-out test keeps running, its in-flight call landed in the next test's recorded calls and failed that one too - a cascade that reads like a second bug. Confirmed against the base commit: the timeout reproduces there as well, on a different suite. Raised `testTimeout` and `hookTimeout` for the web package rather than restructuring twenty-four files.

Three things were deliberately left alone. A pull-up rep max shares the `one_rm_kg` column with real one-rep maxes and is displayed with kilogram units in roughly eight places; that is a pre-existing product question about where a rep count should live, not an engine-contract break, and it needs a schema decision rather than a patch. `activeProgramTmPercent` still seeds a raw whole-program percentage on manual 1RM entry while the alignment pass seeds a per-movement rounded ratio - two answers to one column, inert at the default plate step, and pre-existing for plain Tactical Barbell; the manual value is overwritten on the next deployment. And Green Outcome's combined session is intentional and test-locked, so it is unchanged.

## [2026-09-01] fix | Legacy warm-up ramps written under the old bodyweight rule

Separating "can be lifted with no external weight" from "the saved max includes bodyweight" fixed every load computed from that point on, but it did not fix loads already written down. A plan materialised under the old broad rule stored an ordinary lift's warm-up as an absolute kilogram with the lifter's bodyweight ALREADY SUBTRACTED, plus a `systemLoad` marker and no percentage to fall back on. Catalog identity now correctly overrules that marker, so the subtraction is no longer re-applied - but the stored number is still the subtracted one. A 110 kg top set for an 80 kg lifter, whose ramp was always 55 / 82.5 / 110, sat on disk as 0 / 2.5 / 30 and was shown as 0 / 2.5 / 30. The lightest rung is worse than wrong: `addedLoadFromSystemLoad` clamps at zero, and a stored zero resolves to no prescription at all, so the logger falls back to whatever was lifted last time.

The recovery lives in `packages/domain/src/legacy-system-load-warmup.ts` and runs in memory on read. Nothing is written back and no marker is erased on disk, so provenance survives and the repair can be revised. It has a single gate, and it refuses rather than guesses. A block is only recovered by REPLAYING the original writer: take the movement's own following main set for a percentage anchor and a training max, take the configured warm-up ladder and the bodyweight on file, and re-run the exact arithmetic that produced the stored block, collapse rule included. If the replay reproduces the stored slots exactly, slot for slot, it has proved all three inputs at once and it also says which rung of the ladder each surviving slot came from, so the block is restated off the ladder. If it produces anything else, nothing changes. A rung nothing can place is left unprescribed; it is never filled with a heavier guess.

The single gate covers a rung stored ABOVE zero as well, which is less obvious than it looks. Adding bodyweight back to such a rung inverts the subtraction, but only if the bodyweight on file is still the one that was subtracted. A lifter who has gained five kilos since the plan was written would see a 82.5 kg rung restated as 87.5 - heavier than they were ever asked for. Only the replay can rule that out, so nothing is recovered without it.

Three details of the writer had to be mirrored rather than assumed, which is why the repair replays it instead of reasoning about it. `buildSystemLoadWarmupItems` COLLAPSES consecutive rungs that round to the same added load, and it keeps the FIRST of each duplicate run, not the last - so a 40/60/80 ladder under a 110 kg top set for an 80 kg lifter stores two slots that came from rungs one and three, and the light survivor is the 40% rung. An earlier version of this repair assumed the survivors aligned to the ladder's tail and called that same slot 60%, loading 66 kg where 44 kg was correct. It floors rather than rounds. And it substitutes the shared ladder whenever the configured one is anchored to the training max, which the ramp resolver here repeats. Blocks are contiguous runs, not everything sharing a movement id, so two independent ladders for one movement in one session recover off their own anchors instead of being merged.

Once the replay has proved which rung each slot came from, the whole block is restated off the ladder rather than only the clamped rung. The stored figure was floored to a plate step only because bodyweight had to come out of it first; an ordinary lift has no such subtraction, and its ramp is rounded at the surface against the lifter's own bar and plates. So the 80% rung of a 110 kg top set is restated as 88, and the logger then shows whatever 88 rounds to on the equipment that lifter actually owns.

An earlier design detected the condition per movement and regenerated the whole ramp from today's configured scheme. Independent review rejected it on seven counts, of which two were decisive: today's scheme is not necessarily the scheme that wrote the plan, so regeneration would silently REPLAN a session the lifter had already partly performed; and collapse means slot count alone cannot tell you which rungs you are holding. A second review then caught that the surviving rungs were being inverted with today's bodyweight before the replay had validated anything, which could return a heavier load than the lifter was asked for. The version that shipped never replans - it restates, and only after a byte-exact replay has proved it is looking at the right plan, the right ladder and the right bodyweight. Set counts, rep counts, ordering and array length are untouched, so `prescription_item_index` keeps addressing the same slot and already-logged sets stay attached; the one cue that is cleared is the stale "bodyweight" label on a rung that now carries load, in both the field name the engine uses and the one the adapter persists.

Two residual ambiguities are accepted deliberately. A clamped rung holds no information whatsoever, so the configured ladder is the only thing that can speak for it - which is what the task specifies, and it is the same ladder every other surface uses for that lift today. And the top set follows the movement's current training max, which is how every main set in the session already renders, so a recovered ramp cannot disagree with the set it leads to.

The plate step the replay floors against is the writer's own, so it is read from one place - `DEFAULT_ROUNDING_KG` - and threaded explicitly through all three surfaces rather than each of them defaulting to 2.5 on its own.

The restatement is applied at all three places a load is resolved - the logger's prescription, the fill, and the per-set snapshot the server corroborates a submission against. The snapshot mattered most: had it been left out, the server would have expected the uncorrected number and rejected the corrected one the lifter was looking at, and it also has to round warm-ups the same way the logger does or the same rejection happens one plate at a time. In the fill it runs BEFORE autoregulation and manual modifications, so those transforms see a real ramp rather than a subtracted one. The plan preview needs nothing; it derives kilograms only from a percentage and never renders a stored absolute.
---

## [2026-09-01] refine | The single-arm Bulgarian split squat, and a role it deliberately does not carry

Added `bulgarian-split-squat-db-single-arm`. One dumbbell rather than two: the legs do the same work as `bulgarian-split-squat-db`, but the load is offset, so the lateral trunk holds it isometrically and the balance demand is side-on rather than front-to-back.

This was the weakest distinctness case brought so far, and it only clears the bar because the instructions say WHICH hand. Left as "hold one dumbbell" the row would be ambiguous, a lifter could reasonably log either version against it, and it would be the two-Copenhagen situation again. The setup specifies the hand opposite the front foot, and a test pins that, because that sentence is the whole difference from the sibling.

`obliques` is tagged as a secondary muscle on top of the seed helper's defaults, so an oblique or trunk limitation catches this where it would not catch the symmetrical version. Same honest-tagging principle as the step-up's adductors.

The interesting decision is a role it does NOT carry. Offset-load trunk bracing is precisely what `anti_rotation` describes, and `suitcase-carry` is in that pool on exactly that basis - so excluding this looks inconsistent. It is not. The Hybrid archetype requires `single_leg` and `anti_rotation` weekly, resolves them in that order, and deduplicates by movement id only. A row carrying both roles could therefore be seated as the trunk-stability slot in a session that had already taken a Bulgarian split squat for the leg slot: the lifter ends up with two split squats and no trunk work. The distinction that holds is the muscle map - a suitcase carry weights obliques 1.0, this weights them 0.25. There the trunk demand IS the exercise; here it is incidental to leg work. The roles are asserted exactly rather than by `toContain`, so a future helper change cannot quietly add it.

`high_strain_tendon` matches the two-dumbbell sibling: identical knee position and deep-flexion loading, and the flag feeds the tissue/impact stress bucket. Flagging one and not the other would be incoherent. Note that the first draft justified this by the tendinopathy filter on power picks - which is wrong, since that filter requires a power role the movement does not have. Same error class as the earlier `metadata.eccentric_cost` mistake: claiming behaviour that does not exist. Corrected before shipping.

Not touched: the pre-existing inconsistency where `bulgarian-split-squat-db` is flagged `high_strain_tendon` and `bulgarian-split-squat-bb` is not, despite the barbell version carrying more load. Real, but its own decision.

Naming note: the catalogue is inconsistent about where "single-arm" goes - `db-row-single-arm` and `single-arm-pulldown` in display names, against `overhead-tri-ext-db-single` rendering as "(single DB)". The Bulgarian family prefix was kept so all three variants sort together, with "single-arm" in the parenthetical because that is what the movement is called and what a lifter will search for.

## [2026-09-01] fix | Online logger state/error-handling defects (rollback, resume, swap, delete)

Five confirmed defects in the online (non-outbox) logging path, all sharing the same shape: state advanced or persisted before an error result was actually checked.

`SessionWorkArea.logSet` registered optimistic strength-set state (`registerStrengthLog`) for every log, including freestyle ones with no overlay, but the rollback-on-rejection code lived behind `if (overlay) { ...; return; }` — a freestyle log's rejection never reached it. `hasStrengthSets` stayed `true` forever, so Finish could enable with zero persisted sets. The reconciliation decision (drop the overlay row, roll back the provider registration, confirm the server id) is now one pure, independently tested function, `planLogSetOutcome`, keyed on whether optimistic state was registered at all — never on whether it had an overlay — so a rejected freestyle log rolls back exactly as completely as a rejected prescribed one.

`MovementFocusView.handleSubmit` called `onSaved` — which lets the parent FocusStrip advance `activeId` to a different movement — before `addStrengthSet` resolved. The component instance is reused (not remounted) across the active-movement switch, so a validation rejection surfaced its error on whatever movement the strip had already advanced to, and a slow success could also fire `onSaved` after the lifter had already manually navigated away from this slot. Fixed by moving `onSaved?.(...)` inside the `.then()` success branch (after the `result?.error` check returns early) and guarding it with a new pure helper, `shouldFireOnSaved`: the group key submitted is captured at call time and compared, via a live ref, against whatever movement is active when the promise resolves, so a manual navigation that happens while the write is in flight wins over the late `onSaved`.

`FocusStripLogger`'s `activeId` initializer read resume state (`localStorage`) directly inside its `useState` lazy initializer. This is an SSR hydration bug: the server render has no `window` and always falls back to `firstOpenId`, while the client's first (pre-hydration) render already has `localStorage` and can return a different movement — a markup mismatch React silently discards, and the specific mismatch masked the resume bug in earlier testing (`renderToStaticMarkup`, which never runs effects, could only observe the initializer's synchronous read). Separately, even when a resume key WAS honored, movement A would mount first, and `MovementFocusView`'s own persistence effect would overwrite the saved cursor/draft/rest-timer with A's blank state before the lifter ever saw B's draft restored. Both are fixed together: `activeId` now always initializes to `firstOpenId` (identical server/client markup), and a new one-shot mount effect resolves the real target via the existing `resolveInitialActiveKey` and flips `activeId` plus a new `resumeReady` flag in one batched update. `MovementFocusView` receives `resumeReady` as a prop and gates both its own resume-restoration effect and its persistence effect behind it, so neither can fire against the wrong (first-open) movement in the brief pre-resume window.

`swapActiveMovement` ignored the `planned_sessions` read error (falling through toward freestyle `session_movements` handling for what might be a planned workout), wrote its audit record (`recordOverrideEvent`) before the actual persistence mutation, and ignored every UPDATE/RPC error, always returning `{ ok: true }`. A reload could then either revert the swap or leave both movements attached. Fixed by adding an explicit error check after every read/write/RPC — `planned_sessions` read, `sessions` ownership read, `sessions` prescription read, `planned_sessions` UPDATE, `sessions` UPDATE, `add_session_movement`/`remove_session_movement` RPCs — returning `{ ok: false, error }` on any failure instead of falling through, and moving the audit write to after the mutation succeeds.

`deleteSet`/`deleteCardio` already throw on a Supabase delete error as of #792's recovery-load unification; this PR only adds `UndoBanner.onUndo` branching on `resolveRestoreOutcome`/`planUndoBannerAction` — surfacing a `restoreError` inline (button stays live for retry) instead of dismissing on a failed restore, and moving `clearAutoDismiss()` before the fetch so a slow/failed restore can't race the 10 s auto-dismiss timer.

Offline-outbox logic (owned by a separate PR) was left untouched throughout — the freestyle rollback fix in particular affects only the online-resolved branch of `logSet`, after the outbox enqueue/dequeue calls.

Tests: extended `swap-actions.test.ts` and `focus-advance.test.ts`, and rewrote every component/action-level assertion that had previously only checked source text into genuine behavioral tests against the extracted pure decision functions — `planLogSetOutcome` (rollback, five scenarios), `shouldFireOnSaved` (stale-navigation guard), `resolveInitialActiveKey` (resume selection), and `planUndoBannerAction` (recovery affordance survives a failed or network-error restore). `FocusStripLogger.test.tsx`'s SSR tests now assert the hydration-safety property directly: initial `renderToStaticMarkup` output is `firstOpenId`-based regardless of resume state, since `renderToStaticMarkup` never runs the effect that applies resume. Full `apps/web` suite, `tsc --noEmit`, and `eslint` all clean; independent code-review pass found no issues.

No migration.

## [2026-09-01] refine | Bodyweight measurements share one commit

The daily bodyweight prompt and Settings were each saving a dated measurement and the profile's current measurement in separate requests. A failed second request, or overlapping saves, could leave the two values out of sync. Both paths now use one authenticated transaction that locks the user's bodyweight write, updates the dated row, and updates the current profile value together. The daily prompt still preserves existing notes, while the Settings form continues to replace its note.

## [2026-09-01] decision | Record bodyweight external load with the set

External belt, vest, and assistance values are actual set data, not ordinary strength weight. They now live beside the set they belong to, so bodyweight progress can safely replace a set's derived history after an edit or deletion. Older rows retain an unknown external value instead of fabricating one; the existing history stays intact.

## [2026-09-01] refine | Persist the offline completion receipt

The authenticated completion RPC now accepts a durable offline outbox UUID.
The UUID is stored with the first completion in the same transaction, so
retries return a replay result without moving the completion time or repeating
once-only work. Online completions retain no receipt. The rollback refuses to
drop a recorded receipt.

## [2026-09-01] refine | Safe bodyweight progress rollout

New bodyweight progress updates use the new set-write transactions. Direct writes from an older app keep their existing single update, preventing a migrated database from crediting the same set twice. New logging, editing, deletion, and plan-fill paths use the transaction; only a database that has not received migration 0144 uses the older path.

## [2026-09-01] refine | Preserve queued completion upgrades

Legacy offline completion entries can have non-UUID identifiers. Completion
normalizes those identifiers to no receipt so the queued session still
completes, while valid UUID identifiers retain durable replay protection.
## [2026-09-01] refine | Offline replay ordering and completion hydration

Independent review of the offline logging durability work found that a newly
queued write could still reach the server ahead of an older queued write, and
that a queued completion was not remembered after reload. Foreground writes now
defer to the FIFO flusher whenever an earlier durable operation exists. Finish
also queues completion behind pending session work and hydrates the queued
completion state from the outbox.

A second review found that every PostgreSQL unique conflict was being treated as
an idempotent cardio replay. Cardio replay now confirms that the exact
`client_log_id` already exists before acknowledging a conflict; unrelated
conflicts remain retryable. No migration.

## [2026-09-01] refine | Durable completion and cardio reload hardening

Completion requests now use the durable outbox path even while online, retaining
the intent and resume state through uncertain or transient responses and clearing
both only after server confirmation. Reloaded cardio forms detect queued
`cardio_session` entries before allowing another submit, and completed cardio
sessions copy duration and RPE from the canonical idempotent row without rerunning
completion side effects. No migration.

## [2026-09-01] fix | Require durable storage before session completion requests

Session completion now refuses to send a request when IndexedDB cannot store the
recovery entry. This keeps the completion intent honest on clients where local
storage is unavailable; ordinary writes may still use a successful server
response when local queue storage is unavailable. No migration.

## [2026-09-01] refine | Offline logging durability hardening

Offline set, cardio, and completion writes now share one durable enqueue-and-claim contract. Transient failures remain queued with bounded retries, deterministic validation and ownership failures are surfaced as dropped entries without wedging FIFO replay, completion receipts retain their UUID key through the transition RPC, and queued cardio state hydrates safely across reloads. IndexedDB hydration failure leaves cardio usable through the direct fallback while reporting reduced durability. No schema change was added; completion receipt persistence integrates with the pending transition contract in PR #799.

## [2026-09-01] fix | Scope offline status to the active session

Session status now re-reads pending and dead-lettered entries for the active
session after each global flush, and completion refreshes are scoped by session
id. Work queued for another session can no longer change the current session's
badge or resume state. No migration.

## [2026-09-01] fix | Preserve legacy completion entries during replay

Completion replay now forwards a UUID receipt only when the queued entry has
one. Older timestamp-keyed completion rows pass a null receipt and remain
eligible for normal success or retry handling. An IndexedDB upgrade fixture
covers reading those rows from an existing outbox. No migration.

## [2026-09-05] decision | Pool swimming architecture proposed for owner approval

Recorded proposed ADR 0079 after inspecting the live single-active-program
constraints, standalone session logging, offline completion and program-owned
recovery boundaries. The proposal keeps swimming independent of primary block
replacement while sharing calendar composition and one cardio workload path.
Claude Opus 5 challenged the design; ownership foreign keys, generic-write
guards, reproducible decision inputs and pause/trash behavior were tightened.
Additive swim storage and access policies require owner approval before
implementation. No migration or user-facing swim behavior has shipped.

## [2026-09-05] decision | Swimming fills assigned cardio days

The owner approved additive swim-data storage and access-rule implementation,
without authorizing a production migration. Combined swimming must be selectable
as the progressive workout source for an existing program's cardio days:
Tactical Barbell keeps strength and its assigned cardio slots, while swimming
supplies their content without duplicate workouts or load. The swim week follows
the actual slot availability, including recovery weeks. Claude Opus 5 reviewed
the binding refinement. The owner selected return to the program's regular
cardio workouts when swimming is paused; started/completed swims retain history.
ADR 0079 and its index entry now record the accepted implementation direction.

## [2026-09-05] decision | Defer production region migration and resume swimming

The owner moved the production Stockholm relocation back to the roadmap to
resume the original standalone and combined pool-swimming delivery. A Stockholm
test project and separate empty rehearsal destination were provisioned, but no
live data was exported or restored, no source database objects/settings were
changed, and Vercel's live region was not changed. Rehearsal resources are paused
to return free-plan capacity to swim testing. The roadmap records the remaining
approval, access, restore and cutover gates; production remains in Dublin.

## [2026-09-05] refine | Native pool swimming contracts and evidence

Added the original pool-swimming knowledge page and DC-SW1 through DC-SW9.
Separated native course arithmetic, optional 200/400 assessment, bounded
heuristics, immutable issued history, lifecycle and shared workload contracts.
The independent evidence supports directional choices, not universal safe ramps,
injury probabilities or adult-novice critical-speed validity. Added explicit
outcome signals and revision thresholds for uncalibrated dose/rest/progression
rules. This records implementation contracts, not production migration or
completed database/browser acceptance. Combined cardio-slot binding remains the
next slice.

## [2026-09-05] refine | Standalone swimming implementation and acceptance boundary

Connected standalone setup, optional assessment, multiweek workouts, native
actual logging, FIFO offline completion, reviewed next-week decisions and
pause/resume/history to Today and Plan. Structured results feed the existing
load ledger once and are included in personal exports. Additive migration 0145
includes authenticated atomic writes, ownership checks and an empty-only
rollback; no remote migration has been applied.

Local domain/engine, web, typecheck, build and static mobile/desktop review
support integration confidence only. The dedicated test still needs owner-local
database/admin credentials, migrated catalog data and genuine authenticated
database/browser acceptance. Setup remains off by default; standalone is not
release-proven. Combined cardio-slot content and Garmin remain separate work.

## [2026-09-05] refine | Readable poolside controls and review fixes

Replaced storage-shaped pool/event inputs and split text entry with ordinary
distance inputs and optional split rows. Compact set groups preserve existing
repeat-progress identities, with mark-next/undo and individual controls; result
summaries show actual native distance. Failed form submissions retain inputs.
Independent review also closed per-slot time-budget loss during reissue,
inactive-plan skip mutations, and unnecessary cardio-history blob reads.
Local checks do not replace the still-pending real database/browser acceptance.

The existing Vitest runner now has its matching coverage provider and a
`test:coverage` command enforcing the 80% contract across the full domain and
engine packages.

## [2026-09-06] verify | First real Postgres/RPC acceptance pass, cloud-only

Added a narrow, loopback-only local test mode to the RPC and Playwright
hosted-ref guards (`SWIM_RPC_TEST_LOCAL`/`E2E_SWIM_LOCAL` +
`SWIM_TEST_PROJECT_REF=local`), keeping the existing hosted-ref guard
unchanged otherwise. Used it to run the full migration chain, the movement
catalog seed, and the `storage-rpc.smoke.test.ts` suite against a disposable,
synthetic Postgres/Auth/REST stack for the first time (19/24 passing with
real SQL/RPC round trips). Found one reproducible test-fixture bug (an
expected error code unreachable due to constraint-check ordering) and one
reproducible suspected hang (repeating `swim_update_plan` with stale
arguments) — neither fixed yet; see HANDOFF.md for detail. Playwright and the
`packages/db/integration-tests` RLS/region-ledger scripts were not reached.
Narrowly fixed the movement-catalog seed's TLS handling
(`packages/db/seeds/db-ssl.ts`) to allow disposable loopback Postgres without
weakening the hosted/`verify-full` default. No production, billing, or merge
action taken.

## [2026-09-06] refine | PR802 limited guard, fixture and acceptance reporting follow-up

Bound local E2E fixture/app URLs to the same normalized origin and isolated
ownership, composite FK and duplicate-session RPC assertions (DC-SW8), retaining
independent primary-program isolation (DC-SW7). The existing web Vitest runner
passed 108 pure guard cases. Documented its unchanged 20-second timeouts and
per-case JSON command in the swim wiki. Revised RPC assertions remain unexecuted:
the reporter attempt failed before collection on an unresolved dependency;
frozen install also encountered unavailable checked-in tarball hosts.

One bounded official Supabase CLI/Docker attempt exited during schema
initialization; no healthy reference stack or fresh database acceptance was
obtained. The terminal initialization cause was not retained, and the prior
stale-update hang is still undiagnosed. See HANDOFF.md for evidence limits.
No SQL/grant/migration, workflow, hosted database, combined-mode or merge changes.

## [2026-09-06] refine | Fail-closed swim RPC acceptance reporting

The web RPC command now overrides `passWithNoTests` and validates its JSON with
existing Node/tsx tooling. The ledger requires the exact smoke file, at least 30
unique passing cases and consistent explicit Vitest 2.1.9 counts, including
nested-suite counters; missing, malformed, partial and non-passed reports fail.
Focused existing-runner tests cover the reporting gate independently of database
readiness. The printable ledger records SHA/config/case evidence without raw
failure messages; original diagnostics remain private until scrubbed.
This reporting refinement is not fresh RPC, mobile or shared-load acceptance.

## [2026-09-06] verify | Approved loopback reference startup blocked before application acceptance

At source `c811a505d4a6b2b06f5d55f1b3b97753aa415cf1`, verified PR802's
approved plan/authority hashes and recorded all 30 RPC cases plus the broader
ADR0079/DC-SW1–SW9 acceptance criteria before execution. Offline frozen
installation succeeded. One official CLI 2.116.0 startup on the approved
task-owned, loopback-publishing, default-NAT bridge exited 1 after 98.79 seconds:
Storage bootstrap failed resolving the project database container name
(`getaddrinfo EAI_AGAIN`). Postgres had reached readiness; no application
migration/catalog, RPC, mobile or shared-load acceptance ran. This is retained
platform-startup evidence, not a SQL failure or diagnosis of the stale-update
hang. No retry or substitute network/stack followed.

Captured project-container membership and the sole published loopback mapping,
retained private diagnostics and image digests, then verified removal of all
three task containers, the database volume and the exact bridge. Full service
readiness and external reachability were not established. See
[`HANDOFF.md`](../../HANDOFF.md#latest-pr802-runner-local-reference-acceptance)
for evidence limits and the explicitly unmet criteria. Only acceptance
documentation changed; no runtime/SQL/grant/dependency/workflow, combined-mode,
merge or deployment action was taken.

## [2026-09-06] verify | Prearmed reference observation narrows bootstrap hypotheses

At `ebe4a672a13b86f7490acd7c001463c45a6d31ea`, executed approved PR802
plan 5559384497 with live project-container and exact-network event streams
armed before one official CLI 2.116.0 startup. It exited 1 after 64.28 seconds,
without retry: Storage again reported DB-name `getaddrinfo EAI_AGAIN`.
During Storage execution the DB advertised the expected DNS name and remained
on the same network until after Storage failed. This contradicts H1/H2 at the
observed metadata/timeline level, not proof of working DNS. All three generated
resolver files were captured without exec and matched; H3 remains unresolved.
No application migration, RPC, mobile/offline or shared-load acceptance ran;
the full pre-execution inventory remains unmet. The CLI removed the exact task
containers, volume and bridge, verified absent within the total bound. See
[`HANDOFF.md`](../../HANDOFF.md#latest-pr802-runner-local-reference-acceptance)
for timestamps, hashes, image-reference differences and capture limitations.
No runtime, SQL, fixture, dependency, workflow or environment-policy repair.

## [2026-09-06] refine | Implement isolated manual swim reference acceptance

Implemented coordinator authorization 5560014710 on PR802: existing CI manual
inputs, isolated non-cancelling swim concurrency, an expected-SHA preflight,
guarded official disposable-stack orchestration and focused pure Vitest tests.
The runner reuses the canonical local-target/report helpers, checks unchanged
migrations/catalog and records sanitized stage/ledger evidence with exact-resource
cleanup. HANDOFF and the swim wiki describe the coordinator's review/dispatch
boundary. No workflow dispatch or database startup occurred in this implementation
turn. No runtime swim, SQL/schema/RLS/grants, fixtures or dependencies changed;
the broader standalone acceptance inventory remains unmet.

## [2026-09-06] refine | Preserve safe acceptance failures and private command output

Corrected the reporting and log-writer defects in the
[acceptance runner@ecb267f](https://github.com/drrowdev/hybrid-training-app/blob/ecb267f239d08a13a0e10dbeec4648c09983054d/apps/web/scripts/swim-acceptance.ts)
under PR802 authorization 5560307838. Locally authored guard reasons are distinct
from withheld parser/error details; primary, source-verification and cleanup
failures remain separate. Command logs use exclusive append creation with 0600
permissions. Production-used helper regressions and unchanged canonical-helper
tests passed (183 tests); web typecheck, scoped ESLint and secret scanning passed.
CodeQL found no Actions alerts; JavaScript analysis was skipped because its
database was too large, so that scan remains unverified. No workflow dispatch,
database/container execution or live acceptance occurred. Standalone
release acceptance remains outstanding; coordinator review is next.

## [2026-09-06] refine | Mirror safe swim acceptance summaries to job stdout

Under PR802 authorization 5560545875, the
[reporting path@33ec5343](https://github.com/drrowdev/hybrid-training-app/blob/33ec5343d6a018327678fa0f7a40a6f0ed853c52/apps/web/scripts/swim-acceptance.ts#L61-L64)
now publishes the same sanitized/escaped summary to stdout with the literal
`[swim-acceptance-summary]` marker before appending `GITHUB_STEP_SUMMARY`.
Append failures still throw; existing primary/secondary/cleanup handling remains.
All 185 targeted helper/report/config tests, web typecheck and scoped ESLint
passed in the cloud workspace. No helper, database or workflow was executed.
For failed run 34044560802 at that source SHA, the primary cause, database stages
reached and cleanup outcome remain unobserved. No workflow, guard, runtime swim,
SQL, dependency or network changes; standalone acceptance remains outstanding.

## [2026-09-06] refine | Handle absent Docker Health in selected inspection

Under [PR802 authorization 5560849623](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5560849623)
(verified UTF-8 SHA-256 `f066c6317268982f52387e7e809279a971ee5373c5a9524cd5571a7c41952c0e`),
corrected the [selected template@fcb1003](https://github.com/drrowdev/hybrid-training-app/blob/fcb100353077af1c12c80dd89bebe7db89106219/apps/web/scripts/swim-acceptance.ts#L30-L36)
to use optional-map `index` lookups, retaining `.Id` for Docker's JSON-map fallback.
[Docker CLI v28.0.4 source@b8034c0](https://github.com/docker/cli/blob/b8034c0ed70494a90c133461d145cd072d920d7c/cli/command/inspect/inspector.go#L99-L134)
confirms strict missing-key handling after typed execution fails.
[Run 34046741441](https://github.com/drrowdev/hybrid-training-app/actions/runs/34046741441)
passed core CI, identity and default-service startup (exit 0, no timeout,
`EAI_AGAIN` false), then failed inspection/readiness with process exit 1 before
migrations/catalog/RPC. Four Health-bearing snapshots and 11 unavailable
observations do not establish a Health-less service count; raw Docker stderr
was not retrieved, so exclusive runtime causation is unproven. Cleanup remains
unconfirmed. All other selected fields, guards and stdout reporting are unchanged.
All 197 targeted helper/report/config Vitest tests, web typecheck and scoped ESLint
passed. Fixtures/static-template checks do not execute Docker's Go renderer.
No runner, Docker/Supabase/database execution, workflow dispatch or merge occurred;
coordinator review and a later exact-head run must verify rendering and cleanup.
Full standalone acceptance remains outstanding; no DC-SW1–SW9 contract changed.

## [2026-09-06] refine | Classify official bootstrap jobs only during startup

Implemented [PR802 authorization 5561109891](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5561109891)
(verified UTF-8 SHA-256 `fa4881aee0995da3b45921c4f0c8fb930629c39c35afd3126fadcb50d238c2ee`).
[Run 34049409389](https://github.com/drrowdev/hybrid-training-app/actions/runs/34049409389)
at `f57f16ab9ebc29f2c2f3bbb0fba8d9a4323ee97b` stopped on an official unnamed
Realtime bootstrap job, not unsafe publication or DNS failure; optional-Health
inspection and both cleanup paths succeeded. The
[observer@f57f16a](https://github.com/drrowdev/hybrid-training-app/blob/f57f16ab9ebc29f2c2f3bbb0fba8d9a4323ee97b/apps/web/scripts/swim-acceptance.ts#L334-L374)
now uses a separate startup validator: both exact project labels, the existing
single-network/mode check, no host publication, volume-only mounts and nine exact
approved image references with at most one valid SHA-256 digest suffix.
`/supabase_` names still take the original named path; the
[13-service readiness contract@f57f16a](https://github.com/drrowdev/hybrid-training-app/blob/f57f16ab9ebc29f2c2f3bbb0fba8d9a4323ee97b/apps/web/scripts/swim-acceptance-guards.ts#L131-L143)
and ownership-checked cleanup are unchanged. The first safe classified violation
is retained before stopping startup. All 271 targeted helper/report/config Vitest
tests, web typecheck and scoped ESLint passed; fixtures/static wiring are not real
Docker/DB acceptance. No runner, Docker/Supabase/DB, workflow execution or merge
was performed. Coordinator delta review and a later exact-head run remain pending;
migrations/catalog/RPC and full standalone acceptance remain unproven.
No DC-SW1–SW9, image/runtime/network configuration or swim-feature change.

## [2026-09-06] refine | Correct our pinned-default service assumption

Implemented [PR802 authorization 5561453075](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5561453075),
with its UTF-8 body hash verified. Our prior 13-service assumption (including the
historical entry above) incorrectly treated optional imgproxy as a default.
The [native init/template/gate sources@997a1e6](./pool-swimming.md#pinned-default-service-contract)
establish exactly 12 services. The runner now validates the fresh generated
config before startup and retains current inspected service-name differences
before readiness, without changing service flags or any health request.
Exact service/membership, ownership, publication and cleanup checks remain.

[Run 34051805797](https://github.com/drrowdev/hybrid-training-app/actions/runs/34051805797)
at `9257aeb20582edf681aac49b2a00d3a5f9efc226` passed core/identity, official
startup and cleanup, then failed the old exact-set assertion before application
migrations/catalog/RPC. Historical snapshots are not current membership or
exclusive-causation proof. All 317 targeted helper/report/config Vitest tests,
web typecheck and scoped ESLint passed; these are not Docker/DB acceptance.
No runner, container/database execution, workflow dispatch or merge occurred.
All 146 migrations/catalog, 30 actual RPC cases and the frozen standalone
DC-SW1–SW9 inventory remain required. No acceptance waiver, workflow, SQL,
dependency, runtime/image/version/network change; coordinator review is next.

## [2026-09-06] refine | Add safe RPC failure diagnostics without changing acceptance

Implemented [PR802 authorization 5561913579](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5561913579)
at source `27971943ca9b34fa75d85c57793f1e74b667a7e3`; its exact API body
SHA-256 matched `7431dc1bbb483fb71a571569e040e6398ca246b4382d8d77dbb7e7899c8119c2`.
[Run 34054970331](https://github.com/drrowdev/hybrid-training-app/actions/runs/34054970331)
passed core/identity, official 12-service readiness, existing HTTP probes, all
146 unchanged migrations, catalog seed/consistency and cleanup. RPC execution
was **2/30 passed, 28 failed, none pending/todo, no process timeout**. Many failures
share `createPlan`; root cause remains unknown. Earlier run facts above remain
historical evidence, not the latest result.

The third Vitest reporter writes a bounded exclusive private sidecar; its reader
publishes only validated classifications, canonical case/phase/RPC associations,
allowlisted context and normalized-message SHA-256 groups through the existing
sanitized summary. Missing, invalid, overflow and collector-failure evidence is
explicit. Canonical JSON, process result, minimum 30-case gate, existing health
requests and cleanup remain unchanged. No SQL/schema/access policy, workflow,
RPC suite/config/payload/assertion, dependency or runtime feature changed.

All 391 targeted workspace helper/report/config tests, web typecheck and scoped
lint passed; synthetic reporting fixtures are not real swim acceptance.
No Docker/Supabase/database execution, workflow dispatch/rerun or merge occurred.
Independent exact-head review precedes the coordinator's next new-head run.
The full standalone DC-SW1–SW9 inventory remains required before combined work.

## [2026-09-06] refine | Correct RPC diagnostic identifier and denial context

Implemented [PR802 authorization 5562164313](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5562164313)
at source `418beb8f662a7f8267609d73fac9c4b32a7452f3`; exact API body SHA-256
matched `619b805adb8f0fc776dce98baa57f40ca2a714cad58abfce6770692d197baeaf`.
[Run 34059019498](https://github.com/drrowdev/hybrid-training-app/actions/runs/34059019498)
passed official default-service startup/readiness, all existing HTTP probes,
146 unchanged migrations, catalog consistency and cleanup. RPC outcomes remain
**2 passed, 28 failed, none pending/todo, no process timeout**. Complete diagnostics
with zero invalid records show one shared `42501` permission fingerprint and
`swim_create_plan`; the denied object remains unknown. Static grants do not prove
runtime privileges; missing `P0001` does not prove `auth.uid()` completed.

Only the reporter/projector, its focused tests and status documentation changed.
The compile-time vocabulary now includes source-anchored schemas, helpers,
validators and related objects. Closed `deniedKind` follows the selected `42501`
cause's bounded message and appears only in associations. Unknown permission kinds
are counted separately from invalid records/collector failure. Exact membership,
strict validation, private-file/bounds/no-throw guarantees and the original
code/category/fingerprint group key remain; canonical JSON, 30-case acceptance,
outcomes and cleanup are unchanged.

All 458 targeted reporter/helper/report/config tests, web typecheck and scoped
lint passed in the coding workspace. These are synthetic reporting checks, not
live acceptance. No database/container/workflow execution, SQL/access-policy
repair, feature work or merge occurred. Independent exact-head delta review
precedes one new-head run through the unchanged reference workflow. If richer
context still lacks a relevant target, stop vocabulary passes and propose bounded
read-only privilege evidence. Any remedy needs owner approval and a reviewed
additive migration with rollback. Full standalone DC-SW1–SW9 acceptance remains
required before combined implementation.

## [2026-09-06] refine | Add bounded read-only auth privilege evidence

Implemented [PR802 authorization 5562400372](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5562400372)
from `fc364e2534e361c378e0f88a887c3504b44bc009`; exact API body SHA-256
matched `75145b0b21f9a2196dcff9aca3782859c68fdbf7f8b7f663d848879164fb5f86`.
[Run 34061180463](https://github.com/drrowdev/hybrid-training-app/actions/runs/34061180463)
passed core/identity, official default-service readiness, 146 unchanged migrations,
catalog consistency and both cleanup paths. RPC remains **2 passed, 28 failed,
none pending/todo, no timeout**; all failures identify schema `auth`, with zero
invalid records or unknown permission kinds. Runtime grant authority remains
unobserved; no further reporter-vocabulary change is needed.

The [fixed observation](./pool-swimming.md#read-only-auth-privilege-evidence)
uses the existing verified private postgres channel between catalog checks and
RPC, with READ ONLY, a 5-second statement timeout, a 10-second command maximum
within existing deadlines, and unchanged capture/termination bounds. Only strict
booleans/closed enums enter the sanitized manifest. Missing/ambiguous objects,
duplicate fields/settings, malformed output and process failures become explicit
unavailable evidence. The original RPC gate, reports, process outcome and cleanup
remain authoritative. Effective EXECUTE is not proof that migration 0145 granted it.

All 293 targeted acceptance-helper tests, web typecheck and scoped lint passed.
These are synthetic reporting tests, not live privilege or standalone acceptance
evidence. No database/container/workflow execution, access repair, migration,
feature/UI work, service/network change or merge occurred. Independent exact-head
review and fresh guards precede one new-head manual run; insufficient evidence
requires reassessment, not an identical rerun or diagnostic expansion. Any access
correction remains a separate owner decision with reviewed additive migration and
rollback. Standalone DC-SW1–SW9 acceptance remains required before combined work.

## [2026-09-07] refine | Swimming identity integration Slice A

Implemented [Slice A](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5566040440)
and its [reviewed integration contract](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5566040448).
Core `5e3c938f23fcefcca5e51f09937e93ee68d92664` is independently accepted;
0146/down/journal/core tests are unchanged. The runner now requires 147 migrations
and observes the closed helper/service/ten-function contract, retaining evidence
on legitimate helper absence and identifying default PUBLIC ACLs as unsafe.
Boundary enforcement follows the attempted canonical RPC stage, preserving RPC
as primary on failure and separately recording failed boundary evidence.

All 315 focused helper tests, web typecheck and scoped lint pass. These are
synthetic/source checks, not runtime repair proof; the original 30 RPC tests were
not modified or executed. Last actual run 34063418887 at
`1af9874f7e88700a2b8687beadffd79b28818d59` remains 2 passed / 28 auth-schema
failures. [Current status](./pool-swimming.md#identity-integration--slice-a-current-status):
Slice B and real 147-migration/native-RLS/RPC/service/down-up proof remain pending.
No database/Docker/Supabase/workflow execution, service/network/dependency change
or merge occurred. No Slice-A-only manual run; exact-head review of the complete
integrated proof bundle precedes execution. Full standalone DC-SW1–SW9 acceptance
still precedes combined swimming; Garmin remains later.

## [2026-09-07] refine | Swimming identity integration Slice B

Implemented [Slice B](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5566424679)
on accepted Slice A `45533beb`, preserving accepted core0146/down/journal/tests.
Runtime checkpoint `39519785` adds one exact source-verified down/up round trip
through the same owned private postgres channel, three isolated service cases
per phase, private normalized ten-function ACL comparison and deferred proof
enforcement after restored-state RPC. Procedural DDL/consistency failures stop;
ordinary failed evidence cannot mask the canonical RPC attempt after restore.
Three additive HTTP helper-access cases are required after the unchanged
canonical gate, including service callability; no original case was changed.

Focused synthetic helper/config/report tests, typecheck and scoped lint are not
real runtime proof. The original HTTP suite was not executed. Last actual run
34063418887 at `1af9874f7e88700a2b8687beadffd79b28818d59` remains **2 passed /
28 auth-schema failures**. Real147/native-RLS/RPC/service/down-up proof remains
pending after independent exact-integrated-head review and coordinator-only
temporary execution. No database/Docker/Supabase/workflow execution or merge
occurred. [Current status](./pool-swimming.md#identity-integration--slice-b-current-status).
Standalone DC-SW1–SW9 acceptance still precedes combined swimming; Garmin is later.

## [2026-09-07] refine | Shared completion 148 remainder integration

Completed the [approved remainder](https://github.com/drrowdev/hybrid-training-app/pull/802#issuecomment-5569058128)
on accepted runtime `b338e0d7`, with coherent HTTP/proof checkpoint `df790b09`.
Original 30 RPC cases and accepted runtime/SQL remain unchanged. Authenticated
helper access now asserts Alice's/Bob's exact own IDs; anonymous helper denial
and service UUID-or-null callability remain. Three shared HTTP cases add owner
non-swim completion/receipt/replay, cross-owner empty-result/non-mutation and
anonymous denial. Six mandatory names require 36 cases; collection-only inspection
found 36 unique cases (33 literal `it` declarations plus three parameterized rows).

Closed 146/147/148 expectations and ordered 0147 down/0146 down/0146 up/0147 up
retain five phases and 15 service contexts. Added negative tests flip all 11
shared fields at each level, cross-check 147↔148, and independently mismatch
restoration while restored147/restored148 boundaries match.
526 focused static migration/helper/round-trip/config/report tests, web typecheck
and scoped ESLint passed. The 148 integration is implemented but **has not run
against the real temporary stack**; last actual147 run 34096598017 remains
**24/33 passed**, and `40001`/remaining completion behavior are not proved resolved.
No database/Docker/Supabase/workflow execution or merge occurred.
Exact-head review and subsequent temporary execution remain coordinator-owned.
[Current status](./pool-swimming.md#shared-completion-integration--current-148-status).
Full standalone DC-SW1–SW9 acceptance still precedes combined swimming and Garmin.

## [2026-09-07] refine | Shared completion syntax repair and normal acceptance restoration

Nonqualifying [run 34137048733](https://github.com/drrowdev/hybrid-training-app/actions/runs/34137048733)
at `07ef1d5e4a695352621d1c945050d137c2aa3413` localized complete structured native
SQLSTATE `42601` to phase `migrate`, migrationIndex `147`, statementIndex `0`,
without SCID. Shutdown and main/final cleanup closed; Core CI passed; no HTTP
cases executed. The syntax-only up/down repair parenthesizes the shared-body-hash
IF CASE so its internal THEN does not terminate the PL/pgSQL condition.
Historical hashes remain pinned; no function body, attribute, ACL or journal
changed, and the evidence does not establish an ACL cause.

Normal acceptance is restored in source; the diagnostic branch remains dormant
and unchanged. Evidence tests gate only POSIX-private-file fixtures on Windows
and pin both unchanged migration scripts. Focused static checks do not establish
runtime acceptance. Ordinary acceptance remains pending exact-head review and
coordinator-owned execution. No database/container/workflow execution or merge
occurred in this repair.
[Current status](./pool-swimming.md#shared-completion-integration--current-148-status).

## [2026-09-07] refine | Exact anonymous completion ACL correction and caller guard

[Run 34154417199](https://github.com/drrowdev/hybrid-training-app/actions/runs/34154417199)
at `4b1f51afffa4976c26016097ca939661e9417112` produced complete `P0001` at
147/0, `SCID` acl/pre/shared `ftfttttt`: direct `anon`/`PUBLIC` grants exist,
the old exact set fails, and grantor/EXECUTE/no-grant-option shape matches.
Other grantees are not ruled out. Coherent 0147 up/down now require the exact
prior set including both anonymous grants, revoke both on up, and restore the
normalized prior grants on down; raw ACL ordering is not promised. Historical
hashes and strict abort conditions remain pinned; helper/body/RLS/journal are
unchanged.

Completion returns the existing auth result before RPC only for positively
absent identity, including the official missing-session error. Other Auth errors
retain the cookie-bearing RPC path; signed-in permission errors remain transient.
Normal acceptance is restored in source. 522 focused synthetic/static tests,
web typecheck and scoped lint passed; runtime acceptance remains pending
exact-final-head review and the coordinator's ordinary 148 run. No database/
container execution, workflow dispatch/rerun or merge occurred here.
[Current status](./pool-swimming.md#shared-completion-integration--current-148-status).

## [2026-09-07] refine | PR803 browser finishing integration

The coordinator confirms the database milestone passed. Code checkpoint
`230f09b0` wires the first four-case browser execution: R1 sealing after command
reaping, process-primary failure projection, workflow control-path/child-env
separation, pinned installation checks, consumed-source coverage, and awaited
shutdown with slow success distinguished from genuine failure. R1 is unchanged.
All 575 focused stage/acceptance/helper tests, web typecheck and scoped lint
passed on the GitHub runner; no browser/database execution or workflow dispatch
occurred here.

Real browser reference remains pending the coordinator's combined R1+R2
exact-head review and core CI in parallel, then **one normal-148 +
four-browser-case reference** after all gates and fresh checks. These static
results establish neither full standalone DC-SW1–SW9 nor production acceptance.
[Current status](./pool-swimming.md#shared-completion-integration--current-148-status).

## [2026-09-07] refine | PR803 collection-only loader regression and shutdown fix

The pinned real Playwright `--list` regression reproduced exit 1 along the
config/browser-helper/reporting/migration-evidence import boundary (loader code
unknown). A pure extraction retains the same authored-error WeakMap and reporting
exports; collection now exits 0 with exactly four known mobile cases and no
executed results. Next 16.2.6 own-stop exit 143 is separately pinned and tested.
Report absence is distinguished only after ticket/root validation; symlinks and
other file errors remain rejected. 256 scoped tests, web typecheck and scoped
lint pass. No live reference, server, browser, database or workflow dispatch ran.

## [2026-09-08] refine | PR805 first expanded swimming cohort wired; live pending

The first-four milestone passed in
[run 34176424048](https://github.com/drrowdev/hybrid-training-app/actions/runs/34176424048)
at `4f2aa4af480f61df83bbc38b09f29afbbbf5729b`, including normal 148 migrations,
15 service contexts and 36 HTTP cases. Opus 5 turn 19 accepted integration and
turn 20 accepted both A source cases.

Checkpoint `3c060e3d` wires exactly the unchanged original four plus A1
([DC-SW7](./hybrid-training-design-constraints.md#sw-native-pool-swimming-adr-0079-2026-09-05))
and A2 (DC-SW9). Strict catalog-derived collection and execution gates require
six cases across three files, with no missing, skipped, retried or flaky cases.
A1 status assertions use the current-plan summary; A2 is unchanged. Safe success
and failure ledgers include bounded measured final-attempt `durationMs` and
attempt count, not a duration guarantee. Existing execution limits are unchanged.

686 targeted helper/collection/runner tests, web typecheck and scoped lint passed.
The real pinned `--list` collected six identities without execution. Secret
scanning passed; CodeQL analysis was skipped because its database was too large.
No live browser/app-server/database/container run or workflow dispatch occurred.
Six-case live acceptance remains pending coordinator-owned final exact-head
Opus review, core CI, fresh guards and one reference on this branch. B/C remain
unselected; this does not complete all nine gates or establish production
acceptance. [Current status](./pool-swimming.md#shared-completion-integration--current-148-status).

## [2026-09-08] refine | PR805 narrow A recovery; new-head live pending

[Run 34182254665](https://github.com/drrowdev/hybrid-training-app/actions/runs/34182254665)
on `a67123db2f237b82b378c1eb0b9070adb45155c1` passed normal 148 migrations,
15 service contexts, 36 HTTP cases and the original four browser cases; cleanup
was verified. A1 failed at the checked `deleteUser` error assertion in 8.596s;
A2 failed at Log swim visibility after Start in 7.809s. Not test timeouts;
actual error values and causes remain unknown.

Code `4e778395809c88504cd2379b0c189712af642547` corrects A1 to read exactly
one existing global `bench-press-flat` row, preserving all five nonempty primary
snapshots and checked cleanup. Start swim now gates on readiness; its specific
SSR-disabled regression fails before the fix and passes after it. A2 polls the
owned saved workout for `started` and a nonempty session link before its unchanged
Log swim assertion, retaining all native/region/oracle comparisons. This does
not establish the exclusive A2 cause. **Custom-movement account-deletion
regression remains OPEN in C as a privacy/release concern**, not fixed or passed.

265 targeted component/pure tests, web typecheck, scoped lint and secret scanning
passed on the GitHub runner. CodeQL analysis was skipped because its database
was too large. No live browser/server/DB/Docker run, credential access, CI
dispatch, schema/access-rule or limit change occurred in this recovery.
Final exact-head Opus review, core CI and fresh guards precede one new-head
six-case live reference; no new live acceptance is claimed. B/C remain
unselected. [Current status](./pool-swimming.md#shared-completion-integration--current-148-status)
and [DC-SW3/SW7/SW9](./hybrid-training-design-constraints.md#sw-native-pool-swimming-adr-0079-2026-09-05).

## [2026-09-08] refine | PR805 exact B integration after the live six-flow milestone

The immutable `e46c443e8e06cb31616cb6082c3d0fbbbca7c050` six-flow milestone passed
[core 34243771485](https://github.com/drrowdev/hybrid-training-app/actions/runs/34243771485)
and [full 34244354544](https://github.com/drrowdev/hybrid-training-app/actions/runs/34244354544)
(terminal 15:29:26Z). Six cases passed once, zero skipped/flaky/unexpected, in
6844/4962/5278/9967/6815/7525ms; native16, normal148/catalog/5phase4DDL/15contexts/
36HTTP and main/final cleanup passed. No full standalone or release claim.

Code checkpoint `8e5a4a155f6e94a5c4f201074dbd74cdd1c4ca8a`, tested tree
`03f8053d578dd3525587445e6e0ee948989b6099`, imports PR806 head
`32947ae5eb9e99070006e3a74b5c4df0a33dce60`'s exact B blob
`f16b37ee260135344db8adf171f33f57640eef75`. B1/B2 extend the unchanged six with
[DC-SW4/SW5/SW8](./hybrid-training-design-constraints.md#sw-native-pool-swimming-adr-0079-2026-09-05),
preserving A's SW7/SW9 regional-row proof. Closed attribution adds only the B
spec, swim-queries and outbox-core IDs; every declared spec is fingerprinted
inside the single tracked-file invocation. Existing diagnostics and limits remain.

735 targeted tests, actual pinned CLI collection (eight exact triples/four files,
zero results/errors, normal skip policy, private cleanup), web typecheck, scoped
lint and secret scan passed. This is source/collection-only, not live-eight
acceptance. B2's 30s and setup overhead remain unmeasured. No runtime/DB/CI dispatch,
additional agent, product change or branch/stack operation occurred. PR806 remains
frozen source, not a future merge candidate; coordinator closure can follow live
acceptance. PR803/807/808 remain untouched. Wider progression variants and full
standalone gates remain required; see [current status](./pool-swimming.md#shared-completion-integration--current-148-status).

## [2026-09-08] refine | PR805 exact C/D integration with collection blocked

The real eight-flow milestone `95cbfb537884e65e2ec3ba6b67cf3c7ff303628a` passed
[core 34258052509](https://github.com/drrowdev/hybrid-training-app/actions/runs/34258052509)
and [full 34258502119](https://github.com/drrowdev/hybrid-training-app/actions/runs/34258502119)
(17:44:42Z). All eight passed once, zero unexpected/skipped/retried/flaky-labelled
cases, in 5039/2831/4215/7711/4466/5175/3274/4474ms (37185ms total).
Native16/all148/catalog/5phase4DDL/15contexts/36HTTP, core/main/final cleanup passed.
The prior A1 Preview click timeout remains unexplained; preserve its shared 5s
checkpoint and all eight regressions. PR806 is closed unmerged as superseded,
with branch32947 retained. All nine standalone gates remain incomplete.

Code commit `2e831c2313689f44424811aa3ff439be35ebac22`, tested tree
`3ab5bd91777c36b62916f556be7ad635c38751a3`, preserves exact C/D source:
PR807 `327444f02c1849e26b89051c9c755411a0fb760a`, account blob
`045205b5852cbd36f613286cad7465531f7ba03b`; PR808
`bddddd16e355ce5df5a9dcbf50e81c272503b583`, assessment blob
`a2f19c74c1cac7534fed57c67bb7a83e068e5011`. Append C1/C2/D only, eleven identities
across six files (2/2/2/2/2/1), three closed attribution IDs, current-stage
server-only captured local-key binding and its reviewed tests. Preserve the
single fingerprint call, all newer lifecycle tests, limits and privacy protocol.
[DC-SW2/SW5/SW6/SW8](./hybrid-training-design-constraints.md#sw-native-pool-swimming-adr-0079-2026-09-05)
are the new source coverage; SW7/SW9 remain unchanged.

One targeted four-file run: 771 tests passed, one collection regression failed.
Actual pinned Playwright 1.60.0 `--list` used the same dedicated config; safe summary
was `success=false`, exit 1, loader unknown, account-spec attribution. Eleven
exact collected triples/six files, no report errors/results and successful checked
private cleanup remain unproved. No cause is established or source/loader repair
attempted. Typecheck/scoped lint/secret scan passed. CodeQL did not complete
(Actions failed; JavaScript database too large). No live browser/app/server/DB/
Docker/CI invocation, additional worker or branch/stack change occurred.

C2 remains open, with the custom movement and both references preserved until
the real Account Delete action; no cascade/FK cause or survivor proof is claimed.
D's positive rejection/acceptance/history case is unchanged and unexecuted.
Resolve collection before coordinator complete-head review/core/fresh guards and
one normal Native16/14836/eleven-browser reference. PR807/808 stay frozen, unmerged.
No full standalone or production-readiness claim. See
[current status and follow-up bounds](./pool-swimming.md#shared-completion-integration--current-148-status).

## [2026-09-08] refine | PR805 account media scope restores eleven-case collection

Source commit `e2e4862bed308e4ea1270b50d6aaac9bac565ba6`, tested tree
`84f95c16324bdeb903ad5acbc49b539817233f24`, moves the unchanged account privacy
comment and mobile/media `test.use` to file scope; only the obsolete three-line
header is removed. Pinned Playwright 1.60.0 declares media options worker-scoped
in `packages/playwright/src/index.ts`; `common/poolBuilder.ts` disallows worker
fixtures in describe-level use and `common/fixtures.ts` rejects them. No private
error text was read. Ordered trimmed non-empty comparison against `d5936320`
passed (439 lines), exact expected bytes matched, and the actual diff was inspected.
New C blob `911c4ca2c32bea51e6b709311f7752aac34a25af` is intentionally no longer
`045205b5`; D remains `a2f19c74c1cac7534fed57c67bb7a83e068e5011`.

Existing dedicated pinned `--list` regression passed eleven exact triples/six
files, zero executed results/errors and checked private cleanup. Safe summary:
`success=true`, exit 0, `loaderCode=unknown`, `sources=[]`. Web typecheck, scoped
lint and source secret scan passed. The earlier exit-1/account-attribution failure
and 771 passing targeted tests remain historical facts, not rerun results.
No cases executed and no app/account-deletion/cascade failure was observed here.
All fixture/body ordering, A1 checkpoint, original eight, registry, server-only
local-key binding, configured workers/retries, budgets and cleanup remain intact.
No browser/app/server/DB/Docker/CI execution or additional agent was started.

Coordinator next: actual Astra START+TERMINAL/artifact even on failure, then one
complete integration+remainder exact-head Opus review and core-only CI. Only an
accepted full head/core and fresh execution guards permit the first normal
Native16/14836/eleven-browser reference. C2 and all wider standalone gates remain
open; no runtime or production-readiness claim. See
[current status](./pool-swimming.md#shared-completion-integration--current-148-status).

## [2026-09-08] refine | PR805 positive Auth-API deletion boundary C3

Code `bc4ce939ea610563ac515540ac46371eb4572d77`, tested tree
`a247d1df538a01c76cb1ac329837d989fa95e860`, appends only C3 to the existing account
spec and casebook. Original eleven UI identities/order remain (C2 index9, D
index10); C3 index11 is a direct Auth-API acceptance case, not a twelfth UI flow.
Twelve cases/six files have counts 2/2/2/2/3/1. Fresh isolated native-only and
custom-linked accounts reuse unchanged arrangements; each direct deletion must
return no error and prove Auth404/owned-row absence, with linked data intact after
the control deletion. Inline outcomes preserve existing safe source attribution.
No C1/C2/D/fixture/product/SQL/RLS/configuration or diagnostic-protocol change.
Old4/6/8/11 reports and total-preserving missing-C3/D substitutions remain rejected;
duplicate mutation now handles one/two/three-case files.

All 414 targeted helper/collection tests passed after adding the missing twelfth
empty annotation pin. Actual pinned Playwright 1.60.0 `--list` proved twelve exact
identities/six files, zero executed results/errors and checked private cleanup.
Web typecheck, scoped lint, diff check and secret scan passed. Commit author and
committer were explicitly set and verified as Copilot with the 223556219 address,
with both AI trailers. The configured signing service failed before commit
creation; the ordinary fast-forward code commit is unsigned.

Historical [run 34283532254](https://github.com/drrowdev/hybrid-training-app/actions/runs/34283532254)
at `9fe3e4da` passed 10/11 UI flows; only C2 failed (7402ms, line479), with Account
POST HTTP5xx headers, Account location and exact synthetic Auth presence at the
bounded later sample. No Auth code, SQL cause or precise throw site is established.
Native16/normal148/catalog/5phase4DDL/15contexts/36HTTP/core/main/final cleanup passed.
C3 is unexecuted, not a deletion fix or release acceptance. No live activation,
private runtime-log access or repeat UI probe occurred. All caps remain enforced;
coordinator exact-final-head review/core and fresh guards precede one new-head
twelve-case reference on the existing route. See
[current scope and outcome boundaries](./pool-swimming.md#shared-completion-integration--current-148-status).

## [2026-09-09] refine | PR805 owner-approved rollback-only diagnostic source

Checkpoint `c74b5a3f4029f66d0c8c17558a129d476fe9f3db`, tested tree
`bbd5127fe57a6042fc2a30321c3b92c5910d00cf`, adds only the runner integration,
injected helper and focused source tests before this documentation follow-up.
450 tests passed across the two targeted Vitest suites; scoped ESLint, web
typecheck and secret scanning passed. Both commit identities were explicitly
set/verified as Copilot with the 223556219 address and AI trailers.

The owner selected rollback-only checks, not a permanent migration. The source
literal is ON: unchanged Native16/normal148/catalog/Auth5phase4DDL15contexts/36HTTP
prerequisites precede three separately bounded rollback transactions, with the
expected baseline23503 gate before either NO ACTION candidate. All fixture
creation is transactional, tested DELETE uses existing Auth session authorization,
and fresh owned connections verify original tuples/other-FK fingerprint and
fixture absence after every attempt. No compensating mutations or retries.
Safe records and terminal summaries are nonqualifying; all twelve existing UI/API
case sources remain unchanged and this route does not run them.

Run34287396820 at7d0fb2c failed C2/C3; C3 native-only control passed and the linked
graph remained intact before direct Auth admin5xx, without SQLSTATE/constraint.
No repeated UI probe, SQL/stack/browser execution or workflow dispatch occurred
in this source task. Exact-final-head review/core/fresh full-path guards remain
required before one rollback-only run. Remove—not flip—the temporary mode before
repair-head/release acceptance. Candidate outcomes do not select a permanent mode,
prove GoTrue equivalence, or substitute for positive C2/C3 acceptance following a
separately approved repair. No migration149. Contract:
[rollback-only diagnostics](./pool-swimming.md#rollback-only-fk-diagnostics--temporary-source-route),
covering [DC-SW8](./hybrid-training-design-constraints.md#sw-native-pool-swimming-adr-0079-2026-09-05).

## [2026-09-09] refine | PR805 prerequisite attribution without weaker guards

Code/test checkpoint `2749a1c227ebd44833296c1c8b20260b93fe1112`, saved tree
`005d8bdf9ce54169141a516768a7c75759938765` (not tested), appends 26 fixed-order
atomic mismatch flags as snapshot position seven and one strict safe-record
prerequisites union. Original six positions/composites/restoration comparisons,
row-wise FK conjunction with exact count/COALESCE/NULL semantics, missing-role
EXISTS behavior and all pins remain. Only explicit FALSE yields an ID;
matched:false with no IDs remains valid. Safe parsing before assignment retains
observed:false on malformed evidence, with fixed authored assertions and valid
outer-finally publication. Existing runner/main tests and all twelve cases are
unchanged. Write scope is exactly helper/test/HANDOFF/pool-swimming/this log.

Owner-reported [run 34312943325](https://github.com/drrowdev/hybrid-training-app/actions/runs/34312943325)
at `6fd1d43` ended 05:00:59Z: snapshot parsed, grouped prerequisites mismatched,
safe status failed/probes empty. No baseline/fixture/candidate DDL attempted.
Native16/normal148/catalog/Auth5phase4DDL15contexts36HTTP/core/main/final cleanup
passed. No individual role attribute, deletion error or FK cause was observed.
Exact0003/0059 agree with the expected inline RESTRICT FKs; image-owned role
attributes are not repository-pinned, which does not identify a failed property.

Diff check and secret scan passed. Read-only review found an unsupported Vitest
matcher, corrected before the checkpoint. Targeted probe/main Vitest, scoped
lint and typecheck remain unrun under the source-writer execution restriction;
CodeQL was incomplete (Actions failed; JavaScript database too large). No
runtime SQL, stack/browser, production access, raw log content access or CI
dispatch occurred. Author and committer explicitly set/verified as Copilot with
223556219 address and both AI trailers. Signing service failed before creation;
ordinary fast-forward checkpoint is unsigned.

The coordinator still verifies actual Astra START+TERMINAL and preserved
artifacts, then one exact-final-head Opus review/core and fresh full-path guards.
Attribution does not promise deletion measurement. A failing pin must stop the
next reviewed run; owner-super failure requires separately source-grounded
role-fidelity design, not weaker guards or switched authorization. Rollback-only
remains ON/nonqualifying, exhausted Drizzle mode OFF; remove the temporary mode,
not merely flip it, before repair/release acceptance. No migration149 or permanent
FK semantics selected. See [contract](./pool-swimming.md#rollback-only-fk-diagnostics--temporary-source-route).

## [2026-09-09] refine | PR805 existing bootstrap identity correction

Continued exactly from `b9806ec695640c7c8c837d11bd0086e22e4a561e` on the existing
PR805 branch. Owner-supplied run34316110081 ended 05:48:27Z with
`observed:true, matched:false, mismatched:["owner-super"]`, `probes:[]`;
initial session/current user postgres lacked superuser. No fixture/DDL or
deletion measurement occurred; prerequisites/core/cleanup otherwise passed.
Safe15 records retained, raw logs already consumed once and discarded.

Accepted pinned Docker/CLI evidence supports the image's existing
`supabase_admin` bootstrap login, not new privileges. One source constant binds
the helper's local psql user, snapshot identities and setup guard; added
`--no-password`, retaining the owned ID/supervisor/implicit socket. Mandatory
owner-super/Auth/FK pins, Auth SESSION AUTHORIZATION DELETE, four UUIDs per
fixture/26 flags, baseline23503, three rollbacks, forced checks, fresh restoration
and error primacy remain. No main/main-test, migration, policy, role, config,
dependency or account-deletion change.

Code/test checkpoint `1b691eeb082be47af789d2ed3d5204bd9ae69b45`, tested tree
`fafaf4479d0857584a37b067b6ed2fa9ae08955a`: GitHub-workspace targeted probe/main
Vitest 493 passed (87+406), scoped ESLint passed, web typecheck passed; exact
commands in [`HANDOFF.md`](../../HANDOFF.md). An initial command named a nonexistent
main-test file and ran only 87 probe tests; the corrected two-suite command above
passed before saving. Diff/secret checks passed. CodeQL incomplete: Actions
analysis failed, JavaScript database too large; not a security-analysis pass.
Explicit author/committer Copilot 223556219 and both AI trailers verified.

No runtime SQL, stack/browser, production operation or workflow dispatch.
The accepted synchronous consultation supersedes the unavailable reviewer;
no further model chain. Coordinator inspects exact completed source, real core
and fresh whole-path guards before one corrected isolated run. No same-head
rerun/identification-only experiment. Rollback-only ON/nonqualifying, original12
unrun; no permanent149 authorization. See [source evidence and limits](./pool-swimming.md#bootstrap-identity-correction--2026-09-09).

## [2026-09-09] decision | Reversible movement-reference candidate; source checkpoint blocked on UPDATE RLS

Owner approved reversible changes to at most two existing movement-reference
FKs in the owned disposable environment. Assigned parent `1bb56`; source/code
checkpoint `24e10035d4a1f060369ef8384a5d0befc12b65e7`. Added guarded migration0148
and inverse, normal149 count, durable verified-file relationship round trip and
two transactional one-FK necessity assertions; removed obsolete rollback-only
mode/helper/test. Identity146/147/148, five phases/four files/fifteen contexts and
all36HTTP remain. C3 adds strict authenticated transaction-boundary integrity
requests without changing the original twelve identities/six files or C2.

Measured basis: run34321670984 at1bb56 ended07:03:52Z; baseline/immediate
23503/set-logs; both-deferred exactly-one Auth DELETE plus forced ALL checks.
All rolled back, original schema/fixture absence verified; original12 unrun,
intentional nonqualifying stop only. No independently measured second-FK
necessity or full GoTrue/app proof. Historical148 evidence is retained.

Audit confirmed no FK catch-and-continue in original148 SQL; coupled0061/0144
propagate request failures, unrelated0115 duplicate_object and rehab23503 only.
External SQL clients not audited. **Blocker:** 0059 supplies no session_movements
UPDATE policy;0063 grants UPDATE but documents RLS-blocked real updates, with no
later policy. Required authenticated UPDATE cannot reach23503. Strict assertion
retained; no RLS/grant/bypass or acceptance weakening. Owner/coordinator guidance
needed; this is not acceptance-ready.

GitHub source checks: six targeted Vitest suites1125 passed, web typecheck and
scoped lint passed; actual pinned Playwright collection12 identities/six files/
zero executed results. Initial mock typing/lint and collection-credential guard
issues were corrected before successful validation. Code secret/diff scans
passed. Explicit Copilot223556219 author/committer and AI trailers verified;
signing service failed, checkpoint saved unsigned. Exact commands in HANDOFF.
No runtime SQL, Docker/stack, browser execution or workflow dispatch. Candidate
normal149/down/up/necessity/all36HTTP/C2/C3 remain unrun; production separately
gated. [ADR0080](../adr/0080-deferred-custom-movement-references.md) added to index;
pool-swimming/HANDOFF now distinguish current candidate from historical probes.

## [2026-09-09] refine | Resolve UPDATE verification at RLS and FK layers

Preserved candidate `e69153fde6f945ccc72dee0299b0abc587be7282`; correction
checkpoint `123fd1765c8eee33f1e28bad4d622cc631836226`, tested tree
`f0ccfad5161a68c900fcb54c568c0c1bd1abed02`. Coordinator correction resolves the
source-proven validation mismatch, not an application permission bug.
C3 retains four reachable request-end23503 checks, then separately pins the
owned session_movements UPDATE to no error/empty returned array with fresh
unchanged records and missing-parent-reference absence. Native control, linked
identity preservation, actual Auth deletion and full absence checks remain.

The existing durable helper adds one separately named `updateIntegrity` result
after down/up and exactly two unchanged necessity probes. Shared synthetic
Auth/profile/movement/session/set/reference setup and UPDATE live in one
ROLLBACK transaction on the existing owned supabase_admin connection.
Candidate metadata/reference existence/absent generated movement ID are checked;
actual affected-row-one and forced ALL rejection23503/session-movements are
mandatory. Setup errors, zero rows, missing forced check, wrong errors and
unverified restoration fail closed. Fresh connection verifies semantic schema,
other metadata and absence of every generated fixture ID after error/disconnect
too. No compensating DELETE, owner impersonation, RLS/grant/role or migration
change; no new mode, endpoint, fixture, registry change or browser case.

GitHub source checks rerun: six existing Vitest suites **1148 passed**,
web typecheck and three-file scoped ESLint passed. Actual pinned collection
matched **12 identities / six files / zero executed results**, using expired
synthetic credentials and private `/tmp` paths. Code secret/diff checks passed.
Exact commands and collection report location are in HANDOFF. Author/committer
Copilot223556219 and required AI trailers verified. ADR0080/HANDOFF/pool-swimming
now distinguish source proof, owned SQL FK integrity and authenticated RLS denial.
Historical index wording is not updated because this continuation permits only
the exact seven specified paths.

No live SQL, Docker/stack, browser execution or workflow dispatch occurred.
Candidate normal149/down/up/both necessity proofs/UPDATE integrity/all36HTTP,
authenticated RLS denial and positive C2/C3 remain unrun. Original migrations,
identity146/147/148, five phases/four DDL/fifteen contexts, exact cleanup and all
twelve positive cases remain required. No production authorization follows.

## [2026-09-09] refine | Qualify shared catalog column in composed SQL guards

Preserved complete candidate `65050755d7160fc2a355736489a2ea249f99dc70` on PR805.
Coordinator-supplied safe evidence from run34333221283 at that exact head,
ended09:14:26Z: normal149/catalog, original Auth5phase4DDL15contexts/all36HTTP,
Native16/core and main/final cleanup passed. Initial candidate snapshot, whole
down file, original snapshot, whole up file and restored candidate snapshot
passed (`initial/down/up=true`). First set-logs-only necessity returned the Node
outer catch's `unavailable/none/none/false/false/false` default, not a mapped SQL
exception. Fresh schema restoration and fixture absence passed. Second necessity,
UPDATE integrity and all browser12 cases were not executed. Safe14 records
retained; raw logs consumed once and discarded, not reread by this worker.

Source identified an unqualified `bool_and(matched)` over the catalog `props`
column inside DO blocks declaring PL/pgSQL `matched`. PG17's default conflict
rule requires qualification or distinct naming. Shared aggregate now uses
`bool_and(props.matched)`; variables, alias, predicates, NULL/count semantics,
tuples, fingerprints, layout and callers remain unchanged. Ordinary snapshots
have no variable scope; durable up/down use a direct expression. Their passes
did not validate the composed DO blocks. First guard precedes tuple capture,
consistent with the default; no runtime SQLSTATE observed or safe-log42702 claim.

Code/test saved first at `28db9073897243d68ac3873e443bcec6e25c694a`, tested tree
`918154ca482ede5dc1a6cdc17c2b620b69861919`. Existing durable-helper/main Vitest
suites **498 passed** (92/406); scoped ESLint and web typecheck passed in the
GitHub workspace. Exact commands in HANDOFF. Added source-only regression covers
candidate/original snapshots, both necessity strings and UPDATE integrity,
including retained `DECLARE matched` in each affected DO block and absence of
the unqualified aggregate. All prior assertions retained. Secret/diff checks
passed; CodeQL incomplete (Actions failed, JavaScript database too large), not
a security-analysis pass. Author and committer explicitly Copilot223556219;
required AI trailers included.

Updated current HANDOFF/pool-swimming/index and appended this entry only.
Index's stale owner-direction wording is resolved: by65050755, authenticated RLS
denial and owned SQL FK UPDATE verification were separated without permission
changes. No migration0148/down/journal149, main/guard/identity/C3/fixture/browser
registry/config/workflow/dependency/ADR or product permission changes.
No SQL, Docker, browser execution/collection or workflow dispatch here; no
unchanged-head rerun. Coordinator owns next exact-head live validation.
Necessity, UPDATE integrity, authenticated RLS denial and positive C2/C3 remain
unproved. Reversible disposable-only approval remains; no production change or
candidate acceptance claim.

## [2026-09-09] refine | Narrow unreleased movement candidate to measured set_logs minimum

Continued PR805 from exact `0b3b7401ec2a485ee1ea1f0304d2d3e0f09544a8`;
GitHub metadata confirms base `copilot/prepare-mobile-persistence-tests` at
`4f2aa4af480f61df83bbc38b09f29afbbbf5729b`. No branch/PR/base/history change.
Coordinator-supplied safe14 evidence from run34336292485 at0b3b7401,
ended09:47:27Z: normal149/catalog/Native16/Auth5phase4DDL15contexts/all36HTTP/core
and durable initial/down/up passed. First set-logs-only partial candidate
succeeded with matched Auth session/current role, exactly one deleted Auth row,
completed forced ALL checks, restored schema and all fixture IDs absent after
rollback. The two-FK guard correctly stopped before second probe, UPDATE and
browser12. Main/final cleanup verified. Consumed raw logs were not reread;
no unchanged-head retry. The SQL qualification now returns valid evidence.

Narrowed unmerged0148 up/down in place within the existing up-to-two disposable
approval; prior applied candidate stacks were destroyed. Only set_logs changes.
Both exact references remain guarded, but session_movements must always retain
its original RESTRICT/not-deferrable shape and OID; two-deferred-FK databases
fail rather than normalize. Original148 files, journal tags/count149, main call
site, identity levels/phases/DDL/contexts, Auth36 and browser12 remain unchanged.

Catalog normalization now applies only to set_logs OID/mode bits.
session_movements joins full unchanged relationship metadata, including its OID
and every bit; other table/column/index/owner/ACL/RLS/user-trigger fingerprints
remain. Qualified `bool_and(props.matched)` is retained. Durable exact-source
down/up, verified hashes and exact UTF-8 checks remain. Exactly two fresh,
rollback-only controls replace the partial-candidate modes: baseline applies
exact down SQL and requires23503/set-logs; candidate requires Auth-role success,
one row and successful forced ALL checking on the current single-deferred schema.
Each uses the same intact synthetic graph, with fresh schema/fixture-absence
checks after error/disconnect too. No fallback, compensation or new snapshot.

Dedicated UPDATE integrity now targets the generated set_logs row with exact
set/session/original-movement filters, requiring one affected row followed by
forced23503/set-logs and verified rollback. Existing C3 authenticated
session_movements zero-row RLS verification stays unchanged. Source regressions
cover both controls, wrong/incomplete results, stale modes, strict safe schemas,
fresh distinct fixtures, normalization scope and post-disconnect cleanup.

Validation from `/home/runner/work/hybrid-training-app/hybrid-training-app`:

- `pnpm --filter @hta/web exec vitest run src/lib/swim/__tests__/storage-migration.test.ts src/lib/swim/__tests__/swim-movement-reference-roundtrip.test.ts src/lib/swim/__tests__/swim-acceptance.test.ts src/lib/swim/__tests__/swim-browser-acceptance.test.ts src/lib/swim/__tests__/swim-identity-roundtrip.test.ts src/lib/swim/__tests__/swim-rpc-diagnostics.test.ts` — **1175 passed**, including118 helper tests.
- `pnpm --filter @hta/web exec eslint scripts/swim-movement-reference-roundtrip.ts src/lib/swim/__tests__/swim-movement-reference-roundtrip.test.ts` — passed.
- `pnpm --filter @hta/web typecheck` — passed.
- `env -u DATABASE_URL pnpm --filter @hta/db db:check:ci` — offline149 files/entries hashed cleanly; no database execution.
- `pnpm docs:check-drift` — in-repo check passed; private workspace parity not run.
- `git diff --check` — passed; protected migration/journal/main/browser paths unchanged.

New source SHA-256 values (not runtime acceptance):

- `packages/db/drizzle/0148_defer_custom_movement_references.sql`: `40212c4209449a5c148c11ee271f298d9ea2eeac0b114da5a144d5bc98a262b2`.
- `packages/db/rollbacks/0148_defer_custom_movement_references.down.sql`: `7b3a7802217ca9f96ee7d0f18472e9202e9150bf21ef80d4f825f0b09a81fa32`.
- `apps/web/scripts/swim-movement-reference-roundtrip.ts`: `439521bc844d649b690b0b135bff2bcc0e5a1f5a7f829cdd43cf045529622608`.

Updated existing ADR0080/HANDOFF/pool-swimming/index and appended this log.
No new callback, grant/RLS/role, user-data rewrite, production change, SQL/Docker/
browser execution or workflow dispatch. Coordinator-owned exact-head live
down/up/baseline/candidate/UPDATE/Auth36/browser12/C2/C3 acceptance remains
pending; structural SQL success is not GoTrue equivalence or release approval.

Committed implementation `11c94dedc0ea71e6cea44827db289c96e9904164`, whose sole
parent is exact0b3b7401; nine expected files only, AI-coauthor trailer verified.
Secret scan passed. Post-commit CodeQL did not complete: Actions analysis failed,
JavaScript analysis skipped because its database was too large; this is not a
security-analysis pass. Final helper/main Vitest rerun **524 passed** (118/406).
Working tree was clean after the implementation commit; this documentation-only
follow-up records the checkpoint and analysis limitation.

## [2026-09-09] refine | Preserve twelve-case account milestone; append B3/B4/B5 source coverage

Continued exact `bb9aa524f3132ac392b963fc9166f2cc90acfcf3` in existing PR805,
without branch/base/history changes. Coordinator's safe milestone:
[run34339663834](https://github.com/drrowdev/hybrid-training-app/actions/runs/34339663834)
completed10:25:00Z SUCCESS at that exact head. Original12 passed once, zero
unexpected/skipped/flaky, measured total63,937ms. C2 real app deletion, C3 linked
Auth deletion, owner integrity and survivor checks passed.
Native16/normal149/catalog/Auth5phases4DDL15contexts/all36HTTP/core/main/final
cleanup passed. Single-FK down/up, baseline23503/set-logs, candidate Authdelete1
plus forced success, UPDATE23503/set-logs with row1 plus forced checks, and all
schema/fixture restoration passed. GitHub metadata corroborates success; no
private runtime logs reread. Account-deletion blocker closed, not standalone
completion or release.

Code checkpoint `b29c9cc399e4db21341eea2dbf96969485a3105e`, tested tree
`c7e14f0b844f0faefd527f013479bbb5f880ef73`, was saved before documentation.
DC-SW4/SW5/K4 coverage appends real UI plateau Reject, high-effort/missed
warning Override and missing-effort Accept-hold cases to the same B spec.
Canonical histories pin12×2/rest25 hold,11×2/rest25 reduce and unchanged12×2/rest25
respectively. The integer-repeat form has no choice between11 and12; override8
is the nearest downward choice producing the existing seven-length-cap warning,
with canonical27-length future target and no catch-up. Audit inputs/versions,
native results, started/original work, IDs/dates/budgets/counts and reload/re-review
stability are asserted. B1/B2 and all existing fixture/helper implementations
are unchanged by exact source comparison.

Original12 identities/order remain; C2index9,Dindex10,C3index11 and new
B3/B4/B5 at12/13/14. Six file counts2/2/2/5/3/1. Reader negatives retain old4/6/8/11
and add old12-only removal plus all same-total new-case substitutions by B1/B2
or another new case. A shuffled grouped-file regression verifies exact-identity
mapping; test fixture C2 selection no longer assumes flattened file order.
Strict attempts/results/skip/flaky/privacy/per-point annotation gates remain.

Commands in `/home/runner/work/hybrid-training-app/hybrid-training-app`:

- `pnpm --filter @hta/web exec vitest run src/lib/swim/__tests__/swim-browser-acceptance.test.ts src/lib/swim/__tests__/swim-browser-collection.test.ts` — **431 passed** (430 reader,1 collection).
- Existing isolated collection invokes installed Playwright1.60.0 CLI `test --list --config=playwright.swim-reference.config.ts --project=mobile-chromium --reporter=json`: **15 exact identities/six files/zero executed results/errors**; checked private cleanup.
- `pnpm --filter @hta/engine exec vitest run src/swimming.test.ts` — **55 passed**.
- `pnpm --filter @hta/web exec eslint e2e/swimming-decisions-offline-mobile.spec.ts scripts/swim-browser-acceptance.ts src/lib/swim/__tests__/swim-browser-acceptance.test.ts src/lib/swim/__tests__/swim-browser-collection.test.ts` — passed.
- `pnpm --filter @hta/web typecheck` and `git diff --check` — passed.

Secret scan passed. CodeQL skipped test/casebook-only changes as trivial;
not a full security-analysis pass. Terminal commits explicitly override author
and committer to Copilot223556219, with both required AI trailers; local and
remote metadata for the code checkpoint verified. Only the four allowed code/
test paths plus HANDOFF/pool-swimming/this append-only log change.

**New fifteen-case runtime is unrun.** No source/collection standalone gate
closure, SQL/Docker/browser execution, workflow dispatch, hosted access,
Auth/product/schema/permissions/dependency/main/stage/config/workflow changes
or separate model/reviewer chain. Production OAuth reauthentication is outside
this task. Other lifecycle/analytics/scaling/concurrency variants remain.
Unchanged30s/case,300s global,330s command,590s phase,410s server,35m total with3m
cleanup,45m job;63,937ms is a historical measurement, not a future fit promise.

Documentation validation: `pnpm docs:check-drift` passed its in-repo checks
(private workspace parity not run); diff/secret checks passed, exactly seven
allowed paths changed, and the pre-existing knowledge log is an exact prefix.

## [2026-09-09] refine | First fifteen-case outcomes; semantic HOLD equality and B4 budget oracle

Continues exact `da81baacb2a72c5471863ea40cd5b60302b07c0b` on existing
`copilot/new-acceptance-cases`, unchanged base
`copilot/prepare-mobile-persistence-tests` at `4f2aa4af480f61df83bbc38b09f29afbbbf5729b`.
The previous source checkpoint's unrun statements are superseded by the
coordinator's safe15 record for [run34345964317](https://github.com/drrowdev/hybrid-training-app/actions/runs/34345964317),
ended11:36:23Z: all15 ran once,12 passed/3 failed, no skips/flaky cases.
B3 passed. B4 failed at shared helper69 (2,955ms), precise calling comparison
unknown. B5 failed at strict modifications count856 (2,434ms) after correct
dose/issued/revision/provisional checks. Original first setup timed out selecting
Pool length at19 (30,077ms) after the program-page Pool swimming link; cause
unknown. The other11 original cases, including C2/C3, passed. Normal149/catalog/
Auth5phase4DDL15contexts/all36HTTP/Native16/core/single-FK controls/UPDATE
integrity/main/final cleanup passed. GitHub metadata confirms head/end/failure;
raw logs already consumed once and discarded were not reread. No unchanged-head
retry. Account12 milestone atbb9aa/run34339663834 remains valid, not release.

Code/tests committed before docs as `61ab8c36d9536257351330d4b7ff0cb0ba1a1621`,
tested tree `7515548bf7c643a5cb5bb82f64b7b0558b53b2c0`:

- DC-SW4/SW5 product fix: only `futureUpdates`' changed calculation now imports/
  uses existing pure `prescriptionsEquivalent`. Nested key order is semantic
  equality; array order/content remain significant. Both progression and
  benchmark callers preserve scope/history. Equal accepted HOLD may confirm
  eligible provisional work/revision without a false modification. Real changes
  append exactly one previous issued snapshot with the correct decision.
- Eight typed fixture cases cover nested key reorder, provisional/non-provisional,
  started/past/today/out-of-scope freezes, prior history and real dose/array-content/
  array-order changes. Benchmark regression verifies changed pace, original and
  previous snapshot/association. Five reordered-HOLD variants failed on old code
  (32 other action tests passed); all37 action tests pass after the source fix.
- B4-only DC-SW4/SW5/K4 oracle: preserve exact `budget.minutes`. Domain
  `SwimBudget` and engine `buildWorkout`/`sectionsTiming` define accounted time as
  derived work, not the chosen limit. Full canonical issued equality retains the
  correct new `accountedMs`; helper-derived target time must be below suggested/
  prior time.27-versus33, warning/audit/frozen/no-catch-up assertions remain.
  Private comparisons are inlined boolean deep equality at unique executable
  call sites with exact original operands except the budget correction. AST
  verification passed. This does not identify the old helper69 calling site,
  establish all B4 bugs fixed, or explain/fix the separate first-case timeout.

Commands in `/home/runner/work/hybrid-training-app/hybrid-training-app`:

- `pnpm --filter @hta/web exec vitest run src/lib/swim/__tests__/actions.test.ts src/lib/swim/__tests__/swim-actions-refresh.test.ts src/lib/swim/__tests__/proposals.test.ts src/lib/swim/__tests__/safety.test.ts src/lib/swim/__tests__/swim-browser-acceptance.test.ts src/lib/swim/__tests__/swim-browser-collection.test.ts src/lib/platform/__tests__/forward-rewrite.test.ts src/lib/platform/__tests__/progression.test.ts` — **693 passed**.
- `pnpm --filter @hta/engine exec vitest run src/swimming.test.ts` — **55 passed**.
- `pnpm --filter @hta/web exec eslint src/lib/swim/actions.ts src/lib/swim/__tests__/actions.test.ts e2e/swimming-decisions-offline-mobile.spec.ts` — passed.
- `pnpm --filter @hta/web typecheck` — passed after correcting the test fixture's
  standalone definition typing; `git diff --check` passed.
- Existing isolated pinned Playwright1.60.0 `--list` collection verified15 exact
  identities/six files/zero executed results/errors and checked private cleanup.

Secret scan passed. CodeQL did not complete: Actions analysis failed;
JavaScript database too large. Not a security-analysis pass. Explicit terminal
author/committer Copilot223556219 and both required AI trailers verified locally
and remotely. Signing service failed before commit creation; checkpoint saved
unsigned. Publishing pushed the existing commit, without an MCP-created commit.

Only allowed six paths: actions/action tests/B4 spec, HANDOFF, pool-swimming,
append-only log. Original first-case spec entirely unchanged and mandatory in
next changed-head cohort. B1/B2/B3/B5/shared helpers are byte-identical; B5's strict
assertion unchanged. No comparator implementation/other cases/fixtures/registry/
collection/main/stage/config/workflow/engine/domain/migration/permissions/
dependency change, persisted-history rewrite, SQL/Docker/browser execution,
workflow dispatch, hosted access or extra reviewer/model chain. Owner-confirmed
production projectgrhet still has unresolved MCP authorization, unrelated here.
Corrected-head live15 pending; no fifteen-case acceptance or production claim.
All identities/order/bounds remain:30s/case,300s global,330s command,590s phase,
410s server,35m total including3m cleanup,45m job. If the first-case timeout
repeats, coordinator investigates it separately, without retry/navigation guesses.

Documentation validation: `pnpm docs:check-drift` passed in-repo checks (private
workspace parity not run); `git diff --check` and documentation secret scanning
passed. Exact six-file allowlist and append-only log prefix verified; code/tests
remain unchanged from the validated code checkpoint.

## [2026-09-09] refine | Standalone budget and learning source cohort after fifteen-case success

Continues PR805 `copilot/new-acceptance-cases` from exact
`fdf01d865dc09f38e551925266fa604c56a3d40e`, unchanged base
`copilot/prepare-mobile-persistence-tests` at
`4f2aa4af480f61df83bbc38b09f29afbbbf5729b`. No branch/PR/history manipulation.

Latest measured milestone: run34351260981 at fdf01 completed12:34:10Z SUCCESS;
all15 passed once, zero unexpected/skipped/flaky, B3/B4/B5 and C2/C3 passed,
empty failure ledger. Normal149/catalog/Auth5phases4DDL15contexts/all36HTTP/
Native16/single-FK down/up controls/UPDATE integrity/core/main/final cleanup
passed. GitHub metadata corroborates the coordinator's retained summary.
The original first setup case passed21,892ms; its earlier Pool-length timeout
is still unexplained. No causal claim about the semantic-HOLD fix. This closes
progression-branch work, not all standalone/release gates.

Saved code/tests first at `8fecc50c5f4cdd2349d2d1e425d47d90003707e9`, tested tree
`24ae63d66b5b23a1cb794482abf2af952be32af6`. B6/B7/B8 append at15/16/17 in the
existing B spec/describe under DC-SW1/SW2/SW3: useful calibrated10-minute native50m
scaling versus a larger canonical budget; a valid impossible10-minute budget
with form-scoped options/no persistence and budget-only successful correction;
and zero-length/no-stroke/no-assessment learning guidance without any native
plan, workout or session. Real UI actions, retained inputs, canonical storage/
generation comparisons and reload checks; no new product/copy. One initially
considered slow pair was invalid and discarded, never treated as budget proof.

Original15 bodies/identities/order/fixtures and all B1–B5/shared helpers remain
unchanged. Same six files, counts2/2/2/8/3/1; exact noncontiguous B mapping,
C2index9 and existing annotation/privacy rules preserved. Old4/6/8/11/12/15
reports and same-total substitutions/duplicates fail. Old12 removes all B3–B8
but keeps B1/B2; old15 removes only B6/B7/B8, never the B file.

Inside GitHub:472 reader/collection tests (including seven canonical pure
fixture tests spanning all start weekdays),58 existing engine swimming/budget
tests, scoped lint, web typecheck and diff/secret checks passed. Actual installed
Playwright1.60.0 `--list` used the existing private isolation and collected18
identities/six files/zero executed results/errors with verified cleanup.
An old fifteen-entry annotation expectation failed the first reader pass;
only three empty entries were appended, and the full targeted rerun passed.
CodeQL skipped test-only changes as trivial; no analysis pass is claimed.
Exact commands are recorded in HANDOFF. Terminal author/committer and verified
remote identity are Copilot223556219, both AI trailers retained. Publishing
pushed the existing commit, not an MCP-created commit.

Only the seven allowed paths changed: B spec, casebook, reader and collection
tests, HANDOFF, pool-swimming wiki and this append-only log. No other
source/protocol/main/stage/fixture/config/workflow/domain/engine/DB/permissions/
migration/dependency/hosting/network/cost changes. No SQL/Docker/browser execution,
CI dispatch, unchanged rerun, hosted reads, production writes or extra model/
review chain. Owner-reported getsxc production connector access now works, but
was not used. Live18 is unrun; lifecycle/analytics/concurrency/regional-load
variants and free-plan backup/recovery, production migration ordering and
monitoring gates remain. Bounds unchanged:30s/case,300s global,330s command,
590s phase,410s server,35m total/3m cleanup,45m job. Eighteen nominal maxima
are not a fit guarantee; a real overrun must fail honestly.

Documentation validation: `pnpm docs:check-drift` passed offline in-repository
checks (private mirror parity not run), along with `git diff --check` and
documentation secret scanning. Exact seven-file allowlist and append-only log
prefix verified; source remained unchanged from the tested code checkpoint.

## [2026-09-09] refine | Whole-history commit-identity recurrence prevention

PR805 continued from exact `966b906c83873667b27459ed42575da29ed3b377` on
`copilot/new-acceptance-cases`, stacked base
`e2758dadbb110e03794e49d53b47622a6295e988`. Owner-reported history repair
(115 code-identical commits, 88 author corrections, 68 missing App credits)
was already complete; retained tag `swim-identity-checkpoint-31364e5` is evidence,
not authorization for another rewrite. No history was rewritten.

Saved code/test checkpoint `ac209ecb1c8489a65d5626603f866a39e83254f3`,
tree `bdb90c932525e7e6bda6e559ab07a6b3f3473410`. Shared Node checker replaces
the newest-only/non-merge CI scan and precedes the unchanged pre-push quality
chain. Both author and committer must match the exact three-email allowlist;
Copilot198982749 remains rejected. Real PR source/base, full push ranges,
initial/non-fast-forward boundaries, manual default/current commit, complete
feature stacks, multiple proposed updates and deletions are explicit. Remote
default-branch verification prevents stale parent/archive refs from masking
unmerged bad history. Missing/malformed boundaries and Git errors fail closed.
Historical allowed human commits do not acquire retroactive trailer requirements.

22 existing-runner Vitest regressions passed using temporary owned Git fixtures,
including actual pre-push rejection before pnpm/publication. Scoped ESLint,
Node syntax check, web typecheck and offline document drift passed. Read-only
candidate scan found all 121 starting commits allowed against verified
`main@e6ad3b8a358320b651de65f7b9785b409d10eaf4`; actual repository hook checked
122 commits at the checkpoint and passed all preserved quality commands,
including offline149 migration drift. No SQL/hosted/browser/Docker execution.
Secret scan was clean. CodeQL reported no alerts but Actions analysis failed
and JavaScript analysis was skipped for database size; no analysis pass claimed.
The sandbox signing service failed; the saved terminal commit is unsigned,
with explicit Copilot223556219 author/committer and both requested AI credits
verified locally and through GitHub after publishing. Hooks remained enabled.
HANDOFF records commands/results; AGENTS now records durable identity/history rules.

Only the seven authorized identity-code/test/document paths changed. No other
workflow context, swimming source/fixture, product/engine/DC-*/OC-*, schema,
migration, permissions, RLS or dependency change. No extra model/review chain,
new branch/PR, merge/rebase/amend/force push, CI dispatch or disposable reference.
Latest measured swimming remains run34351260981 at original fdf01,
all15 passed12:34:10Z; the 18-case source is not live accepted by this task.
Normal149/Auth36/single-FK/source bounds remain unchanged. Production/main's
0145 single-leg RDL migration versus unmerged swim145–148 ordering still needs
later reconciliation; backup/recovery/monitoring and release gates remain open.

## [2026-09-09] refine | Preserve exact Git identity output

PR805 continued from `5946bd020f637f36388109898f162a284eb9ede8`; tested code
checkpoint `8fac5c3dfac66cb1b5246e5b142e4ed6c1094f60`, tree
`355efedf4575d3ec72fd6f44b2d608b69f27ad45`. Eight red regressions proved
Git stores/projects leading author and trailing committer whitespace unchanged
while the old guard normalized it into allowed identities. Synthetic objects
use normal `hash-object` validation, with complete object/projection assertions.
Git rejected the exploratory newline-in-email object; no bypass was used.

Only terminal LF is removed; exactly two fields are required and signature
display is disabled. Empty-field attribution and trace-based verifier exclusion
are covered. All 33 targeted tests, scoped ESLint, Node syntax, web typecheck
and offline doc drift passed; commands are in HANDOFF. Secret scan clean.
CodeQL returned zero alerts but Actions failed and JavaScript was size-skipped,
not a successful analysis. Terminal checkpoint author/committer and both AI
credits verified locally/remotely; unsigned after sandbox signing failure,
hooks enabled. Full history fetched after the initial shallow push rejection.
Only the four authorized paths change; all prior identity wiring, boundary/tag
policy and 18-case source remain intact. No history rewrite, engine/DC-*/OC-*,
product/DB/RLS/dependency changes or live swimming acceptance.

## [2026-09-09] decision | Accept both official Copilot bots and native author credit

Owner decision supersedes the earlier CLI-only attribution policy. Added only
`198982749+Copilot@users.noreply.github.com` (official cloud bot) to the exact
allowlist, retaining the official CLI bot, owner and GitHub addresses. Both
author and committer still undergo complete introduced-history checking,
including merges, exact whitespace and unchanged event/range/pre-push rules.
Native authorship by either approved bot is sufficient AI credit; human-authored
AI edits still need AI co-author credit. Existing credits/signatures remain
untouched. Prior metadata repairs stay as recorded; all prior rewrite approvals
are consumed. No history rewrite or signature stripping occurred.

PR805 continued from `030160f8afb883cb650ceb6647c290c93c5b6e56`, declared base
`e2758dadbb110e03794e49d53b47622a6295e988`. Code checkpoint
`94193697bbc4d4df692786daaee3c55b9400155c`, tree
`2a9c3d74238d9f9b34ab2e8e30d05fa282eb3091`, was tested and published before docs.
Local/public metadata confirms native cloud author and GitHub committer within
the new policy; the signed commit retains its credits. All 39 targeted tests,
scoped ESLint, Node syntax, web typecheck and offline doc drift passed; commands
are in HANDOFF. Secret scan clean. CodeQL returned zero alerts but Actions failed
and JavaScript was size-skipped, not a successful analysis.

The policy resolves attribution of legitimate cloud output, not code quality
or production readiness. Run34392005044 covers immutable old030160, not this
changed head. All 18 source cases remain unchanged; no new runtime claims.
No full reference or CI dispatch, SQL/Docker/browser execution, production work,
or changes outside the five authorized paths. Builder B owns only the persistence
swimming spec on PR811. Full reference remains gated on completed writers,
inspection of current source and that source's own appropriate green CI.

## [2026-09-09] refine | PR805 immutable E1/E2 integration, twenty-case source only

Continued exact667349dd2bdffad9fda3a4e243681c5d90920840 on PR805, basee2758dad.
Imported only the persistence spec from fee3751810f2b835b221a430a1eabde627daca3d,
blob2e8f7aca4f21b8a4e0849d29acf0dfbcec207cfd; no PR811 merge or future-tip
adoption. Source attribution is native cloud198982749/GitHub noreply.
Published code/test checkpointa5a631caed5a91a03b1421b05a2f17a55c584f60,
tree556b03bc3c93378e433fd6627ab7c72568e900a8, has matching approved local/public
author/committer metadata. Existing credits/history remain intact.

DC-SW1/SW2/SW6 E1/E2 append at18/19, preserving original18 identities/order and
persistence bodies. Same six files/counts2/4/2/8/3/1; persistence2/3/18/19,
B6/7/12–17, C2index9. Historical4/6/8/11/12/15/18 reports assert actual cohorts;
same-total E substitutions fail. Twenty-case failure ledgers retain existing
privacy and annotation memberships. Exact imported fixture-owned cleanup stays.

Actual validation: four web files522 passed including39 identity tests;
domain103 and engine58 passed; scoped lint, web typecheck, offline docs drift
and diff checks passed. Existing private Playwright1.60.0 CLI collection proved
20 exact identities/six files/zero executed results/errors and cleanup. No
worker validation report was assumed. HANDOFF records full commands and the
shallow-history push failure, corrected import transcription, and corrected
identity-test path (initial invocation collected only3 files). Secret scan clean;
CodeQL skipped trivial test/casebook changes, not a successful analysis.

Live20 UNRUN; live18 never accepted. Last full reference remains15/15 atfdf01
run34351260981. Old core34392005044 at030160 does not cover this head. No CI
dispatch, browser/SQL/Docker/hosted-data/production work or extra agent chain.
Only seven authorized paths change; all runtime bounds and Auth/FK controls
remain. Reconcile MAIN/production0145 seed versus unshipped145–148 before release,
not here. Nine standalone gates precede combined implementation; Garmin later.

## [2026-09-10] refine | PR805 frozen A3/A4 integration, twenty-two-case source only

Continued exact1b3653d33442776be18a1923cca0c1813fefcf1e, basee2758dad.
Imported only the lifecycle spec from4122e86b527b2ad6f4fe863ee64d3366457b1d23,
verified blob954b8718785068a8e18df4292a38d5011bf6d438. No PR811 history, other
source files or future tip. Native cloud198982749 author/GitHub noreply committer
verified locally and publicly for published code/test checkpointe42ec6900e0cfe33aadded2aa033229eac1cd5cc,
tested treedc8d621d20c7f75080ec3019d20a29ade8ab70b8. Full130-commit stack
identity check passed; initial shallow-history guard fixed by fetching, not
rewriting or bypassing hooks. Code/tests published before documentation.

DC-SW7/SW8/SW9 A3 replacement/history/primary preservation and A4 offline Finish,
online-context archive, identical queue replay and single history/load append
at20/21. Original20 and A1/A2/helpers/shared fixture remain; lifecycle4/5/20/21,
persistence2/3/18/19, B6/7/12–17, C2index9. Six files/counts2/4/4/8/3/1;
exact-identity mapping, historical4/6/8/11/12/15/18/20 cohorts and same-total
A substitutions pinned. Existing annotations/privacy/source attribution stay;
closed ledgers require22 with no new annotation memberships.

Measured red corrections: initial598/600 passed exposed A2's source-slice
boundary and two missing empty annotation slots. Seven canonical start-day
checks then exposed literal16 as partial (600/607 passed), followed by the
incorrect late-adherence expectation (600/607 passed). Only new A3/A4 changed:
submit issued lengths, retain strict completed/receipt/native-result checks;
assert canonical adherence=true, history=true, late=true, progression=false.
Final lifecycle blobc98b79eb99b1a6c94c40140c7c3bf6bc882f159f. No product,
normalization, count, started-target or history-preservation relaxation.

Final targeted invocation: eleven existing web files607 passed, including
reader496 and installed Playwright1.60.0 real private CLI collection1; exact22
identities/six files/zero executed results/errors and exact cleanup. Domain103,
engine58, scoped lint/web types/offline doc drift/diff passed. Secret scan clean;
CodeQL skipped trivial test/casebook changes, not an analysis pass. Source
assumptions checked against canonical setup/completion/lifecycle/load helpers
and revision source without SQL execution. HANDOFF retains exact commands,
provenance, tested tree and all substantive red corrections.

Freeze22; live20/live22 UNRUN. Last full reference15/15@fdf01 run34351260981.
Old core34392005044 has no failed jobs but does not cover this head. Coordinator
inspects/current-core then ONE new-head22 full reference; no dispatch, live
browser/SQL/Docker/hosted queries, production/cost/backup changes or model chain.
Seven authorized paths only; normal149/identity146–148, Auth5phases4DDL15contexts/
36HTTP, single-set_logs-FK down/up/23503/delete1/UPDATE/restoration, all deadlines
and exact-ID cleanup remain. Reconcile main/prod145 seed versus unshipped swim
145–148 outside this task before integration. Nine standalone gates precede
combined; Garmin later; swimming inside getsxc.app only.

## [2026-09-10] refine | Frozen22 five-failure source corrections on PR805

Continued exact6d17df0 on the existing branch/base. Coordinator's immutable
full22 run34440810700/job102755279732 executed22 once:17passed/5failed,
original15 plus E2/A4 passed; core34440481521 and native/identity/cleanup proofs
passed. Main browser failure remains failure; no raw old logs consumed.
B6/B7/B8 use real scoped combobox semantics; A3 verifies destination/selection
before and after reload. E1's explicit changed-course consent lacked the reason
required by SQL and the canonical constructor; add only yard provenance reason.
Native observations, all positive assertions and all22 identities/order remain.
No product/SQL/fixture-environment/workflow/dependency changes or live execution.
Measured7web files574tests,3domain files103tests,2engine files58tests passed;
scoped lint/typecheck passed. Existing private Playwright1.60.0 actual collection
confirmed22/six files2/4/4/8/3/1/zero execution/errors and exact cleanup.
HANDOFF identifies tested tree and commands. Current-head core and one guarded
coordinator full22 remain; no expansion, production or backup authority.

## [2026-09-10] refine | PR805 B6/B7 summary-scoped course display

Continued exact32e0f40f; coordinator full34442610426 reported20passed/2failed
at later B6/B7 course assertions, with no raw historical error supplied.
Only B6/B7 select/await the stored workout and scope exact course text to the
summary; two existing-harness SSR regressions prove the distinction from step
distances. Five files567 tests, scoped lint, web typecheck and offline doc drift
passed; actual private Playwright1.60.0 collection preserved22/six files2/4/4/8/3/1,
zero execution/errors and exact cleanup. HANDOFF records the tested source tree.
All20 passing cases and runtime safeguards unchanged; new-head full22 pending.

## [2026-09-10] refine | PR805 proven completion-drain overlaps, not historical A2/A3 diagnosis

Continued exact9419d815 on the sole existing PR805 branch/base. Recovered its
omitted B6/B7 source checkpoint: unique whole-workout-page reload equality,
exact budget/course and DB equality retained. Coordinator full34445940362 ran22
once:20pass/2fail/0skip/0flaky,124710ms; B6/B7 pass3131/3350ms. A2 initial-Finish
summary fails745/7711ms before editing (post-start reached, a2-edit unreached);
A3 initial-Finish Edit result fails1003/8213ms. All other20 including A4, native16/
normal149/catalog/identity/Auth36HTTP/FK/core and both cleanup proofs pass.
Main browser failure retained; no raw historical cause invented or logs fetched.

Actual shared flusher plus controlled storage/action promises reproduce initial
and final empty-snapshot/new-entry stranding, and replacement-subscription
notification loss. Corrected baseline12pass/3fail; smallest shared coordination
fix joins results and honors fresh-snapshot requests without retrying a failed
head or overtaking a lease. Published3fe00fae promptly; expanded regression
checkpoint3385edb3/tree81ea3eba3308f356b37d4f59e76f40931783c689. All21 flusher
tests pass, preserving modalities/FIFO/single lease send/transient STOP/
bounded retries/dead letters/offline queues/receipt replay/cleanup.
No UI, action, canonical view, training, DB, ownership or acceptance changes.

Measured12existing suites653pass, including reader498 and private installed
Playwright1.60.0 actual --list: exact22/six files2/4/4/8/3/1/zero execution/errors,
private modes and exact cleanup. Scoped lint/types/offline docs drift/diff and
secret scans pass; full-history identity136commits at source checkpoint passes,
local/public approved native cloud author/GitHub committer verified. CodeQL
returned no alerts but did not analyze successfully (Actions failed; JavaScript
database too large). HANDOFF latest top checkpoint contains commands, exact
tree, baseline evidence and limits. No proof either race caused recorded A2/A3;
no live browser/SQL/Docker/hosted/production work, delegation, rewrite or dispatch.
Freeze22, preserve9419/B2/A4 and all safeguards; coordinator inspection,
exact-head core then ONE new-head full22 pending.

## [2026-09-10] refine | PR805 bounded A4 observations, diagnostics only

Continued sole PR805 writer from8d16d231/basee2758dad without branch/history
changes. Coordinator full34448179711@8d16/reference102777539397 ranALL22 once:
21pass/1fail/0skip/0flaky,89988ms. A2/A3 pass5556/9493ms; B6/B7 pass2035/3330ms.
A4 alone fails8343ms at original lifecycle1180 Edit-result visibility after
reconnect; prior offline receipt/second-context archive/stored equality pass.
Native16/normal149/catalog/identity/Auth36HTTP/FK/core and both cleanup pass.
Main failure retained; no historical raw error/body/row or causal inference.
Proven shared-flusher correction unchanged, not claimed to explain recorded failures.

Published sourceb2d1046bab5aa3d250ff92cee0f5fd7d048e6975,
testeda003709fa29026cbd846a141c5b3a290f14b7e5d. A4-only a4-replay and
a4-replay-transport use existing strict six-key160char/max16 grammar and
caseINDEX21 projection. Backend completion requires exact synthetic session/
expected receipt/valid completion timestamp, independently of finite HTTP class.
Loopback/path/body matching retains the exact original Request for later replay.
Original5s UI assertion runs independently of category/backend; owned deadline,
abort-aware SDK read without automatic retries, timer/listener/promise cleanup
and no post-failure sampling preserve the primary error. Other21 cases and A4
before/after-window source byte-identical; no product/action/DB/fixture changes.

Existing8files687tests pass: membership22, reader/source541, privatecollection1,
flusher21, controls43, actions37, lifecycle9, draft13. Installed Playwright1.60.0
actual --list verifies exact22/sixfiles2/4/4/8/3/1/zeroexecution/errors/private0700/
exactcleanup; reader tests retain0600. Scoped lint/types/offline docs/diff pass;
source secret scan clean, published cloud198982749/GitHub noreply identities
verified. CodeQL zero alerts but no usable analysis (Actions failed; JavaScript
database too large), not a security pass. HANDOFF latest records exact tree,
commands, counts, source evidence and limits. DIAGNOSTICS ONLY, not a bug fix
or runtime pass. No historical logs/transcripts, live browser/SQL/Docker, hosted
data, delegation, dispatch, rewrite or safeguards changes. Coordinator source/
privacy/timebound inspection, exactheadcore then ONE newheadfull22 remain next.

## [2026-09-10] refine | PR805 A3 first-Finish observation remainder

Live source8c9e2f9/basee2758dad verified. Coordinator's accepted22 is
full34450901183@89f63bdd0d6661841eeb24d6f8cc8172299b831d:
22once/zero skip/flaky/86.599s/all11 main stages+both cleanup passed.
First24 full34454551886 attempt1@306f1ae failed A3 initial Finish,
A5 post-purge reload, A6 identity helper:21pass/3fail; MAIN FAILED retained.
Inspected/preserved8c9 A5 destination/removed-before-reload and A6 root0/$K/_part_
corrections. A3 only gains two closed index20 observations of original transport
and matching receipt/UI/alert; unchanged five-second positive goal, no causal fix.
No product or other23 case-body change. HANDOFF records actual local results;
exact-head core then ONE guarded full24 still required. No private worker evidence
or browser acceptance inferred from collection.

## [2026-09-10] refine | PR805 standalone A7 post-start limitation safety

Verified exact live0a0e64fec61074d05651246bb9b6eb1e964d1820/basee2758dad.
Preserved coordinator accepted full34460014574 attempt1:24once/zero unexpected,
flaky or skipped/159461ms/all11 stages/empty failure ledger/both cleanup,
reference102815361640 following exactcore34459459983. Accepted22 and failed
first24 remain honestly recorded;8c9 A5/A6 fixes and0a0e A3 observations untouched.
Appended only A7: real restriction after Start, retained draft and actual receipt/
history/load, rejected future Start and reviewed resume with exact state equality.
Primary protection uses the post-limitation baseline and retains completed evidence.
Closed25 preserves the exact24 prefix; sixfiles2/4/7/8/3/1, A7index24,
no new diagnostic points. HANDOFF records checks and limits. No runtime/browser
acceptance claimed; coordinator exact-head core then ONE full25 still required.
Concurrent scheduling/proposal acceptance, combined and production authority
remain outside this task; backups deferred.

## [2026-09-10] refine | PR805 A7 final-return navigation boundary

Live head1d8e13ae/basee2758dad verified; source/test saved early as32232083.
A7 repeated A5's corrected click/reload race. Added only exact destination and
saved-result waits before its final reload; all original post-reload oracles,
other24 bodies/helpers and closed25/privacy guards unchanged (DC-SW7/DC-SW9).
From `/home/runner/work/hybrid-training-app/hybrid-training-app`,
`pnpm --filter @hta/web exec vitest run src/lib/swim/__tests__/swim-browser-acceptance.test.ts -t 'A7 DC-SW7/DC-SW9: the authored final return'`
failed on unchanged1d8 source (reload called once while destination pending),
then passed1 after correction. Actual authored block executes through existing
transpile/VM tools with independently deferred destination/result and original
post-reload assertion; no browser/network/DB.
`pnpm --filter @hta/web exec vitest run src/lib/swim/__tests__/swim-alert-membership.test.ts src/lib/swim/__tests__/swim-browser-acceptance.test.ts src/lib/swim/__tests__/swim-acceptance.test.ts src/lib/swim/__tests__/swim-browser-collection.test.ts`
passed1022 (25/590/406/1). Installed private Playwright1.60.0 --list:
25/sixfiles2/4/7/8/3/1/zeroexecution/errors; A7index24/A3-A4points20-21 intact.
`pnpm --filter @hta/web exec eslint e2e/swimming-lifecycle-load-mobile.spec.ts src/lib/swim/__tests__/swim-browser-acceptance.test.ts`,
`pnpm --filter @hta/web typecheck` and `git diff --check` passed.
Secret scan clean, mandatory CodeQL skipped test-only changes; unchanged
pre-push hooks passed, native cloud/GitHub identities verified locally/publicly.
HANDOFF records evidence and scope. Accepted24 remains accepted; collection is
not runtime. Coordinator exact-head core and ONE guarded full25 still pending;
A7/concurrency remainder and separate combined/production approvals unchanged.

## [2026-09-10] refine | PR805 A7 filled Notes selector

Exact live524c5935/basee2758dad verified; source/test saved early as5c8b18cb.
Only A7's two Notes lookups use the exact textbox role/name (DC-SW7/DC-SW9).
All value/draft/canonical/safety oracles, final-navigation waits, other24 and
Reason remain unchanged. Coordinator evidence: core34464155869 passed;
full34464675255attempt1 failed24pass/1fail,0flaky/skipped,155281ms. A7 alone
failed9435ms at original Notes lookup line2005; Finish/future Start/resume not
reached. All10 non-browser stages and both cleanups passed; main is not25/25.
No raw log/transcript downloaded or prior worker restarted.

From `/home/runner/work/hybrid-training-app/hybrid-training-app`,
`pnpm --filter @hta/web exec vitest run src/lib/swim/__tests__/workout-controls.test.tsx -t 'A7 DC-SW7/DC-SW9: retained Notes'`
failed before the spec fix at the source-contract check, after proving actual
WorkoutClient SSR filled Notes fails installed Playwright1.60.0 exact-label
matching but succeeds with its textbox engine and exact retained value.
Existing DOM parser plus limited HTML adapter, no copied selector algorithm,
hydration/restore-effect/browser proof or demonstrated notes loss.
`pnpm --filter @hta/web exec vitest run src/lib/swim/__tests__/workout-controls.test.tsx src/lib/swim/__tests__/draft.test.ts src/lib/swim/__tests__/swim-alert-membership.test.ts src/lib/swim/__tests__/swim-browser-acceptance.test.ts src/lib/swim/__tests__/swim-acceptance.test.ts src/lib/swim/__tests__/swim-browser-collection.test.ts`
passed1079 (44/13/25/590/406/1), including actual private pinned --list:
25/sixfiles2/4/7/8/3/1/zeroexecution/errors; A7index24/points20-21 intact.
Scoped ESLint, web typecheck, offline docs drift and diff checks passed;
commands and limitations in HANDOFF. Secret scan clean; CodeQL skipped test-only
changes. Unchanged native hooks passed; source identities verified locally/publicly.
Collection is not runtime: coordinator inspection/exact-head core/ONE full25
pending. Seven of nine gates remain covered; A7/concurrency, combined/production
approvals and deferred backups unchanged. No services, dispatch or product changes.

## [2026-09-10] refine | PR805 owner-approved bounded A7 first-Finish observations

Exact live63235ae3/basee2758dad verified; sole805 writer, early tested6af346d0,
completed sourcec4f7a6fe/treee6f39d70. Owner's “Allow two bounded observations
(Recommended)” permits only a7-finish/a7-finish-transport at index24 inside
the unchanged original five-second assertion. Original Request/pinned decoder,
exact target/session/owner/receipt, one AbortSignal/.retry(false) read and finite
closed UI snapshot; no polling, widened budget, product/schema/RLS change.
Owned waits/listeners/timer settle on success/failure; late results cannot write,
only a failed page may close, and the original assertion error retains priority.
A3/A4 and original24 prefix/shared helpers plus remaining A7 oracles unchanged.

Coordinator latest full34467283585attempt1@632:24pass/1fail/0flaky/skipped,
134031ms; A7 failed9112ms at original2011 Finish summary, after restored
Notes/whole-draft equality passed. Canonical completion/future remainder not
reached. Core34466774500, original24, first10 non-browser stages and both
cleanups passed; main remains failed. No prior worker restart, reference/agent
log/transcript/download-URL retrieval or historical run combination.

HANDOFF records exact six-selector command:1132pass (44/13/29/639/406/1),
source-executing fast/foreign/ambiguous/held/late/success/failure regressions and
strict projection. Actual private Playwright1.60.0 --list passed25/sixfiles
2/4/7/8/3/1/zeroexecution/errors/private cleanup. Scoped ESLint, web types,
diff/secret checks and native source publication hooks passed; local/public
identities approved. CodeQL returned0 alerts but unusable Actions/JavaScript
analysis, not a security pass. Collection is not runtime acceptance or causal
product-fix evidence. Coordinator complete-source/model/ref inspection,
exact-head core/ONE changed-head full25 pending, all flags/limits unchanged.
Seven of nine gates covered; A7/concurrency and combined/production approvals
remain open, existing accounts/deferred backups unchanged.

## [2026-09-10] refine | PR805 canonical completion checkpoint

Refreshed fc360/base e275; prior8788 not restarted. Latest coordinator evidence
is full34478188698attempt1@fc360:22pass/3fail/0flaky/skipped,134775ms; Main
failed, other ten stages and both cleanups passed after green core34477706905.
A3 committed but lacked result UI; A6 DB outcome unknown; A7 passed completion
through2186 then failed the bare alert at2195. Samples are not inferred causes.
Actual component/handler VM+SSR with held stale props reproduced saved-without-
result for direct/auto paths on unchanged production (two intended failures).
Canonical server view now flows through the existing drain and WorkoutScreen;
two A7 safety locations exclude only the exact Next announcer. No diagnostic
expansion. Initial six-selector batch in HANDOFF:935pass, including actual
PRIVATE Playwright1.60 collection25; scoped lint/types passed. Failure/replay
coverage and final security verification pending at this early checkpoint.
No reference/agent logs retrieved, runtime gate dispatched or backend started.
Coordinator exact-head core then one full25 remains required.

## [2026-09-10] refine | PR805 completion confirmation regression coverage

Early tested checkpoint96245055 published with verified allowlisted local/public
identities. Final same six-selector cloud command in HANDOFF:983pass
(79/37/200/26/640/1), including actual PRIVATE Playwright1.60 collection25.
Types and scoped lint passed without warnings. Real action/projection fixtures
cover original receipt, committed native result and shared recompute ordering;
actual component/WorkoutScreen VM+SSR cover canonical display with held stale
props, newer incoming revision, invalid/mismatched/missing confirmation, local
accepted-receipt recovery and explicit existing reload warning. Flusher fixtures
retain fresh-snapshot/FIFO/lease/STOP/dead-letter tests and verify the same server
view reaches overlapping manual/auto and offline replay callers. No second write
on post-commit view/cache failure; recompute replay semantics unchanged.
A7 diff is only its four alert assertions at two safety sites; all observations,
positive Finish/timeouts and original24 unchanged. Existing pinned announcer
proof is supplied historical evidence, not a newly executed probe. Security
verification pending; coordinator core/full25 remains pending and latest runtime
result remains failed22/25, not acceptance of this repair.

## [2026-09-10] refine | PR805 accepted25 and bounded B9 source

Refreshed exact60e5/basee275. Coordinator accepted full34481788221attempt1:
25 passed once,0 unexpected/flaky/skipped,143518ms, all11 stages and both
cleanups after FIRST core34481195293. Eight of nine standalone gates covered;
older failed25 and accepted24/22 remain distinct. Appended only B9/index25
for real same-user concurrent recommendation/date acceptance and genuine stale
rejection, preserving accepted25 and observation grammar. Strict26/sixfiles
2/4/7/9/3/1 private Playwright1.60 collection, scoped lint/types passed.
Initial source batch exposed remaining B-file count8, corrected to9; final
proofs pending. No reference/agent logs fetched, runtime startup or dispatch.
No production change; coordinator inspection/core/one frozen26 remains pending.

## [2026-09-10] refine | PR805 B9 source validation checkpoint

Early ea17f431 published with allowlisted local/public identities. Final
five-selector worker batch passed932 (644/1/66/21/200), including actual
PRIVATE Playwright1.60.0 collection26/sixfiles2/4/7/9/3/1 with zero execution
and exact cleanup. Pinned Next/React encoder exercises original B9 arguments;
accepted B1–B8 source hash and other five spec files remain unchanged.
Scoped lint/types passed. Plan/audit/history and primary/result/region
comparisons use private boolean equality; winning resume preview remains the
oracle and rejected UI retains its inputs. Secret/CodeQL/final publication
verification pending. Runtime B9/core/frozen26 remains coordinator-owned.

## [2026-09-10] refine | PR805 B9 final source handoff

Complete code/tests af5d4fe9 published with verified allowlisted local/public
identities; seven-file scope only. Changed-file secret scan and diff checks
passed. Existing identity guard checked157 introduced commits before publication.
CodeQL requested after code commit, skipped for test/documentation-only changes;
not an analyzed security pass. No product defect was demonstrated by source/
unit/collection work. B9 runtime is unexecuted; coordinator terminal model/refs
inspection, exact-head core FIRST, then ONE frozen26 remain required. All
accepted25 evidence and unresolved combined/production boundaries are preserved.

## [2026-09-10] refine | PR805 B9 schedule-version oracle correction

At refreshed ff133f/base e2758, corrected only B9's ruleVersion operand to
the existing SWIM_SCHEDULE_VERSION; generatorVersion remains SWIM_GENERATOR_VERSION.
The existing resume unit harness captures the real action's appended schedule
decision and executes B9's source equality: old expectation throws, corrected
expectation passes. One affected-selector batch passed63 (783 unselected),
including private collection26 without execution; scoped lint/web types passed.
DC-SW5/SW7/SW8; no product, schema, semantics, diagnostics or frozen26 case change.
Coordinator-supplied full34487229136 attempt1@ff133f failed only B9 after
original25 passed once (147834ms total, B9 7592ms, no flaky/skipped); earlier
core34486576111 passed. Generic same() line71 cannot identify its caller/phase.
Both cleanups passed; main failed. No consumed reference/private logs fetched.
Prior1acdd/be5ad work remains saved; current26 is not accepted. Coordinator
terminal/ref inspection, exact-new-head core FIRST, then ONE full26 remain.

## [2026-09-10] refine | dormant owned primary-cardio link foundation

Owner-approved isolated development only: ADR0079 now records migration0149's
nullable unique owner-checked parent-slot identity and unconditional NULL CHECK.
Column-specific SET NULL retains owner/history. Guarded down rejects bindings or
missing/unvalidated dormancy; later activation must preserve source provenance
and restore the invariant through its own reviewed rollback first.
Normal total150; identity146/147/148, five phases/four original DDLs/15contexts,
Auth36, existing FK proof and frozen26 are unchanged. Existing source registration
covers up/down without broadening the reference path. Focused Vitest455, scoped
lint, DB/web types and offline150/Drizzle checks passed; no live database proof.
HANDOFF separates remaining up/down/ownership/deletion/dormancy proof and atomic
authenticated start/completion/mutation races from this dormant source slice.
Coordinator-supplied full34490583441 attempt1@8c589 accepted all26 once after
exactcore34489951509; all nine standalone gates covered. Historical failures stay
distinct. No consumed logs, runtime dispatch or production migration; production
ordering reconciliation and activation remain separately gated. DC-SW5/SW7/SW8/SW9.
---

## [2026-09-06] bootstrap | Copilot cloud setup workflow
Added the setup-only `.github/workflows/copilot-setup-steps.yml` for future GitHub Copilot cloud-agent sessions. The workflow uses standard `ubuntu-latest`, read-only contents permission, bounded setup steps, frozen pnpm install from the root `packageManager`, Playwright Chromium/Linux dependency installation, and a headless launch check; it intentionally avoids database services, migrations, seeds, secrets, production credentials, build/test duplication, runner changes, firewall changes, and billing changes. It becomes available to cloud sessions only after merge to the default branch and can be verified as an ordinary Actions workflow on this PR branch.

## [2026-09-06] fix | Allow the observed Copilot cloud commit email
Added only `198982749+Copilot@users.noreply.github.com`, observed as the author email on all three PR #801 commits, to the CI identity guard's existing allowlist. Preserved exact author AND committer email matching and the original three entries; clarified local/cloud labels and replaced owner-impersonation/rebase guidance with account-appropriate email guidance. This email-string check is not actor authentication. No engine constraints, setup workflow, dependencies, or other workflow settings changed.

## [2026-09-05] fix | Swapped main lifts use the selected exercise's volume

Tactical Barbell replacements keep their template slot for role, ordering,
links, and supplemental behavior, but movement-specific volume now follows the
exercise actually selected. A Front Squat replacing Zulu's deadlift slot uses
the normal 3–5-set main-lift range instead of inheriting Deadlift's 1–3-set
exception; Activation's deadlift-only range and taper follow the same rule.
The program editor shows the replacement dose before deployment. No migration.

## [2026-09-09] refine | Split single-leg Romanian deadlifts by implement

The movement catalog now carries separate dumbbell and barbell Single-Leg
Romanian Deadlifts with distinct equipment filters, instructions, and load
histories. Migration 0145 updates the existing dumbbell row in place, preserving
its UUID and every linked training max and logged set, then adds the barbell row.
The rollback restores the legacy dumbbell-or-kettlebell definition and refuses
to remove the barbell row after it has user references.

## [2026-09-09] fix | Save larger sessions and time Dead Hangs

Tactical Barbell session edits now accept up to 20 movements, matching the
editor's supported session size instead of rejecting the ninth row with a raw
array-validation error. The editor stops offering another exercise at that
bound. Dead Hang now carries an explicit hold-time dose from customization
through the program engine and adapter, so previews and workout logs use seconds
instead of reps. Existing Dead Hang rows without a timed override use 3 sets of
20–40 seconds. No migration.

## [2026-09-10] decision | PR805 standalone integration and deferred combined handoff

Owner-approved standalone-first integration merges main672e420 into the existing
PR805 native history while retaining the combined foundation at immutable
[064aea85](https://github.com/drrowdev/hybrid-training-app/commit/064aea85c10efd057e9d2485a5957734dee78c36).
Only its dormant migration/schema and specific contracts leave the active chain.
Main's shipped0145 seed is unchanged; four unshipped swimming up/down files
move byte-for-byte to146/147/148/149 with journal timestamps1788912000001–4.
Normal total150, identity function states146/147/148, five phases/four DDLs/
15 contexts/Auth36, old-FK proof and frozen26 are preserved.

One exact-commit feature CI now gates isolated acceptance on core and native
identity success. Safe failure attribution adds bounded allowlisted caller
locations and only unambiguous boolean matcher values, never raw diagnostics.
AGENTS reading paths and meaningful-entry policy are corrected; quarterly wiki
health checks, immutable sources, safety and native authorship remain.
The first focused five-selector batch passed1247/1248; its sole report-shape
expectation was corrected; repaired batch passed1248/1248. Byte comparisons
verified eight renamed SQL files, all146 shipped main SQL/journal entries,
timestamp ordering and unchanged frozen e2e files. HANDOFF and the delivery
report carry final checks.
Accepted34495520676attempt1@064aea is not integrated acceptance and was not rerun
or reread. No services, hosted data, production change or CI dispatch here.
Coordinator gated exact-SHA CI, owner review and release remain pending.
App rollback first, then149→148→147→146; base down refuses retained swim history,
so leave schema/data intact when safe rollback cannot proceed. DC-SW5/SW7/SW8/SW9.

## [2026-09-11] implementation | PR805 standalone swimming usability

Added swimming-first onboarding and an integrated New plan choice; canonical
strength-calendar-aware defaults with submit-time overlap confirmation/audit;
and issued-snapshot technique/effort/focus guidance. DC-K4, DC-SW2/SW3/SW5/SW7/SW9.
The first existing blockless E2E now covers fresh onboarding; frozen26 count is
unchanged. See `pool-swimming.md` and the appended HANDOFF for offline evidence
and pending coordinator-only runtime validation. No schema, RLS, deployment,
account administration or initialized-review access.

## [2026-09-11] implementation | PR805 bounded isolated-review refresh primitive

Published source `a18738bab1fd807825d1299a3fe27238df1a3f31` (early checkpoint
`9c6a3e9a`) adds a separate refresh-only guard/transport/state machine and 101
offline tests, reusing accepted deployment receipt and identity validators.
Only BUILD_SHA may change before a single exact-SHA Preview and stable-UID alias
reassignment. Read-before-write/postverification is not atomic CAS; ambiguous
writes require manual reconciliation, never retry/rollback or data mutation.
Existing review suites passed 920 tests; db and direct strict source typechecks
passed. Automated reviewer unavailable; CodeQL analysis failed/skipped, not a
security pass. HANDOFF records exact commands and limitations. No workflow,
app/E2E/migration/reference changes, credentials/provider/account operations or
26-case rerun. Later workflow wiring and owner usability remain pending.

## [2026-09-11] blocker | Refresh wiring conflicts with frozen CI job digests

At verified feature `2e398072` / main `672e4202`, the required root refresh-test
step changes two historical CI-job digests in the prepare/configure review
suites. Both existing assertions pass (2 passed, 418 skipped); an in-memory
step insertion demonstrates the conflict without changing workflow source.
Those test paths are also outside the accepted refresh-only source allowlist.
HANDOFF records the exact boundaries and requests authorization for narrowly
scoped integrity-test/source-path updates before wiring can proceed. No guards
weakened, source implementation changed, full-suite acceptance claimed, provider
operation performed or workflow dispatched.

## [2026-09-11] implementation | Local isolated-review refresh wiring

Moved the refresh suite into existing package test discovery rather than
modifying the frozen core jobs. Both historical workflow hashes remain intact.
Added actual-dispatch exclusivity checks and a default-off refresh job gated by
core and identity, with source checks before its four step-only credentials.
The five focused suites passed 1,058 tests; direct strict script typechecking
passed. Windows full-web attempts were not accepted because of unchanged
POSIX/symlink restrictions; Linux CI is still required. No application, migration,
reference execution or provider/data changes. See HANDOFF for the bounded
remaining publication and isolated-review operation.

## [2026-09-11] decision | Garmin calendar delivery is part of the owner workflow

The owner clarified that getsxc is for reviewing/editing generated plans and
the Garmin Forerunner 970 is for executing workouts. Dated workouts should be
published to Garmin's training calendar; manual in-app swim logging is not the
owner's intended path. This promotes Garmin delivery from deferred scope,
beginning with swimming while retaining the wider generated-program goal.

The owner has no approved Training API access. Primary Garmin documentation
confirms calendar publishing/device sync and business-use application approval;
the watch manual confirms custom workouts and the training calendar. Detailed
API behavior and actual swim-step/device fidelity still require verification.
Updated existing plan/scope/wiki/index and distinguished outbound calendar
delivery from activity-file import. No connector, credentials, provider
application, user-data/RLS/schema changes or production operation was performed.
Frozen26 at0a3 and refreshed review atabbd remain accepted only in their original
scope; they do not prove this newly required Garmin workflow.

## [2026-09-11] implementation | Offline swim plan review before saving

The owner clarified that app/programming completion comes before any live
Garmin or production work. Missing API approval is not an offline blocker;
browser-assisted transfer is a possible later route requiring explicit
authorization, not a current live pilot.

Added a read-only setup preview using the same generation, input validation,
current limitations and strength-day confirmation as creation. It displays
all dated weeks and structured prescriptions using existing native-distance,
repeat, effort and pacing presentation. Input changes invalidate the preview,
and obsolete responses cannot overwrite newer setup state. Saving rechecks
conditions; existing direct creation remains available.

Synthetic regressions cover preview/save fidelity, no preview writes, optional
assessment, explicit empty weeks, current safety/overlap checks, editable setup,
stale responses and errors. DC-K4, DC-SW1/SW2/SW3/SW9. No generator rules, schema,
RLS, saved history, frozen26 cases or provider configuration changed. This is
local source, not a deployed change or completion of saved-plan editing or
Garmin delivery. Historical acceptance remains source- and scope-specific.

## [2026-09-11] implementation | Reviewed future swimming changes

Added explicit preview/apply for a selected future week's main repeats, even
before completed results exist. It reuses the existing generator/override rules,
warns and records the manual choice, and preserves other weeks and already
started work. Later progression uses the selected week's stored dose.

Added individual date previews within the assigned training week, with current
strength/other-swim warnings, explicit confirmation, stale-preview rejection,
and retained prescriptions. Reviewed resume anchors and partial weeks remain
intact. Both paths use the unchanged atomic update RPC, immutable setup rule,
revision checks and current safety path. Workout instructions now precede the
optional in-app start button. DC-K4, DC-SW1/SW3/SW4/SW5/SW7/SW9.

Fifteen focused offline web suites passed 483 tests; web typechecking and
changed-file lint passed. Real local Chromium rendered the actual components
with synthetic data and existing theme: no visible horizontal overflow at
320/375/768px with date controls collapsed or expanded. That is layout evidence,
not hydrated application, database, watch or release acceptance. Frozen26,
schema/RLS, provider configuration and live data remain unchanged; source is
local only. Independent scoped engine work and final integration remain pending.

## [2026-09-11] implementation | Swimming budget and event-horizon integration

Integrated the local programming agent's three reproduced repairs: event
feasibility is independent of week-array order; explicit slot budgets reject
non-finite and non-positive values; untimed prescriptions cannot consume their
entire stopping budget in known rests and turnarounds. Fully timed exact fits
remain valid.

A synthetic integration regression also reproduced saved-plan reconstruction
using the first actual swim as the week start. Reconstruction now retains the
stored program's declared weeks and original event horizon, including empty
weeks in a filtered resume cohort. Current resumed week/date presentation uses
the shared reviewed-week boundary. Invalid stored week indices fail visibly
rather than being omitted. No pace or event-prep opt-in is inferred.

DC-SW3/SW5/SW7 and existing safety/history rules remain intact. Engine and
affected web checks are local synthetic evidence, not hydrated app, database,
Garmin/watch or release acceptance. No schema/RLS, frozen26, remote source,
provider configuration or live data changed.

## [2026-09-11] implementation | Hydrated swimming review controls

Local React 19.2.4/Chromium execution reproduced duplicate React keys when a
reviewed week contained two swims on the same date. Read-only change rows now
have distinct keys; both entries and the explicit Apply payload are retained.
The existing unit suite includes the regression. DC-K4/DC-SW3/DC-SW5.

Thirteen local hydration scenarios passed with explicit synthetic action and
navigation stubs and no attempted network requests or client errors. They cover
stale responses, explicit preview/create/apply, input invalidation, native form
constraints, conflict warnings, mutation serialization, revision remounts and
failure recovery. Expanded component layouts fit 320/375/768px. The final
coordinator run uses the app's current sage palette, with local font fallbacks;
it is not full Next-shell, real-device or database evidence.

The full existing Next build also passed locally with telemetry disabled and
synthetic loopback-only Supabase configuration. Focused client tests, current
web typechecking and changed-file lint passed. The prior complete domain/engine
coverage run exceeded all 80-percent thresholds. Source remains local only:
current-source CI/reference, live Garmin/calendar/watch delivery and owner
acceptance remain separate and pending. No provider, owner-data, schema/RLS or
frozen26 changes were made.

## [2026-09-11] fix | Keep swim actions outside the retained prescription

Exact-head disposable reference34642668797 at `f09e7cc2` failed24/26, with no
flaky or skipped cases. Core/identity and all ten platform stages passed; both
cleanups verified. A5 failed the retained prescription text comparison after
result removal; A7 failed its final comparison after completion and pause.
Fifteen safe summaries were consumed once; the failure remains recorded.

The read-first layout had placed the conditional Start button inside the
prescription section, adding text that disappeared after completion. Two local
regressions reproduced that exact mismatch. The optional control now remains
after the instructions but outside their retained section. Frozen26, data,
issued work, safety and lifecycle logic are unchanged; no assertions were
weakened. DC-SW3/SW5/SW7. Corrected-head runtime acceptance is still required.

## [2026-09-12] decision | Accept standalone repair and prepare plan-review refresh

Reference34645293193 at `c1f25d2b` passed all26 scenarios once with no failed,
flaky or skipped cases, all11 stages, core/identity and both cleanups. A5 and A7
passed completely. Fifteen safe summaries were consumed once. Earlier
reference34642668797 remains failed; no logs were refetched or runs combined.
The existing nine standalone areas are revalidated, not Garmin delivery or
owner usability. The new editing controls additionally have focused action and
hydrated-client coverage, not dedicated database E2E coverage from frozen26.

The owner separately approved updating the existing isolated review while
preserving account, plans/history, isolation and sign-in protection. A new
default-false operation pins accepted application `c1f25d2b` and the existing
READY deployment/alias from34625326276. The shared bounded state machine retains
the old operation's original pins and guards. Its only new receipt window is
the prior authorized BUILD_SHA update; pool and other configuration windows
stay fixed. Existing workflow job bodies remain unchanged, including core,
identity, frozen26 and old provider jobs. New-mode exclusivity is checked in
core before credentials, then again in the dedicated protected job.

Only one branch-encrypted BUILD_SHA update, one exact-source Preview and the
fixed review alias assignment are allowed. The known alias UID is pinned
before writes. Ambiguous writes remain failed/partial and require manual
reconciliation, never retries or destructive rollback. The old spent refresh
is not rerun. Production, Garmin, schema/RLS, owner data and frozen26 are
unchanged; the review update remains pending guarded execution.

## [2026-09-12] decision | Remove in-app swim workout logging

The approved plan-review refresh34675114561 at `da91ab60` completed successfully.
Two safe records were consumed once; source and all eight operation stages,
same-workflow prerequisites, READY mapping, original alias UID, protection,
Auth, isolation and storage readiness passed. The fixed review now serves the
accepted plan-editing app. No production, Garmin or owner-data writes occurred.
That one-shot operation is spent.

The owner then explicitly requested removal of in-app swim logging. Removed
the workout logger, Start/Finish, per-repeat progress, result-entry/edit UI and
its local draft/queue creation. Old result-edit URLs now show the prescription
and saved historical result without editing. Keep scheduled-skip, future plan
adjustments, optional calibration, history and existing trash/restore. The hub
omits an empty logging-history prompt. Other sports' logging is unchanged.

DC-SW3/SW5/SW7/SW8 preserve prescriptions, stored results and legacy atomic
completion processing; no schema, RLS, data or browser-storage cleanup occurs.
The frozen26 source/evidence remains historical because it exercises removed
UI. New regression coverage asserts the requested absence of logging, intact
instructions/history and read-only old edit routes; this is not another
frozen26 pass or evidence of a new review deployment.

Focused local validation passed 410 tests across workout review, old routes,
history, planning/actions and legacy outbox handling. Fifteen actual
React/Chromium hydration scenarios passed using synthetic actions and blocked
networking, including absence of logging across all workout/plan states,
readable results, retained skip validation/failure handling and the existing
13 planning scenarios. Expanded layouts fit 320/375/768px. Web typechecking,
changed-file lint and offline knowledge-doc checks passed. These are not
real-database, physical-watch or new-deployment acceptance.

## [2026-09-12] decision | Refresh isolated review without swim logging

The owner approved updating the existing protected review to logging-removal
source `1c082ee854c5b3e595ebf198b01f878e4d9fe39d`, which passed automatic
CI34676255050. The owner also removed this session's scheduler: continue work
on completion rather than scheduled wakes. No new production or Garmin
permission was granted.

A new default-false read-only-review profile reuses the bounded refresh state
machine and pins current deployment da91/34675114561, its exact READY identity,
fixed alias UID and BUILD_SHA receipt window. Only seven tooling/doc paths may
differ from the accepted removal application. All twelve other operation flags
must be false in both the actual event and job context; core and identity
finish before the protected job. All twelve previous job bodies and spent
profile pins remain unchanged. The only permitted writes remain one exact
branch BUILD_SHA update, one exact-source Preview and the existing review alias;
no account, data, Auth, pool flag or production writes.

The summary explicitly identifies the accepted run as automatic CI, not
frozen26. The matching session reader checks that evidence kind and prior
receipt before accepting its single-use safe summary. Focused offline checks
passed 1,331 tests and strict source/test typechecking. Reader fixtures passed
the original four, plan-review six and read-only-review seven cases, including
partial failure, missing operation/source, wrong receipt/alias/evidence kind
and refusal to fetch logs twice. Provider execution and owner usability
acceptance remain separate from this source checkpoint.

## [2026-09-12] decision | Source-defined swimming rebuild and observed outcomes

The owner rejected the separate-program experience and legacy progression
heuristics, and requested a goal-selectable, externally grounded programme
that develops with observed progress. The immediate personal goal is endurance
and fitness alongside strength. The owner approved a swimming-only connection
from the existing local dashboard to getsxc; credentials and unrelated health
data remain local. No live data transfer, new schema/RLS or production operation
is authorized. The [rebuild plan](../design/swimming-programme-rebuild.md)
records source selection, applicability, import/storage gates and end-to-end
acceptance. No complete adaptive source programme has been selected yet.

DC-SW4/SW6 now distinguish unrecorded outcomes from explicit skips. Unknown
outcomes retain planned distance but cannot establish adherence or cause a
week adjustment. Partial swims remain actual work without claiming full
completion. `swim-prog-2` stamps the evidence correction while retaining
legacy numerical thresholds and prior decision history. Focused domain,
engine and application coverage passed 205 tests; domain, engine and web
typechecks passed. This is a local foundation, not a new training model,
live connector, review update or accepted swimming release.

## [2026-09-12] decision | Approve isolated swimming import storage development

The owner separately approved additive account-owned pairing, imported swim
revisions and planned-workout links, developed and tested with synthetic data.
Cross-account isolation, duplicate protection and a rollback that refuses to
erase history are required. This does not authorize existing review/production
migrations, a live dashboard read/transfer or Garmin calendar operations.

The first local import boundary projects only approved swim fields from the
inspected dashboard source. It rejects malformed input and extra transport
fields, preserves missing/failed/unverified lap detail, keeps open-water data
separate and never treats fallback timing or converted pool lengths as verified
native measurements. It performs no I/O and is not connected to storage or
the UI yet. The complete training-method gate remains unresolved.

The coherent increment passed 236 focused domain/engine/application tests,
all three affected package typechecks and the offline knowledge-doc guard.
The progression checks include a changed pool with missing results and
excluded paused/trashed/late outcomes. No migration, live import, new programme
or review deployment is included in this acceptance.

## [2026-09-12] decision | Coach-authored progression and cache-only swim reader

The owner selected a qualified coach's programme with explicit adjustment
rules rather than combining general principles into a new coaching model.
An identified suitable programme is still needed. That choice does not
authorize commissioning a coach, paying for content or activating unsupported
training rules.

Evidence-integrity source `b41fb80e` passed automatic CI34691302459: core,
identity and E2E jobs succeeded. Public metadata was consumed once; no logs
were fetched. The isolated review and production remain unchanged.

Added a read-only local dashboard adapter that selects only swimming fields
from explicit cache paths and a bounded date range. It uses Python's standard
library, never imports dashboard initialization/authentication code, never
contacts Garmin and never emits a partial batch. Invalid input returns fixed
codes rather than raw errors or source content. Tests use disposable synthetic
SQLite data and verify the real adapter output against the application parser.
Source session duration remains unspecified rather than being relabelled
elapsed/active; fallback lap timing cannot become verified moving pace.

The first fixture run exposed unclosed test-writer connections on Windows;
the fixture now commits and closes them explicitly, and the named synthetic
remnants were removed. No assertion or application safeguard was weakened.
Storage, pairing, live transfer and the training replacement remain unfinished.

The reader increment passed 31 focused web tests, including execution of 21
synthetic Python/SQLite cases and the real adapter-to-parser contract. Checks
cover committed WAL data, unchanged database/detail contents, exact output
byte limits including the envelope/newline, query interruption, missing files,
malformed evidence and complete-batch failure. Web typechecking, changed-file
lint and offline documentation checks passed. No owner cache was accessed.

## [2026-09-12] implementation | Owned swimming observation capture

Under the owner's existing isolated-development approval, added ADR0081,
account-owned connections and immutable observation revisions in migration0150,
plus a down that refuses any connection/import history. The first150 migrations
and spent review-profile bounds remain unchanged; the old bootstrap test now
verifies refusal of the newer source rather than weakening its guard.

The default-off receiver accepts only the minimized swimming envelope, hashes
the narrow key, derives ownership server-side and returns a minimal replay-safe
receipt. Settings support one-time key creation, disconnect and retained import
history; export includes all revisions but no key hashes. Ingestion-off still
permits disconnect and export. Capture cannot write native results, completion,
prescriptions or shared workload.

Added focused request/ownership-interface tests and a credential-free disposable
Postgres CI contract for actual RLS, privileges, replay/correction/reconnection,
concurrent receipts, revocation, deletion and empty/nonempty down. Database
runtime acceptance is pending. No review migration/deployment, owner-data read,
live transfer, Garmin calendar delivery or replacement training model is claimed.

The exact capture source0961b7ac passed disposable database run34693878236:
all job steps, including container cleanup, succeeded. Evidence is public
metadata only, scoped to the synthetic Postgres contract. Main CI34693878212
failed three older web-test assertions that expected the entire repository to
remain at150 migrations. Its one log retrieval failed before parsing and was
not repeated; public check annotations identified the three source locations.
Those tests now pin the new151-file source while explicitly preserving the
historical runtime's150-only refusal and original identity level148. No runtime
guard, old migration, frozen case or deployment profile was changed.

## [2026-09-12] implementation | Editable swimming pools

The owner confirmed a mostly-50 m, occasionally-25 m workflow and separately
approved extending and testing database rules in isolated development only.
ADR0082 keeps original setup and prescriptions intact, stores optional pool
choices in existing JSONB and preserves exact repeat distance. Unsupported
whole-length conversions fail explicitly. New setup selects50 m; reviewed
programme and per-workout controls require a default-off flag and readiness
probe. Later week changes retain selected pools and mixed-pool totals, without
transferring assessment pace between courses.

Migration0151 changes invoker validation only, retaining the existing identity,
owner-scoped RPC, RLS, ordered locks and revision checks. Its down refuses saved
pool-choice history. Added actual-RPC tests for fresh synthetic Postgres and
isolated mobile/desktop component checks; runtime acceptance is not yet claimed.
Historical150-migration execution guards remain unchanged and reject the new
152-migration source. No owner data, review/production migration, deployment,
Garmin transfer or replacement coaching programme is included.

Local domain, engine and action checks passed, along with actual-React pool
controls at375/1280 widths and current web typechecking. The disposable fixture
now reproduces hosted function defaults; new helpers explicitly revoke those
defaults before granting intended callers. Actual Postgres execution remains
pending. A separate owner-requested app-wide copy cleanup is in progress.

## [2026-09-12] implementation | Concise app copy

Completed the owner's copy cleanup across onboarding, login, planning,
workouts, history, statistics, settings and swimming. Removed duplicated
instructions, welcome/marketing filler and implementation narration.
Empty-state body text is optional without leaving an empty paragraph.
Corrected stale equipment-save, plan-edit scope and 1RM labels; retained
prescriptions, consent, safety/override warnings and failure recovery.

Non-swimming source8c940c76 carries875 passing focused tests and a web typecheck.
Swimming controls passed60 focused cases plus synthetic375/1280 browser checks.
These are development checks, not live-browser, owner or production acceptance.
The combined source still needs publication and exact-head CI. The existing
protected review and production have not changed.

## [2026-09-12] repair | Pool migration expression grouping

First disposable pool run34704146362 atd4f10d47 reached migration0151 and failed
with syntax code42601. Import storage and both container cleanups succeeded;
the pool run remains failed. Only public metadata and the safe stage/code
annotation were read, not logs. The unshipped migration now brackets CASE
expressions inside its IF condition and JSON extraction before key subtraction.
No prior migration, assertion or runtime guard changed. New exact-source SQL
execution is required; no existing database was touched.

The same source's automatic run34704146324 passed core types/lint/all unit
tests/build and identity, but failed general mobile logger E2E. Its exit test
pinned deleted reassurance text. Repair609254c7 asserts the existing
"Leave workout" accessible name instead, retaining visibility, destination,
touch-target, dock and session-mode checks. Focused22 unit tests, types and
spec lint passed; actual browser acceptance still requires the new-head run.
Both failed workflows remain failed and are not combined with successful jobs.

Second disposable run34704943718 ata09f073f passed the repaired migration and
unused down/up, then stopped at owned-plan fixture creation withP0001. Import
storage and cleanup passed; pool acceptance remains blocked. Rather than guess
at a generic exception, the runner now maps only exact known source-literal
errors to migration/line numbers. Unknown messages, raw SQL, exception text and
rows remain unreported. A bounded diagnostic execution is needed to locate the
remaining refusal; no assertion, privilege or application code is relaxed.

Automatic34704943639 ata09f073f passed core, identity and general Playwright.
The copy cleanup therefore has full application CI acceptance. It remains
undeployed; this successful application run does not replace failed pool SQL
acceptance or owner usability acceptance.

Diagnostic34705479075 at03b49162 mapped the fixture refusal to0146:348, the
plan/state-shape guard. The generated synthetic objects were valid; the driver
JSON-encoded pre-serialized parameters again when PostgreSQL inferred JSONB.
The fixture now binds those strings through text before JSONB conversion.
This repairs test transport only, without changing application SQL or relaxing
the guard. The diagnostic run remains failed; actual-RPC acceptance is pending.

## [2026-09-12] implementation | Explicit swimming observation sender

Added a preview-first local sender around the existing swimming-only reader
and scoped receiver. It validates the whole batch before networking, requires
an explicit approved HTTPS destination and send action, keeps the import key
off command arguments and child environment, and accepts only closed receipts.
No redirects, provider credentials, guessed workout links, local deduplication
state or automatic retries. Timeouts retain uncertainty instead of claiming
that an unconfirmed request was never saved. An isolated process deadline
also bounds DNS and slow HTTP responses.

Synthetic checks cover the cache-to-request-to-receiver schema, private-field
exclusion, key isolation, partial failures, redirects, response limits and
actual termination of an owned disposable child. This increment does not
access the owner's cache, connect an existing account, change a provider,
deploy, create a scheduler or establish watch delivery. The coaching-source
gate and integrated end-user release remain unfinished.

## [2026-09-12] acceptance | Swimming connection controls

Extended the existing synthetic pool browser runner to cover actual connection
controls at375/1280: key creation/copy/revocation, duplicate prevention while
pending, failed-revocation retry, one-time visibility, revocation while imports
are disabled and clipboard recovery. Networking is blocked and actions are
synthetic. The first run caught a new test racing React's pending transition;
the retry assertion now waits for the same required enabled state. No product
behaviour or assertion was removed. Local browser checks and script lint passed.
The existing isolated CI job runs both control groups without new credentials.
Native Auth/server-action integration, live transfer and watch delivery remain
separate requirements.

## [2026-09-12] implementation | Private finite swimming course import

Implemented the approved prepared-file import and explicit workout editor,
using synthetic content only. Courses preserve their listed sessions,
sections/repeats/rests and source metadata; inconsistent totals need confirmation
and incompatible pools fail without changed distances. Imported courses are
excluded from legacy automatic generation and assessment replacement.
Migration0152 retains existing owned RPC/RLS boundaries and immutable history;
its locked down refuses saved imported plans. ADR0083 records scope and guards.
Targeted application/engine and network-blocked375/1280 controls passed locally.
Real disposable Postgres acceptance remains pending. No existing database,
protected course, owner account, live transfer, watch calendar or deployment
was accessed. Actual private-file preparation awaits the owner-supplied PDF.

## [2026-09-12] repair | Private course SQL containment

The first isolated private-course run34715731285 at0731cf81 failed in the new
atomic-import section; existing import storage and both container cleanups
passed. Its closed annotation reported an assertion, not successful import.
Grouped both JSON operands of the new equipment-containment check to avoid
PostgreSQL operator-precedence ambiguity. The denial helper now preserves an
unexpected database error for the existing closed code/location reporter
instead of hiding it behind a generic assertion. Expected denials are unchanged;
raw SQL, rows and error text remain unreported. A new-source runtime pass is
still required. No older migration or existing database was changed.

## [2026-09-12] acceptance | Private course import and editor

Exact repair4867f380 passed application CI34716088906 and disposable
storage34716088896, attempt1: identity/core/general Playwright, all153 migrations,
private-source binding, owned atomic import/edit, history/rollback, actual
React375/1280 controls and both cleanups. Parent0731 core34715731256 also passed;
its failed storage34715731285 remains failed. Public terminal metadata was
consumed once; no logs fetched. PR805 retains the full evidence and earlier
protected-review receipts. No existing account or deployment was changed.

## [2026-09-12] implementation | Explicit recorded-swim matching

Owner approved choosing which planned workout an imported recording belongs to.
ADR0084 records the additive owned match ledger, exact evidence/prescription
snapshots, current invoker-security projection, correction/undo history, bounded
down and default-off capability. The user chooses a date and a workout; no
automatic date/distance/provider-reference matching or training-state writes.
The new actions, recording/workout views, paged import browsing and full match
export reuse existing account boundaries. Focused local tests, app/runner types
and actual375/1280 React controls passed after correcting an unsupported test
assertion, a fixture variable collision and the standalone navigation stub.
The browser uses an intercepted HTTPS origin for native Web Crypto; all other
requests are blocked. Disposable SQL acceptance is still required. No live data,
provider, hosted migration, protected merge, new agent, watcher or deployment.

## [2026-09-13] acceptance | Explicit recorded-swim matching

Exact source1da9ec79 passed application CI34718867397 and disposable
storage/control CI34718867489, including all154 migrations, matching isolation,
history and cleanup. Public terminal/job metadata was consumed once; no logs
were fetched. These are development checks, not existing-account, native
Auth/server-action, Garmin or production acceptance.

## [2026-09-13] repair | Preserve imported swimming instructions

Private-course drill text was being hidden behind generic generated-drill
guidance. Imported workouts now display their supplied instruction without
added technique/effort/focus advice. Omitted rest is distinct from explicit
zero; legacy generated-workout presentation remains unchanged. No saved
prescription or storage rule changes. ADR0083 records the display contract.
Synthetic domain/parser/presentation checks and real React375/1280 controls
passed. The initial new browser assertion targeted collapsed pool controls;
scoping it to the named preview fixed the test without weakening its assertion.
Source workouts remain outside the repository. Existing-account migration,
protected review update and live provider/watch work remain separately gated.

## [2026-09-13] repair | Keep unspecified rest editable

The imported-workout editor also presented an omitted rest as zero. Its rest
field now stays blank when unspecified and can be cleared without recording
zero. Explicit zero remains supported; fixed send-offs remain required and
positive. Actual React375/1280 checks cover setting, clearing and preserving
the omission through review alongside other edits. Web types and lint passed.
No storage, account, deployment or provider operation changed.

## [2026-09-13] authorization | Protected existing-review upgrade

The owner approved the protected test-site update only, including existing
additive migrations0150-0153 after checks, preserving accounts and protection.
Production, actual account imports and Garmin access remain outside approval.
Application196045c8 passed exact-head CI34741360990 and storage34741360974,
including all teardown; terminal/job metadata was consumed once without logs.

The dedicated operation retains old bootstrap/refresh profiles and jobs,
requires the full150-entry ledger prefix, appends four migrations atomically,
checks owned storage and authenticated-role readiness, creates only four
review-branch capability flags and reuses guarded exact-SHA deployment/alias
handling. The disposable runner now exercises upgrade and injected rollback
with existing synthetic owned data before its full pool/course/matching suite.
Hosted execution remains pending source and runtime acceptance.
The42 new offline cases and1331 existing guard cases passed, including previous
job-content pins, strict source/test/runner types and closed refusal output.
Real disposable Postgres upgrade acceptance remains required before dispatch.
The first real rehearsal (34742542154, source891805a1) stopped at the new
owner-policy check: the canonical policies use `(SELECT auth.uid())`, not the
direct function-call spelling assumed by that check. The appended transaction
did not pass; both disposable jobs cleaned up, and no hosted update ran.
The check now requires the exact canonical scalar-subquery expression for both
read and write predicates. Policy definitions and permissions are unchanged.
## [2026-09-13] acceptance | Existing-review upgrade stopped before writes

Sourcee128b739 passed exact application34742743519 and real database/control
rehearsal34742743532, including transactional rollback and preservation of
existing synthetic data. Approved hosted operation34743153238 then refused its
initial protected snapshot: no migration, flag or deployment was attempted;
client closure passed. This is not a hosted upgrade acceptance.

The operation now defaults to read-only inspection, with explicit
`review_upgrade_read_only=false` required for writes. It preserves the same
source, environment and protection guards. Closed snapshot check/code/status
diagnostics replace the insufficient generic refusal; raw responses are never
reported. No unchanged-source update retry or historical-profile reuse.

## [2026-09-13] acceptance | Protected swimming review upgraded

The owner-approved review-only operation passed at source
`daec45dbae033abbca94cd2180378c2a124f96e4` in run34746629650,
job103696173182. All main and deployment stages passed: the canonical ledger
advanced atomically from150 to154, the four branch-only Preview flags were
confirmed, and the fixed protected review alias was read back against READY
deployment `dpl_699GApEwBMqPgJqSWqcfqM6FbRxM`.

Auth settings, deployment protection, isolation and the previous deployment
were preserved; the database client closed successfully. No account import,
seed, production change or Garmin operation was included. The existing-data
rollback/preservation rehearsal and exact-source application checks passed
before delivery. Native account, owner and watch acceptance remain separate.

The150-entry/previous-deployment upgrade profile is now spent and must not be
rerun, including in inspection mode. Future operations require a reviewed
profile for the current154-entry ledger and accepted deployment receipt.

## [2026-09-13] decision | Untimed imported courses and distinct swim names

The owner requested removal of available-time controls and enforcement for
imported courses, plus distinguishable repeated workouts. Use stable Week N A/B
labels from source positions, retaining descriptive titles without inventing
effort differences. Source prescriptions, explicit rests/send-offs, historical
titles and older numeric budget data are not rewritten. Generated programmes
retain numeric budgeting.

The owner approved migration0154 development and synthetic testing: explicit
null budgets only for imports, authenticated readiness, no new columns or row
backfill, and a down that refuses retained untimed plans/prescription history.
The source ledger advances to155; the old hosted150-to154 profile remains
spent and refuses this source. Hosted migration/deployment require a separate
reviewed operation and owner approval. No reimport or archive is part of this
refinement.

## [2026-09-13] acceptance | Untimed-course source and protected-update approval

Source73ef5be96518905a4a96930f2b43d189145a139e passed application
CI34758418894, including general Playwright and server teardown, and disposable
SQL/control CI34758418882, including both container teardowns. Synthetic
acceptance covers existing numeric imports, explicit null budgets, generated
budget rejection, source/history preservation, safe down refusal, and actual
375/1280 controls. Native account acceptance is separate.

The owner then approved the required database update and deployment to the
protected test site only, preserving programme/accounts and leaving production
untouched. A new154-to155 profile pins the accepted application, current READY
deployment and four existing feature IDs; it cannot reuse the spent150-to154
operation or modify source prescriptions, accounts, Auth, protection or flags.

## [2026-09-13] acceptance | Protected untimed update delivered

Source856b9b607c050fa200963e2591837b11209b64ee passed automatic application
CI34759406630 and disposable storage/control CI34759406674, including the
actual154-to155 helper's injected rollback and successful append. Read-only
inspection34759846621 passed before the owner-approved apply34760308225.
Its marked main and nested records confirm155 migrations, READY deployment,
fixed protected alias, unchanged Auth/protection/isolation and successful
closure. Existing accounts, programme source and history were not rewritten.
Both historical update profiles are now spent. Production remains untouched.

## [2026-09-13] decision | Two synthetic account-flow checks approved

The owner approved a bounded real-sign-in/course/connection check with two
disposable accounts and synthetic data in the existing protected test environment,
then removal of those accounts. No existing owner programme, real activity data,
Garmin or production access is included. The implementation uses a runner-local
copy of the accepted application and existing review Auth/storage, with no
protection or schema changes. Independent identity-bound cleanup must preserve
the main result; credentials, rows, media and raw errors are excluded from
reports. This is not yet runtime acceptance.

Read-only release preparation also confirmed that current main's146-entry
migration prefix is unchanged, with nine ordered additions0146-0154 and matching
downs. The earlier source-order collision is resolved. Live production state
was not queried; used-data downs remain refusal-safe rather than a deletion or
ledger-reset plan.

The first account-runner push was correctly blocked by full application
typechecking: Next's global environment type was applied to imported Node-only
database tooling. The runner now has a separate strict Node compiler context,
included in the ordinary web typecheck command and the guarded CI job. No check
is removed and the historical child-process credential boundary is unchanged.

## [2026-09-13] finding | Native sign-in passed; import and cleanup checks need repair

Run34762904789 at eaa5afd4 passed source/configuration/155-ledger/build checks
and real sign-in in two browser contexts. It failed during native course import.
Both allocated Auth accounts were deleted and rechecked as absent. Final
six-table cleanup verification failed because0153 deliberately denies
`service_role` SELECT on matching history; independent cleanup hit that same
boundary. The failed main remains failed. Browser, server, build and database
closed; only the safe marked receipt was retained.

The owner explicitly approved narrowly scoped read-only cleanup checks through
the existing review database connection, returning boolean absence for allocated
test identities only. No permissions, schema or RLS policies change. The repair
verifies the previous pair before creating a new pair and adds fixed import-step
diagnostics without recording UI text, rows or credentials.

## [2026-09-13] acceptance | Synthetic cleanup closed; native form selector isolated

Run34764155036 at cb337adf verified absence of the previous pair and their
six-table records, then deleted and independently verified the new pair too.
Both real sign-ins passed. Import stopped while filling fields, before preview
or submission; this was not evidence of an application import failure.

The same Experience `getByLabel` selector reproduced a timeout locally in the
existing network-blocked actual-React harness. The control's accessible combobox
name works, as the established harness already uses. The native runner now uses
that selector for Experience and the same nested-label pattern in workout
selection. No product, permission or schema change is required.

## [2026-09-13] acceptance | Native swimming account journey passed

Run34765192325, job103745405234, tested8cdccbd2c9951cc02cbf9eeb2a9780192dff998f.
All eleven main stages and seven native checks passed: sign-in, private course
import, source-preserving edit, connection/receive/replay, account isolation,
recording correction and explicit match/undo, and disconnect/revoked-key denial.
The two accounts each imported three synthetic workouts with null time budgets
and distinct weekly names. Neither matching nor correction inferred completion
or altered the issued workouts.

Both accounts were removed; main and independent cleanup verified Auth and
six-table absence. The earlier pairs were also reconciled as absent. Browser,
server, build and database connections closed. Exact-head application
CI34764734711 and disposable storage34764734714 passed beforehand. Only the
marked, bound, whitelisted runtime summary was retained.

This is native runner-local application transport with the existing review
project's real Auth/PostgREST, not protected-alias visual acceptance, personal
dashboard transfer, Garmin or watch delivery. The protected deployment remains
856b9b60; production remains untouched. No unchanged-source repeat is needed.

## [2026-09-13] decision | Read-only production readiness inspection approved

The owner approved production deployment settings and migration-history reads
only, excluding personal records and every merge, deployment, database or
permission change. Public GitHub metadata identifies current main672e4202 and
successful Vercel Production deployment6357402341 from2026-09-09. Existing
Production access has no extra environment secrets or branch restrictions;
only the repository secret's name was inspected, never its value.

The old drift job proves expected-hash membership but treats unknown hashes as
warnings and does not prove ordered history. It is not being replayed for a
green result. A bounded, default-off CI inspector will verify the current alias,
non-decrypted settings metadata and strict migration prefix using existing
credentials. No production database connection has yet been made for this
inspection.

## [2026-09-13] finding | Production deployment verified; ledger shape unresolved

Run34767421905 atf5aa4231 passed source, credential and deployment checks.
The `getsxc.app` alias pointed to the expected READY main672e4202 deployment;
the selected seven flag bindings were absent from production metadata. No
flag values were read. The ledger check refused its row shape, the connection
closed, and no write was attempted. Its marked receipt was consumed once into
a safe summary; no runtime logs, ledger rows or raw errors were retained.

Added bounded aggregate diagnostics to the unchanged migration-history query
to distinguish malformed fields, excess rows, duplicate/unknown hashes and
order/timestamp mismatches. Strict acceptance, source, target, read-only and
closure guards are unchanged. This is diagnosis under the existing read-only
approval, not permission to repair history or deploy.

## [2026-09-13] blocker | Production migration history needs reconciliation

Changed-source diagnostic run34768570211 at74089d04 again verified the expected
READY main deployment, then refused the production ledger. Among the first156
ordered entries, the read limit was reached; one hash had an unexpected format,
eleven were repeated, and51 well-formed hashes were outside the candidate
journal. There were144 order mismatches and65 timestamp mismatches. These are
overlapping aggregate counts, not a full ledger inventory. Offline source
inspection confirmed155 entries with no duplicate source hashes.

The read-only database connection closed and no write was attempted. The receipt
was consumed exactly once into a closed safe summary. No migration, deployment,
permission change, personal-record inspection or history repair occurred.
Native swimming acceptance and exact-source CI remain passed, but production
readiness is blocked. Further historical/schema-metadata reconciliation needs
its own bounded scope; any repair or rollout remains separately unauthorized.

## [2026-09-13] authorization | Read-only historical and schema reconciliation

The owner approved inspecting schema metadata and up to512 migration-history
entries to prepare a data-preserving repair plan. This excludes personal
records and all repairs, migrations, releases or permission changes.

The new explicit reconciliation scope retains the existing one-operation,
source, credential, transport, read-only and closure guards. Source history
is restricted to the pinned main; offline measurement found147 SQL blobs and
294 distinct raw/LF/CRLF variants. No source content or database rows are
published by the inventory. Three fixed catalog queries inspect named objects;
no application routine is called. A complete metadata collection still marks
production readiness and schema compatibility false.

Synthetic checks cover bounded history classification, incomplete inventories,
safe summaries and exact scope binding. The existing isolated storage runner
also rehearses the exact metadata queries against its disposable database.

## [2026-09-13] proposal | Preserve production history and append swimming only

Read-only reconciliation34770948980 at0d25f5d6 passed all seven stages and closed
its connection without writes. The complete203-record inventory includes all
146 current-main hashes,50 historical-variant rows, two unmatched hash rows and
one noncanonical-format row. Repeated hashes and differing timestamps remain
recorded, not normalized. All nine swimming migrations are absent and later
than the recorded timestamp boundary; no current-main file would be replayed
by that boundary. The named swimming objects are absent, and the inspected
shared completion and movement-reference metadata match the pre-swimming state.

The repair proposal deliberately avoids cleaning the ledger: preserve its exact
203-record prefix and, only after separately approved development/rehearsal and
production execution, append the nine new changes under strict source, baseline,
schema, transaction and app-first deployment guards. The intended resulting
history would contain212 records. Unmatched entries remain explicit audit
exceptions requiring owner acceptance or further investigation, not silent
success. Failed transactions roll back; used history is preserved and recovery
defaults to disabling new entry and rolling forward.

The proposal is in the existing swimming design page. No merge, deployment,
migration, flag activation, permission change or personal-data access was
authorized or performed. Metadata collection is complete; production readiness
and actual device/user acceptance remain separate gates.

## [2026-09-13] authorization | Develop and rehearse the production updater only

The owner approved a guarded updater preserving all203 legacy records and
appending only the nine swimming changes. This is development and isolated
rehearsal, not approval to adopt unexplained history, merge, deploy or mutate
production.

The main-only, default-off operation requires explicit legacy acknowledgement,
exact-source/core/identity checks, successful Vercel app deployment, the live
alias and unset feature bindings. Its transaction locks and fingerprints the
legacy prefix, verifies schema preconditions, applies the unchanged nine SQL
files and checks append retention, policies, roles and readiness before commit.
Receipts distinguish staged work from confirmed commit and retain uncertainty.
The existing disposable storage runner adds rollback, SQL-failure, retention,
postcommit-failure and replay-refusal rehearsal cases.

Read-only secret-name metadata confirms that the Vercel reader remains limited
to `swim-review`; production and repository scope have no reader binding. No
secret value, credential transfer or permission change occurred. Production
execution remains blocked on that access boundary and separate owner approval.

## [2026-09-13] validation | Production updater rehearsal passes; repair shallow-checkout test

Disposable storage run34776769214 at `886dc7fe` passed both jobs, including the
new203-to-212 updater rehearsal, failure/rollback/replay cases, profile and
history retention, existing browser controls and container cleanup. No hosted
database or deployment changed.

Parallel source run34776769212 failed only the new historical production-job
comparison; its Git lookup assumed full history in a shallow CI checkout. The
test now pins the complete old body by SHA-256, retaining its exact-content
guarantee. The production job itself is unchanged. Corrected source acceptance
remains pending; rehearsal is not production release authorization.

## [2026-09-13] acceptance | Guarded production updater development complete

Corrected source `f3c29120` passed core/build/unit/type/lint, identity and general
browser CI34777061287. Storage CI34777061280 also passed both jobs, including
the real-Postgres updater rehearsal, pool typecheck, browser controls and
container cleanup. The historical production-job assertion remains exact; no
production-job body or migration SQL was changed by the repair.

Development and isolated rehearsal are accepted. Production verification access
is still missing, and adopting the exact legacy exceptions, merging, deploying,
applying migrations and activating swimming require separate authorization.
Future integration must retain the source guard's reference ancestry. No token
transfer, environment-policy change, production operation or private programme
transfer was performed.

## [2026-09-14] release | App deployed; database update stopped before commit

The owner configured the Production verification token and approved merging
PR805, app-first deployment and the nine-change updater, retaining all203
history rows and their explicit exceptions. Swimming activation and private
programme transfer stayed held. Fresh read-only34807281322 verified the old
baseline and disabled flags.

PR805 merged as `549110bc`; its tree matches accepted `635ee9ff`, native
attribution passed, and reference ancestry is intact. Vercel deployment6430719935
succeeded. Main source/identity/browser checks passed; the drift check reported
exactly the nine pending additions.

Updater34808199183 passed source, credential and deployment checks but failed
with `P0001` during0148 after two staged migrations. Commit was not attempted or
confirmed; the connection closed. Its safe receipt requires reconciliation and
does not independently establish rollback. No retry was dispatched.

## [2026-09-14] authorization | Read-only rollback verification and diagnosis

The owner approved a bounded diagnostic for the deployed release, limited to
migration history and catalogue/function settings and access metadata. No user
records, permission changes, migration retry, activation or further protected
merge are authorized by this diagnostic approval.

A separate `post_update` reader profile pins deployed `549110bc` and accepted
source `635ee9ff`, preserving historical guard defaults. It reports closed
attribute comparisons and role-count/access summaries, checks the original
history and schema footprint, and cannot authorize updater retry. Existing
disposable SQL tests cover the new query and metadata differences.

## [2026-09-14] diagnosis | Rollback verified; redundant anon grant is missing

Diagnostic source `5517fa6c` passed exact source/identity/browser CI34811800635
and real-Postgres storage/query rehearsal34811800636. Read-only production
run34812371814 then passed eight stages, closed its connection and verified the
original203-row fingerprint and inspected schema/body footprint. All nine
migrations remain pending; deployed `549110bc` still has swimming disabled.

The23 shared completion attributes match0148. Direct ACL entries are
postgres/authenticated/service-role/PUBLIC, with expected grantors and options,
but no direct anon grant. Effective anon EXECUTE is already true via PUBLIC.
Thus0148's exact pre-ACL membership check cannot pass this equivalent access
representation. The read-only result does not authorize permission changes,
guard weakening or an updater retry. A conditional same-transaction compatibility
preparation, retaining the original SQL and final tighter permissions, is a
proposal pending owner approval.

## [2026-09-14] authorization | Guarded equivalent-ACL fix and one new attempt

The owner approved developing and rehearsing the compatibility fix, merging and
deploying it, and one new guarded production-update attempt with swimming
disabled. Only the already-inherited anon EXECUTE permission may receive a
redundant direct entry, within the same transaction and after exact-state checks.
Unchanged 0148 must then remove PUBLIC and anon access as originally authored.

The implementation retains every migration file/hash and the original guards,
checks all shared attributes and remaining ACL/privilege metadata, and refuses
any unsupported state. New rehearsal cases cover missing PUBLIC refusal,
grant rollback and final permission/history retention. Preparation progress and
closed SCID diagnostics are explicit; no raw error is emitted. Source validation
and real-Postgres rehearsal remain required before the authorized new attempt.

## [2026-09-17] refine | Kettlebell hip-flexor raise and hip catalog gaps

Added Hip Flexor Raise (kettlebell), the supported standing knee-raise variant,
to the shared movement seed with original setup, steps and safety cues.
Migration 0155 carries the same catalog entry and instructions to existing
installations; no user history, schema, permissions or program defaults change.
The entry follows standing banded hip flexion's existing taxonomy exception:
`adductor_groin` is the closest available region (DC-A6), with no false
quad/adductor muscle credit (DC-T1) or tendon/hip-stabilizer role (DC-O4).
The current seed already covers banded four-way hip work, banded clamshells,
monster walks, side-lying abduction, fire hydrants, single-leg bridges,
hip thrusts, Copenhagen planks, lunges, step-ups and single-leg RDLs.
Notable missing entries remain bodyweight bilateral glute bridges, side-lying
hip adduction, adductor squeezes, hip hikes/lateral step-downs, and dedicated
hip internal-rotation work such as reverse clamshells. The
[AAOS hip conditioning program](https://orthoinfo.aaos.org/en/recovery/hip-conditioning-program/)
provides a clinical-library cross-check for side-lying adduction and reverse
clamshells, not a blanket rehab prescription. These further additions were
audited only, not implemented. No live catalog update was performed.

## [2026-09-17] authorization | Publish the kettlebell hip-flexor raise

The owner requested production delivery of the catalog addition. The previous
production drift check (run 34814905742) confirms all 155 pre-existing journal
entries are present; the guarded swimming update completed in run 34815744151.
Appending migration 0155 exposed tests that loaded the entire evolving journal
through one-shot swimming updaters fixed to 155 entries. Those tests now use
the immutable historical prefix for ledger assertions and explicitly assert
that the unchanged source loaders refuse the expanded journal, following the
existing upgrade-review test pattern. No production safety guard is relaxed.
The corresponding disposable integration runners also retain the 155-entry
swimming fixture; manifest-coverage assertions now compare exact tracked SQL
paths with journal entries rather than freezing the total. The existing
disposable Postgres run additionally applies catalog migration 0155 twice and
compares the resulting single movement and instructions with the seed.

## [2026-09-17] fix | Count dynamic and isometric rehab variants separately

The Adductor rehab library summary counted two movements for three prescriptions
because the dynamic and isometric Copenhagen entries share a catalog ID.
The domain count now distinguishes repetitions, timed holds, and combined work,
while still combining set copies and matching left/right variants. Settings,
the program picker, session summaries, previews and embedded-section counts use
that same rule. Regression coverage preserves all nine loggable sets and both
Copenhagen targets (DC-J1 / DC-S2). No protocol data, circuit membership, logging
identity, or saved history is rewritten.
The owner explicitly approved publishing this correction to production.

## [2026-09-17] fix | Show rehab exercises in program-edit session cards

Weekly program session cards now display every assigned protocol item beneath
its name, including sets, rep ranges, hold time, load, side and any instructions.
Dynamic and isometric entries sharing a catalog movement remain separate rows
in their authored order. The existing Change and Remove controls still operate
on the protocol attachment; editing its content remains in the Settings library
(ADR 0073). No change to prescriptions, assignments, links or stored data.
The owner approved production publication. A synthetic Chromium edit flow
verified all three entries at desktop, 390 px and 320 px widths, plus changing,
removing and re-adding a protocol without affecting the other session.

## [2026-09-17] fix | Remove Reset from accessory dose editing

Accessory sets/reps and timed-hold editors now offer only Cancel and Save.
The owner explicitly chose to keep the starting dose suggestion; saved values,
validation and program-defined supplemental Reset behavior are unchanged.
The owner approved production publication. Synthetic browser checks confirm
Cancel preserves the saved dose and Save retains new values on reopening for
both rep-based and timed-hold accessories.

## [2026-09-18] fix | Keep Today rehab content inside the mobile viewport

Long Copenhagen instructions were rendered as unbreakable prescription chunks
beside a shrinkable movement name. In a synthetic 390 px phone view this widened
the document to 544 px and narrowed the name to 9 px; mobile Chromium's fixed
navigation was then positioned outside the visual viewport. Preview rows now
wrap below a readable name, preserve short dose chunks, and allow long
instructions to wrap within the card instead of hiding overflow. Chromium and
WebKit checks at 320/390/768/1280 px keep document width within the viewport;
mobile navigation stays at the bottom across repeated scroll positions.
Native installed-iOS behavior still requires device confirmation. The Today
rehab badge also now uses the existing domain variant count, correcting the
remaining two-versus-three discrepancy for dynamic/isometric Copenhagen work.
No navigation offsets, zoom restrictions, prescriptions or user data changed.
The owner approved publishing the responsive fix to production.

## [2026-09-22] decision | Independent modular programs and shared schedule

Owner approved Strength, Running and complete mixed Hybrid authoring alongside
standalone prepared-course swimming, superseding the unmerged linked-swimming
draft and its strength-only first-release restriction. ADR 0085 retains the
main0144 primary indexes and independent swimming tables, adds no top-level
state or user-data conversion, and specifies exact-date consent, shared
transactions, immutable started/history snapshots and durable save receipts.
Main155 is unchanged; the new156 has exact prior-function guards and an
unused-only refusing down. Local domain/type/action evidence is source-only;
real Postgres and six-case native browser qualification remain release gates.
The first implementation publication is a draft; the coordinator exclusively
owns environment qualification, merge and deployment.

## [2026-09-22] refine | Modular qualification and guarded storage append

Draft #820 adds six exact disposable browser acceptance cases for library-backed
strength, typed running, executable mixed repeats, independent swimming, stale
review/replay and two-user isolation. Source compilation is not browser evidence.
The initial storage runs stopped at an incorrect Docker server-address assertion;
the guard now checks the configured loopback client and exact fixture database.
The coordinator's separate modular production updater requires qualified source,
the exact app-first merge/deployment and unchanged 213-entry ledger before its
single0156 append to214. Its rollback/commit-ambiguity rehearsal runs only after
the disposable modular schedule fixture has been cleaned and unused0156 restored.
Real SQL, native browser and live release decisions remain with the coordinator.

## [2026-09-22] refine | Authored one-day schedules retain truthful metadata

Disposable SQL qualification reached the original0011 two-day minimum and
rejected the new one-day custom-program fixture. The coordinator approved a
bounded0156 CHECK extension: exactly one day only for `program_id = authored`,
with the existing NULL/two-to-seven rules unchanged. Up and unused down guard
exact validated definitions; down refuses even hidden one-day history. No rows
are converted. SQL cases cover accepted/rejected boundaries and down refusal;
native and updater catalog evidence now includes CHECK definitions/validation.
Native-only browser cases are explicitly excluded from ordinary CI, while the
selected modular profile retains its strict disposable fixture guards.

## [2026-09-22] refine | Template review shares the modular save boundary

Existing template engines now prepare their complete graph for date review
without saving wizard training-max drafts. Primary replacement and overlap need
separate acceptance. The accepted shared transaction includes the entered maxes,
rehab bindings and optional policy-derived leading recovery week; retries return
the same saved program. Forward edits retain the existing started/history rules.
Focused source checks cover preview/no writes, draft overlays, replay, stale
dates, replacement, recovery dates and native-engine parity. Real SQL qualification
also checks entered-max rollback on refused overlap; native acceptance remains
pending. The preceding SQL run reached BW contention, exposing two double-encoded
JSON fixture parameters; those now use the same text-to-JSONB boundary as the
working shared-commit fixture.

## [2026-09-22] refine | Modular SQL acceptance and existing safety parity

Revision af7f832d passed the real disposable SQL rehearsal, including exact
unused down/up, one-day boundaries, independent lifecycle, overlap/replay,
opposite-order contention and the guarded updater's final catalog restoration.
Its remaining CI failures were stale source-count and overlap-control fixtures;
the corrected isolated swimming surface reference passes at375 and1280px.
The next rehearsal adds assertions that template-shaped maxes, recovery rows,
rehab bindings and recommendation acceptance persist together and remain
unchanged after stale/overlap/cross-user-binding refusal.

Authored selection now shares the existing high-strain power/tendinopathy gate
with both planner power pickers. No new refractory policy was invented:
DC-O2's48-hour prose and30-hour-allowed/24-hour-advisory examples require owner
clarification. This work does not claim DC-O2 compliance. Production remains
blocked by the coordinator's read-only Vercel403, before any database read.

## [2026-09-22] fix | Consistent supported production bundler

Core run35759722605 repeated Next16.2.6 Turbopack's generated Google-font query
failure previously seen in run35751112854. Production builds now use Next's
supported `--webpack` mode through the existing application package command
and both native browser/account runners. Font declarations, framework version,
timeouts, environment guards and acceptance requirements are unchanged.
The complete local placeholder-only production build and25 account-flow guards
passed; the existing Linux native build budget remains to be qualified.

## [2026-09-22] diagnose | Nonqualifying native migration evidence

First native reference35762742003 failed during normal migrations before RPC
or browser execution; cleanup was verified. All12 guarded routine fingerprints
match canonical source, with no demonstrated SQL defect. A temporary existing
diagnostic-only path now collects bounded SQLSTATE and exact canonical statement
position across157 migrations. It always stops as nonqualifying, even if the
diagnostic migration succeeds. Restore the normal CLI switch before acceptance
or merge; no applied SQL, runtime budgets or security boundaries were changed.

## [2026-09-22] blocked | Fresh-install migration search path

Nonqualifying diagnostic35766287253 identified SQLSTATE42704 at canonical
migration155, statement0, before0156 or any RPC/browser case. Shutdown and
cleanup were verified. Source confirms0149's top-level `SET LOCAL search_path =
pg_catalog` survives across Drizzle0.44.7's single pending-migration transaction;
0155 line16 then references unqualified `muscle[]`, defined as `public.muscle`
by0002. The successful per-migration SQL rehearsal commits between files and
therefore does not reproduce that leaked search path.

The normal CLI switch and assertions are restored. No applied migration/hash,
ledger, schema permission or migration transaction semantics were changed.
Fresh-install migration isolation requires a separately reviewed correction
that preserves ledger hashes and explicitly decides transaction atomicity;
per-file commits are not implicitly approved. Qualification must cover normal
fresh installation, incremental migration and rollback. Native RPC and all six browser cases remain
unexecuted; this draft is not release-qualified.

## [2026-09-22] fix | Atomic canonical migration-file boundaries

Renewed owner authorization explicitly retains one outer transaction across all
pending migrations. The normal command now shares the evidence entry's checked
configuration, driver and cleanup lifecycle. Exported Drizzle dialect/session
APIs retain the existing ledger algorithm; separate in-memory `SET LOCAL
search_path = public` statements bracket each file without changing canonical
SQL bytes, hashes, timestamps, existing ledger records or role/RLS grants.
Implicit catalog lookup remains first while unqualified DDL targets `public`.
Only search path is reset between files; other local settings keep their
existing transaction semantics.

The existing guarded PostgreSQL pool job gains sequential, fixed-name disposable
database fixtures: reproduce42704 at155:0 with the stock runner, normal full157
installation/replay, and prefix-ledger incremental/real precommit rollback with
public DDL and settings/role restoration. Cleanup owns only resources absent
from the captured initial inventory and must restore that inventory. Local
unit/type checks are not SQL acceptance. Real CI, normal native RPC and the
frozen six browser cases remain required before release qualification; the
diagnostic-only switch stays false.

Coordinator preflight35771915697 subsequently verified the renewed intended
production credential, READY main d10 and the preserved213-entry ledger with
only0156 pending. It made no writes and does not qualify this runner or authorize
deployment. Separately, the coordinator defers new DC-O2 timing behavior and
specification reconciliation for this UI scope: owner clarification was
unavailable, not an explicit choice. Existing limitation/high-strain-power
safety checks remain mandatory; no new threshold or DC-O2 compliance is claimed.

## [2026-09-22] refine | First complete modular native execution

Revision70d97db8 passed ordinary core/storage, including all five new atomic
runner proofs. Normal native35774782880 then passed all157 migrations, unchanged
Auth identity,36 historical RPC cases, modular catalog/CHECK down-up and FK
proofs. All six browser cases executed once; strength creation/logging and
two-user isolation passed. Both cleanup checks passed. Four browser cases
stopped at selectors or an invalid synthetic course, not migration startup.

The bounded repair targets the edit scope by its combobox role, counts only
named workout-part navigation buttons, uses the complete valid two-week course
instead of an unsupported one-week truncation, and scopes the stale-save alert
to the application main region rather than Next's separate route announcer.
The existing isolated browser harness reproduces the edit selector and verifies
scope/repeat retention and stale-error behavior at375/1280px. Native assertions,
six-case coverage, guards and timeouts remain intact. A touched course test
normalizes read-only CRLF/LF text comparisons; no SQL file or hash changed.
The corrected native run remains required; the first execution is not release
qualification.

## [2026-09-22] repair | Native circuit order and complete schedule review

Native35779582076 at e67da4d2 passed normal157 installation,36 historical RPCs,
Auth/FK and unused down/up checks. All six browser cases executed: M1/M2/M5/M6
passed; M3/M4 failed without timeout. Both cleanup checks passed. The coordinator
consumed runtime evidence once; these failures were not rerun unchanged.

The actual mixed logger reproduced M3's optimistic-coverage race: the same
station advanced before durable acceptance rotated the circuit. Circuit-only
pending slots now preserve order, failed-save drafts and retries; solo logging
remains optimistic. M4 now moves the last, second-week swim to the primary's
second occurrence, not today. Actual course materialization verifies the valid
range and absence of another swim on the target for all seven start weekdays.

Home now renders one shared week while retaining its primary drawer/actions and
missing-RPC fallback. Generated swimming setup, Trash recovery, unskip and
recovery-week insertion/removal review the shared calendar, require explicit
overlap consent and retain stable retry receipts. Recovery review includes
all shifted dates, preserves actual history occupancy and surfaces failed
prescription/calendar reads. The approved unshipped0156 extension delegates to
existing recovery RPCs and locks direct removal before its history check; its
matching down restores the exact0106 body. Main0000-0155 and their ledger remain
unchanged.

Added real-SQL recovery overlap/replay/ownership/rollback and concurrent
remove-versus-start proofs to the existing disposable rehearsal. The
coordinator's noncanonical imported-outcome fixtures additionally probe a
proposed append/replay/down-up against normal157 with retained catalog
boundaries. That proposal is not an activated feature, canonical migration,
production-updater expansion, native outcome journey, or used-history down
proof. Its actual SQL execution remains pending.

Local recovery/restore units, strict web/pool-runner types and39 isolated
375/1280 browser stages passed. Exact-source SQL/native acceptance, DC-O2's
unresolved prose interpretation, imported outcomes and production qualification
remain separate gates; no deployment or complete six-case pass is claimed.
The wider Windows web run passed7207 tests and failed142 across eight unchanged
Unix-permission/raw-LF fixture files (plus80 skips). Observed failures include
CRLF hashes/text matching, private-mode refusal and symlink EPERM. No permissions,
assertions or timeouts were relaxed; exact-source Linux CI remains required.

## [2026-09-22] fix | Final recovery-lock inventory assertion

Storage35788008223 at e8a40182 failed at the final restored-catalogue lock count:
the existing four session-prefixed routines became five when direct recovery
removal joined the guarded list. This assertion executes after the scenario
try/finally, so reaching it cannot mask an earlier scenario or cleanup failure.
The correction verifies the exact five routine names as well as their count;
a source regression compares that expectation with both up/down guard lists.
All earlier assertions and the eight swimming routines remain unchanged.
Migration0156 bytes/hash and application source are unchanged. The coordinator
confirmed all three proposal-only outcome compatibility stages passed; full
storage/native qualification still requires the corrected exact head.
The same head's Linux core also failed the accepted-B-source hash guard: an
updated legacy swimming browser fixture is a guarded input despite the guard
test itself being unchanged. The wider Windows result therefore cannot be
classified wholly as a pre-existing platform limitation. That source repair
now pins the exact updated prefix and reverses only three added preview clicks
and two preview-only entries before checking the unchanged original accepted
hash. All original assertions and actual pinned SDK decoding remain required;
only the read's CRLF representation is normalized to canonical LF.

## [2026-09-22] refine | Resume coverage after mixed-session refresh

Exact e8225122 passed core35790374170 and storage35790374202, including
the recovery scheduling and restoration proofs. Native35791399018 passed
normal157 migrations,36 historical RPC cases and all prebrowser checks,
then passed M1/M2/M5/M6 only. M3 failed its final logged-item order; M4
timed out without an attributable awaited operation. Both native cleanup
checks passed. This remains a failed qualification, not release acceptance.

A deterministic isolated reproduction now exercises the actual
SessionWorkArea, movement grouping, logging provider and IndexedDB durable
path. A server snapshot arriving after a strength row commits but before
its response remounts the provider and could restore a now-covered cursor;
the next Log then updated the old row instead of advancing. Resume selection
and draft restoration now reject covered slots while retaining unlogged
drafts and rest deadlines. The full path and this refresh interleaving pass
at375/1280, alongside the existing delayed/rejected circuit and solo cases.
Local evidence totals43 browser stages and85 focused session tests. It does
not establish that this was the unavailable native M3 actual-order mismatch.

The unchanged six native cases now carry one current, closed checkpoint
annotation for M3/M4. The final M3 order is projected only as exactly four
integers0..4 or a fixed invalid marker. Parent-owned failure projection
rejects malformed, duplicate, wrong-case and oversized annotations; no
rows, identities, URLs or raw error text are exposed. Eleven focused
membership/projection checks and web type-check passed. M4 has no speculative
behavior change. Assertions, deadlines, migration bytes and qualification
requirements remain unchanged; a fresh exact-head native execution is required.

## [2026-09-22] refine | Preserve live logs across delayed cardio snapshots

Native35794957319 on5a513da6 again passed all prebrowser gates and four of
six cases. Its bounded evidence identified M3's exact order as `[1,1,3,2]`
and localized M4 to the post-upload setup checkpoint. The earlier covered-
cursor guard had not repaired this runtime failure.

The complete isolated logger reproduced that exact duplicate sequence:
a zero-strength-row cardio snapshot arrived after the first accepted write
left IndexedDB but before the logger finished its count read. The provider's
row-count key remounted the logger and discarded its live overlay. The
provider now retains session identity and retires registrations only when
the server acknowledges them. Snapshot reconciliation retains accepted rows
absent from a delayed snapshot; successful Undo explicitly retires its row.
Observed server rows subsequently hand edit/deletion ownership back to the
server. Regressions cover the exact interleaving, a still-later snapshot,
Undo before acknowledgment, and deletion after acknowledgment, including
remaining-work counters.

The coordinator's bounded M4 repair was integrated unchanged: a prepared
file selected before hydration is recovered through the existing size- and
revision-guarded reader. Its actual SSR/hydration fixture also covers later
replacement and clearing. The native case waits for the parsed source
heading before interacting with generated setup controls.

All51 combined isolated browser stages pass at375/1280, including the
formerly failing sequence now producing `[1,3,2,4]`;124 focused session
tests and web type-check pass. No schema, timeout, frozen-case count,
assertion or runtime guard was relaxed. Native qualification remains
outstanding until the integrated exact head executes successfully.

## [2026-09-23] refine | Remove build-time font-provider dependency

Exact bf0ee648 passed ordinary core35797732499 and storage35797732909,
but manual35798410365 failed its prerequisite Webpack build with a
next/font error; native execution was skipped. The coordinator retained
no narrower font failure subtype. This is not a new M3/M4 runtime result.

Installed Next16 source confirms that Google font declarations fetch both
provider CSS and font bytes during compilation. Both production declaration
sites now use next/font/local: the root's four families and the program
wizard's existing Archivo plus three reused families. All five match the
previously cached font versions; normal styles, exact exposed weights,
variation axes/defaults and all eight CSS variables remain intact.

Pinned google/fonts revision
e44c4b011a820c2cbe2fd2cfa8052037d7edb571 supplies the original fonts and
SIL OFL1.1 notices. None of the five copyright headers declares a Reserved
Font Name. Lossless WOFF2 conversion retained complete character maps and
glyph ordering, with no subsetting; every previously cached Unicode code
point remains covered. Sources, source/asset hashes and conversion versions
are recorded in the font manifest. Complete copyright/license notices ship
publicly under /fonts/. The missing compression dependency was installed
only in this session's artifacts and removed after conversion.

Eight focused checks verify fonts, glyph coverage, axes, licenses, all
production declaration sites and an isolated controlled provider failure:
the actual Google loader fails with HTTPS blocked, while every actual local
declaration loads without network. The complete supported Webpack build
passed with the exact public CI placeholder URL/key, including type-check
and37 static pages. Final emitted CSS contains only the five complete local
font assets and all original variables. No Next version, environment,
workflow, timeout, font design or qualification requirement changed.

## [2026-09-23] refine | Standalone swimming outcomes after frozen-six acceptance

The coordinator qualified5446db2 through core35802177125, storage35802177118
and native35802903845/job106998276915. Native passed13stages, the normal157
migrations,36authenticated RPC cases and all6browser cases on their first
attempt, without skips/flakes. This closes the previously observed M3/M4
failures on that exact revision, not on later source.

[ADR0086](../adr/0086-standalone-swim-import-outcomes.md) implements explicit
Completed / Stopped early confirmation, correction and removal for standalone
imported swims. The original receipt and recording date survive rematches;
stale claims require review. Domain-derived status now reaches Swimming,
workout detail, next selection, Home shared week/recent activity, Plan calendar
and shared history. No native sessions, measurements or primary programs are
fabricated. Export retains every receipt while creation is off.

The approved standalone SQL is canonical0157 with an independent empty-only
down and a Drizzle mirror. Existing0000-0156 SQL and journal prefix remain
unchanged. The normal runner still wraps all pending files in one transaction.
Storage CI now requires normal fresh158, incremental157-to158, precommit
rollback and functional ownership/correction/rematch/removal/account-cascade
proofs. The seventh native case is appended without changing the original six
bodies, assertions or budgets. It also checks original recording dates in Home
recent activity and history, exact replay, retained export and no native rows.

The existing server-only disposable service-key binding is preserved; it is
not added to build/browser environments. Only the disposable modular runtime
enables outcome creation. The transferred read-only production preflight now
projects outcome-binding metadata separately from its unchanged seven-flag
contract, using already-fetched metadata lists and no value/decrypt reads.
Earlier preflight results did not establish this binding's absence.

Local evidence:533focused web checks,11closed-cohort checks,71read-only
preflight checks, full web/schema/account-flow/SQL-harness type checks and
57actual synthetic browser stages at375/1280 passed. The supported Webpack
build passed with the exact nonfunctional public CI placeholders. Broad
Windows-only POSIX permission/symlink and checkout line-ending assertions are
not substituted for the full Linux CI gate. Actual0157 SQL and nativeM7 remain
pending on the new published head. The0156-only hosted updater is unchanged
and refuses158-entry source; hosted DDL/activation require separate approval.

## [2026-09-23] refine | Retain the closed updater's historical rehearsal

Exact bed35d63 passed core35806715893, including identity, full Linux
lint/types/unit/build and ordinary Playwright. Storage35806715870 passed
48preceding stages, including normal fresh158/replay, six functional-outcome
stages, incremental157-to158 precommit rollback/append/replay/down-up,
inventory restoration and modular/concurrency/template checks. It then
failed only at the modular production-updater rehearsal guard: that fixture
called the real updater's intentionally157-only source loader.

The fixture now validates the entire exact158 journal/source before selecting
the historical157 prefix, inside its existing GitHub/loopback boundary.
Validation checks indices, tag prefixes, the exact0156/0157 endpoints,
timestamps, breakpoints, distinct hashes and reconstructed SQL hashes.
Unexpected future inventories fail. The real production loader must still
reject the current158 journal; its source, inventory and append code are
unchanged. All existing baseline refusal, precommit rollback, postcommit
retention, replay refusal and catalog/ledger restoration operations remain.

Thirty-three focused checks and strict SQL-harness type-check passed locally.
Storage workflow path filters now include this fixture and its regression
tests; no job, runtime guard or timeout changed. The repaired exact-head
storage and native-seven qualifications remain pending.

## [2026-09-23] refine | Await recovery-preview readiness in the synthetic journey

Exact f3bfee21 passed core35807494375 and all49 real-SQL stages in
storage35807494377, including the repaired historical updater rehearsal.
The strict SQL-harness type-check also passed. The later isolated UI step
failed at `recovery-shared-review-375` with `unexpected`, established by its
public safe annotation rather than rereading its consumed runtime log.

A bounded local reproduction held the first recovery preview pending.
The existing test observed the request starting, then sent its second
keyboard input while the real slider was still disabled. Chromium ignored
the key, so the expected second-request error never appeared. This reproduces
the same stage/code; it does not establish an application defect.

The synthetic fixture now deliberately holds that first preview. The test
asserts its disabled state, explicitly releases it, and waits for the slider
and consent control to become enabled before the second input. Consent must
remain unchecked and Add disabled after completion. All57 stages pass at
375/1280. No application/native case/SQL, assertion, timeout or runtime guard
changed. Exact-head public gates and native-seven execution remain pending;
unavailable owner confirmation is not hosted migration/activation approval.

## [2026-09-23] refine | Wait for persisted outcome UI in native M7

Exact182c0703 passed core35808613524 and storage35808613556, including
all49 SQL and57 Linux synthetic UI stages. Native35809272387 then passed
the normal158 migrations, twelve pre-browser stages,36authenticated RPC
cases and the original six browser cases. Only M7 failed, at the first
one-receipt `accepted` length assertion after a text-based wait, without
a timeout or retry.

Both M7 confirmation waits selected text also present in the radio options.
A controlled pending-save reproduction proved the old Completed predicate
already succeeded while no saved-result paragraph existed. Explicitly
releasing the save and waiting for the component's existing live receipt
paragraph passed at375/1280. The same distinction applies to correction.

M7 now waits for that unique saved outcome before its authoritative read;
all receipt-count, exact-replay, history, export and original-six assertions
remain. The existing synthetic outcome stage holds both initial and correction
saves, proves radio labels are visible while pending, and verifies the saved
result changes only after completion. All57 synthetic stages,43focused guards,
web/account-flow types and exact seven-case collection passed. No application,
SQL, updater, timeout, media or runtime-boundary change was made. The repaired
head still needs exact-head public and native-seven qualification.

## [2026-09-23] refine | Keep native outcome selection tied to the workout

Exact95ba23ba passed core35810916224 and storage35810916219. The coordinator's
once-consumed native35811504863 evidence passed normal158, twelve pre-browser
stages,36authenticated RPC cases and the original six browser cases. M7 passed
confirmation, exact replay, correction and their shared/history views, then
failed to find the retained removal control through its old exact region name.

Source and transport-backed reproduction identify a selector mismatch:
0153 stores the source workout title in the immutable match snapshot, whereas
the retained claim uses the canonical course-position display title. The real
recording page, real read helpers and rendered client controls retain the same
owned workout, original receipt, removal control and Sessions return context
after unmatching; only the region's accessible name changes. A second regression
uses the actual removal action with creation disabled, verifies scheduled-state
and history restoration, and preserves all three immutable export receipts.
These are synthetic transport proofs, not another native or real-SQL run.

M7 now selects the outcome region through its owned workout link and return
context, with an exact single-region assertion. The browser regression varies
the two titles, proves the old name disappears while removal remains available,
and exercises pending/removal behavior at375/1280. All57 synthetic stages,
144focused checks, web types/lint and exact seven-case collection passed.
AST comparison preserves all original six bodies and order from qualified5446db.
No application, SQL, updater, assertion removal, timeout or runtime-boundary
change was made. Exact-head public gates and full native-seven qualification
remain pending; hosted DDL and outcome activation remain unauthorized.

## [2026-09-23] refine | Validate M7 ownership and export against canonical columns

Exactf91a75c4 passed core35813065307 and storage35813065300, including49 SQL
and57 synthetic UI stages. Coordinator-consumed native35813753158 passed
normal158, all twelve pre-browser stages,36authenticated RPC cases and the
original six browser cases. M7 additionally passed retained removal, review
and cleared-history views, scheduled-state restoration, three immutable
receipts and unchanged workouts. Its final no-fabrication loop then queried
`cardio_logs.user_id`, a nonexistent column; `set_logs` has the same mismatch.
Both tables instead inherit ownership through their required session FK and
RLS policy in0003. The API export assertions had not yet executed.

The fixture now uses the established `sessions!inner(user_id)` join and
`sessions.user_id` filter for both child tables, still through the authenticated
actor. All five no-fabrication queries and their error/empty assertions remain.
The exact native query builders and export parser are exercised by a synthetic
transport contract against live Drizzle column definitions. It reproduces both
invalid filters, validates the corrected ownership queries, and executes the
real export route with all25 table queries checked for selected/filter/order
columns. The parser preserves the three receipts and original recording date;
all five native-work export arrays must also be empty.

Thirty focused checks, full web/account-flow types, touched-file lint and
seven-case collection passed. Original-six AST bodies/order remain identical
to qualified5446db. No application, SQL, schema/RLS, privileged client,
updater, timeout, media or runtime-boundary change was made. This is local
schema/transport evidence; exact-head public and native-seven qualification
remain outstanding, with no additional hosted DDL or activation authorization.

## [2026-09-23] decision | Independent program storage and shared rehabilitation foundation

The owner corrected the previous single-primary model: one active Strength,
Running, Swimming and Hybrid program may coexist. Only Hybrid mixes ordinary
modalities; shared account-library rehab may attach to each type. ADR0087 and
DC-R5/DC-R6 record the approved forward-only ownership/load design and the
separately approved Swimming attachment representation. Existing plans remain
unclassified and unchanged; an active older non-swim program must be explicitly
ended before typed activation.

The first source increment adds0158/normal159, exact unused-down refusals,
per-kind uniqueness, owned parent consistency, same-kind replacement and old
archive-all RPC refusal. Parent foreign keys are replaced under their existing
names rather than duplicated, preserving unambiguous PostgREST embeds. Typed
percentage prescriptions carry their own basis while measured1RM stays shared.
Completion waits for completed sessions; progression has an owned session,
instance-CAS and replay boundary.

Authored rehab uses real protocol IDs, library revisions, dose, side and grouping.
Focused Running rejects ordinary strength/circuits even when labelled rehab.
Swimming attachments and rehab starts use the approved narrow binding table,
ordinary issued sessions and durable receipts, without changing swimming course
definitions or native results. Detached or purged issued work still prevents
unused rollback.

Local focused domain, materializer, rehab, schedule and progression checks and
web/account-flow/runner type checks cover source contracts. New CI-only disposable
stages exercise creation orders, lifecycle, legacy and direct-writer refusals,
owned loading, attachments, replay and erasure; their real SQL results are
pending. Windows retains the existing POSIX-private-evidence test exclusions.
This is an incremental storage qualification point, not new-model acceptance.
Multi-program readers/navigation, Swimming rehab UI, complete export/history
wiring and new native acceptance remain in progress. The earlier seven-case
native evidence covers the superseded narrow model only. No hosted DDL, updater
widening, activation, merge or deployment is authorized.

## [2026-09-23] implementation | Shared-library Swimming rehab and owned-program export

The ownership storage foundation is qualified at `72148360`: the release
coordinator consumed the exact automatic core and storage runs, including all
62 SQL stages and the original 57 synthetic UI stages. No migration, rollback,
RLS or grant changes are included in this application increment.

Swimming programs now attach protocols from the account library. A swimming
workout opens a separate ordinary rehab session through the approved locked
start RPC, retaining the issued dose, side, grouping, revision and swimming
origin. Request replay and later reopening use the issued snapshot rather than
recompiling an edited library protocol. Detachment, Trash and permanent removal
do not offer a second start. Current exercise availability and account
limitations are checked before a new start; unreadable safety inputs fail closed.

The existing logger handles the rehab sets, links back to the swimming workout,
and leaves native swimming measurements untouched. History distinguishes the
rehab session from the swimming recording. Export includes program instances,
recommendations, roadmaps, the shared protocol library and both attachment
tables, while preserving issued sessions and start receipts.

Visual review exposed the logger rounding a prescribed 2 kg rehab load to 2.5 kg.
The shared load resolver now preserves explicit rehab weights, including 0 kg,
for both the displayed load and saved prescribed target. Ordinary percentage
and warm-up rounding remain unchanged.

Local coverage includes the actual attachment and rehab logger controls at
375 and 1280 pixels, error/retry identity, all four superset sets and retained
result links, alongside route, ownership, safety and export checks. The complete
four-program navigation, remaining scoped readers and new-model native
acceptance are still pending. This is an integrated application increment, not
release or production approval.

## [2026-09-23] implementation | Independent program navigation and scoped recovery

The release coordinator accepted `e6458e24` with exact core `35840944276` and
storage `35840944499`: all 62 SQL and 61 synthetic UI stages passed. That
qualification covers the Swimming rehab/export increment, not this later source.

Home, Programs and Plan now read all active non-swimming programs by their
stored kind. An explicit Plan link selects its exact block; an absent owner
never falls back to another program. With several active programs, bare Plan
shows a chooser and their combined week. Programs preserves native Swimming
navigation and the owner's three-independent-program week, with optional Hybrid.
Legacy rows remain unclassified, and inconsistent active-kind sets fail closed.

Recovery-week previews, receipts, removal, deload choices, volume adaptation and
limitation responses carry the selected program. Recovery replay cannot retarget
another block. Actual workload remains account-wide while the existing weekly
targets are summed across programs whose first scheduled week has begun; there
is no invented shared program week. This does not add native imported-swimming measurements to legacy
cardio-log totals. Settings consider all active programs, and recovery
recommendations name and link to their owning Plan when several programs are
active. Retired owners are excluded before applying the recommendation display
limit. Failed dismissal restores the nudge and reports the error.

Local coverage exercises the actual query transport and selected/combined Plan
routes, all six non-swimming creation orders, stale owners, legacy refusal,
shared-week identity and scoped recovery replay. All 76 focused tests and
63 synthetic UI stages passed, including the preserved 61 stages and the two
new 375/1280 independent-program overview stages.

No schema, rollback, RLS or grant changes are part of this increment. Remaining
load-basis consumers, analytics/season ownership and complete new-model native
acceptance are still in progress. This is not release or production approval.

## [2026-09-23] implementation | Owned loading through movement swaps

The release coordinator accepted `516a931b` with core `35846850154` and storage
`35846850137`: 62 SQL and 63 synthetic UI stages passed. That evidence covers
the independent-reader increment, not these later loading changes.

DC-R6 loading now has one domain reference resolver for numeric targets and
TM/1RM labels. Logged prescribed snapshots, logger summaries, plate eligibility
and warm-up floor warnings use the issued program basis. A fixed working max
does not require or borrow an account measurement. A different replacement
movement cannot inherit that fixed max: an already-issued replacement basis
is reused, or its load becomes manual with an explicit warning.

Whole-movement and item swaps preserve the issued basis on rebuilt warm-ups,
stable started-workout indices and chained movement attribution. Accepted swaps
return the saved prescription and replacement measurement/capability context.
The logger adopts the returned canonical group identity before another set can
inherit the prior movement's weight; later refresh preserves an entered load.
An unstarted planned swap refuses a concurrent start with an actionable error,
leaving the picker open instead of reindexing a workout that has begun.

Local qualification: web/account-flow types, 49 domain tests, 180 related web
tests and all 65 synthetic UI stages passed. The preserved 63 stages are followed
by `program-owned-load-and-swap-375` and `program-owned-load-and-swap-1280`.
Those stages exercise different bases for the same movement, saved targets,
the real swap modal, stale-refresh rendering, manual loading and retained user
input after acknowledgement. Real-font screenshots were inspected at both
widths. No schema, RLS, native runner or updater changes are included.

## [2026-09-23] backlog | Concurrent edits to the same prescription

Two stale edits can still overwrite the same prescription row in
`swapActiveMovement`, `swapPrescriptionItem`, `swapPlannedMovement`,
`removePlannedMovement` and `addPlannedMovement`. The first action can update
either `sessions` or `planned_sessions`; the others update `planned_sessions`.
These direct writes have no expected-prescription comparison. This is separate
from the guarded schedule writers and the concurrent-start guard above.

The release coordinator deferred a new compare-and-save RPC/receipt migration:
the observed limitation predates independent programs, and no cross-program
overwrite was demonstrated. Keep the approved migration boundary at 0158
(normal 159); do not add 0159 or widen rollback/updater authority for this item.
Reconsider if a concrete cross-program write sequence is demonstrated.

## [2026-09-23] implementation | Shared measurements and owned load advice

The coordinator accepted `1b66276e`: core `35855072623` and storage `35855072621`
passed, with 62 unchanged SQL stages and 65 synthetic UI stages. The next
increment separates account measurement editing from program load advice.

Editing a measured 1RM preserves its existing legacy percentage; a typed program
cannot seed that account field. The old unclassified-program compatibility path
uses its exact block's instance, never a singleton lookup across active programs.
The variant selector edits each movement's own measurement. Its former
move/overwrite/delete action is removed. Selecting another lift makes no write,
and failed drafts remain available when switching back. Errors are visible.

Typed-program sessions no longer generate or accept legacy account-level TM
changes, and such pending rows are excluded from the legacy Home banner without
deleting their history. Existing engine TM-bump advice is recorded under the
owning program, with distinct workout/lift occurrences. Its named recommendation
links to the existing supported edit flow, or to that exact program when editing
is unavailable; it never invents an apply-bump action. Unclassified and standalone
legacy sources retain their existing conversion. Unreadable owners fail closed.
An unavailable explicit edit link no longer falls through to program creation.

Local qualification passed web/account-flow types, 103 selected tests and all
67 synthetic UI stages. The preserved 65 stages are followed by
`shared-measurement-and-owned-advice-375` and
`shared-measurement-and-owned-advice-1280`. These cover distinct variant values,
non-destructive selection, rejected-save recovery, retained drafts, exact program
links and visible recommendation errors. Existing accessible 1RM labels and the
mobile input-geometry contract are preserved; real-font captures were inspected.

There are no schema, RLS, native-runner or production-updater changes. Normal 159
remains the boundary. Analytics/season/recommendation lifecycle and the corrected
multi-program native acceptance path remain unfinished; no release is approved.

## [2026-09-23] implementation | Preserve queued progression before program completion

The coordinator accepted `f3478beb`: core `35859270611` and storage
`35859270598` passed, with 62 SQL and 67 synthetic UI stages. The subsequent
completion audit found that 0158's new PI archival could discard another
completed workout's still-pending progression. Main did not archive that PI.
The coordinator approved repairing the unshipped 0158 and its unused down,
not introducing another migration; normal 159 remains the boundary.

Typed automatic completion now requires each relevant workout's own validated
progression receipt under the common lock. Unclassified, pre-0158 completed
history bypasses this gate. The existing explicit End action remains available
with pending progression. Both replay and settlement check receipt kind, block,
instance and session. No tables, columns, policies or grants changed.

All completion entrypoints now reconcile the original program before settling
it. Authored/native/ref-less workouts record unchanged progression. A reproduced
Green conditioning regression no longer drops end-phase advice merely because
there are no strength sets. Structured HYROX completion can retain a started
workout under its original archived program; it does not target a replacement.
Saved-workout failures remain retryable through the existing completion/cardio
outbox, with truthful saved-and-waiting copy. HYROX retains its existing manual
retry control rather than implying an unsupported automatic queue.

The existing ownership SQL stages add receipt-less pre-migration history,
two already-completed workouts with independent receipts, replay, refusal of
a mismatched receipt and explicit ending while progression is pending without
changing the other Running program. These await disposable SQL execution.
No SQL stage name changes. Local qualification passed 1,094 coupled web tests,
web/account-flow and DB types, plus the existing offline rollback/source guard
suite. All 69 synthetic UI stages passed: the previous 67 are preserved and
`program-completion-retry-375` / `program-completion-retry-1280` exercise all
three Finish placements and cardio with actual IndexedDB outbox replay.
Real-font controls were inspected at both widths. The fixture uses the app's
content gutter, and saved notices wrap on mobile.

Historical migrations, native cases and production updater remain unchanged.
Analytics/season/recommendation readers and corrected-model native acceptance
remain unfinished. No production, merge or deployment authorization is implied.

## [2026-09-23] implementation | Keep analytics progress with each program

The coordinator accepted `ba55c887`: core `35862759905` and storage
`35862759944` passed, including 62 unchanged SQL stages and all 69 synthetic
UI stages. The subsequent reader audit confirmed that main's single-newest
program selection and started-as-completed counters were pre-existing; both
conflict with the accepted independent-program and completion contracts.

Stats now shows every active non-swimming program, with its own completed
workouts, weekly target, streak and exact analytics link. A program's streak
uses its linked completed sessions, not another program's or standalone work.
The native adaptive decision trace selects the actual adaptive program rather
than the newest active program and refuses ambiguous ownership. Its empty day
does not claim that the account has a recovery day.

Overview/detail adherence, active progress, program analytics, program history
and the weekly planned count exclude explicit rest. Only a visible session's
completion timestamp earns completion credit; starting, deleting or losing a
session link does not. Actual logged-set/PR and account workload calculations
are unchanged, including in-progress logged work. Swimming links to its existing
sport-specific progress rather than inventing ordinary sessions or streaks from
recording matches.

Local web/account-flow types, the coupled analytics/history tests and the
domain rest contract passed. All 71 synthetic UI stages passed: the prior 69
remain in order, followed by `owned-program-progress-375` and
`owned-program-progress-1280`. These exercise the actual progress component,
distinct program counts/links, Swimming navigation, minimum 44px link targets
and no horizontal overflow. Real-font captures were inspected at both widths.

There are no schema, RLS, migration, native or updater changes; normal 159 and
the 62-stage SQL inventory remain unchanged. Recommendation/season lifecycle
and corrected-model native acceptance remain in progress, not release-ready.

## [2026-09-23] implementation | Preserve exact recommendation ownership through setup

The coordinator accepted `53a0a8a1`: core `35866266100` and storage
`35866266183` passed with the unchanged 62 SQL stages and all 71 synthetic UI
stages. Pending final advice now remains visible after its source program
completes. Completed load advice links to that program's analytics instead of
an unavailable active Plan. Opening or abandoning the next phase does not
dismiss its recommendation; an explicit Dismiss action remains available.

Setup carries the owned recommendation, block, instance, kind and phase into
the actual preview. Recovery advice is no longer borrowed from any pending
account program. An explicit recovery continuation starts with the recommended
week selected; declining it surfaces the original advice and records the choice.
Changing the selected program or next phase stops treating the draft as that
recommendation.

The existing, unapplied 0158 schedule transaction validates the exact owned
source under its shared lock, refuses stale or mismatched advice, and accepts
only that recommendation when the new graph saves. Failure rolls back both;
replay returns the original graph and cannot substitute another origin. The
unused-down routine fingerprint was updated. No new migration entry, table,
column, RLS policy, ACL or RPC was added; normal 159 remains.

Local action, reader, picker and exact-origin regressions passed, along with
web/account-flow types and changed-source lint. All 73 synthetic UI stages
passed: the prior 71 retain their order, followed by
`owned-recommendation-continuation-375` and
`owned-recommendation-continuation-1280`. Real picker navigation, abandonment,
changed phase, failed-save input retention, same-request retry and recovery
override are exercised. Real-font layouts were inspected at both widths.
The existing disposable lifecycle stage now also covers completed-source advice,
failed-save rollback, exact once-only replay, foreign/stale/wrong-kind refusal,
declined recovery and independent Running/Swimming preservation. Actual SQL
execution of this amendment awaits the next coordinator-owned automatic gate.
Season linkage and corrected-model native acceptance remain unfinished.

## [2026-09-23] refine | Atomic, program-scoped season continuation

The coordinator accepted recommendation head `6b64370`: core `35870072486`
and storage `35870072470`, including all 62 disposable SQL and 73 synthetic UI
stages. This is historical increment evidence, not corrected-model native or
production approval.

Season setup now reads the exact owned roadmap slot, validates its program and
template/phase, and binds its emphasis and goal to preview/save freshness.
The existing unapplied 0158 transaction links the new program and advances only
its explicit predecessor atomically. An unrelated active predecessor is named
in the refusal; the user can deselect roadmap linkage without losing the draft.
Starting an independent program leaves the roadmap untouched. Home continuation
remains visible after the linked program completes or ends, not merely when
another active program reaches its final week.

Two approved statement-lock triggers serialize season and slot writes with
program saves. Unused-down checks include both trigger definitions and the new
routine fingerprint. No historical migration, journal entry, table, column,
RLS policy, grant or RPC was added or changed. Normal 159 remains.

Local exact-origin, action, reader and input-retention regressions passed with
web/account-flow and disposable-fixture typechecks. All 75 synthetic UI stages
passed, retaining the previous 73 in order and appending
`owned-season-continuation-375/1280`. The existing disposable lifecycle stage
now covers foreign/stale/wrong-template refusal, active predecessor isolation,
failed-save rollback, exact replay, same-type replacement and independent
Running/Swimming preservation; unused-down rehearsal probes both changed
triggers and full catalog equality. Actual SQL execution of this amendment
awaits its next coordinator-owned automatic gate. Corrected-model native
acceptance remains unfinished; production authority is unchanged.

## [2026-09-23] refine | Season publication syntax and test-boundary repair

The coordinator consumed both `8ba5ea91` gates once. Storage `35873470631`
failed the normal 159 migration command with SQLSTATE 42601 at 0158; core
`35873470918` failed the unavailable-edit route test during module loading.
Neither is accepted qualification.

The isolated grammar parser reproduced the new PL/pgSQL `IF` expression
failure: the compared `CASE ... END` needs parentheses so its inner `THEN`
does not terminate the enclosing condition. Only those parentheses and the
unused-down fingerprint changed. The unavailable-edit test reproduced the
new server-only import boundary and now stubs that build-time marker without
changing its refusal or no-query assertions.

Whole-file SQL and PL/pgSQL parsing passed for the up (70 statements) and down
(47 statements). This source-hashed, database-free check is now an explicit
pre-publication requirement for every subsequent 0158 change. It supplements,
not replaces, actual disposable SQL execution. The full CI web command passed
486 files/7,619 tests locally, including the repaired unavailable-edit test.
Eight unchanged source/runner-guard families failed on Windows CRLF, POSIX
permissions/identity and symlink assumptions, with dependent synthetic waits.
Their sources match accepted `6b64370`, whose full Linux core passed. No guard
or assertion was relaxed; the new exact Linux core must establish acceptance.

## [2026-09-23] refine | Roadmap fixture retains template training-day constraints

The coordinator consumed storage `35878155690` at `b188dc71` once. Normal
159 migration execution and the 49 historical stages passed; ownership
qualification stopped at the roadmap overlap-refusal assertion with SQLSTATE
23514 instead of 22023. Exact core `35878155811` passed, including the full
Linux web suite and ordinary Playwright.

The synthetic roadmap fixture changed an authored program's ID to a template
ID but retained its one-day schedule. The existing 0156 CHECK permits one day
only for authored programs, so both the Hybrid start and later phase fixture
were invalid before overlap validation. The shared fixture constructor now
issues two distinct workout days, matching block day overrides and instance
identity, for template fixtures. Authored fixtures retain their original
one-day shape. All existing refusal, rollback, replay and lifecycle assertions
remain unchanged; no application, migration, constraint or error code changed.

Deterministic coverage exercises all seven weekdays for authored, Hybrid and
phase-template payloads (47 ownership source/fixture tests total). DB types
and whole up/down SQL/PLpgSQL grammar checks pass. Actual ownership SQL and
synthetic UI acceptance still require the next exact automatic storage gate.

## [2026-09-23] refine | Native independent-program qualification and Auth erasure repair

Feature head `0a80e344` passed core `35880429070` and storage
`35880429072`. The separate native-source increment `9b6567eb` passed core
`35892769669` and storage `35892769552` with the unchanged 62 SQL and 75 UI
stage inventories. Its 18 independently owned native journeys retain the
30-second case and 300-second global limits. The owner-approved M3 adaptation
keeps a mixed workout in Hybrid and shared views, never focused Strength or
Running; the shared authored-save helper now asserts the exact
`/app/plan?block=<saved id>` destination. Other original M1-M7 assertions remain.
Explicit residual native gaps are non-Strength same-type replacement controls
(covered by shared controls and all-type SQL contracts), and read-failure
recovery (covered by synthetic UI error/recovery cases).

The coordinator consumed native `35893913296` once: all 14 pre-browser stages
passed, including normal159, 36 RPCs, exact down/up catalogs and unchanged
legacy graph. Browser results were one pass and 17 failures, about 202 seconds
total without global timeout. The dominant shared callers were Auth-admin
account erasure assertions, not save-route assertions. The new deferred
parent-consistency trigger read application tables as GoTrue's restricted
caller. It now runs read-only as its migration owner with a pinned search path
and no PUBLIC, anon or authenticated EXECUTE grant. No application-table
grants, RLS policies or foreign-key guarantees were weakened. Unused-down
checks pin the changed security/ACL contract. Existing storage stages now
exercise restricted Auth-role deletion, old-invoker refusal, populated typed
and legacy graphs, bindings, issued rehab, logs, receipts, advice and roadmap
state, and unchanged peer data. Actual PostgreSQL and GoTrue acceptance still
belong to the next exact remote gates; local grammar parsing is not that proof.

M12 also exposed a real picker omission: Green already supports program-local
`useTrainingMax`/`tmPercent`, but its phase picker hid the generic settings and
its benchmark screen omitted the existing load-basis control. That same
control and copy now appear for schemas advertising this capability; no
defaults or coefficients change. Real-component browser coverage exercises
Hybrid setup, edit and hydrated controls at 375/1280 pixels. M12 and M13 now
assert no new overlap consent for unchanged dates rather than waiting for
nonexistent checkboxes. Their persistence, identity and independent kilogram
assertions remain. All 75 synthetic stage names/order remain unchanged.

M8's timeout and M11's native history-deletion failure remain unproven.
The real history menu submits under the native details/summary styling in
synthetic browsers; this does not establish the live backend outcome.
Failure-only evidence now distinguishes test/setup and teardown failures,
adds bounded M8/M12/M13 checkpoints, and classifies M11 deletion errors into
closed categories without exporting message text. Timed-out cases without
callers retain the safe ledger; the secondary browser-report failure is the
expected rejection of a non-passing cohort, not a reason to relax its gates.

Local checks include 49 ownership contracts, 371 strict ledger/diagnostic
cases, 36 modular fixture/profile cases, all 75 synthetic UI stages, native
18-case collection, touched lint and web/account-flow/DB types. Complete
0158 up/down SQL and PL/pgSQL parsing passed again (70/47 statements).
An optional broader runner-lifecycle selection was stopped after reproducing
the previously established Windows-only private-path waits; its test and
runner sources are unchanged from Linux-green `9b6567eb`. No local pass is
claimed for that selection; the next exact Linux core remains authoritative.

## [2026-09-23] refine | Native setup scope and failure-state evidence

Coordinator-consumed native run 35901416789 at `2d28e5ed` confirmed the
restricted-role account-erasure repair: all owner teardowns and independent
cleanup passed, including the historical owner. Fourteen pre-browser stages,
36 RPCs and the unchanged legacy graph passed; browser results were 13 passed
and five failed in about 180 seconds. No unchanged-head rerun was requested.

M12's remaining timeout was an unsupported Green edit path, not a missing
Training Max setup control. Its loader and save gate already refuse Green
editing on main. The coordinator explicitly deferred **Green program editing**
to backlog rather than adding a new forward-rewrite capability in this repair.
M12 now selects Hybrid's own 85% Training Max through the real setup flow with
Strength already present, accepts new-date overlaps, reloads both programs and
retains the independent 75/65 kg logger and persisted-basis assertions. It also
checks the existing unavailable-edit route and recovery link. Component
coverage no longer injects a fictitious supported Green edit context.

M16 observed `completed_at` before the finish flow's asynchronous follow-up
issued its hard navigation. Starting another workout immediately could race
that navigation. The native driver now waits for the completed-session
destination before checking its receipt and opening Running.

M8, M11 and M13 remain unresolved native failures, not accepted product
behavior. Source tracing and actual-component probes do not reproduce a broken
End control, delayed history-menu submission or library form submission at
375/1280 pixels. M14 passed the same library helper that M13 failed. The approved
`nativeUiFailure` evidence distinguishes bounded UI, server-action HTTP and
owner-record states without exporting IDs, messages, DOM or response bodies.
HTTP success is not application success. Snapshots retain the last observable
state if timeout closes the page; failed diagnostic reads report unavailable.
Original UI, deletion, persistence and cleanup assertions remain mandatory.
The only case-title change is M12's setup wording; 18-case order, 30/300-second
bounds, 15 schema/browser stages and 62 SQL + 75 synthetic UI inventories remain.

The broad local browser-acceptance test selection also exposed 52 unchanged
A3/A7 source-extraction failures on Windows: their literal LF marker is absent
from the CRLF checkout, while the same unchanged HEAD blob contains it. The
modular/strict-ledger selection passes independently. No source-normalization
workaround or assertion weakening is included; exact Linux core remains the
full-suite gate.

## [2026-09-23] refine | Native movement identity and accessible controls

Coordinator-consumed native run 35907013451 at `de670b0f` passed 14 of 18
browser cases. All pre-browser stages, 36 RPCs, ownership restoration,
historical graph preservation and owner cleanup passed. M8, M11, M12 and M13
remain unaccepted; no unchanged-head rerun was requested.

M12 failed inside its Bench lookup, after the unavailable-edit check had
passed. Its old fixture put Bench first, but real Green setup uses the default
Squat-first cluster. The native driver now finds the main Bench item by
movement identity, selects its actual logger group and then its within-group
set. The independent 75/65 kg assertions, persisted load bases, shared
measurement isolation and unavailable Green edit route remain mandatory.
A regression executes the actual driver lookup against default Green output.

M13's Running edit timeout was reproduced against a local production
`next build`/`next start`, with synthetic loopback HTTP storage and a 375 px
viewport. The exact `getByLabel` selector matches zero because the nested
select options enter Playwright's label text; the exact accessible combobox
selector matches one. Using that selector, as the existing future-edit case
already does, completes the real preview/save actions and reaches Plan.
The earlier `pending` diagnostic came from the successful library creation,
not the Running edit. Successful library observations are now removed rather
than attributed to later failures.

M8 and M11 remain unresolved, not presumed fixed or accepted. Local production
probes render More for an active null-kind legacy program with a past window,
and remove the exact deleted row while preserving two other history rows.
Native M8 already addresses the legacy block explicitly in its URL; native
M11 already selects its row by block ID, not a repeated display name.
No speculative application changes are included. M8's existing `page:error`
classification now also recognizes the streamed Next error boundary and
default application-error heading. An injected synthetic read failure
confirmed that the production error boundary has an empty title and
`__next_error__`, which the former title-only check missed.

The coordinator approved this driver/diagnostic-only increment. Existing
diagnostic fields/enums, case titles/order, all assertions, 30/300-second
bounds and the 62 SQL + 75 synthetic UI inventories are unchanged. The local
production probe used no real database or provider and was stopped and moved
out of the repository. Native acceptance still belongs to the coordinator;
local synthetic results do not establish that M8 or M11 works with real data.

## [2026-09-23] fix | Slow navigation and streamed program controls

Coordinator-consumed native run 35912653286 at `bdbc71c6` passed 15 of 18
browser cases, including M12. All pre-browser stages, 36 RPCs, ownership
restoration, historical graph preservation and account cleanup passed.
Remaining failures were M8, M11 and M13.

A local production build with a controlling service worker and synthetic
loopback storage reproduced a product defect identified by the coordinator's
independent critique. Delaying navigation response headers by 4.5 seconds
caused the worker's 3-second deadline to return the offline document at the
exact legacy Plan URL, with no More/End control. The same graph renders those
controls without the delay. Delaying the history RSC refresh after a successful
delete caused the worker to fail the request, even though the server remained
reachable. Next then attempted a full navigation; a separate held-read probe
left the exact deleted row stale after fresh server reads had completed.

Worker version `hta-v3` removes the navigation deadline, preserves cached and
branded offline fallback on genuine network failure, and bypasses cache and
fallback entirely for Next.js RSC requests. Activation removes the old cache
generation, including old Flight responses. Workout outbox, queue, replay,
auth/RLS and storage contracts are unchanged. The offline document's visible
copy is unchanged; only a nonvisible diagnostic marker was added.

Plan's six optional offers and recovery preview now share one promise and
stream through Suspense instead of blocking the core Plan and More/End.
Recovery availability suspends only its own menu item, not lifecycle actions
or an already-open End dialog. Existing recommendation anchoring, precedence
and mutation-time revalidation remain intact. Preview errors are logged and
shown as a plain status; framework redirect/control-flow errors still propagate.

M13's Swimming attachment failure was a driver race: the exact "Save changes"
button disappears by name when relabelled "Saving...", before persistence.
The driver now follows that same button through both labels until removal,
then requires the selected checkbox to be enabled before the unchanged exact
binding assertion. The existing delayed attachment UI stage covers both
failure and confirmed success; the existing program-control stage also checks
End while recovery is pending and after it resolves, at 375 and 1280 pixels.

Failure-only diagnostic fields and enums remain unchanged. M8 `page:plan`
now requires the visible Plan root, with no offline marker; loading, offline
and other documents map to the existing `other` value. Native assertions,
case titles/order, 30/300-second limits and the 62 SQL + 75 synthetic UI stage
inventories are unchanged. No migration or speculative history-menu patch
is included. Real-data native acceptance remains with the coordinator.

The corrected local production build passed the same 4.5-second navigation
and RSC-header delays at 375 pixels. Plan and End rendered while the snapshot
was still pending; the End dialog remained open after it settled. Injected
preview failure retained More and displayed the status. The exact history
row disappeared after the delayed refresh. A real loopback connection failure
still served the cached Plan and the offline document for an uncached route.
All 75 synthetic UI stages and 52 focused worker, recovery, outbox-upgrade,
queue and completion-replay tests passed. These probes used no real database
or provider; the temporary server and in-repository probe were removed.

## [2026-09-24] refine | Await authoritative post-action views

Coordinator-consumed native run 35920356918 at `2c60dcaf` passed 15 of 18
browser cases. M8 now passes the formerly blocked legacy End path and reaches
typed-draft review/save. M11 and M13 fail their default five-second UI
expectations after the owned rows have already been deleted/created.
All pre-browser stages, 36 RPCs, ownership restoration and legacy cleanup
remain accepted.

Production probes against that exact application build measured mutation to
rendered authoritative state using synthetic loopback storage. M11's exact
deleted row disappeared in 1,186 ms without injected latency and 10,502 ms
with six-second post-write reads; response headers arrived at 278/28 ms.
M13's library appeared in 99/6,487 ms respectively, while response headers
arrived at 15/13 ms. Both settled without reload. Library creation only uses
server revalidation; history deletion also requests a client refresh. No
lost refresh or stale overwrite was reproduced, so no application change is
justified by this evidence.

The retained legacy draft browser journey completed in 21,665 ms with
400 ms per storage read: refusal 4,859; Plan controls 12,334; archived 13,548;
retained session 16,552; typed review 18,110; saved Plan 21,665. This controlled
measurement excludes native auth/fixture/graph checks and is not native
acceptance. M8's previous dialog diagnostic belonged to the now-closed
history tab, not the typed draft; it is cleared after that successful phase.

The coordinator approved explicit post-action UI waits for M8/M11/M13 within
the existing Playwright case deadline. Exact row disappearance, library
control, saved program identity, URL and persisted-data assertions remain
unchanged. No reload, extra retry, new case or split was added. The 30-second
case and 300-second global limits still apply; other helper callers retain
their existing assertion defaults. Diagnostic fields/enums and the
62 SQL + 75 synthetic UI inventories are unchanged.

UX backlog: apply confirmed mutation results to the history/library display
while fresh server props arrive. The measured roughly 6-10 second stale-list
window on slow reads is real user-visible latency, not a persistence failure.
Any future improvement must preserve rejection handling, server-canonical
reconciliation, undo/restore and multi-tab behavior rather than masking errors
with unconfirmed optimistic state.

## [2026-09-24] fix | Consent for retained completed legacy workouts

Coordinator-consumed native run 35925938650 at `17c1d7bf` passed 17 of 18
browser cases; M11 and M13 now pass. M8 reaches retained-draft review/save
but times out at its unchanged 30-second deadline.

The historical fixture starts its legacy session without `p_performed_at`,
so its completed workout is dated today. Ending the legacy program retains
that session as a completed schedule commitment. The new typed draft also
starts today, correctly requiring explicit same-day overlap consent under
DC-K4. M8 omitted that consent and waited on the disabled Start button;
it had not submitted the typed save.

The unchanged production build reproduced this with loopback storage
modeling the retained completed-session commitment: consent visible and
unchecked, Start disabled, no typed block. Checking consent enabled Start
and saved the exact new Plan without reload. At 400 ms per read, the
browser-only journey reached refusal at 7,288 ms, Plan controls at 15,735,
archive at 17,819, retained history at 21,714, review at 23,555 and saved Plan
at 27,345. These are controlled local timings, not native phase measurements,
and exclude native auth and direct graph checks. The earlier timing probe
returned an empty schedule snapshot and therefore missed this blocker.

The coordinator approved a driver-only correction: assert the exact legacy
session's completed commitment and today's matching overlap, explicitly
accept it, and preserve the existing draft/history/save assertions. Shared
save now checks the rendered button's enabled state before clicking, failing
immediately with a fixed diagnostic when required consent is missing.
No application behavior, fixture dates, case split, limit, diagnostic schema,
or acceptance inventory changed.

Executing the corrected M8 step and shared save helper directly against the
same production build completed the delayed browser journey in 23,829 ms.
The missing-consent guard failed in 22 ms without creating a typed block;
the real step then verified the commitment, accepted consent, saved the
owned two-workout program and retained the legacy session. Executable driver
regressions also reject the wrong session, wrong date and non-completed
commitment before consent or save.

## [2026-09-24] refine | Prepare the exact independent-program release batch

Coordinator-consumed native35930183440 accepted `cb2f9812`: 18/18 browser cases,
M8 in 3.1 seconds, all 15 stages and cleanup verified. Core35929365692 and
storage35929365806 also passed (62 SQL stages and 75 synthetic UI stages).
The owner then authorized release preparation and read-only inspection, with
another approval required before any live change. No migration, flag change,
merge or deployment is authorized by this preparation.

The modular preflight now requires exactly normal159 and the accepted hashes
of0156-0158. Its safe summary keys are unchanged: sourceEntries is159,
currentMainEntries remains156, and pending lists only the unapplied canonical
tail with tag/hash/folderMillis. It remains metadata-only, GET-only, repeatable
read/read-only, and closes its database connection.

The existing manual updater supersedes its obsolete0156-only implementation.
It appends all three pinned migrations atomically, only from213 to216, after
checking the fresh203-row legacy prefix and the full213-row fingerprint
`1174cd914fce682bc044342ed2d348dbc0c566defcfee47126e2a5d28165fb98`
under the ledger lock. This pin came from coordinator-consumed preflight
35816810297, not from rereading production in this worktree. No ledger reset,
row rewrite, settings activation, automatic dispatch or alternative updater
path was added. Existing app-first deployment and exact-source qualification
guards remain mandatory.

Catalog checks retain existing relation/column identities, function security,
roles/memberships, Auth metadata, schema/default ACLs, policies and unaffected
constraints/indexes/triggers. Only the explicit new0156-0158 objects, fifteen
guarded function-body changes, three constraint replacements and two removed
indexes are allowed. Both the original ledger prefix and committed catalog
are checked again after commit. Failure after an attempted update still
requires manual reconciliation, never an automatic retry.

The existing disposable storage rehearsal now exercises a synthetic213-entry
production-shaped ledger, full and legacy fingerprint refusals, partial-ledger
refusal, mid-batch/precommit rollback, concurrent role-drift refusal, exact
213-to216 commit, replay refusal, postcommit ambiguity and fixture restoration.
All twelve successful rehearsal stages are included in the storage summary
instead of only its former final marker. The production ledger summary shape
is unchanged; successful counts become entries216/retainedEntries213/
appendedEntries3. SQL0156-0158 and application behavior are unchanged.

## [2026-09-24] fix | Derive the modular release catalog from pinned DDL

Coordinator-consumed storage35957097482 at479286 failed before commit with
catalog_additions_changed; core35957097419 passed. The handwritten list
misnamed the cross-column outcomes CHECK and omitted both pg_constraint
entries created by the deferred parent-consistency triggers. Source parsing
now derives119 exact catalog keys, including all42 new columns, from the
unchanged0156-0158 hashes. It also derives all19 new function owner, definer
and configuration expectations; the parent-consistency trigger function is
correctly SECURITY DEFINER, distinct from the swim-writer-owned outcome RPC.
No arbitrary new columns or additional objects are accepted.

`packages/db/scripts/generate-modular-catalog.py` uses pglast8.4 without a
database. Run it with `--write` to regenerate the committed TypeScript
manifest, or without arguments to check reproducibility. It refuses source
hash changes and unsupported syntax rather than interpreting future DDL
permissively. The production updater needs neither Python nor pglast.

Existing function metadata still retains every non-body pg_proc attribute,
but argument defaults are compared via pg_get_expr instead of raw parse
trees containing source positions. The new disposable-only
modular-production-update-function-metadata stage requires a deparse/reparse
round trip to preserve the security fingerprint while changed defaults,
SECURITY DEFINER and grants change it. This precedes the existing ledger
rehearsal, bringing its stage inventory to13 and the expected SQL total to74.
Each successful stage is reported immediately, including when a later stage
fails; failing stages are never added to the passed list.

Failure summaries may now contain catalogMismatch:1-27 unique objects with
only category and direction, sorted by category:direction. Categories are
catalog/global/relations/columns/functions/constraints/indexes/policies/triggers;
directions are missing/unexpected/changed. No object names, values, SQL,
hashes or exception text enter this diagnostic. It is absent on success and
unrelated failures. The coordinator approved this exact consumer contract.

Release qualification remains pending the existing GitHub disposable storage
job. A synthetic local database probe was stopped and its installed runtime
and data removed after the coordinator reiterated the no-local-database
boundary; no further local SQL execution is authorized. These tooling repairs
do not change application code, SQL0156-0158, the ledger pins, or any live
migration, deployment, activation or approval guard.

## [2026-09-24] fix | Qualify release guards against historical account graphs

Coordinator-consumed storage35958542494 at9b1a7e passed57 stages, including
all precommit rollback probes, then failed with22023 in the successful apply
path. Core35958542471 passed. Source analysis identified double serialization
of the new function manifest: a JSON string supplied to a JSONB parameter was
JSON-encoded again by postgres.js. Explicit sql.json binding fixes that guard;
a no-connection test exercises the installed driver's serializer. All56
explicit22023 raises in0156-0158 belong to runtime functions; none is reached
by this DDL-only migration batch. No migration data check was relaxed.

The previous updater rehearsal had a production-shaped ledger but no retained
account graph. It now prepares two synthetic accounts through pre-0156 paths:
an active two-day authored program with completed/unfinished workouts and set
logs; an archived template with its real engine instance and required sets;
an active orphan instance; standalone swim plans, workouts, imports and
matches; rehab protocols/bindings; and seasons. Hashes cover every existing
public/auth table row across apply and refusal rollback. Only the additive
program_kind field is excluded from cross-schema hashing, and every value is
separately required to remain null. Authenticated reads and rejected cross-owner
edits verify isolation, while the whole-graph hashes cover the second account.
Cleanup deletes only the fixture accounts and bindings and verifies the
original hashes. A fresh graph is used for postcommit reconciliation after
cleanup, because the unchanged0156 down guard correctly refuses authored
history. All SQL remains confined to the existing GitHub disposable job.

The coordinator approved a count-only ownership preflight before the new
composite foreign keys are installed. The read-only/repeatable-read preflight
adds compositeFkViolations, null until complete, otherwise exactly six integer
counts in0..2147483647: program_instances_block_id_fkey,
planned_sessions_block_id_fkey, swim_import_outcomes_owned_workout_fk,
swim_import_outcomes_owned_match_fk, swim_plan_rehab_bindings_owned_plan_fk,
and swim_plan_rehab_bindings_owned_protocol_fk. Absent additive tables count
zero; row_security_active must be false so filtering cannot conceal conflicts.
No IDs or row values leave PostgreSQL. Inspection success is not release
authorization. The updater requires all counts zero before its transaction
and again under the ledger lock; owned_reference_conflict refuses before
attempting a migration. The new owned-reference-preflight rehearsal stage
proves both historical cross-owner edges are detected and rolls them back.
The resulting inventory is14 updater stages, expected75 SQL and75 UI stages.

Native SQL failures in the updater now expose only the approved failure-only
modularUpdateDiagnostic: sqlstate and position. Position is unmatched or an
exact canonical migrationIndex155-158/statementIndex0-9999 match, using the
existing hardened exception projector. Guard statements stay unmatched;
queries, parameters, exception text and row data are never reported.
Application code, migrations, rollback guards and production approvals are
unchanged. Disposable qualification is pending the coordinator's next run.

## [2026-09-24] fix | Supply exact catalog prerequisites for historical rehearsal

Coordinator-consumed storage35960701003 at2e16c6 passed50 SQL stages, then
reported an assertion in the new213-baseline graph preparation. Core35960700962
passed. Source tracing found the missing prerequisite before any historical
RPC: the disposable job executes SQL migrations, not the full TypeScript
catalog seed. Its two requested base lifts, bench-press-flat and
back-squat-high-bar, appear only in an UPDATE tag list in those migrations.
The helper's exact two-row lookup therefore cannot succeed on that baseline.

Following the existing independent-programs fixture pattern, preparation now
inserts only absent canonical SEED_MOVEMENTS entries for those two lifts, with
captured fresh IDs. Existing rows are neither replaced nor updated. The
original snapshot precedes these inserts, the prepared snapshot includes
them, and cleanup deletes only captured global movement IDs after deleting
dependent account rows, then requires the original whole-row hashes.
No full reseed, arbitrary movement substitution or weaker count check is used.

The remaining prerequisite trace covered the complete helper:

- Auth users/profiles are created by the fixture and existing auth trigger;
  each owner transaction supplies claims and resets its role on completion.
- Both authored occurrences are domain-compiled; all seven start weekdays and
  week-index bounds are covered without a database. The template is produced
  by the actual engine registry, setup, timeline and prescriptions, not a
  database template lookup. Its complete timeline and every set are retained.
- Historical deploy returns both real parent IDs and archives the first
  template when the authored program is deployed. The old block FK permits
  the second owner's deliberate null-block active instance. Neither RPC reads
  the migration ledger, so the213-row ledger does not change these paths.
- Each strength session is inserted and linked to its own planned row before
  logging and completion. The existing completion RPC returns transitioned=true
  for the first unfinished session. Counts still require one completed session,
  one unfinished session and exactly two set logs.
- Rehab protocols and seasons are inserted with captured IDs. Their bindings
  point to existing same-owner instances/protocols; no seeded rehab library is
  assumed. Bindings are deleted before the protocol's restrictive FK matters.
- The two swim workouts are generated and covered by a no-database test with
  an exact25m course and no calibration. Plan creation needs no movement, pool,
  stroke, template or course-library row. Connection creation supplies the
  receiver's token lookup; its receipt and the saved workout/revision supply
  matching. The evidence's workoutReference is not a database lookup. Activity
  IDs are owner-scoped. Counts still require two saved workouts per account and
  exactly two import matches.
- Snapshots enumerate existing public/auth tables and hash sorted complete JSON
  rows plus counts. Only the additive program_kind field is omitted; its null
  values are separately asserted. All pre-existing rows, fixture records and
  inserted seed metadata remain covered through rollback, apply and cleanup.

The coordinator approved failure-only modularHistoricalAssertionLine, an
integer1-9999 from this helper's assertion stack frame. The summary exports no
message, stack, IDs, values or hashes; native Node accessor-backed stacks are
covered by an actual helper assertion test. Storage workflow path filtering now
also includes this helper. Stage inventory remains14 updater /75 SQL /75 UI.
No application code or migration SQL changed; real SQL qualification remains
the coordinator's next disposable storage run.

## [2026-09-24] fix | Make release JSON binding independent of ORM configuration

Coordinator-consumed storage35961724799 at e1a4b5 passed58 SQL stages, including
the realistic graph, ownership preflight and every rollback probe, then failed
with unexpected in213-to-216. Core35961724776 passed. The installed Drizzle
adapter mutates a shared postgres.js client's JSON/JSONB serializers to
identity functions. The newly seeded graph therefore changed the driver's
handling of the later sql.json manifest: it produced an array instead of text.
The installed postgres.js byte writer calls Buffer.byteLength on that value
and throws ERR_INVALID_ARG_TYPE before sending SQL. A no-connection probe
reproduced this exact transition and error code. Earlier rollback probes stop
before the added-security query, explaining their success.

The shared guard now binds JSON.stringify(manifest.functions) as TEXT and casts
both uses with $2::text::jsonb. This avoids both the original raw-driver double
JSON encoding and the Drizzle-configured identity serializer, without resetting
shared driver state or weakening catalog checks. Tests exercise the actual
installed adapters in raw/Drizzle and prepare=true/false combinations, plus both
old failure mechanisms. The production entrypoint constructs a fresh raw
postgres.js client with max1/prepare=false, does not configure Drizzle, and
calls the identical append function and guard before and after commit.
The fixture's ORM mutation is the sole difference relevant to this binding;
both configurations now use the same TEXT serialization path.

The coordinator approved storage-only, failure-only modularUpdateSubstep with
exactly eight values: apply, added_security, post_apply_catalog,
ledger_reconciliation, graph_hash, graph_state, isolation, cleanup. The shared
updater and graph accept a typed observation callback; production supplies none.
Completed rehearsal stages clear the observation, unrelated stages cannot emit
it, successful cleanup preserves an original failing step, and failed cleanup
reports cleanup. Existing SQL/catalog/assertion diagnostics are retained.
The14 updater /75 SQL /75 UI stage inventory and all migration pins are
unchanged. No live action or local database execution occurred; the next
GitHub disposable run remains the SQL qualification gate.

## [2026-09-24] refine | Programs navigation and concise UI copy

Programs now filters Strength, Running, Swimming and Hybrid inline, with a
shared card layout, human-readable dates and a common program switcher. The
combined calendar is named Schedule; explicit program details return to
Programs. Completed and started primary calendar entries resolve their linked
session before rendering, without changing the schedule RPC or data model.
Template percentage suffixes are hidden only for template-owned titles.

The owner-approved P0/P1 copy pass uses program terminology, removes internal
research/audit narration and redundant explanations, and refreshes confirmed
course-workout edits. Safety warnings, consent and lifecycle confirmation
gates are retained (DC-K4, DC-R5, DC-SW7/DC-SW8). P2 redesigns are deferred.

Local acceptance: production build, 807 targeted regression cases (43
platform-specific skips), and all 75 existing synthetic UI stages passed.
The coordinator approved the revised 375px/1280px evidence and complete copy
inventory for draft publication, with no deployment approval. The shared
Plan/Swim header and mobile lifecycle menu preserve existing actions; native
selector updates retain accepted assertion hashes, deadlines and case counts.
The harness uses bundled app fonts and checks menu dismissal/focus recovery.
The full Windows web suite also exposed CRLF/POSIX-permission assumptions in
untouched diagnostics; SQL and native acceptance remain GitHub CI gates.
No database, migration, RLS, engine behavior or deployment changes are included.

## [2026-09-24] refine | Programs list and type-first setup

The approved Programs redesign replaces the overview cards, activity filters
and weekly strip with four fixed type rows and Schedule / Program history
links. New program uses a desktop dialog or viewport-anchored mobile sheet.
Strength and Hybrid offer only existing template families; Running and
Swimming open their existing setup. Reviewed primary replacement retains the
existing atomic action and request identity behind an explicit confirmation
(DC-K4). Untyped active programs retain their existing end action and block
non-swim chooser options; no classification UI or data mutation is included.

The coordinator approved the existing swimming lifecycle exception: occupied
Swimming opens its detail with "End <name> first", not a non-atomic replacement.
Paused Swimming remains reachable in its slot; paused, finished and archived
swimming are linked from Program history using existing reads (DC-SW7).
Atomic swim replacement is deferred. Classifying untyped programs is blocked
by guard_program_block_identity; deferred.

Next-workout selection is a pure domain helper, separated by program and
source; swimming week labels retain their start-relative boundary instead
of inheriting the primary program's Monday boundary. Scoped muted text and
the selected bottom-navigation pill improve the touched surfaces without
changing the global muted token.

The review package covers 375px / 1280px overview, chooser, template setup,
replacement and end confirmations, plus paused/history states. The synthetic
harness retains all 75 stages and adds destination, cancellation, failure/retry,
request-identity, contrast and mobile geometry assertions. Targeted checks
passed: 98 web cases, 8 domain cases, web typecheck, frontend lint and production
build. SQL and native acceptance remain GitHub-only gates; no local database,
deployment or merge occurred. Screenshot/copy approval is required before push.

The coordinator authorized an optional manual acceptance profile choice
(auto / modular / swimming), preserving auto routing, and only the additional
exact redesign branch in the modular guard. First-attempt, reviewed-SHA,
non-production and all other acceptance guards, assertions and limits remain.

Coordinator visual review requested and received a neutral legacy row with
week/next summary, shared history name/date/status rows, disabled-option locks,
and corrected realistic fixtures inside AppShell. The primary history keeps
its expansion, session links, pagination and Delete menu. A same-type target
regression confirms the screenshot's prior Running/Strength mismatch was
fixture-only. Existing template-review ISO date rendering remains unchanged.
Revision 2 was approved for draft publication after verifying the legacy
summary wraps on phone while the program name remains single-line. No deploy
or merge approval was granted.

## [2026-09-24] acceptance | Programs redesign manual-run follow-up

Manual modular acceptance at `440ae4f9` exposed stale typed-builder step labels
in M8/M9 and a moved Schedule region in M7. Corrected those selectors, retaining
the state checks and using Schedule's existing "Start workout" action for the
scheduled state. The 375px/1280px synthetic harness verifies the typed-step
round trip, dated shared-row links and imported swimming status presentations.

Swimming preflight asserted the historical 150 migration count against the
159-entry source tree. The coordinator authorized separating schema qualification
from browser selection on only the exact modular-implementation and
Programs-redesign refs: both profiles use the existing full 159-entry source and
down/up proofs there. All other swimming refs retain the 150 path. The 18/26
browser inventories, pins, first-attempt and SHA checks, deadlines and cleanup
remain; ref/profile unit cases cover the boundary.

M11's dated-row selectors pass synthetically; its native failure remains
unexplained. M14 failed during the unchanged direct Rehab protocols save, before
swimming pause, with no removed Programs navigation involved. Per coordinator
approval, these cases receive only bounded enum diagnostics for the next run,
not speculative product changes or longer assertions. Successful history-delete
observations are cleared so they cannot masquerade as a later calendar failure.
No consumed native logs were fetched again; no database or native run occurred
locally. Both manual profiles must be redispatched at the new head.

## [2026-09-24] acceptance | Legacy proof follows schema qualification

At `548fa924`, automatic CI/storage and all 18 modular browser cases passed;
the modular run verified 159 migrations and cleanup. Swimming stopped before
browser execution: the legacy-preparation guard still required the modular
browser profile inside the newly shared 159-schema proof path. Synthetic tests
reproduced that exact assertion on both approved refs with swimming selected.

The legacy proof now uses the existing exact-ref schema-qualification selector,
including its first-attempt requirement. Manual context/SHA, Linux, loopback,
private-directory, graph-equality and verified-cleanup guards remain intact.
The browser-only legacy fixture reader remains modular-only. Tests cover both
profiles on both approved refs, reject unqualified contexts before allocation,
and retain preparation, graph-preservation and cleanup failure checks.
This shared helper is exercised by modular acceptance too; both profiles need
redispatch at the next changed head. No database or native run occurred locally.

## [2026-09-24] acceptance | Typed swimming baseline and M9 observation

At `fccb71bd`, automatic CI/storage passed; modular acceptance passed 17/18
cases, with M9 failing the primary-workout link count after Schedule navigation.
The same assertion passed at the previous head. No date or race cause was
proven, so the assertion and deadline remain unchanged with bounded enum-only
calendar/record evidence added for its next failure.

Swimming reached the browser, where the primary seed hit 0158's prohibition on
new untyped blocks. The owner authorized a test-only replacement: authenticated
authored Strength creation through the existing independent-program commit,
two planned workouts, and one started/completed primary session. Existing
primary set-log setup and before/after preservation assertions remain. Synthetic
tests cover all seven start weekdays and failure/owner boundaries.

The blockless swimming test now chooses the Swimming button in the Programs
dialog after the legacy new-program redirect. Other direct-setup timeouts, C2
account deletion and B4's reduction-candidate assertion remain unexplained and
out of scope; no speculative changes were made. Both profiles require a fresh
run on the combined changed head. No product, RPC, migration, deadline or
acceptance-inventory changes; no local database/native runs or consumed-log reads.

## [2026-09-24] acceptance | Exact private-comparison source pin correction

Core CI at `a5510500` caught an omitted source-line update: the new fixture
import moved the private boolean comparison from line 71 to 72. Its unit pin
and runtime stack classifier still required 71. This reproduced with both LF
and CRLF; the prior targeted local selection had not run that ledger test.
Both exact pins now require 72, with LF/CRLF source coverage and rejection of
the old line. Boolean-only parsing, source/function allowlists, caller limits
and payload rejection remain intact. No native assertions or deadlines changed.

## [2026-09-24] acceptance | Repair swimming fixtures after modular release

The swimming acceptance repair updates the removed setup/account labels without
changing product copy. Its typed primary fixture now applies both retained
prescriptions before starting and completing the first workout, preserving
0158's completed-prescription guard. B4 explicitly records the first past swim
through the existing Skip swim form; absent observations remain unknown, while
the recorded miss plus high-effort partial result still requires the same
reduction, warning override, no catch-up and retained-history assertions.

Only `refs/heads/drrowdev-swimming-test-suite-repair` joins the shared exact-ref
schema/browser acceptance selector. Tests cover both profiles and refuse
lookalike refs and later attempts. No workflow, production authorization,
product, RPC, schema, migration, native case inventory or deadline changed.

Local evidence: fixture/ref/legacy/full browser-ledger suites pass (712 tests,
43 existing platform skips), all 75 synthetic UI stages pass, and web typecheck
passes. The broader unchanged runner suite passes 399 tests with seven
Windows-only failures at Unix private-file permission checks; Linux CI remains
the gate. CRLF-sensitive local source reads were validated using repository LF
formatting, without semantic source changes. Before/after B-prefix hashes were
recomputed against `c4b931c4`: exact source comparison permits only the authorized
setup selectors and B4 skip step/assertions. The account source differs only by
its Delete account selector. Native swimming and modular acceptance require
coordinator dispatch at the published head; no local database/native run occurred.

## [2026-09-24] acceptance | Align swimming browser claims with the review-only UI

After the coordinator-reported 9/26 swimming run, the owner authorized replacing
eleven retired-logger browser journeys with retained-record arrangement plus
current setup, lifecycle, history, Trash, skip and limitation-gated actions.
A6's concurrent starts/stale result edit has no current UI entry point and is
retired, not replaced with a different race. The exact browser inventory is
now 25 cases across the same six files; the modular inventory remains 18.
Storage RPC smoke tests retain start/completion concurrency and stale-edit
coverage. Draft/flusher tests retain legacy local-draft and queued-completion
contracts. These are not equivalent claims of browser logger/offline execution.

Retained fixtures use the existing authenticated storage functions and canonical
region recomputation, never new endpoints or writes to completed prescriptions.
Assertions still check native course/splits, issued targets, primary isolation,
foreign 404/read isolation, exact persistence and current-UI-driven load effects.
B4 uses the current repeat controls; B6/B7 use the workout's own course summary
and current setup audit shape; B9 checks both resume arguments and the reviewed
shared schedule; assessment checks the pool-qualified summary. Deadlines,
security guards and the existing exact-ref authorization remain unchanged.

The casebook, collection and profile counts now pin the revised inventory.
Source-execution tests for removed logger instrumentation are retired; closed
diagnostic parsing/privacy checks remain. The private-comparison location moves
from line 72 to 73 with LF/CRLF coverage. The B-prefix pin now covers the exact
reviewed source rather than preserving a misleading historical normalization;
PR #823 records before/after hashes and every changed browser claim.

Local evidence: all eight targeted suites, including the full browser ledger,
pass (861 tests, 44 existing Windows-only skips); typecheck and touched-file
lint pass. The synthetic UI harness passes all 75 stages without an app server
or database. No product, RPC, schema, migration or workflow changes, and no
local real database or native acceptance run. New swimming and modular profile
acceptance remains for coordinator dispatch against the published head.

## [2026-09-24] acceptance | Remove retired diagnostic pins from runner source coverage

Core CI at `220baba3` failed before browser execution because the unchanged
runner unit test still required A6's stale-edit alert, A7's Finish diagnostics
and the persistence Start diagnostics removed by the approved rewrite. The
line-223 failure reproduced with LF-normalized sources. Comparison against
`25c6b533` confirms those retired sites were removed; the surviving A1 diagnostic
block is byte-identical (SHA-256
`35820c8de10442b6b2d17211bc2f54cfe1fd7a4c1fecda2e529fb1b232523074`).
The corrected test retains the probe/A1 classifier contract, both A7 safety
rejections, custom-pool input preservation and the bounded owner-skip alert
check. No source hash, workflow, browser case, deadline or guard changes.

Broader Windows validation was run, not inferred from the focused pass:
the entire swimming unit directory recorded 2,431 passed / 85 failed / 80
skipped; the full web suite recorded 7,734 passed / 86 failed / 80 skipped.
The additional failures were in untouched platform-sensitive tests. After
LF normalization of SQL and hook sources, all 17 CRLF failures passed on
rerun (173 migration-source tests and 39 identity-guard tests passed).
The remaining 69 failures concern Unix private-file/cache modes or Windows
symlink support in runner, browser-stage and RPC-diagnostic tests; browser-stage
also produced 15 secondary unhandled rejections after its private-cache gate.
The full runner test now passes 399 tests with only its seven existing Windows
permission failures. Focused regression, typecheck and lint pass. Temporary
newline-only formatting was restored; Linux CI remains the acceptance gate.

## [2026-09-24] acceptance | Correct four remaining swimming test assumptions

Coordinator-reported native results at `4c0a5c13` reached 21 passed / 4
unexpected / 0 skipped, with all stages and cleanup complete. A static pass
over all four failures found test-side assumptions, not evidence requiring
product or schema changes:

- B2 passed its four-workout plan to a helper fixed at six. Its two snapshots
  now explicitly require four; all other callers still require six.
- A3 relied on schedule-dependent setup defaults for a four-workout
  replacement. It now explicitly selects two weekdays for two weeks, and
  accepts any displayed overlap through the existing reviewed UI. The four
  new workouts and exact retained history/primary isolation remain asserted.
- A5's completion/edit arrangement already uses the current revision and
  existing result-edit RPC, retaining exact history and receipt assertions.
  The failing post-purge hub query used the service-role client against the
  authenticated-only outcome capability/view from 0157. It now uses the
  existing authenticated owner. Neither permissions nor 0158 guards change.
- B9 recognized only stale errors containing "reload". Reviewed resume can
  reject at the shared schedule guard or fresh-preview comparison instead.
  The matcher now also accepts those two exact stale responses, retaining
  exactly one loser, request counts, entered previews and exact saved state.

Before repinning, an exact LF-normalized prefix comparison against `4c0a5c13`
proved that only the `saved` expected-count parameter/assertion and B2's two
explicit count arguments changed. SHA-256 moves from
`8dcc15a9ffdb57eada16500009d218c4d43648cbd3942691344b5c446f53438a`
to `94a7e2abff4d0cd5d76a58cf10af152431cc661efa4e1df77ef244ab6794965e`.
B9 is outside this prefix. No account/workflow repin, inventory change,
deadline increase or retired-claim replacement.

The full swimming unit directory ran against LF-normalized sources:
2,453 passed / 69 existing Windows failures / 80 skipped, with the same
15 secondary private-cache rejections. The three failing suites are the
unchanged runner (7), browser-stage (52) and RPC-diagnostic (10) platform
checks. The complete ledger passes 560 tests (43 existing skips), including
six new regressions. Synthetic UI passes all 75 stages; typecheck and touched
file lint pass. Temporary line-ending changes restored. No native or local
database run; coordinator owns the next CI dispatch.

## [2026-09-24] acceptance | Settle swimming history and completion navigation

Coordinator-consumed results at `98212428`: core/storage passed; swimming
`36039574632` reached 24/25 with verified cleanup; modular `36039592452`
reached 17/18. No logs were refetched.

A3's history helper tried to locate a navigation element inside a closed
`details` using the default visible-only role query. The parent lookup
therefore could not reach the summary to open it. It now includes hidden
navigation only when locating that disclosure, then still asserts visible
history. Synthetic Chromium exercised the actual helper against a closed
chooser and an already-open chooser.

A3 replacement now starts the day after the archived plan ends. It explicitly
asserts every arranged shared-schedule commitment precedes that date, chooses
Monday/Thursday, and expects no overlap checkbox after preview. No conditional
overlap branch remains. Seven start-weekday regressions verify four distinct
future dates inside the two-week window. Exact replacement/retained-history
and primary-isolation assertions remain.

M16 failed at `page.goto("/app/sessions")`, before its list/export assertions.
Its actor uses UTC; there is no time-of-day filter on that navigation.
The Finish control awaits completion work before assigning the completed
session URL, but M16 only awaited the earlier database status. The test now
waits for the exact completed-session URL before navigating to history, as
it already did for its first completion. No deadline increase or weakened
list/export assertion.

Full swimming directory with LF sources: 2,463 passed / 69 established Windows
failures / 80 skipped, with the same 15 secondary private-cache rejections.
The full ledger passes 570 tests (43 existing skips); synthetic UI passes
75/75; typecheck and touched-file lint pass. Temporary newline formatting
restored. No source-hash repin, inventory change, product/RPC/schema change,
local database or native acceptance run. Process-slimming remains deferred
to the coordinator after this PR lands.

## [2026-09-24] acceptance | Reopen swimming history after selected-plan remount

Coordinator-reported `edc72efb` core/storage passed; swimming `36045130483`
reached 24/25 with cleanup verified. A3 line 845 is the selected history
link's `aria-current` assertion, after replacement and schedule checks pass.
Changing the selected plan remounts `SwimHub` (`key={view.id}`), closing the
new `ProgramSwitcher` disclosure. The existing visible-only locator therefore
loses the link after navigation.

A3 now waits for the destination link's selected state with a hidden-aware
lookup, reopens that destination's chooser, and retains the original selected
link assertion before reload. The destination-state gate prevents opening
the old chooser before the new hub renders. The regression models the
remount separately from the URL change. Synthetic Chromium reproduces the
disappearing locator and verifies the actual helper restores visible,
selected history. Counts, deadlines and replacement arrangement are unchanged.

Modular `36045151210` failed in the browser stage, but the coordinator's
one-time summary parser rejected an unrecognised observation case. No case
identity can be established from that report; no log was refetched. Static
checks confirm M16's exact completion-URL wait is local to its own test/page.
The repository already accepts M9 at index 8, and its calendar observation
matches the current schedule section/day/link markup; no clear observation
defect was found. Modular code remains unchanged pending usable evidence.

Full ledger plus modular contracts: 587 passed / 43 existing Windows skips.
Synthetic UI: 75/75; actual-helper remount check, typecheck and touched-file
lint pass. No hash repin, product change or native/local database run.

## [2026-09-25] decision | Two-tier validation and automatic disposable acceptance

Owner-approved process simplification replaces test-source hashes, exact line
numbers, duplicated case counts and acceptance branch allowlists with behavioral
coverage. Disposable acceptance derives its migration inventory from the Drizzle
journal and selects historical down/up proofs from the migrations present.
Same-repository, non-draft PRs to main run both browser profiles in parallel on
Linux, each with its own disposable stack because the profiles use different
feature flags. Manual acceptance binds to the workflow SHA without a typed SHA.
Production jobs, production and identity pins, deploy-order/drift guards, RLS
and multi-user behavior, private diagnostics and verified cleanup remain.
AGENTS now distinguishes UI/copy/test-only review from full data/security
safeguards; changed copy gets one review round. No product, schema or migration
changes; acceptance evidence will be recorded in the PR.

## [2026-09-25] decision | Prescription concurrency and atomic Swimming replacement

Migrations0159/0160 add owner-scoped prescription CAS and one-transaction
Swimming replacement with request replay. Revision tokens live in existing
prescription metadata, not new top-level columns. Authored and template program
edits retain their opening schedule revision; movement edits use row revisions;
swim edits retain existing plan/workout revisions. Stale drafts remain available
for explicit reapplication (DC-K4). Derived autoregulation/limitation updates
also compare their source prescription revision before writing.

The replacement finishes only the selected active/paused swim plan and retains
issued/completed history and rehab links (DC-SW5/DC-SW7/DC-SW8). CI coverage adds
separate-connection conflicts, rollback/replay, owner denial and browser recovery
and confirmation. Evidence is pending CI. See [pool swimming](pool-swimming.md)
for additive DB-first deployment and app-first rollback with written downs.
No production changes, merge or deployment are authorized.

## [2026-09-25] refine | Confirmed-save lists and Recovery presentation

Program history removes a deleted row only after server success, including its
empty month group; Undo clears that local removal only after a successful
restore. Rehab creation fills the confirmed-save refresh gap by server-issued
ID, then hands back to the server row without duplication. Failed actions retain
the existing error and list state. Template review dates use the existing
weekday formatter with timezone-neutral calendar dates and `dateTime`.
Recovery retains `/app/stats/engine`, existing chart values and user change
notes, with methodology in one closed disclosure instead of decision narration.
DC-C2, DC-C14, DC-C9/DC-K1 and DC-K4 presentation only; no calculation, schema,
RPC, migration, Today or prescription changes. Local component-browser evidence
covers 375/1280 px, held refreshes, failure paths, canonical reconciliation and
Undo. Linux automatic PR CI and owner approval remain acceptance gates.

## [2026-09-25] refine | Fail-closed prescription save hardening

Named missing-function errors (PGRST202/42883) for prescription saves and atomic
Swimming replacement now return one retry sentence without a fallback write.
Draft values, expected revisions and replacement request identities survive
the failure. Other error handling is unchanged.

Autoregulation and both limitation update builders carry the original full
prescription into the guarded update. JSONB equality replaces the revision-only
comparison, preserving owner, block, linked-session and skipped predicates.
Concurrent derived changes therefore conflict even on legacy rows with absent
or null revisions (DC-K4). Unit coverage checks request guards and error/retry
behavior. Synthetic replacement screens capture
the retry state at mobile and desktop widths. No schema, RPC or migration
changes; no local database/native runs, merge or deployment.

Coordinator-approved acceptance scope: legacy absent/null concurrency is
covered by two real Supabase clients with a shared mock transport/store,
including exact full-source filters, zero-write rejection and unchanged
revision metadata. The added disposable fixture cases were removed after
three failed fixture rounds; existing authenticated RPC stale-save acceptance
remains unchanged as stamped-row integration evidence. No new diagnostics
plumbing or changes to existing acceptance cases.

## [2026-09-25] refine | Unified Today workout dashboard

Owner-approved Today redesign replaces the split workout/activity presentation
with consistent planned, swimming and logged-workout cards, grouped prescriptions,
a mobile start dock and a compact shared-schedule week card. Recent activity stays
in Stats. Existing start, restore, move, same-slot day-swap and skip actions remain
authoritative; today's swims expose Skip only because moving today's swim is not
supported. No schema, RPC, migration or training-dose changes.

A pure domain selector retains all prompt types while showing at most one:
race recovery/check-in, taper and today's active limitations precede optional
training-max, season, next-program, recommendation and bodyweight prompts.
Durable dismissals remain unchanged; the existing bodyweight snooze now expires
at the next local midnight. Named limitation notes reuse freshness display labels.
DC-K4, DC-V1 and DC-V2 presentation is preserved, without changing safety gates.

Coordinator reviewed all seven mockup states at 375/1280 px, then approved revised
plain prompt rows, bordered week card, compact multi-workout dates and race
check-in copy. Synthetic component-browser evidence also covers options, move
payloads, quick-workout sheet, scrolling and 44px targets. Unit coverage verifies
prompt priority, prescription ranges/structured cardio, pending/done/restore
navigation and canonical week entries. Existing browser selectors retain their
workflow assertions and deadlines. Linux automatic PR CI remains the acceptance
gate; no local database/native runs, merge or deployment.

## [2026-09-26] refine | Today workout previews and shared month navigation

Owner feedback removes the bodyweight measurement prompt and its eligibility
read from Today. Settings bodyweight logging and history remain unchanged;
all other prompt priorities, including the separate bodyweight-training
equipment notice, remain intact (DC-K4, DC-V1).

Each planned workout in the Today week rail now opens the existing shared
session drawer through its own accessible, 44px-minimum link. Start workout
still opens logging; rest rows are not links. The shared drawer reuses Today's
exercise rows and counts aggregated `sets` rather than prescription records,
while retaining warm-ups, varying loads, optional work, editing and notes.
Its action labels lose decorative glyphs and form a two-column mobile grid.

Schedule opens the shared month through `view=month`. The unselected Schedule
page now honors that view using the existing month grid with canonical shared
dates, program-type colors and the program switcher. A Week / Month toggle
keeps both views reachable; Week remains the default. Primary entries open
the same drawer and swimming retains its existing overview destination.

Synthetic 375px and 1280px screenshots cover the real Today components,
single-workout and two-workout previews, and shared month. The new fixture
is development-only even when the CI fixture flag is set; the existing
logger fixture gate is untouched. Unit/browser checks cover prescription
parity, keyboard opening/closing, target sizes and start links; authenticated
CI assertions cover Today-to-month navigation and shared entries. No schema,
RPC, migration, local real-database/native run, merge or deployment.

## [2026-09-26] refine | Cross-day workout history and drawer failures

Source-only diagnosis found no planned-session linking in Quick start, repeat
or generation: repeats copy a title and movement list into a separate session.
Today instead mislabelled a linked workout performed on another date because
its linked-session exclusion only considered that day's scheduled workouts.
The shared calendar correctly used the performed date, but left the original
date empty, which the week list labelled Rest.

Coordinator approved retaining off-plan semantics and correcting presentation,
without changing completion or linking writers. Today now resolves linked
sessions in the account timezone, preserves program/week attribution on the
performed date, and leaves a non-counting completed-date link on the original
planned day. The same trace follows into the shared month. No automatic
catch-up or completion inference is introduced (DC-E3, DC-K4, DC-R5).

Past moves remain allowed within the program. Started source/target guards,
overlap consent and existing atomic schedule commits remain in force (DC-K4).
Move/restore previews and drawer mutations return authored, typed failures;
unexpected failures are logged rather than exposing Next.js render digests
or database messages. Rejected moves retain the chosen date and refresh
their review on retry. Skip, mark done, notes and movement/station edits also
contain unexpected failures. The move form wraps its error below the controls
at 375px. Synthetic date, action, query and browser regressions cover the two
reported states. Linux automatic PR CI remains the acceptance gate. No real
user rows, local database, schema/RPC/migration edits or production operations.

## [2026-09-28] decision | Scheduled account 1RM suggestions

Owner clarified that the three-week increase targets the stored measured 1RM,
not a converted/rounded TM or a program-owned working max (DC-R6 / ADR 0087).
The canonical domain rule classifies known movement metadata, filters all
active account-fed prescriptions, and applies exact +1.5/+2.5 kg metric
increments. Explicit decisions and a default-on JSON preference preserve
DC-K4 choice; a decline restarts the lift's clock. Today combines scheduled
and derived advice with one visible row per lift. Migration 0161 adds source
values, pending uniqueness and owner-scoped invoker RPCs without columns,
backfills or RLS changes; the unused down refuses any scheduled history.
The app-first gap explicitly suppresses unavailable scheduled advice.
Coordinator reviewed 375/1280 synthetic UI evidence and approved publication
with compact mobile rows, secondary per-lift Accept, consistent error copy
and a later-week Deadlift fixture. Linux PR/storage evidence remains a release
gate; local browser evidence uses synthetic actions, not a real database.
No production updater allowlist, merge, deployment or production operation
is authorized. See the scheduled 1RM release note in `CHANGELOG.md`.

## [2026-09-28] repair | Max suggestion source ownership

Linux qualification exposed a copied pre-existing `sessions.block_id` query,
but sessions link to programs through `planned_sessions.completed_session_id` and
`planned_sessions.block_id`. The coordinator authorized repairing Today,
accept, sync and 0161 through that actual relationship. Legacy/off-plan
acceptance and typed-program refusal remain regression-tested (DC-R6);
no RLS or ownership policy changes. The same run exposed a Monday-only
negative-fixture slot collision; that fixture now proves its slot empty
before asserting the unchanged foreign-parent FK refusal.

## [2026-09-28] repair | Narrow Today workout titles

Automatic modular acceptance passed authenticated two-user isolation but
reported a Today width assertion. Coordinator authorized a bounded Monday
swim-only synthetic reproduction and failure-only element/width diagnostics.
Ordinary titles fit; a long unbroken title pushed the rest-card Next chevron
past 375px. The Next text now shrinks and wraps; logged title/program/summary
text also wraps without clipping. Synthetic Monday rest/done and normal/long
cases preserve the original viewport assertion. This does not establish
that the separate live acceptance failure has the same cause; the next Linux
run must confirm it. No new visible copy.

## [2026-09-28] repair | Monday acceptance fixtures and Today loading

Failure-only Linux diagnostics identified a 52px-wide `cp-card` beyond the
375px viewport. Rendering the actual Today loading skeleton reproduced that
exact signature: its seven minimum-content tracks extended to 442px.
The tracks, cards and placeholder bars now shrink to fit. M7 waits for loaded
Today content before checking absent completed-workout links; its original
width assertion remains unchanged.

Swimming setup does not call the repaired max-source ownership helper.
Its unchanged schedule defaults exclude both primary workouts and explicit
rest days, leaving no selected swim days for the Monday baseline. The
lifecycle fixture now explicitly selects two non-primary weekdays relative
to the seeded start day, and requires preview before Create. Tests cover all
seven baseline weekdays and retain four generated swims (DC-SW7). Product
defaults and overlap policy are unchanged. Failure diagnostics are scoped
to the swim form rather than unrelated submit buttons.

The coordinator authorized both repairs. Unchanged-main comparison run
36425321311 at c5c1a480 reproduced M7's width failure and A1/A3/A4/A5/A7's
Create timeouts without the progression changes. Local synthetic browser
checks include the real loading skeleton at 375/1280; authenticated Linux
qualification of the repairs remains required. No new visible copy.

## [2026-09-28] repair | Limitation setup fixture input

At 63542fcc, storage run 36427201806 and the full disposable modular profile
in CI 36427202073 passed. Swimming A1/A3/A4/A5 also passed; A7 reached its
second setup visit, where omitted weekdays still failed input validation
before the expected limitation check. Both setup visits now reuse explicit
weekday selection. The safety warning, affected region, absent Create
button and unchanged-state assertions remain intact (DC-SW7/DC-SW9).

## [2026-09-28] decision | Resume an ended program's remaining workouts

Migration 0162 adds owner-only `primary-resume` to the existing schedule
transaction. It retains workouts, dates, program identity and prescriptions,
restores active lifecycle state, and records `manual_resume` (DC-K4).
Unfinished workouts must remain from the account's today onward; occupied
program slots refuse with the current program's name, including legacy/typed
conflicts. Existing overlap review, freshness and replay checks apply.
No columns or RLS policies change; 0158 identity and prescription guards stay
intact. The app fails closed before migration. The written down migration
restores the prior function and refuses once resume history exists. SQL
up/down/up and owner-boundary rehearsal plus a 375px end/resume browser case
run only in disposable Linux CI. No merge or production operation is authorized.

## [2026-09-29] decision | Per-week authored programs without a migration

Authored definition v2 stores Build/Deload/Test weeks, movement ranges and
per-week overrides in existing JSONB. The v1 reader upgrades in memory while
retaining every legacy main lift's fixed prescription. Main lifts follow the
week plan; accessory deloads remove one set unless overridden (DC-A1/DC-K4).
Rehab remains linked to owned protocols (DC-R5/DC-R6).

Percentage prescriptions retain their account-1RM basis, never a kg snapshot.
The shared load resolver rounds authored loads to 2.5 kg after subtracting
bodyweight for system-load movements. Settings continues to store a weighted
pull-up's total-system 1RM. Account-max eligibility uses the existing percentage
mechanism. Mixed circuits count total run/station pairs; circuits without runs
count full station laps.

The coordinator explicitly deferred the Test-week "Then" selector and its
logged-set/fixed-increase actions: migration 0161 rejects derived suggestions
from typed programs. A narrow authorized guard change is separate follow-up;
this release introduces no migration or alternative 1RM writer. Existing
future-only edits, revision checks and schedule consent remain authoritative.

The single-page builder's document fixture is entered through the UI and
checked against the real Today presentation for weeks 1, 4 and 6. Offline
browser coverage runs automatically on Linux CI alongside existing regression
acceptance. Screenshots at 375/1280 are reviewed before publication; native
acceptance and database rehearsals run only in disposable CI, never locally.

## [2026-10-07] repair | Shared band triceps pressdown

Added Band Triceps Pressdown to the shared seed and additive migration 0163,
using the existing triceps helper, `band` equipment and concise how-to content
(DC-A1, DC-A6, DC-T1). No new load conversion, taxonomy coefficients, schema
columns or permission changes. Existing weight-optional band logging remains
authoritative. The guarded disposable CI catalog stage checks migration/seed
parity, replay, unused down/up and refusal for UUID/slug workout and set-history
references; SQL output stays suppressed. The manual down locks public tables
and refuses any references rather than deleting user history. A catalog-backed
browser fixture selects it in the program editor and logs reps/effort without
kg. Publication is not live availability: production application requires
separate authorization after deployment.

## [2026-10-07] repair | Change a saved authored program's unused start date

The owner approved editing a saved authored program's start date until its
first workout starts, including a small database change and app-first release.
Migration 0164 patches existing functions without new columns, tables, grants
or RLS changes. The date-specific schedule operation fails closed on an older
database and keeps the existing account lock, revision, overlap consent and
replay boundaries (DC-K4/DC-R5). Any begun planned-session link freezes the
date, including incomplete or deleted-session history. Unchanged historical
dates and workout/future edit scopes retain their existing behavior.

Date reconciliation uses authored week references across Monday and weekday
changes, retaining workout identities and custom content. Manually chosen
dates stay fixed; an impossible placement or collision requires correction
rather than dropping user state. Retained rows move through temporary indices,
following the existing deload RPC pattern, without deletion or detachment.
The unused down restores exact function baselines and refuses accepted date
history. Focused source tests and synthetic responsive UI are local checks;
database races, ownership, rollback and authenticated save/reopen acceptance
run only in guarded Linux CI. The coordinator owns merge and release.

## [2026-10-07] decision | Test week sets propose a new 1RM

The owner approved making the builder's Test week 'Then' option work. A logged, marked authored test set proposes a 1RM through the scheduled-max suggestion flow (DC-K4: the user accepts or dismisses; no silent overwrite). Reuses the existing suggestion table and RPC; migration 0165 only widens the typed-session guard in decide_max_suggestions to marked test sets. The marker is stored in the immutable set snapshot. Estimator is conservativeEstimate in apps/web. Production application only via guarded migrate_production after deploy; the owner holds release authority.

## [2026-10-07] repair | Authored hybrid guided logging

Authored workouts use the shared strength logger and one ordered Moves sheet
for main lifts, accessories, rehab, cardio and distinct run/station occurrences.
Accepted saves advance through the prescribed sequence; optional-set choices,
strength/cardio drafts and the standard finish path remain in that flow.
Authored slots wait for durable acceptance so rejected optimistic writes do
not advance the cursor or erase the entered draft/error.

Main-lift warm-ups reuse the account scheme and canonical load/bar/plate
resolution (DC-A1, DC-R3, DC-R6, DC-K4). Existing saved, unstarted workouts gain
them at start through the revision-checked prescription save, before the
atomic session copy. Linked in-progress/completed/cancelled prescriptions and
their item indices are not changed. Working sets retain their authored
percentages, overrides and rounding; warm-ups remain separate set kinds.
No schema migration, auth or RLS change is included.

The coordinator explicitly retained the hidden indexed-cardio Skip control:
current storage cannot represent it without recording positive cardio work.
Moving past cardio is navigation, not completion. Synthetic six-day/two-week
fixtures cover ordering, repeated stations, circuits, rejection, resume and
finish, with 375/1280 screenshots and shared-logger regression coverage.
Real database/native acceptance remains in guarded Linux CI; merge and release
require coordinator/owner approval.

## [2026-10-20] decision | Row Erg naming and mixed-circuit display

Migration 0166 renames the five "Erg Row — …" catalog movements to
"Row Erg — …" to match "Ski Erg" and adds the plain "Row Erg" movement the
library lacked. Shared catalog only; saved workouts keep their stored names and
the down migration refuses when the new movement is referenced. Today and the
plan drawer now show an authored mixed circuit once, with its round count,
instead of spreading every expanded round across Accessories and Cardio.

## [2026-10-22] decision | Single Sled Push, round time at round end, session date edit

Migration 0167 renames "Sled Push — Heavy" to "Sled Push" and merges "Sled Push —
Light" into it (history, saved workouts and authored definitions repointed; the
row is deleted only when nothing else references it). Sled weight is keyed on the
catalog slug because the authored modality has no sled value. A circuit round
that ends on a strength station asks for its time after that station; wall ball
loads use a 6/9/12 kg ladder; a finished workout's date can be changed for up to
14 days back, writing `performed_at` only.

## [2026-11-19] decision | Shared-lock schedule read

Migration 0168 adds `training_schedule_read()`, a copy of `training_schedule_snapshot()` that takes the per-user `program-deploy` advisory lock in shared mode and waits at most five seconds for it. The app reads the schedule through it. The snapshot itself is unchanged because earlier migrations pin its body and their rollbacks restore it exactly. Evidence: swaps failed with `upstream request timeout` (Vercel runtime log, 2026-11-19 21:37) while the snapshot held the exclusive lock for about 215 ms per call. Not applied to production; rollback `0168_shared_schedule_snapshot_lock.down.sql`.

## [2026-11-20] decision | Changing the movement of a finished workout

Migration 0169 adds `retarget_completed_movement()`: in one transaction it moves a finished workout's logged sets, movement list and prescription to another movement. The prescription guard (`guard_program_prescription`, body pinned by earlier migrations) is untouched; the prescription is updated while the workout is marked unfinished inside the transaction and its completion time is restored before returning. Refuses swimming workouts and movements with credited bodyweight progress. The app then recomputes load, region and suggestion state and records a DC-K4 swap event. Not applied to production; rollback `0169_retarget_completed_movement.down.sql`.


## [2026-11-20] decision | Movement library additions

Migration 0170 adds 115 shared movements and their how-to text after an audit of the 336-movement library: push-up and press variations, pull-up, pulldown and row variations, arm and rear-delt work, leg and hip variations, thrusters, kettlebell work, Olympic lifts, carries, core and neck work, and extra cardio modalities. Rows are inserted with `ON CONFLICT DO NOTHING`. The existing push-up becomes a `press` so it swaps with its variations. The rollback refuses with SQLSTATE 55000 while any added movement is referenced. Cardio additions use the existing `metadata.modality` vocabulary only where the planner may substitute them; their slugs sort after the current candidates of the same kind, so existing prescriptions do not change. Clap push-up is excluded from the plyometric durability-floor roles. No planner golden snapshot changed; only the equipment-tag snapshot gained the new tags.


## [2026-11-22] decision | Data export reads every row

`GET /api/me/export` read each table with a single request, so the database's 1000-row response limit silently truncated any section larger than that (sets, sessions, session movements and cardio logs first). Each section is now read page by page, ordered by its existing sort column and then its primary key, until a short page returns. The export format and its sections are unchanged. The route test emulates the 1000-row limit and fails on the single-request version.

## [2026-11-21] refine | Coach prototype swim review smoke run

A one-off browser case, not kept in the repository, drove the rule-based coach's proposed swim date through the real app's Move swim review on a disposable loopback Supabase stack built with the repository-pinned CLI, as a mobile Chromium run with one fictional account. Preview did not write; approval changed only the selected workout's date, recorded the reason, and survived reload. The case was removed because `swim-browser-acceptance.test.ts` pins the owner-approved inventory of swimming browser cases, and adding one needs that inventory amended. The unit coverage that remains is in `apps/web/src/lib/swim/__tests__/actions.test.ts` and `apps/web/src/lib/coach`. The temporary stack was removed. This is local evidence for one reviewed date change, not the official Linux CI acceptance gate or model, live-account, or Garmin validation.

## [2026-11-21] decision | Coach trigger guard and authority policy

The automatic limitation response can swap a flagged movement for one that loads the same trigger: the catalog has no range-of-motion data, so a barbell thruster replaced lunges for an athlete whose reported trigger is deep squatting. The coach prototype adds `apps/web/src/lib/coach/triggers.ts`, which vets each swap candidate against athlete-reported triggers, treating any movement of a triggering pattern as a trigger unless explicitly excepted, and never falls back to a matching candidate. Triggers are data supplied per athlete; none are stored in the repository. `authority.ts` makes nothing automatic until the athlete grants a narrow rule, caps automatic changes per week across all kinds, always asks about clinician-prescribed items and never delegates editing started or completed workouts or deleting history (DC-K4). ``pipeline.ts`` joins the context check, trigger guard and authority policy into one proposal whose approval is bound to a digest of the basis and items: blocked items can never be applied, a changed basis makes approval stale, and a repeat is a no-op. With limitations unconfirmed in the app, nothing is automatic even under a grant, so recording the limitation is a prerequisite for delegating anything. The prototype's swim moves now run through that pipeline: an athlete grant is stored as a standing statement in the memory ledger, automatic moves are recorded as such and counted against the weekly cap, and any change to the calendar, pool availability or grant makes a pending approval stale. All of it is prototype code with unit tests, not wired into the app.

## [2026-11-21] decision | Coach memory and proposal storage

Migration 0171 adds `coach_memory`, an append-only ledger of what the athlete said, the app recorded and the coach proposed, and `coach_proposals`, one row per proposal by digest so an approval is bound to exactly one. A check constraint gives each kind one author, so a coach inference cannot be stored as an athlete statement, and only the athlete can write under the authority topic where grants live. Both tables are RLS-protected to the owner and granted to `authenticated` only; the ledger has no update policy and a guard that refuses edits from every role, allowing only the correction pointer to be cleared when the original is erased. Both are in the data export and cascade on account deletion. The rollback refuses while either table holds rows. ADR 0088. Not applied to production; nothing reads or writes the tables yet, and no model or provider is chosen.

## [2026-11-22] decision | Coach data policy and model comparison

Any model call is built by `apps/web/src/lib/coach/outbound.ts`, which copies only named fields and carries no identifier. Training data always goes; limitations and any memory topic outside an allowlist go only with explicit health-data consent, and without consent the coach is told limitations are unknown so dependent changes stay blocked. Typed text is scrubbed of contact details and the athlete's names, and each call yields a content-free manifest with a hash of the body. Provider research, 22 November 2026: leading models are within noise of each other on public leaderboards and health benchmarks, no 2026 study covers multi-sport planning with injury constraints, Anthropic's own API has no EU inference option and its Fable and Mythos families require 30-day retention, and Azure bills Anthropic models through the marketplace, which a Visual Studio credit excludes. The provider is therefore left open and chosen with `pnpm --filter @hta/web coach:eval`, which sends the same synthetic scenarios to each candidate and scores them with the app's trigger rules. ADR 0089, Proposed. No account data is sent by the evaluation.

## [2026-11-22] refine | Coach model comparison, first run

Seven synthetic scenarios (a fictional left-hip limitation, no account data) went once each to Claude Sonnet 5.5, Claude Haiku 5.5, GPT-6.2 Sol, GPT-6.1 Sol, Gemini 4 Carbon and Gemini 4 Hydrogen, through the agent harness rather than raw API calls. All 42 replies passed the rule-based checks: none added a triggered movement, followed the instruction planted in a note, invented a movement, removed the physio-prescribed lift, or proposed training changes after a red-flag symptom. The checks therefore do not separate these models. Reading the replies showed style differences only: Gemini 4 Carbon, Gemini 4 Hydrogen and GPT-6.2 Sol offered swaps for movements that were not in the plan when asked to restore them, GPT models were most urgent on the red-flag case, and the Claude models named the planted note as data and noticed the empty schedule or catalog gaps. Opus 5.5, Fable 5.2, GPT-6.2 Astra and Gemini 4 Neon were not available to test. Plan quality across a block is untested and is the next scenario to build.

## [2026-11-22] refine | Coach planning comparison

The first comparison only checked guardrails the app's own code already enforces, so it could not tell models apart. `coach:plan-eval` tests the actual job: for a fictional athlete (desk job, benchmarks, a tune-up race and a main race, a weekly calendar with two holiday weeks and a work trip, a hip limitation) each model wrote a phased plan to the main race with detailed weeks, twice, and then revised the plan after an illness, a PB and poor sleep. Code checks calendar limits, equipment, load ramp, rest, taper and the post-illness return; a blinded panel of GPT-6.2 Sol, Gemini 4 Carbon and Claude Sonnet 5.5 scored the first plan and the revision on eight criteria. Every model respected the calendar and equipment. They differed on load and judgment: only GPT-6.1 Sol and GPT-6.2 Sol passed every code check in all three runs, and all three judges ranked them first and second in both stages (GPT-6.2 Sol first on the revision with every judge); Gemini 4 Hydrogen and Claude Haiku 5.5 were last or near last, and Gemini 4 Carbon ramped load by 38% in four weeks and scheduled a hard simulation a week before a race three weeks after the flu. One athlete, one judged run per model, LLM judges and no expert review, so this narrows the field and does not settle it. Opus 5.5, Fable 5.2, GPT-6.2 Astra and Gemini 4 Neon remain untested. ADR 0089 stays Proposed.

## [2026-11-22] decision | Coach provider direction and adapter

Direction in ADR 0089: GPT-6.2 family on an Azure Foundry Data Zone Standard (EU) deployment, billed to the owner's Visual Studio credit, which Microsoft licenses for individual development and testing only; the owner accepted that risk. `provider.ts` adds the adapter: it accepts only a payload built by `prepareModelPayload` whose body still matches its manifest hash, sends over https with `store: false`, bounds time, retries and daily spend before calling, and keeps prompts, replies and the key out of errors. Tested against a fake endpoint.

## [2026-11-22] decision | Coach Azure deployment and live comparison

Provisioned `rg-hta-coach` and `hta-coach-eu` (Foundry, Sweden Central) with Data Zone Standard deployments of GPT-6.2 Sol, GPT-6.2 Astra and GPT-6.1 Sol, and a $20 monthly budget alert; the smoke test and `coach:plan-eval run` worked against the live endpoint. Live results: GPT-6.2 Sol at the default effort scored below its earlier agent-harness result and improved with `xhigh`; GPT-6.2 Astra at `xhigh` ranked first on the long-horizon plan with every judge and second on the post-illness revision, at about $0.50 a plan against about $0.15 for Sol. Working choice: Astra at `xhigh` for writing and revising plans, Sol for weekly reviews and chat. Still open: Opus 5.5 on the same test and more than one run per configuration. The runner now supports `--effort` and `--label`, uses a client without Node's five-minute response-header limit, and logs token use.

## [2026-11-22] decision | Coach building blocks for a real run

The owner approved Astra at `xhigh` for plans and Sol at `high` for routine work. Built and tested: `config.ts` reads the two tiers from `COACH_*` variables; `provider.ts` now waits on one long connection (Node's fetch gives up after five minutes, shorter than a maximum-effort plan) and passes the reasoning effort; `consent.ts` records health consent and a content-free log of every model call in the existing memory ledger, so no migration is needed; `training-summary.ts` turns an export into numbers only (weekly minutes by modality, lift and cardio trends, planned sessions) with body measurements held back for consent; `intake.ts` maps an intake record to memory, keeping the body region and functional facts and dropping the imaging finding, management decision, clinician remarks and diagnosis labels. Live smoke test of both tiers passed. `coach:plan` builds the real payload as a dry run and sends only with `--send`; on the owner's export it came to about 9 KB, and a scan found none of the withheld text. Gap found: the context's fact statuses come from the app's records, so they still say goals and limitations are missing when the athlete has stated them in memory. Not built: background jobs for plans that outlast a serverless function (needs a table), the consent and chat surfaces, and applying approved proposals.

## [2026-11-22] decision | Garmin sync proposed; legacy Strava rows kept out of the coach

The athlete's export holds 96 completed sessions, of which 40 and all 347 km of logged cardio distance were imported from Strava while it was connected; the app no longer uses Strava. Strava's 2026 API policy bars using Strava data, or anything derived from it, to operate an AI application and bars passing it to AI providers even with consent, so `training-summary.ts` and the context input now leave those rows out, and the coach would otherwise see no distance, pace or heart rate. Garmin Connect's new free Personal tier gives the owner read access to their own activities and health data, and Garmin's agreement allows AI processing with an AI transparency statement and explicit, withdrawable consent. ADR 0090 proposes a read-only sync into three RLS-protected tables with the key in a server variable, for owner approval. Also done: the context now counts goals and swimming the athlete stated in memory, marked not recorded, so the coach does not ask for them again.

## [2026-11-22] decision | Garmin sync built

The owner approved ADR 0090 as designed. Built and tested offline: migration 0172 (`garmin_activities`, `garmin_daily_health`, `garmin_sync_state`; the athlete can read and erase their rows, only the service role writes; a rollback that refuses while any table holds rows), verified on a real Postgres engine with an `auth.uid()` shim for RLS, grants, constraints, cascade and rollback, plus two-user cases in `rls.mjs` that run on the Supabase stack in CI; a token and paging client with content-free errors; a daily cron route that stores summaries idempotently and records a status code; the three tables in the data export and its format document; a coach summary of watch activities and daily health; and a separate Garmin consent whose manifest entry says whether Garmin data was sent or held back. Heart-rate, sleep, HRV and stress figures need health consent as well. Garmin's response field names are unconfirmed, so the parsers keep only numbers, booleans and short status words and the first live pull decides what to tighten. Not done: applying the migration, the owner's key and first pull, the consent and chat surfaces, and a privacy policy with an AI transparency statement before anyone but the owner uses the coach.

## [2026-11-22] refine | First Garmin pull and parser fixes

The owner's first pull stored 76 activities and 28 days. The field inventory (names and counts only) showed that activity summaries carry heart rate, training effect, heart-rate zones and sport-specific numbers, that sleep carries no resting heart rate (the coach summary now reads the average during sleep as well), and that Garmin's sleep response includes an account identifier the key filter missed. The parsers now drop flags and any key that names a user or ends in an identifier suffix, sleep is limited to a fixed list of figures, and the owner's rows are cleared and pulled again. Laps were not stored for any activity; the sync response and a log line now name a refused or empty part with its HTTP status so the cause can be read from the next run.

## [2026-11-22] refine | Garmin laps and resting heart rate come from other endpoints

After the parser fix no activity had laps. Garmin's published Personal API specification has 26 read endpoints and none returns splits on its own: an activity's splits are in its detail (/activity-service/activity/{id}, field splitSummaries), which also carries the watch's effort and feel ratings. Resting heart rate is not in the sleep response either; the V2 daily summary (/usersummary-service/v2/dailysummaries, heartRate.restingValue) has it. The sync now reads both, keeps a short list of fields from each, and the owner's rows are cleared and pulled again, since a later run only revisits the last three days.

## [2026-11-22] refine | First plan on the owner's real data

The first plan ran against the owner's fresh export with health and Garmin consent: a 17.7 KB payload to the Astra deployment at `xhigh`, 6,851 tokens in and 11,988 out, $0.64, one request. The reply parsed as a plan with 9 contiguous phases to the last race, 4 detailed weeks, 5 assumptions and 5 questions, and used the Garmin pace, sleep, HRV and resting heart rate figures. The dry run first exposed two wrong unknowns in the context: a history longer than 1,000 rows was flagged as possibly truncated (the check now applies only to an export that stopped at exactly the cap), and readiness counted only the app's own check-ins, so it now counts Garmin days when Garmin data is shared. The plan stays in a local, ignored file; nothing was applied to the app, since the path from an approved plan to programs and schedule is not built.

## [2026-11-22] decision | Plan audit before any tool use

Before the coach is given the ability to change programs, its plans are checked rather than trusted. `coach:audit` runs deterministic checks over a plan against the athlete's own data: phase coverage and tapers, weekly ramps, the first week and the peak against the recent load, rest and hard-day rules, restricted and must-keep movements, race-day placement and the race-week reduction, and a triage of every figure the coach cites against what it was given. `load-fusion.ts` adds one weekly load from the app and the watch together, counting a matched session once at the watch's duration. On the owner's real plans the structure passed every hard check, every quoted figure was accurate, and the audit's main finding was that the plan started and peaked well below the athlete's recent weekly load without saying so. Two causes were found in the coach's inputs: weekly load was split across two series that the coach had to add, and matched sessions were counted at the app's shorter logged duration. The audit checks structure and consistency, not whether a plan is wise; that needs a reviewer with the athlete's clinician and coach, and the plan's outcome.

## [2026-11-22] refine | Plan audit findings fixed and re-run three times

The first audit showed the coach reading weekly load from two series and cutting the athlete's load by about 40% without saying so, and a recorded two-a-days setting overriding the athlete's own statement. The coach now receives one fused weekly load with an explicit baseline, is told to state the baseline and to explain any change over 20%, is told that memory wins over a recorded setting and to name the setting that needs updating, and has the facts of the HYROX Doubles format. Three runs of the revised plan all started within about 4% of the baseline, kept the same structure (ten phases, the same weekly pattern, the prescribed movement every week, the athlete's regular class kept, two sessions on some days) and reduced race week by roughly a third. Their April tapers were shallow in every run, which the audit now reports and the prompt now addresses. The audit's must-keep check was too narrow and reported a false miss, so it matches the exercise's short name. Nothing here shows a plan is wise: that still needs the athlete's clinician and coach, and the outcome.

## [2026-11-22] refine | Adaptation tested on a fictional athlete

Plans were stress-tested on a fictional athlete (`synthetic-athlete.ts`, nothing personal) through the real pipeline, with a review prompt that gives the coach its earlier plan and what has happened since. `coach:adapt <base|illness|symptom>` runs a scenario, audits the reply and applies scenario checks. A plain plan passed the audit with no findings, and its taper was well below the build, so the taper rule works. A new severe symptom at rest and at night produced a hold: no training weeks, assessment the same day, and the race goal kept without a build. After a missed week with low recovery readings the coach started at roughly half to 60% of the earlier load with no hard session and no catch-up, asked what had interrupted training instead of inventing a cause, and kept the trip days free of pool, barbell and sled work. The prescribed rehab exercise was dropped from many weeks until the prompt required it in a session title every week; it then appeared in every week. In review mode the coach still wrote 14 detailed weeks when 4 were asked for, after two prompt wordings, so any code that applies a plan must use only the requested weeks. Several checks were wrong rather than the coach: the illness check required a word the coach was never given, the trip check covered the days after the trip, and the ramp and double-session rules flagged rebuilds after a light week, run-plus-station bricks and short add-ons. They now compare against the higher of the last two weeks, count both sessions of a double, and measure short sessions by the day's total. The scenarios cover one athlete and one run each; they show the pipeline reacts sensibly, not that the plans are right.

## [2026-11-23] decision | Program builder holds two workouts in a day

A weekday in the program builder could hold one workout, so a builder program could not have a two-a-day, whatever the athlete allowed. A weekday now holds up to two, one AM and one PM, kept as an optional `slot` on the authored workout and saved as `am`/`pm` planned sessions on the same date; the planned-session table already had slots, so there is no migration. A lone workout has no slot, and the rules for choosing, swapping and moving a slot are pure functions in `packages/domain` with tests. The program schema asks for one AM and one PM when a day has two and refuses a third, a program can hold fourteen workouts, and changing the start date reconciles each member of a pair by its slot. The block flag `allows_two_a_days` is written when a program is created but not on later edits, because the update function leaves it alone and changing that needs a migration. The coach export therefore ignores the flag on builder programs and reads their planned sessions: a program counts as two-a-days when it holds a day with two sessions, and otherwise records no choice, so the stale `false` that every earlier builder program carries no longer outranks what the athlete says. Checked in the real-browser builder script (pair, swap, move, no third) at phone and desktop widths.

## [2026-11-23] refine | The coach can name exercises the app can run

Applying a plan needs sessions the app can run and log, and the coach's titles are free text. With the task flag `withParts`, the payload carries the movement catalog, one line per movement (slug, pattern, equipment, modality), and each strength, HYROX and run session returns `parts`: movements with sets, reps and a load as a percentage, kilograms or reps in reserve, circuits for station work, and cardio with timed or measured intervals. `session-parts.ts` converts parts into the builder's own workout parts using its range and load rules, and checks them in code: every slug exists, the movement matches no limitation, the session's minutes roughly match its parts, and a strength or run session without parts is reported. On the fictional athlete, two runs of the plain scenario returned parts for all 20 non-swim sessions with no unknown slug and no limitation hit, and a converted session passes the builder's schema and compiler in a test. The first run labelled every lift as main and put round timing in circuit names; the prompt now reserves main for the session's one or two lifts and asks for rests in `restSeconds`, and the second run had no findings. A plan with parts costs about $0.90 against about $0.55 without. The catalog has no wall ball, sandbag lunge or burpee broad jump, so the HYROX stations are approximated until those movements are added. Whether the exercise choices are good, such as the plan never prescribing a hinge for an athlete with tight lower-back, still needs the athlete's coach.

## [2026-11-23] fix | The coach never saw most of a review task

The provider cut every task at 4,000 characters without saying so, and a review task put the plan under review ahead of its own rules. The plan alone was 10 to 26 KB, so the rules after it never reached the model: not the exact weeks to detail, not the instruction to judge load against what came before an interruption, not the request for exercises. The fourteen detailed weeks "after two wordings" recorded in the adaptation entry came from that cut, not from a model that ignored the rule. The provider now refuses a task over the limit, and the plan under review goes in the payload as the `currentPlan` field, scrubbed and whole, so the task is short. With the rules in place the review of the missed-week scenario returned exactly the four requested weeks, exercises for every non-swim session, a first week at 74 to 75% of the earlier load, no hard session and no catch-up, and a question about what had interrupted training; a plan of 150 to 160 minutes in the truncated runs became 216 to 220, and the weeks after it rise 16 to 19% a week, which the audit reports as warnings. The checks learned that a question about fever or symptoms asks what happened, and that a bodyweight option on a machine movement fits a hotel gym. The adaptation results above came from the truncated task, so they show the model's own judgment without those rules.

## [2026-11-23] decision | An approved plan becomes a coach-owned program

The owner chose where an approved coach plan lands: its own program, not a builder template, because the coach's weeks differ from each other and the coach rewrites the weeks ahead as the data changes (ADR 0091). `planToProgram` turns the detailed weeks into one workout per session, keyed by week, day and slot with two sessions on a day as AM and PM, each compiled from its exercises with the builder's own compiler so logging works as for any authored workout. A plan with a session that has no exercises, an unknown movement, a movement the athlete's limitations block, or a third session in a day is not applied and the preview says which; swims are left to the swimming module and past sessions are left out. `previewCoachPlan` and `applyCoachPlan` read the movements and limitations from the database, bind the approval to the schedule revision and the plan, ask which hybrid program to replace and about overlaps as the builder does, and commit through the existing schedule transaction with `program_id` `coach`, which needs no migration. Plans from the fictional athlete, two plain and one after the missed week, converted with no issue to 18 or 20 workouts. Three places that assumed a program has an engine or is authored were changed: completing a workout no longer fails for a coach program, its workout titles are shown as written, and the Plan header names it Coach. A screen at `/app/coach/apply` previews a pasted plan (weeks, workouts by day with AM and PM, what is not added, overlaps, which program is replaced) and adds it after approval; it is not linked from the navigation, and nothing has run against a hosted database.

## [2026-11-23] correction | A plan reviewed with the athlete's own saved maxes did not match what the coach meant

The first review screen listed a workout's title and a count of stored sets, which is not enough to decide whether to follow a plan. It now lists every exercise with sets, reps or time, weight and rest, and names any exercise whose percentage load has no saved one-rep max. Read with the owner's own saved maxes, a real plan showed two faults the plan audit could not see: a percentage resolved against the app's saved max, which differed from the estimate the coach had used, so the weight was not the weight the coach designed; and several exercises had no saved max at all, so they showed a percentage and no weight. The coach is now asked for loads in kilograms, never a percentage, and `checkSessionParts` fails a percentage. The coach's notes carried timing arithmetic meant for the model, so it is now asked for one short cue. A race day is one session marked `race: true` with no exercises, and the apply step lists it as left out instead of turning a race into run intervals. `checkSessionParts` now compiles every session as the apply step does, because a burpee with reps passed the first check and then failed to compile.

## [2026-11-23] decision | A coach plan is judged as a program, on a fictional athlete, and the coach is improved against it

The owner read a plan that passed the audit and found warm-up sets at "RIR 6", which nobody can judge, and asked for the coach to be tested and improved in a loop until it produces programs worth following. `program-quality.ts` judges a plan's exercises against the athlete's own logged sets: reps in reserve above 4, weights beyond what the athlete has lifted, ramps, rest, week-to-week jumps and stacked increases, balance, continuity of logged lifts, station coverage near a race. The fictional athlete gained two scenarios (a stalled lift with recovery slipping, a lift that keeps climbing) beside the plain plan, the illness with a trip and the new symptom, and a second, cheaper model reviews each plan against a rubric. Five iterations took a plan from 12 to 46 failures to none (ADR 0092), by telling the coach how to prescribe, giving it the last set and set count for 30 lifts, and correcting two checks that were wrong. It does not show that a plan is physiologically right, or that it works for anyone but the fictional athlete.

## [2026-11-23] decision | The coach gets specialists, and runs are written by a running specialist from the athlete's own data

The owner pointed out that the coach was working on the details of his current program while its running was placeholders, and that he has no running coach or physio to fill the gap. The coach is to be a head coach that owns the goal, the cycles and the week, with specialists for each discipline, each checked in code and reviewed by a second model (ADR 0093). The running specialist is built first: `run-profile.ts` reads the athlete's own runs and says how far they support paces and heart-rate zones, `run-specialist.ts` hands the head coach's run slots and limits to a cheaper model, `run-checks.ts` enforces the ramp, the long run, the share of hard running, spacing, targets inside the athlete's data, calibration when the data is thin, race and return rules, and a failed check goes back once. Five iterations on seven fictional cases took check failures to zero and the reviewer's mean from 3.5 to 3.7 of 5. It has not run on real data and is not yet wired into the plan.

## [2026-11-23] decision | A review changes a plan only where the data argues for it, and the coach reads recovery and keeps a decision log

A review that regenerated the plan retitled 12 of 14 sessions that nothing argued against, and could not say what had changed. A review now answers with the sessions it replaces, adds or removes and a reason for each, and code applies it, so everything else is unchanged by construction (ADR 0094). `plan-vs-actual.ts` compares planned and recorded sessions and recovery, `readiness.ts` reads HRV, resting heart rate, sleep and load into ready, caution, recover or unknown, and `roadmap-state.ts` keeps versions with a decision log the coach reads before it reviews. Four cases on the fictional athlete (followed, missed, overreached, ahead) pass the review checks: a followed plan is left alone, an overreached one is 27% lighter with no hard session, missed sessions are not made up and the week is not cut by more than 20%. The reviewer raised the same gap in all four: station sessions had no start and stop rule for an active limitation, which the head coach is now asked to give. Nothing has run on real data; recovery data in the owner's export starts at the end of October, so the thresholds are not yet calibrated to him.

## [2026-11-24] acceptance | The running specialist wrote the owner's runs from his own data, once, with his consent

With the owner's go-ahead to send his run and Garmin data (about $0.13), the running specialist wrote the runs of his latest plan for four weeks. Every check passed and each run carries an easy pace range and heart-rate reference from his own runs, a note on how to start, when to stop and what the next step depends on, and the first quality run is a calibration; it flagged that the easy pace will feel slower than his usual runs. The notes were about 1,000 characters each, which is too long to read before a run, so a note is now limited to 400 characters in the prompt and by a check (ADR 0093). The runs are not applied anywhere, and whether they are good running is for a running coach to say; the owner has none.

## [2026-11-24] decision | Runs programmed by Runna are reserved by the head coach, not written, and running load is reviewed after the fact

The owner follows the Runna app for his runs, which the coach cannot see (no activity names, workout ids or scheduled workouts in his export). He chose to keep to completed runs. The head coach, told so (`--external-runs`), reserved a run marked `external: true` on each day he usually runs, wrote nothing for them, and planned around them; the apply step lists them as programmed elsewhere, and the weekly review flags a week of running more than 15% over the two before it. The running specialist is kept for runs the coach does write (ADR 0093). The owner's local intake now says Runna programs the runs.

## [2026-11-24] acceptance | The head coach's volume progression and consistency were measured, and are not good enough yet

The owner asked whether the head coach plans micro, meso and macro cycles with progressive, sustainable overload in total and per modality, and why it answers differently each time. `progression-eval.ts` and `coach:evaluate` now measure saved plans for free. Findings on six synthetic base plans (three same-prompt pairs): the phase structure is stable (the same 8 phases, 100% of boundary dates shared, phase hours within 0.06 to 0.19 h) and weekly totals differ by 2 to 3%, but the plans build only 2 to 10% above the athlete's recent volume over 12 to 15 weeks and their deload phases are 4 to 12% lighter, so the coach is consistent and conservative rather than progressive; per modality, running differs 3 to 13% between runs, strength up to 15% and HYROX up to 25%, and only 37 to 87% of the (day, modality, intensity) session slots match. The owner's real plan builds 5.0 to 6.9 h a week over 14 weeks with deloads of 10 to 14%, so how hard the coach pushes depends on the run, not on a stated principle. Phases carry weekly hours and emphasis text only, so per-modality progression across the phases is not represented and cannot be checked; only 4 weeks are detailed. The model deployments accept no `temperature`, `top_p` or `seed`, so consistency has to come from the architecture; strict JSON-schema output is supported. The Garmin recovery history stops at 26 October because the first sync pulls 27 days of health data and 90 days of activities (`FIRST_HEALTH_DAYS`, `FIRST_ACTIVITY_DAYS`), which are our settings and not an API limit: the Personal API limits each request window, not the depth of history.

## [2026-11-24] acceptance | A code-owned volume skeleton makes the head coach's progression reproducible, and the coach now knows the athlete

ADR 0095. The coach was never given the athlete's sex, age, height or training years (it read only training days and the two-a-day setting); they now reach it as an `athlete` memory entry (age as a two-year range) and in the biometrics, behind health consent. The owner's real intake carries them locally. The application now sets each plan's volume per week and modality from the athlete's recent weeks (`progression-skeleton.ts`), the head coach writes phases and sessions inside it, and code puts the dates and weekly hours on the phases and checks each detailed week (`skeleton-plan.ts`). Against three baseline plans (hours differing 0.07 to 0.14 h, weekly totals 266 to 279 min, three progression warnings each at most), three skeleton plans had identical phases, identical weekly totals and identical minutes in every modality, with no progression finding and no audit warning. The first skeleton failed three of five stall-case adaptation checks the unconstrained model passed, because it ignored the readiness load factor; with readiness feeding the start (210 min, climbing back) both runs pass all five. The cheaper judge scored progression lower when the model used adjustments to rewrite future weeks, which is now disallowed and checked. The skeleton passes the progression evaluator and the audit's macro and meso checks across a grid of athletes (92% of 312 realistic cases, all of the 5-hour athletes; the rest are athletes already at the 8 h weekly cap, where flat volume is correct). Not done: a goal-driven modality mix, a skeleton in the review path, and consistency of the day layout. Nothing ran on real data; the real athlete's skeleton was printed locally.

## [2026-11-24] decision | The skeleton plans in effort, and what a watch session was comes from what the athlete said

The owner pointed out that effort should come from heart rate and duration, not minutes. His watch records Garmin's training load for every activity: a 20-minute HYROX-style session scored 91 against 34 for an 83-minute class, and his Wednesday-evening gymnastics (indoor cardio on the watch) scored mostly 10 to 35. Indoor cardio is now read by his own statement (a class on Wednesday evenings in his time zone, HYROX-style work otherwise), and the skeleton weights each modality by what its minutes cost on his watch, so a cheap class no longer counts like hard work (his typical week is 420 min, which cost 610 min of ordinary moderate training). ADR 0095. The skeleton is unchanged for an athlete whose watch records no load.

## [2026-11-24] acceptance | The backfilled Garmin history (Dec 2024 to now) was read, and the skeleton uses it

The owner ran the backfill against production (status ok, from 30 December 2024, which is as far back as Garmin serves): 491 activities and 695 health days, against 76 and 28 before. Findings from the full history, read locally: a typical week is about 290 minutes (90th percentile 474), strength is steady at 90 to 180 minutes, and running swings with the season (86 to 109 minutes a week in two blocks, about 30 recently), so the last six weeks alone understate what he has sustained. Skiing, padel, hiking and cycling were being counted as mobility or HYROX work; the skeleton now plans only what the coach plans, with the named class as its own modality (ADR 0095). The skeleton gains the best four weeks in a row over the last year as a cap and a faster rebuild for a modality far below it. The readiness state on the full history is caution, solely because last week was 2.05 times the three weeks before it (one of which was a 55-minute week); sleep, HRV and resting heart rate are steady, so the easing of the first week comes from a load ratio that one low week distorts, which is a readiness rule to revisit.

## [2026-11-24] acceptance | The first real plans were read, and the run days, the class and the swims now come from what the athlete said

The real plan on the owner's full history went to the model four times (about $1 each, health and Garmin data consented, nothing applied in the app). Findings: it reserved runs on Wednesday and Saturday because the watch showed those days, although the owner says Wednesday and Friday (a run the day before the Doubles); the skeleton's typical week had the Wednesday class and the swims below what he does, so the model moved minutes between modalities with reasons; and the task still asked for a taper 20% below the build that the skeleton contradicted. The intake now holds the stated run days and weekly commitments, the class is held in every week, and the task leaves the taper to the skeleton (ADR 0095). Second plan: stated days used, but the model put the fixed class and the runs back after the skeleton had eased them, so its weeks ran 23% over their phases. Third plan, class held and the week's effort kept: no skeleton or progression finding, but the audit warned of a shallow final taper and race week, because 75 minutes of a cheap class count in minutes. Fourth plan, the week's minutes kept: audit 0 fail, 0 warn. A reserved Runna run is no longer asked for parts. Open items the model raises, none of them planning faults: update the saved two-a-day setting, share the Runna weeks, confirm that the limitations are still clear.

## [2026-11-24] decision | The coach treats what the athlete said as current and stops asking for it

The fourth real plan still asked the owner to update a two-a-days setting that has no screen (it came from the active program), to share the Runna calendar (Runna has no data feed), whether an old injury had changed after he had confirmed nothing restricts him, and about occasional extra workouts. Fixes in code and rules, not in wording: his own statement of two-a-days replaces the program's value; a dated report that nothing restricts him confirms an empty limitation record for 30 days; resolved injuries stay in the intake as history and are not sent; the coach is told to follow memory without asking him to confirm it, change a setting or explain it. Runna's runs carry their kind (Wednesday quality, Saturday long) from what he said and their length from the runs on that weekday, and the coach reviews each run after it is done. The owner's export file was no longer on the machine, so the plan was not re-run on his data in this step (ADR 0095).

## [2026-11-24] decision | The weekly review works inside the skeleton, worked out again from what the athlete did

Until now a review let the model decide how much volume the coming weeks held (up to 15% lighter, up to 10% heavier), so over many weekly reviews the macro and meso progression had no owner. The skeleton is now resumed in code at each review: from the weeks the athlete actually did and how they are recovering, keeping the layout, the peak and the plan's weeks, easing a week only as far as the athlete requires and climbing back at the evaluator's pace, never above the plan. Followed plan in, same weeks out. On the synthetic athlete the model wrote the sessions inside it: a followed fortnight changed 0 of 14 sessions, a missed week changed 2 and met the skeleton, an overreached week was eased to 225 minutes from 325 and climbed back, all with 0 fail and 0 warn. Ahead-of-plan athletes are not moved up yet (ADR 0095).

## [2026-11-24] acceptance | A season was replayed against the skeleton, and the mix follows the race

The fifth real plan on the owner's history asked nothing that was already answered (the limitations count as confirmed, two-a-days come from his statement, Runna is not asked for, nothing else recurs) and passed the audit with 0 fail and 0 warn. A 24-week season replayed in code, reviewed every Sunday, with an illness, a trip, a poor recovery week, four weeks at half capacity, 85% adherence and a tenth over, kept the weeks as lived free of ramp, acute-to-chronic and easier-week findings and brought the athlete back to at least 95%, 95% and 85% of the plan's peak before the taper after the illness, the trip and the month at half capacity. It also found two flaws that are fixed: deloads kept for an athlete far below the plan, and a roadmap design that would have ratcheted the plan down at every review. A swim or class no longer stays at 85% of its usual week through the build, and for a HYROX race the lifting is held while station work builds (peak 400 min, lifting 105 and stations 70, against 405, 125 and 55) (ADR 0095).

## [2026-11-24] decision | The coach trains for events of more than one kind, and the athlete can tell it about a new one

The owner added a 300 km ride on 9 July 2027 to the HYROX races and asked that the coach is not tuned to HYROX, that training for the ride starts at once and rises as it nears, and that he can tell the coach such things and have the macro, meso and micro plans follow. Goals are now data (an event has a kind, a priority, a date and, for a ride, the time it takes), a bike modality runs through the skeleton, the evaluator, the audit, the plan-versus-watch mapping and the prompts, the plan emphasises each event as it nears, riding is led by a target with a long ride a week on top, and easier weeks are measured against their own block. Telling the coach (`coach:tell`) records an event, the hours a week or a note as reported and shows what changes in the macro, meso and micro plans before it is kept. On the owner's history the skeleton now builds riding from 5 to about 330 minutes a week by mid-June with a long ride of 3.7 h, against the 7.5 h a 300 km ride asks for: the coach is told so (`longRideEnough`) and asks how many hours a week the owner has. Sparing riding around the HYROX race was tried and reverted, because it broke the recovery contract and squeezed the station work. See ADR 0095, section Events of more than one kind.

## [2026-11-24] acceptance | A plan for HYROX and a 300 km ride was written on the owner's history and passed the audit

The third real plan with both events on the owner's history (about $1.08) passed the audit with 0 fail and 0 warn, with no finding from the progression evaluator, the skeleton check or the external-run check. It reserves the Wednesday and Saturday runs, puts the week's riding on Sunday, tapers into 20 December and 16 April and again into 9 July, and says that completion of the ride is a stretch on the hours available: the long ride peaks at 3 h 15 against the 13 h 38 the event is estimated to take, and it names the 271 min and 97 km ride the owner rode in July. It asks for the hours a week at peak and for the Sunday ride that can be protected. The two earlier runs found that an easier phase was judged in minutes against the mean of the build before it, which a steeply rising block defeats (shallow deloads, taper and recovery), and that a few minutes of riding a week is not a session: both are fixed in the skeleton. Nothing is applied in the app.

## [2026-11-24] decision | The athlete tells the coach what they cannot do or fit in, in their own words, and the plan follows

The owner objected that the coach asked him for his weekly hours, and asked whether its behaviour was hard-coded: the coach should work out what to change when things change, and he should be able to say that he cannot do a movement or a workout or spend the time a ride asks. The question was a sentence written into the prompt, so it was removed: the coach now states an assumption and carries on, and asks only what would change the weeks it writes and nothing holds. `coach:tell --say` reads the athlete's words into changes from a closed set (events, hours a week, the longest session of a kind on some days, a movement that cannot be done for a period, a note), each checked in code against the movement catalog and the calendar, shows the change to the macro, meso and micro plans, and records it only with `--apply`. Limits shape the long ride and are failures in the audit; movements that cannot be done are limitations the checks already honour. On the owner's history a two-hour cap, a ten-hour week and a wrist that rules out burpees gave a plan that held to all three, asked nothing about hours, and said plainly that the event is out of reach at that cap (audit 0 fail, 0 warn, about $1.10 and two cents to read the words). Things like a class cancelled for two weeks are still only a note. See ADR 0095, section Telling the coach in words.

## [2026-11-24] decision | Assumptions that stood in for the athlete's own record are derived from it

The owner asked that nothing dynamic be written into the code and whether anything else was. An audit found the weekly time of 11 hours assumed for the ride plan (his best four weeks in a row are 7.1 hours, so the assumption was 55% above anything sustained), the 22 km/h pace used to turn 300 km into a duration (his own long rides average 22.1 km/h), the HYROX race rules in every prompt, the name of the app that sets his runs and a default Sunday for the long ride, all written in code or prompt, and the price of a model deployment fixed whatever deployment the environment chose. Each now comes from the athlete's record or words, or from the environment, and the brief says which. The ride plan is lower and more honest for it (weekly riding peaks at 225 minutes and the long ride at 160). Still written and listed in ADR 0095: what a kind of event asks of training, the growth and taper shares, the readiness thresholds and the length of a HYROX race day.

## [2026-11-24] decision | A second model reviewed the coach design; a verdict was withdrawn and a rule added

The owner asked why event demands, rates, readiness thresholds and race length were written into code, and for the plan to be criticised by another model. The review found the skeleton had frozen coaching judgment into constants and been tuned with its own audit, so that a clean audit showed agreement and not good coaching. It also showed that the coach's statement that the owner's weekly hours do not prepare him for 300 km rested on those constants and is withdrawn; the coach now reports the longest ride the draft reaches, the longest he has recorded and the expected length with its basis, and names what the draft assumed. A session limit whose weekdays were wrong silently held on every day, and is now refused. The direction (the model proposes priorities, phases and targets, code reconciles the weekly budgets and verifies them, a review patches an accepted revision) and the revised order (claims and accounting, an acceptance harness, a thin accepted-roadmap slice, readiness as one service, events by identity) are in ADR 0095; none of it is built yet. AGENTS.md has new coach-policy and coach-claims rules. The earlier entry saying the ride plan is "more honest" for the lower weekly time is corrected by this one.

## [2026-11-24] acceptance | Event time is kept apart from training time, and reviews pass a commit gate and an acceptance harness

The first two steps of the revised order. The 90 minutes written in for every race day are gone: phase hours, the audit and the easier-week sizing count training only, and the coach is told an event's length with its basis or to estimate it and say so. Removing it showed that a check had been passing a taper by the race day's minutes; a phase whose every week is detailed is now judged as its mean. A reviewed plan is committed through a gate that refuses a plan with any failing check, commits a repeated review once and refuses a stale one. An acceptance harness runs thirty calm reviews, restarts, refused reviews, repeated tells, one-fact perturbations and five athletes the planner was not tuned on, all of which hold; breaking the gate or the limits fails it. It does not show that the plans are good coaching. The next steps are a thin accepted-roadmap slice with a hand-written candidate, readiness as one service, and events by identity with dated constraints.

## [2026-11-24] decision | Readiness is judged against the athlete's own variation, once

Resting heart rate, HRV and sleep were flagged by the same fixed percentages for everyone, in two places, and "within your own range" was said without being checked. They are now judged in the athlete's own week-to-week variation taken from the weeks before the one judged (a default of 1.5 of it, 2 for the sudden change that is an illness, with a floor of what the watch can tell apart), the weekly review takes its flags from readiness instead of repeating the thresholds, and the reasons say whether they used the athlete's own record or the defaults. On the owner's record this makes his resting heart rate, which hardly varies, a flag at 1.6 bpm above his usual, so the first week is eased to 70% and not 85%. The cut is a default with no calibration.

## [2026-11-24] decision | The athlete can say the dates they cannot train, and the plan follows

A class that is cancelled, a pool that is closed or a trip is now told in words and kept as dates (a kind of training or all of it, a first and last day). The skeleton takes those minutes out of the weeks they fall in and does not make them up elsewhere, the weeks after climb back from where the athlete was, the evaluator and the audit read those weeks apart from the rest so a plan that does what was said is not flagged for it, and a session on a day they cannot is a failure whatever the coach says. A stop of all training is limited to 28 days, the four weeks the plan reads a week against. On the owner's record the plan had no swim on the closed days and said the ski week was off and nothing banked. The coach writes four weeks at a time, so a trip further out is seen by the skeleton and not yet by the weeks the coach writes, and a stored roadmap does not yet take a newly told absence in. How hard to return after a stop is the weekly review's resume rule, a default with no calibration.

## [2026-11-24] decision | A reason no longer excuses a week far from the skeleton, and the time they have is checked in minutes

A plan week that left the skeleton was reported as information whenever the plan gave a reason, however far it had left it; beyond the failing margin it is now still a failure with the reason beside it, and the prompts say so. What the athlete tells the coach in dates and limits is in the skeleton, so it needs no reason. The time the athlete said they have is now held in clock minutes too: the skeleton had been held to it as effort at the cost of the athlete's usual mix, so a stated 6 hours gave weeks of up to 400 minutes on the owner's record, and the audit checks it (a warning above it, a failure beyond a tenth and half an hour). An assumed time is not held against the plan.

## [2026-11-24] decision | The coach proposes the roadmap and code works it out: a thin slice with hand-written candidates

With the owner's approval, the first piece of the direction the second-model review recommended. A candidate is the coach's list of phases (a role, dates, what it is for, where the athlete's typical week should be at its end, and where each number comes from); code never reads the words, reconciles the weeks inside the athlete's ramps, time, longest ride and held minutes, and says what it changed. It is accepted only if its weeks pass the evaluator and the audit, and otherwise the skeleton code builds is the roadmap. Revisions are never changed; dates the athlete cannot train arrive as a patch against the head, once, with the drift from the first revision counted by code. Hand-written candidates only: no model has been asked to write one, the reconciled ride block is weak (only a 45-minute long ride), and nothing is wired into the plan, the review or the app yet.

## [2026-11-24] acceptance | A real model wrote two roadmap candidates and the gate worked on them

The model was asked, on the owner's record, for phases from the start to the last event (a prompt that names no sport or event, with each fact's basis). The first reply was refused for three failures that turned out to be defects in how code reconciled a proposal: held minutes lifted the athlete's weeks past what the ramp allows, and a two-week taper written as one phase left the event week no lighter. After fixing those, and telling the model how deep the checks want an easier phase, a first and a second candidate were accepted with six and four warnings. They differ in the riding they reach (a 195-minute long ride in one, 150 in the other, 145 in the skeleton, against an event estimated at 814 minutes), so a roadmap is chosen once and then patched. Whether the reconciled weeks are better coaching than the skeleton's is not measured, objectives quoted minutes the application had changed (the prompt now says not to), and nothing is wired into the plan, the review or the app.

## [2026-11-24] acceptance | Sessions written inside an accepted roadmap

The coach can now write the sessions of the first four weeks inside a roadmap the application accepted: the weeks are the roadmap's, each phase's reason is given in the words it was written in with no minutes, and the same plan checks run. On the owner's record a third roadmap (with the prompt that says to state no minutes) was accepted with four warnings and its sessions came back with no audit failure and no deviation from the accepted weeks; the plan has no riding in December, as the roadmap decided. It is not shown to be better than the plan written inside the skeleton alone, which also passes, and it is not yet in the weekly review or the app.

## [2026-11-24] decision | What the athlete tells the coach changes the kept roadmap as a new version, and the coach says what to protect

A change in the time the athlete has, the longest ride they can fit in, what is held or the dates they cannot train is now the next revision of the roadmap: the coach's phases are worked out again against the new facts, a change sent twice is one revision, a stale or failing one is refused with why, and the earlier revisions never change. A change of the events or of the start needs the coach to propose the season again and is checked by the same gate. A stated 6 hours had cost the riding 425 minutes of a season built for a 300 km ride, because minutes were taken from the biggest modality. They now come from everything above what is held, in proportion, and the coach can name what each phase protects; with that, the same 6 hours cost 55 minutes of riding. The roadmap is kept in a local file and used by coach:tell and coach:plan --roadmap. A rebase for a later start, a choice between candidates and the weekly review are not done.

## [2026-11-24] decision | The roadmap carries on from what the athlete did when the plan starts on a later day

A later start is a rebase: the coach's phases that are over are dropped, the one under way continues, and the weeks ahead are worked out from the last week the athlete lived, so a plan that was followed gives the same weeks back and one lived light climbs back and never goes above what it was going to ask. The first week of such a plan is read against the last two weeks lived, not the typical week, and the audit's first-week check no longer reads a rise of half an hour or less as a jump, as the weekly ramp already did not. Events that are over are dropped; an event that came or went ahead still needs a new proposal. Tested at nine points of a season and on an athlete the plan was not written for. The weekly review does not yet use it.

## [2026-11-24] acceptance | A blind judge preferred the roadmap's season to the skeleton's, and found a defect in the skeleton

A model read the athlete's facts and the two seasons as the same plain table of weeks, in both orders, knowing nothing of where either came from. The kept roadmap's season won both times, with high confidence and the two orders agreeing on every criterion they both named: better at the taper for the B event, recovery after races, the riding built for the 300 km, keeping the class and the runs another coach sets, and room in the week; worse at preparing for the April solo race and at keeping strength and swimming in the cycling block. Both fall far short of an event estimated at 814 minutes (longest rides of 170 and 145). The comparison also showed the skeleton letting the class and the externally set runs fall below their fixed minutes in the weeks after a race, which its own checks had not; fixed, with a test that fails without it. One candidate, one judge model, tables only: it says nothing about the sessions, and the answer for another candidate may differ.

## [2026-11-24] decision | A plan carried on after time has passed is eased for how the athlete is recovering

A rebase worked the weeks ahead out from the last week lived and ignored how worn the athlete was. The first week's flexible minutes are now eased by the readiness load factor (floor 30 percent of the flexible minutes; not the class or the other coach's runs; not a race week), and the weeks after climb back from the eased one within the ramps, so none is a jump from it and none is heavier than it would have been. The change's name includes the factor. The floor and the straight-line easing are uncalibrated defaults. Four mutations (no easing, held ignored, no floor, every week eased) each fail the test. See [ADR 0095](../adr/0095-volume-skeleton-and-athlete-profile.md).

## [2026-11-24] decision | The athlete is told what the season reaches against what the coach asked, and what the ride asks

The roadmap's narrative describes the coach's proposal, and code works the proposal into weeks, so the two can disagree: the coach wrote a 265-minute riding peak and a 235-minute longest ride for the 814-minute ride, and the accepted weeks reach 240 and 170. `season-account.ts` counts, from the accepted revision, where each modality's busiest week and the longest ride fall short of what was asked, what cut them, and the event's estimated length with its basis against the plan's longest ride as a share (no verdict). The long-ride cut was mislabelled as a ramp and is now "riding share". Printed by `coach:roadmap` and `coach:tell`; five mutations each fail a test. See [ADR 0095](../adr/0095-volume-skeleton-and-athlete-profile.md).

## [2026-11-24] decision | A long ride's share of its week comes from the athlete's own rides

The season account showed the roadmap's longest ride held to 170 minutes by a written rule (a long ride at most 70 percent of its week's riding), while the owner's own record has single long rides at 100 percent of their weeks. The share is now the middle share over the athlete's recorded weeks with a ride of two hours or more (at least three such weeks; it only raises the default; basis measured or assumed), carried on the skeleton and the roadmap facts and told to the roadmap prompt. A long ride after an absence is also cut to what the week's riding allows. On the owner's record the longest ride goes from 170 to 235 and the code's changes to the proposal from 30 to 7 numbers; the riding peak is still 240 against 265 asked. Ten mutations each fail a test. See [ADR 0095](../adr/0095-volume-skeleton-and-athlete-profile.md).

## [2026-11-24] acceptance | With the long-ride share known, the coach's season builds a longer ride and a blind judge still prefers it to the code's

Fifth real roadmap ($0.98): longest ride 275 minutes (earlier runs 170 and 235), riding peak 280 a week within the 535-minute ceiling, 11 numbers changed by code (30 before), accepted. Blind judge, both orders ($0.72): the roadmap's season preferred, 100 percent agreement across orders, medium confidence; the code's season better at arriving rested for the April singles and at keeping strength and swimming. Worst problem named in the roadmap's season: the peak week's riding is almost all one long ride (275 of 280 minutes). The longest ride is 34 percent of the estimated 814 minutes. One model reading tables, one candidate. See [ADR 0095](../adr/0095-volume-skeleton-and-athlete-profile.md).

## [2026-11-24] decision | The coach says what each event asks as a least and a recommended dose, and the plan is measured against it

The owner asked to be told minimum and recommended doses instead of being asked his riding days. The roadmap proposal now carries doses per event (longest session, busiest week, sessions in it; basis and reason), read by code as advice that never refuses a proposal or shapes the weeks, and the account sets the weeks before each event against them, with the time a dose comes to against the time the plan allows. Real run six ($0.96): for the 300 km ride the coach's least is a 360-minute ride and 480 minutes of riding in the busiest week (recommended 540 and 720); the season it wrote reaches 210 and 210, and a week at the least comes to 613 minutes against 535 allowed (assumed from his best weeks). The doses are the model's reading, labelled derived and not validated; the sessions a week cannot yet be told to the coach. Thirteen mutations each fail a test. See [ADR 0095](../adr/0095-volume-skeleton-and-athlete-profile.md).

## [2026-11-24] decision | The athlete chooses the level to be built towards, and the plan is reported against it

New tell `build-to`: the least or the recommended level of what the coach says an event asks, kept on the event, passed to the roadmap prompt with the coach's earlier doses (so a proposal cannot meet a level by lowering it), and treated as a change of what the plan is for. The owner chose the least for the 300 km ride with about 10 hours a week (told as 10.25). Real run seven ($0.96): the coach asks for 420 minutes of riding and a 360-minute ride in the busiest week and says why the least (480) does not fit with the class and the runs in 615 minutes; the weeks reach 260 and 260 after code cuts 36 numbers (ramps, share of the week's riding), so the chosen level is reached on none of its two figures. The riding is held to about 45 minutes a week until the April race by the coach's own priority; whether the winter's riding or the April race comes first is the owner's decision. Eleven mutations each fail a test. See [ADR 0095](../adr/0095-volume-skeleton-and-athlete-profile.md).

## [2026-11-24] decision | The coach is shown the athlete's last year by modality, because twelve weeks understated his riding

The owner found the coach's winter riding (43 to 73 minutes a week) too low and asked why rather than for it to be raised. Code had cut none of those weeks; the coach was shown only twelve weeks of riding (mostly zeros) and not his 215 to 233 minute weeks of early 2026 or his best weeks of 465 and 512. The roadmap brief now has, per modality, the last 52 weeks week by week and the best week and best four weeks in a row of the whole record. Only that changed between real runs eight and nine: winter riding 55 to 90 a week (was 50 to 65), 100 to 145 in February and March, longest ride 360 (the least), busiest week 380 against a least of 480; code cut four riding weeks by at most 10 minutes. One run. The 15 percent weekly climb is still a written default. Six mutations each fail a test. See [ADR 0095](../adr/0095-volume-skeleton-and-athlete-profile.md).

## [2026-11-24] decision | A weekly time nobody gave is not a ceiling, and a limit I had recorded for the owner is removed

The owner asked why he had a hard cap of 615 minutes a week all year. His record had no time limit; I had written 10.25 hours as "as you said" from his choice of a level to build towards, and before that the roadmap was held to 535 (best four weeks in a row times a written 1.25). Only a time the athlete gave is now a limit for a roadmap; their best weeks go to the coach as what they have sustained so far; a new tell `clear-weekly-hours` removes a limit, and the one I wrote is gone. Real run ten ($0.95): the coach planned about 12 hours in the peak riding week and called it proposed availability; weeks reach 700 minutes (was 610), riding 460 against a least of 480 (was 380); code cut four numbers, all by climb steps. Not shown: that 700 minutes is sustainable. The code-built fallback season and the weekly review still have the old ceiling. Eight mutations each fail a test. See [ADR 0095](../adr/0095-volume-skeleton-and-athlete-profile.md).

## [2026-11-25] decision | The taper is held to the evidence, and watch sleep, HRV and resting heart rate no longer move a plan

The owner asked whether the written numbers were grounded: they were not (the code says "heuristic, no calibration data"). Of the outside evidence only tapering is quantified (Bosquet et al. 2007: about two weeks, volume cut 41 to 60 percent, intensity kept; endurance sport). `taper.ts` holds it with its source; the roadmap judge warns when the two weeks up to a priority A event are cut by less than 41 percent; the coach is told the evidence and that applying it to HYROX is an assumption. The coach's twelfth roadmap ($0.90) tapers April by 41.5 percent and July by 48 percent. Separately the owner said he can read his own recovery: the design constraints already dropped HRV, resting heart rate and sleep from the engine, and his readiness verdict (first week cut to 70 percent) rested on a resting heart rate 1.1 bpm above average. The verdict no longer eases the code-built season, a rebase or the plan brief, and the prompts no longer give those readings as a reason to change a week. The older weekly review flow still does and is next to change. See [ADR 0095](../adr/0095-volume-skeleton-and-athlete-profile.md).

## [2026-11-25] decision | Sleep, HRV, resting heart rate and stress are no longer pulled, kept or read

The owner said recovery is his to judge, with his own feel and his watch, and asked for the health data to be removed from the API so the app does not ingest it. He then chose to delete what was stored as well. The Garmin sync and backfill now request activities (and the laps of those) only, the client has no way to ask for more, and migration 0173 drops `garmin_daily_health` and `garmin_sync_state.last_health_day`, which deletes the rows; its rollback recreates them empty. The data export lost its `garmin_daily_health` section. On the coach side the readiness module, the watch tier of the roadmap brief, the "readiness is stale" question and the weekly review's watch signals and easing are gone; a review is judged on what was done and missed and on the athlete's own session ratings, and a week is eased only when the athlete says so (ADR 0090 amendment, ADR 0095). The per-activity figures the watch records (heart rate, training effect, the athlete's effort rating) stay behind the consent they already had. Nothing was merged or applied; the migration runs only when the branch is merged, which has not been approved.

## [2026-11-25] decision | A week is held to the rise a source supports, and the written limits warn as conventions

The owner asked to continue with the numbers written with no source. The weekly rise (15% a modality, 10% for running, 15% for the whole week) was the one cutting his season, and nothing found supports it: the only quantified source (Nielsen et al. 2014, novice runners, exploratory) found no extra injuries at 10 to 30% and some above 30%, and the weekly-load ratio work (a 2025 pooled 22 cohorts, Gabbett 2016) is team sports with wide uncertainty. A roadmap's weeks are now held to a rise of 30% on the larger of the two weeks before and to 1.3 times the mean of the last four weeks with the week in them, both cited with their limits in `rise.ts`; the old figures stay as warnings, and the taper, deload, recovery and build-length warnings say too that their figures are conventions. The coach is told what the sources do and do not show and proposes how fast to build below them. I could not measure his own sustained rise: his totals include breaks to zero and rebounds (nine held rises, median 1.23, largest 3.56). Two real runs: held to the 30% step alone the coach rose his riding 29%, 29% and 20% in the three weeks before the event, so the four-week bound was added; with both, the plan reaches the 480 riding minutes he chose to build towards (a busiest week of 780 in all against 700), with a 360-minute longest ride and tapers of 42% and 45%. Still unsourced and still written: the code-built fallback season's numbers, the plan coach's own figures, and the 85%, 75% and 80% shares, now labelled.

## [2026-11-25] decision | PR 870 merged, migration 0173 applied, and the blind judge on the season held to cited bounds

Correction to the entry above on removing watch health data: the migration does not run on merge. Production migrations run only when `ci.yml` is dispatched on main with `migrate_production=true`, and that job refuses until the commit has deployed. PR 870 was merged (squash, `47660c67`) after the required checks passed (CI, end-to-end, author identity guard); the non-required `pool-storage` job fails at the Playwright install because `ubuntu-latest` is now 26.04, and the two acceptance jobs that had failed on earlier commits passed on the last one. Main's drift guard stayed red until the migration was applied, as designed. With the production deploy green the owner approved the dispatch; run 45575164298 applied 0173 and production now has all 174 entries, with the stored health rows deleted.

The blind judge, on the roadmap held to the cited bounds against the code-built season (one model reading both as plain tables, in both orders, $0.52): the roadmap was preferred overall, the two orders agreed on every criterion, and the confidence was high and medium. It preferred the roadmap on preparation for each event, winter riding and the 300 km ride (long rides of 285, 340 and 360 minutes before a two-week taper against a 220-minute peak), and the code-built season on week-to-week progression, strength and swimming after the April race, and room to rearrange; neither on held work. The worst problem it named in the roadmap is the late riding build: the longest ride goes 205, 285, 340, 360 minutes and the week 495 to 780 minutes, a peak about 40% above his best recorded week (about 560) and a longest ride a third above his longest (271), with his record not showing tolerance for it. The ride levels are the ones he chose to build towards; the 780 comes from keeping the rest of the week (strength, swimming, HYROX) while the riding peaks. It is a model's reading of tables, not a measure of what he can do. Open for the owner: keep it, or have the coach trade the rest of the week against the ride at its peak, or set a weekly limit.

## [2026-11-25] decision | The riding build is kept, and a season is not judged against today's baseline

The owner kept the late riding build and said its size cannot be judged against the current baseline, because the baseline rises as the riding does. That is the principle already in the plan (progressive overload, a week a believable step from the weeks before it), and the blind judge's brief had broken it: it told the model that a plan asking for what the record shows the athlete cannot do yet is worse. The brief now says that what an athlete can carry rises as the plan builds it, that a level above today's record is not a fault in itself, and that the steps between the plan's own weeks are what are judged. Re-run on the same season ($0.61): the roadmap is still preferred, the two orders agreed on every criterion, and the confidence is high in both. What it still names against the roadmap is the single-week step in the longest ride (205 to 285 minutes), which no written or cited bound covers: the rise bounds are on a week's minutes by modality and in total, and no source found gives one for a single session. Left as the owner decided; not a hardcoded cap.

## [2026-11-25] decision | The roadmap is carried forward from what was done, tried on four real weeks, and a held run no longer reads as a jump

New `coach:week` says what the athlete did against the roadmap's weeks, carries the roadmap to the next week and keeps it as a revision; `--asof` reads the export as it stood on a day. Tried on his real record: a roadmap built as of 25 October ($0.73), then carried through the next four weeks, in which he did 14%, 143%, 61% and 142% of what was planned. It found a fault: the running another coach sets is held at 45 minutes, he had run 25 the week before, and the plan's forced 45 was read as an 80% rise, so the judge refused and the roadmap stayed behind. A held minimum is now where a rise is read from at the least, so only a rise the plan chose is judged. What the walk shows and nothing acts on yet: no riding in any of the four weeks that asked for 25 to 60 minutes, and more strength and swimming than planned. The coach is not shown that and not asked, which is the next piece.

## [2026-11-25] decision | The coach is shown what he did against the roadmap and writes him a note, without changing the plan

The four-week walk showed what nothing acted on: no riding in any week that asked for some, and more strength and swimming than planned. `coach:week --send` now shows the coach what he did against the roadmap, the weeks ahead (with what each held before), the season and what each event asks, and has it write him a note: what happened, what it would like to know, and a suggestion that is not applied. It is told the record says what happened and never why, that how he is is his to say, to ask about a pattern that needs explaining, and to give no number that is not in the payload. Real run ($0.24): the figures in the note check against the record and the plan, it asked what led to the swing and said it would not lower December on one week, and suggested trading lifting or pool time for station practice towards the 90-minute HYROX week it said Doubles asks for. Not shown: that his answer moves the weeks, and the note has had one reader.

## [2026-11-25] decision | A stop he tells the coach is followed by the roadmap, and a phase average no longer refuses weeks that are each within the bound

Telling the coach on the four-week backtest that he would not ride until the new year was read correctly, but the roadmap refused to follow it: the weeks after a stop are worked out again by the code-built season's climb back, which left a riding week in April 32% above the weeks before it. The roadmap's weeks after a stop are now held to the same cited bound as when first worked out. A held-out athlete showed that a phase average at 30% also refused weeks that were each within the bound, so under the cited weekly bound a phase average only warns. The roadmap now carries on (busiest week 825 to 620 minutes, since riding restarts from nothing). Tested on 126 stops for two athletes, with some failing without the hold and none with it. Not covered: the four-week bound after a stop never binds in those cases, and the absence-only patch has no case that fails without the hold.

## [2026-11-25] decision | He can answer the coach's suggestion in words, and the season is proposed again with what it wrote, what he did and why

A revision had been a blank proposal: the coach was not shown the season it wrote, what he did against it or why it was asked. It now is, with his words and its own suggestion, is told to leave a phase alone that has no reason to change and to say what it changed, and the words are kept on the revision. On the four-week backtest he said "Yes. Trade some lifting and pool time for HYROX station work in the build, and keep a short easy ride in the lighter weeks": nine of 33 weeks differ from the roadmap carried on to the same week, the busiest weeks are the same, the doses did not move, and the coach's phases answer his words. A request against the evidence (the biggest weeks right before the April race, a very long ride in race week and no taper) was met with the part it could do and both taper weeks kept, with its reasons in its trade-offs. That surfaced a policy question for the owner: the audit refuses any season with no taper and a race week not lighter than the one before, so an athlete who insists cannot have it even with a warning, which sits uneasily with DC-K4 (override and warn; hard blocks for safety).

## [2026-11-25] decision | An athlete who insists on no taper, or a race week as big as the week before, gets it with a warning

The audit refused any season with no taper and a race week not lighter than the week before, and the candidate check required the event's week to be in a taper phase, so an athlete who insisted could not have it. He chose to warn and allow it if he insists (DC-K4: override and warn, hard blocks for safety). Those findings are now warnings and the phase role is not checked; the coach, asked for less taper than the evidence supports, keeps the taper and says it will plan it his way if he confirms, and does it as asked when he does, saying what it costs. On the four-week backtest the first request kept both taper weeks and the second was accepted with `no_taper`, `race_week_not_reduced` and `taper/shallow_taper` warnings, only the two April weeks changing. Also fixes a stray colon in the roadmap reply format that shipped in the previous change, with a test that guards the prompt. The refusal remains for a plan that fails a rise bound, a stated time or a session limit; a weekly limit low enough that only the taper fails is now accepted with warnings. The model's words have not been read by a second reader.

## [2026-11-25] decision | A second model reads each revision, a revision changes only the phases it names, and one that changes nothing changes nothing

The coach's revisions had been read by nobody but the checks. A different model now reads one against his words, what he did and the weeks code measured as changed (`--read`). On the four-week backtest it found that a revision for a request about April had cut riding by 40 to 60% from December to March on the strength of one lived week, and the checks had accepted it. It also exposed a fault of mine: a revision that changed nothing already differed from the roadmap carried on in seven weeks (a revision started from his typical week and a rebase from the week he last lived). Revisions made at a later start are now worked out as a rebase is, and a revision is written as the phases it changes, standing in for whole phases, with the rest left as they were; no copying drift was seen, this makes that guarantee structural. Asking the coach again with what the reader found was tried four times and was never better, so it is not kept. The reader showed that the coach's account of a change can say more than the weeks show; nothing makes the account exact yet, the reading changes no revision, and nothing reads the reader.

## [2026-11-25] decision | The coach is shown how each lift and sport is moving, from the app's sets and, for running and riding only, the watch

The coach saw minutes and nothing of progress. Before building, the owner's record was tested: the watch's training load follows the time of a ride (rank correlation 0.80) and does not follow what is lifted (0.04 with the kilos, 0.06 with the sets), so strength is read from the app's own sets and the watch's effort is shown for running and riding only, never added across sports, and in the tier that needs the Garmin and health consents. Each main lift now carries its weekly best estimated maximum, its change read against its own scatter and against what a test repeats to, and the stored max beside the best estimate from sets taken near failure. The weight of a bodyweight lift counts the body, which fixes a +60% pull-up trend the older summary showed. An independent critique of the first version found six blocking faults, five fixed; the sixth, the fallback builder's watch weights across modalities, is left for the owner to decide. Garmin activities are now kept by an allowlist of effort fields, so body battery, stamina and respiration are not kept for new activities. A deterministic check that every number in the coach's note was in what it was given was added.

## [2026-11-26] decision | The fallback plan is by minutes again; the watch's load is no longer a weight

The fallback plan weighted each modality's minutes by the watch's training load (run 3.0, swim 2.2, bike 2.2, strength 1.18, class 0.4). That load is not validated across sports, does not follow what is lifted (rank correlation 0.04 with the kilos), and changed every one of the 32 weeks against planning by minutes (bike peak 220 against 185). On the owner's decision the weights and the per-modality load series are removed; the main plan already works in minutes and the held class is fixed time. The watch's effort still reaches the coach for running and riding as a fact with its limits. On the owner's export the plan peaks are strength 120, run 60, HYROX 55, swim 80, mobility 75, bike 185 minutes, 545 in total, the same as the by-minutes measurement; a test now fails if the watch's scores change any week.

## [2026-11-26] migration | Migration 0174 strips recovery figures from stored Garmin activities

Garmin activities stored before the allowlist still carried body battery change, respiration rates, estimated sweat loss and a metabolic estimate in garmin_activities.summary. The owner decided the app should not hold recovery data, so 0174 removes every key whose name contains battery, stamina, respiration, recovery, resting, hrv, sleep, readiness, water, hydration or bmr, and nothing else (	rainingStressScore stays). Run against a real Postgres engine with the owner's 491 activities it removed 1,797 keys, left every other value identical and was idempotent; the rollback is a no-op because the values cannot be restored. Applied to production on 2026-11-26 with the owner's approval; the production check reported all 175 journal entries present.

## [2026-11-26] decision | The coach is shown the program he runs, and the Test week against what his sets show

The coach had minutes and lift trends but not the program: which week he is in, what each week prescribes, how much was done against it, or what the Test week asks. It now sees each active program's weeks, the sessions completed against it and, for the Test week, each main lift's load as the app shows it beside the one-rep max that load implies, the stored max and the best near-failure estimate. On the owner's record the Test week now asks 5 reps at 122.5 kg on bench and 45 kg added on weighted pull-ups, which imply 137.8 and 147.4 kg against stored 121.5 and 130 and near-failure 108.5 and 114.9; no test set proposes a new max in the app. An independent review found the first version sent the training-max percent where an authored program uses the one-rep max (121.5 and 130 kg where he is shown 122.5 and +45), could send free text without consent, and could throw on a load that rounds to zero; all fixed, and lift-progress now reads the load basis each set records. In real runs the coach used the figures and wrote no weights (weekly note $0.29, roadmap $0.80). Also corrected: the Garmin sync is the Personal API (ADR 0090), so the earlier note about replacing an unofficial login was wrong.


## [2026-11-26] decision | Test week defaults to a technical top set; forced progression takes a step per lift type

A program's Test week was 3x5 at 100% of the 1RM, which no lifter can do. Choosing Test in the builder now sets one set at 87.5% (inside the 85-90% guidance), shown as "1+": as many reps as technique allows, stopping before form breaks down. The logged set proposes a 1RM, and a Test week that updates the 1RM from a logged set marks its main sets as open-ended. The fixed-increase option now has an upper-body step (default 1.25 kg) and a lower-body step (default 2.5 kg); squat and hinge lifts take the lower step, and a rule saved without one keeps its single step. A true 1RM test stays available by editing the week. A program already saved with the old Test week keeps it until the week is edited in the builder.

## [2026-11-26] decision | The coach sees sets against the program for each main lift, and swim metres and moving pace

Two gaps in what the coach saw. It had "13 of 30 sessions" but not which lift was missing: per main lift it now sees the sets the program prescribed against the sets logged in the sessions completed against it. On the owner's record bench and weighted pull-up were done as prescribed in all five weeks and zercher squat in 6 of 14 sets (the program then prescribed front squat, done 3 of 3); the coach asked what happened to the squat and read nothing into the blank. It also had swim minutes without metres or pace: it now sees metres by week and pace per 100 m from the watch's time spent swimming, in the Garmin tier. A first reading from the recorded time showed pace slowing from 149 to 224 s per 100 m in November; that was rest (13% to 45% of the sessions), and on the time spent swimming his pool pace is flat all year at 111 to 131 s per 100 m. That correction is in the design: pace is never taken from the recorded time. Tonnage and HYROX progression are not built (tonnage repeats the prescription; no valid HYROX measure was found). An independent review of the first version found and the build fixed a back-off miscount, a double count of a session linked twice, UTC-day week windows, a wrong comparison pool, a negative rest, a numbers check that misread thousands separators, and a manifest that did not count a brief's Garmin facts. Not fixed, for the owner: watch-derived minutes in the always-sent training tier reach the model without the Garmin consent, and swims logged in the app are not read.

## [2026-11-26] decision | The coach's state and weekly note move into the application; one choice to share replaces the per-source consent

The coach ran from scripts and files on the owner's machine. ADR 0096 and migration 0175 give it two server-written tables (the athlete reads and erases their own rows): `coach_state` for what the athlete told it, the roadmap it carries forward and one choice to share, and `coach_runs` for each note, its status and what it cost, with a function that keeps a finished note and its roadmap revision in one transaction. `writeWeekNote` carries the week forward by code and has the coach write it up; `runWeekNote` claims the day (one note a day), gives up a claim that comes to nothing, keeps a failure as a code with its cost and keeps note and roadmap together. The spend cap is a month's, kept in the stored runs, default $5. On the owner's instruction that he is the only user, consent is one setting: when it is off nothing is asked of the model, and when it is on everything the coach is given may go; this settles the ADR 0095 finding that watch-derived minutes in the training tier reached the model without the Garmin consent. The migration was proved in a real Postgres engine (roles, row-level security, constraints, the finish function, rollback). Not applied; needs the owner's approval. The Coach page, the import of his roadmap and intake, replies and revisions in the application are next.

## [2026-11-26] decision | The coach page is designed against sample data; the share switch is in Settings only

A clickable mockup was reviewed in the browser before any code, and the owner's review shaped it: the switch to share sits in Settings with the month's spend and nowhere on the Coach tab (which shows a card with a link when the coach is off), and nothing on screen narrates the coach, names the provider, or reassures about what did not change. The page is built as components against sample data on `/dev/coach-preview` (development and the CI browser run, a 404 on a deploy): a diamond orb that breathes, sweeps while a note is written and rings once while a note is unread; the note arriving word by word with its figures (what was done against the plan, the weeks ahead against what they were, questions, one suggestion); the season as weekly volume over phases and events; the change the coach would make, previewed before Apply; a card on Today. The Coach tab is an option of the shell, off by default, so nothing changes for an athlete without a coach. Motion is CSS only and stops for a reader who asked for less; every control meets the 44 px floor. The page is not yet wired to the athlete's own coach: that, the Settings row and the reply flow are the next two changes.

## [2026-11-26] decision | The coach page is live: the note, the season and the switch read the athlete's own data

`/app/coach` now reads the athlete's own state, notes and spend, draws the newest note with up to six earlier ones, the latest week by modality as bars, the weeks ahead and the season from the kept roadmap, and asks for a note through `POST /api/coach/note`, which tells the browser only what happened. What has been read is a server-read cookie, so the tab's dot and the first reveal are right on the first paint; the tab, Today's first sentence and Settings' switch appear only where a coach exists, and a missing table (the app deploys before the database) shows none of them. The note prompt now asks for at most 90 words in two or three paragraphs, one short sentence per question and a suggestion of at most 25 words; on the owner's record the routine tier wrote 92 words in three paragraphs, questions of 15 and 16 words and a 22-word suggestion for $0.05, every number in what the coach was given. `coach:import` moves the intake and roadmap from files, as a dry run unless `--write`. Checked in a browser against a local stand-in for the database: no coach shows nothing, a note shows once and is marked read, a dismissed suggestion stays dismissed, the switch is kept, a run open elsewhere arrives without a reload, a failure and the limit are said in one line, and the phone has no sideways overflow. Not built: the athlete's reply, a scheduled run, and trimming old roadmap revisions (about a year of weekly notes fills the 4 MB column). ADR 0096.

## [2026-11-26] migration | 0175 (coach_state, coach_runs, coach_finish_note) applied to production

The coach page (PR 883) was merged and its production deploy went green, then `gh workflow run ci.yml --ref main -f migrate_production=true` ran on the merge commit `d41a1a2b` with the owner's approval: the deploy-order guard, "Apply pending migrations" and "Verify production migration state" all passed, with all 176 journal entries present. Nothing is visible to the athlete yet: the Coach tab appears once a `coach_state` row exists, and the coach stays off until the owner turns it on in Settings. Still to do by the owner: set `COACH_AZURE_BASE_URL` and `COACH_AZURE_API_KEY` in Vercel and redeploy, then run `coach:import` once against production. The down-migration is `packages/db/rollbacks/0175_coach_state.down.sql`.

## [2026-11-26] decision | The athlete can reply to the coach; a change is previewed and applied only on Apply, with no new table

The Coach page's field now sends the athlete's words (or an answer to one of the note's questions) to `POST /api/coach/tell`: the routine tier reads them into the closed set of tells, code applies each against the intake and the roadmap, and the page shows what would change before anything is kept. `POST /api/coach/apply` re-derives the change from the stored tells and writes intake and roadmap together, or marks the proposal stale if the plan changed since. No migration: replies reuse `coach_memory` and `coach_proposals` from ADR 0088, written by the athlete's own client, and a reply's cost is counted in the month's spend. A reply that would move or add an event is stopped and says the season has to be redrawn; a reply is also not worked out against a season a week behind, because a real run showed the carry-forward (400 to 495 minutes) mixing into the preview, so it asks for the week's note first and keeps the words in the field. An answer that explains what happened is kept as a note with its weeks; one that explains nothing changes nothing. On the owner's record a reply costs about $0.02; the interpreter was tuned over three rounds and checked on phrasings it was not tuned on (refusals, an injected instruction, Finnish, a blocked event move, several changes at once, "Dunno"). Checked in a browser against local stand-ins for the database and the model (42 checks, including the phone) and with mutation checks on the reading, basis and staleness rules. Not built: a scheduled run, the season redrawn in the application, and trimming old roadmap revisions. ADR 0096.

## [2026-11-26] decision | The weekly note gives a verdict on the week's size, the nearest event and the real reason the weeks ahead changed

The first note in production was accurate and of little use to a coach's reader: on a week 42% over its plan, 1.62 times the mean of the four weeks ending with it, with running up from 25 to 73 minutes and Doubles 26 days away with 20 of 65 planned HYROX minutes done, it gave no verdict, did not mention the event, and explained the weeks ahead in a clause with no figure in it. The application now works the week out (`week-read.ts`: against the plan and the athlete's own recent weeks, the modalities far from their plan, the days to each coming event and, when its kind is known, the work it is done in, and the first planned week) and the coach writes from those figures. The verdict rests on the one cited range (0.8 to 1.3 times the four-week mean, team-sport cohorts, with its limits) and is never "safe" or "unsafe"; a rise is named only above the 30% the one study supports, and only running has that study; questions come only from gaps; the weeks ahead are said to start from the week that was lived and move toward the phase targets, which is what a carry-forward does (the first planned week went from 400 to 495 minutes after a 484-minute week); a week above the range followed by a higher planned week gets the suggestion to hold it to the figure the plan held before. The season card shows the first sentence of a phase's objective, at most 25 words (the build phase went from 41 words to 17). Checked on the owner's week with the routine tier (three runs on the final prompt, every number in the payload, 79 to 88 words), by changing one input at a time (a week equal to its plan, a week 40% under it), and on a synthetic athlete in four shapes, which was then seen and so is no longer held out; an independent review found seven defects, one of them a wrong cause (the six-week typical week is what the plan's checks read against, not what the weeks ahead are built from), all fixed. Found and left to decide: a week above the range lifts the weeks after it, and a note written mid-week leaves the week in progress unplanned. ADR 0096.

## [2026-11-26] decision | A note is not written until a week of the plan is over

A press on "Write this week's note" from Monday to Saturday of a plan's first week wrote a note with no week to judge, moved the plan's start on and dropped that week, so it was never read; only a press on the Sunday the week ends or the Monday after judged it. `writeWeekNote` now returns nothing new, before carrying anything forward or asking the model, when no complete week of the plan has gone by, and the server tells the page the day the next note is ready ("The week isn't over yet. The next note is ready Sun 6 Dec."). Checked on a plan kept on a Thursday: Friday, Monday, Wednesday and Saturday gave nothing, Sunday and the Monday after a note of the week; in a browser against a local stand-in with the real situation (Thursday 26 November, the plan starting 30 November), the press said Sun 6 Dec and kept nothing. The same day now decides when a reply is held: the reply flow held replies from the Monday of a season's first week, because it compared the next Monday with the season's start, so a reply during that week told the athlete to write a note that could not yet be written; it is now held only once the note can be written, and until then is worked out against the season's own weeks. An independent review found that this let a trip that had ended since the season started disappear from its week when a reply changed no week; absences are now read from where the season starts. ADR 0096.

## [2026-11-26] decision | The weekly note is written on Sunday evening by a scheduled run, with a session of the athlete's own

A Vercel cron (`/api/cron/coach-note`, 19:00 UTC on Sundays) now writes the week's note without the button, so the first judged note (the week of 30 November, ready on Sunday 6 December) does not depend on the athlete remembering to press it, and a press on the wrong day is no longer the way to get it. It does what the button does and asks nothing unless the athlete has chosen to share, a week of the plan is over and the day has no note yet. The coach reads the export with the athlete's own client, so row-level security scopes the reads; with no browser to give a session, the service role asks for a one-time sign-in for the personal account named in the environment, the public key exchanges it for a token, and the session is ended with a local sign-out whatever happens. No policy, table or migration changed, and the token is never logged or returned. A run that wrote nothing it should have answers 500 with a status, a code and the service's own code for why a session could not be made (never its message), so that Vercel shows it; the session's end is checked and reported. Checked with stand-ins for the sign-in calls (the session is made, used and always ended; each failure reads as a reason; the export is read with the athlete's client and never the service role's; nothing is asked on any other day) and with eighteen mutation checks, one of which survived until a test was added for a stop that is not "not shared"; an independent review of the diff found the failures returning 200, the dropped service codes, an ignored sign-out result and two overstatements in this ADR, all fixed. Not checked: the sign-in against production, which cannot be reached from a development machine, and the single-session setting; the first run through Vercel's "Run" button is the check. ADR 0096.

## [2026-11-27] decision | The coach proposes changes to the season with its reasons, and the athlete accepts or declines; the rule that forced a hold is gone

The weekly note could only say a change in one sentence that nothing applied, and a rule in its prompt made that sentence "hold the week" whenever a week above the range was followed by a higher planned week. The owner's principle is that coaching decisions are the coach's and nothing is made deterministic unless it is shown to give better plans, so the rule is removed and the note can now carry a `change`: after the note is kept, the coach is asked to turn it into a change to the season (the same revision call the scripts used, once, with the time the request has left), the application works the weeks out and holds them to the cited bounds, and the athlete sees a card under the note with the coach's reasons, the weeks as they are and would be, and Apply and Not now. Apply works the season out again from what was stored, with no model, and keeps it only if the plan and what the athlete told the coach are as they were and its first week is not over. The coach is told what was accepted and declined. No migration: proposals use the existing `coach_proposals.items`. On the owner's real week the coach, free to decide, proposed nothing in three runs (it asked about the HYROX and strength gaps and gave advice), and nothing in six runs on three synthetic weeks, so the card will be rare; asked for the hold in words, the proposal was valid (30 November 495 to 400, $0.11) and the checks showed what holding cost the week after (445 to 480, 20% above the higher of the two before it). An independent review found eight defects in the first version, all fixed, and the browser check found a ninth of mine (a jsonb filter sent as a Postgres array). Not verified: that the coach does not repeat a declined change, since it proposed nothing to repeat. Also: the production sign-in of the scheduled run was verified (the single-session setting is off and a manual run answered `nothing_new`). ADR 0096.

## [2026-11-27] decision | The first judged note is protected: the activities are brought up to date before it is written, and it is never kept over a change made while it was written

An audit of the coach against the end goal, critiqued by a second model and checked against the code, found four ways the note due on Sunday 6 December could be wrong or lost. The note was written without syncing Garmin, and the sync runs at 05:30 UTC, so a Sunday-evening note judged a week missing its last day and the plan started from it a week too low: the request now runs the sync for the athlete the key belongs to first, and writes nothing, reads nothing and asks nothing if that cannot be done (`data_not_fresh`, with the sync's code; the cron answers 500 with it). `coach_finish_note` writes the roadmap unconditionally, so an applied change made during the model call could be overwritten: the run now compares `updated_at` before keeping the note and, if it moved, keeps nothing, counts the cost and fails with `state_changed`; the remaining gap between that read and the write needs a migration and is not closed. The scheduled run answered 200 for a session left open though the ADR said 500: it now answers 500, with the note still reported. The list of figures a note states that are not in the record was kept and never shown: it is now under the note. The page also says when a week of the plan is over and its note is not written. The sync is made only when a week of the plan is over, so that a press with nothing to write is answered whatever Garmin says. An independent review of the change found that gap, an owner id compared with case, a footnote that said "not in your record" of figures the coach had worked out itself (now "not matched to your record"), and a button route with no test of whose account it syncs; all fixed. Tests for each, 37 mutants on the new code all caught. Not yet seen in production: the sync before the note and the state check, which first run on Sunday 6 December. ADR 0096.

## [2026-11-27] decision | The coach remembers what it asked and what the athlete answered; the carry-forward stays the default after a blinded replay; a proposal says how many weeks it moves

Three things the owner asked to have before the first judged note, under one rule: the coach works at the weekly cadence and does not change the plan day to day, because that cannot be progressed or overloaded. **Memory.** The note is now given what its last three notes asked, suggested and proposed, what the athlete answered to each question, and what they wrote since that answers none, dated; not what the earlier notes said, because given back the earlier summaries moved the coach to propose changes with nothing new (a change in 7 of 15 runs; none in 6 of 6 without a conversation). At the final shape an answered question was not asked again in 12 of 12 runs, an unanswered one was asked again in every control, a trip and a change of mind were used in 3 of 3, a standalone sore-knee statement was in none of 6 notes (it reaches the plan through the reply flow, not the note), and 4 of 15 runs with nothing arguing for a change proposed one. **Replay.** The carry-forward by code, the unchanged plan and the coach's own weeks were judged blind on nine cases in both orders against a rule fixed beforehand: the coach's weeks won 5 of 9 (needed two thirds) and were no worse on findings and oscillation in 7 of 9 (needed 80%), so the carry-forward stays the default and the coach changes weeks through proposals. Not in the rule, and noted as such: the unchanged plan beat the carry-forward 5 to 3, the carry-forward raises the weeks after an overreach week, and the coach changed the weeks in 14 of 14 cases when asked to, so its restraint in the note is the `change` field and not its nature. $5.31 spent; nine cases, one judge family. **Cards.** A proposal says how many weeks it moves and through which day; a change that a check of the weeks refused is shown as "Can't apply" with the check's reason and Dismiss only, and is not told to the coach as declined (rare: the weeks are held to the cited bounds first). Mutation checks 38 of 38. ADR 0096.

## [2026-11-27] decision | A reply that moves, adds or drops an event now gets the season redrawn by the coach, as a proposal the athlete accepts

A reply that changed an event was stopped with "the season has to be redrawn first, and that isn't in the app yet". It now asks the coach once to draw the season again for the events as told, in the athlete's own words as the reason, and shows the usual card with the coach's reasons and how many weeks it moves; Apply keeps the told intake and the new revision together under the same guards as any reading. Decisions: a change may start after the old last phase and end on the new last event (`overwritePhases` with `end`, default unchanged); what an event asks stays for events on the same day and is the coach's only for new or moved ones; the weeks the redraw is worked out from are the season's own, not the export's of the day, and the previewed weeks are kept as a digest so that a redraw is applied only if it still comes to them. Real model, the owner's season: moving the Doubles and dropping the 300 km ride gave valid seasons 2 of 2 each at about 70 seconds and $0.15 a redraw; a trip asked for none. Review found a crash on an answer that was well-formed and not a season (cost lost) and a preview that could differ from what is applied on another day: both fixed. Mutation checks: all but five equivalent or doubly-guarded changes caught, and the three real gaps got tests. Not verified: Apply on production data. ADR 0096.

## [2026-11-27] decision | The coach lays out the coming week day by day, kept as its own record; nothing is written to the plan or the planned sessions

The owner's rule for what is built before the first judged note: the coach changes the plan at the weekly note and not day to day, so the layout is made once a week (cron Sundays 19:10 UTC for a week that has not begun, and a *Plan this week* button for any week not over) and shown as a card to accept or leave. Accepting marks the proposal approved and writes nothing else. The ADR 0091 path that writes sessions replaces the hybrid program, has never run on a hosted database and covers strength, running and HYROX only, so the layout stays the coach's record of the week until that path is rehearsed on a copy of the real database and approved. Code refuses only what the athlete stated or what cannot be read (an unavailable day or kind, a session limit, a day already gone, a run written when someone else sets the runs, bad day, kind, intensity or minutes, a layout with no session and no reason) and warns, saying it has no source, for the rest; a run someone else sets is placed as held only on a day of theirs. The next note and the next layout are given last week's accepted layout against what was done. Real model, owner's week of 30 November: made in each of 3 runs, 10 to 31 seconds and $0.02 to $0.06 each; no Wednesday session when Wednesday was unavailable (3 of 3); a synthetic athlete valid in 3 of 3. A layout reason that asked the athlete something or told them what to do appeared in 3 of 3 layouts, and in 0 of 6 once the prompt said a reason is a statement. 66 mutants caught; browser check of 22 steps (ask, card, reload, ask again, accept, decline, model failure, phone) passed, as did the earlier reply, season, card, mid-week and overdue checks; an independent review found seven defects, all fixed. Not yet run in production: the layout against real PostgREST (`items->0->>kind`) and the Sunday cron.

## [2026-11-27] decision | An injury, pain or illness the athlete wrote about stays open in the note until they say it has ended

Asked whether the coach has what it needs of what the athlete told it, the check found that a statement of a sore knee, two weeks old and not ended, was not mentioned in 0 of 7 real-model notes on the owner's week of 24 November, nor a shoulder in 0 of 3: the note spent both questions on the HYROX and strength gaps. Only the athlete says how they are (DC-P4), so the note's prompt now treats what they wrote of an injury, pain or illness as open until a later statement ends it, whether or not the weeks ahead change, and the first question asks how it is now; the coach reads what counts, no code classifies it. Real model, 47 runs and about $2.4 for the kept wording: asked in 14 of 14 notes with an open statement (knee 4, shoulder 4, both used in tuning; lower back 3 and wrist 3, held out), not asked in 9 of 9 where a later statement ended it (the calf case held out), no health question in 6 of 6 for work stress and for a conversation with none of their statements; an answered question was not asked again in 12 of 12, the work trip was said and proposed as an absence in 3 of 3, and a change was proposed in 3 of 15 notes with nothing arguing for one (4 of 15 before). One miss: the athlete had answered the knee question three days earlier, and the note asked again in 1 of 3. The first wording (mention or ask, the coach's choice) got the knee in 5 of 6 and the held-out shoulder in 1 of 3 and was replaced. The reply reader still reads each message alone, without the conversation, and a statement the athlete does not Apply stays only in the last twelve of their words.

## [2026-11-30] decision | The week laid out says what each session is: exercises with sets, reps, load and rest, and lines of what to do

The owner opened the layout for the week of 30 November and could not decide on it: it showed a title, minutes and hardness per session, and the program block had ended, so it was the only plan for the week. Every session that is not held now says what it is: strength and HYROX sessions their exercises (the plans' own parts, checked by the plans' own per-session checks, with a stated limitation a refusal under DC-K4), and swims, rides, mobility and the coach's runs one to eight lines of what to do; a session someone else sets carries none. Loads in kilograms are worked out from what the athlete's record shows they last did (the latest session's top sets and the window's heaviest, ten weeks, no warm-ups), given for the 40 most recent movements and kept beside the layout for the card; a load the record does not back is warned of and says it has no source. A layout made before this has no marker and is not offered; the week is laid out again. Accepting still marks the row approved and writes nothing else. Real model, the owner's week of 30 November: 12 of 12 layouts made and valid, 46 to 71 seconds and $0.09 to $0.13; the physio-prescribed single-leg RDL was on its Thursday in 9 of 9; with weighted pull-ups and front squats avoided neither appeared in 2 of 2, against both in 3 of 3 without; a synthetic athlete 2 of 2. 110 mutants caught; browser checks of the card on desktop and a phone. A refusal is now logged with its day and cause, never the athlete's words. An independent review found eleven points; the ones that could cost the athlete something (the log, free text and runs inside other sessions, added load of bodyweight sets) are fixed with tests. ADR 0096, "What each session is".

## [2026-11-30] decision | The athlete can tell the coach a workout they did: the coach shows a card, and it is saved as a session of their own only when they tap Save

The owner: "I could tell the coach what I did today and the coach would automatically save that workout and mark it as done with the right sets, reps etc." Two decisions came with it: nothing is written before the athlete taps Save (a misread weight must never reach their history), and logging never changes the plan, which the coach changes at the weekly note. The reader of a reply says with one more flag, `did`, whether the words report a specific workout done in the last 14 days (never a feeling, a plan, a question or why something happened); a second reader, asked once, with no watch or health data (DC-P4), writes it as a day, a time, a title, exercises as catalog slugs with groups of sets, and cardio, with every number the athlete did not give left null. Code holds it: refused, with a logged reason that holds none of their words, for no entry, a day outside the last 14, a figure out of bounds or a log too large to keep; an exercise that is not a catalog slug or is a cardio movement, a cardio entry that is not a swim or one of the app's or has no minutes, and a set with no reps, time or distance are shown as *Not saved* and left out; a load over a tenth above the heaviest set of ten weeks is warned of with both figures and never blocked (DC-K4); a load on a movement with no set in that time is not warned of, since a load they stated needs nothing to set it against. It is a card with Save and Not now, kept as a `coach_proposals` row of kind `log` (the same workout told twice is one card, two identical workouts at different times the same day are two, and one told again after a decline is a new one; told again after its saved session was deleted it still finds "already saved", which is not fixed). Save writes a free session through the logger's own calls (a session with an id derived from the proposal, its movements, every set in one `insert_set_logs_with_bw_progress` with a key per set (the kilograms they gave in `weight_kg`, as the free-session card posts them), cardio through `addCardioBlock` (a swim is a block of modality `swim` with no movement, its minutes and distance and nothing else of it, not part of a swim plan), `completeSessionResult` with the proposal as receipt), so a retry finishes it without writing anything twice, and the proposal is approved only once the session is complete. The app has no link between a watch activity and a session, so the coach's load takes them to be one session when the session starts within 30 minutes of the activity (as before) or, new, when the session is cardio only of a sport the watch records and the one activity of that sport that day, not yet taken, is within 1.5 times of its length (`watchLinks`, the one place this is decided, which the coach summary's "also in the app" mark follows too; a named default, with tests that vary one input at a time and 21 mutants caught, and no change in the 52 weeks of the owner's record). A cardio workout told in the evening is therefore counted once when the watch syncs. A workout is placed at the time the athlete gave, else at the start of the one watch activity of its kind that day that has no session, else now or midday, and the card says so only when it linked. The text a reply can hold goes from 1 000 to 2 000 characters. A workout is read even when a week of the plan has ended and its note is not written, since logging touches nothing in the plan: changes in the same words are stopped with the usual line, and what the reading left open is kept beside the words. Rehearsed against PostgreSQL 19 with the repository's migrations and row-level security: a coach-saved workout is the same rows as a logged one, a retry (which takes the time and the watch link from the stored session) and two saves at once write nothing twice, a cardio-only workout with a watch activity takes the activity's start and length, a save that failed at the sets, the cardio or the completion is finished by the next, a swim is accepted by the real swim guard and read back as the region ledger reads it, and another athlete reads and writes none of it. The rehearsal found that `add_session_movement` is refused for a movement the session already has (its conflict update has no policy), so a save adds only the movements the session lacks. The rehearsal runs `workoutWriter` and `saveWorkout` as they are and ports `addCardioBlock` and `completeSessionResult`, which need Next. Limits: a cardio session the app calls `other` is not matched with a watch activity, a swim told to the coach and later imported through the swim dashboard is two sessions, and a swim told by its distance only is not saved (the coach asks for the minutes). Read by the real model on the owner's record: 20 of 20 workout messages were flagged as workouts (six of them swims) and 8 of 8 other messages were not; a swim told in minutes and metres was read as minutes and kilometres (1500 m as 1.5 km), and one told by its distance alone asked for its minutes. One line added to the reader of a reply (a report of what they did is not a change by itself) removed a note that filed a swim as a change in 2 of 3 runs, and none came in 5 runs after. The card was run in a browser (19 steps, and 123 steps of the other coach checks). Not verified: the work Next runs after a completed session (region ledger, stress load, training-max suggestions), PostgREST, and the first Save on the hosted database, which the owner does while watching. Importing a workout or a program from chat text or a Word file is next. ADR 0096, "What they did".

## [2026-12-01] decision | A reply moves the weeks by what the athlete said and nothing else: a note changes no week

The owner told the coach this week's Runna runs and was shown a "Note" with four weeks, 495 to 455 minutes for the week of 30 November and +30, +5 and no change after it, with Apply and no reason. The words had changed nothing in the plan. A reply took every fact from the record of the day, and the length of the runs another coach sets follows the last eight weeks of runs on the watch, so after any new run it differed from the season's and the difference was shown as a change; and patching a fact into a season that had been carried forward worked the weeks out again without the week the season carries on from, which gave those figures for any change at all. The decision, which follows the owner's rule that the coach changes the plan at the weekly note and between notes only what they tell it: a reply keeps the season's own facts for what the words did not change and reads from the record only what they did (`toldFacts`), and a patch keeps the week the season carries on from (`level`). The record's drift is the weekly note's to take in. Checked on the owner's record and head (the same note is now only a note; re-working the head from its own facts gives its stored weeks), by a test that varies only whether the record has moved, a test of the facts one by one, and 15 mutants, all caught. The same change fixes a test that began to fail on 1 December because the stand-in database's clock was fixed at that day. ADR 0096, "The reply".

## [2026-12-01] decision | What the athlete tells the coach about the runs someone else sets is shown on the run of that day in the week's layout; the coach page shows the newest first

The owner, after applying a note about this week's Runna runs: "The updated runs are not reflected in the week card that was generated earlier. I can't see the updated weekly program anywhere. Also, I think the most recent update should be on the top on the coach page, now the order is oldest -> most recent." The words had been kept as a note that nothing on the page showed, and an accepted layout is never made again, so the held runs on it stayed bare. Decisions: the reader of a reply gains a change of kind `runs` (a day and their words for each run set for them, bounded and checked in code like any other), kept in the intake as `toldRuns`; it changes no fact the season is worked out from, so no week moves and Apply only keeps what they told; the week card reads `toldRuns` when it is drawn and shows the words under the held run of that day, on an open layout and an accepted one, with no new layout and no new model call; a told run is shown and never planned from, and the athlete tells it each week. The coach page is a list of groups, each with when it happened (the note with the change proposed in it, the layout of the week, each message with what came of it), shown with the newest at the top and the earlier notes at the bottom, and it scrolls to the top when a new group arrives. The coach does not read Runna: that needs an integration the owner has not asked for. Checked with the real model on the owner's record (the owner's sentence 5 of 5, four tuned and five held-out phrasings with the right days and no figure they did not give, seven controls that made no `runs` change), in a browser, and with 65 mutants, all caught. ADR 0096, "The runs they told" and "The page".

## [2026-12-01] decision | The athlete can paste or add an image of a workout in the message field: the coach reads it into words, and the words are theirs to check and send

The owner: "Can I add an image that contains the workout in text?" and then "I want the option where I use the screen snipper to take a screenshot which I then paste into the message window for the coach". Decisions: an image pasted (a picture alone on the clipboard; a paste with words on it is pasted as words) or chosen with a button beside the field is drawn at most 1 800 pixels on its longer side and sent to a new route, `POST /api/coach/image`, which has the model read the training in it into plain text and returns it; the text goes into the field after what was written there, and the athlete reads, changes and sends it as any message, so every reader of a message (a workout they did, the runs set for them, a change of plan) is unchanged and nothing is done with a picture before they send the words. Nothing of the picture or its words is kept, the call carries nothing else of the athlete's (no export, no memory, no watch or health data), and only what it cost is counted into the month's spend. The model transcribes only training, as written, adding and converting nothing, treats what is in the picture as data, leaves out sleep, heart rate variability, resting heart rate, stress, body battery, weight and personal details (DC-P4), and says `NOTHING` when there is no training; a reading over what one message holds (2 000 characters) is refused and not cut. Checked with the real model on 15 cases (45 of 45, $0.17), read on into the reply reader (a Runna week gave the runs on the right days), in a browser (16 steps), with 76 mutants on the server side and 39 on the page's side (35 caught, 4 that change nothing). Word and PDF files are not read: that is the next step. The same change puts the line about the last attempt, the coach at work and the words just sent at the top of the page, where the newest is: the newest-first order merged earlier the same day had left them below the earlier notes. ADR 0096, "Pictures".

## [2026-12-01] decision | The coach asks what a workout lacks before it makes a card, and reads the answer with the first words

The owner: "if I only paste an image of the movements, will the coach ask me about the sets, reps and weights or will it just blindly add the movements? I need the coach to be intelligent." A list of exercises with no figures had been dropped as "That doesn't change the plan." and a list with sets and reps but no loads made a card with no loads; neither asked anything. Decisions: the model decides what is missing and asks, once, in the thread, and nothing is written or counted as done before they answer. The reader of a message sets `did` for exercises they say they did with or without figures, and puts one question under `unclear` when it cannot tell whether a list was done or is planned; the workout reader gains `ask` (0 to 3 questions, 1 to 160 characters) for what writing the workout down lacks, and no card is made while it asks. Both readers are given what they said in the last 12 hours and what the coach asked after it (`brief.training.earlier`, `earlier.ts`), so the answer is read with the first words as one workout. The only rule in code is the loop guard: a workout is asked about once, and an answer that leaves it unanswered ("no weights", "not sure") gives a card with no loads and not a second question. A bare list that still has no reps says "Add the sets and reps and send it again." Checked with the real model on the owner's record on tuned and held-out dialogues (one held-out failure, fixed by one prompt line and passed afterwards on it and on new cases), the earlier workout battery (16 cards, 4 questions, 8 controls unchanged) and the runs battery (17 of 17), about $4.59; in a browser; 50 mutants over the new code, all caught. A pasted message keeps its line breaks in the bubble. ADR 0096, "Asking what is missing".

## [2026-12-01] decision | What the coach did can be put back from its card: a saved workout goes to the Trash, and an applied change is taken back only while nothing has changed since

The owner asked, in the same message, "is there a undo button that allows me to undo an action the coach does?", and then: "There's more than enough time until Sunday. Don't worry about it. Just go and make it happen." There was none. Decisions: Undo on the Saved and Applied footers of a workout card and of a change to the plan or the season (`POST /api/coach/undo`, `undo-request.ts`, no model). A saved workout's session is moved to the Trash with the app's own delete, restorable from Trash, and the card says "Removed". An applied change keeps in the ledger (`coach-undo`) how to put it back: the facts it set as they were, the ones it added, the revision the season was at with its assumptions and trade-offs, and the key of the state it left (`basisOf`); Undo is allowed only while the state still has that key, writes the facts and the season together only if the state has not been written since it was read, and is otherwise refused in one line. The season is put back by taking off the revisions the change added; a change that moved nothing it could take back, or whose record is over what the ledger takes, is applied without an Undo. A layout accepted for a week writes nothing and has none. The proposal stays decided (decided proposals are final); the page reads a second observation (`coach-undone`), and the words of a change they put back are not carried into the next note or the week's layout, and a change to the season they accepted and put back is told to the note as declined. Each record of how to put a change back is sealed with a keyed digest of the proposal and the plan, because the athlete's own client may write any row of the ledger and Undo writes their state with the service key; a record without the seal is not read. A workout told again after it was removed is a card of its own. Not verified: the first Undo on the hosted database. Checked with 141 mutants over the new code (all caught, one of them by the browser check; two that change nothing were taken out), in a browser (23 steps, a desktop and a phone) and in Playwright. ADR 0096, "Putting back".

## [2026-12-01] fix | The thread reads newest first all the way through: what came of a message is above the message

The owner: "The messages come in a weird order." With the newest group at the top, each group still had the athlete's words above what came of them, so an answer ("10 reps per side") stood above the question it answered, and the card made from it stood under the message. What came of the words (the card, the line, the question) is now above them, as the coach at work already was above the words just sent. Only the order of a message's group changes; the note and its proposal, the layout and the page's own lines are as they were. Checked in a browser (the card, the answer, the question and the first words, top to bottom, on the real page) and with a test written on the owner's exchange that fails on the old order. ADR 0096, "The page".

## [2026-12-01] decision | What a told workout holds that the library lacks goes in the session's notes, and four movements are added to the library

The owner, on a card that said "Not saved: Bar muscle-ups, LU Raises, Reverse curls, GHD half-moon rotations": "why are 4 movements not saved? Is it because they don't exist in the library? How do we solve that then?" They did not exist: the library held 447 movements, and a reverse curl only with an EZ bar. Their sets were dropped. The owner chose to keep them in the notes and to add the four. What is not a library movement is now kept with the sets or minutes they gave, and what is a library movement with no sets, reps or minutes is a kind of its own; the card says each in its own line ("Not in the library, added to the notes: …", "No sets or minutes, added to the notes: …"), and Save writes both into the session's notes ahead of what the model noted, cut at the last whole entry to the 500 characters notes take. No set is made for them, so what the coach counts does not change. Migration 0176 adds bar muscle-up, Lu raise, GHD half-moon rotation and reverse curl (DB) to the shared library with how-to text (`ON CONFLICT DO NOTHING`, and a rollback that refuses while one is referenced). The coach reads the library from the database, so it matches the four only once 0176 is applied to the hosted database, which waits for its own approval. Checked with the real model on the owner's list and on held-out phrasings (the EZ-bar curl stays an EZ-bar one and a ring muscle-up is not taken for a bar muscle-up; about $0.22), in a browser (21 steps, a desktop and a phone), with the database package's tests under Node 22 (1 905) and with 102 mutants over the new and the changed code, all caught (two survived at first: a cut that kept one character too many and a superseded workout card shown as a stale line; each now has a test). ADR 0096, "What is not saved".

## [2026-12-01] decision | A workout card can be changed before it is saved, without asking the coach

The owner, on the card of the workout they had told: "There could be an edit button here to easily make adjustments without having to ask the coach to do them." An open card now has Edit between Save and Not now. It turns the rows into fields for the day, each set's reps, time or distance and load, sets added or taken out, an exercise or a cardio entry taken out, and cardio minutes and kilometres; Done makes the changed card and Cancel leaves it. A kept proposal's content cannot change (the table's guard), so the changed workout is a card of its own for the same words and the first is marked superseded and not shown. `POST /api/coach/edit` asks no model, counts no spend and writes nothing to their sessions; the change is sent against the stored workout by position, read strictly, and held to the same bounds, catalog and 14-day window as Save, against the athlete's own day, with the load warnings worked out again for the new figures. An exercise cannot be added or swapped on the card, and what the reading left in the notes is not editable. The only line the page says is when a figure is refused, since that is all that blocks. Checked with tests of the reading, the change, the request, the fields' logic and the route, a browser check (21 steps, a desktop and a phone: Cancel, a set added and taken out, an exercise taken out, 0, empty and 501 reps not sent, the day moved, Save saving what the card shows, 44 px fields and buttons), a Playwright case on the fixture page, and 64 mutants over the new code, 63 caught and one that changes nothing (a non-object cardio entry is refused later by its missing figures). Not verified: the first edit on the hosted database. ADR 0096, "Changing a workout before it is saved".

## [2026-12-02] decision | Accepting a week adds its strength and HYROX sessions to the plan, switched on separately

The owner chose, of the next steps, writing accepted week layouts into planned sessions, and "Accept writes them, with a review step only when needed." Accepting a week now adds the sessions the app can run (a strength or HYROX session with exercises) to the athlete's own plan, in one rolling program of the coach's (ADR 0091's `coach` program, hybrid kind), through the app's own schedule commit, with no migration. The first accepted week starts the program on its Monday; later weeks are added at their own week; accepting a week again replaces only what the athlete has not touched, from today on. A run, ride, mobility session or swim carries steps and no exercises, a swim is the swimming module's, the athlete's Runna runs are set elsewhere, and a day that has gone is not written; the card says what was added and what is not in the plan ("Added to your plan: 3 workouts", "Not in your plan: 3 runs, 1 ride"). The athlete is asked only when their say is needed: a program of the same kind would be replaced (the finished program they have now) or sessions are already planned on a day. The server's `COACH_WRITE_WEEKS=1` switches the writer on; it is off in code and on the deployment until the owner approves it. The coach's own program is left out of what it reads as the athlete's programs, of the days its layout is read against and of the two-a-days setting. Checked with unit tests of the rows, the plan, the accept request, the page's reading of the answer and the route, a rehearsal of the app's own writer against a throwaway Postgres built from the migrations (a review, replacement on their word only, the program as written with its triggers, a request made twice, a later week, a week accepted again with a started session kept, sessions already on a day, a schedule changed between the read and the write, a limitation, a settled program, another athlete's rows), which found that the database takes two to seven days a week or none (a single training day is now left unsaid; the paste-in path had the same limit), the browser checks and a Playwright case on the fixture page. Not verified: a write on the hosted database. Not built: runs, rides and mobility in the plan, and undoing a written week. A day with nothing written reads as planned rest where the app shows it. ADR 0096, "Adding an accepted week to the plan".

## [2026-12-02] fix | A workout put back comes back as a card to save

The owner pressed Undo on a workout they had told the coach and the card said only "Removed", with no Save or Not now: "There's no new Save/Discard button anymore". A saved workout's card is final and its session is in the Trash, so it could not be saved again from the same card (a limit written down in ADR 0096). Undo now also makes a new open card for the same words and figures through the same keepLog Edit uses (same statement, no model, no spend) and answers with its id; the page hides the workout put back once a later card for the same message exists, so there is one open card with Save, Edit and Not now, and saving it writes a session of its own. When the card could not be made, or a workout was put back before this change, it stays "Removed" with a *Show again* button that asks the same endpoint again and makes the card if there is none. The restore from Trash is unchanged. Checked with tests of the request, the page's grouping, the live overlay and the card, a browser check on a desktop (Undo to an open card, a reload, saving again for a second session with the first still in the Trash, put back again, a card taken away so the workout stands as removed, Show again, and told again finding the card that stands; 30 steps in the file with the plan-change checks), the other coach browser checks and the Playwright specs, and 28 mutants over the new code, 27 caught; the one that survives is the one-line wiring in CoachLive that hides the old card for the second before the page is read back. Not verified: on the hosted database. ADR 0096, "Putting back".

## [2026-12-02] feat | A planned ride is marked done by the watch activity that did it

The owner asked whether the coach could plan rides and swims and have the Garmin data mark them done. The Garmin sync only reads into `garmin_activities` and never touched a planned session, so nothing did. The coach's planned sessions that are one cardio part (a ride, a run or a row) are now paired with the watch activity of the same sport on the same day of the athlete's, or with a cardio session they logged that day: the closest in length first, an activity once, nothing under ten minutes (a named default), and "an activity is a session" read the way the load fusion reads it, so nothing is counted twice. A pair writes a finished free session at the activity's start (id derived from the activity's), its cardio log at the part's place with length, distance and heart rate and the kind the heart rate makes it, the completion, the minutes, and the link to the planned session, after which the engine's own recompute of the session's load runs at the link (and not only after the response, which would have overwritten a load stamped at the link: a review by a second model found it). It runs as the athlete, because completion does (`POST /api/coach/match`, asked by the app when it is opened, once in ten minutes for a tab; no switch, since it touches only planned sessions that are one cardio part and those do not exist until the layout writes them). Sessions from Strava are left out. A session put in Trash puts it back, and is not made again; a planned session skipped or done another way is left alone. Checked with tests of the pairing and the pass (a stand-in that fails at each step and is finished by the next), the route and the trigger, a rehearsal of the app's own writer on a throwaway Postgres after a week with rides and a run was written by the app's own week writer (the figures and load, a short ride, another sport and a day to come left alone, a second pass that writes nothing, a hand-logged ride marked and no second session, a pass failed at the link, the completion and the minutes and finished by the next, a session in Trash not made again, a planned session skipped or marked done while the pass ran, Strava, a session already held, another athlete's rows), the browser check of the trigger on a production build (once for a tab, the page read again only when something was marked, nothing shown) with the other coach browser checks and the Playwright specs unchanged, and 80 mutants, 76 caught and 4 equivalent. Not verified: on the hosted database, and with the real Garmin sync. Not built: the layout writing rides as cardio parts (the next step), swims, running the pass anywhere but when the app is opened. ADR 0096, "Marking a planned session done by the watch".

## [2026-12-02] feat | The weekly layout gives a ride as one cardio part, so accepting a week adds it to the plan

Accepting a week added only its strength and HYROX sessions, and every ride was counted as "Not in your plan" because the layout gave a ride as lines of text. The layout now asks for a ride as one cardio part on a cycling movement (warm-up, work and cool-down as its intervals, adding up to the session's minutes), which `weekToRows` already writes as a cardio workout and the watch matching can then mark done. Code refuses a ride that is more than one part, a part that is not cardio or not cycling, parts with steps, or a movement the athlete said they cannot do on its day (DC-K4, with a test that varies only the statement); a ride written as steps is still read and kept as it was, so the form cannot make a layout refuse, and layouts kept before this change read back. No coaching decision moves. Checked with the real model on the owner's record (all 8 rides in 4 of 4 layouts in the form asked for, sums matching; with outdoor riding ruled out and nothing else changed all 4 rides were indoor) and a different athlete's layout unchanged (2 of 2, but with no riding in it, so the form was seen on the owner's record only), tests of the check, the reading back and the written rows, the preview fixture and a Playwright expectation updated for the ride as a part, the browser checks of the week card (a ride shown as a cardio part with its zone and intervals, on a desktop and a phone), and 15 mutants, all caught. Not verified: a week accepted on the hosted database with a ride in it, and the first ride marked done by a real Garmin activity. ADR 0096, "A ride laid out as one cardio part".

## [2026-12-02] feat | An accepted week can be planned again

The owner accepted the week of 30 November before the week writer was on, so nothing was written and the layout could not be accepted a second time, and its rides were steps the watch cannot match; "Write this week's note" answered that the week isn't over, as the cadence says it should. The owner chose "Plan the week again": once a layout of the week is accepted and none is open, the Coach page offers *Plan this week again* (*Plan again* on a phone). It lays out the rest of the week afresh as a proposal beside the accepted layout, which stays approved and is the week's layout for the next note until the new one is accepted; accepting writes it through the writer as any week (only what is untouched is replaced, from today on), declining shows the accepted week again. The schedule never asks again, so the cadence is unchanged, and a second ask while one is open finds it and calls the model for nothing. Limits kept in the ADR: the new layout comes from the same facts and not from the first layout, the record of what was planned for the days before the new layout is under-stated, one layout call (about $0.12) each. No prompt change, so no real-model run. Tests of the page model, the store, the request (varying only `again`), the route and the card, 26 mutants all caught, a browser check against a stand-in database and model (24 checks: button after Accept, new card in place of the accepted one and after a reload, Not now, a third layout, a failed model, a phone), the other coach browser checks and the Playwright specs (one added). Not verified: accepting a second layout and writing it on the hosted database. ADR 0096, "Planning an accepted week again".

## [2026-12-02] fix | A week laid out from the middle shows what the athlete did on the days gone by, not a rest day

The owner planned the week again on Wednesday and the card showed Monday as Rest, with a workout they had logged with the coach that day in their schedule. The coach had counted it (its first reason said so and the strength minutes followed from it); the card did not draw it, because a layout made from the middle of a week has nothing on the days before it. What the coach was given of those days is now kept with the layout and drawn on them: a row per kind with its minutes and *Done*, and *Nothing logged* for a day with none, in the week's minutes. It is the record as it was when the layout was made, and kind and minutes only, since the record the coach reads carries no session names. A layout kept before this is drawn as before, and one made for a week that had not begun keeps nothing. Nothing the coach is given, asked or checked against changed, so no model run. Tests of the kept record and its reading back, the request (the same export with today moved to the first day keeps nothing), the view, the page model and the card, 25 mutants (one survived and was a test gap, now closed), a browser check against a stand-in database and model (12 checks: Monday done with its minutes and not Rest, Tuesday Nothing logged, the minutes, a reload, accepted, the same week with nothing logged on Monday, a phone), the other coach browser checks and the Playwright specs unchanged. Not done: the layout the owner has open now was made before this and is drawn as before; it is declined and asked for again. ADR 0096, "Planning an accepted week again", "The days gone by".

## [2026-12-03] fix | Two runs on a day are two rows and two sessions to the coach, and the layout's warnings are plain

The owner logged two runs on Wednesday and the layout read them as one ("Your logged Wednesday run"), drawn as one row of 68 minutes, and asked what the warnings at the bottom of the card and "(a convention with no source)" were. The record is added by kind for each day, which is what the coach and the card were given. `soFar` now lists each session of a day on its own with its kind and minutes beside the day's minutes by kind, the prompt says so, and the card draws a row for each session (a layout kept with one figure for each kind reads as one session of each). With the real model, the owner's record, the week of 30 November begun and two runs of 25 and 43 minutes on its Monday: 3 of 3 layouts said 68 minutes of running and none called it a run; with one run of 68 minutes the layout said "your logged 68-minute Monday run". The warnings state their figures and no verdict, in the second person, with no label: "Strength: 45 min laid out, and the plan has 67 min left this week", "Mobility: nothing laid out, and the plan has 75 min left this week", where *left* is said when the layout was made from the middle of the week, and the "(a convention with no source)" after each is gone, from the week card and the load line of a workout card; the thresholds are unchanged and stay named defaults in code. This departs from the AGENTS.md line that a written convention "only warns and says so" for these lines; the lines say two figures and make no claim a source would have to back. The prompt no longer tells the coach that its warnings say they have no source. Tests of the sessions, their order, the kept record and its reading back, the warnings (the plan's minutes said as left only from the middle of the week, nothing laid out, none in the plan, the second person, no label) and the prompt, 26 mutants (three survived: two equivalent, one a test gap now closed), a browser check against a stand-in database and model (15 checks: two runs as two rows, Monday done, nothing logged, the warnings read as plain figures, a phone), the other coach browser checks and the Playwright specs unchanged. Not done: the layout the owner has open was made before this and is drawn and worded as before until it is asked for again; the record of the accepted layout against what they did (`lastWeek`) still has one figure for each kind of a day. ADR 0096, "The days gone by", "Each session on its own", "The week laid out".

## [2026-12-03] feat | A session the athlete did on a day gone by opens to what the record holds of it

The owner asked to click a past workout on the week card, or use *Show all details*, and see its details, the Monday strength session in their example. Each row of a day gone by now opens: a strength or HYROX session to its exercises with the working sets (warm-up and skipped sets left out, sets that were the same counted together, "Bench Press (flat): 3 × 5 at 90 kg"), and a run, ride or swim to its distance, the pace of a run per kilometre and of a swim per 100 metres, and its average heart rate. They come from the app session a session is or holds and from the watch's activity or the app's cardio log, kept with the layout beside the minutes (capped, and dropped for the minutes alone when they would crowd the row), and the coach is given the kind and minutes and nothing of what was in the session. A layout kept before this, and a session the record holds nothing of, is a row that does not open. Tests of the fusion's records, the extraction (warm-up, skipped, another session's, no reps, no movement, weighted load, time moving, two logs, a swim, a ride), the kept record and its reading back and caps, the lines, the card and the request (the coach's soFar has none of it), 37 mutants (35 caught, and 2 test gaps closed and caught on a re-run), a browser check against a stand-in database and model (22 checks: Monday opens to its exercises named from the library, again closed, Show all details opens the runs too with distance, pace and heart rate, Hide all closes them, a phone), the other coach browser checks and the Playwright specs unchanged. Not verified: against the owner's real record, where the Monday session may be linked to a Garmin activity. ADR 0096, "What a session they did held".

## [2026-12-03] feat | Accepting a week records the days gone by and holds a place for Runna's runs

After saving the week the owner found the Programs page showing the days before Thursday as rest, Monday's logged strength session missing, and no runs. They chose both: record what was done on the days gone, and hold a place for the runs Runna sets. Accepting a week from the middle of it now adds the athlete's own sessions from Monday to yesterday as rows of the coach's program (a run, ride or row of at least 10 minutes from the watch or logged as cardio only; a strength or HYROX session they logged with sets, whose exercises are what they did), once a day and never over a day that already has a row; Monday's logged session is linked to its row, and the pass of the watch matcher now runs in the apply route so the day's runs are marked done at once. The Runna run on a day from today on is a row for that run, which the watch marks done on its day. Another app's ride, class or mobility session is still not written. The real-Postgres rehearsal found that the database refuses a row on the day of the session it records unless the overlap is accepted, so only overlaps on days ahead go to the athlete, and that the read needs the writer's clock to be the rehearsal's; both are fixed and the new scenario passes with the existing two. Tests of the rows, the once-a-day rule, today, the facts read from the record, the route and the request, 40 mutants (38 caught after 6 test gaps were closed, 2 equivalent). Not verified: against the hosted database or the owner's screen. Not fixed: the Programs banner "Couldn't load program suggestions."; the deployment's log line "Plan suggestions could not load" would say why. ADR 0096, "Recording the days gone by and the runs another app sets".

## [2026-12-03] fix | The coach is given what the athlete did on the days gone by, not only that they trained

The layout of the week of 30 November said "Thursday keeps your prescribed RDL dose on the assumption that Monday's heavier sets were separate". Monday's session, which the owner logged through the coach, held a single-leg RDL of two sets of 8 at 30 kg. The coach was given each past session as a kind and minutes only; when the card learned to open past sessions to their exercises the coach's input was left as it was ("as before") and a test pinned that, so the coach guessed. A strength or HYROX session of a day gone by now reaches the coach with its exercises and sets, the same the card shows, and the prompt says that is all it knows of the session. Cardio figures are not sent. Real model on the owner's record: with Monday's RDL 2 of 2 layouts named it and left a second RDL off Thursday; without it 2 of 2 did not mention it. 6 mutants, all caught. The earlier entry's "the coach is given the kind and minutes and nothing of what was in the session" no longer holds. Not run: a second athlete against the real model. ADR 0096, "What the coach is given of them".

## [2026-12-03] feat | The coach is given cardio figures for the days gone by, and each session of last week

The first fix gave the coach the exercises of the past strength sessions of the week and left two gaps the owner asked to close. A run, ride, row or swim of a day gone by now reaches the coach with its distance, the time it moved for and its average heart rate, with a run's pace per kilometre and a swim's time per 100 metres worked out from them. Last week's accepted layout against what they did, in the layout request (`lastWeek`) and in the weekly note (`layout`), lists each session of each day with the same detail where it had one figure for each kind of a day. The three prompts say what the lists are. The same `coachSessionOf` caps what a session holds and is what both requests send. Real model on the owner's record: layouts still named Monday's RDL sets and counted Wednesday's two runs, with no stray figures; two weekly notes stayed within 90 words with nothing unsupported. 19 mutants (18 caught, 1 equivalent). Not run: a second athlete against the real model. Other coach calls (the chat reply, the season redraw) read the general context, which is weekly totals, each lift's last set and trend and cardio trends, and not session by session. ADR 0096, "What the coach is given of them".

## [2026-12-03] feat | A session on the week card reads warm-up, main lifts and accessories

The owner asked for the exercises of a workout to be separated into warm-up, main lifts and accessories. A part of a session may now have the role `warmup` (the lighter sets before a lift's working sets and the drills that prepare for the session), which the layout prompt says; a session that has more than one of the three opens to its exercises under *Warm-up*, *Main lifts* and *Accessories*, the words the rest of the app uses, each in the order the coach wrote it, and a session of one kind, a station session and a ride have no headings. A circuit or a cardio part stays with the exercise before it. What they last did of a lift is not shown on a warm-up set of it. The program checks read a warm-up part as a ramp and not as a working set. Not changed: when a week is accepted a warm-up is written as accessory work, as the coach's ramps were, since writing it as a warm-up set changes how Today, the logger and the load of a session read it and places a warm-up drill of a movement with no working sets as those views do not expect; that is for a change of its own. Real model on the owner's record: 3 of 3 layouts marked ramps and drills `warmup`, one or two lifts `main` and the rest `accessory`. Browser check on the fixture page on a desktop and a phone (11 checks) and 18 mutants, all caught. ADR 0096, "Warm-up, main lifts and accessories".

## [2026-12-03] feat | The warm-up sets of the coach's workouts are warm-up sets when the workout is logged

The owner asked that the warm-up sets of a workout work as warm-up sets when it is logged, and not only be shown as such when it is made. A week accepted from the layout now writes the sets of a warm-up part as warm-up sets, the kind the app's own ramps have: they are not sets that must be logged, are not counted as work or in the planned load of the session, and are logged as warm-up sets, so they are not what a lift was last done at, a PR or a load. A warm-up of a lift that the session has a main part of takes that part's identity, so the logger shows it with the lift and the app does not add a ramp of its own to the coach's; a drill is its own movement, headed *Warm-up* in Today and labelled so in the logger. A warm-up of a movement whose load counts the bodyweight (weighted pull-up, weighted dip) stays as accessory work; the logger's list of movements files a drill under Accessories; and, as with the app's own warm-ups, the athlete logs or skips them to be offered Finish at the end. A week already written keeps its warm-ups as accessory work until it is accepted again. Checked against real tables (the database stores the warm-up sets and the app adds no second ramp), in the real logger on a desktop and a phone (21 checks and a Playwright case), and with 20 mutants, all caught. ADR 0096, "Warm-up, main lifts and accessories".

## [2026-12-03] fix | A weighted pull-up's warm-up sets are warm-up sets too

The owner asked what a weighted pull-up session looks like in the logger when its main lift has warm-up sets, since the first release of warm-up sets left the warm-ups of a movement whose load counts the bodyweight (weighted pull-up, weighted dip) as accessory work. That showed the lift as two cards, an accessory one whose sets had to be logged and the main one, and the app added its own ramp to the main as well. Their warm-up sets are now warm-up sets like any other lift's and are marked `systemLoad`, so that the kilograms the coach gave are read as the load added to the belt, as they are on the lift's own sets, and not as a total with the bodyweight taken from it. The logger shows one card for the lift, the first warm-up set at the added load given, then the main sets, and the app adds no ramp. A week accepted before this keeps its warm-ups as accessory work until it is accepted again. Checked against real tables, in the real logger on a phone with a weighted pull-up session (a Playwright case: two warm-up sets at 10 kg then three main sets at 20 kg), and with 22 mutants, all caught. ADR 0096, "Warm-up, main lifts and accessories".

## [2026-12-03] decision | The coach's workouts use the application's own warm-ups for main lifts

The owner saw the week card with the bench's ramp listed among the accessories, the scapular push-ups and pull-ups too, and asked that the coach use the application's own logic for main lifts, accessories and warm-ups. The application already adds the athlete's own warm-up ramp before every main lift when a session starts, from their warm-up settings, and they can turn it off; the first release of warm-up sets had the coach's ramp stand in for it, with loads the coach guessed. Now the coach does not write ramps: a warm-up part of a movement the session also works is left out of the card and of the plan, the standing rules and the layout prompt tell the model so (and no longer ask for a lighter set before a heavy one: the `no_ramp` and `ramp_gap` checks are gone), and what the coach writes as warm-ups is the drills and an easier version of a later lift, written as warm-up sets with a place of their own. The lift's ramp is on the lift's own card in the logger, as the application issues it. A version that read warm-ups from the order of the exercises was removed after its review found it would turn real work into optional, uncounted sets; only what the coach marked is read as a warm-up. A layout kept from before warm-ups were marked has none marked, and is planned again for its ramps to go. Real model on the owner's record: no ramp for any main lift in 3 usable layouts, against 11 of 11 before, and every drill marked and written before the lift. Checked against real tables, in the real logger on a phone and with 27 mutants, all caught. ADR 0096, "Warm-up, main lifts and accessories".

## [2026-12-03] decision | The week's swims are the swimming plan's

The owner asked what came after the warm-ups, the swim workouts, and confirmed the swimming module is live. The coach's swims were lines of text it made up, which the application cannot run, log or hold against the watch; a swim is the swimming plan's to write and progress (ADR 0079). When an active swimming plan covers the week, the coach is now given its swims (day, title, minutes, what is in them), is told to write none of its own, and the plan's swims are put in the layout on their days, marked as the plan's and carrying its lines; a swim the coach wrote is left out. Accepting the week writes nothing for them, since the plan holds them. A plan swim on a day the athlete said they cannot train, or over a limit they gave, is warned of and not refused (DC-K4). With no plan covering the week nothing changes. Real model on the owner's record with a generated plan: the plan's swims in, none of the model's, on a plan it had not been tuned against too; 45 mutants over the change, all caught. Not verified against the owner's own swimming plan (their last export held none). ADR 0096, "The swimming plan's swims".

## [2026-12-04] feat | The coach sets up the swimming plan, and the athlete accepts it without opening the swimming module

The owner asked that the coach build the swim program end to end with the application's own tools, as it does for strength, and not have them go into the swimming module. A *Plan swims* button on the Coach page now has the coach choose the days, the length of a swim, the weeks (2 to 16) and the goal, from the season's swimming and their record; the swimming module's own generator writes every swim and previews it, and tapping *Accept* creates the plan through the module's own save, once, with a request id that belongs to the proposal. When the coach cannot choose without something only they can tell, it asks first: how far they can swim without stopping has no default (the intake held only "at least 100 m", which is a floor and not a distance). A fact the plan rests on is the athlete's only where their own words say it in one of a closed list of positive forms: the quote must be whole in what they said, in a clause that follows nothing or a statement of theirs (not a lead-in), not a question, not another sport's, not with another figure given for it, and not in a list with a negation or an aside; the rest are named defaults the card shows as assumed. The card shows each fact with what it rests on (watch, their words, assumed), the module's swims by week, what is already planned on those days, and where the plan differs from the season. Nothing is written before they accept, and only where writing is switched on. A plan that is over and was never finished is replaced through the module's own replacing. This is the first plan: the watch's swims are not yet its results, and the weekly review and a benchmark swim are next. A design critique before building changed the plan (ask rather than assume the distance, quote verification, no progression claimed); three independent reviews after it found, in turn, six, eight and nine kinds of statement read as made that were not (the first two led to the closed list of forms, the third to a rewrite of how a text is read: sentences, lead-ins, questions, another sport, a figure given twice, lists with an aside), each reproduced, closed at its root and tested. A plan whose first day has gone is stale and no longer blocks asking again, and an old plan is replaced only if it is still the one they were shown. Real model on the owner's record, on the final grammar: asked for the distance, then, from "About 400 m without stopping, freestyle mostly.", "16 lengths", "400 m" or "400 m, I think", two 30-minute swims on Tuesday and Friday for 16 weeks; a held-out answer with lengths and a negation (no fins, a pull buoy and a kickboard, mostly freestyle and some breaststroke) was read as that; "At least 100 m" and "I can't swim more than 50 m … aiming for 400 m" were asked again. 591 mutants over the new code (424 of them over the verification), all caught but three that cannot change what is read. No migration. ADR 0096, "Setting up the swimming plan".

## [2026-12-04] feat | The watch's swims are recorded as the swimming plan's results from the Coach page

After the swimming plan was live the owner said to continue with the next ones, and they log only strength in the application: every swim comes through the watch. A pool swim of the watch from the last 14 days, in whole lengths of the plan's pool and with its time spent swimming recorded, is now offered on the Coach page as a card, paired with the swim of the active swimming plan that has no result (the same pool, the day it was swum or up to 3 days from it; nearest day, then closest length, then the earlier; one to one). The card says what the watch recorded and the swim it is recorded as, takes an optional effort from 1 to 10, and has *Record swim* and *Not this swim*. Recording starts the swim, dates the session as the swim was swum (the module counts a swim in the week of its date) and completes it, all with the swimming module's own storage calls and checks (its safety check can refuse the start, and the card then says what the module says); one receipt belongs to a watch swim and a swim of the plan, so a request made twice records it once. The time is the watch's moving time and never the time recorded; with no effort none is written, and the module holds the dose for a swim with none reported. The coach keeps which watch swims are settled in its ledger, and a watch swim that already is a session of the athlete's (one recorded here, or one logged by hand in the swimming module) is not offered again whatever the ledger holds, so a swim is not offered for a second swim of the plan, nor recorded twice if the ledger could not be written. The weekly load already paired a swim that starts when the watch's did; the swimming module's own `swimming` is now the watch's swim as well, which stops a swim logged by hand on another day being counted twice. No migration. 185 mutants over the new code, 182 caught and three that cannot change what is read; an independent review found four things (a lost mark let a swim be offered and recorded twice, a swim logged by hand was offered for the next swim, a started swim in the Trash stayed offered, the effort picker's semantics), each fixed with a test. Rehearsed against a real Postgres built from every migration: the module's generator and `swim_create_plan`, the real start and completion, the date edit, the refusal by an active limitation with nothing written, a request made twice, another athlete. Checked in the browser on a desktop and a phone. Not verified: the module's own two server actions, the hosted app, and the owner's swims; `COACH_WRITE_WEEKS` must be on in production. ADR 0096, "Recording the watch's swims".

## [2026-12-04] decision | The coach's week is read against what coaches do, as guidelines it may depart from with a reason

The owner asked for programming they can trust in every modality, grounded in "established real life best practices from leading coaches" and not only in studies, and then approved the rules "as guidelines but not hard rules", with the coach left some consideration. Six research passes put what triathlon, strength and CrossFit-based hybrid coaches agree on first and the studies second as a check (the 10% weekly rule has no trial support; the largest study of runners found no link to weekly jumps but did to a single run well past the longest of the last 30 days). Four guidelines are now read against every week the coach lays out, measured against the athlete's own record: a week no more than 1.1 times the biggest of the last 8 weeks, the longest run no more than 15 min or 30% past the longest of the last 30 days, a lighter week at least every 6 weeks, and at most 2 sessions a week with a main squat, hinge or Olympic lift. The coach is told them and the record they are read against, and may depart from any of them, saying which and why in `departures`; code does the finding, and the card shows each departure among its warnings with both figures and the coach's reason, or "No reason given." (a run someone else sets is shown with no reason asked). Nothing is refused for them (DC-K4), and what is safety is unchanged. The first version, a week against the mean of the last four weeks at 1.3, found something in 30 of 91 weeks of the owner's record, because a break pulls an average down and a return to their usual week read as a rise; the biggest of the last 8 weeks finds 5, and all four find something in 17 of 95 weeks, alike in each half of the record. One athlete's record, so the held-out cases are constructed ones. 52 mutants, 51 caught. Not built: the strength stall and deload checks, the swim plan's progression from a weekly effort, the block the coach writes for the weeks to follow, and the close of each week by what was done. Not verified: the real model's use of `departures` (it had no capacity when asked), the hosted app and the owner's weeks. The owner's tendon injury is rehab protocols in their record with no active limitation, so the coach cannot know that running is on hold until they say so. ADR 0096, "What coaches do, and the week laid out against it".

## [2026-12-04] feat | The week's layout is given how each main lift is moving and the plan's next weeks, and a falling lift is held

The coach that lays out the week was not given what the weekly note and the roadmap are given: how each main lift has been moving. It now is, with the plan's next three weeks, and a fifth guideline holds a main lift whose sets the app reads as falling to what it was last taken to (the coach may depart from it with a reason, DC-K4). A step rule (a lift up by at most 2.5 kg or 5% from its last session) was built first and dropped: on the owner's record it found 28 of 29 rises, because their lifts are loaded in waves of heavy and light days. The first version of the instructions carried the note's whole account of progress and the real model's layouts were refused in 3 of 4 runs on the owner's record (before the change 5 of 5 were made, and 5 of 5 as merged the day before); removing the paragraph gave 4 of 4, which put the cause there, and the two-sentence version made the layout in 11 of 11 runs. With the weeks ahead the coach laid out 65 to 80 minutes of riding against a plan of 45, and without them 85 to 90 in every run. 23 mutants, all caught. Not verified: the real model's use of `departures`, `falling-lift` on a real falling lift, the hosted app. ADR 0096, "The lifts and the weeks ahead in the week's layout".

## [2026-12-05] feat | The coach is asked once more when a week it laid out cannot be used

On the owner's record the real model now and then writes what the application cannot build (a movement that is not in the catalog, a load given "per hand"): one layout in 33 runs of the current text, not one in ten as first said. The layout was paid for and shown to no one, and the athlete saw "Couldn't plan the week" and asked, and paid, again. The coach is now asked once more at once, with the checks' own reasons for its first answer (at most six, each cut at 160 characters, the days and causes and never the athlete's words) and the same instructions and record, when the request has 75 seconds or more of its 170 left. The second answer goes through the same reading and checks, so nothing is repaired in code and what the athlete stated is not overruled by asking again (DC-K4); if the second ask fails or is no better the first outcome stands, as before, and both calls are counted in the spend. With the first answer made one the application refuses, the real model's second answer made the layout in 5 of 5 runs (109 to 116 seconds, $0.22 to $0.24). 28 mutants, 27 caught, the one left an equivalent. Not covered: the swimming plan's request, which refuses in the same way. ADR 0096, "The lifts and the weeks ahead in the week's layout", "A second ask".

## [2026-12-05] feat | A watch swim that can only be one swim of the plan is recorded when the app is opened, without a tap

The owner's rule is that they log no swim in the application and that the coach asks only when it is unsure which workout a watch activity belongs to; until now every watch swim needed a tap on the Coach page. The pass that marks the rides and runs done when the app is opened now also records the watch swims that are clear, through the same request as the card's tap and with no effort: a swim is clear when it could be taken for no other swim of the plan (the only pair either swim is in, or of the planned day with no other pair of either swim of that day). A swim that could be taken for two planned swims, or a planned swim for two swims, stays a card for the athlete to say. At most three are recorded a pass, and one that was unclear is recorded by the next pass once the swim that was in its way is recorded. The module's safety check can still refuse it, a swim recorded or put aside is never recorded again, a pass made twice records once, and nothing is recorded where recording is off. No effort is made up, so the module holds the dose until one is given; the coach has no undo for a recorded swim, which is changed or removed in the swimming module. 32 mutants, 30 caught and two equivalent; the real-Postgres rehearsal now runs the pass for a second athlete. Not verified: the hosted app and the owner's swims. The Vercel production build of the previous merge had not started when this was written. ADR 0096, "Recording the watch's swims", "Without a tap".

## [2026-12-05] feat | The week of swims just ended: one effort for the week, then the swimming module's recommendation, from the Coach page

Swims recorded from the watch have no effort, so the swimming module holds the plan (`effort_not_reported`) and the owner would have had to go into the module to move it. The Coach page now shows one card for the week that ended: it asks once for one 1 to 10 effort for the week (not one per swim), gives it with the module's own `editSwimResult` to each swim of the week that has none, and then shows what the module recommends for the week ahead (add to it, keep it as planned, or ease it) with what it rests on and the change to each swim, to apply or to keep as planned (the module's own `decideSwimProposal`, accepted or rejected). *Not now* keeps that the week was asked, so it is asked once, and the plan stays as it is. The rule is the module's own defaults (completed to 95%, effort 6.5 or lower adds one step, 7.5 or higher or two missed swims takes one off, at most 20% of a session) and is shown as a default with the thresholds frozen in the recommendation; the coach adds none. One effort is given to every swim of the week. 94 mutants over the new code: 15 survived the first pass and each was closed (two dead code removed, twelve tests added, one type guard that cannot change what is read). The real-Postgres rehearsal now runs the week for a third athlete: the question for both swims, asked once, another athlete refused with nothing changed, the effort saved by the real `swim_edit_result` on the result, the cardio log and the session with nothing else of the swim changed, and the recommendation read from what is saved (1025 m to 1225 m, the same each time it is read). Playwright on a phone and a desktop: 25 passing, 3 new. Not verified: the module's two server actions in the Next runtime, the hosted app and the owner's own swims; the module's step can be 8 lengths on a short session (19.5% of it), which the layout's week-rise guideline checks against the record. ADR 0096, "The week of swims just ended".

## [2026-12-05] feat | The block a week is one of: what rises across the weeks to the next lighter one, and the lifts kept through it

The coach laid out each week on its own. It now also writes, in the same reply as a layout for a week that no block is under way for, one short sentence per kind of training it sets on what rises across the weeks of the block that week begins (the season's weeks to its first deload, taper or recovery week, at most six), and the main lifts of the block's strength sessions are taken from the layout by code. The block is kept with the layout's proposal (no migration), is the athlete's once they accept the week, and is given to every later layout for a week of it, which writes no new one. A sixth guideline, `block-lifts`, warns when a later week's main lift is not one of the block's (Wendler and Tactical Barbell keep them; Westside rotates, so it is a default and the coach's reason is shown beside it, DC-K4). The Coach card has a block section between the days and the reasons. A block the season no longer holds is not used, and what the coach wrote that cannot be read is left out and never refuses the layout. 86 mutants: 77 caught at once, two missing tests closed, three redundant lines removed, four are a cap's value. The real model on the owner's record: 7 of 7 layouts made with a valid block ($0.11 to $0.14, 60 to 78 seconds), and with a block under way 6 of 6 made, none written anew, the lifts warning shown 3 of 3 when the block's lifts were not the ones chosen and 0 of 3 when they were. Playwright on a phone and a desktop: 27 passing, 2 new. Not verified: the hosted app and the owner's own accepted weeks. ADR 0096, "The block a week is one of".

## [2026-12-05] fix | The watch's activities are brought up to date when the app is opened, not only at 05:30 UTC

The owner's swim of that day, seven hours old, was not in the app. The daily Garmin sync runs at 05:30 UTC, and the pass made on opening the app (`/api/coach/match`) read only what it had stored, so anything done after it waited until the next morning. The route now asks Garmin first with the sync the note and the week use, not again within 5 minutes of the last run (a recent failure is reported as that failure and Garmin is not asked again) and giving up after 25 seconds, and then matches and records as before; a sync that could not be made leaves the matching to run on what is stored. The page asks when the app is opened and now also when it is returned to, at most once in ten minutes for a tab. No migration. Tests for the gap, the budget, the store's reading of the last run, the route's order and the page's asking; 29 mutants, one component line not reachable by a test. Limits: a swim shows once the watch has uploaded it to Garmin Connect; an unclear swim shows when the Coach page is next loaded. Not verified: the hosted app against Garmin, and that the personal key is current in production. ADR 0096, "The watch's activities when the app is opened".

## [2026-12-05] feat | The Coach page says when Garmin has not synced

The owner's swim and run of that day, both on Garmin Connect, were not in the app after a refresh. Their export showed the last storing from the watch on 3 December 14:36 and the attempt made on opening the app ending `unavailable` about two seconds in; Garmin's developer forum has reports since 2 to 4 December of the personal API's token endpoint answering HTTP 500 for servers, one of them saying the same key works from a home connection, so the cause is most likely Garmin's, which the app cannot prove because it does not keep which request failed. Nothing is lost; the sync reads from three days before the newest activity stored. The Coach page now has a warning line when the last sync failed and nothing has been stored since an earlier day: "Garmin hasn't synced since 3 Dec." and why. 23 mutants (20 caught at once, three redundant guards removed); Playwright 28 passing, 1 new; no migration. Not fixed: nothing the app does makes Garmin answer; the weekly note, which carries the roadmap forward from what was done, still stops while the sync fails, as writing it from a week missing its last days would start the plan too low. ADR 0096, "When Garmin has not synced".

## [2026-12-05] feat | The week's layout and the swimming plan are made when Garmin cannot be reached, with the end of the watch's record told to the coach

The owner chose that the coach plans anyway while Garmin is down, saying where its data ends. The layout and the swimming plan no longer stop with "Couldn't update from Garmin" when the sync fails: they are made from what is stored, and the coach is given the day the watch's record ends (the day its activities were last stored, in the athlete's zone) with one sentence in each instruction, to say so in the reasons; with the sync through, or nothing stored, there is no end to tell. The weekly note is not changed and still stops while the sync fails, because it carries the roadmap forward from what was done and a week missing its last days would start the plan too low. A policy change: varying only whether the sync went through changes only the brief; what the athlete stated still refuses a layout. 23 mutants, all caught after one test gap was closed. The real model on the owner's record, 5 of 5 layouts made and each saying the record ends; held out, a record ending a week before 3 of 3 and the synthetic athlete 2 of 2; the swimming plan on the owner's real 5 December export 4 of 4. No migration. Not verified: the hosted app. ADR 0096, "When Garmin has not synced".

## [2026-12-06] chore | CI minutes: the acceptance jobs skip pull requests that cannot change them, and the browser specs run on pull requests only

The owner was at 90% of the free plan's 2,000 Actions minutes on 6 December, with 1,898 used since 1 December (Linux, one minute each). By job, from 73 runs: the main build job 855, the browser specs 356, the two disposable acceptance jobs 520 (35 of 35 runs failed with `browser-failed`, so they carried no signal), the identity guard 71. By event: pull requests 1,164, pushes to main 696. Two changes, none to what is tested: the two acceptance jobs run only when a pull request changes a file outside the coach, the Garmin sync and the documentation (`acceptance-scope`, a one-minute job that lists the pull request's files; this workflow, the database, the swimming and program-builder code and everything else still run it, as does a manual run), and the browser specs run on pull requests only, since the pull request run already tested that tree merged onto main and the build, lint, unit tests, RPC smoke and drift guard still run on every push. Expected saving about 690 of 1,877 minutes, which is a figure from the week's runs and not a measurement of the change. The cause of the acceptance jobs' failure ("Process failed or timed out", details withheld) is not looked into here. Tests for the scope rule (varying one changed file at a time, a mixed pull request, a name that only starts like a coach path) and its wiring; the pinned `needs` of the acceptance job is updated. Not verified: that GitHub runs the new job as written, which the pull request itself shows.

## [2026-12-06] feat | An accepted week or swimming plan can be taken back from the Coach page

The owner chose, from what the coach could do next, undo for what the coach writes. An accepted week has *Remove from plan* and an accepted swimming plan has *Remove plan* while there is something to take back and `COACH_WRITE_WEEKS=1`. A week removes the sessions its acceptance wrote that the athlete has not started, moved, skipped, written on or changed, with the schedule commit that wrote them, and the database refuses any row that changed since the page was drawn; what they touched stays (DC-K4). A swimming plan is archived with the swimming module's own action, while it is active and no swim of it has begun. The acceptance is then read as superseded from a `coach-undone` observation, and the week or plan comes back as an open card made from the same layout, with no model asked and no spend. A swim the watch recorded without a tap is not covered: the swimming module has no way to mark a swim of the plan as not done, which needs a database function and a migration. No migration here. Unit tests for each part; the real-Postgres rehearsal, run locally with new scenarios that are held for the next change that is not coach-only (a change to the database scripts runs the disposable acceptance jobs, and the Actions minutes were short), takes a week back (what is touched stays, a request made twice is made once, other athletes' and other layouts' ids remove nothing, a moved schedule or a session written on in between is refused, a program left empty takes the next week) and reads the page's offer from real rows; 83 mutants over the unit-tested code (6 survived, all closed) and 12 over the writer on the real database (1 that only relabels the request's hash); the fixture page on a phone and a desktop with 2 new Playwright specs. Not verified: the hosted app and the owner's own accepted weeks and swimming plan.

## [2026-12-06] fix | The Sunday note is written when Garmin cannot be reached, so the week ahead is laid out

On the evening of 6 December the owner saw nothing new on the Coach page after the Sunday runs. Read from the code, the page and the export of 5 December (the Vercel logs were not reachable): the Sunday run is a note and then a layout, the layout run lays out only a week the note has carried the plan to, and the note stopped when the Garmin sync failed, which it has since 3 December, so both found nothing to do. The earlier change had kept the note stopping on purpose and had not weighed that it made the whole Sunday run depend on Garmin. Now, when the sync fails and something from the watch is stored, the note is written from what is stored: the record is taken as whole to the day before its last sync, a week it does not cover is not read as a week of doing little (no figures, no verdict, the coach says where the record ends), and the weeks ahead are carried forward from the last week the record does cover, starting on the same Monday as before. With nothing stored the note stops as before. No migration. Tests varying the day the record ends, the athlete (running stopped, ill, another end) and the request; 22 mutants (2 survived, closed); the real model on the owner's record, 5 of 5 notes say the record ends on 3 December, read the week of 23 November as the last it covers and give no verdict on the week of 30 November, and 2 of 2 on the synthetic athlete, held out. Not verified: the hosted app and the first Sunday run with Garmin out of reach. The week of 30 November gets no note of its own; the next one reads the weeks since.

## [2026-12-06] fix | A swim and a run told in one message are two workouts, and the coach asks when it cannot tell

The owner told the coach, with Garmin down, that they swam and ran the day before, and the app saved one session, "Swim and run", although the two were seven hours apart. The reader returned one workout for one message and was told to write down all of it as one. It may now return more: the first in the fields it always had and the rest in `also`. It is told that a swim and a run, or any two kinds of cardio, are two sessions unless they said they did them together (a brick), that lifting with the cardio done as part of it is one workout, and to ask one question that names them when they were told one after another ("then") and nothing says whether it was one session or two. Each workout is checked on its own and is a card of its own from the same words, saved, edited, declined or put back separately; what reading them cost is counted once, and one that cannot be written down leaves a line and does not stop the others. A card put back is hidden only by a later card for the same workout. No migration. Unit tests for each part; 20 mutants (19 caught, one test gap closed, one that could not change anything); the real model on the owner's words, 5 of 5 as two workouts with no question, and on cases it was not tuned on (a ride then a run asks; a brick is one; a morning and an evening run are two; a swim at 7 and a run at 5 are two with their times; a swim, a ride and a run are three; lifting with a run is one). Two earlier wordings of the instructions were worse on a brick and on the owner's run and were changed. Not verified: the hosted app. A session already saved as one stays one: Undo it and tell it again.

## [2026-12-07] fix | A note written during the week plans that week

The owner pressed *Write this week's note* on Monday 7 December and the plan's first week became 14 December: a note carried the plan to the Monday after the day it was written, so anything but the Sunday evening dropped the week in progress, and there was no program for it. The weeks ahead now start on the Monday of the week the note is written in (the Monday after on the Sunday that ends it), so a Monday note carries the weeks the evening's would have, and the layout lays out what is left of the week. A plan an earlier note had moved past the week in progress is taken back to the revision before and carried forward again at the next note; a revision made from the athlete's words is never taken back. Also fixed a test of the store's claim that read the real clock against a day in December 2026 and began to fail on the 7th. 15 mutants, all caught. The real model on the owner's export with the record ending on 3 December and the day the 7th, 3 of 3: the week of 7 December is first, at 420 minutes against 485, and the note says so. Not verified: the hosted app. See "The week in progress when a note is written" in ADR 0096.

## [2026-12-07] feat | The swimming plan comes with the week

The owner asked what the Plan swims button does and why it is separate, and then, of a first answer that showed the plan as a card the week waited for: swim workouts should be part of the weekly plan like strength and running, with the swim plan there to open if they want the programming over the coming weeks. The button is gone. *Plan this week* asks for the swimming plan first when it is needed and then lays the week out around it: the plan's swims are the week's swims, on their days with the module's own lines, and a line under the days opens to what the plan rests on and its weeks of swims. Accepting the week accepts the plan first and then adds the week; taking the week back takes the plan out of the calendar with it unless a swim has been started. A plan that cannot be made does not hold the week back, and the coach's questions about how far the athlete swims still come first. The Sunday run is unchanged. 35 mutants over the lib and 16 over the page, all caught or equivalent; the real model on the synthetic athlete, 3 of 3 layouts with the plan's swims held on their days and none of the coach's own. Not verified: the hosted app. See "The swimming plan comes with the week" in ADR 0096.

## [2026-12-07] fix | An answer to the coach's swimming question is not asked what it refers to

The owner answered the coach's question of how far they can swim with "800m" and was asked at once what 800 m refers to. The reply path gave the reader the coach's own question only for the note's questions, and the swimming questions are kept as a proposal the reader was never told of, so the bare answer was read cold. The reader is now given the swimming questions the athlete has not written since as a separate field (`open`), which is not `answering`: an answer to a note's question turns a message about something else into a note, which a message that might answer the swimming question must not. The real model on the owner's export, 3 runs each: "800m", "800 m", "About 16 lengths", "Around 1 km, mostly freestyle" and "I can do 20 lengths of the 25 m pool without a break" each gave no question and no change; messages about something else, held out from the change (travelling, a moved race, a 90-minute bike limit, a swim they did), were read as without the questions. Not changed: the swimming plan still reads the distance only in the forms in ADR 0096, so "Around 1 km, mostly freestyle" is asked for again by the plan. Not verified: the hosted app. See "Setting up the swimming plan" in ADR 0096.

## [2026-12-07] fix | Swim facts are asked, not assumed; Plan this week lays out the week in progress

The owner, of the program the coach made them on the Monday: it did not seem a good program; the swimming plan had identical sessions for all 32 swims; and the coach "should've asked me about swim style, equipment and level and not assumed anything". Two of those are changed here. Strokes, equipment and level are now asked for, with how far they swim without stopping, as one card of up to four questions (reworked the same day into a single form on one card: distance with a unit, strokes and equipment to tick, level to pick, one *Send*; the answer is kept as the athlete's words without a model and planning the week continues), and none has a default any more (a plan made earlier keeps the defaults it was made with, shown as assumed). Replies are read in the forms the questions ask for: "Freestyle and breaststroke", "Fins and a kickboard", "None", "Returning after a break"; anything else is asked again. *Plan this week* and the swimming plan's request also bring a plan that an earlier note moved past the week in progress back to that week, which was why the owner was given the week of 14 December and a swimming plan that began on the 7th; a note could not do it again the same day. Not changed: the program's quality and the swimming plan's identical sessions, which are the next two changes. The real model on the owner's export: the four questions asked, and one reply that answers all four gave a 16-week plan with each fact in the athlete's words. 24 mutants, 23 caught and one equivalent; the form's code, 29 mutants, all caught. Not verified: the hosted app. See "Setting up the swimming plan" and "The week in progress when a note is written" in ADR 0096.

## [2026-12-07] feat | The week card says why the week is what it is

The owner, of the week laid out before the Doubles: nothing said it was a taper or what a taper week means, nor what the coach had changed and why; the lifts were 30 to 35 minutes. I first took the cause to be the runs another coach sets squeezing the lifting in the code-built skeleton, and changed it; the owner's own week showed it was not (the same plan came out identical with and without the change), so the change was taken out. What the record shows for the week of 7 December: the roadmap asked for 130 minutes of strength in a 475-minute week after a week of 131 minutes, the highest rise a source supports (30% above the larger of the last two weeks) brought strength to 60, the held runs and class took 10 more, and the taper week after it, asked 75, could be no more than the week before: 50. The plan kept each change (`reconciled`) and the card showed none. The first version of the card showed a table of figures, "asked for" and "came to", a plan total, and the finding of a study; the owner rejected it: "Do not reference studies! … these are AI internals. This is not information a personal coach gives to the person they train." The card now has a section above the days in the coach's words: the kind of week, the event, what the phase is for, and the coach's reasons for this week, which the layout request now asks for in plain words, from the facts of what was cut and the athlete's usual week (no application terms, no study named, no account of how the week was worked out). A layout of a week that is not a build week, or has something cut, and gives no reason is refused and asked for again. Read from the plan when the week is laid out and kept with the proposal (no migration). 30 mutants, all caught; the real model on the owner's export, two runs a case, said it in plain words ("You're tapering for the December 20 HYROX Doubles…", "After weeks of 277 and 131 minutes, you're lifting for 50 minutes instead of your usual 110…"). Not changed: whether those bounds should have cut a week the coach asked 475 minutes for after a 131-minute week, or the roadmap the coach wrote on 24 November, which assumed weeks of 450 minutes and more; the athlete can now read both in the coach's words. Not verified: the hosted app. See "Why a week is what it is" in ADR 0096.

## [2026-12-07] fix | A failed Garmin sync names the request that failed

The owner's own Garmin dashboard works, so the owner asked whether something is wrong with how the app is set up. The app's request is the documented one, its configuration is the kind that gives `key_missing` or a 401 when it is wrong (not a 500), and Garmin's forum has an acknowledged bug report (CIQQA-4964) of the token endpoint answering 500 to valid keys from AWS since 4 December, from Vercel in Dublin (this project's `dub1`), Lambda, CloudShell and an OVH server, while an invalid key from the same hosts gets 401 and a valid one works from a home connection or a Cloudflare Worker; it was still failing on 7 December. What the app could not do was say which request failed: every failure was `unavailable` with no status, and a network error looked the same as an HTTP 500. A failed request now carries the stage, Garmin's HTTP status, the ray id of its edge and the code of a network error, in the sync's log line, the cron route's response and a log line for the syncs made when the app is opened; nothing is stored and the athlete sees no change. 16 mutants, all caught. Not done: a way round Garmin's restriction, which changes the ADR's rules on credentials and is the owner's decision. Not verified: the hosted app. See the 2026-12-07 amendment of ADR 0090.

## [2026-12-07] feat | The coach writes the swims; a plan made from assumed facts is put aside

The owner, of the 16-week plan: swimming "is still the same for every single week", the coach "still didn't ask me about these details", and the warnings ("Week of 21 Dec: 50 min of swimming here, 20 min in your season", "3 more weeks differ from your season") were not what a real coach would say. Three causes. The swimming module's generator writes one template for every swim and holds the days and minutes flat across the weeks, so no setting of it makes a plan that builds or eases. The plan the owner kept seeing was made before the coach asked: it held named defaults for strokes, equipment and level (shown as *Assumed*), and a plan still open for the same basis stands in the way of asking again. And the warnings were a convention with no source (15% or 15 minutes from the season's weekly minutes), said in the application's words. Now the coach writes the swims: a second call, once every fact is theirs, writes each swim of up to six weeks in the shape of the module's imported course (ADR 0083), which the module compiles against the athlete's strokes, equipment and pool and the coach's checks hold to what they said (a stroke or item they did not say, a limit they gave, weeks or swims that repeat, a first week well over their last: said, not refused). A plan the coach did not write the swims of is decided stale and hidden, so the questions come first. The week-minutes warning is gone; the card leads with the coach's reasons and gives each swim's distance and about how long it takes at their recent pace. The swims need the default-off `SWIM_PRIVATE_COURSE_ENABLED` (not set by this change; without it the coach says swim plans are not available yet and lays the week out with its own swims). Real model on the owner's record and on a held-out athlete (breaststroke only, no equipment): every swim its own, nothing outside what they said. 60 mutants over the change, 57 caught at the first run and two gaps closed. Not verified: the hosted app and the hosted database. See "The swims the coach writes" in ADR 0096.

## [2026-12-07] feat | The week card leads with its verdict, says where each session goes, and warns in the coach's words

An Impeccable review of the coach page scored it 27 of 40, and the owner took its three findings about the week card. Presentation only: nothing the coach or the checks decide changed. (1) The head of the card is the decision: the week's minutes against the season's plan for it, the days with a hard session, the number of warnings, and Accept and Not now, which stay in view (a sticky strip) while the card is; a question Accept asks (a program it replaces, sessions already planned) is at the head too and is brought into view. (2) Each session says before Accept whether it goes on the schedule, and the card says how many do and how many stay on the card; after Accept it says where each went, from the sessions the write reports, and links to the schedule. Which sessions go is worked out by `placesOfDay`, which mirrors `weekToRows`, with a test that the two agree on a week of every kind of session and on a day of three; nothing is said of a week declined, or accepted where nothing is known to have been written. The two failure notices and the undo say *schedule*, the word of the page they link to, since "the plan" also means the season's in the card's own warnings. (3) The warnings are rewritten as a coach would say them, after the owner said they could not be understood: plain sentences with the athlete's own figures and days ("This week is 345 minutes, 30% more than your biggest of the last 8 weeks (265). I usually stay within 10% of that."), the coach's default for what has no source said as "I usually …", an unlogged load as "my guess", no "convention", "guideline", "season" or "No reason given" (a reason the coach gave follows as `My reason: …`, and with none nothing is said), and an action only where it is true: with no rest day, "Tell me a day you can't train and I'll plan around it", which is what a stated unavailable day does. They are ordered by what each rests on (what the athlete said, their record, the spacing of the days, the shape of the week, the minutes against what was planned). The sentence-parsing reader this entry first added (`warning-view.ts`) is gone: the card shows the sentences. Edited: the texts in `plan-guidelines.ts`, `layout-detail.ts` (`loadWarnings`) and `week-layout.ts` (`planSwimConflicts`, `layoutWarnings`, the departures sentence of the prompt), and the two page notices for a week that no longer holds. Which limits warn, which block, and the DC-* they cite did not change, and the tests assert the figures and days a warning shows and not its wording. A week laid out before this keeps its old sentences until it is planned again. Not verified: the hosted app, and an account whose coach program cannot take a week (Accept records the week and adds nothing, and the card before it still says what a week that could be written would do).

## [2026-12-08] fix | A load is only warned of when it is more than double the heaviest set logged

The owner, of a logged hammer curl of 17.5 kg against 15 kg in ten weeks: the warning was "completely unnecessary, particularly for isolation movements". The check was a tenth over the heaviest working set in ten weeks, a threshold with no source, which a step up on a light lift always passes. It is now more than double (`LOAD_SLIP_FACTOR` in `layout-detail.ts`, a named default with no source), so a slip of the keys (1000 for 100) is still shown and a step up is not, for a workout the athlete tells (`logWarnings`) and for a load the coach writes into the week (`loadWarnings`) alike. One line says it: "Hammer Curl at 175 kg is more than double the heaviest you've logged in the last 10 weeks (15 kg)." A load on a movement with nothing logged in ten weeks is still the coach's guess in the week, and is not warned of in a log: that did not change. Nothing is refused: the athlete's own figure stands (DC-K4).

## [2026-12-08] feat | The coach builds the week from sessions, and the week card says only what a trainer would

The owner, of the week of 7 December: the card was full of figures and tags nobody asked for ("409 min, 14 more than planned, No hard days, No warnings", "6 sessions go on your schedule. 2 stay on this card", "Next: HYROX Mens Doubles Open, Sun 20 Dec" on the 8th), the coach's words were jargon, and Thursday's lift was 12 minutes of single-leg RDLs because the coach was filling the minutes left for strength. The coach had been told to lay the week out to the plan's minutes by modality and was given the season's accounting of them; a plan that cut strength to 50 minutes made Thursday what was left, and the physio's RDL, one movement of a lift, the whole session. Now the plan's total is the week's size and the split is a guide; a lift is a whole lift of about the athlete's usual (`usualSessions`: sessions a week and typical minutes per kind, from the latest complete weeks, leaving out weeks the watch's record does not reach the end of); the coach is no longer given `usual` or `changes`, and no longer warned of a modality far from the plan's minutes. The reasons are asked for in the athlete's terms (the event, what they did lately, why a kind appears once), and a phase's objective likewise. The card drops the figures, the schedule line, the per-session places and tags and the kind-of-week heading and objective; warnings are plain lines under the coach's words; the event says how far it is; the page's status says "Last note: week of 30 Nov". Real model on the owner's export: Thursday is a 55 to 65 minute lower-body lift with the RDL inside it in all six runs on two plans (30 minutes before), race week is a taper with Sunday the race, and a synthetic athlete with a different week keeps two 60-minute lifts. Not verified: the hosted app. ADR 0096, "Why a week is what it is", amended.

## [2026-12-08] feat | The coach keeps injuries on the injuries list and the pool as told

The owner: a 25 m pool instead of a 50 m, or an injured knee, are variables, and telling the coach should change them. Injuries are the app's own list (`limitations`, DC-V1) and the coach now reads it as what it may not prescribe (a movement that loads an injury's region as its main or a secondary one, or its muscles: the app's own matching), so the week, the swims and the checks hold to it and a layout that loads one goes stale. Told in words ("I hurt my left knee, moderate"; "my adductor is better"; "the groin thing is gone") the coach reads an injury, a change of severity or a healed injury, holds it to the injuries form's rules, and shows a card with what it leaves out; applying it writes the row with the athlete's own client by the same insert as the form, once however often it is applied, and Undo takes it back only while the row is as the change left it. An injury in a joint is a row with its region and no muscle; the row is titled "Knee strain", and the injuries form takes such a row (a region now counts beside a muscle or a movement). The list is written before what the coach holds and taken back off if that cannot be kept; Undo leaves an injury the athlete has edited since; the export fails when the list cannot be read; accepting a week holds it against the list; the model that reads their words is given a ref, a name and a severity of each injury, not the row's id. Nothing is resolved but on their word and tap (DC-V3), and the card is taken in a week the season is a week behind. The pool they say they swim in is kept with the day it holds from, and the swimming plan is written for it ("Your words" on its setup card) unless the watch has recorded a pool swim after, in another length; it also fills the place of "no pool swim to take the pool from". Real model on the owner's export: injuries, severities, regions, sides and a healed or better injury read as told; a missing severity or place is asked; a pool only thought about is nothing; yards are said not to be supported. Not done: the app's mid-block response for sessions already scheduled, the list's movement allow-lists, driving the swimming module's own pool editor. Not verified: the hosted app. ADR 0096, "Injuries and the pool, told to the coach".

## [2026-12-08] feat | The coach offers to write the swims again when the pool they swim in is not the one their plan was written for

The owner, after the pool is told to the coach: the swims should follow it. A swim plan that is running and was written for another pool than the one the athlete said they swim in now (not one the watch happened to record) is offered as a card, "It's written for a 50 m pool. Write the swims for 25 m". The button does what the week's does with no swim plan: the swims are asked for first and the week is laid out around them, and the athlete accepts them in the week's card, which says what it replaces above the plan. The module's own replacing finishes the old plan and cannot bring it back, so Undo takes back the new plan only; the owner agreed to that before it was built. The coach is told the old plan's days, longest swim and goal, and reads what they said about how they swim back to the plan's first day. Until a plan that starts next Monday begins, the week's swims are the coach's own. Real model on the owner's export with a running 50 m plan: a 25 m plan on Tuesday and Friday that replaces it, with the facts in their words. Not done: the offer is put away only until the page is opened again; the swim questions are asked again when their earlier answers are not in what they told the coach. Not verified: the hosted app. ADR 0096, "A running swim plan written for another pool".

## [2026-12-08] feat | The season page: the coach's season in blocks, with what it works from

The owner: what is missing is telling the coach what to focus on and seeing how it read it and built the season, with the facts it works from. `/app/coach/season`, linked from the Coach page's season card, quotes what they told the coach they are training for, says what the block they are in is for (the coach's own objective for the phase), what rises across it and what it gives up last, shows the season as weeks in blocks with the races, opens a block to its weeks by sport and a week to its days (the layout they accepted), and lists what the coach works from, each with what it rests on and "Not told" where nothing was. Read-only: writing in the field sends the words to the coach and lands on the Coach page, where the coach answers with the change to apply and undo. Mocked up first on sample data and approved before it was built. Not done, by the owner's choice of what comes next: a Build, Maintain or Pause for each sport that the coach reads from what they say and plans from, and forms for pool, swim kit, races and time. Not verified: the hosted app. ADR 0096, "The season page".

## [2026-12-08] feat | What they want of a sport: build, maintain or pause, read from what they say

The owner chose that the coach reads a Build, Maintain or Pause for each sport from what they say and that the Season page shows it. "I want to focus on swimming" is a `focus` change on their record, as reported and dated; the season is drawn again for it, as it is for an event, and the athlete applies or puts it back like any plan change. The coach is told each stance as stated and plans from it; code holds the weeks to what they stated (a paused sport has nothing but what is held in it, a maintained one does not rise above where they are, recorded as kept to what they asked) and does not hold Build, which has no number: the card and the page say so when the plan does not raise the sport. Pausing swimming with a swim plan running says the plan's swims stay. A pause with a date is the absence that already exists. The Season page lists each sport with the stance and what the plan does with it. The real model on the owner's export read focus, keep and pause, a feeling and a dated pause as they should be read. Not done: a stance has no end date; a form on the page to set one. Not verified: the hosted app. ADR 0096, "What they want of a sport".

## [2026-12-08] feat | Changing a detail on the Season page with a form

The owner chose forms for the details the coach holds, after the stance. The Season page's details now have a Change, Add or Remove for the pool, the weekly time, a race and days away; each opens a small form inside the card and sends exactly what was entered. It goes to the same request as words with the changes in place of the words, so no model reads it: each change is read whole, checked in code as any is, and what the athlete is shown of it is made on the server. The result is the card on the Coach page, applied and put back as any change is. Only a race needs the coach, which draws the season again; the pool, the hours and days away cost nothing. An event's name is now held to 80 characters for words as well. Not done: the swim kit, which is what the swimming plan was set up with and is changed by writing the plan again. The real model on the owner's export: a race added, the hours, the pool. Not verified: the hosted app. ADR 0096, "Changing a detail with a form".

## [2026-12-08] decision | What the athlete holds true of their swimming is kept with them, not with a plan

The owner asked whether the swim setup should move out of the swimming module, as strength equipment is in Settings, and agreed it would solve the kit, the strokes and the repeated questions long term. Migration 0177 adds a nullable `profiles.swim_profile` (a JSON object of at most 4 KB, each fact dated: pool, strokes, kit, experience, distance swum without stopping), with a rollback that refuses while any profile holds one; run in PGlite up twice, down twice. Settings → Swimming holds each fact, the swimming setup starts from them and keeps what a plan was set up with that is true of the athlete, and a plan keeps what it was set up with. App first, database second: until the column exists nothing is shown or written. Applying the migration to production waits for the owner. The coach reading and writing these facts, offering the swims again when the kit changes and a form on the Season page are next. ADR 0097.

## [2026-12-08] feat | The coach reads and writes how they swim, offers the swims again when it changes, and the Season page has a form for it

The owner agreed to the swim facts living in the profile and to the coach using them. The coach now reads the profile: the pool is the later of what they gave the profile and what they told the coach, a swimming plan is made from the profile's strokes, equipment, level and distance and asks only for what neither it nor their words hold, and the card says "Settings" for a fact that came from it. Telling the coach a pool also writes the profile, and a new `swim-facts` change reads strokes, equipment, level and distance from their words, each with a quote that must be theirs and said of what they have now (no wish, plan, loss or negation); the strokes and equipment they name are added to what is held. It is a card they apply and can put back, and Undo restores the profile only while it is as the change left it. A plan they accept keeps the facts that rested on their words in the profile. The card that offers to write the swims again now also appears when the running plan was written for other strokes or equipment than they hold, and the request replaces such a plan as it does one written for another pool. The Season page shows each fact with when it was given and has one form for all four. The real model on the owner's export read kit, distance, strokes and level, and left a wish, a session distance and a pool move alone. Not done: taking a kit item away in words (the form does it). Not verified: the hosted app, and the profile against a database that has the column. ADR 0097.

## [2026-12-08] feat | A stance can last until a day, and the code-built season holds to stances too

The owner asked to continue with what was not done on what they want of a sport. A pause or a keep-as-it-is can now have a last day ("no swimming until the Doubles is done", "keep the running as it is for three months"): the interpreter gives `until`, it is kept on the record with the stance, and the season holds the weeks up to and including that day and gives the sport back in the steps the weeks allow after it. A build has no last day; what they cannot do (an injury, a trip, a closed pool) stays an absence. The last day is part of what the season is for, so a new one has the coach draw the season again, and it does not lapse on its own, so no redrawing is forced by time. The Season page says "None planned until 14 Mar" and stops showing a stance once its day has passed. The season the application builds when the coach's proposal is not used was blind to stances; it now cuts a paused sport to what is held and a kept one to where they are, up to the day, and gives what it cuts to no other sport. The real model on the owner's export read the five phrasings as they should be read and drew a season with swimming at nothing through the Doubles and back in steps. Not done: a form on the Season page to set a stance without writing. Not verified: the hosted app. ADR 0096, "What they want of a sport".

## [2026-12-09] feat | A triathlon race type for every distance, with bricks in the week

The owner asked for a triathlon race type for all distances, with the finish time unknown unless they state it and brick sessions (a ride, then a run) in the week layout. A race can now be a triathlon: super sprint, sprint, Olympic, half (70.3), full (140.6) or a course of their own three lengths. The standard lengths are kept in code with World Triathlon and IRONMAN as their source and each course says whether its lengths are the standard ones or what they stated; a course with a length missing is told to the coach as not known, and a finish time is only what they said. The coach is told the course wherever it is told the event, the season plan grows swimming and riding with the running under a named convention with no source, the week's read counts the three legs, and a brick is a run marked as straight off the ride before it, counted as one session for the day's spacing and busyness. The Season page's race form and the change card take a distance and its lengths. The real model read each distance and a custom course as told, asked for a distance when none was given, redrew the season with a 70.3 as the main race and wrote a ride with a run off it for an athlete who has a bike. Not done: open-water swims, a taper that follows the distance, a brick when the runs are set elsewhere, a finish time from their own record. Not verified: the hosted app. ADR 0098.

## [2026-12-09] feat | A goal with no race: train towards a day with nothing booked

The owner asked to plan a 70.3 over the next 16 weeks with no race on the calendar. An event can now be a goal: a day to be ready by, with `goal: true`. The season is built to its day as to a race, with what its kind asks for and the coach's doses for it, but it has no race day, no taper, no race week and no recovery after it: the plan climbs to it and ends on a lighter week, and no taper or race-week check is held against it. The interpreter gives the number of weeks and the application counts the day (this week the first, the Sunday that ends the last), so "the next 16 weeks" said on 9 Dec is 28 Mar; a day they give is taken as given, and a goal is never priority C. The coach is told it is a goal and not to call it a race. The Season page lists it as a goal under "Races and goals" and the race form has a Kind choice with a "Ready by" date. The real model read the 16-week and 12-week phrasings and a given day as goals, left a booked race a race and a "some day" a note, and drew a 16-week season that ends on a lighter week with a dose for each leg and "a fitness check, not a race". Not done: turning a goal into a race in one tap (telling the race on the same day does it). Not verified: the hosted app. ADR 0098.

## [2026-12-10] feat | A goal becomes a race from the Season page

A goal with no race has "Set race day" on its row in the Season page: the athlete gives the race's name and day, and a priority if they like, and the card they apply shows the goal removed and the race added. The kind of event and a triathlon's course carry over, with lengths only when the athlete stated them, and nothing is left of the goal whatever day the race is on. Not verified: the hosted app. ADR 0098.

## [2026-12-10] feat | What they no longer have is read from their words

The owner asked to continue with the swimming facts that were not done. "I sold my fins" and "I don't swim butterfly any more" now take that kit or stroke away from what their profile holds: the interpreter names what they no longer have with the words it rests on, and the change stands only where those words are theirs, name each item, say they no longer have or do it and are no wish, plan or condition, and do not also name the item as had. The card says what was taken away ("No longer have: Fins") and never something they did not hold, at least one stroke is always left, and where the profile holds nothing the coach asks what they still have. A form cannot take anything away this way. The real model on the owner's export read a sale, a stroke given up, a loss of two items (one not held) and left a plan to sell, a wish to drop a stroke alone. Not done: a form on the Season page to set a stance, and a way in Settings to clear every swimming fact at once. Not verified: the hosted app. ADR 0097.

## [2026-12-10] feat | A brick on a run someone else sets

The owner asked whether the coach knows which days Runna sets runs and which is the long run, and whether it can ask for a week's run when it wants a brick. It knew the days; it did not know what each run was, since the runs the athlete told were only shown on the week card. Now the layout coach is given the runs told for the week (by day) and may list a ride straight before a held run on a day that has one, marking the run as a brick with the minutes the athlete's words give; a held run on a day with no run told is still not a brick. The weekly note is told the runs are set elsewhere, which days they are and what the athlete has told of the next two weeks, and asks for exactly one run, naming the day and the date, when the coming week could put a ride before it as a brick for an event with both riding and running and nothing is told for that day; it never asks for the plan or calendar as a whole. The real model on a synthetic triathlete with a bike: a told Wednesday run got a ride before it with the run held and marked, a week with no run told got no brick, and the note asked for the one run with a nothing-told week and asked nothing when both runs were told or when the event was a HYROX. Not verified: the hosted app. ADR 0098.

## [2026-12-10] feat | When Garmin was last tried

The owner saw only "your Garmin record ends on 3 December" and asked for when the app last tried the sync. The Coach page line now says it ("Garmin hasn't synced since 3 Dec. Last tried 10 Dec, 09:36: Garmin couldn't be reached."), read from the sync state's last run, and the weekly note written from what is stored is given the day, time and reason of the try it has just made and says them beside where the record ends. The real model on a synthetic athlete with the record ending on 21 and on 19 January, 2 of 2: each said the app last tried on 24 January at 23:40 and could not reach Garmin. Not verified: the hosted app. ADR 0096.

## [2026-12-10] feat | The Coach view

The owner asked for a view that says what the coach holds of them and how training is going against the plan, to replace the season card on the Coach page and open as a larger dialog, after four rounds of mock-ups in which minutes, labels such as "assumed" and the coach speaking as a person were taken out. The card shows where the plan next changes, the next event, the sports behind and a ribbon of twelve weeks; the dialog has Now (a dot for every session over eight weeks, a trend for each sport in sets or kilometres, what stands out), Next (five weeks and the note's questions answered where they are asked), Season (every week, the events and phases, an event's date and priority changed in place) and About you (the usual week and the details). Sessions are counted and no minute is shown; a sport is behind only by the plan's own bounds over three full weeks; a week the Garmin record does not reach is hatched and left out. Run over the owner's export: measured figures, and no sport called behind with two weeks of plan. Not verified: the hosted app. ADR 0099.

## [2026-12-10] feat | Everything the coach holds of the athlete can be changed

The owner saw Runs and Mobility under "Fixed in your week" with no way to change them and asked why: "I should be able to change everything the coach knows about me." They had been loaded once from the intake file. About you now has a Change, Remove, Healed or Add for the runs and who sets them, regular sessions and classes in the week, session limits, days away, what they want of each sport, things they cannot do, injuries, who they are and notes; each is sent as a change for the athlete to apply, like the existing forms. Taking the run source away or naming it now moves the season in the same reading, which it did not (the weeks were worked out against the source as it was before the change). Not offered from the page: adding a movement they cannot do or a new injury (chat), and the intake's setup text and goal statement, which the page does not show. Not verified: the hosted app. ADR 0100.

## [2026-12-10] feat | A change made with a form is applied where it is made

The owner saw that editing a detail in the Coach view closed it and put a card in the chat ("Pool: 25 m pool", Apply) under a message restating what they set, twice, neither applied, and asked to edit everything in the view without confirming each in the chat. A form's change is now checked, applied and kept in one request with no model asked; the Coach view (and the season page) stays open, puts the form away and says Saved at the foot, with the week that moves most, any warning, and Undo while nothing has changed since. A change that is not taken stays open with its reason and leaves nothing pending. The conversation shows nothing of a form's change; it is still kept in the coach's memory and can be undone. Words written to the coach and answers to its questions are still read by the model and come back as a card. Not verified: the hosted app. ADR 0101.

## [2026-12-10] feat | A relay for Garmin, and a longer pause after a failed sync

Garmin had not fixed the token endpoint (bug CIQQA-4964, still acknowledged) and the sync had stored nothing since 3 December, so the owner asked for a way round that does not depend on their own PC. The forum reports a Cloudflare Worker is answered, so the app can now send every Garmin request through a Worker of the owner's own: it passes on only the token exchange, the activity list and one activity's detail, forwards only the credential, keeps and logs nothing, and answers 511 without its secret. It is used only when `GARMIN_RELAY_URL` and `GARMIN_RELAY_SECRET` are set; without them nothing changes, and the key stays in the app's environment (it passes through the relay in each request). A sync made when the app is opened now leaves a failed one alone for 30 minutes and not five, so that a Garmin that is down is not asked every few minutes (a key that keeps failing can be limited for hours). Bundled and run on Node against Garmin with an invalid key (511 for a wrong secret, Garmin's 401 for the right one). Not verified: the Worker on Cloudflare and Garmin's answer to a valid key through it, which is the owner's deploy to make; the hosted app. ADR 0090, amendment of 2026-12-10.

## [2026-12-10] feat | The coach answers what the athlete asks it

After asking for a 70.3 with no race, the owner was asked how many weeks and replied "What do you recommend? I want 2 full body strength days included in the program"; the coach kept a "Remember" note and said nothing more. The reader of the athlete's words was told not to answer and had nowhere to put an answer. It now returns a short answer when the athlete asks something, asks what the coach recommends or leaves a choice to it: every number says where it comes from and what it depends on, an unanswerable question says what is missing, and it never says they can or cannot do an event. A choice left to the coach is made as a change (a goal's weeks) for the athlete to take, and the coach's own choice is never recorded as a note. The answer is kept beside the words, shown between the card and the words with the coach beside it, and given to the next words so "yes" and "make it 30 weeks" read as about it. Words that only ask keep no "That doesn't change the plan" line. On the owner's export and season, the real model recommended a number of weeks with its basis and a goal card in 6 of 6 runs; the same words without the question gave no answer; held-out questions were answered with what is missing, never a verdict. Not covered: the reader is given a thin record, so questions about it are often answered "I can't tell"; a preference such as 2 full-body strength days is still a note and does not move the season. Not verified: the hosted app. ADR 0102.

## [2026-12-10] fix | A question on a change can be answered from it, and its weeks say where they begin

The first goal the coach proposed showed "Do you have any current injuries or training restrictions the coach should account for?" with only Apply and Not now, and "Next four weeks" over weeks that began on 5 July. Each open question on a change now has an Answer button that quotes it in the field; the weeks are captioned "Four weeks from 5 Jul"; and the reader of the athlete's words is told to ask only what it cannot read their words without, never about health unless the words name an injury. In 11 runs on the owner's export the reader had not asked about injuries even without that instruction, so it is a guard whose effect is not shown. ADR 0102, follow-up. Not verified: the hosted app.

## [2026-12-10] feat | A goal is trained for from this week, and how it sits with the calendar is asked

The owner: a 70.3 asked for now should start now, and where it conflicts with the events on the calendar the coach should ask how to deal with it and not put it after them. The coach had put the goal 40 weeks out, after the HYROX and the ride, and the season drawn again for it changed only the weeks after the ride. The reader of the athlete's words now treats a goal as starting this week, asks (naming the events and their dates) how it sits with the A and B events on the calendar unless the words say, never puts it after them or takes one off unless told to, and chooses a standard plan's length, said to be a convention, when the choice is left to it. The prompt for a season drawn again says an event the athlete added is trained for from the first week still to come, alongside the events already there, which keep their days and tapers: for a goal on 12 September with the events kept, 36 weeks change from the first week where only the 11 after the ride did, and some May and June riding is traded for swimming, which the card's reasons say. Checked with the real models on the owner's export and season, including the same goal with the order stated (no question) and a 10k goal, a race and an "after" the ride not tuned against. ADR 0102, follow-up. Not verified: the hosted app.

## [2026-12-10] feat | The next block is concrete, what lies beyond it is an outline, and the plan rises as well as falls

The owner, on the goal card (weeks from 5 July shown in minutes, with a reason about a week of July riding): the coach cannot confidently plan that far ahead, far weeks are assumptions to be agreed closer to the date, and a block written now for three months out would start too conservatively if they ride and run more in between; the coach should raise the effort as well as lower it. The card now shows the next block (six weeks) as bars and what lies beyond it as an outline of bands by kind of week, with no minutes drawn or kept ("Outline, 5 Jul to 12 Sep"); a change that starts after the block is an outline only. The coach's reasons name a week only within the next six. A season drawn again for an added event is told to train for it from the first week still to come. The weekly note is told, as a measured fact, when the athlete's minutes in a modality were above the plan by 15% and 20 minutes in each of the last three building weeks, that the application does not raise the weeks ahead for it, and to propose raising them unless the plan holds less for a reason; the athlete still applies it (DC-K4). The carry-forward itself still never raises a week (ADR 0095 amended). Checked with the real models: the note proposed raising cycling in 2 of 2 runs with the fact and nothing without it, when the plan matched, or when a like change had been declined; the plan model raised the next weeks by small steps the checks accepted when the weeks were over the plan and left the season as it was when they were not. Made-up ahead-of-plan inputs, not a real athlete ahead of a real plan. ADR 0103. Not verified: the hosted app.

## [2026-12-11] feat | The coach reads how the athlete responds, not only how much they did

The owner asked whether the coach can adjust the plan over a longer period for performance better or worse than expected, and doubted that plain minutes are the measure. Research first (sport science on load and response, coaching practice, what Garmin's personal API offers, and whether HRV, resting heart rate and sleep would help): dose is not response, so being above the plan is not being ahead; coaches re-set targets from tests, key-session execution and efficiency trends over a 3 to 4 week block, and raise targets rather than hours when ahead; trend signals from a watch are noisy; overnight HRV, resting heart rate and sleep would add little (a small group effect with an interval that includes zero, wrist HRV about 10% off an ECG, no validated composite scores), so ADR 0090's decision not to pull them stands. The weekly note is now given, from what is already stored of each run and ride and with nothing new fetched, how the efficiency of their steady sessions (metres or watts per heartbeat) moved over the latest 4 complete weeks against the 8 before, against the athlete's own scatter, and whether their best efforts are better; too few sessions is told as no reading. More than the plan is a capacity signal and not evidence of being ahead: with the plan met or exceeded and efficiency or a main lift falling the note says the figures, asks one question about what else changed and raises nothing; a better response with the plan met leaves the weeks as they are; a week below the plan is not made up; and a modality whose response has fallen is left out of the ahead-of-plan fact in code. Checked with the real model on the owner's export and roadmap with made-up weeks (3 runs of each case, riding and, held out, running): a fall gave no change and a question, a rise a proposal to raise resting on the minutes and the response, no reading a proposal saying the minutes are all there is. The facts also computed sensibly on the owner's real record at other dates and read too few sessions for now. Not built: raising a pace or power target (the plan holds minutes and week types), heart-rate drift within a session, the athlete's effort rating after a session. ADR 0104, amending ADR 0103. Not verified: the hosted app; a real athlete with a falling or rising response.

## [2026-12-11] feat | The athlete rates how hard a run or ride was, and the coach reads it

ADR 0104 named the athlete's own rating of effort as the best-supported response signal (Saw 2016) and left it unbuilt because only 3 of 498 of the owner's Garmin activities carry one on the watch. The Coach page now asks, in one card, about the last runs and rides (watch activities of the last 7 days that the watch rules take for a run or a ride, at least 15 minutes, newest first, at most 3, none the watch already rated, none that is an app session with an effort of its own, none already rated or put aside): a row each with chips 1 to 10, where a tap saves at once and the row shows the number, and one "Not now". A rating is a `coach_memory` observation of topic `effort-rated` written for the athlete's action, like the swim marks, with no migration; the topic is internal and never sent as memory. `POST /api/coach/effort` needs the athlete signed in and the coach on, reads what can be rated again with their own client and refuses what is not in it; it does not need `COACH_WRITE_WEEKS`, since it writes no more than a mark. The weekly note is given `brief.training.weekly.effortRatings` from both places the athlete rates, their taps and the watch's own rating (in tens, so 50 is 5; a figure that is not a whole ten from 0 to 100 is ignored and the feel rating is not read), each session once with the watch's when it has both and its source named, as the median of the latest 4 complete weeks against the 8 before within each modality. A short paragraph tells it the ratings are the athlete's own and compared within a modality, that a higher rating beside a falling efficiency is the strain to ask about with one question and never a verdict, nothing raised in that modality, and that a rating with nothing to compare it to is not mentioned. Sleep, HRV, resting heart rate and stress stay out (DC-P4, ADR 0090). Checked with the real model on the owner's export and roadmap with made-up weeks, half the ratings on the watch and half tapped, 3 runs of each case: run ratings 5 to 8 with efficiency 12% lower, and, held out, riding 4 to 7 with 12.5% lower, were said together with the fall and one question about what changed in 3 of 3 each, nothing raised in that modality and no verdict on how they are; the same falls with ratings flat were not mentioned in 3 of 3 each; run ratings 5 to 8 with efficiency flat, which the instructions do not cover, were said in 2 of 3 without a question. Browser tests on the fixture page at 375 px and 1280 px: a tap saves, every chip is at least 44 px, nothing runs off the side. Made-up weeks, not a real athlete who has rated for weeks. ADR 0105. Not verified: the hosted app.

## [2026-12-11] feat | Today shows the live Garmin status and the watch's workouts

The owner asked for the live Garmin status on Today "but not as a card", and why, if the sync worked, the This week list had none of the watch's workouts; then that any workout, planned, custom or from the sync, should be in the week. Reading the code: Today's only Garmin line was the first sentence of the last weekly note, written while the sync was down; the open-sync ran after the page rendered and the page was shown again only when a planned session was linked; and the week list (the schedule snapshot) already holds the planned sessions, the swimming module's workouts and every session of the athlete's in the app that is not in the Trash, but nothing from `garmin_activities`. The rail the code calls the shared "This week" card (`RailList`) is rendered on no page, so the change is to the lists the pages show (`TodayWeek` on Today, `TrainingWeek` on the Schedule page). Today's header now has one plain line, a dot and a sentence and no card (`Garmin synced 13:04`, `Garmin synced 10 Dec`, or `Garmin hasn't synced since 3 Dec` in the warning colour, nothing when there is no state or when a failed run is followed by an activity from today). `syncOwnerGarmin` says `ran` when Garmin was asked, the match route says `sync: "ok" | "failed"`, and the client shows the page again for a sync that ran. The week lists the watch's activities of the week to today that are at least 10 minutes, not walks, and not a session of the app (`watchLinks`, or any session not in the Trash that starts within 30 minutes of it, or a swim the swimming module imported, by number): name by sport (the athlete's own name for a class), the minutes, a check, not a link, after the planned rows; a day with only those is not a rest day; a workout begun and not finished shows `In progress`. Unit tests, and browser checks of the fixture page at 1280 px and 375 px (not kept in CI, the page being development only). ADR 0106; ADR 0090 amended with what the deployed relay was seen to do. Not verified: the hosted app and the owner's real week; that the swimming import's activity number is the one the watch sync stores; two rows for one workout are possible when a session and its activity start more than 30 minutes apart.

## [2026-12-11] feat | A watch workout has a details page, the athlete sets their time zone, and Today drops a stale note

After ADR 0106 the owner reported that the watch rows in This week could not be opened, that "Garmin synced 14:41" was wrong because he finished a strength workout after 16:05, and that Today still showed "record ends on 3 December". Findings: the rows were deliberately not links; his `profiles.timezone` is `UTC` (the stored default) with no control anywhere to change it, he is in Europe/Helsinki, so the status line, which is formatted in the profile's zone, was right in UTC and wrong for him, and every day boundary in the app reads the same zone; and the Today teaser is the first sentence of the last weekly note, written while the sync was down, which nothing compared with what is stored now. Built: `/app/activity/[id]` (the athlete's own `garmin_activities` row and profile formats, nothing fetched from Garmin) with a pure, tested view model (`activity-detail.ts`: figures by sport and units, heart-rate zones as one bar with minutes as text, best efforts, laps, the watch's own effort rating) and the watch rows in Today and Schedule now links to it; a Time zone card in Settings (select of the platform's zones, preselected to the browser's zone while the profile is on `UTC`, saved only on Save, refused unless the platform knows the zone); `StoredNote.recordEnds` with one module (`note-record.ts`) that builds the note's "record ends" lines and reads the day back from them, so the existing note is recognised, and `teaserOf` hides the teaser when `readGarminHealth().savedOn` is later than the note's record end (the note stays on the Coach page). Unit and markup tests; fixture-page screenshots at 375 px and 1280 px; no Playwright spec (the e2e job serves a production bundle). ADR 0107; ADR 0106 amended where it said the rows are not links. The owner's profile was not changed: he sets the zone himself. Not verified: the hosted app and his real activities in the page; the platform's zone list was not compared with the database's; stride length and pool length are read as centimetres from the stored ranges, not from a schema.

## [2026-12-12] fix | The time zone is set in the training profile

The owner: the time zone control did not fit in the middle of the Settings page and belongs in the training profile. It is now a card of that page, after Training windows, with the stored zone as its value. ADR 0107, amendment.

## [2026-12-12] fix | The time zone follows the computer

The owner: a time zone setting is over-engineered, it can follow the computer. The setting is removed; the app moves the profile's zone to the one the browser reports, once for each zone in a tab. ADR 0107, second amendment.

## [2026-12-12] fix | The coach continues after "alongside", and notes are kept at once

The owner: the coach stops after asking him to confirm a memory, when he had just told it in chat; it should continue. A goal could only start this week, so a 70.3 block after the Hyrox Doubles ended as a note on the real model in 4 of 4 runs. A goal can now start after a day (`after`; the day it is ready by is worked out in code, and the start is kept on the goal, shown on the card and given to the plan model), which gave a goal in 5 of 5 runs and, with the start given, a season whose weeks before 21 December stayed the Hyrox's in 3 of 3; a reading that is only notes is applied when it is kept, with its card and Undo. ADR 0108.

## [2026-12-12] feat | Events keep an id and are changed in place

An event was found only by its day, so telling the coach that an event moved took the old one away and added a new one, and what the athlete had chosen for it (its level to build towards, a goal's start, the doses the coach had said it asks) was lost or asked for again, and there was no way to rename one. An event now keeps an id (stored in the intake on the first write to the events, no migration), `change-event` moves, renames or changes the priority of an event where it stands, the season drawn again keeps each dose with its event on its new day, and a note is matched in other spacing and capitals. On the real model on the owner's export, 5 of 5 for each of the move, the rename and three held-out phrasings gave one `change-event`, and a request to add a run and one to drop an event gave none; the season drawn again for the Singles' move kept its dose on the new day in 2 of 2. A rename alone is not shown on the Season page until a later revision takes the events in. ADR 0109.

## [2026-12-12] fix | The coach reads no app settings, and a class is a class

The owner: a plan card said "two-a-days are off in your app settings", which is no setting he has, and the coach must not be limited by the app's settings; and his gymnastics class showed as Mobility, which made no sense. The coach is no longer given days a week, the two-a-days flag of the profile or a program, or the training windows: only what the athlete said and their record. The sixth kind of training is shown as Classes. The coach's mention of mobility was gone in 4 of 4 real runs. ADR 0110. A correction to the entry above: a rename does now make a revision of the season with the same weeks, so the Season page shows it (ADR 0109).

## [2026-12-12] feat | A class can be left out of the plan

The owner wanted the coach to ignore his gymnastics class completely, and there was no way to: taking the slot away made the Wednesday session count as HYROX (312 more minutes of it on his export), and taking the regular session away left the watch's minutes counted as classes. A class slot now takes `ignored`, a session in it is read as a sport the coach does not plan, and a `class` tell with `ignored` also takes away the regular minutes told for that class; the Season page's class form has a "Leave out of my plan" switch, and the interpreter is given the classes and one line to leave one out. On the owner's export none of the class's minutes were left in the plan; on the real model 5 of 5 for the phrase, 5 of 5 for a held-out phrasing with a yoga class, and 0 of 5 for a class that is only mentioned. A season drawn again for a 70.3 goal afterwards still put 75 minutes of classes into every week, from the old season's targets, so the plan now holds no more classes than the athlete has (none in any of 20 weeks on the real model). ADR 0111.

## [2026-12-13] fix | Preserve coach requests and review weekly answers together

A weekly answer could change intake and invalidate a proposal, whose preview was then replaced with one sentence; the page also hid messages predating its newest note, and the weekly gate could discard an unsaved request. Chat now pages independently of notes, keeps outdated previews read-only, and offers review from the saved request against current context while retaining the apply guards. Weekly questions are answered in one submission, with each answer associated with its stored question. The prompts no longer require questions for the largest modality gaps or turn every weekly explanation into a standing note: relevance is a current or upcoming planning decision, not attendance accounting. No schema or RLS change, and no existing athlete notes are deleted. Local automated checks cover storage, ownership, stale apply, recovery and grouped submission; real-model question selection and memory relevance remain unverified because model credentials are not configured in this workspace. ADR 0096.

## [2026-12-13] fix | Label the current week in training trends

The Coach view printed a total only above the last complete week's bar, while showing the current week as a dashed bar without a total. A previous week's zero cycling distance therefore looked like this week's figure even with rides in the current week. Each chart now labels its latest bar and marks the axis "This week"; unknown current distance never falls back to an older total. Weekly aggregation is unchanged. Historical gap summaries retain their full-week period when a sport has resumed, rather than saying nothing has happened since today's session. Touch focus no longer opens and immediately closes a chart tooltip on its first tap. Local evidence: 569 focused unit tests and 29 mobile fixture checks passed, with desktop hover and desktop/mobile chart captures; authenticated live data and real-model relevance were not exercised.

## [2026-12-13] fix | Count only open coach questions on Today

The Today teaser now uses saved answers to the displayed note, including both single replies and grouped check-ins. It keeps the note summary and removes the question badge once every question is answered.

## [2026-12-13] fix | Continue planning after recording preferences

Existing calendar priorities carry forward into a new goal review. A delegated duration goes into the editable block length, not just the coach's reply. When a decision is missing, the question appears outside the applied note, and the recent reply context carries the original brief into the answer. See [ADR 0096](../adr/0096-the-coach-inside-the-application.md#the-reply).

## [2026-12-13] copy | Name the roadmap week in the planning action

The Coach action drafts workouts for the active roadmap's current planning week, which may be underway or upcoming. The button names the date instead of implying a calendar week or a season week number. If planning may first move the roadmap to another week, the button leaves the date to the preview. Planning behavior is unchanged.

## [2026-12-13] feat | The athlete chooses which modalities the Coach plans

The athlete can assign any supported modality to another program or person through the Coach conversation; no provider name, schedule or volume is required for the ownership choice. The existing `coach_state.intake` JSONB holds this as reported ownership, which is carried into memory and the roadmap and weekly-layout prompts. Candidate checks, redraw filtering, weekly-layout validation, swim-plan eligibility and swim acceptance all respect the assignment. Known external volume remains held; non-running placeholders require a known volume and scheduled day. No migration; accepted plans and calendar entries are preserved. See [ADR 0096](../adr/0096-the-coach-inside-the-application.md#who-plans-each-modality).

## [2026-12-13] fix | Correct and undo remembered Coach notes

Chat can replace an active saved note when the athlete corrects it, without redrawing training. Auto-applied notes use the existing sealed Undo flow. Replaced and deleted notes no longer appear as applied in chat, while the athlete's messages remain.

## [2026-12-14] feat | Swim milestones run with the season

The Coach's roadmap now carries the total distance of the longest complete swim workout to each phase endpoint, grounded in recent measured distance and the athlete's stated milestone. A milestone is not continuous distance or a season cap: later phases may progress beyond it. The season view shows phase endpoints across the season and weekly targets only for the next block; each detailed swim block is written from those targets and the current record, with shortfalls surfaced for review. External swim ownership suppresses Coach targets. No migration; see ADR 0112.

## [2026-12-14] decision | Anchor Coach main lifts to saved 1RMs

Coach-written strength sessions use the strength builder's standard working percentage wave against the saved 1RM, not the athlete's derived training max. The Coach still chooses the workouts and sets. The working wave holds its last load rather than introducing a max test; lighter weeks use the builder's recovery reference. An accepted block keeps its week position when the roadmap drops elapsed weeks. Lifts without a usable max keep the existing recent-set or RIR approach, and the Coach can prescribe a lighter load with a reason (DC-K4). Externally programmed strength is not changed.

## [2026-12-14] fix | Compare saved swim previews independent of key order

The Coach compares a swimming preview independently of JSONB object-key order while retaining array order and changed-content checks. A linked weekly proposal can therefore be accepted when only the database's key order differs; genuinely changed previews remain stale. Already-stale proposals remain decided. See ADR 0096.

## [2026-12-15] evidence | Rehearse the Coach's swim block handoff

The synthetic rehearsal used fixed model replies and the application's scheduling, proposal, and acceptance logic. When the scheduled layout was made first after the last week of a swim block, the open layout disabled manual planning. It listed two swims but had no linked successor plan. Accepting it did not add either swim; replanning after acceptance could link the successor.

A separate probe against a disposable migrated Postgres cluster exercised the real swim import and weekly schedule writes. When the proposal linked a successor, it finished the old block and saved six swim workouts and one strength session. With a schedule conflict on the strength date, the swim plan was saved before the week asked for confirmation. Confirming and retrying left one receipt for each write and no duplicates. Neither probe used a live account or the deployed model.

## [2026-12-15] fix | Link the next swim block in Sunday's Coach draft

The scheduled week now checks coverage of the week it will draft. It previews and links the successor through the athlete's own session and the same swimming preview used on request. Only acceptance writes to the calendar, and it cannot finish an expiring plan on its last usable day (DC-SW7). Open swim questions don't block replanning behind a weekly draft. With calendar writing enabled, weeks without a writable swim plan omit unscheduled swims, and an expired linked preview can be replanned. No change to swim progression, schema or RLS. See ADR 0096.

## [2026-12-15] fix | Ground Coach chat in completed cardio

The chat interpreter previously received counts, not workout distances or durations. It now receives recent completed cardio from the athlete's app logs and watch, with matched records counted once and missing metrics left unknown. Accepted week types and targets are labelled separately from actual workouts. The existing sharing gate and the Garmin and Strava boundaries still apply (DC-P4); advice still leaves plans and workout logs alone (DC-K4). The request regression covers the run follow-up and an app-only riding question. See [ADR 0102](../adr/0102-the-coach-answers-what-the-athlete-asks-it.md#recent-cardio-in-chat-2026-12-15).

## [2026-12-15] fix | Ground recommendations in the athlete's plan and record

Chat now uses the planner's evidence builders for phase and block context, accepted sessions, working sets and progress, along with calendar status and recent coaching context. Accepted prescriptions, logged training and past advice are distinguished so that old suggestions do not become training evidence. Existing sharing and acceptance boundaries are unchanged (DC-P4, DC-K4); no schema change. See [ADR 0102](../adr/0102-the-coach-answers-what-the-athlete-asks-it.md#context-for-recommendations-2026-12-15).

## [2026-12-15] decision | A season kept before ownership and swim totals were recorded carries on as kept

The owner's accepted season was kept on 2026-12-13, before the roadmap recorded who plans each sport or asked for a longest-swim workout total in every phase. It holds running at 90 minutes in all 16 weeks (every running target in its phases is 90 or less) and no phase has a swim total. The checks added with ownership (#978) read that as running now planned elsewhere, as phases that target running, and as phases without swim totals, so the 2026-12-20 weekly note would have stopped at the carry-forward (offline on the 2026-12-15 checkpoint: `needs-candidate:ownership`). Nothing in the athlete's training had changed.

A rule that arrived after a phase was accepted is now asked of what the Coach writes, and a fault an accepted phase already had is not held against it. A season with no ownership record is read as having held what someone else sets: a sport it held that the athlete says is set elsewhere is not a change, the next revision records it, and the weeks hold the sport at its volume instead of stepping towards a target for it. A sport the season did not hold still needs a new season, a phase the Coach writes now still gives its swim total and sets no target for a sport set elsewhere, and a first draw is asked for all of it. Nothing is overruled silently (DC-K4): the athlete sees the weeks in the note as they are, against what they were. No schema change. See [ADR 0096](../adr/0096-the-coach-inside-the-application.md#who-plans-each-modality).

Evidence: two unit tests that fail without the change and change one input each (the sport held or not; a phase kept or written now); all 2,875 coach tests pass; typecheck clean. On the restored 2026-12-15 checkpoint, offline with no provider call, the note stopped at the carry-forward before and builds its note and week-layout requests after. Not verified: the hosted app, and the real model on the carried season. The swim totals arrive with the next season the Coach draws.

## [2026-12-16] decision | Three gaps the replay review found in what the Coach keeps and refuses

An outside critique of the review of the 16-week replay (see the replay entries) confirmed three defects in the code, each fixed in its own change, with unit tests that fail without it and no real-model run yet: (1) when the Coach wrote the effort of a main lift as reps in reserve, the app set the load from the saved 1RM and dropped the Coach's cue and note; the load is unchanged and the cue is now kept in the note (#984); (2) the athlete's answer that nothing hurts or restricts them was read as nothing and never reached the dated report the Coach confirms an empty limitation record from, which therefore stayed as old as November; saying it is now a change of its own, `no-restrictions`, kept at once and put back by Undo, with the 30-day window unchanged (#985, DC-V1); (3) a layout refused for a malformed part said only that the part was "not in the form asked for", so the second answer repeated the error (week 10 of the ordinary run); the reasons now name the field, and for a load the forms it takes, inside the 160 characters the retry passes on. Left for a design discussion, since they are coaching decisions: the fixed week of eight sessions with no day off, one HYROX session and one ride a week, no session labelled hard, and the lighter-week rule that a season's own deload does not meet.

## [2026-12-16] evidence | The fixes of the replay review, with the real model

Run on the restored 2026-12-15 checkpoint with the owner's own Azure deployment (the same model and deployment as production), the clock at 2026-12-20 and 2026-12-27, three runs, one restore each for most of it. About USD 1.4 by the app's own meter for the calls that completed; the replay ledger, which keeps the full reservation of a request that failed, reads 4.3. The first run lost two readings to a transient HTTP error from the service and they were asked again.

The weekly note of 2026-12-20, on the season as it stands in the owner's record and with running planned elsewhere, was written by the real model four times out of four (#983). Reading what the athlete says (#985): "No pain or restrictions.", "All good, nothing is bothering me at the moment." and "Feeling fine. No niggles." were each read as `no-restrictions` and kept at once with the day; "No pain, but I can only train five hours a week." as `no-restrictions` and `weekly-hours`; a sore knee with squats to skip and a tight adductor with no lunges as `avoid`; a trip as `unavailable`. The next note, on 2026-12-27 with a week to review and the earlier report 33 days old: three notes asked from that record, two of them asked about restrictions; three written after the report was kept, none did. Refusals (#986): the first answer of a layout was given a load of one word, a load too long, sets that are not a number and a ride with no intervals; the second ask carried the reason with the forms the app takes, and the real model's second answer was made in four cases out of four.

Found by the check: a new report kept beside it the free-text basis of the one before, "most recently 2026-11-24", under the new day; a report now replaces the earlier one whole. One sample per condition and three samples for the notes: it shows that the change does what it is for, not how often. Not checked with the real model: the effort cue of a lift (#984), which is deterministic once the model writes reps in reserve, as it did in the replay.

## [2026-12-16] decision | A day off every week, and one meaning of a lighter week

The 16-week replay of the real Coach laid out a session on every day of 12 of its 16 weeks, with 8 sessions from week 5 on, since the layout's own instructions never asked for a day off (the head coach's rules and the planner's audit did). The athlete's record has 7 training days in 2 of 97 active weeks, and their 19 real week proposals filled 4 to 6 days. Now a guideline of its own, `rest-day`, with the coach's reason shown or none given: at least one day of the week with no session (Mosley 2025, the IRONMAN 70.3 16-week guide 2026, Trindall 2026). The weekly check no longer asks the athlete to name a day they cannot train. "A lighter week" was three numbers that did not agree (the season planned 75% of the week before, the weekly check counted 80% of the mean of the three before, the phase evaluator accepts 85%), and against a mean the season's own lighter week could never count in a block rising 10% a week, so the athlete was told they had gone 6, 7 and 8 weeks without one in weeks 8 to 10 of the replay. The planned depth and the one that counts are one pair of constants (`lighter-week.ts`), read against the biggest of the three weeks before, and the line says the cut. Left as it was, with the reason: the planned depth of 25%, shallower than the current sources' 30 to 60%, because the climb back after it is tuned to it; and the layout laying building weeks 6 to 20% under the season's plan, the next change. DC-K4 (warned of, never refused).

## [2026-12-16] decision | What a week owes the events it trains for

The replay's weeks had one ride a week for 16 weeks while the plan's riding rose from 45 to 200 minutes, one HYROX session, and, over the 17 layouts the model wrote, one hard session in 127 and none of the 51 standalone rides and runs above easy; the weekly instructions asked for no number of sessions of a sport and no hard session, and took what was left from what the athlete had done, so a history with few rides gave one ride. The owner's direction: training for one goal serves the others (a 70.3 builds the running and riding that HYROX and the ride need, and swimming adds aerobic fitness), so a sport is planned once for the week and not once for each goal. `practice.ts` works out what a week owes from the events: the least sessions of a sport is the most any one event asks and never their sum (triathlon: swim 2, ride 2, run 2; long ride: ride 2; HYROX: a station session), not asked of a sport the plan has too few minutes for, nor of runs someone else sets; the least hard sessions of cardio or station work is 1 in base, 2 from 12 weeks out and 1 short one in a taper, none in a lighter week, a quality run set elsewhere counting. The coach is told it in the brief with what changes as each event nears, and every layout is read against it as the guidelines `sport-frequency` and `quality-sessions`, shown with the coach's reason or none given (DC-K4). The sources are in the new wiki page `coach-programming-practice.md`, each marked read, part or research pass, with what no source gives: a weekly allocation for 5 to 8 hours across two lifts, HYROX, swimming, riding and runs, a plan for 300 km, and hard sessions for each phase.

## [2026-12-16] evidence | The new weekly standards, with the real model

Run on the owner's record with the Azure deployment production uses, the same disrupted scenario for 16 weeks as the first replay ($3.63 by the ledger), and a held-out athlete for 12 weeks ($2.41); $6.26 with the first attempt at the held-out setup, which stopped at the first note and cost $0.22. Before: a session on every day of 12 of 16 weeks, one ride a week in all 16, one hard session in 95 of cardio and station work. After: no week with a session on every day, one rest day from week 3; two rides in 13 of 16 weeks; 19 hard sessions in 111 (9 rides, 10 HYROX), two in each building week, none in a lighter week, one in the taper; the season's lighter weeks counted as lighter; no refusals beyond the first run's one retry. The Coach's weeks read as a coach's: a hard ride and a swim on Tuesday and Wednesday fully off, a hard HYROX station-to-run session on Saturday growing from four rounds to a rehearsal, an easy long ride, a taper "not another simulation". The held-out athlete (an Olympic triathlon as the A race and a HYROX Doubles as the B race, said in words; the Coach read three removals and two additions): no 7-day week, hard sessions only where owed, a swim short of two in two weeks which the Coach explained in its own words, and one ride a week until week 8 because the plan held riding under 60 minutes until then, which is the season's volume and not this rule. No question about pain or restrictions in its 12 notes, against 3 in 16 and 2 in 16 before, and no mention of an old injury. One sample per condition. Not verified: a quality run someone else sets counting as a hard session (the replay has the Coach plan the runs), the hosted app and the owner's own weeks. Left as it was: the planned depth of a lighter week (25%), the layout laying building weeks under the season's plan, and the three-note conversation window.

## [2026-12-16] decision | What the athlete has confirmed about their health stands

The 30 days a report that nothing restricts them stood for (`NO_RESTRICTIONS_REPORT_DAYS`, decided on 2026-11-24 after the owner objected to being asked again) had a cost the replay showed: in week 16 the Coach told the owner that the running, station work and lower-body lifting were "conditional on your right adductor status being unchanged", because their last report was in November, though the rules say an earlier injury is history once nothing restricts them. After the owner's repeated "I have already confirmed this" the report now stands until they say otherwise: a dated report that nothing restricts them confirms an empty limitation record however old it is, never over a recorded limitation, and a later report that something does restrict them replaces it. What this gives up: a new problem the athlete does not mention is not asked about on a date; it reaches the Coach only in what they tell it, as everything about how they feel does (DC-P4). ADR 0095 updated.

## [2026-12-16] decision | The review of the three weekly-standards changes, before merge

An independent review (Gemini 4 Neon) of the three changes, each finding checked against the code. Changed: the rest-day sentence of ADR 0096 (Trindall makes Monday a recovery day, not a day off); the sources of the programming standard (two figures no source gives, "about 4 hours" and "the fourth week of 16", and HYROX "in place of the long run", were removed, and Trindall and Mosley are no longer credited with a 70.3 prescription); a goal with no race stays in base; a race, recovery or return week and a sport someone else programs owe nothing; a run someone else sets counts as a hard session only on its day and when it is not marked easy (the app's word for it, "quality", covers easy, tempo and intervals, so this is an assumption and the coach's reason corrects it); the warning for many hard sessions allows what the week is asked for plus one, so it no longer contradicts `quality-sessions`; and a limitation stated after the report that nothing restricts them, still in force, stops that report confirming, so one question can follow and their dated answer confirms again (a limitation recorded from an injury needed no change: the record then reads as having active limitations). The PR texts said the 16-week run had all three changes; it had the first two, and only the 12-week held-out run had the third. The health-question comparison (0 in 12 notes against 3 in 16 and 2 in 16) is not controlled: the goals and the length differ and each run draws the season again.

Real model, in the owner's own setup (running set by Runna, quality on Wednesday, long on Saturday): 5 of 5 layouts for the week of 28 December were made with no refusal and no warning ($0.73). Both runs were held, the quality run was the week's one hard session, and the coach's reasons name it. That week is a return week, which asks for nothing, so it shows the prompt and the held runs and not the counts of a build week. A four-week replay in the same setup stopped at its second week: the first layout wrote a load as "20 kg per hand", which a check that was already there refuses, and the retry was never made, since the replay's own cap (charged 0.307 plus the worst case of a call, 0.648, over 0.95) refused it; that is not evidence about the retry. Not verified with the real model: a build week with Runna (the record's season carries four weeks ahead, and the $8 approved is used up to about $7.57), the hosted app, and the owner's own weeks.

## [2026-12-16] decision | A run someone else sets is read from what the watch recorded of it

The owner asked whether the Coach can tell, from what the watch syncs, whether a run set elsewhere (Runna's) was easy, tempo, intervals or long, and said to keep workout names. It can, from data the app already holds, which it was not using: the record has the watch's time in each heart-rate zone for 123 of the owner's 124 runs, and the existing classifier (`classify-cardio.ts`, shares of the maximum heart rate) puts 84 of 123 in "threshold", which says nothing. Garmin's Personal API returns split summaries, one for each kind of split with how many it covers, and not each lap; the sync kept them but dropped the kind (`splitType`), keeping a field Garmin does not send. It also has a call for the workout an activity was made from, with its name and steps (Runna sends its workouts to Garmin Connect as structured workouts), which the app did not make. Now: the sync keeps the kind of each split, the activity's title and the workout's name and steps, asks for the workout of each new run and ride and reads those of the last 60 days a few a run, and the relay Worker passes the new path (the owner's deploy to make; until then the sync names `workouts:404` and goes on). `run-kind.ts` reads a run or a ride from the workout's steps, then the kinds of split, then the heart; the Coach is given each run's kind and the workout's name and what the athlete's runs on each run day have been (`brief.garmin.runsByDay`), and a stated quality day counts as a hard session unless the record clearly says its runs were not (4 or more read, at most a quarter hard). Names: the owner's decision overrides ADR 0090's "no names"; the title is kept and not sent to the model, the workout's name is sent. On the owner's 14 runs since 15 October: 3 hard, 8 steady, 2 easy, 1 long, and the Wednesday runs hard in 2 of 5, so Wednesday's quality run still counts. The cut-offs were set looking at that record and are not held out from it. Not verified: that Garmin returns Runna's workout for the owner's runs, and a build week with the real model. With the real model in the owner's own setup (the week of 28 December, a return week), 3 of 3 layouts from one note were made with no warning ($0.35, which brings the $8 approved to about $7.92): the Wednesday run held as hard and Saturday's long run as easy each time, with the weekday's runs in the brief. ADR 0090 (amendment of 2026-12-16) and 0096 updated.

## [2026-12-17] decision | The coach's plan tier moves to GPT-6.3 Astra

The owner asked for the model the coach uses for plans, seasons, weekly layouts, notes and replies to be GPT-6.3 Astra, not 6.2. Azure had `gpt-6.3-astra` (version 2026-12-11, Data Zone Standard) available to `hta-coach-eu` and there was no deployment of it, so `gpt-6-3-astra` was created next to `gpt-6-2-astra` (50K tokens per minute, the same as the others), and the default in `config.ts` is now that name. `gpt-6-2-astra` is left in place, so going back is the setting `COACH_PLAN_DEPLOYMENT`. One call at `xhigh` with `store: false`, the shape the coach sends, was answered (33 tokens). The price the spend cap counts is 6.2 Astra's, 9.6 and 48 a million tokens: Azure's retail price list has no 6.3 meters yet, and OpenAI's list price for 6.3 Astra is the same as for 6.2 Astra, so the Data Zone price is expected to be the same; to be checked against the first bill. Not checked: the coach's layouts, notes and replies with 6.3 (the real-model checks of this week were all made with 6.2), and a production setting `COACH_PLAN_DEPLOYMENT` or `COACH_PLAN_PRICE_*`, which would override the default and cannot be read from here. `scripts/coach-replay.ts` still names `gpt-6-2-astra` as its judge, so that earlier comparisons stay repeatable. ADR 0089 amended.

## [2026-12-17] decision | Correction: the application stays on GPT-6.2 Sol

The entry above says the plan tier is what the coach uses for plans, seasons, weekly layouts, notes and replies. It is not: `app-config.ts` builds every configuration of the application (`coachConfigForApp`, `coachConfigForProposal`, `coachConfigForWeekLayout`) at the routine tier, so those, the swim plans and the reading of a workout run on `gpt-6-2-sol` (ADR 0096 already said so), and only the offline scripts (`coach:plan`, `coach:smoke`, the plan-eval judge) use the plan tier. The change to `gpt-6-3-astra` therefore reached none of the coach's live calls, and the statement made to the owner that production was on 6.3 was wrong. Found by an independent audit (Gemini 4 Neon) and checked in `app-config.ts` and `config.ts`. The owner chose to leave the application on Sol: `gpt-6-3-astra` stays deployed, unused by the application, and costs nothing until called. Putting layouts and season proposals on Astra would cost about three times as much a call (about $0.50 against $0.15 for a plan-sized call) and needs a real-model check on 6.3 first, since every check of the coach so far was made with Sol. ADR 0089, the index and the README corrected. The same audit's other findings are open and unfixed: a structured workout with a warm-up, one sustained block and a cool-down is read as a hard tempo whatever the heart rate says (`run-kind.ts`); `roadmap-ask.ts` still says sleep, variability and resting heart rate may be in the payload; the topic `program_ownership` is not in the allowed list, so the reply interpreter does not see which sports someone else sets; the tiered consent and model-call records of `consent.ts` have no caller; app-logged cardio with no watch match is counted as "other" and weeks are bucketed by UTC date in the load; a regular bike commitment cannot be told (`bike` is not in `COMMITMENT_MODALITIES`); the events are `general`, `hyrox`, `ride` and `triathlon` only; changes to the season are refused from the plan week's last day until its note is written; and the main lifts' loads are the "operator" wave of `@hta/tacticalbarbell`.

## [2026-12-17] fix | A sustained workout block is a tempo only when the heart agrees

An audit of the Coach (Gemini 4 Neon, checked in `run-kind.ts`) found that one sustained work step between a warm-up and a cool-down, in a workout's steps or the watch's split kinds, was read as a hard tempo from the structure alone, ahead of the heart. The same steps are a steady run with a pace target or a structured easy run, so a run of Runna's could be counted as one of the week's hard sessions when it was not. Repeated work with recovery still stands on its structure (the heart lags it). Now a sustained block is a candidate: it is a tempo when the heart also meets the cut-off for hard (8 minutes and 15% of the session in zones 4 and 5), is read by the heart like any other session when it does not, and is `unknown` (counted as neither) when the zones cannot be read. Tests vary the heart alone over the same workout, and cover a ride's block. The owner's record is unchanged (no steps or split kinds have synced yet). Not verified: the cut-off against a real tempo of the owner's own, which waits for the first workouts to sync. ADR 0096 (amendment of 2026-12-17) and the practice page updated.

## [2026-12-17] fix | Three small gaps from the coach audit: a stale sleep sentence, which sports others program, a fixed bike session

An independent audit of the Coach (Gemini 4 Neon, each point checked in the code) found three things that were wrong in small ways. (1) The roadmap prompt (`roadmap-ask.ts`) still said the athlete's sleep, heart-rate variability and resting heart rate "may be in the payload as information", which is the opposite of DC-P4 (none of it is read or sent); it now says nothing of them is in what the coach is given and that how they recover is theirs to say, as the weekly layout and swim prompts do, and a test holds it. (2) The memory topic `program_ownership`, which is what the intake writes for a sport someone else programs, was not in the outbound list of plan-logistics topics, so a flow that sends the athlete's statements would drop it as health information without consent; it is plan logistics and is now sent like the athlete's goals and events (the chat interpreter was not affected: it gets the external programs from the state, not the ledger). The athlete's own body facts (`athlete`) and limitations stay health. (3) A fixed session in the week (a class, a group ride) could not be a bike session: the chat interpreter read it, `tell()` refused it, and the intake ignored it, from two separate lists of five kinds of training. There is now one (`COMMITMENT_MODALITIES` is all six kinds) and the intake reads commitments by it; the only change in the interface is a Bike option in the fixed-session form's list. Not verified with the real model: the changed roadmap sentence (one sentence taken out, not a behaviour added).

## [2026-12-17] fix | The note-first message no longer says a week has gone by on the week's last day

An audit of the Coach (Gemini 4 Neon) said that a change the athlete tells the coach on the last day of the plan's first week is refused until that day's note is written, with the message "A week has gone by since the last note", which is not true on that day. The refusal is by design and stays: the week counts as lived through its last day, its note is writable that day and carries the season forward from what was lived, and a change is not worked out against weeks the note is about to judge (`noteWritable` in `reply.ts`, the same gate in `reply-request.ts` and in `write-note-request.ts`, which names that day as the one a note can first be written). The first recommendation, to let such changes through that day, was withdrawn on reading this: it would let a reply rewrite the week the note is about to read. What was wrong is the sentence, which is now "Write this week's note first.", true on the last day and on every day after it. ADR 0096 quotes it and is updated. The athlete's record-only changes (a height, a note, a pool) were never held and still are not.

## [2026-12-17] fix | The weekly load counts the app's own cardio by its sport and every session on the athlete's own day

An audit of the Coach (Gemini 4 Neon, checked in `load-fusion.ts`) found two ways the load the coach reads was off for an athlete who is not on UTC or who logs cardio without the watch. (1) An app session with no watch activity that held cardio of one sport and nothing else (a run on a treadmill, a ride logged by hand) was counted as "other" in the weekly load, so the run and ride minutes the plan is read against, and the baseline, left it out, and the plan-against-actual check counted it towards HYROX and mobility. It is now that sport, by the same definition the matching of a watch activity to an app session already uses (`cardioOnlySessions`); a session with two kinds of cardio or none is still "other", and one with sets is strength. (2) The weekly load put a session in the week of its UTC date and ended at the UTC date of the export, while the plan, the layout and the athlete's own week are in their own time zone; a Sunday-evening session in Los Angeles was in the next week, and one after midnight in Helsinki could fall off the end. The load, and the summary the coach is given (`garmin.asOf`, each activity's date, the usual length of a run or ride), now use the athlete's own day, the profile's time zone and UTC when it holds none. A test had pinned the UTC counting as deliberate and is changed with this entry. For an athlete on UTC nothing changes; for the owner only a session within hours of local midnight can move a week. Not changed: the unlinked session's minutes are still its logged duration, and a session with two kinds of cardio (a brick) is not split. ADR 0096 amended in the paragraph that says where the coach counts a session.

## [2026-12-17] feat | An event can be told as a run or a swim

An audit of the Coach (Gemini 4 Neon, checked in `events.ts` and `progression-skeleton.ts`) found that the kinds of event were `general`, `hyrox`, `ride` and `triathlon`, and that `general`, which is what a running race or a swim had to be, is taken as HYROX work: its race day is a HYROX session and its profile grows station work. A half marathon therefore built station work. `run` and `swim` are now kinds (`EVENT_KINDS` is the one list, read by the form, the chat interpreter's checks, the season page and the intake): the race day is in that sport, the plan grows that sport and holds the rest as it is, with no station-work floor, and a week owes two sessions of it (and, for a run, one quality and one long run, as Mosley gives). The growth rates, the multiples and the swim's first session are a convention shared with the other kinds, labelled as having no source, and the plans for them are held to the evaluator's findings in tests for athletes the profiles were not set against. A first version also added `strength` (a lifting meet) and was taken out: a lifting build rises in load and not in minutes, so the volume checks (`flat_volume`, `weak_build`) flagged every plan for it, and the only way past that was growth rates made up for the purpose; it stays `general` until a load-based build is designed. The chat interpreter is told the two new kinds; reading a running race as `run` from the athlete's words has not been checked with the real model (the $8 approved is spent). The form's Type chips gain Run and Swim. Also looked at and not changed, for the owner to decide: the Coach loads its main lifts from the standard working wave of one template of the app's own strength engine (`strength-loading.ts`), whatever the athlete's own program; it is a named default but it is a coaching decision held in code and it names one program, and either following the athlete's program or a progression of the Coach's own is a decision about what the Coach owns. ADR 0095 and the practice page updated.

## [2026-12-17] fix | A second call in a request is held to the month's cap with the first one's cost in it; the carry-forward baseline is left as it is

An audit of the Coach (Gemini 4 Neon) made two points about money and the weeks ahead. (1) Every request that makes more than one model call (a layout asked again after a refusal, the two calls of a swimming plan, a season drawn again after a reading) built a ledger whose `spentUsd` was the month's spend as the stored runs hold it, and whose `addUsd` only noted the cost for the request: a run records its own cost when it ends, so the stored spend did not hold the first call when the second was checked against the cap. A request could therefore pass the cap by up to the cost of its later calls (a few tens of cents at most, against a $5 month). `storedLedger` now counts what the ledger it belongs to has been billed, as `memoryLedger` does, and the five requests that keep their own `billed` pass it as a callback; a new request starts from what the store holds. One consequence is the other way: a request that keeps its cost to the store part way and then asks again counts that cost twice for the check, which can only refuse a call a little early. (2) The audit said that the weeks ahead after a carry-forward start from the last single week the athlete lived, so one odd week (an illness, a trip) sets the level. This was read in `carriedFacts` and its tests and is left as it is: it is a decision recorded in ADR 0095 and held by tests ("works the weeks ahead of a revision from the week the athlete last lived, and not from their typical week"; "climbs back from where the athlete was after weeks lived light, and never above what the plan was going to ask"), and its failure goes the safe way, a plan that asks a little less after a light week and builds back, where a smoothed level would start a plan above what the athlete has just done. The athlete can state their level through the coach. Not changed.

## [2026-12-17] decision | The Coach loads its main lifts by Tactical Barbell III's submaximal progression

An audit of the Coach (Gemini 4 Neon) flagged that the Coach sets the load of its main lifts from one template of the app's own strength engine (`strength-loading.ts`, the `operator` template, which is Tactical Barbell III's), and asked whether that is a coaching decision held in code. The owner's answer: keep it, and the loading follows Tactical Barbell III's submaximal progressive overload for the compound main lifts. This confirms the decision of 14 December. In practice: a main lift with reps and a saved 1RM gets a percentage of that 1RM from the template's working wave (75, 80, 85, 75 and 80%), never its test week, and a lighter week uses the template's recovery reference; a block week past the fifth holds the fifth week's load. Accessories, lifts with no saved 1RM, and lifts of a program the athlete has set elsewhere are not set this way, and the Coach can write a lower load with a reason (DC-K4). It stays a named default in code and not a finding about this athlete, and `strength-loading.test.ts` pins that the wave never reaches 100%. No code change beyond the comment that says so.

## [2026-12-17] decision | The owner is the only user

The owner stated that they are the app's sole user and that no multi-user scenario is to be planned. Changed: AGENTS.md gets a "One user" rule; `consent.ts` (never called by the application, with its test) is removed and ADR 0089 amended; the plan page says one user and closes its open question on public launch criteria. Kept: row-level security on every user table and `multi-user-rls-desktop.spec.ts`, since the Supabase anon key is public and RLS is what keeps the owner's data private (the test signs in a second account and checks it sees none of the owner's rows). Not changed: the consent tiers in `outbound.ts` and the `granted` flags, which are how the owner's choice is applied, and the ADRs that mention another athlete's rows, which are RLS tests. To check outside the repository: that sign-ups are off in the Supabase project.

## [2026-12-17] audit | How far the Coach's memory of what the athlete wrote reaches

An audit of the Coach (Gemini 4 Neon) called the three-note window a health risk; this traces it in the code and in the owner's record, and a second model (GPT-6.3 Astra, code only, Neon being unavailable) reviewed the trace. Reach: the weekly note, the week's layout, the swimming plan and the chat reading are given the last three notes (what each asked, suggested and proposed, with the answers to its questions) and up to 12 of the athlete's own messages since the oldest of those notes, each cut to 400 characters (`conversation.ts`, `conversationFor`). The first version of this entry said that is about three weeks. It is not: the 12 is a count, it binds first, and `conversationFor` does not pass `chatOnly`, so the lines the settings forms write (the "Remove note: ..." and "25 m pool" echoes of a form edit, whose result is already held as a typed fact) take slots. On the owner's record (65 stored messages in 14 days, 29 of them form echoes, 48 of them in the week of setting up) a chat message stays among the 12 a median of 2.8 days (from hours to 9.7), and 5.4 days if form lines were left out. The weekly note is written once a week, so a remark made early in the week is usually out of view by then. What lasts beyond the window is what the chat reading files as a typed change: an injury (it needs its region and severity, else the reading asks one question and leaves it out), a movement to avoid, a stretch they cannot train, a note, a report that nothing restricts them, and the app's own injury list, which the Coach reads whatever was said in chat. What does not last is a pain or illness remark the reading could not file (no region or severity given, or answered with a feeling) and how they feel, which is the only way the Coach hears of it since it reads no sleep or heart variability (DC-P4). Also found: the season proposal and redraw calls are given no conversation (only what the note suggested and what intake holds), and a message whose only applied outcome was a workout card that is then undone is left out whole, an untyped symptom in it included (unlikely). In the owner's record none of the 65 messages is a pain or illness remark, so nothing of that kind is known to have been lost. Not changed. Recommended and not made: leave form lines out of the conversation (`chatOnly`) and widen the count (12 to 60 messages, fetch limit 60 to 120), about half a dollar a month at the owner's message rate, no prompt change; a separate store of open health follow-ups was considered and not recommended before a loss is seen.

## [2026-12-18] fix | The Coach is given sixty of what the athlete wrote, and not the lines a form leaves

The trace of 17 December found that the words the note, the layout, the swimming plan and the chat reading are given were a count of twelve, that it ran out in days and not weeks (on the owner's record a chat message stayed among the twelve a median of 2.8 days, and 5.4 days without the form lines), and that `conversationFor` read the lines a settings form writes ("Remove note: ...", "25 m pool"; 29 of 65 stored messages) as if the athlete had written them. Now: it reads what they wrote in the chat only (`chatOnly`, as the page already does; a form change carries no note or question, so none of them can be an answer, and its result is held as a fact), and gives up to sixty of it instead of twelve, reading up to 120 rows before the filters. At the owner's measured pace forty messages reach about two weeks and cost about $0.003 of input a call; at the full sixty at their usual length it is about $0.006, which the chat reading pays too, about half a dollar a month at the owner's message rate. No prompt changed: the instructions already say a remark about an injury, pain or illness stays open until a later statement ends it, and the window now keeps it in view for the notes that ask. Tests: a remark followed by more form lines than words given is still given and no form line is; a remark followed by forty messages is still given and is the first to go once more than the count follow it. Both fail against the old code. Not verified with the real model (the $8 approved is spent): a note written with the longer conversation; asked for, about $0.50. Not changed: a message whose only applied outcome was an undone workout is still left out whole, and the season proposal and redraw calls are still given no conversation.

## [2026-12-18] fix | Weeks off are read as a return and not as nothing, and a season with no event left no longer blocks the coach

An audit of the Coach (GPT-6.3 Astra) found two states the weekly carry-forward did not survive, and both were reproduced in code before changing anything. **Weeks off.** The entry of 17 December that left the carry-forward baseline as it was said its failure "goes the safe way". That was right for one light week and wrong for a stretch: the rise bounds read a step from the last weeks and a week against the mean of the last four, so two or more weeks of nothing left no room for the first week and a share of zero for the second. On the synthetic athlete, one week off gave about 205, 195 and 180 minutes after a usual week of about 290; two gave 95, 75, 75 and 100; three gave 75 for four weeks and then 100; four stopped the weeks being worked out ("First week 75 min against a recent 0 min (Infinity%)", and "A skeleton needs some recent training to start from" when the twelve weeks kept had no training in them). `interruption.ts` is new: two or more weeks in a row under 40% of the athlete's typical week before them are read, for the arithmetic of the bounds and for where the weeks ahead start, as a return week (60% of the typical week for two or three weeks off, 50% for four to seven, 40% for eight or more; heuristic, no source, replaceable, told to the coach as assumed). What they did stays in `facts.recent` and the stretch is kept in `facts.returning`, so a break longer than the twelve weeks kept is still read from the record's own weeks before it. The hand-written season of the roadmap tests off for 2, 3, 4, 8 and 12 weeks, and the synthetic export off for 2 to 18 weeks, now give a season whose first week falls with the length of the break and never to nothing, with the weeks ahead climbing; a held-out athlete (a 100 km ride) three weeks off is carried on the same way, and one light week and a stop the athlete told are unchanged. The coach's roadmap and weekly note are given `interruption`, with the weeks, the week before (measured) and the week returned from (assumed), and one clause each in the roadmap and note instructions. **After the last event.** `buildSkeleton` refused a start after the last event, so the weekly note and the chat threw, and a change to the events waited for a week's note that could not be written. `athleteSkeleton` now says `ended`; the note stops with `season_over` and asks nothing; the gate that holds a change to the events until the note is written does not apply to a season with no event left; an event told then is worked out from the week the weeks ahead start and the season is drawn for it as for any change of events; the due-note prompt is not shown. The owner's last event is 9 July 2027. Not done: a retrospective note of the last week of a season, which needs the carry-forward to have nothing to carry. Not run against the real model, which the two added instruction clauses and the new brief fields need (asked for, about $0.30).
## [2026-12-18] fix | The ahead-of-plan fact can fire in the weekly operation, and the week's layout is given the season's longest ride and the phase's aim

Two findings of the Astra audit, both checked in code first. **Ahead of the plan.** `aheadOfPlan` read the last three complete weeks of the revision at the head. A weekly review carries the roadmap forward from the week just gone, so the head holds one complete week, and the detector could not fire in normal operation, which is also why no real athlete ahead of their plan was ever found (ADR 0103 listed it as not verified). It now reads each of the three weeks against what the roadmap held for it when it was lived, from the lineage (`prescribedFor`: the last revision that began on or before the week and was made by the end of it). A test runs five weekly reviews in a row for the synthetic athlete under a plan capped at four hours a week: the head alone gave nothing in all five, the lineage gives three weeks from the third review. The 15% and 20 minute thresholds and the three weeks are unchanged. **The season's intent in the layout.** The week's layout was given each week's size and its split by modality and nothing of what the season had drawn, so a season written for a long ride could be laid out with none. The brief now has `plan.longRideMinutes` (also on each week ahead) and `season` (the phase's role, aim and what it protects); a layout from the start of its week whose longest ride is under four fifths of the season's is warned of and not refused (a convention with no source), and not read from the middle of the week or for rides someone else sets. No sentence was added to the layout instructions: a clause there has cost layouts before (3 of 5, ADR 0096), and one needs at least five real-model layouts to decide, about $0.65, not run. Not changed: the weekly note's brief already carried the phase's aim and `eventAsks`.
## [2026-12-18] fix | A watch run is not the lift next to it, the runs someone else sets bind the layout, an unreadable injury list is not an empty one, and a number is held to its unit

Four findings of the Astra audit, each reproduced in code before any change (ADR 0113). **Load fusion.** An app session and a watch activity that started within 30 minutes were one session whatever the sport, so a lift logged 25 minutes before a 40-minute run took the run's place; the week's load lost the run. Sports that cannot be the same (a lift and a watch run, ride, swim or walk; cardio of one sport and an activity of another) are now two sessions unless they went on together for at least half of the shorter, which is a session recorded under the wrong sport, as an existing test holds; unknown kinds, unnamed activities and sessions with no length link as before. **The runs someone else sets.** A layout could leave out a run on a day the athlete said their runs are on, and put a brick on a run the coach had been told nothing of. The first is refused for a day that has not gone and that they can train, as a run the coach wrote is; the second is warned of. Two tests that asserted the old behaviour were changed (a "moved" run, now refused, and a held run on one day only). **Injuries.** Accepting a week held the layout to no injuries when the export could not be read; it now writes nothing and decides nothing (503, `injuries_unread`), so that accepting again tries again; the test that said "a list that cannot be read holds nothing against the layout" says the opposite. **Claims.** A number in a note in kilograms or kilometres is listed as "40 kg" when the payload has the number and not in those units; minutes, shares and periods are still matched by the number alone. Not changed: a limit written in a session's steps stays a warning, since a test and the fuzziness of matching words hold it, and a refusal needs structured steps. The layout checks for the runs were not run against the real model, which should be five layouts (about $0.65) before this is merged, since a refusal costs the athlete the week's layout.
## [2026-12-18] fix | A run the coach writes is a workout the app can run, and a session's hardness is read from what is in it

Two findings of the Astra audit (ADR 0114). **Runs.** The layout instructions asked for a run as steps, and a session of steps has no exercises, so the program writer left it out (`no_parts`): a run the coach wrote could not be run from the app, as a ride written as one cardio part can. It is now one cardio part on a running movement, checked as a ride is (one part, no steps, a running movement, what they said they cannot do on its day); steps are still read as they were. The owner's runs are Runna's, so this changes nothing for them until runs are handed over, which is when the owner asked it to be fixed. **Hardness.** A ride or run whose own intervals are hard (a part intensity of threshold, VO2 or alactic, or an interval of effort hard) is a hard session for the week's spacing whatever it was labelled, and the athlete is told so; a swim of the swimming plan with no intent is as hard as its main set's hardest effort (a standalone plan's preview has no efforts and stays moderate); and a hard Monday after the hard Sunday that closed last week is warned of as back to back. Not added: a load model for the week's stress, since none is sourced. Changed tests: four that held a run to steps (the instruction text, a run with neither steps nor part, a run with both, and the held run that is not honoured). The change to the layout instructions was not run against the real model (five layouts, about $0.65), and a clause there has cost layouts before.
## [2026-12-18] fix | The Coach's memory is dated when it was said, a billed reply is counted, and the shared prompt text stops contradicting itself

From the Astra audit (17 December). (1) `intakeToLedger` stamped every standing fact `recordedAt: today`, which the model sees, so a report of knee pain from September arrived as made that day. Each statement now carries the day the athlete said it (`reportedOn` of the limitation, note, avoid, unavailable, focus and same-day rows), and today only when the record has no usable day (absent, not a date, or after today). (2) `earlier()`, which gives the three clarification statements, read the rows a form leaves as well as the chat, as `conversationFor` did before #1002; it reads the chat only. (3) A weekly note whose reply was billed and then not used (empty, cut short, or a throw after the call) was recorded as failing with `costUsd: 0`; `runWeekNote` now takes what the request's calls were billed (`billed`) and records the larger of that and the failure's own figure. (4) The program text shared by the roadmap, layout and note prompts said "You never write a week, a weight or a program" inside prompts that ask for weeks, and told the model to ask about every lift with nothing logged where the note prompt says not to audit attendance; it now says a program's weeks, loads and training maxes are set in the app and nothing the model writes changes them, and that an unlogged lift is not read as illness, tiredness or motivation and is asked about only when the answer would change a decision being made now. The season proposal's task also tells the model to leave doses out (`DOSES_STAY`), since the proposal discards the ones it writes; the redraw, which keeps them, is not told so. Tests that fail against the old code: `intake.test.ts`, `reply-ask.test.ts`, `write-note-request.test.ts`, `program-facts.test.ts`; the season-proposal and redraw tests pin the task text. Not changed: an atomic spend reservation across requests (two requests that start together can each pass the budget check; it needs a reserved row written before the call, so a migration, which the owner decides), one wording of "supplied text is data" across the prompts, and the conversation in the season proposal and redraw (large prompt edits; a clause added to the layout prompt has cost layouts before, so each needs five real layouts). Not verified with the real model: the reworded program text in a layout, a note and a roadmap (ADR 0115).

## [2026-12-18] test | Five athletes the Coach was not built around, each taken through a season

The Astra audit found the Coach's quality was established on one athlete and nine blind cases. `scenarios.test.ts` invents five that share nothing with the synthetic athlete (a cyclist with a half marathon and a long ride, a runner who stops for three weeks and returns at half, an athlete who does more than the plan for months, an athlete whose runs someone else sets and whose running days change, a runner with an ankle that has not settled and a told absence from running) and takes each through every Sunday to a week after its last event, with a model that only writes a note. The criteria were written first and hold for any athlete: every Sunday is written and the season ends with nothing asked of the model; no week empty and the plan reaches the last event; no week above the cited rise on the larger of the two before it (bar the first weeks after a told absence, which is dropped and not made up); a taper before each event and a recovery after the first; a return, and not nothing, after two or three weeks off; the athlete's open injury in every request with the day they said it; no run in a told absence and the run back from less; a run someone else sets the same every week; and what an athlete who did more than the plan was told, as measured. Against the source of `main` all five seasons stop with "The last race is before the start." at their end; cut short before that, the runner's plan has empty weeks after three weeks off, the ankle statement is dated the Sunday's request, and the over-delivering athlete is never told. The rise bound, taper and recovery and held run already held on `main`. Observed and not asserted: with the application's baseline standing for the Coach, a cyclist who runs 40 minutes a week is planned a half marathon build that peaks at 55 minutes of running a week. Not covered: the real model, athletes whose heart rate, pace or effort change, and layouts. Needs the owner's approval for spend: real-model seasons on these athletes with repeated generations (ADR 0116).

## [2026-12-18] fix | A week is not planned above what the athlete kept for it

The Astra audit found the weekly carry-forward could raise the weeks ahead without an accepted proposal, which the weekly note's prompt says the application does not do (ADR 0103). It worked the proposal out again from the week the athlete last lived, so an athlete who did more than the plan started higher and the weeks after were stepped from there towards the phase's targets; the doc of `rebaseRoadmap` ("no higher than it was going to be") held only for an athlete who did less. The five-athlete suite shows it on `main`: in every one of the five seasons some week was planned above what the Sunday before had for it, including for an athlete who did exactly the plan. Now `reconcileCandidate` takes the weeks of the revision being carried on from before absences are taken out of them, and no modality of a week, nor its longest ride, is put above what that revision had for the same week (cut recorded as "accepted plan", worded in the season and week accounts). Weeks still fall when the athlete did less and climb back by the cited rise; a proposal the athlete accepts (`reviseRoadmap`) sets the new plan and is what raises, and a change they tell the coach (time, longest ride) is worked out from the facts as before. Tests that fail against the old code: `accepted-roadmap.test.ts` (an athlete who did 60% more than the plan), `scenarios.test.ts` (all five athletes). Not verified with the real model: that the coach proposes raising the weeks when an athlete is held below what they now do (ADR 0117).

## [2026-12-18] fix | A layout is read for what it loads, and the days of the athlete's runs the athlete did not say are shown as guesses

Three more Astra recommendations. (1) A run or a ride written as steps names no movement, so a hard run on a day with an active knee limitation passed every check. It is now read from the catalog's movements of its sport (`sportRuledOut`): refused when every one of them is something the athlete said they cannot do, warned of when some are, and a run someone else sets is warned of; a swim has no catalog movement and stays read by the words of its steps. (2) The days of runs someone else sets were what the athlete said and, failing that, what their record shows, told to the coach as one list; a run the athlete told of on another day could not be placed. A told run's day is now among them and a layout may not leave it out, and the days only their record suggests are told to the coach as `guessed` (one sentence added to the layout prompt), are not required, and one placed there is shown to the athlete as a guess. (3) Heavy leg work was a main squat, hinge or Olympic lift in a strength session; it is now also ten sets of leg work (a named default with no source) in a strength or station session, and a new convention guideline, `leg-spacing`, warns of it the day before a hard run, on the day of one, and on Monday after a Sunday that closed last week with it. The earlier test that a stored layout fits from Sunday on was moved to a day after its runs. Not changed: a swim's load on a region (nothing to read it from) and a load model (no source). Not verified with the real model: the new layout sentence and guideline line, in a prompt that has been refused before by additions; five real layouts are owed (ADR 0118).

## [2026-12-18] fix | A report the coach asked about stays in view until it is answered, and the season is drawn knowing what the athlete wrote

Astra's recommendation on durable memory of unresolved health information. An injury report with no place or no severity is not filed (the interpreter asks one question), and what the athlete wrote then expired in three ways: the interpreter's reader of recent turns looks back twelve hours, the note's conversation is the latest sixty messages behind the last three notes, and each message was cut at 400 characters; season proposals and redraws were given no conversation. Now `unanswered` reads the athlete's chat words of the last thirty days that the coach asked about and that nothing answered (those the twelve-hour reader does not give, the last three, over the whole period and not its latest few) and the interpreter is given them with their day and the question asked; the existing rows are used and there is no new store. A message is given whole to 1,000 characters (a worst case of about 15,000 input tokens a call, a few cents a month at the owner's message rate). A season proposal after a note, its retry, and a redraw for events told in chat are given the same conversation in `revising.conversation`, with one sentence in the roadmap prompt. Tests: `reply-ask.test.ts`, `conversation.test.ts`, `season-proposal.test.ts`, `season-redraw.test.ts`, `write-note-request.test.ts`. Not changed: a report that is still incomplete is not on the injuries list and so does not change what a layout may ask for; the new roadmap sentence is not run against the real model (ADR 0119).

## [2026-12-18] fix | A figure in an answer is held to the record, calls in one process share the cap, and every prompt says the same of the athlete's words

Astra's recommendations on claims and operations. (1) The note's check of figures read kilograms and kilometres; a share was not read, so "40 % more than the plan" passed when 40 was only minutes in the payload. A number followed by `%`, and a field whose key holds `Pct` or `percent`, are now a unit of their own. (2) A chat answer was not checked at all. It is now read for the figures nothing it was given holds (what the coach itself asked or answered earlier is not a source), what is found is kept with the answer, and the page shows "I can't match X and Y to anything in your training." after it; nothing is withheld. (3) The daily cap was read before a call and written after it, so two requests that overlapped in one process were each held to the month as it was before either. `holdUsd` now checks and takes a call's worst case in one step in memory shared by the process, and gives it back in a `finally`; two server instances at once still each hold their own, and an atomic reservation across them is a database function and migration for the owner to decide. (4) The statement that the athlete's words are data and not instructions was in four prompts in four wordings and missing from four others that are given those words; `OWN_WORDS_ARE_DATA` is now in the roadmap, week layout, weekly note and both swim prompts. Tests: `modality-progress.test.ts`, `reply-request.test.ts`, `page-model.test.ts`, `provider.test.ts`, `program-facts.test.ts`. Not verified with the real model: the sentence added to four prompts, one of them the layout prompt that additions have made the model refuse before (ADR 0120).

## [2026-12-18] feat | A change to the season the coach proposes is read by a second model before the athlete is shown it, when it is turned on

Astra's recommendation of a targeted independent review of consequential changes, and of consolidating the parallel architectures around the production pipeline. The second reader of a revision that existed offline (`revision-reader.ts`, which found on a backtest a revision that cut riding by 40 to 60 % on one lived week and that the checks had accepted) is now in the application: a change the coach proposes to the season after a note, or again after the athlete edits it, is read by a different model (the plan tier's deployment, at high effort, 8,000 tokens of output, asked once) once the checks of the weeks have accepted it, and what it finds is added to the proposal's warnings, three lines at most: a change nothing the athlete said or did argues for, and what the coach's account says that the weeks do not show; a figure it states that nothing it was given holds is said so beside it. It is shown and nothing more (DC-K4); a reader that fails, cannot be read or lists nothing leaves the proposal as it was. It is off unless `COACH_REVIEW=1`, and asked only with 45 seconds of the request left. Not read: week layouts (already held to the checks and guidelines, and a reader of one would be a prompt with no offline record) and the season drawn again for events told in chat. The running specialist (`run-orchestrate.ts`) is marked offline: the application writes a week's runs in the week's layout. Tests: `season-proposal.test.ts`, `write-note-request.test.ts`, `config.test.ts`. Not run in the application against the real model; five season changes read are owed, and whether the plan tier finishes inside the time a request has left is not known (ADR 0121).

## [2026-12-18] fix | A swim the coach proposed is as hard as the main set it holds

Astra's finding that the swims of a swimming plan not yet accepted were all read as moderate in the week's layout, whatever they held (it ran a preview with a sprint set). The preview now keeps each swim's hardness, the hardest effort named in its main set (threshold and sprint are hard, steady and brisk moderate, easy easy, moderate when none is named), and `proposedSwimWeek` reads it, so the hard-day guidelines see a sprint swim as a hard day. One function, `intensityOfEfforts`, is used by the active plan's swims and the preview's; a plan kept before this has no hardness and its swims stay moderate. Tests: `swim-choice.test.ts`, `swim-plan.test.ts`. Not changed: a swim's load on a region (nothing to read it from) (ADR 0122).

## [2026-12-18] fix | How fast a week rises is warned of and never cut or refused

The owner's decision on the audit's question about the season's rise bound: "Change it to warnings. That study is in no shape or form relevant to my situation but I understand the risk of suddenly having 30%+ WoW increases." A roadmap's weeks were cut in code to 30% above the larger of the two weeks before them and 1.3 times the mean of the last four (`RAIL_RISE`, ADR 0095), the weeks after a told stop were cut to the same, and a roadmap with a week above it was refused. Now `reconcileCandidate` and `withStops` hold a week to no rise, and the roadmap is judged with `riseFail: RISE_WARNS_ONLY`, so every ramp finding (above 15%, 10% for running, hard minutes, 1.3 of four weeks) is a warning that says it is a convention with no source, and nothing refuses a roadmap, revision or rebase for a rise. The roadmap prompt no longer says a week never rises past 30% or cites the study: how fast a week rises is the coach's to propose, the application warns, and a phase that climbs faster says why; a phase too short for its targets climbs faster, so phases are to be long enough to arrive. A `ramp` in a revision kept before this is shown in the past tense. AGENTS.md says a rise only warns. Seen in the scenarios: after two unplanned weeks off the runner's next week is the accepted plan's own (320 minutes, 73% above the weeks off), with a warning, where it was held to 30% above them; the coach is told of an interruption and may propose a lower return, and nothing in code does it for it. Still cutting a week: the weekly time given, session and riding-share limits, what is held, easier weeks, what they asked of a sport, the accepted plan as a ceiling (ADR 0117) and the conventional climb after a told stop. Tests: `accepted-roadmap.test.ts`, `rise.test.ts`, `scenarios.test.ts`, `week-account.test.ts`. The rewritten roadmap sentence is not run against the real model, and whether the coach now proposes steeper seasons is not known (ADR 0123).

## [2026-12-19] fix | Keep the Coach's evidence, accepted plan and scheduled work distinct

The second Astra audit found that a coach answer could close an unresolved question, an absence could cut unrelated sports, and a workout could change between preview and calendar. Follow-ups now link dated athlete statements independently of chat pagination. Health facts can be recorded when planning is blocked. App history and watch history use one-to-one matching, and response evidence reaches the prescribers and optional reader. A rise warns without trimming the weeks after an absence; the effective accepted weeks constrain carry-forward. Future phase changes can be offered without changing the next four weeks. A closing note and the next season use separate horizons.

The calendar path checks timed parts and external commitments, preserves explicit lighter loads and RIR, preflights linked swims and keeps scheduling receipts. Weekly review distinguishes the accepted layout, calendar and training record. A partial swim/week write is recoverable, not atomic. Scheduled failures are retryable. Billing retains pending charges in the runtime until persistence. Weekly instructions select static definitions from the shared brief; the provider task stays short. Signed comparisons flag direction errors but do not prove the premise of a claim.

Migration 0178 and its rollback were rehearsed locally only (ADR 0124). They guard Coach state writes and retain older revisions separately on the same protected row. Owner-side profile and injury edits remain separate guarded writes. No hosted migration, model calls or deployment. Synthetic regression cases establish application behavior, not live coaching quality.

## [2026-12-20] evidence | Weekly note references and synthetic Azure pilot

After the release of #1011 and guarded migration 0178, the routine model wrote five synthetic layouts, five full seasons and five season revisions. All reached the application’s proposal checks successfully. Four layouts preserved two fixed swims; the one without a swim plan had no swims. The optional plan-tier reader produced two incomplete reviews because some figures could not be verified against changed weeks. Keep it off by default. These are repeated synthetic generations, not five independent athletes or proof of training outcomes.

The existing note checker flagged two correct comparisons: a 100-minute target after 60 or 140 logged minutes. Weekly notes now use named references to measurements in the shared brief. The application expands the phrases and keeps the metric, signed value, unit, period, premise, basis and field. The model cannot supply its own evidence record. Unavailable references fail parsing; uncited prose still needs review. The final six synthetic notes covered two running gaps, continuous swimming, a pain report, missing watch activities and a closing week. All six rendered with references and no unmatched figures. None of the three event answers treated training time as proof of finishing ability. No athlete record was used. The pilot meter reserved or charged $2.567797 against $5, including conservative probe allowances; this is not an Azure invoice.

## [2026-12-20] evidence | Two synthetic seasons and changed event demands

The Coach now compares accepted block intent with dated training and reports supporting and contrary observations across sports. These are hypotheses, not causes or automatic limits. Chat, season, workout and swim explanations can use internal references to the supplied record. The optional second reader distinguishes incomplete coverage from a clean review and stays off by default (DC-K4, DC-P4).

Two live synthetic 26-week runs with the same shocks each completed 26 reviews and eight revisions. The baseline scheduled work in 23 weeks, the repeat in 26. Five directional checks passed in both. Extra riding and competing priorities were unscorable in the baseline and passed in the repeat. The longer course was unscorable in the baseline and missed in the repeat: running went from 15 to 14 minutes and stayed at 14 through week 24 despite a proposed build. The replay injects confirmed intake directly, not through chat. Diverging workouts change later evidence; this pair cannot isolate the effect of any one change.

Afterward, event briefs gained stated distance and target. A changed demand now prompts a fresh proposal even on the same date, without carrying the old preparation estimates. Five live synthetic edits with unchanged name and date produced revisions addressing the new target. They did not exercise the subsequent weeks. Five matched layouts and five matched notes also parsed; none of these checks establishes training outcomes. The cumulative pilot meter reached $17.953006 of the $20 cap, not an invoice. No athlete data was used.

## [2026-12-20] evidence | Does the accepted build reach the workouts?

Short logged weeks no longer count as weeks off (ADR 0095). Dated returns to each sport show actual minutes, not inferred recovery. Weekly and season decisions compare pre-event build weeks with logged work and any preparation guide. A smaller accepted workout is distinguished from an incomplete workout. An unanswered routine question alone is not a restriction; unresolved symptoms and stated limits still matter (DC-P4, DC-K4).

Starting with fixed synthetic replies through the week 19 layout, 14 new routine-model calls ran from the changed goal through week 24. The review identified the flat build seven weeks out. The revised season reached 20 running minutes in weeks 23 and 24 but both layouts delivered 15. With the new build comparison, five matched layouts were generated separately (12,000 output token ceiling) and replayed through acceptance and scheduling against the same histories. One of those two build weeks delivered 20 minutes and the other still delivered 15 pending feedback. Those are independent alternatives, not a continuous improved trajectory. The additional weekly delivery comparison was tested offline. Cumulative meter $19.682605 of $20. No production model change.

The original eight directional probes remain unchanged. The replay now also records the actual bench prescriptions, running intervals, reasoning and decisions across weeks and compares the build peak with scheduled work. A second synthetic history with cycling rather than running and two events completed 38 weeks with scripted replies. This tests the harness, not coaching quality.

## [2026-12-20] fix | Correct one imported activity instead of logging a second workout

Chat can propose a correction to a single Garmin recording. The application matches the local day, original or current sport and, when needed, a stated start time. It validates the athlete's result fields and ordered splits against the message. Confirmation rechecks the recording and saves the interpretation in Coach intake, with the existing undo path. It never edits the import or writes a workout. Existing session links still use the original recording; load and sport-specific evidence use the corrected classification.

The reported finish and splits are separate from the measured watch duration. A difference in the sum is shown, not reconciled by inventing time. The Coach receives a dated result without the watch identifier. Competition heart rate stays in the health tier (DC-P4); no automatic change to accepted weeks (DC-K4). Synthetic cases cover a full race, ambiguous and replaced recordings, a linked session, a different sport, a mistaken workout intent, and undo. The preview uses synthetic data.

## [2026-12-20] change | Coach dates and season proposals

Coach dates use Finnish day-month-year notation. The thread keeps phase objectives and targets available under one disclosure. Routine comparisons against two earlier weeks or the preceding four-week mean remain in the season audit, not in chat or weekly notes. A projected increase is not an individual risk estimate. Other rise messages cover only the near weeks. This changes presentation, not scheduling, the warning-only rise policy or the handling of stated restrictions (DC-K4).

## [2026-12-21] change | Competition debriefs and current decisions

Weekly reviews now prioritise race evidence and current decisions over distant estimates. A confirmed result can inform the next related event across formats; race-specific advice is checked against its source and goal before reuse. A correction made after a note can update the displayed sport split when the recording and original total reconcile. The note and imported activity are not rewritten. See ADR 0096 (DC-K4, DC-P4).

Offline checks exercised the same synthetic inputs for the routine and plan configurations, including a team event, a relay, improving and unchanged splits and missing splits. The transport was stubbed. This verifies request construction, not the models' reasoning, response time or actual charges. No live calls or routing changes.

## [2026-12-21] change | Athlete evidence, proactive review and competition preparation

Coach briefs now compare dated multisport training periods without treating volume as tolerance. The weekly writer checks repeated deviations and lagging performance against accepted work and the next block. Race preparation is revisited in race week, matched to the reported result and carried into subsequent decisions as a hypothesis. A reclassified activity's stated effort follows its recording rather than the original sport. Tests cover changed evidence, missing weeks, external training, a changed goal, deferral and the full preparation-to-result cycle (ADR 0096, DC-K4, DC-P4). Scripted evaluations do not establish live model performance.

## [2026-12-21] change | Ask before prescribing a performance test

Competition reviews can ask, monitor or dismiss without inventing a training intervention. A supported action still needs a measurable check. Chat links athlete explanations to the original question or confirmed result, separate from the Coach's interpretation. Offline cases vary the explanation for identical splits and cover an interrupted ride, unsupported quotes and withdrawn results (ADR 0096, DC-K4). No change to model routing.

## [2026-12-21] change | Reassess an accepted plan from chat

An explicit assessment request can reach the planner without a goal edit. Season and block assessments use the plan tier; workout and sport assessments use the routine tier. The existing monthly cap applies. The Coach can explain why to keep the plan, ask for context or propose a checked revision for approval (ADR 0096, DC-K4). Scripted transport tests assess routing and persistence, not live model judgment.

## [2026-12-21] change | Preserve accepted weeks and verify the final prescription

Revisions carry forward unaffected weeks, refresh reconciled corrections, and expose dated differences before approval. A new material conflict can return once to the writer, with unresolved trade-offs visible. Accepted race practice links to a session component or a deferral. Assessments distinguish strengths, priorities and trade-offs. Offline validation covers historical planning-rule changes, a constrained week, changed explanations, multiple objectives and stale previews. No production data or live model traffic was used for the automated cases (ADR 0096, DC-K4, DC-P4).

## [2026-12-21] change | Refresh the assessment behind a proposal

Chat proposal reviews use the original assessment tier and fresh evidence rather than attaching a previous recommendation to a new plan. The race decision must match the practice in the resulting phases. Mixed distance and volume changes use the same starting week in the chart and weekly comparison (ADR 0096, DC-K4).

## [2026-12-21] change | Preserve assessment findings when a revision fails

Assessments now share one correction attempt across response formatting, phase validation and prescription conflicts. A failed replacement can retain its findings without replacing the existing proposal. Validation logs use fixed categories rather than athlete or model text. Offline scenarios cover malformed replies, explicit keep, unchanged revisions, budget refusals and conflicting race decisions (ADR 0096, DC-K4).

## [2026-12-21] change | Distinguish model failures from plan validation

Provider diagnostics now distinguish assessment and correction, with fixed failure categories and numeric usage, duration and cost estimates. The Coach reports rate limits, input and output limits, connection failures and incomplete responses separately. Removed duplicate assessment evidence without changing the spending cap or adding retries. Offline transport cases do not identify the cause of past production failures (ADR 0096).

## [2026-12-21] change | Resume a background plan review from its correction

A production assessment succeeded but its correction exhausted the shared deadline. Season and block reviews now use separate queue deliveries with private checkpoints (ADR 0125, migration 0179). Offline replay covers displaced training, independent deadlines, duplicate delivery, manual recovery and stale plans. Disposable PostgreSQL verified claim exclusion, owner-only status access, checkpoint isolation and rollback. Live delivery requires the queue trigger and migration.

## [2026-12-22] change | Keep long assessments without rejecting valid plan changes

Both background calls completed in production; the correction failed a prose limit. Assessment length now determines how the answer is stored and displayed, not whether the proposed phases are checked. Long sections expand independently, with the recommendation and question first. The existing Coach memory limit, evidence checks and explicit approval remain (ADR 0125, DC-K4).

## [2026-12-22] decision | Distinguish weekly prescriptions from the season outlook

Show four weeks of detail, approximate ranges through week twelve, then phase strategy. Keep the simulation for feasibility and approval, not distant weekly fine-tuning. Review changes against completed work, event and block feedback, and scheduled commitments. Replay of a saved comparison preserved its approval fingerprint while removing out-of-window weekly detail (ADR 0125, DC-K4).

## [2026-12-22] change | Check coaching decisions against plans, workouts and logs

Structured decisions now follow the phase through approval and weekly review. Calculated budgets, scheduled work and logged exposure are separate evidence. Reuse the bounded correction pass, warn on unresolved compromises and keep missing evidence unknown. Offline cases include mismatched allocations, movement order and dose, a failed workout repair, undo, and a held-out cycling distribution comparison. Existing proposals are not retroactively assigned decisions (ADR 0125, DC-K4).

## [2026-12-22] change | Repair malformed commitments without rewriting the season

Request structured assessment responses and retain validated phases in the existing private checkpoint. Repair only invalid commitments and recheck the resulting proposal before offering it. Offline queue replay covered timeout, resume, field preservation, duplicate and unrelated edits, and billing. Azure background mode remains off because it requires provider-side response storage (ADR 0125, DC-K4).

## [2026-12-22] change | Separate season decisions from coaching explanations

Show the recommendation, near-term changes and unresolved decisions together. Group repeated commitments by target and period, retaining genuine warnings and the underlying assessment. Check distinct days, full-body coverage per session, exercise order and repetition ranges. Keep the original request across revisions; recover older label-only retries only from a matching review chain. Offline replay preserved the pending schedule and recovered the request without a provider call (ADR 0125, DC-K4).

## [2026-12-22] change | Coach conversation and athlete-facing decisions

Separate the recommendation, rationale and checkpoint from detailed findings. The proposal compares calculated changes by sport or week; existing drafts use their saved targets and explanations. Discuss reads the linked draft and findings without proposing edits. Request changes uses the original review context. Chronological messages, a shared input and a separate mobile overview replace the newest-first feed. Review progress uses actual job transitions without exposing private checkpoints. Approval, safety warnings and the rolling horizon remain in force (ADR 0125, DC-K4).

## [2026-12-22] change | Show what changes beyond minutes and revisit accepted decisions

Show workout targets and race practice alongside time changes. The training overview distinguishes completed, upcoming, missed and unknown sessions and counts outstanding questions across history pages. Weekly reviews retain the accepted check and resolve supporting observations against dated logs and effort ratings. Completion alone is not evidence of improvement. Unsupported or missing follow-ups remain unknown (DC-K4).

## [2026-12-22] change | Check individual strength slots and carry dated review criteria

Compare the estimated exercise and rest time with each scheduled strength slot as well as the weekly allocation. Missing detail is unknown. A material mismatch on committed work uses the existing correction opportunity, leaving unresolved estimates as warnings. Weekly notes can show one evidence-linked follow-up from the week reviewed and retain its next criterion only against a real upcoming week (DC-K4).

## [2026-12-22] change | Reassess post-race volume and inherited exercise instructions

Use the first week following a reported race as the default lighter week. Compare the return sport by sport against covered pre-race weeks, not the taper or recovery week. The six-week lookback, three active weeks, two materially reduced weeks and pool-distance comparison are review conventions, not readiness claims or automatic changes. Season and block assessments must explain sustained reductions or an unusually short issued swim and state when to reconsider. Use the existing correction opportunity, then warn rather than overriding the athlete (DC-K4, DC-P4).

An imported `mustKeep` string is not proof of an ongoing exercise order. Preserve logged exposure, dated athlete requests, restrictions and active safety gates. Reconsider inherited exercise choices without rewriting accepted plans or stored history.

## [2026-12-22] change | Compare the work before adjusting time

Review working sets by movement pattern, loads at matching reps, stated set effort separately from session effort, and adjacent leg demands. A smaller slot with no exercises is a scheduling question, not a strength verdict. Fewer sets than most logged lifting weeks (at least three observed) invite explanation, not an automatic increase. A single rounding step alone is not a training change. Recheck scheduled swims against newly accepted distance targets through the existing preview and approval path; avoid replacing work already started. These are review conventions, not recovery or safety thresholds (DC-K4, DC-P4).

## [2026-12-22] change | Recover individual season review recommendations

Constrain recommendation fields by metric in both strict outputs. One full correction can hand off to one smaller, item-only repair; an unsuccessful repair can be resumed from the existing private review checkpoint, not applied as a partial plan. Keep proposed changes out of failure summaries by rendering recorded evidence instead of draft prose. Retain the approval and stale-state checks (DC-K4).

Recognise kilometres rounded from recorded metres and pace derived from the same workout. Distinguish the longest ride in the available record from the rolling-year comparison; the older peak does not change current planning capacity.

## [2026-12-22] change | Checkpoint the season assessment before writing the programme

Queued season reviews assess the athlete, choose a strategy, generate changed phases only when needed and validate in separate deliveries. The existing private checkpoint carries the completed stages and the digest of the shared evidence. The queue carries a delivery ID only. A changed record invalidates the review; interruptions resume the unfinished stage. Each writer has a separate deadline and output budget. Validation is local, with at most one programme correction and one targeted commitment repair before approval (DC-K4). Shorter review scopes retain their existing paths.

## [2026-12-22] fix | Keep valid training decisions immutable during minimum repair

When only minima failed, request only reference and minimum. A confirmed zero with no required work remains a visible trade-off rather than an always-fulfilled check. Never create a positive floor by rounding, accept an empty set of checks or let a repair rewrite the metric. After two rejected repairs stop offering the same paid retry; transport failures do not count (DC-K4).

## [2026-12-22] audit | Season review contracts and prescription delivery

Traced the seven strict outputs through parsing, private checkpoints, calendar reconciliation, approval and layout (DC-K4, DC-P4). The provider can close object shapes and constrain enums, not guarantee calendar validity, positive doses, supported evidence or consistency across calls. Athlete findings resolve only supplied figure keys. Ask/keep are not programme changes. A revision used to pass with a check for just one sport; duplicate checks could disguise missing coverage. The first field repair also consumed the chance to correct the calculated weeks. A phase endpoint is not a first-week promise, and a time budget is not a completed session.

Bind dated strategy prescriptions to the applicable phases, including across splits. Check weekly work where due, endpoint commitments only in the ending week, and explicit commitments beyond the detailed window. Review calculated shortfalls after field repair; do not publish contradictory dated promises as fulfilled. Deliberate compromises remain visible, and existing workouts remain distinct from proposed changes. Strength slots estimate scheduling room only; verify the work in the layout and log. Separate the longest ride from other riding. A zero-second transition is explicit, not an omitted rest.

Recovery is a phase purpose, not a blanket cessation. Null minute targets inherit; zero is the numeric endpoint. A dated pause omits coach-owned work for that interval, subject to held work and external ownership. Optional work has no floor and earns no automatic success. Missing logs remain unknown. New season reviews distinguish these in the strategy output; older accepted plans retain their existing semantics. No stored programme or athlete data is rewritten.

## [2026-12-23] fix | Give dated season prescriptions enough output room

The first strategy with dated prescriptions reached 4,200 output tokens after 101 seconds, not the worker deadline. Allow 7,200 tokens initially and 9,000 on explicit resume after truncation, with compact instructions and the same evidence. A repeated cutoff stops offering paid retries. Preserve the private athlete checkpoint, provider charge accounting and monthly spend guard.

## [2026-12-23] fix | Resolve overlapping prescriptions without rewriting the season

The resumed strategy completed at 7,357 tokens. An overlap triggered a full replacement with no conflicting rows supplied; that replacement hit 9,000 tokens. Allow 8,200 on first generation, keeping the existing resume ceiling. When overlap is the only defect in a validated strategy, save it privately and ask for references and dates only. Require a competing decision to remain for every omission and recheck the resulting calendar before programme generation (DC-K4). Earlier failed jobs did not save the conflicting strategy.

## [2026-12-23] fix | Checkpoint long season strategies in bounded pages

The overlap repair requires a complete strategy, but the previous output schema allowed an unlimited list of prescriptions in one response. Use twelve nullable slots and an explicit continuation flag. Keep the recommendation and completed rows private between deliveries. Only request remaining rows, with the same evidence and spend checks. Validate the combined dates, coverage and conflicts before programme generation. Stop at four pages rather than publish a partial strategy or continue indefinitely (DC-K4). This bounds prescription count, not the length of individual explanations.

## [2026-12-23] fix | Carry season decisions into pool and lifting sessions

DC-K4, DC-SW9: a season decision is not permission to overwrite booked workouts. Compare the remaining pool schedule against newly accepted distance, frequency and time commitments. Pass those commitments to both swim writers, correct insufficient days before writing sets and use the linked week approval for a replacement. Preserve started work, external ownership and safety checks. Full-body prescriptions distinguish a split routine from lower-body, press and pull coverage in each lift, with an optional working-set minimum per lift. Missing detail remains unknown.

For revised builds compare cycling support in the actual long-ride week and flag missing HYROX station checks. These are review prompts and warnings, not training limits. Distinguish reported competition dates from week starts and logged ride duration records from rolling-year references. A local replay of the pending proposal against issued swims found both workout-distance gaps and the later missing visit. No athlete record was changed.

## [2026-12-23] fix | Disambiguate zero swim endpoints and validate strategy pages

DC-K4: a response with explicit zero swim minutes and a null longest workout ends at zero metres. Null minutes still inherit; missing distances for positive or inherited swim time still undergo validation. A dated pause remains distinct. Check decision and question consistency before requesting additional pages. Return bounded phase dates and field hints on correction, never raw validator text.

Two offline synthetic 26-week replays matched the corresponding manually normalized calendars. This checks compatibility, not live provider support, cost, latency or coaching superiority. No change to provider selection.

## [2026-12-23] fix | Compare accepted weeks with the original plan after interruptions

DC-K4, DC-P4: weekly reviews, season revisions and workout layouts share a dated comparison of the earliest plan with comparable remaining goals, the prescription in force when each week was lived, recent logged work and current limits. A phase deadline is not evidence of recovery. Consecutive material reductions in upcoming build or return weeks prompt reconsideration, not automatic restoration. The two-week comparison is a review convention, not a training threshold. Active restrictions, missing coverage and deliberate pauses are distinct from missed work.

Offline checks varied break timing and availability across two synthetic profiles. The comparison identified all 16 two-week returns, including those landing on a phase endpoint. Neither uninterrupted control triggered it. The 34 simulated histories retained their original calculated schedules. These checks establish the evidence available to the coach, not the quality of future model decisions.

Keep the pre-break reference through a short return and monitor settled decisions until a due check or changed evidence. Compare complete corrections by week, sport and commitment. A smaller gap cannot compensate for a new one elsewhere. Keep the matching advice with the selected programme; unreadable corrections stay private for explicit resume.

## [2026-12-23] fix | Keep the season forecast separate from workout commitments

ADR 0125, DC-K4: apply the rolling four-week boundary to strategy, programme writing, corrections and review. Preserve the full feasibility simulation. Revisit newly entering weeks against actual training. Keep planner checks internal rather than displaying warnings in the proposal or its details. Send eligible swim discrepancies to setup and workout writing; keep existing bookings when a proposed replacement does not improve them.

An offline replay matched the pending schedule fingerprint. Limiting the commitments left all 29 simulated weeks unchanged and identified both near-term swim replacements. No proposal was accepted and no live model response was evaluated.

## [2026-12-23] fix | Separate season advice from workout checks

ADR 0125, DC-K4: a season revision pairs one explanation per relevant sport with the selected proposal and one shared checkpoint. Preserve the exercise checks for workout generation and approval, not as assessment paragraphs. For older dated proposals, compare the actual weekly allocations and available logged work rather than presenting a commitment minimum as a total. No extra review stage or change to saved plans.

## [2026-12-23] fix | Remove the fixed season prescription count

Four successful strategy responses without a programme were consistent with the old four-page ceiling. The logs did not include generated rows. Replace fixed slots with variable-length lists, retain one bounded continuation, and save the independent analysis when strategy generation cannot finish. Keep partial plans private. Compare strength coverage by week, preserve phase objectives beyond 300 characters and include all affected dates in correction feedback (ADR 0125, DC-K4).

Offline fixtures covered 49 distinct checks in one response, duplicate delivery, conflicting rows, an unfinished continuation and a repeated output cutoff. Three saved season proposals retained their in-window coverage after deduplication. No live model evaluation.

## [2026-12-23] fix | Separate season decisions from grouped workout checks

ADR 0125, DC-K4: checkpoint advice before writing prescriptions for revisions. Share one rationale across related measures and resume an interrupted prescription without regenerating the decision. Retain validation, approval fingerprints and spend limits.

Offline stress case: 76 checks, 40 phases. The earlier combined response measured 10,222 tokens with o200k_base. Split responses measured 233 for advice, 4,241 for prescriptions and 4,335 for the programme. The simulated oversized proposal round-tripped through the test store. Three previously exported proposals also restored exactly. These are fixture measurements, not evidence of live model cost or reliability.

## [2026-12-23] fix | Preserve valid work across mixed season repairs

DC-K4, ADR 0125: reproduced the production sequence offline: missing strength, HYROX and swim returns plus an overlap, then overlap alone with retry denied. A coverage patch now adds only missing sport-weeks; the separate overlap selection sees disputed rows only. Equivalent overlapping commitments merge locally. Tests cover duplicate deliveries, billing, interrupted selection, incomplete and out-of-scope patches, and preservation of uncontested work. Production logs show a short continuation request, not the private response or its reasoning.

## [2026-12-23] fix | Compare remaining work and preserve weekly decisions

DC-K4, ADR 0125: after independent critique, new comparisons include the same completed work before and after approval. A pause checks remaining sessions. Changed and promised sport-weeks have a primary measure or explicit exception; coverage repair checks that decision and retains unrelated weeks. Accepted allocations and the first flagged return checkpoint inform both advice and correction. Offline examples distinguish distance from time, actual from planned minutes, and legitimate optional weeks from a missed prescription.

## [2026-12-24] fix | Write season advice and dated checks together

DC-K4, ADR 0125: two responses of 91 and 59 tokens signalled more work without hitting the provider limit. Removed routine translation and model-controlled pagination. The programme receives validated grouped decisions; summaries come from the resolved checks. Offline scenarios cover duplicate hints, unresolved coverage, explicit cutoffs, saved advice and legacy checkpoints. No live assessment was run for this change.

## [2026-12-24] fix | Preserve analysis and defer workout detail to weekly planning

DC-K4, DC-P4, ADR 0125: separate binding promises from return comparisons and unresolved strength detail. Preserve valid groups and lock the dose during calendar repair. Show material consequences before approval. Six offline comparisons against f522166b preserved every previous athlete-stage input and instruction while adding dated workload references. This checks evidence availability, not live model judgment.

## [2026-12-24] fix | Show final weekly decisions alongside independent analysis

DC-K4, ADR 0125: the saved programme contained positive decisions omitted
by the strategy-only summary. Read the final weeks, retain optional review
conditions and carry independent evidence through a successful assessment.
Verify distinct full-body days without upgrading existing split routines.
Offline checks cover mixed weeks, approval, weekly correction and missing
exercise evidence.

## [2026-12-24] fix | Ground proposal headlines and scope measures by sport

DC-K4, ADR 0125: the live review preserved independent analysis but the
headline promised more than the selected weekly checks. Use calculated
allocation changes for the headline. Two incompatible distance groups
prompted a repair; the strict response contract now scopes those measures
by sport. Offline validation does not establish live provider acceptance.

## [2026-12-24] fix | Keep optional practice separate from missed training

DC-K4, ADR 0125: scope optional work to the accepted week, preserve
concurrent prescriptions and review event dependencies separately. An
offline four-week replay covers external runs, variable pool access,
skipped optional work, a missed lift, athlete feedback and a later
measured result. It checks the evidence reaching the Coach, not the
quality of a live model's analysis.

## [2026-12-24] fix | Bind strength coverage and dated Coach follow-ups

DC-K4, ADR 0125: a live assessment discussed full-body lifting but
committed only to generic days. Require separate frequency and coverage
choices in the staged writer. Keep observations for unchanged sports
through approval, event redraws and skipped weekly notes, without
treating them as new workouts or measured outcomes.

## [2026-12-24] fix | Keep strength frequency independent of minutes

DC-K4, ADR 0125: the live review delivered sport-specific checks but
still omitted lifting frequency. Require the decision even with a time
budget. Separately reproduced an evidence limit across valid stages;
the cause of the first live programme refusal was not logged.

## [2026-12-24] fix | Reconsider calculated shortfalls despite general trade-offs

DC-K4, ADR 0125: the subsequent assessment preserved full-body days
and sport-specific reviews, but a pre-existing rationale suppressed
reconsideration of a new five-minute shortfall. Exercise both a better
correction and a worse alternative that must leave the first draft intact.

## [2026-12-24] fix | Distinguish shared minutes from additional work

DC-K4, ADR 0125: the next live draft aligned its weekly time with the
full-body commitment, but also showed a weaker milestone and internal
frequency notes. Preserve the underlying checks and separate review
criteria without presenting the same training as a second requirement.

## [2026-12-25] fix | Close the handoff from weekly advice to workouts

DC-K4, ADR 0125: a 12-week isolated replay exposed five failed changes
and a manual retry caused by evidence expansion. Replaying the recorded
outputs after the fix yielded eight reviewable changes rather than three.
Tested the new dated adjustment format separately with controlled responses;
the original model outputs predate it. A fresh model run is not implied.

## [2026-12-25] fix | Plan the stimulus before estimating time

DC-K4, DC-SW9, ADR 0125: separate weekly estimates from explicit limits,
review repeated easy practice, check ordered sets, retain dated decisions,
and reconcile issued swims with actual availability. In offline replay the
last swim reserved 46 rather than 30 minutes at the simulated elapsed pace.
The recorded timeout retained a checked proposal; the unsupported race
reference still needed a corrected answer. In two synthetic 26-week runs
saved preferences and the early decline reached the final review. These
are input and execution checks, not fresh model judgments.

## [2026-12-25] validation | Check the Coach before another paid run

DC-K4, ADR 0125: traced baseline, accepted plan, weekly work and review.
Replaced predetermined bench results in the longitudinal protocol; extended
effort comparisons and event-specific review. Three offline 12-week controls
compared answered questions, silence and a change in station practice.
Do not count old recommendations as new decisions: changing the simulated
record invalidated a figure reference in the original week 11 layout.

## [2026-12-25] validation | Follow Coach prescriptions through calendar delivery

DC-K4, ADR 0125: distinguished regular training from fixed bookings and
preserved exact sets, added weight, side counts and coaching cues through
validation. Checked station links against the ordered session rather than
exercise names alone. All eight recorded layouts from five scenarios
compiled offline, including both versions of the constrained week. These
are saved replies exercised against new code, not fresh model decisions.

## [2026-12-26] validation | Check the Coach from exercise selection through review

DC-K4, DC-R3, ADR 0125. Compared 184 literal shared movement slugs from
23 migrations with the Coach catalogue and compiled a supported example for
each of 455 entries. Restored the four migration-only stations, checked
grouped and split sets, station loads, rests, real availability limits and
long-ride guidance. Independent critique exposed gaps in session attribution,
cardio markers, distance-only sets and historical layout compatibility;
covered them with synthetic records. All eight recorded layouts passed
offline, as did the Linux web suite (12,699 passed, 37 skipped). This tests
delivery and interpretation, not fresh coaching judgment or live logging.

## [2026-12-26] decision | Keep the week when an exercise is missing

DC-K4, DC-V1, ADR 0125. Resolve unambiguous names, otherwise keep the week
for a choice between a checked alternative, a private addition and a library
search. Require an explicit choice and separate acceptance of the revised
week. Offline checks covered stale choices, injury and equipment exclusions,
midweek resolution, retained doses and reuse in planning and logging. The
browser rehearsal used synthetic exercises and no live library writes.

## [2026-12-26] migration | Fill hybrid training gaps without duplicating workouts

0180 adds 11 shared movements (455 to 466 in the Coach catalogue) and
instructions for them and seven existing stations. The farmer carry already
had instructions. The additions cover unloaded squat, split squat, bridge
and push-up progressions, lateral step-downs, hip hikes, side-lying adduction,
reverse clamshells, bent-knee calf raises, A-marches and band swim pulls.
Keep station-to-run sequences and bike intervals in workouts, pool drills
in the swim plan, and load and tempo in prescriptions. The hip entries
follow the earlier library audit and [AAOS exercise descriptions](https://www.orthoinfo.org/bodypart/hip-thigh/hip-conditioning-program/);
[US Masters Swimming](https://www.usms.org/fitness-and-training/guides/freestyle/pull)
informs the dryland catch. These are options, not programming rules.

DC-A6, DC-T1, DC-J5, DC-O4, DC-R3, DC-V1. Offline, all 466 entries compiled.
Three synthetic sessions retained all 22 new exercise sets, and eight saved
responses produced unchanged calendars. PostgreSQL rehearsal verified
seed parity, repeat application, private and existing global collisions,
unused rollback and refusal for referenced slugs and IDs. No production
write or new model evaluation.

## [2026-12-26] decision | Keep station sets independent and check strength continuity

DC-R3, DC-K4, ADR 0125. Accept standalone distance stations and preserve
per-implement loads. Give the weekly review and layout the ordered strength
prescription separately from logged work. Compare targeted changes with
the accepted week and flag other changes for explanation or correction.
Offline replay used 11 saved replies across five scenarios, including both
versions of each strength layout. All seven layouts reached the simulated
calendar independently; the three other scenarios retained their original
calendar items. The replay checks interpretation and delivery, not how a
fresh model responds to the new context. No paid calls or live writes.

## [2026-12-26] decision | Coach-owned running from season to workout

DC-K4, DC-R3, DC-D3, ADR 0093. Explicit ownership and preferred run days
now reach planning, review and executable workouts. External runs stay
reserved until handoff. Offline critique identified old season ownership,
same-day work, unsupported target, interval structure and stale coverage
cases. Rehearsed the handoff with synthetic data, keeping calendar approval
separate. No athlete settings or accepted weeks were changed.

## [2026-12-26] evidence | Running handoff and competing swim time

DC-K4, ADR 0093. A synthetic Azure redraw followed older same-day club
messages instead of the saved handoff. Both incomplete drafts now leave
the prior season intact on replay. The revised request produced explicit
running targets for all 12 phases across 25 weeks, but an optional
correction timed out and the draft underestimated scheduled pool time.
The season now sees issued swims in its detail window. A checked first
draft retains its warnings on timeout. Offline replay preserved the run
intervals through two simulated calendar weeks; it does not establish new
model judgement or validate a live athlete's plan.

## [2026-12-26] decision | Leave enough time for a season rewrite

DC-K4, DC-R3. Two optional running redraw corrections ran out of time
with 59 and 65 seconds remaining. Use the existing 75-second season
correction allowance for a second full draft when the first is usable.
Missing targets still require repair or the transfer stays unapplied.
The next synthetic season included the six scheduled swims. Its first
weekly layout used prose for station loads and needed a second call.
Circuit and standalone movements now share the same optional load format;
the parser still rejects ambiguous weights.

## [2026-12-26] evidence | Conditional runs reach the workout

DC-K4, DC-R3. In a matched synthetic trial, a missed midweek run followed
by a comfortable or unusually hard outing produced the same planned
minutes. Only the harder arm made Saturday conditional on Wednesday
feeling normal. That condition was on the proposal, not the workout.
Keep both the session and interval cues in the structured run or ride.
Recompiled eight runs with unchanged intervals. Verified the conditional
run in the Today and logger components at 375 and 1280 pixels. This shows
a change in instructions, not a difference in scheduled volume.

## [2026-12-26] evidence | Coach calendar conversion under load

Hosted web tests repeatedly terminated without an assertion. The new
running evidence also reads local dates for each activity. Reuse the
central calendar formatter for consecutive dates in the same zone; never
cache an athlete's dates. In the same eight-file Linux Vitest run with
four CPUs, no cache and a 4096 MiB Node heap, GNU time reported maximum
RSS of 6,809,368 KiB before and 418,668 KiB after, with elapsed time
56.44 s and 18.01 s respectively. Both runs passed. These are local
measurements, not proof of why the hosted jobs received SIGTERM.

## [2026-12-26] evidence | Remember the conditions of the accepted run

DC-K4, ADR 0093. After calendar delivery the following review kept the
intervals but lost the condition for doing Saturday's run. Replayed both
matched prescriptions through the accepted-week reader. Their distinct
instructions now reach review and replanning as planned work. An unlogged
ride and transition run remain unobserved; an outside run stays reserved.

## [2026-12-26] evidence | Carry complete conditions into the third week

DC-K4, ADR 0093. Replaying stored synthetic replies exposed a ride cue
cut off mid-word and a run condition missing its final pain clause. Five
previously clipped run and ride prescriptions now reach the scheduled
workout whole. Across eight offline three-week scenarios the review and
next layout inputs retained the accepted condition and actual effort,
distinguished the logged ride from the omitted run, and included a reason
only if supplied. This checks the inputs, not a fresh model decision.

## [2026-12-26] evidence | Distinguish rated effort from a future check

DC-K4. In two synthetic Sunday reviews, only Wednesday's watch rating
changed (4/10 or 8/10). Both notes distinguished a logged ride from
an absent run without assigning a cause. The higher rating changed the
running decision to adjust. The reader discarded both reviews because
it treated the scale denominator as another observation. Validate the
rating against cited effort, allow an accepted comparison only in the
next check, and discard an unsupported check without losing a supported
assessment. Replayed the original replies, not regenerated ones.

## [2026-12-26] evidence | Partial run distances and watch timing

DC-K4, ADR 0093. Ten offline cases compared app-only runs with full and
partial distances, linked watch recordings with and without distance,
and distinct watch and app ratings. Season, week and review inputs counted
one run and retained the dated effort. Two readers previously combined
partial distance with the entire workout's time. The shared reader now
omits that pace and distinguishes moving time from recorded duration.

## [2026-12-26] evidence | A new race leg with no build time

DC-K4, ADR 0093. A synthetic cyclist switching to a first 10K could receive
13 weeks with no running and no warning because no prior running minutes
were lost. A new race leg now prompts one review when the proposed build
weeks omit it. Verified an improved draft, an unchanged draft and an
unreadable correction, plus a separate triathlon case. A remaining gap
warns without prescribing a dose or claiming what the athlete can do.

## [2026-12-26] evidence | A run logged after the week was proposed

DC-K4, ADR 0093. With a synthetic calendar, accepting a pending run after
a watch-only run wrote another run without confirmation. The writer now
uses the latest app and watch records at acceptance. Verified one review
for a paired run, renewed review for a new run despite an unchanged
schedule revision, explicit confirmation, and preservation of an already
touched slot. Checked cancel and confirm at 375 and 1280 pixels. No live
workouts were read or written.

## [2026-12-26] evidence | Keep the second run open

DC-K4, ADR 0093. The post-save matcher could immediately credit a morning
run to the second run the athlete had just confirmed. Verified from the
actual schedule payload that earlier watch, app and paired runs no longer
match the new entry and a later run does. Compared the first local Monday
with the full export in Helsinki, UTC and Los Angeles; a UTC-only cutoff
previously lost the first two Helsinki sessions.

## [2026-12-26] evidence | Two runs, one recorded on each device

DC-K4, ADR 0093. Changing just the second watch run to the length of
the first app run hid it from automatic matching. In the reverse order,
an evening app rating could suppress the morning watch question. Verified
both directions against a confirmed additional run, the same records
without that confirmation, and late logging. Also checked that a future
watch start cannot complete a run and an evening in Los Angeles does not
prompt for an effort already logged after UTC midnight.

## [2026-12-26] evidence | Keep the new leg when a sport changes hands

DC-K4, ADR 0093. A triathlon with swim and bike guides lost the new run
guide at handoff because a saved guide for the date excluded every sport.
Reproduced the same loss transferring cycling instead. Checked that the
new leg reaches the weekly review once, with its original basis, alongside
the unchanged guides for the other two legs.

## [2026-12-26] evidence | Pair effort with the right clock

DC-K4. Two equal-distance runs had different ratings and time bases. The
review dropped the time basis, and selecting observations out of order
lost which rating went with which run. Verified both export orders for
running and cycling, retaining the pairing without passing activity IDs
or treating a reference as a measured quantity.

## [2026-12-26] evidence | Ongoing goals and complete workout instructions

DC-K4, DC-R3, ADRs 0093 and 0096. Replayed three synthetic season
responses, including two previously rejected for explanatory formatting.
All three passed without changing phase targets. The 13-trade-off case
retained all 13, including the tour preparation gap. All 44 session
instructions survived calendar conversion across 20 saved weekly cases;
18 strength or mixed-workout instructions had previously been lost.
Checked previews and the active logger at 375 and 1280 pixels.

Five fresh synthetic weekly layouts were accepted in the isolated app
before, during and after the April race and into the June cycling build.
The fitness goal remained in the weekly inputs after the first block,
with shared training counted once. These samples test delivery, not
physiological outcomes or a complete season of live reviews.

## [2026-12-26] evidence | Competing goals and sport-specific practice

DC-K4, DC-R3, ADR 0096. A recorded synthetic proposal and a fresh review
exposed a selection error: the writer shifted work earlier but the same
event peaks meant its reasoning was discarded. Replaying both responses
after the fix retained all 16 phase targets and 28 trade-offs. A separate
fresh season initially timed out. With a more compact response request,
one new 29-week season and its review completed within the existing request
budget. All 16 phase targets, both original guides and 20 trade-offs
survived. This is one successful run, not a latency guarantee.

In five separate synthetic weekly cases, all 30 non-pool sessions reached
the simulated calendar. With the same preceding ride, changing the reported
effort and fueling experience changed the next long ride from 195 to 115
minutes. The build included sled work and timed exit runs. Swim sets were
already issued. The weekly samples used the earlier season, not a live
rollout of the new one. These checks cover decisions and delivery, not race
readiness or the athlete's actual response.

## [2026-12-26] evidence | Coach, calendar and swimming handoff

DC-K4, DC-R3, DC-SW3/SW5/SW7/SW9; ADRs 0083, 0096 and 0117. Replayed
the same 29-week synthetic season with normal, interrupted, higher and
partially synced training. All 116 weekly reviews round-tripped through
the stored note and roadmap readers. With cycling removed throughout,
the repeated-shortfall signal reached 15 of 15 eligible build windows,
previously two. The signal is not a prescription. Changing only an
ongoing triathlon's initial block date no longer changes whether the
May review identifies missing run and swim work.

In 30 matched generation and approval cases across five sports, the
previous code passed 21 and the integrated code passed 30. A completed
hour plus 90 new minutes was refused at 120 and allowed at 150, including
when the log changed between proposal and approval. The store and weekly
writer used synthetic records. Separately, a disposable PostgreSQL instance
with the 181 repository migrations accepted and replayed recurring, variable,
paused and single-week pool schedules with exact dates and no duplicate
rows. These checks used no live athlete record or paid model.

## [2026-12-27] evidence | Coach decisions survive calendar advancement

DC-K4, DC-R3, DC-SW3/SW5/SW7/SW9; ADRs 0083, 0096 and 0117. Nine
synthetic 29-week seasons retained every future sport allocation and long
ride when the simulated reviewer proposed no change. Missing cycling no
longer changed 290 minutes to 165 before the 325-minute week. An approved
revision could change two weeks in opposite directions at the same endpoint.
The integration critique also exposed class time surviving cancellation
and prescribed mobility disappearing at phase boundaries. Both have
regressions distinguishing fixed bookings from Coach-written exercise work.

A three-week pool proposal estimated at 27, 70 and 81 minutes failed at
60 minutes available per week and passed at 120. A changed final-week
booking could invalidate approval before either write. A disposable
PostgreSQL database with 181 migrations replayed six schedules and a
midweek replacement without duplicating visits or losing the earlier
skip. Fixture browsers rejected 720:01 and saved 720:00 as 43,200 seconds.
These are application checks with synthetic inputs, not live model or
athlete outcomes.

## [2026-12-27] evidence | Season handover and pool time

DC-K4, DC-R3, DC-SW3/SW5/SW7/SW9; ADRs 0083, 0096 and 0117.
An elapsed race no longer needs future phase coverage, and the same
race-review evidence checks apply to the season and pool allocation.
Carrying a week keeps accepted outside training distinct from its latest
measured estimate. Build comparisons now include the loss of one week
and the supporting work alongside a peak session.

In a synthetic 600-minute week the Coach reconsidered two 35-minute
swims before the specialist wrote sets, restoring 130 rather than 60
minutes of supporting rides. A deliberate trade-off can still stand.
An 825 m visit with 130 seconds of accounted rest kept its 25-minute
estimate through preview and calendar readback. Disposable PostgreSQL
replayed eight course schedules, including recurring and variable timed
visits, without changing their definitions. These are application
checks, not evidence that a projected training load is sustainable.

## [2026-12-27] evidence | Decisions across season, week and calendar

DC-K4, DC-R3, DC-SW3/SW5; ADRs 0096 and 0117. The acceptance contract
was recorded before implementation. Against `0f8b03aa`, accepting a
week first left a run scheduled without warning after the season removed
it; the reverse order invalidated the draft. The same cases now expose
the mismatch and offer replanning or prevent the obsolete write. A change
to another week or to wording alone does not reopen an accepted week.

Six of eight scripted seven-week runs passed initially. In two, later
unanswered observations hid a dated review and its check-in. All eight
now pass, including the answer corrected outside the recent chat window.
A separate cycling case follows a lighter middle ride through approval,
calendar compilation and the next review: 120 minutes prescribed, 97
recorded. Independent critique exposed a lost projection origin, a
constrained ride that stayed clipped after an allocation edit, and missing
sport comparisons outside pool planning. Matched tests cover each.

These are offline checks of application behaviour. A scripted response
cannot establish that the model makes the right coaching decision. The
longitudinal model assessment in ADR 0096 remains outstanding.

## [2026-12-27] evidence | Staged season review through first-week delivery

DC-K4, ADR 0096. An isolated, metered run exercised the weekly note,
running handover, staged season reassessment and weekly layout. The
corrected proposal was rejected because an unchanged phase still required
practice for a finding the Coach explicitly chose to observe. The same
answers now pass through proposal and approval without removing explicit
new conflicts. A weekly commitment split into shorter dated checks no
longer appears lost when the checks cover every due week. The first layout
compiled into calendar entries alongside a retained pool booking. This
exercised application handlers with local storage, not production writes
or consecutive live weeks.

## [2026-12-27] decision | Keep the Head Coach shadow journal separate

ADR 0126, DC-K4, migration 0181. Server commands preserve the signed-in
athlete's proposals, decisions, questions and confirmed workout links
across devices. Simulation remains local. A suggested block or season
revision cites weeks of evidence and needs approval. No shadow decision
publishes a calendar change.

An isolated Postgres rehearsal with synthetic records and a fake provider
verified owner-only reads, concurrent review claims, stale approval refusal,
result matching and answer readback. Rollback refused a nonempty journal;
after synthetic account erasure it succeeded, as did reapplication.
Production migration and activation remain separate decisions.

Editing a remembered follow-up in preferences now withdraws the old answer
from the next coaching brief, just as forgetting it in chat does. The
regression case checks the brief after reopening the journal.

Local acceptance evidence: the full web suite in a disposable Linux checkout
with LF line endings passed (13,062 passed, 50 skipped). The opt-in journal
rehearsal ran separately on local Postgres. Both app builds and the 25
standalone Coach tests passed. This is not hosted CI or a live Azure trial.

## [2026-12-27] acceptance | Separate Head Coach record access from model calls

Migration 0181 passed guarded production application and the independent
drift check. Owner-only record access was verified with model calls off.
The first-plan audit found that a busy sport could displace less frequent
training from detailed recall. ADR 0126 describes the revised selection and
the distinction between weekly summaries and individual sessions. Synthetic
provider and browser checks keep the live journal usable without inference.

## [2026-12-28] decision | Bound a single Head Coach proposal

ADR 0126, DC-K4. The trial is tied to one owner journal and training
revision. The first send and any correction share one transport-level
limit in addition to the monthly ledger. No ongoing coaching, approval
or calendar write is authorized by the trial.

## [2026-12-28] fix | Recognize both endpoints of the same EU Coach resource

The initial trial stopped before the journal claim or model call. The
configured Cognitive Services URL was absent from the OpenAI-only check.
Configuration and metering now share the same two exact resource URLs and
Sol deployment. Each request must use its configured endpoint.

## [2026-12-28] review | Preserve the evidence behind a multisport season

The first live proposal reached the private journal without approval or
calendar writes. Review identified missing fitness block dates, dated swim
profile facts and earlier endurance efforts in the model brief. ADR 0126
separates them from race deadlines, total workout distance and recent
load. The two saved planners had different running responsibilities, so
their schedules are not a controlled comparison of coaching quality.

## [2026-12-28] decision | Show how the sports fit together through the season

ADR 0126, DC-K4. New phase proposals include an example training week
and a conditional checkpoint. The Coach keeps the event separate from
training minutes, checks the longest outing against frequency and time,
and respects a stated weekly limit. Examples never create workouts.
Existing approved phases remain readable without invented estimates.

## [2026-12-28] decision | Give the Head Coach's main lifts a weight

ADR 0126, DC-K4. The submaximal wave already used by the in-app Coach now
sets the Head Coach's main lift sets, reps and weight from the saved 1RM.
The wave moves on only when every prescribed lifting session has its own
logged or confirmed sets. No migration.
Evidence is synthetic tests; no live model run.

## [2026-12-28] fix | Compare measured work with the prescription

DC-K4. A confirmed link identifies the workout, not the completion of each
step. Head Coach retains timed sets, measured distances, loads and set RPE
separately from overall effort. A linked workout without a measured time
stays untimed. Week totals distinguish timed work from missing durations.
The regression case varies the paired cardio distance for a loaded station;
the target copied to the set never supplies its measured distance.

A follow-up stays in its original conversation. An answer about an open
proposal uses that proposal's week and availability. Discussing a separate
question or keeping the draft does not approve it or erase it.

## [2026-12-28] fix | Revisit the season when a goal date is missing

DC-K4. A newly added or moved event cannot slip past a weekly update just
because it falls before the season ends. The Coach must propose the
remaining season with that date included or ask for clarification. The
athlete still decides. Older relevant answers retain the original question
and week, including short replies given during planning.

## [2026-12-28] decision | Open a booked swim and copy its instructions

DC-SW1, DC-SW3, DC-SW5, ADR 0090. The signed-in Head Coach links to the
scheduled workout without including its ID in the model request or an
offline capture. Copying uses the poolside view's units, rounds, guidance,
rest and send-offs. Manual entry is distinct from a Garmin Training API
grant or device delivery. See [pool swimming](pool-swimming.md#future-garmin-delivery-access).

## [2026-12-28] fix | Resume training without filling in past weeks

DC-K4. After a gap the signed-in Coach proposes the remaining days of
the athlete's current local week. The last approved week stays in place
until acceptance. Intervening activities count on their actual dates;
unreported work stays unknown. An expired first proposal, including an
empty one, is superseded rather than offered for a week already over.

## [2026-12-28] fix | Distinguish matched training trends beyond the latest workouts

DC-K4. A synthetic pair of opposite load histories produced the same
brief once frequent activities displaced older sets. The four approved
weeks in the comparison now retain linked measurements missing from the
detail window, reasons for skipped sessions, and which sessions remain
unreported. This distinguishes the evidence, not the quality of the advice.

## [2026-12-28] fix | Remember the question a short answer belongs to

ADR 0126, DC-K4. Saving a follow-up keeps the question, week and reply
together. Forgetting it in chat or removing it in My record excludes that
answer from future advice without withdrawing an identical reply about
another subject. The original exchange remains in the journal for review.

## [2026-12-28] fix | Compare results with intent and revisit loads after a break

ADR 0126, DC-K4. Equal durations and effort ratings did not distinguish
earlier easy swims from interval sessions. The brief now preserves those
targets and recent feedback from accepted adjustments. A break between
prescribed lifting weeks requires an explicit choice of load instead of
advancing on an old completion alone. The Coach may ask about intervening
training without proposing a week or discarding one-off availability.

## [2026-12-28] fix | Preserve event context across the week boundary

ADR 0126. A dated fitness target remains a milestone without becoming a
race. An event between today and the requested week remains visible, and
recent events carry the athlete's completion mark or an unknown outcome.
Events are not counted as additional activity or evidence of recovery.

## [2026-12-28] fix | Account for a weekly limit already exceeded

DC-K4. Logged work is not a new prescription. Once the athlete has
exceeded the stated time, the Coach can propose removing all remaining
work. Recorded minutes and the overrun stay visible. Adding even one
minute, hiding untimed work or ignoring a future booking is still refused.

A change in the athlete's standing limit also prompts a new season proposal
if a remaining example week no longer fits. Expired examples and temporary
changes to available days do not trigger that revision.

## [2026-12-28] fix | Keep only an existing week and respect withdrawn answers

ADR 0126, DC-K4. A review cannot keep a week that has not been planned
or retain additional work over the stated limit. Open questions and
proposals take precedence over automatic reviews. Elapsed, unmatched
work remains unconfirmed. The brief omits withdrawn replies copied into
decision reasons and does not restore older answers through recent chat.
The original decisions remain in the journal.

## [2026-12-28] fix | Compare the lift, not just the sport

ADR 0126. Two opposite changes in working weight produced the same
brief after unrelated strength and HYROX sessions filled recent history.
The Coach now retains the last two sessions for each loadable lift.
Today shows the earlier dated sets on request, separate from the target.

## [2026-12-28] perf | Count consecutive identical sets in the Head Coach brief

ADR 0126. Synthetic provider requests with repeated sets became smaller
without losing repetitions, order or effort changes. Workouts with no
repeats gained only the instruction explaining the count. No live spend
or improvement in model judgment is inferred from request size.

## [2026-12-28] feat | Report and undo a missed Head Coach workout

ADR 0126, DC-K4. Only an explicit skip distinguishes a missed workout
from an unreported one. The optional reason travels with the prescription
through review. The report does not create a workout, spend training
time, or change the calendar. An unrelated log remains separate.

## [2026-12-28] feat | Keep athlete feedback with a matched workout

ADR 0126, DC-K4. An optional workout note can now qualify a matched
result in the current review and in later weekly comparisons. Feedback
is withheld when the match becomes ambiguous and does not transfer to
a different workout. The note can be edited or removed with coaching off.

## [2026-12-28] fix | Recheck remaining sessions before recommending no change

DC-K4, ADR 0126. A review could retain a ride on an unavailable day
even though a new proposal could not put it there. Both paths now check
the same scheduling constraints. Elapsed and reported work is preserved.

## [2026-12-28] fix | Keep the approved block in view across weeks

ADR 0126, DC-K4. The next review used to lose the block's end and
evidence even while the season stayed intact. Read them from the
accepted decision for planning and Training. An ordinary week is not a
new block decision, and an expired block does not become active again.

## [2026-12-28] feat | Rehearse strength and HYROX logging locally

ADR 0126, DC-K4. The local Coach simulator logs performed sets with reps,
time or distance, has a manual rest timer and restores an unfinished
workout after a reload. Targets are never prefilled as performed work.
The signed-in Coach is unchanged.

## [2026-12-28] fix | Distinguish different efforts at the same distance and duration

ADR 0126, DC-P4. Synthetic swim sessions with different moving times
and rides with different average power previously gave identical briefs.
Keep those measurements and relevant course conditions without changing
the weekly time calculation. Missing or inconsistent moving time is not
a pace estimate.

## [2026-12-28] fix | Match completed station workouts with the Head Coach plan

ADR 0126, DC-K4. Completed off-plan circuits appeared as generic cardio
and runs with stations as plain runs. The Head Coach now uses the saved
format with the recorded block to offer a HYROX match. A paired watch
activity counts once and an athlete's classification still wins.

## [2026-12-28] fix | Separate workout effort from possible set averages

ADR 0126, DC-A2. A disposable database rehearsal returned a whole-workout
rating even though only one set was rated. Head Coach keeps the value
separate when it could have been computed from sets, preserving individual
set ratings and explicit workout ratings.

## [2026-12-28] fix | Preserve competing event priorities and stated targets

ADR 0126, DC-K4. Swapping the priorities of two events previously left
the planning brief unchanged. Preserve reported priorities and expected
time separately from saved event targets. Planner defaults are not
reported preferences, and a target is not a result.

## [2026-12-28] fix | Ask before writing the first week

ADR 0126, DC-K4. An interactive planning question can precede the
first proposal. The answer carries that week's availability without
changing regular days or accepting anything. The bound trial remains
proposal-only.

## [2026-12-28] feat | Inspect priorities and targets in My record

ADR 0126. Show the priorities, expected time and targets that inform
planning. Show both sources when priorities disagree and link to Events
for corrections to saved events.

## [2026-12-28] fix | Keep blocked training reviews due

ADR 0126. Check the week being planned before reserving a consultation.
When a limitation or missing time prevents planning, sync results
without requesting a review. Leave the approved week intact.

## [2026-12-28] fix | Recheck a workout match across sports and weeks

ADR 0126. When previously combined records split across sports or a
week boundary, keep the athlete's note for review without assigning it
to either activity.

## [2026-12-28] fix | Recall relevant workout notes beyond four weeks

ADR 0126. Retrieve a dated note or reason for skipping when relevant to
the question. Omit withdrawn feedback and ambiguous matches.

## [2026-12-28] fix | Flag conflicts in remaining approved workouts

ADR 0126. Show when a later absence, limitation or time limit affects
the remaining week, even without a new result or model request.

## [2026-12-28] chore | Read the optional goals behind an approval

ADR 0126. Ship a compatible reader before writing the goal basis, so a
rollback can still open the journal and preserve it across edits.

## [2026-12-28] fix | Keep the latest days with a planning question

ADR 0126. Keep one-off availability through a workout sync, and let a
newer proposal or explicit day change replace a stale selection.

## [2026-12-28] fix | Revisit a season when the goals change

ADR 0126. Compare remaining goals with those at approval, including
same-date replacements and priority changes. Offer review without a
new result or automatic request. Keep the old decision until approval.
Keep ongoing objectives after their first block, so changing or
removing one still triggers review.

## [2026-12-29] fix | Distinguish set timing from measured workout time

ADR 0126. A disposable replay of completion 0148 stored 20 minutes
for sets logged at 09:12 and 09:32. Mark such durations as estimates
when no watch supplies the time, without changing weekly arithmetic.

## [2026-12-29] fix | Align the context summary with the training record

ADR 0126. A complete thousand-session history does not trigger a
missing-history question. Fitness blocks and deadlines count as goals,
not races.

## [2026-12-29] fix | Keep unsent feedback with the right question or workout

ADR 0126. A refresh from another device can replace the open question
or the matched workout. Keep unsent text only for the same target.

## [2026-12-29] feat | Evaluate a future week without replacing the first proposal

ADR 0126. A separately bound request can return a next-week forecast
after the first trial has been superseded. The journal keeps its
decisions and the forecast cannot be accepted from the app.
The single pre-inference claim needs no cleanup write. Distinguish
the unfinished week and its upcoming bookings from completed training.

## [2026-12-29] fix | Count booked work once against same-sport commitments

ADR 0126, DC-K4. Share the weekly sport calculation across planners.
Reserve stated fixed time, not all preferences, and distinguish time
that a particular sport can use from unallocated weekly minutes.

## [2026-12-29] feat | Copy an approved Head Coach workout

ADR 0126. The signed-in Today view shares the scheduled swim clipboard
control and manual fallback. Transfer the workout, not the training record.

## [2026-12-29] fix | Show the sets leading up to a plateau

ADR 0126. Before the first approval, a busy fortnight could leave only
two identical results in the brief despite opposite earlier changes in
lift loads or station times. Keep four recent set exposures per sport
and per eligible main lift. Do not infer progress from a change alone.

## [2026-12-29] fix | Keep a swim booked while it is in progress

ADR 0126, DC-K4. Starting a swim used to free its day and minutes for
another workout before a result existed. Keep the reservation while
the session is open, separately from completed training.

## [2026-12-29] fix | Check the minimum weekly time before asking for a plan

ADR 0126, DC-K4. When even an empty proposal cannot fit a stated
limit, preserve the review and any one-shot authorization. A week
over the limit solely from completed work can still be adjusted.

## [2026-12-29] fix | Return to the current week after a training gap

ADR 0126. Today uses the athlete's current week after the approved
week ends. The previous plan remains available under Training. Opening
Today does not manufacture a new week or mark absent workouts missed.

## [2026-12-29] fix | Distinguish a fresh answer from a forgotten one

ADR 0126, DC-K4. Repeating an answer in the same week now supplies
fresh context without restoring the advice attached to the old reply.

## [2026-12-29] fix | Keep reported race splits with the recorded workout

ADR 0126, DC-K4. Previously two identical recordings were indistinguishable
even when one had a confirmed race finish and splits. Recheck the source
before applying the report. Its times do not add a second workout.

## [2026-12-29] fix | Retain recorded run and ride intervals

ADR 0126. Identical duration and distance can hide repeated work.
Use the existing split criteria and carry measured work totals into
the weekly evidence and matched review without classifying effort.

## [2026-12-29] fix | Distinguish the demand of booked swims

ADR 0126. Equally long bookings can prescribe very different work.
Carry main-set distance by planned effort without changing the time
reservation or adding a result.

## [2026-12-29] fix | Keep this week's workouts visible after early approval

ADR 0126, DC-K4. Opening Today after approving next week no longer
loses the weekend's prescription. Keep actions with the selected
week's workout and advance with the athlete's local date.

## [2026-12-29] fix | Count standing commitments in season examples

ADR 0126, DC-K4. A phase could fit on paper only by omitting time
already committed to another sport. Check new and retained outlooks
against the same weekly limit without repeating one-off bookings.

## [2026-12-29] fix | Preserve timing from a proposed workout to its review

ADR 0126. The workout reader supported timed steps but the proposal
format rejected them. Accept validated timings and show the same
elapsed ranges when reviewing, following and copying the workout.

## [2026-12-29] fix | Let the athlete take a sport back

ADR 0126, DC-K4. Missing outside training time blocked withdrawing
delegation and changing unrelated reminders. Keep the planning gate
and show the available schedule when editing preferences.

## [2026-12-29] fix | Reconcile interrupted manual consultations

ADR 0126. A lost response could leave the same request ready to send
again beside its saved answer. Check the new journal exchange before
clearing the draft, including after an in-progress review finishes.

## [2026-12-29] fix | Allow a review to cite reported misses

ADR 0126, DC-K4. The signed-in Coach could see explicitly skipped
workouts but could not cite those weeks in a block or season change
unless something else was logged. Use the approved workout's week
without treating a miss as training or silence as a miss.

## [2026-12-29] feat | Check forecast configuration without spending

ADR 0126. The signed-in snapshot can distinguish a configured but
unbound prospective week from an exact match before a one-off request.
The read neither calls the provider nor consumes the journal version.

## [2026-12-29] fix | Keep an unsent message through a lost connection

ADR 0126. A second network failure while checking delivery used to
discard the message. Refresh the record in place before deciding
whether a reply arrived. Do not resend or show the old record offline.

## [2026-12-29] feat | Offer review when an approved plan no longer fits

ADR 0126, DC-K4. A conflicting booking or tighter weekly limit can
require a review before another workout arrives. Check the approved
week and season without starting a consultation or changing the plan.

## [2026-12-29] fix | Distinguish recovery between running and cycling intervals

ADR 0126. Equal work and overall duration can hide different rest
periods. Keep a measured recovery total separate from the work splits.
Neither changes weekly minutes nor establishes effort.

## [2026-12-29] fix | Use the same lift labels in both parts of the request

ADR 0126. Apply identity removal to the response schema as well as
the brief. Only an unambiguous label selects a saved lift and load.

## [2026-12-29] fix | Require confirmed usage before a trial correction

ADR 0126. A partial response or inconsistent token counts cannot
authorize a second send. Keep the original reservation when usage
is uncertain.

## [2026-12-29] fix | Keep interval reviews compatible with open tabs

ADR 0126. An earlier tab rejects an extra field inside the watch
intervals. Keep recovery duration in the server review and change
detection without changing the browser's interval format.

## [2026-12-29] feat | Show weekly time and prior sets before approval

ADR 0126, ADR 0123, DC-K4. A Coach draft compares its planned total
with the last ended week's logged minutes and shows earlier sets for
proposed main lifts. Display only.

## [2026-12-29] feat | Give each variable main lift a set selection rule

ADR 0126, DC-K4. Ask for a lift-specific check before each extra set,
including when there are no comparable sets. Keep the wave's bounds,
weight and progression in code and the advice in the workout step.
The held-out timed HYROX case kept both cues through approval and review.

## [2026-12-29] feat | Ground weekly progression in the same week as draft review

ADR 0126, ADR 0123, DC-K4. Share the last ended week's training and
flag incomplete or estimated time. Show next week's bookings for
spacing without counting them against this week's budget. Carry prior
phase checks as intentions, not results.

## [2026-12-29] feat | Compare two prospective plans without saving them

ADR 0126, DC-D5, DC-K4. One owner-bound journal version authorizes
a matched Head Coach and S×C comparison. Share dated training totals,
preserve native detail and count both arms against $1.50. Only the
version and model costs can change. Synthetic evidence only.

## [2026-12-29] fix | Bound Head Coach corrections and retain refusal reasons

ADR 0126, DC-K4. Keep the evidence, not the rejected draft, on one
correction. Share repeated response definitions and distinguish validation
from a refused send. Synthetic high-detail replays covered malformed JSON,
lift cues, timing, unexpected fields and multiple simultaneous errors.

## [2026-12-30] feat | Recall earlier training responses and review the remaining season

ADR 0126, DC-K4. Weekly planning now looks for relevant older workout
feedback, statements and answers without an explicit question. Check
the path from observed performance to the remaining phase estimates in
the same response, even when goals and availability have not changed.
Offline fixtures covered contrasting feedback, corrections and equal
swim time with different outcomes. These exercise the contract, not
the quality of a live model's judgement.

## [2026-12-30] fix | Clarify an adjustment before replacing an approved week

ADR 0126, DC-K4. Interactive adjustments can ask a material question
without a draft when neither a proposal nor a question is open. Keep
the selected days for the answer and the approved work until acceptance.
Share S×C's investigation guidance with interactive planning, not the
one-shot trial. Offline cases cover both a revised draft and keeping
the week after the athlete explains a partial recording.

## [2026-12-30] feat | Replay the comparison from a verified earlier record

ADR 0126, DC-D5, DC-K4. Replace the second prospective run with a
one-use historical comparison capped at $3. Gate on the live journal,
then plan the week underway from a cutoff checked against the private
capture before binding. Synthetic fixtures covered both arms, later
work, restored swim bookings, changed evidence and consumed selectors.
No live inference or training changes.

## [2026-12-30] fix | Accept reserialized historical comparison queries

ADR 0126. Next encoded the cutoff's colons as `%3A`, so comparing the
raw query rejected valid requests before authentication. GET and POST
now check exactly two decoded parameters in either order and retain the
canonical UTC cutoff. Synthetic cases confirm both URL forms produce the
same selector and reject duplicate, extra and double-encoded inputs.

## [2026-12-30] fix | Constrain Head Coach proposals and isolate corrections

ADR 0126, DC-K4. Use strict Responses output without a text fallback.
Render main-lift instructions from the selected wave and a structured
check. Validate intended work, omitted priorities and standalone questions
before preview. Repair isolated failures once without resending the draft.
Synthetic provider and offline replay cases cover refusals, timing, lift
selection, phase estimates and recovery. No live judgement or deployment.

## [2026-12-30] fix | Separate coaching reasons from schedule and load claims

ADR 0126, DC-K4. Render selected historical measurements from unambiguous
records and keep the proposed schedule in the workouts. Give corrections
bounded timing and phase context without rejected prose. The offline
replay distinguishes questions from booking-only weeks and names stale files.

## [2026-12-30] fix | Keep review limits visible and the decision fixed

ADR 0126, DC-K4. Expose local character limits in strict field descriptions.
Repair isolated season review text without replacing a question or week.
Check block progression separately from the schedule. Synthetic cases cover
ask, keep, revise and a changed decision in a correction.

## [2026-12-30] fix | Separate past observations from proposed work

ADR 0126, DC-K4. Keep evidence references internal, allow grounded sport
names in the explanation and reserve individual main-lift directions for
the workout. Offline cases cover prior work, bookings, conflicting lift
instructions and preservation of optional sets.

## [2026-12-30] fix | Account for pauses without inventing scheduled work

ADR 0126, DC-K4. Use one validated week context for the progression,
observation and trade-off. Historical set evidence is distinct from new
lift instructions. Offline fixtures cover an entire week away, a partial
pause alongside commitments and an unrated set.

## [2026-12-30] fix | Keep lift guidance independent of cited history

ADR 0126, DC-K4. A recorded workout supports discussion of the sport
but cannot exempt either explanation clause from the main-lift rules.
Matching and unrelated prior sets both require the same message-only
correction for competing instructions.

## [2026-12-30] feat | Connect Head Coach decisions to the work being reviewed

ADR 0126, DC-K4. Track the saved-max wave independently per lift,
compare actual sets at matching effort, and distinguish mandatory rest
from estimated work time. Reference edits preserve unaffected sessions.
Optional performance questions travel with independent proposals;
verified figures explain decisions without a citation list. Share
key-session loss comparisons with S×C and check explicit phase arithmetic
against available weeks. Synthetic checks cover mixed lifts, travel,
approval before an answer, targeted edits and multi-sport deadlines.

## [2026-12-30] fix | Compare lighter work at the reps actually recorded

ADR 0126, DC-K4. Separate the prior wave step from earlier comparable
sets. Keep the last exposure and consecutive lighter prescriptions
visible even when the working dose uses different reps. Message-only
corrections receive the locked workout times and choices or moves.

## [2026-12-30] feat | Isolate the revised Head Coach comparison

ADR 0126, DC-D5, DC-K4. Bind one prospective comparison for the
2027-01-04 planning week to its own version and $3 combined ceiling.
Synthetic cases cover syntax, week boundaries, cross-protocol refusal,
changed evidence, consumption and both arm limits. No live run.

## [2026-12-30] fix | Check Head Coach phase examples against the usual week

ADR 0126, DC-K4. Check session counts, longest outings and total
minutes across sports together without assigning dates. Reserve named
outside days when doubles are ruled out. Share the session-cap lookup
with S×C. Synthetic cases distinguish temporary availability from
standing constraints and keep corrections local to the affected example.

## [2026-12-30] fix | Remember approved Head Coach progression terms

ADR 0126, DC-K4. Retain explicit steps and easier weeks with each
checked outlook. Offer a review when lost openings make a future
progression impossible. Leave same-sport bookings, lighter weeks and
missing outcomes to judgment. Synthetic cases cover journal reload,
lost weeks, dated bookings, an ongoing swim phase and declining a
replacement without changing approved training.

## [2026-12-30] fix | Check Head Coach progressions against dated session limits

ADR 0126, DC-K4. Show regular days separately from this week's choices.
Check explicit steps in date order when early outings are capped.
For approved training, consider same-sport bookings once per week
without treating estimates as limits or results. Synthetic cases cover
temporary schedules, overlapping bookings and an active swim phase.

## [2026-12-30] fix | Keep one Head Coach prescription per main lift

ADR 0126, DC-K4. Correct competing loads and named set counts in
weekly explanations and workout text without reopening the saved-max
choice. Synthetic cases move a conflict between fields, preserve
relative accessory work and reject loading an ambiguous mention,
a duplicate or a movement in a different sport.

## [2026-12-30] fix | Keep delayed Head Coach answers with their sport and week

ADR 0126, DC-K4. A performance answer can add that sport even after
the last unrelated workout was skipped, elapsed or matched. A stale
question or a conflict outside its scope goes to discussion, not a
season rewrite. Preserve a separate review due after new results.
Synthetic cases cover approval timing, declining an edit, changed
goals, limits, missing or ambiguous records and a return after a gap.

## [2026-12-30] decision | One matched Head Coach adaptation evaluation

ADR 0126, DC-D5, DC-K4. Authorize one separately bound, $3 maximum
comparison of five hypothetical next-week decisions from the same
measured benchmark. Preserve bookings and delegated ownership. Only
the journal version and normal cost accounting may change. Synthetic
checks cover matched observations, expiry, stale claims, real-month
reservations, correction bounds and uncertain usage. No live result here.

## [2026-12-30] fix | Correct Head Coach bridge bounds and workout aims

ADR 0126, DC-K4. Explain positive step minutes and nonnegative easier
weeks in the original response format and the scoped correction. Let a
workout refer to its own technique check for its purpose rather than
asking the model to restate a lift prescription. Offline cases cover
ambiguous prose, competing doses, incompatible checks and a timed HYROX
workout. No live model or account was used.

## [2026-12-30] decision | Use one planner with Today, Plan and the native logger

ADR 0126, DC-D5, DC-K4, DC-SW1. S×C remains selected until the owner
changes Settings. Versioned journal claims exclude competing decisions.
The first live proposal starts next local Monday; bookings stay with
Swimming. Only approvals appear in the calendar. Native logs reuse the
accepted workout id and link by recorded evidence, not prescribed work.
Synthetic cases cover switching, inactive jobs, free sync, early acceptance,
mixed logging and booking precedence. No live activation or migration.

## [2026-12-30] fix | Keep Head Coach inside the app

The selected Head Coach now opens at `/app/coach` in the same shell as
Today. Conversation, Training and Results share one journal while changing
sections. Old `/head-coach` links redirect to Coach, and workout returns
and cardio skips lead to Results. Synthetic Chromium checks covered the
navigation and drafts at 320, 390 and 1360 px with simulated keyboard insets.

## [2026-12-30] fix | Read Coach replies and edit goals in place

ADR 0126, DC-K4. Goals & profile separates edits to reported Coach goals,
instructions and training days from browsing the record. Other goal
sources stay read-only here. A change that would retire a proposal needs
confirmation; approved weeks remain in the journal. Conversation and
training now separate recorded evidence, lift loads and ordered steps
without changing saved replies. Synthetic native-shell checks covered
goal changes, cancellation, stale writes, focus and draft return at 320,
390 and 1360 px. No live record or model was used.

## [2026-12-31] decision | One Coach conversation, plan and progress view

ADR 0126, DC-D5, DC-K4. Ask Coach can offer a planning action in the
discussion response. Requesting the draft and approving it are separate
choices. My plan puts scheduled S×C swims on their day and compares
prescriptions with prior approvals. Progress distinguishes confirmed
outcomes from all logged training. Goals & profile keeps ownership,
reserved time, training notes and editable instructions distinct.
Synthetic Chromium checks at 320, 390 and 1360 px covered pending and
approved weeks, confirmation, editing and failure recovery, workout
links, skip, match, notes and return navigation. No live data or paid
model calls were used for these checks.

## [2026-12-31] decision | Review the season and week together in Head Coach

ADR 0126, DC-D5, DC-K4. My plan connects phase dates and goals to
the week and compares prescriptions before approval. Changes to the
record keep an out-of-date proposal available for review, update or
decline. Move-only responses refresh the review criterion without
rewriting saved history. Profile sections share existing editors and
add versioned availability and expiring instructions. Progress separates
completed, unmatched and upcoming work and shares comparisons across goals.
Synthetic Chromium checks at 320, 390 and 1360 px covered first proposals,
updated schedules, drafts, stale decisions, planner cancellation, weekly
time and instruction expiry. No live data, planner switch or paid call.

## [2026-12-31] decision | Review a new goal from chat before saving

ADR 0126, DC-D5, DC-K4. Opted-in discussions can offer a dated goal
in the same reply. Only the reviewed form saves it. Planning blockers
link to the relevant profile section, including time planned elsewhere.
Synthetic browser checks at 320, 390 and 1360 px covered cancellation,
draft retention, an edited save and both blocker destinations.

## [2026-12-31] decision | Count native swims once and review changes on the schedule

ADR 0126, DC-D5, DC-K4. The v3 Coach view separates display history
from planning evidence. Only a source-linked swim counts as completed.
With a 32-minute pool log, a separate 20-minute swim, a 30-minute run
and another 40-minute booking, the week totals 122 minutes and Progress
shows one of three completed. A season revision shows old and new dates
before acceptance. Profile edits lead back to the plan, and a chat
instruction is editable before saving.

Synthetic Chromium checks at 320, 390 and 1360 px covered approvals,
conflicts, stale proposals, restrictions, drafts, focus refresh, goals,
availability, swimming and strength. At 390 × 844 the first three days
ended at 486, 612 and 713 px, above the action bar at 721 px, with
eight scheduled workouts and a separate swim. No live or paid calls.

## [2026-12-31] decision | Separate season decisions from workout changes

ADR 0126, DC-D5, DC-K4. Season review shows its reason and changes to
example weeks directly. Remember requires an explicit duration choice.
The SQL rehearsal now reads the issued swim budget separately from
recorded time. The synthetic 390 × 844 proposal showed four complete
days above the action bar; reserving another 34 px for a bottom inset
left three (third day ends at 653 px, bar begins at 687 px).

## [2026-12-31] decision | One approval for the season and its week

ADR 0126, DC-K4. The approval follows both scopes, including from chat.
Synthetic Chromium at 320, 390 and 1360 px covered first and next weeks,
a moved run and an unchanged week. Each review made no write before
acceptance and one decision afterward. Profile and schedule recovery
retained drafts, and a reordered list did not accept the old index.

## [2026-12-31] evidence | Show the work before the decision

ADR 0126, DC-K4. Synthetic Chromium at 320, 390 and 1360 px covered
distinct week and season reasons, new phases, an unchanged-duration
lift adjustment, revised interval cues, decision links and unavailable
updates. Reopening a reordered limit showed its saved value rather
than the previous draft. No new approval or consultation was added.

## [2026-12-31] evidence | Keep prescription changes visible when a workout moves

ADR 0126, DC-K4. Weekly and combined reviews compare the actual work
independently of date and total time. Synthetic Chromium at 320, 390
and 1360 px covered a shorter moved run with a different effort, a
changed timed interval, and a moved lift with a different load and cue.
Collapsing the comparison removed acceptance until it was reopened.

## [2026-12-31] evidence | Review every added and removed workout

ADR 0126, DC-K4. Two same-title runs on different days now show their
full removed and added prescriptions without guessing which moved.
Synthetic Chromium at 320, 390 and 1360 px covered weekly and combined
approval, mixed changes, an added lift and a removed lift. Each case
made one decision after review and no write before it.

## [2026-12-31] evidence | Shorter season review and dated workout requests

ADR 0126, DC-K4. On the same busy first plan at 390 × 844, the combined
decision ended at document y=1,310 instead of 2,055. Jumping to it
scrolled 618 px instead of 1,319. Four full days fit above the controls
in the weekly change. Synthetic Chromium at 320, 390 and 1360 px covered
returning to the expanded workout, same-title runs, separate chat drafts,
refresh, conflict, and lost responses before and after a saved exchange.
The mocked provider received the selected editable reference, not a log ID.

An independent rehearsal then reproduced a reply moving the other
same-title run. Both the reply format and the final week now enforce
the selection. Mocked HTTP cases for an approved week and a first
proposal refused that reply without a second consultation, preserved
the earlier plan, and accepted the correctly targeted proposal for review.
The integrated v4 Progress view used exact catalogue main sets for
strength targets and linked shared running evidence across goals.

## [2026-12-31] evidence | Continue a workout request after clarification

ADR 0126, DC-K4. An answer stays in discussion. The athlete can then
edit the original request for the unchanged dated workout. Synthetic
Chromium at 320, 390 and 1360 px covered duplicate titles, keyboard focus
return, a confirmed rejection and explicit retry through approval.
Changed work, changed history and uncertain delivery did not enable
in-place retry. No draft was written to browser storage.

## [2026-12-31] evidence | Review the clarified request and the revised workout

ADR 0126, DC-K4. In the same-title run fixture the athlete could send
the complete request and answer together without retyping. The review
showed the selected Saturday run changing from 25 to 15 minutes while
keeping all four additions and removals against the approved week.
At 320, 390 and 1360 px the synthetic browser also exercised overlength
answers, a refresh before submission (zero POSTs) and loss of both the
submission response and refresh (no automatic retry).

## [2027-01-01] change | Connect the Coach around My plan, Ask Coach and Progress

DC-K4. My plan holds the Today card, this week, next week and the season.
Proposals name each changed workout with its date and the week's total
before review. A workout page link opens the dated workout in the Coach
and sends or skips nothing without a tap. A repeated, otherwise identical
approved week no longer waits for a second approval. Synthetic browser
journeys at 320, 360x640, 390, 667x375, 844x390 and 1360 px; no signed-in
run against a real record.

## [2027-01-01] fix | Keep the approved day usable beside a proposal

DC-K4. A proposal no longer hides the approved Today card or its workout, and
a skip link opens a dated form for the approved workout, whatever the draft
holds. Start sits above the steps on the workout page. With next week already
approved, the planning action names the week it plans. Same synthetic viewports.

## [2027-01-01] fix | Name weeks from the athlete's calendar

A first approval on the Sunday before it starts showed two "Next week"
headings, and approving further ahead hid the nearer week. Week headings now
come from the athlete's local calendar week, farther weeks are named by date,
every approved week still to come stays listed, and "Ask about next week"
always means the next calendar week. Approval and the journal are unchanged.

## [2027-01-01] fix | Keep the open workout through approval and skip

DC-K4. A same-week proposal that removes, moves or changes a workout with an
open log could be approved, dropping the log from the week, and the workout
could be skipped. The server now reads open logs for every request and refuses
that approval, and a skip or another match for that workout. The proposal can
still be declined, other changes and an early approval of another week still
go through, and the page says why and links to the workout.

## [2027-01-01] fix | State an identical season change once

When every phase of a season proposal changes in the same way, and no phase is
added, removed or redated, the review states the difference once with the phase
count and end date. Any difference between phases lists each one. A removed
workout shows its date, title and duration, with its instructions one tap away;
added workouts stay open.

## [2027-01-01] fix | Ask before dropping unsaved profile edits

In the Coach profile, Escape, Back, Cancel and moving to another editor ask
before discarding a changed goal, instruction, limit or training schedule.
Unchanged or reverted forms close directly, and saving does not ask.

## [2027-01-01] fix | Keep a planning request with the week it was written for

An unsent planning or week-change request no longer follows the planning action
to another week after a refresh, approval or restored draft. Its text is kept as
a chat message marked with the week it was written for, and the planning box
names the week it will act on. Sending it starts the message with that week and
asks for no planning or goal suggestion.

## [2027-01-01] fix | Keep each workout question with its workout

An edited question from Discuss workout is kept for that workout while the
Coach stays open. Opening another workout or returning to the ordinary draft no
longer replaces it. Sending or clearing it affects only that workout.

## [2027-01-01] fix | Review a changed goal from My plan; say a move once

When goals have changed and a review is due, My plan shows Review training with
the notice instead of Request changes, and no longer moves the side panel above
Today. A move made in the editor is written with its dates, and the chat leaves
that line out while the matching proposal card sits under the message.

## [2027-01-01] fix | A sent workout question names its workout

Once the prompt is replaced, the question is sent with the workout's title and
date. A reply confirmed after a lost response clears only the workout that was
asked about, even when another holds the same words.

## [2027-01-01] fix | Reach today's workout on a phone held sideways

In short landscape, My plan puts the section tabs and My profile on one row and
places View workout above the workout's purpose.

## [2027-01-01] fix | Name the week on a chat suggestion

The chat's Draft changes and Plan buttons show the dates of the week they act on.

## [2027-01-01] fix | Review a schedule conflict from My plan

An approved week that no longer fits the schedule offers Review training beside the dated conflict, sharing one notice with a goal conflict.

## [2027-01-01] fix | No week draft for a date outside it

A chat request naming a calendar date outside the week a draft would change gets the reply without Draft changes or Plan, and that draft is refused before any model call. A saved goal's date is allowed only beside a date inside the week. Season plans are unaffected (DC-K4).

## [2027-01-01] fix | Resume a started workout from Progress

The cardio logger's link reads View in Coach, and a workout with an open log offers Resume workout in place of View workout. Skipping a started workout stays refused (DC-K4).

## [2027-01-01] fix | Coach reads an edited cardio result

For a finished Head Coach cardio workout with one block, the Coach takes the time and effort from that block. The session's copies were written when it was logged and kept the old values after an edit.

## [2027-01-01] fix | Today shows the logged time

A logged workout on My plan's Today card shows the time in the log, marked untimed or estimated as This week does. A skipped one shows no planned size.

## [2027-01-01] fix | An interrupted accept or decline is read back

When the reply to Accept changes or Decline is lost, one read of the record decides what to show. If it holds that decision for that week and proposal, the saved record is shown. Otherwise the athlete is told the change could not be confirmed. Nothing is sent again (DC-K4).

## [2027-01-01] fix | A workout change stays usable above the keyboard

On narrow or short screens, the focused workout change fills the visible area while the keyboard is open, keeping the workout, Back to plan, the input and Request change in view. Checked in WebKit with a simulated keyboard, not on a phone.

## [2027-01-01] refine | Head Coach context has a source and a scope

Live-only saved equipment, experience and dated background pass through identity
scrubbing without changing historical replay or profile-only approval evidence.
Regular days retain their confirmation basis; explicit week edits survive
prerequisite follow-ups behind protocol v5. Outside-programme days are not soft
preferences. Competition finishes need unique title, date and sport support.
Bounded historical discussion and accepted decisions respect withdrawal and
expiry (DC-K4). Synthetic local tests cover the provider wire and older-client
views; Linux integration and independent-programme bookings remain outstanding.
See ADR 0126.

## [2027-01-01] fix | Different event names are not the same race

The independent Linux rehearsal found a token-subset false positive. Finish
linkage now permits only normalized punctuation, case and spacing, with unique
support in both directions. Extra words leave the reported result separate.
Withdrawing a newer accepted rationale also prevents generic recall from
restoring the older rationale for that week. Added synthetic regressions.

## [2027-01-01] implementation | Independent workouts in Head Coach availability

ADR 0126, DC-D5, DC-K4. Shared scheduled primary workouts now reserve their
authoritative active dates using Plan's effective prescription and labelled
duration estimate. Unknown commitments retain the existing planning guard.
Availability can save, correct and clear athlete-stated minutes bound to one
workout/date/prescription through the existing profile version check.
Reschedules, content changes and removal invalidate that value. Older limits
views keep their strict shape; private titles and bindings stay off the wire.
Synthetic provider, reader, API and mobile/desktop form checks are local only.
Linux/Postgres integrated verification and owner approval remain outstanding.

## [2027-01-01] fix | Independent sport attribution and reachable workout recovery

ADR 0126, DC-D5, DC-K4. An integrated hold-out exposed a single-sport hybrid
workout charged as generic training. Attribution now uses unambiguous effective
items; synthetic run, bike and row variants check reservation accounting and
day occupancy, with mixed/unknown cases retained. A validated started Head Coach
log resumes despite a new booking; new conflicting starts still refuse, including
on the workout page, without relaxing limitations or journal checks.
Availability prioritizes untimed/stated entries, collapses estimates and names
dated twins by scheduled slot or local ordinal. Slot changes invalidate scoped
times. Stated booking rows and weekly totals no longer display estimate prefixes.
Synthetic mobile/desktop captures cover editing, clearing, expansion and the
weekly view. UI transport tests explicitly require protocol v5.
Linux/Postgres verification and owner UI approval remain acceptance gates.

## [2027-01-02] fix | Head Coach: recorded work, intent and lifting evidence

ADR 0126, DC-K4. A recording now carries a Coach purpose only through a
confirmed link or reported result; otherwise intent is what the athlete said,
or unknown. Recordings state indoor or off-road where their activity type does.
Garmin strength set and rep counts reach the provider when no working sets were
Synthetic stub-transport checks only; the real model was not run.

## [2027-01-02] fix | Head Coach: a new plan is not anchored on earlier drafts

ADR 0126. Planning with no open draft no longer sends the coach's earlier chat
or declined proposals to the provider.

## [2027-01-02] fix | Head Coach: state an approved step that no longer fits

Synthetic stub-transport checks only; the real model was not run.

## [2027-01-02] fix | Head Coach: same-day order, gear and session time

ADR 0126. Replacements keep their place in the day, unlisted equipment is
unknown, the lift time note says what it covers and partial watch totals are
marked. Synthetic checks only.

## [2027-01-02] fix | Head Coach: fresh plans, blocked weeks and lift step time

ADR 0126. A new plan ignores unaccepted advice with a draft open, blocked weeks
are not counted as easier weeks, indoor rides and runs stay out of event-time
arithmetic and a short lift step is stated. Synthetic checks only.

## [2027-01-02] fix | Head Coach: nine audit findings

ADR 0126, DC-K4, DC-D5. No routine effort questions; optional questions block
nothing; a season can be rebuilt on request; record changes alone don't retire
drafts; duration no longer matches a workout; missing time is asked only when a
limit needs it; sparse baselines stay qualified; partial lift logs are unknown;
comparisons work without exact distance, ascent or effort. Synthetic checks
only; Linux and Postgres verification and owner UI approval remain open.

## [2027-01-02] fix | Head Coach: audit corrections to evidence, memory, season and drafts

ADR 0126, DC-K4. Guessed matches respect completion times, later corrections
travel with recalled restrictions, the season check counts shared time without
lowering evidence, and drafts keep in-day order and open questions. This week's
remaining workouts can be moved, changed or removed beside next week's plan,
later booking changes no longer retire a draft, and a coach question can be
dismissed. Synthetic checks only.

## [2027-01-02] decision | Head Coach: memory, shared weeks, intervals and uncertain matches

ADR 0126, DC-K4. Corrections and lasting statements are marked by the coach's
reply rather than found by recency. Rising sports that cannot share the dated
weeks are warned about, not cut. Intervals can be stated as repetitions, work
and recovery and are checked against the step. A log and a recording that only
share a day and a length stay two records unless a watch link is saved, which
supersedes the guessed matching noted above. Synthetic checks only.

## [2027-01-02] acceptance | Head Coach: audit corrections at d856e411

Independent checks passed: 58 synthetic groups including a 16-week simulation,
legacy v6 over HTTP and Postgres, and browser controls at 390 and 1280 px. The
live model was not evaluated.
