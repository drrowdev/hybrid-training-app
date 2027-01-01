# Hybrid Training App — Knowledge Index

**Purpose:** Catalog of all hand-off files for the hybrid training app project. Organized by role in the Karpathy personal-knowledge-base pattern (plan §6.10): raw sources are immutable; wiki pages are LLM-maintained; the schema governs ingest, citation, and lint workflows. This file is the seed of `docs/knowledge/index.md` in the eventual repo.

**Last updated:** 2026-12-14

---

## Raw sources (immutable)

The three research files. Never edited; new sources appended here when ingested.

| File | One-line summary |
|---|---|
| [`hybrid-training-research-v1.md`](./hybrid-training-research-v1.md) | **Conceptual framework.** Anchor-filler model, stress-budget concept, five structural rules, durability-as-loading framing, aesthetics-as-explicit-programming, conditioning-modality interference profile, six-layer app architecture. ~72KB, ~1500 lines. |
| [`hybrid-training-research-v2.md`](./hybrid-training-research-v2.md) | **Engine math spec.** Ceiling equation, recovery multiplier (GRM), bucket pressure, interference modifier, region caps, five archetype specs with stress budgets, user-tier inference (BTS), stall-vs-suppression diagnosis decision tree, AI-readable data model, planning pseudocode. ~143KB, ~2500 lines. The math in §3 is load-bearing. |
| [`hybrid-training-research-new.md`](./hybrid-training-research-new.md) | **Literature grounding + translation rules.** Citations with HIGH/MODERATE/LOW confidence labels, modality interference table (Wilson 2012 HIGH), MV/MEV/MAV/MRV under concurrent stress, polarized 80/20 distribution (Seiler 2010 HIGH), Baar tendon framework (Baar 2017 HIGH; Kongsgaard 2009 HIGH), monitoring-stack priority, "Translation to app logic" code blocks per section, pre-mortem failure modes. ~64KB, ~730 lines. |
| [`hybrid-training-bodyweight-addendum.md`](./hybrid-training-bodyweight-addendum.md) | **Bodyweight-only corrections + additions to the framework.** What stays the same (interference, aerobic base, autoregulation, recovery, tendon timeline) and what changes materially (relative-strength model, discrete progression tree, posterior-chain gap, tendon shifts upstream, interference mix, mixed-modal classifier, aesthetics bias). 7 explicit app-design implications. ~85 lines. Source for `bodyweight-progression-plan.md`. |

---

## Wiki (LLM-maintained)

The maintained-by-AI layer. These pages are rewritten as new sources arrive; they cite raw sources via the index. The eventual home is `docs/knowledge/` in the repo.

- [ADR 0088: Coach memory and proposal storage](../adr/0088-coach-memory-and-proposals.md)
  records the append-only coach memory ledger with one author per kind, the
  digest-bound proposal table, RLS, the data export and the refusing down-migration.
  Additive migration 0171 is unapplied; no coach or model reads or writes it yet.
- [ADR 0089: Coach model access and health-data policy](../adr/0089-coach-model-access-and-health-data.md)
  records what a model provider may receive, split into a training tier and a
  consent-gated health tier, the Azure EU deployments of GPT-6.3 Astra (6.2 before
  17 December 2026) for the offline plan scripts and Sol for everything the
  application asks of the model, and the evaluation behind that choice. Proposed.
- [ADR 0090: Garmin Connect personal sync for the coach](../adr/0090-garmin-connect-personal-sync.md)
  records a read-only pull of the owner's Garmin activities and daily health into
  three RLS-protected tables, with the key kept in a server variable and a separate
  consent before any of it reaches a model. Accepted. Migration 0172, the sync, the
  export sections and the coach summary are built and tested offline; the migration
  is unapplied and no live pull has run.
- [ADR 0091: Coach-owned program](../adr/0091-coach-owned-program.md)
  records that an approved coach plan becomes its own hybrid-kind program with one
  workout per coach session, instead of a builder template, and that a plan with a
  session the app cannot build is not applied. No migration; reachable only at
  `/app/coach/apply`, which takes a pasted plan.
- [ADR 0092: Judging a coach plan as a program](../adr/0092-judging-a-coach-plan-as-a-program.md)
  records how a plan's exercises are judged in code against the athlete's own
  logged sets, on a fictional athlete with a known answer, with a second model as
  reviewer. Built and run offline; it does not show a plan is physiologically right.
- [ADR 0093: A head coach with specialists, and the running specialist](../adr/0093-head-coach-and-specialists.md)
  records the split between a head coach that sets the week and specialists that
  write each discipline, and the running specialist built first: runs written from
  the athlete's own pace and heart-rate data, checked in code, corrected once on a
  failed check, and reviewed by a second model. Built and run offline on a
  fictional athlete; nothing here has run on real data.
- [ADR 0094: Reviewing a plan against what happened, and reading recovery](../adr/0094-reviewing-a-plan-against-what-happened.md)
- [ADR 0095: A volume skeleton the head coach writes inside, and the athlete it knows](../adr/0095-volume-skeleton-and-athlete-profile.md)
- [ADR 0096: The coach runs inside the application](../adr/0096-the-coach-inside-the-application.md)
- [ADR 0097: What the athlete holds true of their swimming is kept with them, not with a plan](../adr/0097-swimming-facts-live-with-the-athlete.md)
- [ADR 0098: A triathlon is a race of three sports, with a course and bricks, and a goal needs no race](../adr/0098-a-triathlon-is-a-race-of-three-sports.md)
- [ADR 0099: The Coach view reads what the athlete did against the plan, in sessions](../adr/0099-the-coach-view.md)
- [ADR 0100: Everything the coach holds of the athlete can be changed from the page](../adr/0100-every-fact-the-coach-holds-can-be-changed.md)
- [ADR 0101: A change made with a form is applied where it is made](../adr/0101-a-change-made-with-a-form-is-applied-where-it-is-made.md)
- [ADR 0102: The coach answers what the athlete asks it](../adr/0102-the-coach-answers-what-the-athlete-asks-it.md)
- [ADR 0103: The next block is concrete, what lies beyond it is an outline, and the plan rises as well as falls](../adr/0103-the-next-block-is-concrete-the-rest-an-outline.md)
- [ADR 0104: The coach reads how the athlete responds, not only how much they did](../adr/0104-the-coach-reads-how-the-athlete-responds.md)
- [ADR 0105: The athlete rates how hard a run or ride was, and the coach reads it](../adr/0105-the-athlete-rates-effort-and-the-coach-reads-it.md)
- [ADR 0106: Today shows the live Garmin status and the watch's workouts](../adr/0106-today-shows-the-live-garmin-status-and-the-watchs-workouts.md)
- [ADR 0107: A watch workout has a details page, the athlete sets their time zone, and Today drops a note that rests on an out-of-date record](../adr/0107-a-watch-workout-has-details-the-athlete-sets-their-time-zone-and-today-drops-a-stale-note.md)
- [ADR 0108: A goal can start after a day the athlete names, and what they tell the coach to remember is kept at once](../adr/0108-a-goal-can-start-after-a-day-and-notes-are-kept-at-once.md)
- [ADR 0109: An event keeps an id, and moving, renaming or changing its priority changes the event where it stands](../adr/0109-events-keep-an-id-and-are-changed-in-place.md)
- [ADR 0110: The coach reads none of the app's settings, and a class is called a class](../adr/0110-the-coach-reads-no-app-settings-and-a-class-is-a-class.md)
- [ADR 0111: A class can be left out of the plan](../adr/0111-a-class-can-be-left-out-of-the-plan.md)
  records a review that answers with changes to the plan rather than a new plan,
  the comparison of planned and recorded sessions, a recovery reading from HRV,
  resting heart rate and sleep, and a versioned roadmap with a decision log. Built
  and run offline on a fictional athlete; nothing here has run on real data.
- [ADR 0112: Swim milestones run with the season, workouts come in blocks](../adr/0112-swim-milestones-run-with-the-season.md)
- [ADR 0113: What the coach is given and what it writes are held to the athlete's record](../adr/0113-what-the-coach-is-given-and-writes-is-held-to-the-record.md)
- [ADR 0114: A run the coach writes is a workout the app can run, and what a session asks is read from what is in it](../adr/0114-a-run-the-coach-writes-is-a-workout-and-hardness-is-read-from-content.md)
- [ADR 0115: What the Coach remembers is dated when it was said, and a billed reply is counted](../adr/0115-what-the-coach-remembers-is-dated-when-it-was-said-and-a-billed-reply-is-counted.md)
- [ADR 0116: The Coach is tried on athletes it was not built around, a season at a time](../adr/0116-the-coach-is-tried-on-athletes-it-was-not-built-around.md)
- [ADR 0117: A week is not planned above what the athlete kept for it](../adr/0117-a-week-is-not-planned-above-what-the-athlete-kept-for-it.md)
- [ADR 0118: What a layout loads is read from its content, and what the athlete did not say is shown as a guess](../adr/0118-what-a-layout-loads-is-read-from-its-content-and-what-the-athlete-did-not-say-is-shown-as-a-guess.md)
- [ADR 0119: A report the coach asked about stays in view until it is answered, and the season is drawn knowing what the athlete wrote](../adr/0119-a-report-the-coach-asked-about-stays-in-view-until-it-is-answered.md)
- [ADR 0120: A figure in an answer is held to the record, calls in one process share the cap, and every prompt says the same of the athlete's words](../adr/0120-a-figure-in-an-answer-is-held-to-the-record-and-every-prompt-says-the-same-of-the-athletes-words.md)
- [ADR 0121: A change to the season the coach proposes is read by a second model before the athlete is shown it, when it is turned on](../adr/0121-a-change-to-the-season-is-read-by-a-second-model-when-turned-on.md)
- [ADR 0122: A swim the coach proposed is as hard as the main set it holds](../adr/0122-a-swim-the-coach-proposed-is-as-hard-as-its-main-set.md)
- [ADR 0123: How fast a week rises is warned of and never cut or refused](../adr/0123-how-fast-a-week-rises-is-warned-of-and-never-cut-or-refused.md)
- [ADR 0124: Commit a Coach change against the version it read](../adr/0124-coach-state-transactions.md)
- [ADR 0125: Give assessment and correction independent deadlines](../adr/0125-background-coach-reviews.md)
- [ADR 0126: Keep Head Coach decisions in a versioned journal](../adr/0126-head-coach-journal.md)
  includes sourced live profile context, availability provenance, uniquely linked
  competition finishes, bounded historical recall, and dated independent-workout
  accounting with scoped time corrections.

- [ADR 0087: Independent program ownership](../adr/0087-independent-program-ownership.md)
  records the owner-corrected four program slots, no-backfill legacy transition,
  program-owned load settings, shared all-type rehab attachments and unused-down
  refusal. Implementation and new-model acceptance remain in progress.

- [ADR 0086: Explicit standalone swimming outcomes](../adr/0086-standalone-swim-import-outcomes.md)
  records independent confirmation/correction/removal, original recording
  history, shared status, default-off creation and separate hosted authorization.

- [ADR 0085: Modular programs and a shared training calendar](../adr/0085-modular-programs-shared-schedule.md)
  records the superseding independent-program architecture, executable authored
  mixed workouts, exact-date consent, atomic freshness/replay, unused rollback
  refusal and app-first release gates. Implementation remains under qualification.

- [`pool-swimming.md`](./pool-swimming.md) - Original standalone prescriptions,
  exact course measurements, optional assessment, versioned adaptation, retained
  history and source-specific evidence. Current owner requirement: review/edit
  in getsxc and execute scheduled workouts on a Forerunner 970. Garmin calendar
  delivery is not implemented and official Training API access is pending.
  In-app swim workout logging is removed; historical results remain readable.
  Current work is offline app/programming completion: local new-plan preview,
  reviewed future-week adjustments and same-week date moves. No live Garmin
  pilot is authorized.
  Existing standalone26 and isolated review refresh are accepted within their
  scope. ADR 0079 / DC-SW1 through DC-SW9; combined cardio-slot use stays deferred.

| File | One-line summary |
|---|---|
| [`hybrid-training-app-plan.md`](./hybrid-training-app-plan.md) | **Master orchestrator.** Scope, product identity, architecture (stack, repo layout, data model, RLS, GDPR), 6-phase roadmap, engineering practices (testing, observability, security, schema discipline, knowledge-as-wiki §6.10), 8 open questions, AI onboarding protocol (Phases A–F). |
| [`hybrid-training-design-constraints.md`](./hybrid-training-design-constraints.md) | **Testable engine contract — Phase D resolved.** 108 testable constraints (103 active + 5 ⏸ [BACKLOG]) across sections A–V. Phase C structure (A–T) preserved; sections **U** (MVP scope contract — 2026-05-19) and **V** (active limitations + load-recency soft block) added in Phase D. All 22 original Open Conflicts resolved (20 closed, 2 deferred with HRV); plan §7 verdicts captured. Each constraint cites every supporting source + HIGH / HIGH-MODERATE / MODERATE-LOW confidence label. Backlog-marked constraints kept as forward contracts (engine MUST NOT depend on them in v1; restored when input source returns). CI will enforce each active constraint as a unit test in `packages/domain`. Ready for Phase E. |
| [`hybrid-training-design-constraints-draft1.md`](./hybrid-training-design-constraints-draft1.md) | **Phase C draft 1 (historical).** Predecessor of design-constraints.md. 65 constraints derived from v1+v2+plan only, before `new` existed. Retained for diff/lineage. Will be deleted once `design-constraints.md` is reviewed in Phase D. |
| [`ai-roadmap.md`](./ai-roadmap.md) | **Deferred UX & feature items.** 8 features parked for a later wave (#9 /races, #10 /injuries, #11 Training Profile, #12 calendar view modes, #13 phase auto-shift, #14 "what is this?" inline help, #15 AMRAP→e1RM vs entered 1RM, #16 TAPER auto-detection with Accept/Dismiss). Each item: rationale, current gap, UX sketch, dependencies. Stockholm production hosting deferred on 2026-09-05 so swim delivery remains the priority. Build-order recommendation at the bottom. Created 2026-05-23. |
| [`bodyweight-progression-plan.md`](./bodyweight-progression-plan.md) | **7-phase plan for bodyweight progression.** Operationalises the bodyweight addendum into shipped code. DAG-based skill trees (~75 nodes across push H/V, pull H/V, squat unilateral/bilateral, hinge, planche, lever, flag, muscle-up, handstand, core), multi-page onboarding assessment (rep tests + skill chips + hinge-gap ack), TUT-gated progression, mixed-modal classifier, strength-mass drift detection. Decision matrix (A–F) at the bottom — pending project-owner confirmation before Phase 1 dispatches. Created 2026-05-24. |
| [`coach-programming-practice.md`](./coach-programming-practice.md) | **What coaches do for a week and for the weeks to an event.** Sessions of each sport (swim, ride, run, HYROX), hard sessions, phases, lighter weeks and taper, from published plans and coaches (Mosley 2025, Trindall 2026, the IRONMAN 70.3 guide 2026, HYROX plans 2026) with each source marked read, part or research pass, and the gaps no source fills. The Coach's `rest-day`, `sport-frequency`, `quality-sessions` and `lighter-week` guidelines are written from it. Created 2026-12-16. |

---

## Schema

Files governing how the wiki itself is maintained.

| File | One-line summary |
|---|---|
| [`hybrid-training-log.md`](./hybrid-training-log.md) | **Append-only chronological record.** Every ingest, query, lint pass, and refinement is logged with `## [YYYY-MM-DD] kind \| title` prefixes for grep. See Karpathy pattern (plan §6.10). Seed of `docs/knowledge/log.md`. |
| (future) `docs/knowledge/AGENTS.md` | Will define ingest workflow, citation format, lint rules, page templates. Lives only after the repo exists; for now its conventions are embedded in plan §6.10 + the design-constraints.md citation rules. |

---

## Anticipated future wiki pages

Created as the repo lands and the engine is built. Each will cite back to the raw sources via the format established in `design-constraints.md`:

- `knowledge/archetypes/balanced.md`, `.../strength-biased.md`, `.../aesthetic.md`, `.../engine-biased.md`, `.../rebuild.md`
- `knowledge/buckets/neural.md`, `.../mechanical.md`, `.../metabolic.md`, `.../impact.md`, `.../axial.md`, `.../tissue.md`
- `knowledge/regions/foot-ankle-calf.md`, `.../knee.md`, `.../hamstring-posterior.md`, `.../adductor-groin.md`, `.../lumbar-trunk.md`, `.../shoulder-scapular.md`, `.../elbow-forearm.md`
- `knowledge/modalities/cycling.md`, `.../rowing.md`, `.../running.md`, `.../rucking.md`, `.../swimming.md`, `.../sled.md`
- `knowledge/movement-families/squat.md`, `.../hinge.md`, `.../press.md`, `.../pull.md`, `.../carry.md`
- `knowledge/monitoring/wellness-4q.md`, `.../rpe-rir.md`, `.../hrv.md`, `.../bar-speed.md`
- `knowledge/tendon/baar-isometric-protocol.md`, `.../heavy-slow-resistance.md`, `.../alfredson-eccentric.md`
- `knowledge/themes/` — per-user cross-referenced notes maintained by the coach agent (Phase 4)

Each new page is appended to this index. Each new ingest appends to `hybrid-training-log.md`.

## Feature design docs (LLM-maintained, repo-only)

Per-feature design notes that capture rationale, data model, UX, engine deltas, build sequence, and open questions before a major feature ships. Living documents updated as features land.

The [goal-led swimming rebuild](../design/swimming-programme-rebuild.md)
records the 2026-09-12 source-defined training gate, observed-progress integrity,
approved swimming-only local dashboard connection, development-only storage
approval and standalone/cardio integration acceptance.

| File | One-line summary |
|---|---|
| [`docs/design/two-a-days.md`](../design/two-a-days.md) | **Two-a-day sessions.** Pre-build design (status: prep). AM + PM session split for hybrid users. Data model: `sessions.slot`, `sessions.planned_at`. Engine: per-slot interference math. UX: dual cards, AM/PM toggle in custom builder. References DC-D1 / DC-D2 / DC-D3 / DC-L1 / DC-L3 / DC-K4 / DC-S3. Preference column `profiles.allows_two_a_days` shipped 2026-05-21 (commit `fba1f38`). Build kicks off next sync. |

| [`docs/design/pre-session-checkin.md`](../design/pre-session-checkin.md) | **Pre-session check-in (planned).** 2-slider fatigue+soreness widget -> GRM advisory card. Persists on existing `sessions.fatigue` + `sessions.soreness` columns (no migration). DC-P1, DC-C5/C8, DC-K4, DC-S3. Build queued. |
| [`docs/design/mobile-polish-pwa.md`](../design/mobile-polish-pwa.md) | **Mobile polish + PWA install (planned).** Touch-target audit, sticky bottom action bar on session log, big stepper inputs, PWA manifest + service worker for home-screen install on iOS/Android. Plan-§3.5 gym-floor-first. Build queued after pre-session. |
| [`docs/design/hypertrophy-accessories.md`](../design/hypertrophy-accessories.md) | **Hypertrophy accessories (planned).** Per-strength-pattern curated pools (squat/bench/deadlift/OHP), default-on for Hypertrophy Focus only. Per-muscle volume rollup on stats using DC-T1 22-muscle taxonomy + DC-M2 concurrent volume modifier. No new schema. Build queued after mobile polish. |

| [`docs/design/prs-and-tm-progression.md`](../design/prs-and-tm-progression.md) | **PRs + auto TM progression (planned).** Three PR kinds (weight, reps-at-weight, e1RM); AMRAP-driven confidence-gate TM bump suggestion with 28-day cooldown, hard gates (cooldown, no-duplicate proposal, active limitations), and soft-signal scoring (heavy-week top-set outperformance + GRM<0.93 fatigue mask). Block-complete secondary trigger. Auto-deload after 2 GRM-real misses. New tm_history table + tm_change_reason enum. Per-lift TM trend chart. Build queued. |
| [`docs/design/accessory-schema.md`](../design/accessory-schema.md) | **Accessory schema — research-grounded redesign (2026-05-21).** Supersedes the v1 design in `hypertrophy-accessories.md`. Accessory scheduling backed by data across all archetypes (Strength / Hypertrophy / Endurance / Concurrent-Hybrid / Maintenance / Rebuild) including two-a-day variants. |
| [`docs/design/brand-identity.md`](../design/brand-identity.md) | **Brand identity — S×C (updated 2026-08-06).** Compact sage diamond mark used consistently across navigation, authentication, icons, native/PWA launch screens and social assets. Consumer brand `S×C`, domain `getsxc.app`; expanded descriptor retired. |

## Decisions / ADRs

Architecture Decision Records under `docs/adr/`. Each ADR is finalised
when it lands; superseding decisions land as a new ADR rather than an
edit.

| ADR | One-line summary |
|---|---|
| [`0079-pool-swim-track-and-calendar.md`](../adr/0079-pool-swim-track-and-calendar.md) | **Pool swimming architecture approved for implementation (2026-09-05).** Progressive swim workouts fill an existing program's cardio days or use separate dates; one calendar and logging path. Pausing restores regular cardio on unstarted bound days. Additive storage/access work approved, no production migration or swim release yet. |
| [`0080-deferred-custom-movement-references.md`](../adr/0080-deferred-custom-movement-references.md) | **Reversible disposable single-FK candidate (2026-09-09), not accepted.** Run34336292485 at0b3b7401 proved set-logs-only structural success, requiring narrowing within the existing up-to-two approval. Only set_logs changes; session_movements definition/OID remain original. Normal149 versus identity148 unchanged. Live narrowed down/up, baseline/candidate, UPDATE and browser12/C2/C3 proof pending. No production authorization. |
| [`0081-swimming-import-connection.md`](../adr/0081-swimming-import-connection.md) | **Development-only storage approved (2026-09-12).** Narrow revocable pairing keys, account-owned immutable swimming observations, replay/correction protection and empty-only down. Additive migration0150 passed isolated synthetic Postgres at0961b7ac/run34693878236. No existing review/production migration, live data transfer or inferred workout completion. |
| [`0082-editable-swimming-pools.md`](../adr/0082-editable-swimming-pools.md) | **Development-only pool editing approved (2026-09-12).** 50 m setup default, reviewed programme/workout choices, exact repeat-distance preservation and course-specific pace. Function-only migration0151 preserves ownership and history; controls default off and used-down refuses history loss. No existing account migration or deployment. |
| [`0083-private-swimming-courses.md`](../adr/0083-private-swimming-courses.md) | **Development-only private course import approved (2026-09-12).** Prepared-file review, explicit workout pools and totals, finite source-preserving schedules and manual edits. Function-only migration0152 retains ownership/history, rejects generic regeneration and refuses destructive down. No protected catalogue content or existing-account rollout. |
| [`0084-explicit-swimming-recording-matches.md`](../adr/0084-explicit-swimming-recording-matches.md) | **Explicit recording matches approved (2026-09-12).** Owner-selected recording/workout association, correction and undo history, owned FKs/RLS, immutable prescription snapshots and default-off migration0153. No automatic matching, completion, pace or workload writes; isolated development only. |
| [`0075-offline-completion-receipt.md`](../adr/0075-offline-completion-receipt.md) | **Offline completion stores its durable receipt (2026-09-01).** `sessions.completion_outbox_entry_id` records the outbox UUID that completed a session in the same transaction, so a replay does not become a second completion event. Migration 0144. |
| [`0074-bodyweight-external-set-load.md`](../adr/0074-bodyweight-external-set-load.md) | **Bodyweight external load is recorded per set (2026-09-01).** `set_logs.external_load_kg` stores the actual belt, vest, or assistance value separately from ordinary set weight so progress history can be reconstructed after edits or deletes. Nullable legacy values remain unknown rather than inferred. Migration 0144. |
| [`0073-rehab-protocol-library.md`](../adr/0073-rehab-protocol-library.md) | **Rehab protocols become a user-owned library (2026-08-19).** Authoring moves from the program wizard to Settings. A protocol is a first-class `rehab_protocols` row attached via `program_rehab_bindings`, so it outlives its program and a Settings edit reaches the live plan. A binding table rather than a `libraryId` field in the strict customization blob, because this repo deploys app-first and the previous build would silently drop a stamped blob; the FK also makes "cannot delete a protocol in use" a database guarantee. Library owns content, program owns placement. Migration 0134. TB only. |
| [`0072-warmup-ladder-wins-over-program-ramp.md`](../adr/0072-warmup-ladder-wins-over-program-ramp.md) | **A configured warm-up ladder wins over a program's ramp (2026-08-18).** `profiles.warmup_scheme` governed only native blocks; every program engine hardcoded a ramp, so "Skip warmups" still produced three sets. Programs now supply a DEFAULT: NULL ("never chose") keeps the program's own ramp, any stored ladder wins everywhere. Seam is the new optional `PlatformContext.warmupRamp`. DC-K4 satisfied via a derived override warning, a reversible "Follow the program" preset writing SQL NULL, and a `custom` override-event row. No migration. |
| [`0071-user-authored-session-links.md`](../adr/0071-user-authored-session-links.md) | **User-authored session links (2026-08-16).** Supersedes ADR 0026. The inferred antagonist-pairing toggle is replaced by explicit per-slot links of any size, expressed as the existing `circuit` primitive, storable outside the TB customization blob so they reach canonical templates and Activation. Circuit participation becomes per-set; the duration governor now requests solo pricing explicitly. Migration 0129 drops both `superset_accessories` columns. |
| [`0070-prescribed-vs-actual-set-capture.md`](../adr/0070-prescribed-vs-actual-set-capture.md) | **Prescribed-vs-actual set capture (2026-08-15).** `set_logs` gains `target_weight_kg`, `target_reps` and a `prescribed` JSONB blob so a reduced-load or short-rep set is an auditable DC-K4 deviation instead of being invisible. Targets are client-submitted (what was displayed), server-corroborated, and frozen by a trigger. Migration 0128; no backfill — NULL means "unknown", never "on target". |
| [`0001-stack-choices.md`](../adr/0001-stack-choices.md) | **Phase 0 stack.** Next.js 16 + TS strict + Drizzle + Supabase + Tailwind v4 + Vercel. Reasoning for each choice and the alternatives considered. |
| [`0002-ai-architecture.md`](../adr/0002-ai-architecture.md) | **Retired architecture (2026-08-06).** Historical in-app model-provider design; all code, routes, SDKs and persistence removed by migration 0121. |
| [`0003-mcp-dual-path.md`](../adr/0003-mcp-dual-path.md) | **Retired architecture (2026-08-06).** Historical external tool-server design; endpoints, authorization code and persistence removed by migration 0121. |
| [`0004-endurance-anchor-dual-main-lift.md`](../adr/0004-endurance-anchor-dual-main-lift.md) | **Endurance Focus dual main lift (2026-05-29).** Post-Huiberts 2024, the Endurance archetype now prescribes squat + hinge as a dual main lift; Concurrent Hybrid template trimmed to match. Shipped in PR #197. |
| [`0005-frequency-aware-dual-main-lift-folding.md`](../adr/0005-frequency-aware-dual-main-lift-folding.md) | **Frequency-aware folding (2026-05-29).** When weekly slot budget is tight, secondary main lifts fold into the primary day instead of being dropped. Shipped in PR #198. |
| [`0006-balance-all-archetypes-low-frequency.md`](../adr/0006-balance-all-archetypes-low-frequency.md) | **Balance Strength + Hypertrophy at low frequency (2026-05-29).** Demotes bench-press / overhead-press anchors so ADR-0005 folding produces symmetric prescriptions across archetypes at low weekly frequency. Shipped in PR #199. |

---

## Tooling artifacts

Scripts and CI guards that protect the data layer / schema.

| File | One-line summary |
|---|---|
| [`.github/workflows/copilot-setup-steps.yml`](../../.github/workflows/copilot-setup-steps.yml) | **Copilot cloud setup.** Standard `ubuntu-latest` setup-only workflow for future Copilot cloud-agent sessions: checkout, pinned pnpm setup using root `packageManager`, Node 22, frozen install, Playwright Chromium/Linux dependencies, and headless launch verification. No DB, secrets, services, build/test duplication, runner changes, firewall changes, or billing changes. |
| [`packages/db/scripts/check-migration-drift.ts`](../../packages/db/scripts/check-migration-drift.ts) | **Migration drift guard.** Cross-checks `packages/db/drizzle/meta/_journal.json` against `drizzle.__drizzle_migrations` by SHA-256 of each .sql file and fails if any expected migration is missing from the DB. Wired into the pre-push hook (full mode) and CI (offline file-shape mode). Catches the migrator silent-skip bug. Run via `pnpm --filter @hta/db db:check`. |
